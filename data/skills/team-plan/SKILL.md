---
name: team-plan
description: "Lập kế hoạch chia việc cho đội agent theo mức rủi ro (low/standard/high): các role nào tham gia, thứ tự, task nào chạy song song, gate nào áp dụng, mà chưa viết code. Dùng khi người dùng muốn xem kế hoạch/DAG trước khi làm, ước lượng công việc theo role, hoặc gọi /team-plan, $team-plan."
---

# Team Dev: kế hoạch chia việc (không viết code)

1. `{{CLI}} jev --task "<requirement>"` lấy `tier`; tự trả lời mục `handoff` nếu có.
2. `{{CLI}} plan --tier <tier>` in DAG mặc định, các đợt song song, role nào có quyền veto, và gate (`.team/config/gates.json`).
3. Trình bày cho người dùng: mức rủi ro và lý do, danh sách role theo đợt, điều gì chạy song song, điều gì cần người duyệt, check nào CHƯA cấu hình trong `.team/project.json`.
4. Chỉ đề xuất điều chỉnh khi có lý do cụ thể (ví dụ thêm `security` vì chạm dữ liệu cá nhân). Dừng ở đây; chạy `team-dev` mới bắt đầu làm việc.
