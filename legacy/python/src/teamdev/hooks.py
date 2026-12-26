# -*- coding: utf-8 -*-
"""Cài/gỡ hook cho Claude Code và Antigravity: có sao lưu, chỉ đụng vào mục của team-dev (nhận biết qua đường dẫn .team/hook.py)."""
import json
import shutil
import sys
import time

from . import engine

CLAUDE = {"SessionStart": None, "UserPromptSubmit": None, "PreToolUse": "*", "PostToolUse": "*", "PostToolUseFailure": "*",
          "SubagentStart": "*", "SubagentStop": "*", "Notification": None, "Stop": None, "SessionEnd": None}
GROUP = "team-dev"


def _script(root):
    dst, src = root / ".team" / "hook.py", engine.PKG / "data" / "hook.py"
    if src.exists():
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
    if not dst.exists():
        raise SystemExit("Thiếu .team/hook.py (chạy `team-dev init` từ bản cài đặt).")
    return dst


def _ours(g):
    return any(".team" in h.get("command", "") and "hook.py" in h.get("command", "") for h in (g.get("hooks", []) if isinstance(g, dict) else []))


def _load(p):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() and p.read_text(encoding="utf-8").strip() else {}


def _save(p, cfg, dry):
    if dry:
        return
    if p.exists():
        shutil.copyfile(p, p.with_name(p.name + ".bak-" + time.strftime("%Y%m%d-%H%M%S")))
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def path(ai, root, shared=False):
    if ai == "claude":
        return root / ".claude" / ("settings.json" if shared else "settings.local.json")
    return root / ".agents" / "hooks.json"


def install(ai, root, shared=False, dry=False):
    script, p = _script(root), path(ai, root, shared)
    cfg, cmd = _load(p), '"%s" "%s" %s' % (sys.executable, script, ai)
    h = lambda: {"type": "command", "command": cmd, "timeout": 10}  # noqa: E731
    if ai == "claude":
        hooks = cfg.setdefault("hooks", {})
        for ev, m in CLAUDE.items():
            g = {"hooks": [h()]}
            if m:
                g["matcher"] = m
            hooks[ev] = [x for x in hooks.get(ev, []) if not _ours(x)] + [g]
    else:
        cfg[GROUP] = {"PreToolUse": [{"matcher": "*", "hooks": [h()]}], "PostToolUse": [{"matcher": "*", "hooks": [h()]}],
                      "SessionStart": [h()], "Stop": [h()]}
    _save(p, cfg, dry)
    return "%s: đã cài hook vào %s%s" % (ai, p, " (dry-run)" if dry else "")


def uninstall(ai, root, shared=False, dry=False):
    p = path(ai, root, shared)
    if not p.exists():
        return "%s: không có %s" % (ai, p)
    cfg = _load(p)
    if ai == "claude":
        hooks = cfg.get("hooks", {})
        for ev in list(hooks):
            hooks[ev] = [g for g in hooks[ev] if not _ours(g)]
            if not hooks[ev]:
                del hooks[ev]
        if not hooks:
            cfg.pop("hooks", None)
    else:
        cfg.pop(GROUP, None)
    _save(p, cfg, dry)
    return "%s: đã gỡ hook của team-dev khỏi %s" % (ai, p)


def status(ai, root, shared=False):
    p = path(ai, root, shared)
    cfg = _load(p) if p.exists() else {}
    on = (any(_ours(g) for gs in cfg.get("hooks", {}).values() for g in gs) if ai == "claude" else GROUP in cfg)
    return "%s: %s (%s)" % (ai, "ĐÃ CÀI" if on else "chưa cài", p)
