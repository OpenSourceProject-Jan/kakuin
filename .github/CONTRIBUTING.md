# Contributing

Thanks for helping! Please read the [Code of Conduct](CODE_OF_CONDUCT.md) first.

## Development setup

You need Rust 1.75+ and, only if you touch the UI, Node 22+.

```bash
git clone https://github.com/OpenSourceProject-Jan/kakuin && cd kakuin
make test        # cargo test: integration tests on the real binary, no model or network needed
make lint        # cargo fmt --check, clippy -D warnings, site typecheck
make build       # builds site/out (Next.js) then the release binary with the UI embedded
```

UI-only work: `cd site && npm ci && npm run dev` (standalone interactive mode). Commit the regenerated `site/out` when you change the UI: it is embedded by `build.rs` so that `cargo install --git` works without Node.

## Git hooks (Husky)

Run `npm install` once at the repository root to activate Husky v9 convention gates:

- **`pre-commit`**: validates branch naming (`scripts/check-branch-name.mjs`, blocks direct commits to `main`/`master` unless merging), runs `lint-staged` (Prettier on staged text/config files + `cargo fmt -- --check` on staged `.rs` files), and runs `site/` typecheck when `site/` files are staged.
- **`commit-msg`**: enforces Conventional Commits (`<type>(<scope>): <imperative subject>`, max 72 chars, no trailing period) via `commitlint`.
- **`pre-push`**: validates branch naming (`main` allowed on push), runs `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and `npm --prefix site run typecheck`.

## Where things live

- `data/` is the single source of truth (roles, skills, config, templates). Never edit generated files under `.claude/`, `.agents/` or `.codex/`.
- `src/init.rs` generates per-tool files; `src/engine.rs` holds gates, tracing and JEV; `src/hooks.rs` the hook forwarder and installer; `src/server.rs` the local server; `site/` the bilingual Next.js UI & interactive workbench.
- `legacy/python/` is a frozen reference (it still has the headless orchestrator). Do not add features there; port them to Rust instead.
- See [docs/extending.md](docs/extending.md) to add a role, check or IDE target.

## Rules of the road

1. **Evidence first.** Role process changes cite a primary source in `docs/sources.md`; IDE layouts link official docs in `docs/targets.md`. Mark anything unverified as such.
2. **Deterministic over LLM.** Pass/fail comes from exit codes; do not add gates that depend on an LLM's opinion.
3. **Tests for behaviour.** New CLI behaviour, generators and hook mappings need tests in `tests/cli.rs`.
4. **Never clobber user files.** Generators must be idempotent, back up before editing user config and touch only marked blocks/entries.
5. **Stay light.** New crates need a strong reason (binary size and build time matter); keep the MSRV (1.75) building with `cargo build --locked`.
6. Commits: imperative mood, ideally [Conventional Commits](https://www.conventionalcommits.org/). Update `CHANGELOG.md` under "Unreleased".

## Pull requests

Keep them focused, fill in the template, and make sure CI is green. By contributing you agree your work is released under the MIT license.
