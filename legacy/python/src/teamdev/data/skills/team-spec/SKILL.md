---
name: team-spec
description: "Biến một requirement mơ hồ thành SPEC.md rõ ràng, đo được (mục tiêu, phạm vi, non-goals, giả định, Acceptance Criteria có ID AC-n) bằng lớp JEV và tối đa 3 câu hỏi làm rõ, rồi dừng để người dùng duyệt trước khi code. Dùng khi người dùng muốn làm rõ yêu cầu, viết spec/PRD ngắn, hoặc gọi /team-spec, $team-spec."
---

# Team Dev: làm rõ requirement thành SPEC

Chỉ làm các bước 0 đến 3 của `team-dev`, rồi DỪNG. Không giao việc code.

1. `{{CLI}} new-run` lấy thư mục `RUN`.
2. `{{CLI}} jev --task "<requirement nguyên văn>"`; tự trả lời các mục `handoff` (chọn đúng một option, nêu lý do ngắn).
3. Chiều `thiếu` / `mâu thuẫn`: hỏi người dùng tối đa 3 câu, ưu tiên điều ảnh hưởng lớn nhất, rồi chờ trả lời. Không trả lời được thì ghi thành giả định rõ ràng.
4. Viết `RUN/SPEC.md` theo `.team/templates/SPEC_TEMPLATE.md` và `.team/schemas/spec.md` (theo quy trình role `requirements`: `.team/roles/requirements.md`). Mỗi AC dạng Given/When/Then, đo được, có ID `AC-n`.
5. Hiển thị SPEC, liệt kê giả định, và hỏi người dùng có duyệt để chạy `team-dev` tiếp không.
