.PHONY: site web build test test-unit test-integration test-cloudflare test-site test-all desktop-test desktop-build lint fmt run clean docker-build docker-up docker-down docker-verify docker-export docker-dev docker-cli
site:          ; cd site && npm ci && npm run build        # xuất site/out (nhúng vào binary)
web: site
build:  site   ; cargo build --release
test:          ; cargo test
test-unit:     ; cargo test --bin kakuin && cd cloudflare && npm run test:unit && cd ../site && npm run test:unit
test-integration: ; cargo test --test '*' && cd cloudflare && npm run test:integration
test-cloudflare:  ; cd cloudflare && npm run typecheck && npm run test:unit && npm run db:migrate:local && npm run test:integration
test-site:     ; cd site && npm run typecheck && npm run test:unit
test-all:      ; cargo test --locked && $(MAKE) test-cloudflare && $(MAKE) test-site && $(MAKE) desktop-test
desktop-test:  ; cd desktop && npm run test:unit
desktop-build: ; cd desktop && npm run stage:bin && npm run dist:win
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
