# Triển khai Kakuin trên Cloudflare Free Tier

Thư mục `cloudflare/` đóng gói toàn bộ MVP Kakuin chạy **100% trên gói miễn phí của Cloudflare**, dùng chung đúng hợp đồng API `/api/*` với server Rust cục bộ (`src/adapters/http/`).

## Các dịch vụ Cloudflare Free Tier được sử dụng

| Dịch vụ                                   | Binding            | Vai trò trong Kakuin                                                                                                                     | Hạn mức Free Tier                            |
| :---------------------------------------- | :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------- |
| **Workers Static Assets**                 | `ASSETS`           | Phục vụ `site/out/` (Next.js + 14 sprite WebP động) trực tiếp từ Edge CDN; chỉ `/api/*` mới gọi Worker (`run_worker_first: ["/api/*"]`). | Không giới hạn request static                |
| **Workers**                               | `src/index.ts`     | REST API + SSE stream + xác thực Bearer token hằng thời gian + CORS.                                                                     | 100.000 requests/ngày                        |
| **D1 (SQLite)**                           | `DB` (`kakuin-db`) | Database quan hệ lưu `runs`, `tasks`, `verdicts`, `gate_runs`, `inbox_messages`, `events`, `project_checks`.                             | 5 GB lưu trữ, 5M đọc/ngày, 100K ghi/ngày     |
| **Workers KV**                            | `IDE_KV`           | Lưu phiên kết nối IDE tạm thời (`ide:sess:*`) tự hết hạn sau 90 giây TTL.                                                                | 1 GB lưu trữ, 100K đọc/ngày, 1K ghi/ngày     |
| **R2 (tùy chọn)**                         | `ARTIFACTS`        | Lưu bản chụp `SPEC.md` và log gate JSON (không tốn phí egress).                                                                          | 10 GB lưu trữ                                |
| **Cloudflare Access / Tunnel (tùy chọn)** | —                  | Nếu muốn bảo vệ `/office` cho team hoặc nối thẳng `kakuin ui` local ra URL HTTPS mà không mở port router.                                | Miễn phí cho team nhỏ (Zero Trust ≤ 50 user) |

## Triển khai lần đầu (4 bước)

```powershell
# 1. Cài dependencies & đăng nhập Cloudflare
cd cloudflare
npm install
npx wrangler login

# 2. Tạo D1 database & KV namespace (copy ID trả về dán vào cloudflare/wrangler.jsonc)
npx wrangler d1 create kakuin-db
npx wrangler kv namespace create IDE_KV

# 3. Đặt secret Bearer token cho IDE/CI gửi event & gate report từ xa
npx wrangler secret put KAKUIN_API_TOKEN

# 4. Chạy migration D1 & deploy cả FE + BE lên Edge
npm run db:migrate:remote
npm run deploy
```

> **Lưu ý về R2 (tùy chọn):** Vào Cloudflare Dashboard → bật R2 → tạo bucket `kakuin-artifacts` → bỏ comment khối `r2_buckets` trong `cloudflare/wrangler.jsonc` rồi chạy lại `npm run deploy`.

## Chạy & kiểm thử local hoàn toàn miễn phí

```powershell
cd cloudflare
npm run typecheck
npm run test:unit        # Unit test engine.ts (computeWaves, JEV, extractAcs, evalTrace, makeStamp)
npm run db:migrate:local
npm run test:integration # Tự bật wrangler dev --local, test Static Assets + D1 + KV + SSE + Maker!=Checker rồi tắt sạch
```

## Đồng bộ kết quả Gate thật từ máy local / CI lên Cloudflare

Vì Cloudflare Edge Worker không thể tự chạy lệnh shell (`cargo test`, `npm test`) trên repo của bạn, Kakuin giữ nguyên bất biến **unverified ≠ passed**:

- `POST /api/gate` không kèm kết quả sẽ đánh dấu `unverified` (`exit_code: 1`).
- Khi chạy thật ở máy local hoặc GitHub Actions, gửi kết quả exit code thật lên `POST /api/gate/report` kèm header `Authorization: Bearer <KAKUIN_API_TOKEN>` để lưu vào D1 và cập nhật trực tiếp lên `/office` và `/gates`.

## GitHub Actions tự động deploy

File [deploy-cloudflare.yml](../.github/workflows/deploy-cloudflare.yml) chạy thủ công (`workflow_dispatch`). Thêm 2 secret trong repo GitHub:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
