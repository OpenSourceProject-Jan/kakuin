# -*- coding: utf-8 -*-
"""Chạy: python -m unittest discover -s tests -v  (không cần model, không cần mạng)."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))


def cli(*args, cwd=None):
    p = subprocess.run([sys.executable, "-m", "teamdev", *args], capture_output=True, text=True,
                       encoding="utf-8", cwd=str(cwd or ROOT), env=dict(os.environ, PYTHONPATH=str(ROOT / "src")))
    return p.returncode, p.stdout + p.stderr


def tmp_project(commands=None, files=None):
    d = Path(tempfile.mkdtemp())
    for k, v in (files or {}).items():
        (d / k).parent.mkdir(parents=True, exist_ok=True)
        (d / k).write_text(v, encoding="utf-8")
    return d


def set_commands(d, commands):
    (d / ".team").mkdir(exist_ok=True)
    (d / ".team" / "project.json").write_text(json.dumps({"commands": commands}), encoding="utf-8")


OK = {k: "true" for k in ["build", "lint", "test", "coverage", "sast", "sca"]}


class InitTests(unittest.TestCase):
    def test_claude_layout(self):
        d = tmp_project()
        code, out = cli("init", str(d), "--ai", "claude")
        self.assertEqual(code, 0, out)
        for s in ("team-dev", "team-spec", "team-plan", "team-verify", "team-review"):
            f = d / ".claude" / "skills" / s / "SKILL.md"
            self.assertTrue(f.exists(), s)
            self.assertIn("user-invocable: true", f.read_text(encoding="utf-8"))
        self.assertTrue((d / ".claude" / "agents" / "team-reviewer.md").exists())
        self.assertIn("tools: Read, Grep, Glob, Bash", (d / ".claude/agents/team-reviewer.md").read_text(encoding="utf-8"))
        self.assertNotIn("tools:", (d / ".claude/agents/team-implementer.md").read_text(encoding="utf-8"))
        self.assertIn("@AGENTS.md", (d / "CLAUDE.md").read_text(encoding="utf-8"))
        self.assertTrue((d / ".team" / "team-dev.py").exists())
        self.assertFalse((d / ".codex").exists())

    def test_codex_layout_and_toml(self):
        d = tmp_project()
        code, out = cli("init", str(d), "--ai", "codex")
        self.assertEqual(code, 0, out)
        self.assertTrue((d / ".agents/skills/team-dev/SKILL.md").exists())
        self.assertNotIn("user-invocable", (d / ".agents/skills/team-dev/SKILL.md").read_text(encoding="utf-8"))
        files = sorted((d / ".codex/agents").glob("team_*.toml"))
        self.assertEqual(len(files), 8)
        try:
            import tomllib
        except ImportError:
            self.skipTest("tomllib cần Python 3.11+")
        for f in files:
            t = tomllib.loads(f.read_text(encoding="utf-8"))
            self.assertTrue(t["name"].startswith("team_"))
            self.assertTrue(t["developer_instructions"].strip())
        rev = tomllib.loads((d / ".codex/agents/team_reviewer.toml").read_text(encoding="utf-8"))
        self.assertEqual(rev["sandbox_mode"], "read-only")
        cfg = tomllib.loads((d / ".codex/config.toml").read_text(encoding="utf-8"))
        self.assertEqual(cfg["agents"]["max_depth"], 1)

    def test_antigravity_layout(self):
        d = tmp_project()
        code, _ = cli("init", str(d), "--ai", "antigravity")
        self.assertEqual(code, 0)
        self.assertTrue((d / ".agents/skills/team-verify/SKILL.md").exists())
        self.assertFalse((d / ".claude").exists())
        self.assertFalse((d / ".codex").exists())

    def test_idempotent_and_conflict(self):
        d = tmp_project()
        cli("init", str(d), "--ai", "claude,codex")
        code, out = cli("init", str(d), "--ai", "claude,codex")
        self.assertEqual(code, 0)
        self.assertNotIn("conflict", out)
        f = d / ".claude/skills/team-dev/SKILL.md"
        f.write_text(f.read_text(encoding="utf-8") + "\nSỬA CỦA NGƯỜI DÙNG\n", encoding="utf-8")
        code, out = cli("init", str(d), "--ai", "claude")
        self.assertIn("conflict", out)
        self.assertIn("SỬA CỦA NGƯỜI DÙNG", f.read_text(encoding="utf-8"))
        self.assertTrue(f.with_name("SKILL.md.proposed").exists())
        cli("init", str(d), "--ai", "claude", "--force")
        self.assertNotIn("SỬA CỦA NGƯỜI DÙNG", f.read_text(encoding="utf-8"))

    def test_agents_md_block_preserves_user_content(self):
        d = tmp_project(files={"AGENTS.md": "# Quy tắc của tôi\n- dùng tab\n"})
        cli("init", str(d), "--ai", "codex")
        cli("init", str(d), "--ai", "codex")
        s = (d / "AGENTS.md").read_text(encoding="utf-8")
        self.assertIn("# Quy tắc của tôi", s)
        self.assertEqual(s.count("team-dev:begin"), 1)

    def test_existing_codex_agents_table_not_clobbered(self):
        d = tmp_project(files={".codex/config.toml": "[agents]\nmax_threads = 2\n"})
        code, out = cli("init", str(d), "--ai", "codex")
        self.assertEqual(code, 0)
        self.assertIn("max_threads = 2", (d / ".codex/config.toml").read_text(encoding="utf-8"))
        self.assertIn("manual", out)

    def test_project_json_detected_and_never_overwritten(self):
        d = tmp_project(files={"package.json": json.dumps({"scripts": {"test": "jest", "build": "tsc"}})})
        cli("init", str(d), "--ai", "generic")
        pj = d / ".team/project.json"
        self.assertEqual(json.loads(pj.read_text(encoding="utf-8"))["commands"]["test"], "npm test")
        pj.write_text(json.dumps({"commands": {"test": "mine"}}), encoding="utf-8")
        cli("init", str(d), "--ai", "generic", "--force")
        self.assertEqual(json.loads(pj.read_text(encoding="utf-8"))["commands"]["test"], "mine")

    def test_dry_run_writes_nothing(self):
        d = tmp_project()
        code, _ = cli("init", str(d), "--ai", "all", "--dry-run")
        self.assertEqual(code, 0)
        self.assertEqual(list(d.iterdir()), [])

    def test_doctor_after_init_and_launcher(self):
        d = tmp_project()
        cli("init", str(d), "--ai", "all")
        set_commands(d, OK)
        code, out = cli("doctor", str(d))
        self.assertEqual(code, 0, out)
        p = subprocess.run([sys.executable, str(d / ".team/team-dev.py"), "plan", "--tier", "low"],
                           capture_output=True, text=True, encoding="utf-8", cwd=str(d))
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("Đợt 1", p.stdout)


class SkillSpecTests(unittest.TestCase):
    def test_skill_frontmatter_follows_open_spec_limits(self):
        from teamdev import targets
        for s in targets.SKILLS:
            text = targets.render_skill(s, "generic")
            fm = dict(ln.split(": ", 1) for ln in text.split("\n---")[0].splitlines()[1:] if ": " in ln)
            self.assertEqual(fm["name"], s)
            self.assertRegex(fm["name"], r"^[a-z0-9]+(-[a-z0-9]+)*$")
            self.assertLessEqual(len(fm["name"]), 64)
            self.assertLessEqual(len(fm["description"].strip('"')), 1024)
            self.assertNotIn("{{", text)


class GateTraceTests(unittest.TestCase):
    def test_gate_pass_fail_unverified(self):
        d = tmp_project()
        set_commands(d, OK)
        self.assertEqual(cli("gate", "--tier", "standard", "--workdir", str(d))[0], 0)
        set_commands(d, dict(OK, test="false"))
        self.assertEqual(cli("gate", "--tier", "standard", "--workdir", str(d))[0], 1)
        set_commands(d, {})
        code, out = cli("gate", "--tier", "standard", "--workdir", str(d))
        self.assertEqual(code, 1)
        self.assertIn("CHƯA KIỂM CHỨNG", out)
        self.assertEqual(cli("gate", "--tier", "low", "--workdir", str(d), "--allow-unverified")[0], 0)

    def _verdict(self, d, tid, role, status, acs=(), etype="test"):
        v = {"role": role, "task_id": tid, "status": status, "summary": "x",
             "evidence": [{"ac": a, "type": etype, "ref": "t"} for a in acs]}
        (d / "v").mkdir(exist_ok=True)
        (d / "v" / ("%s.json" % tid)).write_text(json.dumps(v), encoding="utf-8")

    def test_trace_outcomes(self):
        d = tmp_project(files={"SPEC.md": "- **AC-1:** a\n- **AC-2:** b\n"})
        run = lambda: cli("trace", "--spec", str(d / "SPEC.md"), "--verdicts", str(d / "v"))[0]
        self._verdict(d, "T1", "verifier", "pass", ["AC-1"])
        self.assertEqual(run(), 1)  # AC-2 thiếu bằng chứng
        self._verdict(d, "T2", "test-engineer", "pass", ["AC-2"])
        self.assertEqual(run(), 0)
        self._verdict(d, "T3", "reviewer", "veto")
        self.assertEqual(run(), 2)
        self._verdict(d, "T3", "reviewer", "pass")
        self._verdict(d, "T4", "verifier", "pass", ["AC-1"], etype="review")  # không phải test/log
        self.assertEqual(run(), 0)
        self._verdict(d, "T5", "implementer", "veto")  # implementer không có quyền veto -> coi là fail
        self.assertEqual(run(), 1)

    def test_trace_rejects_invalid_verdict(self):
        d = tmp_project(files={"SPEC.md": "- **AC-1:** a\n"})
        (d / "v").mkdir()
        (d / "v/T1.json").write_text('{"role": "verifier"}', encoding="utf-8")
        self.assertEqual(cli("trace", "--spec", str(d / "SPEC.md"), "--verdicts", str(d / "v"))[0], 1)

    def test_pass_verdict_of_failed_task_gives_no_evidence(self):
        d = tmp_project(files={"SPEC.md": "- **AC-1:** a\n"})
        self._verdict(d, "T1", "verifier", "fail", ["AC-1"])
        self.assertEqual(cli("trace", "--spec", str(d / "SPEC.md"), "--verdicts", str(d / "v"))[0], 1)

    def test_jev_handoff_when_unsure(self):
        code, out = cli("jev", "--task", "làm cái gì đó")
        self.assertEqual(code, 0)
        data = json.loads(out)
        self.assertTrue(data["handoff"])  # heuristic không đủ tự tin -> agent trong IDE quyết

    def test_new_run(self):
        d = tmp_project()
        code, out = cli("new-run", "--workdir", str(d))
        self.assertEqual(code, 0)
        self.assertTrue((d / out.strip() / "verdicts").is_dir())


class UiTests(unittest.TestCase):
    def test_state_and_server(self):
        import threading
        import urllib.request

        from teamdev import ui
        d = tmp_project(); set_commands(d, OK)
        run = d / ".team/runs/r1"; (run / "verdicts").mkdir(parents=True)
        (run / "SPEC.md").write_text("- **AC-1:** a\n", encoding="utf-8")
        (run / "verdicts/T1.json").write_text(json.dumps({"role": "implementer", "task_id": "T1", "status": "pass", "summary": "x"}), encoding="utf-8")
        s = ui.state(d)
        self.assertEqual(s["run"], "r1"); self.assertEqual(s["acs"], ["AC-1"]); self.assertEqual(s["verdicts"]["T1"]["status"], "pass")
        srv = ui.make_server(d, 0); threading.Thread(target=srv.serve_forever, daemon=True).start()
        base = "http://127.0.0.1:%d" % srv.server_address[1]
        self.assertEqual(json.loads(urllib.request.urlopen(base + "/api/state").read())["run"], "r1")
        self.assertIn(b"Kakuin 3D", urllib.request.urlopen(base + "/").read())
        self.assertGreater(len(urllib.request.urlopen(base + "/three.min.js").read()), 100000)
        import urllib.error
        def post(h):
            rq = urllib.request.Request(base + "/api/run", data=b'{"task":"x"}', headers=h, method="POST")
            try:
                return urllib.request.urlopen(rq).status
            except urllib.error.HTTPError as e:
                return e.code
        self.assertEqual(post({"Content-Type": "application/json"}), 403)  # thiếu header chống CSRF
        self.assertEqual(post({"X-Team-Dev": "1", "Origin": "http://evil.example"}), 403)
        self.assertEqual(post({"X-Team-Dev": "1"}), 200)
        ui.PROC[0].wait(timeout=60)
        srv.shutdown()


class EventTests(unittest.TestCase):
    def test_event_cmd_and_api(self):
        from teamdev import events
        d = tmp_project()
        self.assertEqual(cli("event", "--type", "task_end", "--task", "T1", "--role", "reviewer", "--status", "veto", "--workdir", str(d))[0], 0)
        ev, nxt = events.read(d)
        self.assertEqual((ev[0]["type"], ev[0]["status"]), ("task_end", "veto"))
        self.assertEqual(events.read(d, nxt), ([], nxt))
        (d / ".team/events.ndjson").open("a").write('{"type": "gate"')  # dòng dở dang bị bỏ qua
        self.assertEqual(len(events.read(d)[0]), 1)

    def test_headless_emits_events(self):
        from teamdev import events
        d = tmp_project(); set_commands(d, OK)
        cli("run", "--task", "x", "--workdir", str(d), "--backend", "mock", "--non-interactive", "--tier", "standard", "--mock-fail", "reviewer")
        types = [e["type"] for e in events.read(d)[0]]
        for k in ("run_start", "task_start", "task_end", "gate", "rework", "run_end"):
            self.assertIn(k, types)


class HookTests(unittest.TestCase):
    def proj(self):
        d = tmp_project(); cli("init", str(d), "--ai", "generic"); return d

    def hook(self, d, src, payload):
        return subprocess.run([sys.executable, str(d / ".team/hook.py"), src], input=payload if isinstance(payload, str) else json.dumps(payload),
                              capture_output=True, text=True, encoding="utf-8")

    def evs(self, d):
        from teamdev import events
        return events.read(d)[0]

    def test_claude_events_and_never_fails(self):
        d = self.proj()
        self.assertEqual(self.hook(d, "claude", "không phải json").returncode, 0)
        self.hook(d, "claude", {"hook_event_name": "SubagentStart", "agent_type": "team-implementer", "agent_id": "a1"})
        self.hook(d, "claude", {"hook_event_name": "PreToolUse", "agent_type": "team-implementer", "agent_id": "a1", "tool_name": "Edit", "tool_input": {"file_path": "src/app.py"}})
        self.hook(d, "claude", {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "npm test"}})
        self.hook(d, "claude", {"hook_event_name": "Notification", "message": "cần duyệt"})
        e = self.evs(d)
        self.assertEqual([x["type"] for x in e], ["agent_start", "tool", "tool", "notify"])
        self.assertEqual((e[0]["role"], e[1]["role"], e[1]["detail"], e[2]["role"]), ("implementer", "implementer", "src/app.py", "main"))

    def test_antigravity_role_cache_and_subagent(self):
        d = self.proj()
        base = {"conversationId": "c1", "rootConversationId": "r1", "hookEventName": "PreToolUse", "toolCall": {"name": "run_command", "args": {"CommandLine": "npm test"}}}
        p = self.hook(d, "antigravity", dict(base, lastUserInput="# Role: reviewer (có quyền veto)\n..."))
        self.assertEqual(p.stdout, "{}")
        self.hook(d, "antigravity", base)  # không còn lastUserInput nhưng vẫn nhớ role
        self.hook(d, "antigravity", {"conversationId": "r1", "hookEventName": "PreToolUse", "toolCall": {"name": "invoke_subagent", "args": {"Subagents": [{"TypeName": "team-architect", "Prompt": "x"}]}}})
        e = self.evs(d)
        self.assertEqual([(x["type"], x["role"]) for x in e], [("tool", "reviewer"), ("tool", "reviewer"), ("agent_start", "architect"), ("tool", "main")])

    def test_install_uninstall_preserves_user_config(self):
        d = self.proj()
        (d / ".claude").mkdir(exist_ok=True); (d / ".agents").mkdir(exist_ok=True)
        (d / ".claude/settings.local.json").write_text(json.dumps({"model": "x", "hooks": {"Stop": [{"hooks": [{"type": "command", "command": "echo mine"}]}]}}), encoding="utf-8")
        (d / ".agents/hooks.json").write_text(json.dumps({"mine": {"Stop": [{"command": "echo hi"}]}}), encoding="utf-8")
        for _ in range(2):  # idempotent
            self.assertEqual(cli("hooks", "install", "--workdir", str(d))[0], 0)
        c = json.loads((d / ".claude/settings.local.json").read_text(encoding="utf-8"))
        self.assertEqual(len(c["hooks"]["Stop"]), 2)
        self.assertEqual(len(c["hooks"]["PreToolUse"]), 1)
        self.assertEqual(c["model"], "x")
        a = json.loads((d / ".agents/hooks.json").read_text(encoding="utf-8"))
        self.assertIn("mine", a); self.assertIn("PreToolUse", a["team-dev"])
        self.assertTrue(list((d / ".claude").glob("settings.local.json.bak-*")))
        self.assertIn("ĐÃ CÀI", cli("hooks", "status", "--workdir", str(d))[1])
        cli("hooks", "uninstall", "--workdir", str(d))
        c = json.loads((d / ".claude/settings.local.json").read_text(encoding="utf-8"))
        self.assertEqual(c["hooks"], {"Stop": [{"hooks": [{"type": "command", "command": "echo mine"}]}]})
        a = json.loads((d / ".agents/hooks.json").read_text(encoding="utf-8"))
        self.assertEqual(list(a), ["mine"])


class HeadlessTests(unittest.TestCase):
    def run_pod(self, d, *extra):
        return cli("run", "--task", "Thêm tính năng X", "--workdir", str(d), "--backend", "mock",
                   "--non-interactive", *extra)

    def test_low_passes(self):
        d = tmp_project(); set_commands(d, OK)
        self.assertEqual(self.run_pod(d, "--tier", "low")[0], 0)

    def test_high_all_roles(self):
        d = tmp_project(); set_commands(d, OK)
        code, out = self.run_pod(d, "--tier", "high")
        self.assertEqual(code, 0, out)
        self.assertIn("sre-release (prr", out)

    def test_veto_rework_then_pass(self):
        d = tmp_project(); set_commands(d, OK)
        code, out = self.run_pod(d, "--tier", "standard", "--mock-fail", "reviewer")
        self.assertEqual(code, 0, out)
        self.assertIn("Vòng sửa 1/2", out)

    def test_persistent_veto_exit_2(self):
        d = tmp_project(); set_commands(d, OK)
        self.assertEqual(self.run_pod(d, "--tier", "standard", "--mock-fail", "reviewer:9")[0], 2)

    def test_failed_check_exit_1(self):
        d = tmp_project(); set_commands(d, dict(OK, test="false"))
        self.assertEqual(self.run_pod(d, "--tier", "standard")[0], 1)

    def test_unverified_exit_1(self):
        d = tmp_project()
        code, out = self.run_pod(d, "--tier", "standard")
        self.assertEqual(code, 1)
        self.assertIn("lệnh kiểm tra", out)

    def test_experimental_role_in_plan(self):
        d = tmp_project(); set_commands(d, OK)
        self.assertEqual(self.run_pod(d, "--tier", "standard", "--with", "red-team", "--dry-run")[0], 0)
        plans = sorted((d / ".team/runs").glob("*/plan.json"))
        self.assertTrue(any(t["role"] == "red-team" for t in json.loads(plans[-1].read_text(encoding="utf-8"))))


if __name__ == "__main__":
    unittest.main(verbosity=2)
