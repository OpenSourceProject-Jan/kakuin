FROM node:22-bookworm-slim AS web-builder
WORKDIR /app/site
COPY site/package.json site/package-lock.json ./
RUN npm ci
COPY site/ ./
RUN npm run typecheck && npm run build

FROM rust:1-bookworm AS rust-builder
WORKDIR /app
COPY Cargo.toml Cargo.lock build.rs ./
COPY data/ ./data/
COPY src/ ./src/
COPY tests/ ./tests/
COPY --from=web-builder /app/site/out ./site/out
RUN cargo test --locked && cargo build --release --locked

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
COPY --from=rust-builder /app/target/release/kakuin /usr/local/bin/kakuin
WORKDIR /workspace
EXPOSE 8765
ENTRYPOINT ["kakuin"]
CMD ["ui", "--workdir", "/workspace", "--host", "0.0.0.0", "--port", "8765", "--no-open"]
