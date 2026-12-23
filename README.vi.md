# Chi tiêu

[English](README.md) · **Tiếng Việt**

App quản lý chi tiêu cá nhân, chạy hoàn toàn trên trình duyệt. Dữ liệu chỉ lưu trên máy của bạn (IndexedDB), không có server, không cần tài khoản. Nếu muốn, bạn có thể dùng chung với vợ/chồng qua project Supabase của riêng bạn.

## Tính năng

- **Giao dịch**: ghi thu/chi theo danh mục, tìm kiếm, xem theo tháng.
- **Tổng quan**: tổng thu, tổng chi, số dư và phân bổ theo danh mục.
- **Ngân sách**: đặt hạn mức theo danh mục, cộng thêm vào hạn mức đang có.
- **Chia tiền**: chia hoá đơn cho nhiều người và tạo mã **VietQR** để chuyển khoản; quét mã QR ngân hàng để lấy thông tin người nhận.
- **Dùng chung với gia đình** (không bắt buộc): hai vợ chồng đăng nhập bằng email, cùng thấy giao dịch, danh mục và ngân sách trên cả hai điện thoại. Mỗi giao dịch có ghi ai đã nhập.
- **Sao lưu**: xuất/nhập CSV.
- **Song ngữ**: tiếng Việt và tiếng Anh, đổi trong Cài đặt.
- **PWA**: cài lên màn hình chính, dùng được khi offline.

## Quyền riêng tư

Mọi dữ liệu nằm trong IndexedDB của trình duyệt. Khi chưa bật dùng chung, app không gọi API bên ngoài, kể cả khi tạo hay đọc mã VietQR. Xoá dữ liệu trình duyệt là mất dữ liệu, nên hãy xuất CSV định kỳ.

Tính năng dùng chung chỉ hoạt động khi bạn tự cấu hình. Khi tạo hoặc tham gia nhóm gia đình, giao dịch, danh mục và ngân sách được gửi lên project Supabase bạn đã cấu hình, và các thành viên trong nhóm đọc được. Tài khoản nhận tiền và ngôn ngữ vẫn chỉ lưu trên máy.

## Dùng chung với vợ/chồng (Supabase)

Cần một project Supabase, gói miễn phí là đủ. App vẫn local-first: vẫn đọc ghi IndexedDB như cũ, vẫn dùng offline được, còn thay đổi thì được đồng bộ ngầm. Nếu hai người cùng sửa một mục, bản sửa sau cùng được giữ.

1. Tạo project tại [supabase.com](https://supabase.com).
2. Vào **SQL Editor**, chạy file [`supabase/schema.sql`](supabase/schema.sql). File này tạo bảng, phân quyền RLS và các hàm. Chạy lại nhiều lần cũng không sao.
3. Vào **Authentication → Email Templates → Magic Link**, thêm mã vào nội dung email, ví dụ `<p>Mã đăng nhập: <b>{{ .Token }}</b></p>`. App đăng nhập bằng mã này, vì bấm link trong email sẽ mở trình duyệt chứ không mở app đã cài.
4. Chép `.env.example` thành `.env.local`, điền **Project URL** và khoá **anon public** lấy ở **Project Settings → API**. Sau đó build lại (`npm run build && npm start`).
5. Trên điện thoại: **Cài đặt → Dùng chung với gia đình →** đăng nhập **→ Tạo nhóm gia đình → Mời vợ/chồng**. Gửi link mời, hoặc cho người kia quét mã QR. Trên máy họ, người kia đăng nhập rồi chọn gộp dữ liệu đang có vào nhóm hay bỏ đi.

Dịch vụ gửi email có sẵn của Supabase chỉ gửi được vài email mỗi giờ. Muốn gửi nhiều hơn thì cấu hình SMTP riêng trong Supabase.

## Công nghệ

[Next.js](https://nextjs.org) 16 · React 19 · TypeScript · [Dexie](https://dexie.org) (IndexedDB) · [Lucide](https://lucide.dev) icons · Playwright cho e2e test.

## Chạy trên máy

Cần Node.js 20 trở lên.

```bash
npm install
npm run dev        # http://localhost:3100
```

### Dùng trên điện thoại (cùng Wi-Fi)

```bash
npm run build && npm start
```

Mở `http://<tên-máy-hoặc-IP>:3100` trên điện thoại (ví dụ `http://my-laptop.local:3100`), rồi chọn "Thêm vào màn hình chính".

> Service worker và tính năng camera (quét QR) cần HTTPS hoặc `localhost`. Khi truy cập qua IP trong mạng LAN, một số trình duyệt sẽ chặn camera.

## Kiểm thử

```bash
npx playwright install chromium   # lần đầu
npm run lint
npm run test:e2e
```

## Cấu trúc thư mục

```
src/app/                 Next.js app router, manifest, đăng ký service worker
src/features/finance/    Toàn bộ tính năng: UI, IndexedDB (db.ts, repo.ts), VietQR (vietqr.ts), ngôn ngữ (i18n.tsx),
                         đồng bộ nhóm gia đình (outbox.ts, sharing.ts, SharingSection.tsx)
supabase/schema.sql      Schema database cho tính năng dùng chung
public/sw.js             Service worker cho chế độ offline
e2e/                     Playwright test
```

## Đóng góp

Mọi đóng góp đều được hoan nghênh. Xem [CONTRIBUTING.md](CONTRIBUTING.md).

## Ủng hộ

Nếu app có ích với bạn, bạn có thể ủng hộ qua [GitHub Sponsors](https://github.com/sponsors/namlxuit056).

## Giấy phép

[MIT](LICENSE)
