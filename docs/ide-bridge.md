# IDE Communication Bridge (MCP + HTTP/SSE)

Kakuin exposes **two complementary local bridge layers** inside the single Rust binary (zero new crates, MSRV `1.75`, pure `std` + `serde_json`):

1. **MCP Server (`kakuin mcp`)** — JSON-RPC 2.0 over stdio for AI agents inside Antigravity, Claude Code, Cursor, or VS Code.
2. **HTTP/SSE Extension Bridge (`kakuin ui`)** — Loopback `127.0.0.1` REST + Server-Sent Events server for IDE extensions (such as `extensions/vscode/`) and the `/office` workbench.

---

## 1. MCP Server (`kakuin mcp`)

Add to your IDE's `mcp_config.json` (Antigravity / Cursor / Claude Desktop):

```json
{
  "mcpServers": {
    "kakuin": {
      "command": "kakuin",
      "args": ["mcp", "--workdir", "/path/to/your/project"]
    }
  }
}
```

### Exposed Tools

| Tool                     | Purpose                                                                                     |
| :----------------------- | :------------------------------------------------------------------------------------------ |
| `kakuin_get_state`       | Full workspace state (`runs`, `tier`, `plan`, `verdicts`, `spec`, `trace`, `pending_inbox`) |
| `kakuin_jev`             | Classify task complexity and return handoff questions + suggested tier                      |
| `kakuin_plan`            | Generate DAG task plan for `low` \| `standard` \| `high`                                    |
| `kakuin_new_run`         | Create `.team/runs/<stamp>`, write `jev.json` + `plan.json`, emit `run_start`               |
| `kakuin_gate`            | Run deterministic checks from `.team/project.json`                                          |
| `kakuin_trace`           | Trace `AC-n` criteria in `SPEC.md` against `verdicts/*.json`                                |
| `kakuin_emit_event`      | Append normalized events into `.team/events.ndjson`                                         |
| `kakuin_inbox_read`      | Read pending/acked directives from Web UI & IDE                                             |
| `kakuin_inbox_ack`       | Acknowledge and optionally reply to a directive (idempotent)                                |
| `kakuin_get_workflows`   | Read user-configured workflows (`active_workflows`) and effective sub-agent roster          |
| `kakuin_report_activity` | Report live agent/sub-agent progress to Kakuin UI (optionally syncs task status)            |
| `kakuin_task_update`     | Update a run task status (`pending\|working\|pass\|fail\|veto\|rework`)                     |
| `kakuin_submit_verdict`  | Submit Maker≠Checker verdict with AC-n evidence                                             |
| `kakuin_update_spec`     | Update run `SPEC.md` and re-run AC trace                                                    |
| `kakuin_git_diff`        | Return current git diff, files, checkpoints, and live Spec Scope Guard status               |
| `kakuin_checkpoint`      | Pin a safe Git checkpoint ref under `refs/kakuin/checkpoints/*`                             |
| `kakuin_scope_check`     | Validate changed files against `allowed_paths` / `forbidden_paths`                          |
| `kakuin_worktree_list`   | List isolated Git worktrees managed under `.team/worktrees/`                                |
| `kakuin_worktree_create` | Create an isolated Git worktree on branch `kakuin/<id>`                                     |
| `kakuin_worktree_gate`   | Run deterministic `kakuin gate` inside a specific worktree                                  |

### Exposed Resources

- `kakuin://state`
- `kakuin://events`
- `kakuin://inbox`
- `kakuin://workflows`
- `kakuin://activity`

### Exposed Prompts

- `kakuin:apply-active-workflows` — injects all active workflows, steps, mandatory rules, and enabled sub-agents into the IDE agent context
- `workflow:<id>` — injects a specific workflow (e.g. `workflow:feature-tdd-gate`, `workflow:bugfix-rca`, `workflow:security-high-assurance`, or custom user workflows)

---

## 2. HTTP + SSE Extension Bridge (`kakuin ui`)

When `kakuin ui` starts, it generates a 128-bit session token and writes discovery files:

- `.team/.bridge_token` (mode `0600` on Unix)
- `.team/.bridge.json` (`version`, `protocol: "kakuin-bridge/1"`, `pid`, `host`, `port`, `url`, `token_file`, `started_at`)

### Auth & CORS

