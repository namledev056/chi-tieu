import { expect, test } from "@playwright/test";
import { parseReceipt } from "../src/features/finance/receipt";

// Unit tests for the receipt/transfer parser, on text shaped like real OCR output.
const today = new Date(2026, 11, 23);

test("bank transfer sent: amount, date, transfer note, expense", () => {
  const g = parseReceipt(
    `Chuyển tiền thành công
-1.250.000 VND
23/12/2026 10:26
Tên người nhận
NGUYEN THI LAN
Số tài khoản
0123456789
Nội dung
Tien nha thang 12
Mã giao dịch 5123456789`,
    today,
  );
  expect(g).toMatchObject({ type: "expense", amount: 1250000, date: "2026-12-23", note: "Tien nha thang 12" });
});

test("money received: plus sign means income", () => {
  const g = parseReceipt(
    `Nhận tiền thành công
+500.000đ
Từ TRAN VAN BINH
Lời nhắn: tra tien an trua
22/12/2026 12:01`,
    today,
  );
  expect(g).toMatchObject({ type: "income", amount: 500000, date: "2026-12-22", note: "tra tien an trua" });
});

test("café receipt: picks the total, not cash given or change; guesses food", () => {
  const g = parseReceipt(
    `HIGHLANDS COFFEE
123 Nguyễn Huệ, Q1
HÓA ĐƠN BÁN HÀNG
Ngày: 21/12/2026 08:15
Phin Sữa Đá 2 x 29.000 58.000
Bánh mì que 1 x 19.000 19.000
Tổng cộng 77.000
Tiền khách đưa 100.000
Tiền thừa 23.000`,
    today,
  );
  expect(g).toMatchObject({ type: "expense", amount: 77000, date: "2026-12-21", note: "HIGHLANDS COFFEE", category: "food" });
});

test("label and amount on separate lines", () => {
  expect(parseReceipt("SIÊU THỊ WINMART\nTỔNG TIỀN\n245.500 đ", today)).toMatchObject({
    amount: 245500,
    category: "shopping",
    note: "SIÊU THỊ WINMART",
  });
});

test("OCR that lost the accents and uses commas", () => {
  expect(parseReceipt("Tong cong: 1,250,000 VND\nCam on quy khach", today).amount).toBe(1250000);
});

test("electricity bill is a bill; account and phone numbers are not amounts", () => {
  const g = parseReceipt(
    `EVN HCMC
Hotline 19009000
Mã khách hàng PE01234567890
Số tiền thanh toán: 1.034.200 đ
Kỳ 12/2026`,
    today,
  );
  expect(g).toMatchObject({ type: "expense", amount: 1034200, category: "bills" });
});

test("nothing usable: amount 0, no date in the future", () => {
  const g = parseReceipt("Cảm ơn quý khách\nHẹn gặp lại 31/12/2099", today);
  expect(g.amount).toBe(0);
  expect(g.date).toBeUndefined();
});

test("Scan: upload a transfer screenshot, OCR fills the form, user saves", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");

  // Draw a banking-app style screenshot, as a PNG the user would pick from their photos.
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 720;
    c.height = 900;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#111";
    const lines: [string, number][] = [
      ["Chuyển tiền thành công", 40],
      ["-1.250.000 VND", 56],
      ["20/12/2026 10:26", 32],
      ["Người nhận: NGUYEN THI LAN", 32],
      ["Nội dung: Tien nha thang 12", 32],
    ];
    let y = 120;
    for (const [text, size] of lines) {
      g.font = `600 ${size}px sans-serif`;
      g.fillText(text, 48, y);
      y += size * 2.6;
    }
    return c.toDataURL("image/png");
  });

  await page.getByRole("button", { name: "Thêm giao dịch" }).click();
  const sheet = page.getByRole("dialog", { name: "Thêm giao dịch" });
  await expect(sheet.getByRole("button", { name: "Quét ảnh bill hoặc chuyển khoản" })).toBeVisible();
  await sheet.locator('input[type="file"][accept="image/*"]').setInputFiles({
    name: "chuyen-khoan.png",
    mimeType: "image/png",
    buffer: Buffer.from(dataUrl.split(",")[1], "base64"),
  });

  await expect(sheet.getByTestId("scan-status")).toContainText("Đã điền từ ảnh", { timeout: 60_000 });
  await expect(sheet.getByLabel("Số tiền")).toContainText("1.250.000");
  await expect(sheet.getByLabel("Ghi chú")).toHaveValue(/Tien nha thang 12/i);
  await expect(sheet.getByLabel("Ngày: 20/12")).toHaveValue("2026-12-20");

  await sheet.getByRole("button", { name: "Lưu khoản chi" }).click();
  await expect(sheet).toBeHidden();
});
