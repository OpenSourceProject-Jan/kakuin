# syntax=docker/dockerfile:1.7

ARG NODE_VERSION=22-bookworm-slim
ARG RUST_VERSION=1.85-alpine3.21
ARG ALPINE_VERSION=3.21

# -----------------------------------------------------------------------------
# Stage 1: Install Next.js workbench dependencies (shared by dev & build)
# -----------------------------------------------------------------------------
FROM node:${NODE_VERSION} AS web-deps
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app/site

COPY site/package.json site/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# -----------------------------------------------------------------------------
# Optional Target: Next.js live dev server (`docker compose --profile dev up`)
# -----------------------------------------------------------------------------
FROM web-deps AS site-dev
COPY --chown=node:node site/ ./
RUN mkdir -p /app/site/.next && chown -R node:node /app/site
USER node
EXPOSE 3001
CMD ["npx", "next", "dev", "-H", "0.0.0.0", "-p", "3001"]

# -----------------------------------------------------------------------------
# Stage 2: Build embedded Next.js static workbench (site/out)
# -----------------------------------------------------------------------------
FROM web-deps AS web-builder
COPY site/ ./
RUN npm run typecheck && npm run build

# -----------------------------------------------------------------------------
# Stage 3: Pre-compile Cargo dependencies for layer caching
# -----------------------------------------------------------------------------
FROM rust:${RUST_VERSION} AS rust-deps
WORKDIR /app
RUN apk add --no-cache git

COPY Cargo.toml Cargo.lock ./
RUN mkdir -p src && printf 'fn main() {}\n' > src/main.rs
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    cargo build --release --locked \
    && rm -rf src target/release/kakuin* target/release/deps/kakuin* target/release/.fingerprint/kakuin-*

# -----------------------------------------------------------------------------
# Stage 4: Compile Rust CLI & embedded UI (static/musl on Alpine)
# -----------------------------------------------------------------------------
FROM rust-deps AS rust-builder

COPY build.rs ./
COPY data/ ./data/
COPY src/ ./src/
COPY tests/ ./tests/
COPY --from=web-builder /app/site/out ./site/out

ARG RUN_TESTS=1
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    if [ "${RUN_TESTS}" = "1" ]; then cargo test --locked; fi \
    && cargo build --release --locked

# -----------------------------------------------------------------------------
# Optional Target: Full lint & test suite (`docker build --target verify .`)
# -----------------------------------------------------------------------------
FROM rust-builder AS verify
RUN rustup component add rustfmt clippy
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    cargo fmt --check \
    && cargo clippy --all-targets -- -D warnings \
    && cargo test --locked

# -----------------------------------------------------------------------------
# Optional Target: Export binary + site/out (`--output type=local,dest=./dist`)
# -----------------------------------------------------------------------------
FROM scratch AS artifacts
COPY --from=rust-builder /app/target/release/kakuin /bin/kakuin
COPY --from=web-builder /app/site/out /site-out

# -----------------------------------------------------------------------------
# Final / Default Stage: Minimal hardened non-root runtime
# -----------------------------------------------------------------------------
FROM alpine:${ALPINE_VERSION} AS runtime

ARG VERSION=0.2.0
ARG VCS_REF=unknown
ARG BUILD_DATE=unknown

LABEL org.opencontainers.image.title="Kakuin" \
      org.opencontainers.image.description="An AI engineering team that signs off only with evidence." \
      org.opencontainers.image.url="https://github.com/OpenSourceProject-Jan/kakuin" \
      org.opencontainers.image.source="https://github.com/OpenSourceProject-Jan/kakuin" \
      org.opencontainers.image.documentation="https://github.com/OpenSourceProject-Jan/kakuin/tree/main/docs" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.created="${BUILD_DATE}"

RUN apk add --no-cache ca-certificates \
    && addgroup -g 10001 -S kakuin \
    && adduser -u 10001 -S -G kakuin -h /workspace -s /bin/sh kakuin \
    && mkdir -p /workspace \
    && chown kakuin:kakuin /workspace

COPY --from=rust-builder --chown=root:root --chmod=0555 /app/target/release/kakuin /usr/local/bin/kakuin

USER kakuin:kakuin
WORKDIR /workspace
EXPOSE 8765
STOPSIGNAL SIGTERM

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8765/api/state || exit 1

ENTRYPOINT ["/usr/local/bin/kakuin"]
CMD ["ui", "--workdir", "/workspace", "--host", "0.0.0.0", "--port", "8765", "--no-open"]