- **IDE / Extensions**: send `Authorization: Bearer <token>` (compared in constant time via `bridge::ct_eq`). Invalid Bearer tokens return `401`.
- **Same-origin / loopback Web UI**: send `X-Kakuin-UI: 1` from a loopback `Origin` (`127.0.0.1` / `localhost` / `vscode-webview://`).
- **DNS rebinding guard**: non-loopback `Host` headers are rejected with `403`.

### Endpoints

| Method | Path                                               | Purpose                                                                   |
| :----- | :------------------------------------------------- | :------------------------------------------------------------------------ |
| `GET`  | `/api/health`                                      | Liveness, protocol version, active IDE session count, pending inbox count |
| `GET`  | `/api/state[?run=ID]`                              | Full state snapshot including `ide_sessions` and `pending_inbox`          |
| `GET`  | `/api/stream[?since=OFFSET&once=1]`                | Real-time SSE stream (`Last-Event-ID` supported, 15s keepalive ping)      |
| `GET`  | `/api/events[?since=OFFSET]`                       | Byte-offset replay of `.team/events.ndjson`                               |
| `POST` | `/api/events`                                      | Append IDE event (`ide_save`, `ide_note`, etc.)                           |
| `GET`  | `/api/inbox[?status=pending\|acked\|all&role=...]` | Structured 2-way directive queue                                          |
| `POST` | `/api/message`                                     | Push directive to `INBOX.md` and `.team/.inbox_queue.json`                |
| `POST` | `/api/inbox/ack`                                   | Idempotent acknowledgment + optional reply (emits `inbox_ack`)            |
| `GET`  | `/api/ide/sessions`                                | List active registered IDE sessions (90s TTL)                             |
| `POST` | `/api/ide/register`                                | Register IDE extension session (emits `ide_connected`)                    |
| `POST` | `/api/ide/heartbeat`                               | Refresh session heartbeat, active file, and diagnostics                   |
| `POST` | `/api/runs`                                        | Create run & emit `run_start`                                             |
| `POST` | `/api/gate`                                        | Execute deterministic gate (mutex-protected)                              |
| `POST` | `/api/trace`                                       | Run AC evidence trace & emit `trace`                                      |

---

## 3. Companion Extension (`extensions/vscode/`)

Build and package the VS Code / Cursor / Antigravity / Windsurf extension (`.vsix`):

```bash
cd extensions/vscode
npm install
npm run compile
npm run package
```

Open `extensions/vscode` in VS Code and press **F5** to launch an Extension Development Host, or install `kakuin-ide-bridge.vsix` via **Extensions → Install from VSIX…** (or 1-click from Kakuin Desktop).

---

## 4. 1-Click IDE Connectors (`kakuin connect`) & Desktop App (`desktop/`)

Configure MCP stdio bridges idempotently (with `.bak-<stamp>` backups and existing server preservation) across 6 modern IDEs:

| IDE           | Scope     | Config File                                          | Format |
| :------------ | :-------- | :--------------------------------------------------- | :----- |
| `vscode`      | workspace | `.vscode/mcp.json` (`servers`, `type: "stdio"`)      | JSON   |
| `cursor`      | workspace | `.cursor/mcp.json` (`mcpServers`)                    | JSON   |
| `claude`      | workspace | `.mcp.json` (`mcpServers`)                           | JSON   |
| `antigravity` | user      | `~/.gemini/config/mcp_config.json` (`mcpServers`)    | JSON   |
| `windsurf`    | user      | `~/.codeium/windsurf/mcp_config.json` (`mcpServers`) | JSON   |
| `codex`       | workspace | `.codex/config.toml` (`# kakuin:mcp:begin/end`)      | TOML   |

```bash
kakuin connect status
kakuin connect vscode --dry-run
kakuin connect all
kakuin connect vscode --disconnect
```

### Desktop App (`desktop/`)

An Electron wrapper bundling the local `kakuin` binary and `.vsix` extension with:

- Multi-workspace sidebar manager (spawns `kakuin ui --port 0 --no-open` per active workspace)
- 1-click IDE Connect Hub (`GET /api/ide/connectors`, `POST /api/ide/connect`) + live sessions
- Docked `WebContentsView` workbenches (`/office/`, `/triage/`, `/gates/`, `/roles/`, `/setup/`) respecting `X-Frame-Options: DENY`
- Cloudflare Sync tab pairing local deterministic gates with `POST /api/gate/report` on Cloudflare D1
- System Tray support and cross-platform packaging (`.github/workflows/release-desktop.yml`)
