# -*- coding: utf-8 -*-
"""Giao diện dòng lệnh: team-dev <init|doctor|run|jev|plan|gate|trace|new-run|version>."""
import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

from . import __version__, engine, events, targets


def _out(obj):
    print(json.dumps(obj, ensure_ascii=False, indent=2))


# ---- init -----------------------------------------------------------------
def cmd_init(a):
    root = Path(a.path).resolve()
    if not (engine.PKG / "data").exists():
        sys.exit("`init` phải chạy từ bản cài đặt team-dev (pipx/pip), không phải bản vendored trong .team/.")
    if not root.is_dir():
        sys.exit("Không phải thư mục: %s" % root)
    sel = [t.strip() for t in a.ai.split(",") if t.strip()]
    if sel == ["auto"]:
        sel = targets.detect_targets(root)
    elif sel == ["all"]:
        sel = ["claude", "codex", "antigravity"]
    bad = [t for t in sel if t not in targets.TARGETS]
    if bad:
        sys.exit("Target không hợp lệ: %s (hợp lệ: %s, auto, all)" % (", ".join(bad), ", ".join(targets.TARGETS)))
    items = targets.build_plan(root, sel)
    report = targets.apply_plan(root, items, force=a.force, dry_run=a.dry_run)
    counts = {}
    for st, rel in report:
        counts[st] = counts.get(st, 0) + 1
        if a.verbose or st in ("conflict", "manual"):
            print("%-10s %s" % (st, rel))
    print("%s targets: %s | %s" % ("[dry-run]" if a.dry_run else "Đã cài", ", ".join(sel),
                                    ", ".join("%s=%d" % kv for kv in sorted(counts.items()))))
    if counts.get("conflict"):
        print("Có file đã bị bạn sửa: bản mới được ghi cạnh nhau với đuôi .proposed. Dùng --force để ghi đè.")
    if "codex" in sel:
        print("Codex chỉ nạp .codex/ cho dự án đã được tin cậy (trust). Hãy xem lại rồi trust repo.")
    print("Bước tiếp: sửa .team/project.json (lệnh build/test/lint...), rồi chạy `python .team/team-dev.py doctor`.")
    return 0


# ---- doctor ---------------------------------------------------------------
def _frontmatter(text):
    if not text.startswith("---\n"):
        return None
    end = text.find("\n---", 4)
    if end < 0:
        return None
    fm = {}
    for line in text[4:end].splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            fm[k.strip()] = v.strip()
    return fm


