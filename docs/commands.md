# CLI reference
Every command accepts `--workdir DIR` (default: current directory).

| Command | Purpose | Exit codes |
|---|---|---|
| `init [path] [--ai ...] [--force] [--dry-run] [-v]` | Install skills, sub-agents and the `.team/` runtime. Never overwrites edited files (writes `.proposed`); replaces only marked blocks in `AGENTS.md`, `CLAUDE.md`, `.codex/config.toml`; never overwrites `.team/project.json`. `--ai`: `claude,codex,antigravity,generic`, `auto` (default) or `all`. | 0 |
| `doctor [path]` | Validate install (configs, skills, agents, tier checks configured) | 0 ok, 1 failures |
| `jev --task T` | Typed triage as JSON; `handoff` lists answers the host agent must decide | 0 |
| `plan --tier T [--json]` | Default DAG, parallel waves, veto roles, unconfigured checks | 0 |
| `gate --tier T [--allow-unverified] [--json]` | Run build/lint/test/... from `.team/project.json` | 0 pass, 1 fail/unverified |
| `trace --spec S --verdicts D [--json]` | Every AC needs `test`/`log` evidence from a passing verdict | 0, 1 missing/invalid/failing, 2 vetoed |
| `new-run` | Create `.team/runs/<stamp>/verdicts` and emit `run_start` | 0 |
| `event --type T [--task --role --status --summary --run]` | Append an event (agents call this so the UI updates) | 0 |
| `hooks install\|uninstall\|status [--ai claude,antigravity\|all] [--shared] [--dry-run]` | Manage hooks (backups, marked entries) | 0 |
| `hook <claude\|antigravity>` | Hook entry point (reads JSON on stdin, always exits 0) | 0 |
| `ui [--port 8765] [--no-open]` | Local web UI & workbench (embedded `site/out`) | - |

Not yet in the Rust CLI: `run` (headless orchestration) - see `legacy/python`.

`.team/project.json` lists one shell command per check; exit code 0 means pass. Put thresholds in the command itself (e.g. `pytest --cov-fail-under=90`). Checks run through `sh -c` (`cmd /C` on Windows) with a 15-minute timeout.
