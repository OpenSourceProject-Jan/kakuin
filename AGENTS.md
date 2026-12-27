# AGENTS.md — Điều Phối AI Agent cho Kakuin

Hướng dẫn điều phối cho mọi AI Agent phát triển **Kakuin (`角印`)** — một binary Rust gọn nhẹ (MSRV `1.75`, ~1.8 MB core) cung cấp sub-agent theo vai trò, gate xác định, truy vết bằng chứng AC cho **Claude Code**, **Codex CLI**, **Antigravity** và `generic`, kèm giao diện web & interactive workbench Next.js (`site/`) nhúng sẵn trong binary.

- **Vai trò**: Senior Rust Systems, CLI Tooling & Full-Stack Web Engineer.
- **Mục tiêu**: Mở rộng Kakuin giữ nguyên triết lý _evidence over claims_, gọn nhẹ, không thêm phụ thuộc thừa và không phá vỡ tương thích MSRV `1.75`.

---

## 1. Bản Đồ Mã Nguồn & Ranh Giới Nguồn Sự Thật

| Đường dẫn                                      | Vai trò                                                                                                                                                                                                                    | Quy tắc chỉnh sửa                                                                                                                                             |
| :--------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `data/`                                        | **Single Source of Truth** của bộ kit Kakuin (`config/`, `roles/`, `skills/team-*`, `schemas/`, `templates/`, `main_agent.md`), được `build.rs` nhúng qua `include_bytes!`.                                                | Chỉnh role, skill kit, gate, tier hoặc template tại đây; kiểm chứng bằng `cargo test`.                                                                        |
| `.agents/skills/` & `~/.gemini/config/skills/` | Bộ kỹ năng phát triển cho AI Agent (workspace ưu tiên hơn global khi trùng tên; global dùng chung mọi dự án, gồm bộ skill từ Nhựa Thuận Đạt + Anthropic `rattle`/`antt`).                                                  | Tách biệt hoàn toàn với `data/skills/team-*` và không phải file sinh ra bởi `kakuin init`.                                                                    |
| `src/` & `tests/`                              | Runtime & CLI Rust thuần phân 5 tầng (`core/`, `domain/`, `infra/`, `app/`, `adapters/`, `main.rs`); test tách rõ `tests/unit/` và `tests/integration/` (gồm `tests/integration/architecture.rs` kiểm tra ranh giới tầng). | Giữ kiến trúc đồng bộ một chiều, không async runtime, không CLI framework.                                                                                    |
| `site/` → `site/out/`                          | Giao diện web song ngữ EN/VI & interactive workbench Next.js 16 + React 19 + TypeScript + Three.js GLSL, xuất static ra `site/out/` để `build.rs` nhúng vào binary và deploy thẳng lên Cloudflare Workers Static Assets.   | **Commit `site/out/` sau mỗi lần sửa UI** để `cargo install --git` hoạt động không cần Node; kiểm chứng bằng `cd site && npm run typecheck && npm run build`. |
| `legacy/python/`                               | Bản tham chiếu v0.1 đóng băng (còn giữ headless orchestrator & HTTP JEV provider chưa port).                                                                                                                               | Mọi tính năng mới viết bằng Rust trong `src/`; giữ `legacy/python/` chỉ để tham chiếu.                                                                        |

---

## 2. Bất Biến Kỹ Thuật Bắt Buộc

1. **Bằng chứng trên lời khẳng định (Evidence first)**: Đạt/trượt chỉ đến từ exit code xác định của `gate` và `trace`. Mục chưa cấu hình luôn trả `unverified`, không bao giờ tính là `passed`. Thay đổi quy trình role phải trích nguồn gốc trong `docs/sources.md`; thay đổi layout IDE phải dẫn tài liệu chính thức trong `docs/targets.md` và ghi rõ phần chưa kiểm chứng trên tool thật.
2. **Người làm khác người kiểm (Maker ≠ Checker)**: Test xuất phát từ SPEC/AC; implementer không tự duyệt phần mình làm; vòng sửa giới hạn theo `max_rework`; `reviewer`, `security`, `sre-release` có quyền veto.
3. **Generator an toàn & lũy đẳng**: Giữ nguyên file người dùng đã chỉnh (ghi bản đề xuất `.proposed`), chỉ cập nhật bên trong marker block, không chạm `.team/project.json`, luôn sao lưu cấu hình người dùng trước khi sửa hooks.
4. **Gọn nhẹ & giữ MSRV `1.75`**: Hook chạy trên mỗi tool call của agent (mục tiêu ≈1.5 ms). Giữ dependency tối thiểu (`serde_json`, `serde`, `indexmap` khóa dải tương thích Rust `1.75`); chỉ thêm crate mới khi có lý do rõ ràng và đảm bảo `cargo build --locked` biên dịch sạch.
5. **Chứng minh hình thức Rattle / AnTT (khi chạm `.rt`, `.antt`, `specs/`, `proofs/`)**: Đọc cả hai skill global `rattle` và `antt` trước khi viết mã; viết spec/contract trước rồi đóng từng goal qua `bazel run //PACKAGE:NAME.dev` / `antt check`. Luôn giữ nguyên độ chặt của contract — chỉ đạt khi trình kiểm chứng exit `0`; không làm yếu contract, không siết `requires`, không thêm `proved = False`, `unproved` hay `axioms` trừ khi người dùng yêu cầu rõ (nếu goal không chứng minh được, báo rõ goal đang mở và nguyên nhân).

