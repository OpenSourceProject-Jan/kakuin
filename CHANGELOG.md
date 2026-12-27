# Changelog

All notable changes are documented here. Format: [Keep a Changelog](https://keepachangelog.com/), versioning: [SemVer](https://semver.org/).

## [Unreleased]

### Changed

- **Docker hardening** (`Dockerfile`, `.dockerignore`, `docker-compose.yml`): rewrote to a BuildKit multi-stage Alpine/musl build with npm/Cargo cache mounts, Cargo dependency pre-compilation, non-root runtime user (`10001:10001`), OCI labels, BusyBox `wget` healthcheck, tighter root-anchored `.dockerignore`, and hardened Compose defaults (`init`, `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, `tmpfs /tmp`).
- **CI stability & runner optimization** (`.github/workflows/ci.yml`, `.github/workflows/macos.yml`, `.github/workflows/release.yml`, `.github/dependabot.yml`): added path-aware change filtering (`changes` job, including `site/out/` for Rust embedding), PR `concurrency` cancellation, a `ci-pass` aggregate gate, explicit `timeout-minutes`, `workflow_dispatch`, Rust cache for `msrv` and `release`, Node 24-compatible `v7`/`v8` GitHub Actions upgrades, grouped Dependabot `github-actions` updates, and a dedicated Rust-only/weekly `macos.yml` workflow so macOS arm64 queue cancellations do not turn primary CI red.
- **Root Markdown organization**: kept essential root Markdown files (`README.md`, `CHANGELOG.md`, `AGENTS.md`) at root, community health files in `.github/`, and moved `README.vi.md`, `ROADMAP.md`, and `THIRD_PARTY_NOTICES.md` into `docs/` alongside the technical guides.
- **Repository layout cleanup**: moved community health files (`CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `GOVERNANCE.md`, `SECURITY.md`, `SUPPORT.md`) into `.github/`, renamed `tools/` → `scripts/`, grouped `site/components/` into `{landing,layout,ui,workbench}/` and `site/lib/` into `{content,engine}/`, removed unused `site/lib/useReveal.ts`, added `docs/README.md`, and updated stale `web/` paths in `.dockerignore`, `.pre-commit-config.yaml`, and `.gitignore`.
- **Single embedded UI (`site/` → `site/out/`)**: removed the legacy 3D office directory (`web/`, including Kenney `.glb` models) and rewired `build.rs`, `src/server.rs`, `src/main.rs`, `Cargo.toml`, `Dockerfile`, `Makefile`, `.github/workflows/ci.yml`, `.gitignore`, and docs to embed the bilingual Next.js landing page & 5-page interactive workbench from `site/out/`.
- **Static MIME & Cloudflare readiness**: added `jpg`/`jpeg`, `webp`, and `woff` MIME types (removing unused `glb`/`gltf`) in `src/server.rs`, and restricted `site/lib/liveApi.ts` loopback probing to `127.0.0.1`/`localhost` (excluding dev port `3001`) so static deployments on Cloudflare emit no `/api/state` 404 noise.

### Added

- **Full Docker project packaging** (`Dockerfile`, `docker-bake.hcl`, `docker-compose.yml`, `.env.example`, `Makefile`, `docs/docker.md`, `.github/workflows/ci.yml`): added `web-deps`, `site-dev`, `rust-deps`, `verify` (`rustfmt`, `clippy -D warnings`, `cargo test --locked`), and `artifacts` (`bin/kakuin` + `site-out/`) targets with `runtime` kept as the default stage; Compose `cli` and `dev` profiles; `docker-*` Make helpers; Buildx Bake config (including multi-arch `release`); and a CI `docker` job validating Compose, Bake, `verify`, and hardened `runtime`.
- **Pixel-Craft Torii × Hanko emblem (`assets/`, `scripts/make_assets.mjs`, `site/app/icon.svg`)**: replaced the checkmark seal with a bespoke 32×32 neo-pixel beveled Japanese Torii gate inside an obsidian squircle with cinnabar seal border and glowing emerald/gold open portal, paired with the filled geometric `kakuin` wordmark, chamfered `i` seal dot, and `角印` chop badge.
- **Brand identity redesign (`assets/`, `scripts/make_assets.mjs`, `site/app/icon.svg`)**: replaced thin single-stroke lettering with a filled geometric grotesque wordmark, upgraded the Kakuin seal mark to a dimensional cinnabar squircle (`mark-512.png` ready for GitHub org avatar), added dark/light showcase banners (`banner.svg`, `banner-dark.svg`, `social-preview.png`), and wired dark/light `<picture>` tags in `README.md`.
- **Husky v9 git guardrails** (`package.json`, `.husky/`, `commitlint.config.cjs`, `.lintstagedrc.json`, `.prettierrc`, `scripts/check-branch-name.mjs`): automated `pre-commit` (branch naming check, `lint-staged` Prettier/`cargo fmt`, conditional `site/` typecheck), `commit-msg` (Conventional Commits via `commitlint`), and `pre-push` (`cargo fmt --check`, `cargo clippy -D warnings`, `cargo test`, `site/` typecheck).
- **Two-way loopback UI API** (`src/server.rs`, `src/engine.rs`): added CSRF-guarded (`X-Kakuin-UI: 1` + loopback `Origin`) `POST /api/runs`, `POST /api/gate` (with concurrency lock), `POST /api/trace`, and `POST /api/message` (writes to `.team/events.ndjson` and `INBOX.md`), plus `spec`, `trace`, `project_cmds` fields in `GET /api/state`.
- Integration test `ui_server_interactive_post_endpoints_and_csrf_guard` and `/office/` + `/hero/sunset.jpg` (`image/jpeg`) assertions in `tests/cli.rs`.

## [0.2.0] - alpha

### Changed

- **Rewritten in Rust** (single ~1.8 MB binary, one dependency range: `serde_json`) with the 3D office rebuilt in **Next.js** (static export embedded in the binary). The hook entry point is now ~1.5 ms per call (was ~22 ms with Python).
- CLI is `kakuin` (skills call it directly; it must be on `PATH`). `team-dev` and `python .team/team-dev.py` are gone from the Rust version.
- Event markers, hook entries and docs renamed to Kakuin; `.team/` runtime layout unchanged (config, roles, templates, schemas, project.json, runs, events.ndjson).
- The local UI server is read-only and rejects non-loopback `Host` headers.

### Added

- Rust integration test-suite (13 tests), `cargo clippy -D warnings` and MSRV (1.75) CI jobs, release workflow producing binaries for Linux, macOS and Windows.

### Not yet ported (still in `legacy/python`)

- Headless orchestrator (`run`, mock and CLI backends), HTTP JEV provider, UI-triggered runs and the in-browser simulation.

## [0.1.0] - alpha

### Added

- `team-dev` CLI: `init`, `doctor`, `run`, `jev`, `plan`, `gate`, `trace`, `new-run`, `event`, `hooks`, `ui`, `version`.
- Targets: Claude Code, Codex CLI, Antigravity, generic (`.agents/skills` + `AGENTS.md`). Five skills (`team-dev`, `team-spec`, `team-plan`, `team-verify`, `team-review`) and eight role sub-agents; experimental roles disabled by default.
- Deterministic gates (exit codes), AC-to-evidence tracing, veto roles, bounded rework loop, headless mode.
- Event log (`.team/events.ndjson`) and hook forwarder for Claude Code and Antigravity with safe install/uninstall.
- Local 3D office UI: rooms per role, gate doors, VETO lockdown, AC board, time machine, simulation mode.

### Notes

- Layouts follow official documentation but have not yet been exercised inside the real tools (see `docs/targets.md`).
