# Architecture

```text
.github/                  CI/release/deploy workflows, templates, and community health files
data/                     Single source of truth: config, roles, templates, schemas, skills, main_agent.md
scripts/                  Repository utility scripts (make_assets.mjs, check-branch-name.mjs)
build.rs                  Embeds data/ and site/out/ into the Rust binary (include_bytes!)
legacy/python/            Frozen v0.1 reference; still holds the headless orchestrator

Rust CLI & Backend (src/) — Strict 5-Layer Acyclic DAG (Ports & Adapters):
  L0  src/core/           util.rs, security.rs — pure helpers, token/ct_eq, ID validators (no internal deps)
  L1  src/domain/         engine.rs, hooks.rs, init.rs — deterministic rules, gates, trace, JEV, generators
  L2  src/infra/          db.rs, bridge.rs — transactional JSON DB, IDE session registry, 2-way inbox (db -/-> bridge)
  L2.5 src/app/           workflow.rs — shared use-case orchestration (state, runs, roles, doctor composition)
  L3  src/adapters/       http/{mod,protocol,sse,routes}.rs & mcp/mod.rs — isolated sibling adapters
  Entry  src/main.rs      CLI argument dispatch only

Cloudflare Free-Tier Backend (cloudflare/src/) — Strict Layered Edge Worker:
  L0   env.ts             Env bindings contract, constants, JSON helpers
  L1   domain/engine.ts   Pure deterministic parity engine (zero runtime/storage imports)
  L1.5 http/security.ts   CORS, constant-time Bearer auth, CSRF guards, validation
  L2   infra/store.ts     D1 / Workers KV / optional R2 persistence queries
  L3   routes/reads.ts    GET /api/* + SSE stream (isolated from writes.ts)
  L3   routes/writes.ts   POST / PUT / PATCH /api/* (isolated from reads.ts)
  Entry index.ts          Thin router & static asset fallback (env.ASSETS)

Frontend (site/) — Next.js App Router (static export -> site/out):
  site/lib/content/       Pure bilingual copy (no React/API deps)
  site/lib/engine/        Pure role/tier metadata (no React/API deps)
  site/lib/kakuinApi.ts   Typed REST + SSE client
  site/components/ui/     Reusable primitives (never import from app/)
  site/app/               Route pages composing workbench + layout + ui
```

## Automated Boundary Fitness Tests

Every layer invariant above is enforced automatically during tests — circular or upward imports fail the build:

- **Rust**: `tests/integration/architecture.rs` (5 tests via `cargo test --test '*'`)
- **Cloudflare**: `cloudflare/tests/unit/boundaries.test.ts` (4 tests via `npm run test:unit`)
- **Frontend**: `site/tests/unit/boundaries.test.mjs` (3 tests via `npm run test:unit`)

## Dependency Rules

1. Dependencies point **strictly downward**: `core <- domain <- infra <- app <- adapters`.
2. Within `infra`, `bridge` may call `db`, never the reverse (`db` uses `core::security`).
3. Sibling adapters (`adapters/http` vs `adapters/mcp`, and `routes/reads.ts` vs `routes/writes.ts`) never import each other; shared logic lives in `app/workflow.rs` or `infra/store.ts`.
4. **Why Rust + Next.js:** the hook runs on every tool call, so start-up time and a single minimal-dependency binary matter; the UI is an interactive web workbench with a live WebGL/GLSL hero served from the binary or Cloudflare Workers Static Assets.
5. **Safe updates:** generators never overwrite edited files (`.proposed`), replace only marker blocks, never touch `.team/project.json`, and back up user config before editing hooks.
6. **Principles:** evidence over claims; maker ≠ checker; bounded rework; unverified is not passed; zero new dependencies (MSRV `1.75`).
