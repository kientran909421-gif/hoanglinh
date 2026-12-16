# Hoàng Linh – Quản lý dự án thiết kế & thi công nhà ở

Ứng dụng nội bộ: tiếp nhận khách, khảo sát hiện trạng (điện thoại, offline), nhiệm vụ thiết kế, bóc khối lượng, dự toán và báo giá; quy trình 18 bước "báo giá theo phác thảo trước, bản vẽ chi tiết sau" có phê duyệt. AI (Claude) chỉ **đề xuất**, người có thẩm quyền xác nhận.

## Công nghệ
Next.js 16 (App Router) · Supabase (Postgres + RLS, Auth, Storage, Singapore) · Claude API (`claude-opus-5-5`) · Vercel.

## Biến môi trường
| Biến | Ghi chú |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL project Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Publishable key (công khai, an toàn khi bật RLS) |
| `ANTHROPIC_API_KEY` | Khóa Claude API – chỉ nhập trong Vercel → Settings → Environment Variables, không commit |

## Cài đặt
1. `npm install`
2. Chạy lần lượt `supabase/migrations/*.sql` trong SQL Editor của Supabase (hoặc `supabase db push`).
3. Tạo `.env.local` với 2 biến Supabase ở trên; `npm run dev`.
4. Tạo người dùng đầu tiên (Authentication → Users → Invite), rồi trong SQL Editor: `select bootstrap_owner('email@...', 'Tên công ty', 'Họ tên');`
5. Đăng nhập → Cài đặt → **Nạp mẫu mặc định** (checklist khảo sát, checklist nhu cầu, danh mục công việc; không có đơn giá).

## Kiểm thử
`npm run test:db` – kiểm tra RLS và quy trình trên PGlite. `npm run build`, `npx eslint src`.

## Nguyên tắc dữ liệu
- Bảng `facts` lưu mọi số liệu kèm nguồn (`do_thuc_te`, `khach_cung_cap`, `tai_lieu`, `ai_de_xuat`); AI không bao giờ ghi trạng thái "đã xác minh"; sửa = thêm bản mới (`supersedes`).
- Đơn giá bắt buộc có nguồn và thời hạn; hệ thống không tự đặt giá hay tỷ lệ báo giá.
- Đổi trạng thái bước chỉ qua hàm `set_step_status` / `request_approval` / `decide_approval`; mọi thay đổi ghi `audit_log`.
