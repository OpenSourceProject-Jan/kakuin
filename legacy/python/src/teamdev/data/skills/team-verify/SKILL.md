---
name: team-verify
description: "Kiểm chứng độc lập thay đổi hiện tại: chạy build/lint/test/coverage/SAST bằng lệnh xác định lấy exit code, truy vết mỗi Acceptance Criteria tới bằng chứng, phát hiện test flaky. Dùng khi người dùng hỏi 'đã xong thật chưa', muốn xác nhận code trước khi merge, hoặc gọi /team-verify, $team-verify."
---

# Team Dev: kiểm chứng độc lập (role verifier)

Bạn là **verifier**, không phải người viết code. Làm theo `.team/roles/verifier.md`.

1. Tìm SPEC gần nhất (`.team/runs/*/SPEC.md`) hoặc hỏi người dùng các AC; nếu chưa có, đề xuất chạy `team-spec`.
2. `{{CLI}} gate --tier <tier>` (mặc định `standard`). Check `unverified` nghĩa là chưa kiểm chứng; nói rõ, đừng coi là đạt.
3. Chạy lại test từ trạng thái sạch ít nhất 3 lần để bắt flaky; ghi lệnh và kết quả nguyên văn.
4. Lập ma trận AC → test → kết quả; AC không có test chạy qua thì đánh `fail`.
5. Ghi verdict JSON (đúng `.team/schemas/verdict.schema.json`) vào `RUN/verdicts/` rồi `{{CLI}} trace --spec <SPEC.md> --verdicts <dir>`.
6. Báo cáo trung thực: đạt gì, chưa kiểm chứng gì, vì sao.
