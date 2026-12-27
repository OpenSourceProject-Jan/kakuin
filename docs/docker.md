# Docker guide

Everything in Kakuin — the Next.js workbench (`site/`), the Rust CLI (`src/`), lint/tests, artifact exports, and live UI development — can be built and run using only Docker (no local Node.js or Rust toolchain required).

## Quick start (production UI)

```bash
docker compose up --build
```

Open `http://127.0.0.1:8765`. Override defaults in `.env` (see `.env.example`):

- `KAKUIN_VERSION` (default `0.2.0`)
- `KAKUIN_PORT` (default `8765`, bound to `127.0.0.1` only)
- `KAKUIN_WORKSPACE` (default `.`, mounted at `/workspace`)
- `SITE_DEV_PORT` (default `3001`, used by the `dev` profile)

## Targets (`Dockerfile` & `docker-bake.hcl`)

| Target              | Purpose                                                                                       | Command                                                                                               |
| :------------------ | :-------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- |
| `runtime` (default) | Minimal hardened Alpine/musl image (~22 MB)                                                   | `docker build -t kakuin:local .` or `docker buildx bake runtime`                                      |
| `verify`            | Full check: `typecheck`, `next build`, `rustfmt`, `clippy -D warnings`, `cargo test --locked` | `docker build --target verify .` or `docker buildx bake verify`                                       |
| `artifacts`         | Exports Linux binary (`dist/bin/kakuin`) and static UI (`dist/site-out/`)                     | `docker build --target artifacts --output type=local,dest=./dist .` or `docker buildx bake artifacts` |
| `site-dev`          | Next.js live dev server with hot reload on port `3001`                                        | `docker compose --profile dev up --build site-dev`                                                    |
| `release`           | Multi-arch `linux/amd64` + `linux/arm64` runtime image                                        | `docker buildx bake release`                                                                          |

## One-shot CLI via Docker

Run any `kakuin` command against your workspace using the `cli` profile:

```bash
docker compose --profile cli run --rm cli --help
docker compose --profile cli run --rm cli doctor
docker compose --profile cli run --rm cli plan --tier high
```

Equivalent Make helpers: `make docker-build`, `make docker-up`, `make docker-down`, `make docker-verify`, `make docker-export`, `make docker-dev`, `make docker-cli ARGS="doctor"`.

## Build arguments

- `NODE_VERSION` (default `22-bookworm-slim`)
- `RUST_VERSION` (default `1.85-alpine3.21`)
- `ALPINE_VERSION` (default `3.21`)
- `RUN_TESTS` (default `1`; set `0` to skip `cargo test --locked` during `rust-builder`)
- `VERSION`, `VCS_REF`, `BUILD_DATE` (populate `org.opencontainers.image.*` labels)

## Security hardening

The default `runtime` image and Compose services (`kakuin`, `cli`) run as non-root `kakuin:kakuin` (`10001:10001`) with a `0555` binary owned by `root:root`, `STOPSIGNAL SIGTERM`, BusyBox `wget` healthcheck, `init: true`, `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, a `64m` `tmpfs /tmp` mount, and loopback-only port binding.

> **Linux bind-mount note:** when mounting a host directory into `/workspace`, ensure the host `.team/` directory is writable by UID/GID `10001` if you use commands that write run artifacts (`init`, `new-run`, `gate`, `event`, or UI POST endpoints).
