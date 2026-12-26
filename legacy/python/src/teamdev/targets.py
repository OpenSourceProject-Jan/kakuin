# -*- coding: utf-8 -*-
"""
Sinh file gốc (native) cho từng IDE/CLI AI từ MỘT nguồn duy nhất (teamdev/data).

Đã đối chiếu với tài liệu công khai (xem docs/TARGETS.md):
  claude       .claude/skills/<n>/SKILL.md, .claude/agents/<n>.md, CLAUDE.md, AGENTS.md
  codex        .agents/skills/<n>/SKILL.md, .codex/agents/<n>.toml, .codex/config.toml, AGENTS.md
  antigravity  .agents/skills/<n>/SKILL.md, AGENTS.md  (vai trò nằm ở .team/roles, giao qua invoke_subagent)
  generic      .agents/skills/<n>/SKILL.md, AGENTS.md  (công cụ nào đọc chuẩn Agent Skills / AGENTS.md)
"""
import json
import re
from pathlib import Path

from . import engine

PKG = engine.PKG
DATA = PKG / "data"
CLI = "python .team/team-dev.py"
TARGETS = ("claude", "codex", "antigravity", "generic")
SKILLS = ("team-dev", "team-spec", "team-plan", "team-verify", "team-review")
MD_BEGIN, MD_END = "<!-- team-dev:begin -->", "<!-- team-dev:end -->"
TOML_BEGIN, TOML_END = "# team-dev:begin", "# team-dev:end"

ROLE_DESC = {
    "requirements": "Viết SPEC.md rõ ràng với Acceptance Criteria có ID từ requirement đã được làm rõ.",
    "architect": "Viết Design Doc và hợp đồng API (goals/non-goals, alternatives, cross-cutting) trước khi code.",
    "implementer": "Hiện thực thiết kế bằng các thay đổi nhỏ, mỗi thay đổi một mục đích, có mô tả what/why.",
    "test-engineer": "Viết test từ SPEC và hợp đồng API, độc lập với người viết code; ưu tiên test nhỏ, ổn định.",
    "verifier": "Kiểm chứng độc lập: chạy lại trên bản sạch, bắt flaky, lập ma trận AC -> bằng chứng.",
    "reviewer": "Review code độc lập từ diff + SPEC theo 8 mục; có quyền veto khi có blocker.",
    "security": "Threat model (STRIDE) ở pha thiết kế và kiểm chứng biện pháp trên code thật; có quyền veto.",
    "sre-release": "Rà soát vận hành sớm, lập PRR, runbook và kế hoạch rollout/rollback; có quyền veto.",
}
READ_ONLY_ROLES = {"reviewer"}


# --------------------------------------------------------------------------
# Render
# --------------------------------------------------------------------------
def render_skill(name, target):
    text = (DATA / "skills" / name / "SKILL.md").read_text(encoding="utf-8").replace("{{CLI}}", CLI)
    text = text.rstrip() + "\n\n> Ghi chú: nếu máy không có lệnh `python`, dùng `python3` (hoặc `py` trên Windows).\n"
    if target == "claude":  # Claude Code: skill hiện thành lệnh /name
        head, sep, rest = text.partition("\n---\n")
        text = head + "\nuser-invocable: true" + sep + rest
    return text


def agents_block():
    return "\n".join([
        MD_BEGIN,
        "## Team Dev (đội AI agent theo role)",
        "Dự án dùng Kakuin. Lệnh: `/team-dev` (Codex: `$team-dev`), `/team-spec`, `/team-plan`, `/team-verify`, `/team-review`.",
        "- Runtime ở `.team/`. Lệnh xác định: `%s <jev|plan|gate|trace|new-run|doctor>`." % CLI,
        "- Lệnh kiểm tra (build/lint/test/...) cấu hình ở `.team/project.json`; chưa cấu hình nghĩa là chưa kiểm chứng.",
        "- Không báo \"xong\" khi chưa có bằng chứng mới; người làm khác người kiểm.",
        MD_END, ""])


def role_prompt(role, rdef):
    h = DATA
    return ((h / rdef["prompt"]).read_text(encoding="utf-8").rstrip() + "\n\n---\n"
            + (h / "roles" / "_common.md").read_text(encoding="utf-8"))


