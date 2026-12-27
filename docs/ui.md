# Web UI & interactive workbench

`kakuin ui [--workdir .] [--port 8765] [--no-open]` serves the embedded Next.js static export from `site/out/` on `127.0.0.1` and exposes the local API for `.team/runs/*` and `.team/events.ndjson`. The same `site/out/` build deploys directly to Cloudflare Workers Static Assets with no server code required.

- **Bilingual landing page (`/`):** EN/VI Washi Editorial × 16-bit Pixel Craft design featuring a living Three.js GLSL hero scene (`sunset`, `morning`, `day`, `night`), liquid-glass navigation pills, Kakuin workflow pillars, and quickstart modal.
- **Interactive workbench sub-pages:**
  - `/triage` — JEV risk classification, ambiguity detection, and DAG wave preview.
  - `/gates` — Deterministic gate check matrix and `SPEC.md` AC-to-evidence tracer.
  - `/roles` — Core & experimental role directory with maker/checker separation and veto authority.
  - `/setup` — IDE target file generator preview (`claude`, `codex`, `antigravity`, `generic`).
  - `/office` — Interactive Main Agent ↔ Sub-Agent Command Center simulating task dispatch, VETO checkpoints, bounded rework, and `角印` seal signing.
- **Live REST + SSE client (`site/lib/kakuinApi.ts`):** All 5 workbench pages connect directly to the live backend APIs (`/api/jev`, `/api/runs`, `/api/gate`, `/api/trace`, `/api/roles`, `/api/doctor`, `/api/stream`) on either the local `kakuin ui` server (`http://127.0.0.1:8765`) or a Cloudflare Workers deployment. When the backend is unreachable, pages display `<BackendOfflineCard />` with a Retry button instead of falling back to mock data.

## Development

```bash
cd site && npm ci
npm run dev        # http://localhost:3001 (standalone interactive mode)
npm run typecheck && npm run build   # writes site/out
cargo build --release                # re-embeds site/out
```

`site/out` is committed on purpose so `cargo install --git` works without Node.

Security: the local server binds `127.0.0.1`, rejects requests whose `Host` is not loopback (DNS rebinding), and guards every `POST` endpoint with a required `X-Kakuin-UI: 1` header plus loopback `Origin` verification (CSRF protection). `POST /api/gate` uses an in-process lock (`409` if already running). Static hosting does not execute any local CLI commands.