def cmd_doctor(a):
    root = Path(a.path).resolve()
    res = []

    def add(level, msg):
        res.append((level, msg))

    team = root / ".team"
    if not team.is_dir():
        add("FAIL", "Chưa có .team/ (chạy `team-dev init`).")
    else:
        for d in engine.RUNTIME_DIRS:
            add("OK" if (team / d).is_dir() else "FAIL", ".team/%s" % d)
        for f in (team / "config").glob("*.json"):
            try:
                json.loads(f.read_text(encoding="utf-8"))
            except Exception as e:  # noqa
                add("FAIL", "JSON hỏng: %s (%s)" % (f.name, e))
        launcher = team / "team-dev.py"
        if launcher.exists():
            p = subprocess.run([sys.executable, str(launcher), "version"], capture_output=True, text=True)
            add("OK" if p.returncode == 0 else "FAIL", "launcher chạy được: %s" % (p.stdout.strip() or p.stderr.strip()[:120]))
        else:
            add("FAIL", ".team/team-dev.py không tồn tại")
        proj = team / "project.json"
        if proj.exists():
            cmds = json.loads(proj.read_text(encoding="utf-8")).get("commands", {})
            gates = engine.load_json(team / "config" / "gates.json")
            for tier, g in gates["tiers"].items():
                miss = [c for c in g["checks"] if c not in cmds]
                add("OK" if not miss else "WARN", "tier %s: %s" % (tier, "đủ lệnh kiểm tra" if not miss else "thiếu lệnh " + ", ".join(miss)))
        else:
            add("WARN", ".team/project.json chưa có")

    def skills_in(base, label):
        d = root / base
        if not d.is_dir():
            return False
        for s in targets.SKILLS:
            f = d / s / "SKILL.md"
            if not f.exists():
                add("FAIL", "%s: thiếu skill %s" % (label, s))
                continue
            fm = _frontmatter(f.read_text(encoding="utf-8"))
            ok = bool(fm and fm.get("name") == s and fm.get("description"))
            add("OK" if ok else "FAIL", "%s: skill %s" % (label, s))
        return True

    found = False
    if skills_in(".claude/skills", "claude"):
        found = True
        roles, _ = engine.role_table()
        miss = [r for r in roles if not (root / ".claude" / "agents" / ("team-%s.md" % r)).exists()]
        add("OK" if not miss else "FAIL", "claude: subagents %s" % ("đủ" if not miss else "thiếu " + ", ".join(miss)))
    if skills_in(".agents/skills", "agents (Codex/Antigravity/generic)"):
        found = True
    if (root / ".codex" / "agents").is_dir():
        found = True
        try:
            import tomllib  # Python 3.11+
        except ImportError:
            tomllib = None
        for f in sorted((root / ".codex" / "agents").glob("team_*.toml")):
            if tomllib:
                try:
                    d = tomllib.loads(f.read_text(encoding="utf-8"))
                    ok = all(d.get(k) for k in ("name", "description", "developer_instructions"))
                except Exception:
                    ok = False
            else:
                ok = all(k in f.read_text(encoding="utf-8") for k in ("name =", "description =", "developer_instructions ="))
            add("OK" if ok else "FAIL", "codex: %s" % f.name)
    if not found:
        add("WARN", "Chưa thấy skill/agent của IDE nào (chạy `team-dev init --ai claude|codex|antigravity`).")
    ag = root / "AGENTS.md"
    add("OK" if ag.exists() and targets.MD_BEGIN in ag.read_text(encoding="utf-8") else "WARN", "AGENTS.md có khối team-dev")

    for lv, m in res:
        print("%-5s %s" % (lv, m))
    fails = sum(1 for lv, _ in res if lv == "FAIL")
    warns = sum(1 for lv, _ in res if lv == "WARN")
    print("Kết quả: %d lỗi, %d cảnh báo" % (fails, warns))
    return 1 if fails else 0


# ---- lệnh xác định cho skill ---------------------------------------------
def cmd_jev(a):
    r = engine.jev_run(a.task)
    r["hướng_dẫn"] = ("Với mỗi mục trong 'handoff', bạn chọn đúng một option. "
                      "Nếu thiếu 'tier' thì tự quyết (nghi ngờ rủi ro thì chọn mức cao hơn).")
    _out(r)
    return 0


def cmd_plan(a):
    plan = engine.default_plan(a.tier)
    roles, _ = engine.role_table()
    gates = engine.load_json(engine.home() / "config" / "gates.json")
    cmds = engine.load_project(a.workdir).get("commands", {})
    data = {"tier": a.tier, "plan": plan, "waves": engine.waves(plan),
            "veto_roles": sorted({t["role"] for t in plan if roles.get(t["role"], {}).get("veto")}),
            "checks": gates["tiers"][a.tier]["checks"],
            "checks_unconfigured": [c for c in gates["tiers"][a.tier]["checks"] if c not in cmds]}
    if a.json:
        _out(data)
        return 0
    by = {t["id"]: t for t in plan}
    print("Tier: %s" % a.tier)
    for i, w in enumerate(data["waves"], 1):
        print("Đợt %d%s: %s" % (i, " (song song)" if len(w) > 1 else "",
                                "  ||  ".join("%s %s (%s) <- %s" % (t, by[t]["role"], by[t].get("mode", ""),
                                                                    ",".join(by[t]["depends_on"]) or "-") for t in w)))
    print("Role có quyền veto: %s" % (", ".join(data["veto_roles"]) or "(không)"))
    print("Gate xác định: %s" % ", ".join(data["checks"]))
    if data["checks_unconfigured"]:
        print("CHƯA cấu hình trong .team/project.json: %s" % ", ".join(data["checks_unconfigured"]))
    return 0