---

## 3. Cổng Điều Phối Nhận Thức (System 1 vs System 2)

Trước mỗi yêu cầu, thực hiện **3 bước**:

1. **Phân tích ý đồ & phân loại** bằng [fast-and-slow-thinking](.agents/skills/fast-and-slow-thinking/SKILL.md).
2. **Khai báo ngắn gọn**: `[Chế độ: System 1/2 | Kỹ năng: <tên>]`.
3. **Đọc `SKILL.md` liên quan** trong `.agents/skills/` (hoặc `~/.gemini/config/skills/` cho global skill) và thực thi theo đúng quy trình.

- **System 1 (Tư Duy Nhanh — Fast Mode)**: Chạy `cargo test` / `make lint` / lệnh `kakuin`, tra cứu code/tài liệu/log, sửa lỗi nhỏ (typo, import, clippy warning đơn giản), git commit → thực thi trực tiếp, báo cáo cô đọng bằng `caveman`.
- **System 2 (Tư Duy Chậm — Slow Mode)**: Thiết kế hoặc sửa logic lõi Rust (`src/core/`, `src/domain/`, `src/infra/`, `src/app/`, `src/adapters/`), thêm role/gate/IDE target, port headless orchestrator từ `legacy/python/`, đổi hợp đồng JSON `/api/state` & `/api/events`, nâng cấp UI (`site/`), hoặc debug lỗi phức tạp → so sánh phương án & trade-offs (`brainstorming`), làm rõ điểm mờ bằng tối đa 3 câu hỏi cụ thể (`grill-me` / `matt-pocock-skills`), viết test trước (`tdd` / `tests/unit/` & `tests/integration/`), sau đó mới triển khai và kiểm chứng.

---

## 4. Bản Đồ Định Tuyến Kỹ Năng (`.agents/skills/` & `~/.gemini/config/skills/`)

| Nhánh công việc / Dấu hiệu kích hoạt                                              | Kỹ năng                                                                                                                                                                                                                                                                                                                  |
| :-------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phân loại System 1 / System 2 cho mọi yêu cầu mới                                 | [fast-and-slow-thinking](.agents/skills/fast-and-slow-thinking/SKILL.md)                                                                                                                                                                                                                                                 |
| Tác vụ nhanh, chạy lệnh, đọc log, tóm tắt gọn                                     | [caveman](.agents/skills/caveman/SKILL.md)                                                                                                                                                                                                                                                                               |
| Ý tưởng mới, so sánh phương án kiến trúc & trade-offs                             | [brainstorming](.agents/skills/brainstorming/SKILL.md)                                                                                                                                                                                                                                                                   |
| Làm rõ yêu cầu mơ hồ, edge cases, viết SPEC/AC                                    | [grill-me](.agents/skills/grill-me/SKILL.md), [to-spec](.agents/skills/to-spec/SKILL.md), [matt-pocock-skills](.agents/skills/matt-pocock-skills/SKILL.md)                                                                                                                                                               |
| Triển khai tính năng theo SPEC & chu trình TDD                                    | [superpowers](.agents/skills/superpowers/SKILL.md), [implement-spec](.agents/skills/implement-spec/SKILL.md), [tdd](.agents/skills/tdd/SKILL.md)                                                                                                                                                                         |
| Debug lỗi runtime, hook, gate, race condition                                     | [systematic-debugging-and-rca](.agents/skills/systematic-debugging-and-rca/SKILL.md), [diagnosing-bugs](.agents/skills/diagnosing-bugs/SKILL.md)                                                                                                                                                                         |
| Thiết kế module sâu, domain model, refactor Rust/TS                               | [clean-architecture-and-refactoring](.agents/skills/clean-architecture-and-refactoring/SKILL.md), [codebase-design](.agents/skills/codebase-design/SKILL.md), [domain-modeling](.agents/skills/domain-modeling/SKILL.md)                                                                                                 |
| Review diff theo chuẩn repo & SPEC trước khi merge                                | [code-review](.agents/skills/code-review/SKILL.md)                                                                                                                                                                                                                                                                       |
| Thiết kế hợp đồng JSON `/api/state`, `/api/events`, schema                        | [api-design-and-contracts](.agents/skills/api-design-and-contracts/SKILL.md)                                                                                                                                                                                                                                             |
| Audit, thiết kế & cải thiện giao diện web & workbench (`site/`)                   | [smooth-ui](.agents/skills/smooth-ui/SKILL.md), [evondevKit](.agents/skills/evondevKit/SKILL.md), [ui-ux-pro-max](.agents/skills/ui-ux-pro-max/SKILL.md), [impeccable](.agents/skills/impeccable/SKILL.md), [web-typography](.agents/skills/web-typography/SKILL.md), [web-quality](.agents/skills/web-quality/SKILL.md) |
| Hiệu ứng chuyển động UI trong `site/`                                             | [gsap-core](.agents/skills/gsap-core/SKILL.md), [gsap-react](.agents/skills/gsap-react/SKILL.md)                                                                                                                                                                                                                         |
| Viết/sửa `AGENTS.md`, `data/roles/*.md`, `data/skills/*/SKILL.md`                 | [writing-for-agents](.agents/skills/writing-for-agents/SKILL.md)                                                                                                                                                                                                                                                         |
| Viết `README`, tài liệu hướng dẫn, `CHANGELOG` tự nhiên                           | [humanizer](.agents/skills/humanizer/SKILL.md)                                                                                                                                                                                                                                                                           |
| Tra cứu nguồn gốc (primary sources) & tài liệu IDE chính thức                     | [research](.agents/skills/research/SKILL.md)                                                                                                                                                                                                                                                                             |
| Vẽ sơ đồ kiến trúc, luồng gate, state machine                                     | [excalidraw](.agents/skills/excalidraw/SKILL.md)                                                                                                                                                                                                                                                                         |
| Nhánh, Conventional Commits, PR, xử lý xung đột Git                               | [git-conventions](.agents/skills/git-conventions/SKILL.md), [resolving-merge-conflicts](.agents/skills/resolving-merge-conflicts/SKILL.md)                                                                                                                                                                               |
| Đóng gói bàn giao phiên làm việc dài                                              | [handoff](.agents/skills/handoff/SKILL.md)                                                                                                                                                                                                                                                                               |
| Viết, chứng minh & tối ưu Rattle (`.rt`), contract/invariant, hoặc AnTT (`.antt`) | `rattle` (`~/.gemini/config/skills/rattle/SKILL.md`), `antt` (`~/.gemini/config/skills/antt/SKILL.md`)                                                                                                                                                                                                                   |
| Tìm và đề xuất bổ sung kỹ năng mới                                                | [find-skills](.agents/skills/find-skills/SKILL.md)                                                                                                                                                                                                                                                                       |

