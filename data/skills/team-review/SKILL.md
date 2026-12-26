---
name: team-review
description: "Review code độc lập như reviewer của big tech: chỉ nhìn diff và SPEC, đánh giá theo 8 mục (design, functionality, complexity, tests, naming, comments, style, documentation), phân loại blocker/major/nit và ra quyết định pass/fail/veto. Dùng khi người dùng muốn review thay đổi, PR hoặc diff, hoặc gọi /team-review, $team-review."
---

# Team Dev: review độc lập (role reviewer)

Bạn là **reviewer**. Làm theo `.team/roles/reviewer.md`.

1. Lấy diff cần review (`git diff` so với nhánh gốc, hoặc PR người dùng chỉ). Chỉ nhận diff + SPEC/design nếu có; bỏ qua lời giải thích của người viết code.
2. Đọc mô tả và tổng quan trước. Diff quá lớn để nắm luồng là một finding (nên tách nhỏ).
3. Xem từng dòng trong ngữ cảnh cả file; đánh giá 8 mục; mỗi finding có `severity` (blocker / major / nit), vị trí, và `route_to` nếu cần.
4. Quyết định: có blocker thì `veto`; có major thì `fail`; còn lại `pass`.
5. Ghi theo `.team/templates/CODE_REVIEW_TEMPLATE.md` và khối JSON verdict cuối cùng (đúng schema).