def cmd_gate(a):
    res = engine.run_checks(Path(a.workdir), a.tier)
    events.emit(a.workdir, "gate", tier=a.tier, results={n: c["status"] for n, c in res.items()})
    (Path(a.workdir) / ".team").mkdir(exist_ok=True)
    (Path(a.workdir) / ".team" / "last-gate.json").write_text(
        json.dumps({"tier": a.tier, "time": time.strftime("%Y-%m-%d %H:%M:%S"), "results": res},
                   ensure_ascii=False, indent=2), encoding="utf-8")
    if a.json:
        _out(res)
    else:
        for n, c in res.items():
            extra = c.get("detail") or ("rc=%s" % c.get("rc"))
            print("%-9s %-11s %s" % (n, c["status"].upper(), extra))
            if c["status"] == "fail" and c.get("tail"):
                print("    ... " + c["tail"].strip().replace("\n", "\n    "))
    bad = [n for n, c in res.items() if c["status"] == "fail"]
    unv = [n for n, c in res.items() if c["status"] == "unverified"]
    if bad:
        print("GATE: KHÔNG ĐẠT (%s)" % ", ".join(bad))
        return 1
    if unv and not a.allow_unverified:
        print("GATE: CHƯA KIỂM CHỨNG (thiếu lệnh: %s). Cấu hình .team/project.json." % ", ".join(unv))
        return 1
    print("GATE: ĐẠT")
    return 0


def cmd_trace(a):
    spec = Path(a.spec).read_text(encoding="utf-8")
    acs = engine.spec_acs(spec)
    if not acs:
        print("SPEC không có AC nào (AC-n).")
        return 1
    gates = engine.load_json(engine.home() / "config" / "gates.json")
    vs = engine.load_verdicts(a.verdicts)
    rep = engine.trace_report(acs, vs, tuple(gates["trace"]["evidence_types"]))
    if a.json:
        _out(rep)
    else:
        for ac in acs:
            print("%-6s %s" % (ac, "; ".join(rep["covered"].get(ac, [])) or "CHƯA CÓ BẰNG CHỨNG"))
        for i in rep["invalid"]:
            print("VERDICT HỎNG %s: %s" % (i["task"], "; ".join(i["errors"])))
        if rep["failing"]:
            print("Task fail/needs_info: %s" % ", ".join(rep["failing"]))
        if rep["vetoed"]:
            print("Task bị VETO: %s" % ", ".join(rep["vetoed"]))
    if rep["vetoed"]:
        return 2
    if rep["missing"] or rep["invalid"] or rep["failing"]:
        return 1
    print("TRACE: ĐẠT (%d/%d AC có bằng chứng)" % (len(acs), len(acs)))
    return 0


def cmd_new_run(a):
    stamp = time.strftime("%Y%m%d-%H%M%S")
    d = Path(a.workdir) / ".team" / "runs" / stamp
    (d / "verdicts").mkdir(parents=True, exist_ok=True)
    events.emit(a.workdir, "run_start", run=stamp)
    print(d.relative_to(Path(a.workdir)).as_posix())
    return 0


def cmd_run(a):
    a.with_roles = [r for r in a.with_roles.split(",") if r]
    a.mock_fail = [r for r in a.mock_fail.split(",") if r]
    return engine.Engine(a).run()


def cmd_ui(a):
    from . import ui
    return ui.serve(a.workdir, a.port, not a.no_open)


def cmd_event(a):
    f = {k: v for k, v in dict(run=a.run, task=a.task, role=a.role, status=a.status, summary=a.summary).items() if v}
    events.emit(a.workdir, a.type, **f)
    return 0


def cmd_hooks(a):
    from . import hooks
    root = Path(a.workdir).resolve()
    for ai in (["claude", "antigravity"] if a.ai == "all" else [x for x in a.ai.split(",") if x]):
        if ai not in ("claude", "antigravity"):
            sys.exit("Hook chỉ hỗ trợ: claude, antigravity (Codex chưa xác nhận định dạng hook).")
        fn = {"install": hooks.install, "uninstall": hooks.uninstall}.get(a.action)
        print(fn(ai, root, a.shared, a.dry_run) if fn else hooks.status(ai, root, a.shared))
    return 0


def cmd_version(a):
    print("team-dev %s" % __version__)
    return 0


