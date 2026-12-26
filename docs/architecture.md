# Architecture

```
.github/              CI/release workflows, templates, and community health files
data/                 single source of truth: config, roles, templates, schemas, skills, main_agent.md
scripts/              repository utility scripts (make_assets.mjs, check-branch-name.mjs)
src/main.rs           CLI dispatch (hand-rolled argument parsing, no framework)
src/init.rs           `init` / `doctor`: generate per-tool files (claude / codex / antigravity / generic)
src/engine.rs         tiers & plan, deterministic gates, AC tracing, JEV heuristic
src/hooks.rs          `hook` forwarder (Claude Code, Antigravity) + safe install/uninstall
src/server.rs         127.0.0.1 HTTP server (std::net): embedded UI + /api/state + /api/events
src/util.rs           embedded data, JSON helpers, append-only event log
build.rs              embeds data/ and site/out/ into the binary (include_bytes!)
site/                 Next.js (App Router, static export) bilingual UI & workbench -> site/out
legacy/python/        frozen v0.1 reference; still has the headless orchestrator
        | kakuin init
<project>/.team/      config, roles, templates, schemas, project.json, runs/, events.ndjson
<project>/.claude/ .agents/ .codex/ AGENTS.md CLAUDE.md   native files per tool
```

**Division of labour:** JEV decides finite choices; the host LLM writes specs, plans and does the role work; deterministic code (`gate`, `trace`) decides pass/fail. Inside an IDE the skills drive the flow and call `kakuin`.

**Why Rust + Next.js:** the hook runs on every tool call, so start-up time and a single dependency-free binary matter (see the README numbers); the UI is an interactive web workbench with a live WebGL/GLSL hero, where the React/TypeScript ecosystem and a typed build are the better tool. The two meet only through JSON endpoints (`/api/state`, `/api/events`, and CSRF-guarded POST routes), and `site/out` can also be hosted standalone on Cloudflare Workers Static Assets.

**Safe updates:** generators never overwrite edited files (`.proposed`), replace only marker blocks, never touch `.team/project.json`, and back up user config before editing hooks.

**Principles:** evidence over claims; maker ≠ checker; bounded rework; unverified is not passed; minimal dependencies (one crate pinned to a Rust 1.75-compatible range).