def claude_agent(role, rdef):
    tools = "tools: Read, Grep, Glob, Bash\n" if role in READ_ONLY_ROLES else ""
    desc = "Dùng khi Main Agent của team-dev giao task role %s. %s" % (role, ROLE_DESC[role])
    return ("---\nname: team-%s\ndescription: %s\n%s---\n\n%s" % (role, json.dumps(desc, ensure_ascii=False), tools,
                                                                    role_prompt(role, rdef)))


def toml_string(text):
    if "'''" not in text:
        return "'''\n" + text + "\n'''"
    esc = text.replace("\\", "\\\\").replace('"""', '\\"\\"\\"')
    return '"""\n' + esc + '\n"""'


def codex_agent(role, rdef):
    name = "team_" + role.replace("-", "_")
    desc = "Dùng khi Main Agent của team-dev giao task role %s. %s" % (role, ROLE_DESC[role])
    sandbox = "read-only" if role in READ_ONLY_ROLES else "workspace-write"
    return ("name = %s\ndescription = %s\nsandbox_mode = %s\ndeveloper_instructions = %s\n"
            % (json.dumps(name), json.dumps(desc, ensure_ascii=False), json.dumps(sandbox),
               toml_string(role_prompt(role, rdef))))


def detect_commands(root):
    c = {}
    pj = root / "package.json"
    if pj.exists():
        try:
            scripts = json.loads(pj.read_text(encoding="utf-8")).get("scripts", {})
        except Exception:
            scripts = {}
        for n in ("build", "lint", "test"):
            if n in scripts:
                c[n] = "npm test" if n == "test" else "npm run %s" % n
    py = " ".join((root / f).read_text(encoding="utf-8", errors="ignore") for f in
                  ("pyproject.toml", "requirements.txt", "requirements-dev.txt") if (root / f).exists())
    if "pytest" in py:
        c.setdefault("test", "python -m pytest -q")
    if (root / "go.mod").exists():
        c.setdefault("build", "go build ./...")
        c.setdefault("test", "go test ./...")
    if (root / "Cargo.toml").exists():
        c.setdefault("build", "cargo build")
        c.setdefault("test", "cargo test")
        c.setdefault("lint", "cargo clippy -- -D warnings")
    return c


def detect_targets(root):
    t = []
    if (root / ".claude").exists() or (root / "CLAUDE.md").exists():
        t.append("claude")
    if (root / ".codex").exists():
        t.append("codex")
    if (root / ".gemini").exists() or (root / "GEMINI.md").exists():
        t.append("antigravity")
    return t or ["claude", "codex", "antigravity"]


