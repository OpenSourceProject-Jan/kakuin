#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Bộ chuyển sự kiện hook (chỉ stdlib, luôn exit 0): Claude Code / Antigravity -> .team/events.ndjson.
Dùng: python hook.py claude|antigravity  (JSON của hook đọc từ stdin). TEAM_DEV_HOOK_DETAIL=0 để không ghi chi tiết lệnh."""
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROLES = {"requirements", "architect", "implementer", "test-engineer", "verifier", "reviewer", "security", "sre-release"}
DETAIL = os.environ.get("TEAM_DEV_HOOK_DETAIL", "1") != "0"
STATE = os.path.join(HERE, ".hook_state.json")


def role_of(name):
    r = re.sub(r"^team[-_]", "", str(name or "")).replace("_", "-")
    return r if r in ROLES else None


def role_in(text):
    m = re.search(r"#\s*Role:\s*([a-z][a-z-]*)", str(text or ""))
    return role_of(m.group(1)) if m else None


def brief(args):
    if not DETAIL or not isinstance(args, dict):
        return ""
    for k in ("command", "CommandLine", "file_path", "Path", "path", "pattern", "query", "description", "url"):
        if args.get(k):
            return str(args[k]).replace("\n", " ")[:80]
    return ""


def emit(type, **f):
    f.update(type=type, ts=round(time.time(), 3))
    with open(os.path.join(HERE, "events.ndjson"), "a", encoding="utf-8") as fh:
        fh.write(json.dumps(f, ensure_ascii=False) + "\n")


def claude(d):
    ev, at = d.get("hook_event_name"), d.get("agent_type")
    role = role_of(at) or ("agent" if d.get("agent_id") else "main")
    if ev in ("SubagentStart", "SubagentStop"):
        emit("agent_start" if ev == "SubagentStart" else "agent_end", role=role_of(at) or at, agent=d.get("agent_id"), src="claude")
    elif ev in ("PreToolUse", "PostToolUse", "PostToolUseFailure"):
        emit("tool", role=role, tool=d.get("tool_name"), phase={"PreToolUse": "start", "PostToolUse": "end"}.get(ev, "fail"),
             detail=brief(d.get("tool_input")), src="claude")
    elif ev == "UserPromptSubmit":
        emit("prompt", role="main", text=str(d.get("prompt", ""))[:140] if DETAIL else "", src="claude")
    elif ev == "Notification":
        emit("notify", role=role, kind=d.get("notification_type"), text=str(d.get("message", ""))[:140], src="claude")
    elif ev == "Stop":
        emit("turn_end", role=role, src="claude")
    elif ev in ("SessionStart", "SessionEnd"):
        emit("session", phase=ev, src="claude")


def antigravity(d):
    ev, conv = d.get("hookEventName"), d.get("conversationId")
    sub = conv != (d.get("rootConversationId") or conv)
    try:
        st = json.load(open(STATE, encoding="utf-8"))
    except Exception:
        st = {}
    role = st.get(conv)
    if not role and role_in(d.get("lastUserInput")):  # prompt giao cho sub-agent chứa "# Role: <tên>"
        role = st[conv] = role_in(d.get("lastUserInput"))
        json.dump(st, open(STATE, "w", encoding="utf-8"))
    role = role or ("agent" if sub else "main")
    tc = d.get("toolCall") or {}
    if ev in ("PreToolUse", "PostToolUse"):
        if ev == "PreToolUse" and tc.get("name") == "invoke_subagent":
            for s in (tc.get("args") or {}).get("Subagents") or []:
                emit("agent_start", role=role_of(s.get("TypeName")) or role_of(s.get("Role")) or role_in(s.get("Prompt")) or s.get("TypeName"), src="antigravity")
        emit("tool", role=role, tool=tc.get("name"), phase="start" if ev == "PreToolUse" else ("fail" if d.get("error") else "end"),
             detail=brief(tc.get("args")), src="antigravity")
    elif ev == "Stop":
        emit("turn_end", role=role, src="antigravity")
    elif ev == "SessionStart":
        emit("session", phase=ev, src="antigravity")


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        {"claude": claude, "antigravity": antigravity}[src](json.load(sys.stdin))
    except Exception:
        pass  # hook không bao giờ được làm hỏng phiên của agent
    if src == "antigravity":
        sys.stdout.write("{}")
    sys.exit(0)


if __name__ == "__main__":
    main()