def build_parser():
    p = argparse.ArgumentParser(prog="kakuin", description="Đội AI agent theo role: làm rõ, chia việc, kiểm chứng bằng bằng chứng.")
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("init", help="Cài skill/agent cho IDE vào dự án")
    s.add_argument("path", nargs="?", default=".")
    s.add_argument("--ai", default="auto", help="claude,codex,antigravity,generic | auto | all (mặc định auto)")
    s.add_argument("--force", action="store_true", help="Ghi đè file đã bị sửa")
    s.add_argument("--dry-run", action="store_true")
    s.add_argument("-v", "--verbose", action="store_true")
    s.set_defaults(fn=cmd_init)

    s = sub.add_parser("doctor", help="Kiểm tra cài đặt")
    s.add_argument("path", nargs="?", default=".")
    s.set_defaults(fn=cmd_doctor)

    s = sub.add_parser("jev", help="Chạy câu hỏi có kiểu của lớp JEV (JSON)")
    s.add_argument("--task", required=True)
    s.set_defaults(fn=cmd_jev)

    s = sub.add_parser("plan", help="In kế hoạch DAG mặc định theo mức rủi ro")
    s.add_argument("--tier", required=True, choices=["low", "standard", "high"])
    s.add_argument("--workdir", default=".")
    s.add_argument("--json", action="store_true")
    s.set_defaults(fn=cmd_plan)

    s = sub.add_parser("gate", help="Chạy các lệnh kiểm tra xác định; exit code là kết quả")
    s.add_argument("--tier", required=True, choices=["low", "standard", "high"])
    s.add_argument("--workdir", default=".")
    s.add_argument("--allow-unverified", action="store_true")
    s.add_argument("--json", action="store_true")
    s.set_defaults(fn=cmd_gate)

    s = sub.add_parser("trace", help="Truy vết AC -> bằng chứng từ các verdict")
    s.add_argument("--spec", required=True)
    s.add_argument("--verdicts", required=True)
    s.add_argument("--json", action="store_true")
    s.set_defaults(fn=cmd_trace)

    s = sub.add_parser("new-run", help="Tạo thư mục cho một lần chạy")
    s.add_argument("--workdir", default=".")
    s.set_defaults(fn=cmd_new_run)

    s = sub.add_parser("run", help="Chế độ headless: tự điều phối bằng một CLI agent (hoặc mock)")
    s.add_argument("--task", required=True)
    s.add_argument("--workdir", default=".")
    s.add_argument("--tier", default="auto", choices=["auto", "low", "standard", "high"])
    s.add_argument("--backend", choices=["mock", "cli"])
    s.add_argument("--answers")
    s.add_argument("--non-interactive", action="store_true")
    s.add_argument("--dry-run", action="store_true")
    s.add_argument("--allow-unverified", action="store_true")
    s.add_argument("--with", dest="with_roles", default="", help="Bật role thử nghiệm, cách nhau dấu phẩy")
    s.add_argument("--mock-fail", default="")
    s.add_argument("--mock-risk", default=None)
    s.set_defaults(fn=cmd_run)

    s = sub.add_parser("ui", help="Mở giao diện 3D (cục bộ) theo dữ liệu .team/runs")
    s.add_argument("--workdir", default=".")
    s.add_argument("--port", type=int, default=8765)
    s.add_argument("--no-open", action="store_true")
    s.set_defaults(fn=cmd_ui)

    s = sub.add_parser("event", help="Ghi một sự kiện (agent trong IDE gọi để UI 3D cập nhật trực tiếp)")
    s.add_argument("--type", required=True, choices=["run_start", "task_start", "task_end", "gate", "rework", "run_end"])
    for k in ("run", "task", "role", "status", "summary"):
        s.add_argument("--" + k)
    s.add_argument("--workdir", default=".")
    s.set_defaults(fn=cmd_event)

    s = sub.add_parser("hooks", help="Cài/gỡ hook để UI 3D thấy agent làm gì theo thời gian thực (Claude Code, Antigravity)")
    s.add_argument("action", choices=["install", "uninstall", "status"])
    s.add_argument("--ai", default="all", help="claude,antigravity | all")
    s.add_argument("--shared", action="store_true", help="Claude: ghi vào .claude/settings.json thay vì settings.local.json")
    s.add_argument("--dry-run", action="store_true")
    s.add_argument("--workdir", default=".")
    s.set_defaults(fn=cmd_hooks)

    s = sub.add_parser("version")
    s.set_defaults(fn=cmd_version)
    return p


def main(argv=None):
    a = build_parser().parse_args(argv)
    sys.exit(a.fn(a))


if __name__ == "__main__":
    main()
