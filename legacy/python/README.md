# Legacy Python implementation (frozen)
The original Python implementation of Kakuin (v0.1). The project now lives in the Rust crate at the repository root and the Next.js UI in `web/`.

Kept for two reasons: (1) it still contains the **headless orchestrator** (`run`, mock and CLI backends, rework loop) that is not yet ported to Rust, and (2) it is the behavioural reference for the Rust port (same data, same exit codes).

```bash
cd legacy/python && python -m unittest discover -s tests   # 29 tests
PYTHONPATH=src python -m teamdev run --task "..." --workdir /path/to/project --backend mock
```
No new features land here. See `ROADMAP.md` for the port plan.
