# Roadmap
Status: alpha. Items are intentions, not promises. Open an issue to discuss or claim one.

## Next
- Port the headless orchestrator (`run`, mock + agent-CLI backends, bounded rework) and the HTTP JEV provider from `legacy/python` to Rust; then retire `legacy/`.
- Restore in the web UI: start a run from the page (with a safe, authenticated POST) and an offline simulation mode.
- Verify layouts and hooks inside real Claude Code, Codex and Antigravity sessions; fix drift.
- Codex hooks adapter (needs confirmed hook format).
- English locale for role prompts and skills (currently Vietnamese) and a language switch in `init`.
- Server-sent events instead of polling; export a replay as a single self-contained HTML file.

## Later
- JEV desk in the 3D office with in-UI clarification and SPEC approval; glass walls visualising maker/checker separation; phase-based building layout.
- Claude Code plugin marketplace package and `agy plugin` package.
- MCP server exposing `gate` / `trace` / `plan` as tools.
- More targets (Copilot CLI, OpenCode, Qwen), user-level install, evaluation harness for role quality.
