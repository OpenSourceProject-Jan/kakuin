<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
  <img src="assets/logo.svg" alt="Kakuin" width="340">
</picture>

### An AI engineering team that signs off only with evidence.

One tiny Rust binary: role-based sub-agents, deterministic gates and evidence tracing for **Claude Code**, **Codex CLI** and **Antigravity**, with an embedded bilingual Next.js workbench (`site/`).

[![CI](https://github.com/OpenSourceProject-Jan/kakuin/actions/workflows/ci.yml/badge.svg)](https://github.com/OpenSourceProject-Jan/kakuin/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0E9F8E.svg)](LICENSE)
![Rust 1.75+](https://img.shields.io/badge/rust-1.75%2B-2F5D8A)
![Status: alpha](https://img.shields.io/badge/status-alpha-F2C230)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-16293D.svg)](.github/CONTRIBUTING.md)

[Quick start](#quick-start) · [How it works](#how-it-works) · [Web UI](#the-web-ui--workbench) · [Docs](#documentation) · [Roadmap](docs/ROADMAP.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg">
  <img src="assets/banner.svg" alt="Kakuin: An AI engineering team that signs off only with evidence" width="860">
</picture>

</div>

> **Why “Kakuin”?** 角印 (_kakuin_) is the square company seal that makes a Japanese business document official. In this kit a role’s work is not official until it is sealed with evidence. The logo is a square seal carved with a floor-plan door: room = role, door = gate, check = evidence.

> **Status: alpha (0.2).** Core commands, generators, hooks and the UI server are covered by automated tests that need no model (14 Rust integration tests). File layouts follow each tool’s official docs but have **not yet been exercised inside the real tools**: see [docs/targets.md](docs/targets.md). Role prompts are currently in Vietnamese; an English locale is on the [roadmap](docs/ROADMAP.md).

## Why it exists

AI coding agents are fast and confident, and often report “done” without proof. Kakuin applies the habits of large engineering orgs:

|                                  |                                                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Triage before code**           | A typed decision layer (JEV) classifies risk and finds ambiguity, then asks at most three questions.                                             |
| **The right team for the risk**  | `low`, `standard` or `high` tier picks the roles: architect, implementer, test-engineer, verifier, reviewer, security, sre-release.              |
| **Maker ≠ checker**              | Tests come from the spec, not from the implementer; the reviewer sees only the diff and the spec.                                                |
| **Gates are code**               | Pass/fail is the exit code of _your_ build, test, lint and SAST commands. A check you did not configure counts as _unverified_, never as passed. |
| **Evidence or it didn’t happen** | Every acceptance criterion needs a passing `test` or `log` as evidence. Reviewer, security and SRE can veto; rework is bounded.                  |

## Lightweight by design

Measured on the dev machine used to build this release (Linux x86_64, `cargo build --release`):

|                         | Rust (this repo)                                       | Previous Python version            |
| ----------------------- | ------------------------------------------------------ | ---------------------------------- |
| Install                 | one binary, **1.8 MB**, UI included                    | Python 3.9+ and a vendored package |
| Dependencies            | `serde_json` only (no async runtime, no CLI framework) | stdlib                             |
| Hook cost per tool call | **≈1.5 ms**                                            | ≈22 ms (interpreter start-up)      |

The hook runs on _every_ tool call of your agent, so start-up time matters. Numbers are from a quick 200-run loop, not a formal benchmark.

## Quick start

```bash
cargo install --git https://github.com/OpenSourceProject-Jan/kakuin     # prebuilt binaries: GitHub Releases (from the first tag)
cd your-project
kakuin init                     # detects Claude Code / Codex / Antigravity (or --ai claude,codex,antigravity)
$EDITOR .team/project.json      # your build / lint / test / coverage / sast / sca commands
kakuin doctor                   # verify the install
```

Then, inside your AI tool:

| Tool                                      | Run                        | Sub-agents                                              |
| ----------------------------------------- | -------------------------- | ------------------------------------------------------- |
| Claude Code                               | `/team-dev <requirement>`  | `.claude/agents/team-<role>.md`                         |
| Codex CLI                                 | `$team-dev <requirement>`  | `.codex/agents/team_<role>.toml` (ask it to spawn them) |
| Antigravity                               | `/team-dev <requirement>`  | `invoke_subagent` with the role file                    |
| Others reading Agent Skills / `AGENTS.md` | `kakuin init --ai generic` | tool-specific                                           |

Also: `/team-spec` (clarify and write the SPEC), `/team-plan` (plan only), `/team-verify` (independent verification), `/team-review` (independent review). The skills call `kakuin`, so the binary must be on `PATH` for everyone who uses them.

## How it works

```mermaid
flowchart LR
  R([Requirement]) --> J{JEV triage}
  J -- ambiguity --> Q[≤ 3 questions]
  Q --> S
  J --> S[SPEC.md · AC-1..n]
  S --> P[Plan by risk tier]
  P --> W[Role sub-agents<br/>in parallel]
  W --> G{{Gate · exit codes<br/>+ AC → evidence}}
  G -- veto or fail --> K[Bounded rework] --> W
  G -- clear --> O([Report with evidence])
```

| Tier       | Roles                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------- |
| `low`      | implementer → verifier                                                                                              |
| `standard` | architect → (implementer ‖ test-engineer) → verifier → reviewer                                                     |
| `high`     | architect → (security ‖ sre-release) → (implementer ‖ test-engineer) → verifier → security → reviewer → sre-release |

Each role’s process is paraphrased from public engineering practice (Google, Amazon, Microsoft, Anthropic) and cited in [docs/sources.md](docs/sources.md).

## The web UI & workbench

```bash
kakuin hooks install   # optional: live activity from Claude Code / Antigravity
kakuin ui              # http://127.0.0.1:8765, works offline
```

A bilingual (EN/VI) Next.js app (`site/`) exported to static files (`site/out/`) and embedded in the binary — also ready to host directly on Cloudflare Workers Static Assets. It includes the landing page (`/`) plus 5 interactive sub-pages: `/triage`, `/gates`, `/roles`, `/setup`, and `/office` (Main Agent ↔ Sub-Agent Command Center with VETO checkpoint, bounded rework, and `角印` seal signing). Details: [docs/ui.md](docs/ui.md).

## Kakuin next to other tools

|                              | Plain AI agent | Agent “office” visualizers | **Kakuin**                               |
| ---------------------------- | -------------- | -------------------------- | ---------------------------------------- |
| Shows what agents are doing  | ✗              | ✓                          | ✓ (same event idea, plus process state)  |
| Enforces a process           | ✗              | ✗                          | ✓ tiers, gates, veto, bounded rework     |
| Proof required before “done” | ✗              | ✗                          | ✓ AC → evidence tracing                  |
| Works across tools           | n/a            | partly                     | Claude Code, Codex, Antigravity, generic |

Visualizers such as Agents in the Office, Agent Office 3D and Pixel Agents inspired the office view and solve a different problem well; they can run alongside Kakuin ([thanks and notices](docs/THIRD_PARTY_NOTICES.md)).

<details>
<summary><b>Commands</b></summary>

| Command                  | Purpose                                                                       |
| ------------------------ | ----------------------------------------------------------------------------- |
| `init`, `doctor`         | install and verify (never overwrites files you edited)                        |
| `jev`, `plan`            | typed triage, default plan by tier                                            |
| `gate`, `trace`          | run your checks; require evidence per AC (exit 0 / 1 / 2)                     |
| `event`, `hooks`, `hook` | emit events; install or remove live hooks safely; the hook entry point itself |
| `ui`                     | Web UI & workbench (Next.js, embedded)                                        |

Full reference: [docs/commands.md](docs/commands.md).
</details>

<details>
<summary><b>Limitations (read before relying on it)</b></summary>

- Not yet tested in real IDE sessions; Codex hooks are not supported.
- The **headless orchestrator** (`run`, with mock and agent-CLI backends) and the HTTP JEV provider are **not ported to Rust yet**; they remain in [`legacy/python`](legacy/python).
- The UI no longer starts runs or simulates a run on its own (it is a live viewer plus replay and a demo scene); the old simulation lived in the Python UI.
- Parallel roles share one working tree unless your tool provides worktrees; Kakuin never deploys.

</details>

<details>
<summary><b>Repository structure</b></summary>

```text
.github/          workflows, issue/PR templates, community health files (CONTRIBUTING, SECURITY, …)
assets/           brand marks, banner SVG, social preview, Blender voxel source (assets/blender/)
cloudflare/       Free-Tier Edge stack: src/{env.ts,domain/,http/,infra/,routes/,index.ts}, migrations/, tests/{unit,integration}/
data/             single source of truth embedded in binary (roles, skills, gates, schemas, templates)
docs/             all docs (README.md index, ROADMAP.md, THIRD_PARTY_NOTICES.md, technical guides)
extensions/       companion VS Code / Cursor / Antigravity extension (extensions/vscode/)
legacy/python/    frozen v0.1 Python reference (headless orchestrator not yet ported)
scripts/          repo tooling (e.g. make_assets.mjs, check-branch-name.mjs)
site/             Next.js 16 bilingual UI & workbench (embedded from site/out/ & Cloudflare-ready)
  app/            App Router pages (/, /triage, /gates, /roles, /setup, /office)
  components/     landing/, layout/, ui/, workbench/
  lib/            content/, engine/, kakuinApi.ts, pixelArt.ts
  public/         avatars/ (14 animated WebP sprites) & hero/ (16-bit artwork)
  tests/unit/     API client, asset integrity & boundary fitness tests
src/              minimal Rust runtime & CLI (MSRV 1.75) — 5-layer Ports & Adapters
  core/           util.rs, security.rs
  domain/         engine.rs, hooks.rs, init.rs
  infra/          db.rs, bridge.rs
  app/            workflow.rs
  adapters/       http/, mcp/
tests/
  unit/           isolated Rust unit tests (#[path = "..."] from src/)
  integration/    CLI, MCP, HTTP/SSE/DB & architecture boundary tests (main.rs)
```

</details>

## Documentation

[Docs index](docs/README.md) · [Commands](docs/commands.md) · [Events & hooks](docs/events.md) · [Web UI](docs/ui.md) · [IDE bridge](docs/ide-bridge.md) · [Cloudflare](docs/cloudflare.md) · [Docker](docs/docker.md) · [Extending](docs/extending.md) · [Architecture](docs/architecture.md) · [Supported tools](docs/targets.md) · [Sources](docs/sources.md) · [Brand](docs/brand.md) · [Releasing](docs/releasing.md)

## Contributing

Good first contributions: verify a tool’s layout and report drift, translate role prompts to English, port the headless orchestrator to Rust, add an IDE target ([docs/extending.md](docs/extending.md)). Please read [CONTRIBUTING](.github/CONTRIBUTING.md), the [Code of Conduct](.github/CODE_OF_CONDUCT.md) and [Governance](.github/GOVERNANCE.md). Security issues: [SECURITY.md](.github/SECURITY.md).

<a href="https://star-history.com/#OpenSourceProject-Jan/kakuin&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=OpenSourceProject-Jan/kakuin&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=OpenSourceProject-Jan/kakuin&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=OpenSourceProject-Jan/kakuin&type=Date" />
  </picture>
</a>

## License

[MIT](LICENSE) · third-party notices in [docs/THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md).
