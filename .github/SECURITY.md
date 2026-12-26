# Security policy

## Supported versions
Only the latest minor release receives security fixes while the project is in alpha (0.x).

## Reporting a vulnerability
Please **do not open a public issue**. Use GitHub's private vulnerability reporting ("Security" tab -> "Report a vulnerability"). We aim to acknowledge reports within 7 days and to ship a fix or mitigation within 90 days, coordinating disclosure with you.

## What to know about the threat model
- `kakuin gate` execute the shell commands you write in `.team/project.json`. Treat that file like code.
- `kakuin hooks install` registers `kakuin hook` with Claude Code / Antigravity. The `kakuin hook` command only appends truncated event data to `.team/events.ndjson`, always exits 0, and never reads secrets on purpose, but tool arguments can contain sensitive text: use `KAKUIN_HOOK_DETAIL=0` to drop details, and keep `.team/events.ndjson` out of version control.
- `kakuin ui` binds to `127.0.0.1` only, serves GET requests only (it cannot start runs or write files) and rejects any request whose `Host` header is not loopback, which blocks DNS-rebinding attacks.
- Role prompts and specs flow into AI agents; content from your repository can contain prompt injection. Review agent output and keep the deterministic gates enabled.

In scope: path traversal, command injection, DNS rebinding / cross-site access to the local server, unsafe merging of user config files. Out of scope: behaviour of the underlying AI tools themselves.
