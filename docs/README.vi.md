<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/logo-dark.svg">
  <img src="../assets/logo.svg" alt="Kakuin" width="380">
</picture>

### Đội AI engineering chỉ ký duyệt khi có bằng chứng.

[English](../README.md) · **Tiếng Việt**

<img src="../assets/banner.svg" alt="Mặt bằng văn phòng Kakuin: mỗi role một phòng, mỗi cánh cửa là một cổng kiểm định" width="860">

</div>

> **Vì sao tên là “Kakuin”?** 角印 (_kakuin_) là con dấu vuông của công ty, thứ biến một văn bản thành chính thức. Trong dự án này, công việc của một role chỉ chính thức khi được “đóng dấu” bằng bằng chứng. Logo là con dấu vuông khắc ký hiệu cánh cửa trên mặt bằng: phòng = role, cửa = cổng, dấu tích = bằng chứng.

> **Trạng thái: alpha (0.2).** Viết lại bằng **Rust** (một binary gọn nhẹ đã gồm giao diện) và giao diện web/workbench song ngữ bằng **Next.js** (`site/`). Lệnh lõi, bộ sinh file, hook và server UI có 14 test tích hợp chạy không cần model. Chưa chạy thử trong IDE thật.

## Cài đặt

```bash
cargo install --git https://github.com/OpenSourceProject-Jan/kakuin     # binary dựng sẵn: GitHub Releases (từ tag đầu tiên)
cd your-project
kakuin init                 # tự nhận Claude Code / Codex / Antigravity; hoặc --ai claude,codex,antigravity|all
$EDITOR .team/project.json  # lệnh build/lint/test/coverage/sast/sca của dự án bạn
kakuin doctor               # kiểm tra cài đặt
kakuin hooks install        # tùy chọn: thấy agent làm gì theo thời gian thực
kakuin ui                   # giao diện web & workbench tại http://127.0.0.1:8765
```

Các skill gọi lệnh `kakuin`, nên mọi người dùng chung dự án cần có binary trong `PATH`.

## Dùng trong IDE

| Công cụ      | Gọi                        | Sub agent                                                     |
| ------------ | -------------------------- | ------------------------------------------------------------- |
| Claude Code  | `/team-dev <requirement>`  | `.claude/agents/team-<role>.md`                               |
| Codex CLI    | `$team-dev <requirement>`  | `.codex/agents/team_<role>.toml` (phải yêu cầu spawn rõ ràng) |
| Antigravity  | `/team-dev <requirement>`  | `invoke_subagent` + file role                                 |
| Công cụ khác | `kakuin init --ai generic` | tùy công cụ                                                   |

Lệnh: `/team-dev` (cả quy trình), `/team-spec`, `/team-plan`, `/team-verify`, `/team-review`.

## Quy trình

```
Requirement → JEV (loại task / mức rủi ro / chiều mơ hồ) → hỏi tối đa 3 câu → SPEC.md (AC-1..n)
 → kế hoạch DAG theo tier → giao việc song song theo role → verdict JSON
 → gate xác định (exit code) + truy vết AC→bằng chứng + veto → vòng sửa có giới hạn → báo cáo kèm bằng chứng
```

| Tier     | Role                                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------- |
| low      | implementer → verifier                                                                                              |
| standard | architect → (implementer ‖ test-engineer) → verifier → reviewer                                                     |
| high     | architect → (security ‖ sre-release) → (implementer ‖ test-engineer) → verifier → security → reviewer → sre-release |

Nguyên tắc: pass/fail do **exit code**, không do lời agent; check chưa cấu hình là **chưa kiểm chứng**; người làm khác người kiểm; chỉ `reviewer`, `security`, `sre-release` có quyền veto. Nguồn của từng role: [docs/sources.md](sources.md).

## Nhẹ vì thiết kế

Đo trên máy dựng bản này (Linux x86_64): binary **1,8 MB** gồm cả UI, chỉ phụ thuộc `serde_json`; mỗi lần gọi hook **≈1,5 ms** so với ≈22 ms của bản Python cũ (vòng lặp 200 lần, không phải benchmark chính thức). Hook chạy ở _mỗi_ lệnh công cụ của agent nên thời gian khởi động quan trọng.

## Giao diện web & workbench

Giao diện Next.js song ngữ EN/VI (`site/`) được xuất tĩnh ra `site/out/`, vừa nhúng thẳng vào binary Rust vừa deploy trực tiếp lên Cloudflare Workers Static Assets. Gồm trang chủ (`/`) và 5 trang tương tác: `/triage`, `/gates`, `/roles`, `/setup`, và `/office` (trung tâm điều phối Main Agent ↔ Sub-Agent kèm điểm dừng VETO, vòng sửa có giới hạn và dấu son `角印`). Chi tiết: [docs/ui.md](ui.md).

## Hook trực tiếp (Claude Code, Antigravity)

`kakuin hooks install` ghi hook vào `.claude/settings.local.json` (hoặc `--shared` cho `settings.json`) và `.agents/hooks.json` (nhóm `kakuin`), có sao lưu `.bak-<thời gian>`, chỉ đụng mục của Kakuin; `uninstall` gỡ sạch, `status` xem trạng thái. Hook luôn exit 0 và chỉ ghi 80 ký tự đầu của lệnh (`KAKUIN_HOOK_DETAIL=0` để tắt chi tiết). Hook dùng đường dẫn tuyệt đối tới binary trên máy bạn, nên đừng commit file hook đã cài. Codex chưa hỗ trợ vì chưa xác nhận định dạng hook. Chi tiết: [docs/events.md](events.md).

## Giới hạn

- Chưa thử trong IDE thật; layout bám tài liệu chính thức ([docs/targets.md](targets.md)).
- **Chưa chuyển sang Rust:** bộ điều phối headless (`run`) và JEV qua HTTP, vẫn ở [`legacy/python`](../legacy/python); UI mới chưa có nút giao việc và chế độ mô phỏng của bản cũ.
- Prompt role đang bằng tiếng Việt; bản tiếng Anh nằm trong [ROADMAP](ROADMAP.md).

## Tài liệu và đóng góp

[Tài liệu](README.md) · [Lệnh](commands.md) · [Sự kiện & hook](events.md) · [Web UI](ui.md) · [Mở rộng](extending.md) · [Kiến trúc](architecture.md) · [Thương hiệu](brand.md) · [CONTRIBUTING](../.github/CONTRIBUTING.md) · [SECURITY](../.github/SECURITY.md). Giấy phép [MIT](../LICENSE).
