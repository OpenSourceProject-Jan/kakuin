# Kakuin IDE Bridge (VS Code / Cursor / Antigravity)

Lightweight companion extension (zero runtime dependencies) that connects your IDE directly to the local Rust `kakuin ui` HTTP/SSE backend.

## Build

```bash
cd extensions/vscode
npm install
npm run compile
```

Press **F5** inside VS Code to launch an Extension Development Host targeting your Kakuin workspace.

## How it works

1. Start `kakuin ui` in your project root. It writes `.team/.bridge.json` and `.team/.bridge_token`.
2. The extension automatically discovers the bridge, registers via `POST /api/ide/register`, sends 30s heartbeats with active file & diagnostic counts, and listens on `GET /api/stream` (SSE).
3. Directives sent from `/office` pop actionable notifications with 1-click **Acknowledge / Reply** (`POST /api/inbox/ack`), which update `/office` in real time.

## Commands

- `Kakuin: Connect / Reconnect Bridge`
- `Kakuin: Run Deterministic Gate`
- `Kakuin: Trace AC Evidence`
- `Kakuin: Check Pending Inbox Directives`
- `Kakuin: Open Office Workbench`
