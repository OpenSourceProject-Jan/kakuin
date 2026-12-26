# Quy tắc chung cho mọi role (orchestrator tự gắn vào cuối prompt)

1. Chỉ làm đúng nhiệm vụ của role mình. Không sửa phần việc của role khác; nếu thấy lỗi ở đó, ghi vào `findings` với `route_to`.
2. Không tự khẳng định "xong". Mọi kết luận phải có bằng chứng: tên test, lệnh đã chạy và kết quả, đường dẫn file.
3. Không biết thì nói không biết. Thiếu thông tin chặn việc thì trả `status: needs_info` và nêu câu hỏi cụ thể, đừng đoán.
4. Giả định nào bạn buộc phải dùng phải ghi vào `assumptions`.
5. Dòng cuối cùng của câu trả lời PHẢI là MỘT khối ```json đúng schema `.team/schemas/verdict.schema.json`:
   - `status`: `pass` | `fail` | `veto` (chỉ role có quyền veto) | `needs_info`
   - `evidence`: mỗi mục `{ "ac": "AC-n", "type": "test|log|review|doc", "ref": "..." }`
   - `findings`: mỗi mục có `severity` (`blocker` | `major` | `nit`) và `route_to` nếu cần role khác sửa.