# --------------------------------------------------------------------------
# Kế hoạch cài đặt: danh sách (kind, relpath, content)
#   file   : ghi nếu chưa có; khác nội dung -> .proposed (trừ --force)
#   block  : chèn/thay khối có marker, giữ nguyên phần còn lại
#   once   : chỉ tạo nếu chưa có (không bao giờ ghi đè)
# --------------------------------------------------------------------------
def build_plan(root, targets):
    root = Path(root)
    items = []
    roles, _ = engine.role_table()

    # runtime dùng chung
    for d in engine.RUNTIME_DIRS:
        for f in sorted((DATA / d).rglob("*")):
            if f.is_file() and "__pycache__" not in f.parts:
                items.append(("file", ".team/" + f.relative_to(DATA).as_posix(), f.read_text(encoding="utf-8")))
    items.append(("file", ".team/hook.py", (DATA / "hook.py").read_text(encoding="utf-8")))
    items.append(("file", ".team/main_agent.md", (DATA / "main_agent.md").read_text(encoding="utf-8")))
    for f in sorted(PKG.glob("*.py")):
        items.append(("file", ".team/_vendor/teamdev/" + f.name, f.read_text(encoding="utf-8")))
    items.append(("file", ".team/team-dev.py", LAUNCHER))
    items.append(("file", ".team/.gitignore", "runs/\n_vendor/__pycache__/\n_vendor/teamdev/__pycache__/\n"))
    det = detect_commands(root)
    proj = {"_note": "Mỗi check là MỘT lệnh shell chạy ở gốc dự án; exit code 0 là pass. Đặt ngưỡng (coverage...) trong chính lệnh. "
                     "Check thiếu = chưa kiểm chứng. Các lệnh dưới đây chỉ là gợi ý tự động, hãy kiểm tra và bổ sung "
                     "(coverage, sast, sca).",
            "_detected": sorted(det), "commands": det}
    items.append(("once", ".team/project.json", json.dumps(proj, ensure_ascii=False, indent=2) + "\n"))

    items.append(("block", "AGENTS.md", agents_block()))

    skill_dirs = set()
    if "claude" in targets:
        for s in SKILLS:
            items.append(("file", ".claude/skills/%s/SKILL.md" % s, render_skill(s, "claude")))
        for r, rdef in roles.items():
            items.append(("file", ".claude/agents/team-%s.md" % r, claude_agent(r, rdef)))
        items.append(("block", "CLAUDE.md", MD_BEGIN + "\n@AGENTS.md\n" + MD_END + "\n"))
    if set(targets) & {"codex", "antigravity", "generic"}:
        skill_dirs.add(".agents/skills")
    for base in sorted(skill_dirs):
        for s in SKILLS:
            items.append(("file", "%s/%s/SKILL.md" % (base, s), render_skill(s, "generic")))
    if "codex" in targets:
        for r, rdef in roles.items():
            items.append(("file", ".codex/agents/team_%s.toml" % r.replace("-", "_"), codex_agent(r, rdef)))
        items.append(("block", ".codex/config.toml",
                      TOML_BEGIN + "\n[agents]\nmax_threads = 6\nmax_depth = 1\n" + TOML_END + "\n"))
    # loại trùng (cùng đường dẫn phải cùng nội dung)
    seen, out = {}, []
    for k, p, c in items:
        if p in seen:
            if seen[p] != c:
                raise RuntimeError("Xung đột nội dung sinh ra cho %s" % p)
            continue
        seen[p] = c
        out.append((k, p, c))
    return out


LAUNCHER = '''#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Launcher của Kakuin (sinh tự động). Chạy: python .team/team-dev.py <lệnh>"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
os.environ.setdefault("TEAM_DEV_HOME", HERE)
sys.path.insert(0, os.path.join(HERE, "_vendor"))

from teamdev.cli import main  # noqa: E402

if __name__ == "__main__":
    main()
'''


# --------------------------------------------------------------------------
# Áp dụng
# --------------------------------------------------------------------------
def _replace_block(existing, block, begin, end):
    pat = re.compile(re.escape(begin) + r".*?" + re.escape(end) + r"\n?", re.S)
    if pat.search(existing):
        return pat.sub(lambda m: block, existing, count=1)
    sep = "" if (not existing or existing.endswith("\n\n")) else ("\n" if existing.endswith("\n") else "\n\n")
    return existing + sep + block


def apply_plan(root, items, force=False, dry_run=False):
    root, report = Path(root), []
    for kind, rel, content in items:
        path = root / rel
        exists = path.exists()
        if kind == "once":
            status = "kept" if exists else "created"
            if not exists and not dry_run:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content, encoding="utf-8")
        elif kind == "block":
            if rel.endswith(".toml"):
                cur = path.read_text(encoding="utf-8") if exists else ""
                outside = re.sub(re.escape(TOML_BEGIN) + r".*?" + re.escape(TOML_END) + r"\n?", "", cur, flags=re.S)
                if re.search(r"^\[agents\]", outside, re.M):
                    report.append(("manual", rel + "  (đã có [agents]; hãy tự đặt max_threads / max_depth nếu cần)"))
                    continue
                begin, end = TOML_BEGIN, TOML_END
            else:
                begin, end = MD_BEGIN, MD_END
            cur = path.read_text(encoding="utf-8") if exists else ""
            new = _replace_block(cur, content, begin, end)
            status = "unchanged" if new == cur else ("updated" if exists else "created")
            if status != "unchanged" and not dry_run:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(new, encoding="utf-8")
        else:  # file
            if not exists:
                status = "created"
            elif path.read_text(encoding="utf-8") == content:
                status = "unchanged"
            elif force:
                status = "updated"
            else:
                status = "conflict"
            if not dry_run:
                if status in ("created", "updated"):
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text(content, encoding="utf-8")
                elif status == "conflict":
                    prop = path.with_name(path.name + ".proposed")
                    prop.write_text(content, encoding="utf-8")
        report.append((status, rel))
    return report
