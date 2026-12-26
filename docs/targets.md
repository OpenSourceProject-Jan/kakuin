# Layout từng công cụ (đã đối chiếu tài liệu công khai, tra cứu tháng 12/2026)

Kit giữ MỘT nguồn (`src/teamdev/data`) và sinh file riêng cho từng công cụ, cùng cách tiếp cận của [Apache Camel Kit](https://camel.apache.org/camel-kit/next/agents.html).

| Công cụ | Skill (lệnh) | Subagent | Cấu hình khác | Nguồn |
|---|---|---|---|---|
| Claude Code | `.claude/skills/<n>/SKILL.md`; `user-invocable: true` hiện thành `/n` | `.claude/agents/*.md` (frontmatter name, description, tools) | `CLAUDE.md` có thể `@AGENTS.md`; plugin: `.claude-plugin/plugin.json` + marketplace | https://code.claude.com/docs/en/plugins-reference |
| Codex CLI | `.agents/skills/<n>/SKILL.md`, gọi bằng `$n`, duyệt bằng `/skills` | `.codex/agents/*.toml` (bắt buộc name, description, developer_instructions; tùy chọn model, sandbox_mode...) | `.codex/config.toml` `[agents] max_threads, max_depth`; chỉ nạp khi repo được trust; Codex chỉ spawn subagent khi được yêu cầu rõ | https://developers.openai.com/codex/subagents |
| Antigravity | `.agents/skills/<n>/SKILL.md`; CLI tự đổi skill thành `/n`, App gõ `/n`; toàn cục `~/.gemini/config/skills/` | native `invoke_subagent` | `AGENTS.md`, `GEMINI.md`; plugin: `agy plugin install <dir>` | https://antigravity.google/docs/skills |

`SKILL.md` là chuẩn mở (frontmatter `name`, `description`; thư mục tùy chọn `scripts/`, `references/`). Quy ước kit tuân theo: `name` chữ thường-gạch ngang ≤ 64 ký tự, `description` ≤ 1024 ký tự (có test).

## Hook (xác nhận từ tài liệu chính thức)
- Claude Code (https://code.claude.com/docs/en/hooks-reference): `hooks` trong settings JSON, cấp độ sự kiện → matcher → handler `command`; stdin là JSON (`hook_event_name`, `tool_name`, `tool_input`, và `agent_id`/`agent_type` khi trong sub-agent); có `SubagentStart/Stop`, `Notification`, `Stop`...
- Antigravity (https://antigravity.google/docs/hooks): `.agents/hooks.json` (workspace) hoặc `~/.gemini/config/hooks.json`, nhóm đặt tên → sự kiện (`SessionStart`, `PreToolUse`, `PostToolUse`, `PreInvocation`, `PostInvocation`, `Stop`); stdin camelCase (`toolCall`, `conversationId`, `rootConversationId`...); lỗi hook là fail-open; tool `invoke_subagent` nhận `Subagents[{Prompt, Role, TypeName}]`. Antigravity không có sự kiện SubagentStop và không có thông báo "chờ duyệt".

## Điều kit giả định, chưa tự xác nhận
- Định dạng frontmatter của `.claude/agents/*.md` (dùng `name`, `description`, `tools`) và `user-invocable` cho skill của Claude Code.
- Antigravity IDE nạp `.agents/skills/` giống CLI/App (tài liệu liệt kê cả ba bề mặt; Camel Kit ghi việc khởi động MCP trong IDE là "chưa xác nhận").
- Antigravity: kit suy ra role của sub-agent từ dòng `# Role: <tên>` trong prompt giao việc (các file role có sẵn dòng này) và từ `TypeName`; chưa thử với bản chạy thật. Kết thúc task vẫn dựa vào `kakuin event` do agent gọi.
- Định dạng thư mục `.agents/agents/` của Antigravity: kit KHÔNG sinh vì chưa xác nhận.

## Thêm target mới
1. Xác nhận trong tài liệu chính thức: nơi đặt skill/agent, cách gọi lệnh, cách nạp `AGENTS.md`.
2. Thêm nhánh trong `src/teamdev/targets.py:build_plan` và test layout trong `tests/test_kit.py`.
3. Cập nhật bảng này kèm link nguồn.
