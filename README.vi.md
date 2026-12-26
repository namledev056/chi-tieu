# Chi tiêu

[English](README.md) · **Tiếng Việt**

App quản lý chi tiêu cá nhân, chạy hoàn toàn trên trình duyệt. Dữ liệu chỉ lưu trên máy của bạn (IndexedDB), không có server, không cần tài khoản. Nếu muốn, bạn có thể dùng chung với vợ/chồng qua project Supabase của riêng bạn.

## Tính năng

- **Giao dịch**: ghi thu/chi theo danh mục, tìm kiếm, xem theo tháng. Phím + để cộng nhiều khoản lẻ.
- **Quét bill hoặc ảnh chuyển khoản**: chọn ảnh có sẵn hoặc chụp mới, app tự điền số tiền, ngày, ghi chú, thu hay chi và đoán danh mục để bạn kiểm tra rồi lưu. Chữ được đọc ngay trên máy (Tesseract, mô hình tiếng Việt), ảnh không bị gửi đi đâu.
- **Tổng quan**: tổng thu, tổng chi, số dư và phân bổ theo danh mục.
- **Báo cáo tháng**: tổng chi so với tháng trước, biểu đồ 6 tháng (chạm vào cột để xem tháng đó), chi theo ngày và mức tăng giảm của từng danh mục. Biểu đồ nào cũng có bảng số liệu đi kèm.
- **Nợ**: gom thẻ tín dụng và khoản vay một chỗ: tổng dư nợ, tháng này cần trả bao nhiêu (bấm Trả là ghi luôn một khoản chi "Trả nợ"), biểu đồ dư nợ dự kiến và khi nào hết từng khoản. Thêm tay hoặc nhập file kế hoạch (xem bên dưới).
- **Tiết kiệm**: đặt mục tiêu (số tiền và hạn không bắt buộc), ghi mỗi lần gửi vào hay rút ra, xem mỗi tháng cần để dành bao nhiêu. Mở từ Tổng quan; tiền để dành không tính là chi tiêu.
- **Ngân sách**: đặt hạn mức theo danh mục, cộng thêm vào hạn mức đang có.
- **Chia tiền**: chia hoá đơn cho nhiều người và tạo mã **VietQR** để chuyển khoản; quét mã QR ngân hàng để lấy thông tin người nhận.
- **Dùng chung với gia đình** (không bắt buộc): tạo nhóm, gửi link mời cho vợ/chồng là cả hai cùng thấy giao dịch, danh mục, ngân sách, nợ và tiết kiệm. Không cần email hay mật khẩu. Mỗi giao dịch có ghi ai đã nhập.
- **Sao lưu**: xuất/nhập CSV.
- **Song ngữ**: tiếng Việt (mặc định) và tiếng Anh, đổi trong Cài đặt.
- **PWA**: cài lên màn hình chính, dùng được khi offline.

## Quyền riêng tư

Mọi dữ liệu nằm trong IndexedDB của trình duyệt. Khi chưa bật dùng chung, app không gọi API bên ngoài, kể cả khi tạo hay đọc mã VietQR. Xoá dữ liệu trình duyệt là mất dữ liệu, nên hãy xuất CSV định kỳ.

Tính năng dùng chung chỉ hoạt động khi bạn tự cấu hình. Khi tạo hoặc tham gia nhóm gia đình, giao dịch, danh mục, ngân sách, nợ và tiết kiệm được gửi lên project Supabase bạn đã cấu hình, và các thành viên trong nhóm đọc được. Tài khoản nhận tiền và ngôn ngữ vẫn chỉ lưu trên máy.

## Dùng chung với vợ/chồng (Supabase)

Cần một project Supabase, gói miễn phí là đủ. App vẫn local-first: vẫn đọc ghi IndexedDB như cũ, vẫn dùng offline được, còn thay đổi thì được đồng bộ ngầm. Nếu hai người cùng sửa một mục, bản sửa sau cùng được giữ.

1. Tạo project tại [supabase.com](https://supabase.com).
2. Vào **SQL Editor**, chạy file [`supabase/schema.sql`](supabase/schema.sql). File này tạo bảng, phân quyền RLS và các hàm. Chạy lại nhiều lần cũng không sao, và nên chạy lại mỗi khi cập nhật app.
3. Vào **Authentication → Sign In / Providers**, bật **Allow anonymous sign-ins**. App không có màn đăng nhập: mỗi máy tham gia nhóm bằng một tài khoản ẩn danh.
4. Chép `.env.example` thành `.env.local`, điền **Project URL** và khoá **publishable** (`sb_publishable_…`) lấy ở **Project Settings → API Keys**. Project cũ dùng khoá **anon** thì điền vào `NEXT_PUBLIC_SUPABASE_ANON_KEY` cũng được. Sau đó build lại (`npm run build && npm start`).
5. Trên điện thoại: **Cài đặt → Dùng chung với gia đình →** nhập tên **→ Tạo nhóm gia đình → Mời vợ/chồng**. Gửi link mời, hoặc cho người kia quét mã QR. Người kia mở link, nhập tên, chọn gộp dữ liệu đang có trên máy họ hay bỏ đi, rồi bấm **Tham gia**.

Mỗi máy được nhận ra qua dữ liệu trình duyệt. Nếu ai đó xoá dữ liệu trình duyệt hoặc đổi máy thì gửi lại link mời mới cho họ. Dữ liệu của nhóm vẫn còn trên máy người kia và trên Supabase.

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

## File kế hoạch trả nợ

Nợ → Nhập kế hoạch đọc một file JSON. Nhập lại sẽ cập nhật khoản nợ cùng tên và thay kế hoạch của nó.

```json
{
  "type": "chi-tieu/debts",
  "version": 1,
  "debts": [
    {
      "name": "Thẻ A", "kind": "card", "balance": 10000000, "balanceDate": "2026-12-31",
      "monthly": 0, "rate": 2.5, "note": "",
      "plan": [
        { "month": "2027-01", "amount": 6000000, "interest": 200000 },
        { "month": "2027-02", "amount": 0, "payoff": true }
      ]
    }
  ]
}
```

`kind` là `card` (thẻ) hoặc `loan` (khoản vay); số tiền tính bằng đồng. `monthly` dùng cho tháng không có trong `plan`; `rate` (%/tháng) dùng khi tháng đó không có `interest`; `payoff` nghĩa là trả hết phần còn lại trong tháng đó.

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
