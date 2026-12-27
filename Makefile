.PHONY: site web build test lint fmt run clean docker-build docker-up docker-down docker-verify docker-export docker-dev docker-cli
site:          ; cd site && npm ci && npm run build        # xuất site/out (nhúng vào binary)
web: site
build:  site   ; cargo build --release
test:          ; cargo test
lint:          ; cargo fmt --check && cargo clippy --all-targets -- -D warnings && cd site && npm run typecheck
fmt:           ; cargo fmt
run:           ; cargo run --release -- ui
clean:         ; cargo clean && rm -rf site/.next dist

docker-build:  ; docker buildx bake runtime
docker-up:     ; docker compose up --build
docker-down:   ; docker compose --profile dev down
docker-verify: ; docker buildx bake verify
docker-export: ; docker buildx bake artifacts
docker-dev:    ; docker compose --profile dev up --build site-dev
docker-cli:    ; docker compose --profile cli run --rm cli $(ARGS)
