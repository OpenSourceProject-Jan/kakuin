.PHONY: site web build test lint fmt run clean
site:   ; cd site && npm ci && npm run build        # xuất site/out (nhúng vào binary)
web: site
build:  site ; cargo build --release
test:   ; cargo test
lint:   ; cargo fmt --check && cargo clippy --all-targets -- -D warnings && cd site && npm run typecheck
fmt:    ; cargo fmt
run:    ; cargo run --release -- ui
clean:  ; cargo clean && rm -rf site/.next