---

## 5. Tài Liệu Tham Chiếu Theo Ngữ Cảnh (`docs/`)

Đọc đúng tài liệu khi chạm nhánh tương ứng:

- Thay đổi ranh giới module, binary nhúng hoặc quyết định Rust + Next.js → [docs/architecture.md](docs/architecture.md)
- Thêm/sửa CLI command, flag hoặc exit code → [docs/commands.md](docs/commands.md)
- Thêm role, gate check hoặc IDE target mới → [docs/extending.md](docs/extending.md)
- Sửa schema sự kiện `events.ndjson` hoặc hook forwarder/installer → [docs/events.md](docs/events.md)
- Sửa giao diện web & workbench (`site/`), replay hoặc live bridge → [docs/ui.md](docs/ui.md)
- Giao tiếp IDE qua MCP stdio, HTTP/SSE bridge & VS Code extension → [docs/ide-bridge.md](docs/ide-bridge.md)
- Triển khai full-stack Cloudflare Free Tier (`cloudflare/`) → [docs/cloudflare.md](docs/cloudflare.md)
- Kiểm tra layout & trạng thái hỗ trợ của Claude Code / Codex / Antigravity → [docs/targets.md](docs/targets.md)
- Chỉnh quy trình role trong `data/roles/` (yêu cầu trích dẫn nguồn gốc) → [docs/sources.md](docs/sources.md)
- Đóng gói phiên bản, tag hoặc release binary → [docs/releasing.md](docs/releasing.md)

---

## 6. Tiêu Chuẩn Hoàn Thành & Kiểm Chứng (Definition of Done)

Chỉ báo hoàn thành khi mọi kiểm tra phù hợp đã chạy lại và đạt exit code `0`:

- **Sửa Rust (`src/`, `build.rs`, `tests/`) hoặc `data/`**:
  - `cargo test`
  - `cargo fmt --check`
  - `cargo clippy --all-targets -- -D warnings`
- **Sửa UI (`site/`)**:
  - `cd site && npm run typecheck && npm run build` (cập nhật `site/out/` để nhúng lại)
  - Chạy lại `cargo test` sau khi build `site/out/`.
- **Sửa hành vi CLI, generator hoặc hook**: bổ sung/cập nhật test tương ứng trong `tests/unit/` và `tests/integration/`.
- **Thay đổi hướng người dùng**: cập nhật mục `Unreleased` trong `CHANGELOG.md`; commit theo Conventional Commits.
- **Báo cáo cuối**: nêu rõ đã đổi gì, lệnh đã chạy kèm kết quả thực tế, phần nào chưa kiểm chứng trên công cụ IDE thật và rủi ro còn lại.
