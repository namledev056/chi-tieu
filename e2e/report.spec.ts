import { expect, test, type Page } from "@playwright/test";
import { vnd } from "./helpers";

/** Put transactions straight into IndexedDB, then reload so the app reads them. */
async function seed(page: Page, rows: { date: string; amount: number; cat: number; type?: "expense" | "income" }[]) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Xem báo cáo tháng" })).toBeVisible();
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("chi-tieu");
        req.onsuccess = () => {
          const tx = req.result.transaction("txs", "readwrite");
          rows.forEach((r, i) =>
            tx.objectStore("txs").put({
              id: `seed-${i}`,
              type: r.type ?? "expense",
              amount: r.amount,
              categoryId: `default-${r.cat}`,
              date: r.date,
              note: "",
              createdAt: i,
            }),
          );
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
    rows,
  );
  await page.reload();
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-05-20T10:00:00"));
});

test("monthly report: headline, change vs last month, charts, categories, tables", async ({ page }) => {
  await seed(page, [
    { date: "2026-03-10", amount: 100000, cat: 0 },
    { date: "2026-04-08", amount: 200000, cat: 0 },
    { date: "2026-05-03", amount: 150000, cat: 0 },
    { date: "2026-05-12", amount: 60000, cat: 1 },
    { date: "2026-05-12", amount: 40000, cat: 1 },
    { date: "2026-05-01", amount: 1000000, cat: 9, type: "income" },
  ]);

  await page.getByRole("button", { name: "Xem báo cáo tháng" }).click();
  await expect(page.getByRole("heading", { name: "Báo cáo", level: 1 })).toBeVisible();
  await expect(page.getByText("Đã chi tháng 5")).toBeVisible();
  await expect(page.getByText(vnd(250000), { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("report-delta")).toHaveText(`▲ Tăng 25% so với tháng 4 (${vnd(200000)})`);

  // Busiest day: the 3rd (the 12th has two smaller expenses)
  await expect(page.getByText(`3/5 · ${vnd(150000)}`)).toBeVisible();

  // Trend: six month columns, the current one pressed
  const trend = page.getByTestId("trend-chart");
  await expect(trend.getByRole("button")).toHaveCount(6);
  await expect(trend.getByRole("button", { name: `Tháng 5/2026: đã chi ${vnd(250000)}` })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Daily: one column per day; hovering one shows its value
  const daily = page.getByTestId("daily-chart");
  await expect(daily.getByRole("img")).toHaveCount(31);
  await daily.getByRole("img", { name: `Ngày 3/5: đã chi ${vnd(150000)}` }).hover();
  await expect(daily.getByRole("status")).toContainText(vnd(150000));

  // Categories, largest first, with the change vs April
  const cats = page.getByTestId("report-categories");
  await expect(cats.locator("> div").first()).toContainText("Ăn uống");
  await expect(cats.locator("> div").first()).toContainText("Giảm 50k");
  await expect(cats.locator("> div").nth(1)).toContainText("Đi lại");
  await expect(cats.locator("> div").nth(1)).toContainText("Mới tháng này");

  // Table view of the trend
  await trend.locator("..").getByText("Xem bảng số liệu").click();
  await expect(page.getByRole("cell", { name: "4/2026" })).toBeVisible();
  await expect(page.getByRole("row", { name: `4/2026 ${vnd(200000)}` })).toBeVisible();

  // Tapping April's column switches the whole report to April
  await trend.getByRole("button", { name: /^Tháng 4\/2026/ }).click();
  await expect(page.getByText("Đã chi tháng 4")).toBeVisible();
  await expect(page.getByTestId("report-delta")).toHaveText(`▲ Tăng 100% so với tháng 3 (${vnd(100000)})`);

  // Back returns to the overview
  await page.getByRole("button", { name: "Quay lại" }).click();
  await expect(page.getByRole("button", { name: "Xem báo cáo tháng" })).toBeVisible();
});

test("monthly report with no data says so", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Xem báo cáo tháng" }).click();
  await expect(page.getByText("Chưa có khoản chi nào trong 6 tháng gần đây.")).toBeVisible();
});
