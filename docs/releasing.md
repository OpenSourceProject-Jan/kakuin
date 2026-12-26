# Releasing
One-time setup
1. Replace the `OWNER` placeholder everywhere (`grep -rn OWNER .`): README, Cargo.toml, `.github/CODEOWNERS`, issue config, `.github/CODE_OF_CONDUCT.md` contact.
2. Check the GitHub org/repo name `kakuin` is free (not verified: the GitHub API was rate-limited). On crates.io both `kakuin` and `kakuin-ai` were free when checked in Dec 2026; check again before publishing.
3. (Optional) publish to crates.io: `site/out` is committed, so `cargo publish` ships the UI. Add a `CARGO_REGISTRY_TOKEN` secret and a publish step when ready.
4. Enable private vulnerability reporting and Discussions; upload `assets/social-preview.png` under Settings > Social preview.

Each release
1. Move "Unreleased" notes in `CHANGELOG.md` under the new version and bump `version` in `Cargo.toml` (and `site/package.json`).
2. `make lint test build` locally; commit the refreshed `site/out` and `Cargo.lock`.
3. Tag `vX.Y.Z` and push the tag. The `release` workflow tests on each OS, builds binaries (Linux x86_64/arm64, macOS arm64/x86_64, Windows) and attaches them to a GitHub release.
4. In a clean environment install the release binary, run `kakuin init` in a scratch project, then `kakuin doctor`.

Notes
- The release workflow has not been run yet (no repository exists): expect to adjust the asset-packaging step on first use.
- Brand assets: see `docs/brand.md`. README images use relative paths, which render on GitHub and crates.io's GitHub links but not inside the crates.io README; switch to absolute raw URLs if that matters.
