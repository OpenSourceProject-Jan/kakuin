# Events and hooks
All sources append JSON lines to `.team/events.ndjson`; the UI replays them (`/api/events?since=<byte offset>`).

| `type` | Source | Key fields |
|---|---|---|
| `run_start`, `run_end` | engine, `new-run`, agent | `run`, `task`, `tier`, `ok`, `code` |
| `task_start`, `task_end` | engine, `kakuin event` | `task`, `role`, `mode`, `status`, `summary`, `evidence[]` |
| `gate` | engine, `gate`, UI | `tier`, `results{check: pass\|fail\|unverified}` |
| `trace` | UI (`POST /api/trace`) | `run`, `ok`, `missing[]`, `vetoed[]` |
| `rework` | engine | `round`, `reset[]` (task ids returned to pending) |
| `tool` | hooks | `role`, `tool`, `phase` (start/end/fail), `detail` (<=80 chars) |
| `agent_start`, `agent_end` | hooks | `role`, `agent` |
| `prompt`, `turn_end`, `session`, `notify` | hooks | `role`, `text`/`kind` |
| `user_message` | UI (`POST /api/message`) | `role`, `text`, `kind` (`directive`/`reply`/`note`), `run`, `inbox` |

## Hooks
`kakuin hooks install` registers `kakuin hook <claude|antigravity>` (single binary, ~1.5 ms, always exits 0):
- **Claude Code:** `.claude/settings.local.json` (or `settings.json` with `--shared`); events SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, SubagentStart/Stop, Notification, Stop, SessionEnd. Role comes from `agent_type` (`team-<role>`).
- **Antigravity:** `.agents/hooks.json`, group `team-dev`; events SessionStart, PreToolUse, PostToolUse, Stop. Sub-agent roles are inferred from `invoke_subagent` arguments and the `# Role: <name>` line in the delegated prompt; there is no sub-agent-stop or approval-wait event, so completion relies on `kakuin event`.

Privacy: only the first 80 characters of a command/path are stored; set `KAKUIN_HOOK_DETAIL=0` to store none. Hook commands use absolute paths of your machine, so do not commit installed hook files. Official references: see [targets.md](targets.md).
