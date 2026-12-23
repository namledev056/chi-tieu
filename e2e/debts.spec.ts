import { expect, test, type Page } from "@playwright/test";
import { nav, vnd } from "./helpers";

const plan = {
  type: "chi-tieu/debts",
  version: 1,
  debts: [
    {
      name: "Thẻ A",
      kind: "card",
      balance: 10_000_000,
      balanceDate: "2026-12-31",
      monthly: 0,
      note: "",
      plan: [
        { month: "2027-01", amount: 6_000_000, interest: 200_000 },
        { month: "2027-02", amount: 0, payoff: true },
      ],
    },
    { name: "Vay B", kind: "loan", balance: 3_000_000, balanceDate: "2026-12-31", monthly: 1_000_000, note: "", plan: [] },
  ],
};

const debtsTab = (page: Page) =>
  page.getByRole("navigation", { name: "Điều hướng" }).getByRole("button", { name: "Nợ", exact: true });

async function importPlan(page: Page, content: unknown) {
  await page.getByLabel("Nhập kế hoạch").setInputFiles({
    name: "plan.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(content)),
  });
}

test.beforeEach(async ({ page }, info) => {
  await page.clock.setFixedTime(new Date("2027-01-15T10:00:00"));
  if (info.title.includes("upgrade")) return;
  await page.goto("/");
  await debtsTab(page).click();
});

test("import a plan, see what's due, pay it, and the balance goes down", async ({ page }) => {
  await expect(page.getByText(/Theo dõi thẻ tín dụng và khoản vay/)).toBeVisible();
  await importPlan(page, plan);
  await expect(page.getByRole("status")).toHaveText("Đã nhập 2 khoản nợ.");

  // Owed today: card 10tr + January interest 200k, loan 3tr
  await expect(page.getByTestId("debt-total")).toHaveText(vnd(13_200_000));
  // Card paid off in February; the loan (1tr a month, no interest) in March
  await expect(page.getByText("Dự kiến trả hết vào 03/2027")).toBeVisible();

  const due = page.getByTestId("debt-due");
  await expect(due).toContainText(`Đã trả 0 ₫ / ${vnd(7_000_000)}`);
  await due.getByRole("button", { name: `Trả Thẻ A ${vnd(6_000_000)}` }).click();

  const sheet = page.getByRole("dialog", { name: "Trả Thẻ A" });
  await expect(sheet.getByLabel("Số tiền")).toHaveValue("6.000.000");
  await sheet.getByRole("button", { name: `Trả ${vnd(6_000_000)}` }).click();
  await expect(sheet).toBeHidden();

  await expect(page.getByTestId("debt-total")).toHaveText(vnd(7_200_000));
  await expect(due).toContainText(`Đã trả ${vnd(6_000_000)} / ${vnd(7_000_000)}`);
  await expect(due.getByLabel("Đã trả đủ")).toBeVisible();

  // The payment is an expense in the "Trả nợ" category
  await nav(page, "Giao dịch").click();
  const row = page.locator("main").getByRole("button", { name: /Thẻ A/ });
  await expect(row).toContainText("Trả nợ");
  await expect(row).toContainText(vnd(6_000_000));

  // Importing the same file again updates the debts instead of adding copies
  await debtsTab(page).click();
  await importPlan(page, plan);
  await expect(page.getByTestId("debt-list").getByRole("button")).toHaveCount(2);
  await expect(page.getByTestId("debt-total")).toHaveText(vnd(7_200_000));
});

test("tapping a month in the projection shows that month's payments", async ({ page }) => {
  await importPlan(page, plan);
  const chart = page.getByTestId("debt-chart");
  await chart.getByRole("button", { name: /^Cuối tháng 2\/2027/ }).click();
  await expect(page.getByRole("heading", { name: "Cần trả tháng 2" })).toBeVisible();
  // February: pay off the card (10.2tr − 6tr = 4.2tr) and the loan's 1tr
  await expect(page.getByTestId("debt-due")).toContainText(`Đã trả 0 ₫ / ${vnd(5_200_000)}`);
});

test("add a debt by hand, edit a plan month, then delete it", async ({ page }) => {
  await importPlan(page, plan);
  await page.getByRole("button", { name: "Thêm khoản nợ" }).click();
  const add = page.getByRole("dialog", { name: "Thêm khoản nợ" });
  await add.getByLabel("Tên khoản nợ").fill("Mượn anh C");
  await add.getByRole("button", { name: "Khoản vay" }).click();
  await add.getByLabel("Dư nợ").fill("5000000");
  await add.getByLabel("Trả mỗi tháng").fill("500000");
  await add.getByRole("button", { name: "Lưu" }).click();
  await expect(add).toBeHidden();
  await expect(page.getByTestId("debt-list")).toContainText("Mượn anh C");
  await expect(page.getByTestId("debt-total")).toHaveText(vnd(18_200_000));

  // Lower the card's February payment: the card is no longer paid off then
  await page.getByTestId("debt-list").getByRole("button", { name: /Thẻ A/ }).click();
  const edit = page.getByRole("dialog", { name: "Sửa khoản nợ" });
  const feb = edit.getByLabel("Số trả tháng 2/2027");
  await expect(feb).toHaveValue("4.200.000");
  await feb.fill("1000000");
  await feb.press("Enter");
  await edit.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByText("1 khoản chưa có kế hoạch trả hết")).toBeVisible();

  page.once("dialog", (d) => d.accept());
  await page.getByTestId("debt-list").getByRole("button", { name: /Mượn anh C/ }).click();
  await page.getByRole("dialog", { name: "Sửa khoản nợ" }).getByRole("button", { name: "Xóa" }).click();
  await expect(page.getByTestId("debt-list").getByRole("button")).toHaveCount(2);
});

test("a file that isn't a debt plan is rejected", async ({ page }) => {
  await importPlan(page, { hello: "world" });
  await expect(page.getByRole("status")).toHaveText("File không đúng định dạng kế hoạch trả nợ của Chi tiêu.");
});

test("debt rows an older app version filed under budgets are moved back on upgrade", async ({ page }) => {
  // Build the v5 database (Dexie version 5 = IndexedDB version 50) as an older app synced it.
  await page.goto("/manifest.webmanifest");
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        indexedDB.deleteDatabase("chi-tieu");
        const req = indexedDB.open("chi-tieu", 50);
        req.onupgradeneeded = () => {
          const db = req.result;
          const txs = db.createObjectStore("txs", { keyPath: "id" });
          ["date", "categoryId", "type"].forEach((i) => txs.createIndex(i, i));
          db.createObjectStore("cats", { keyPath: "id" }).createIndex("type", "type");
          const b = db.createObjectStore("budgetItems", { keyPath: "id" });
          b.createIndex("[categoryId+month]", ["categoryId", "month"]);
          b.createIndex("month", "month");
          b.createIndex("categoryId", "categoryId");
          db.createObjectStore("settings", { keyPath: "key" });
          db.createObjectStore("outbox", { keyPath: "key" });
          db.createObjectStore("transactions", { keyPath: "id", autoIncrement: true });
          db.createObjectStore("categories", { keyPath: "id", autoIncrement: true });
          db.createObjectStore("budgets", { keyPath: "id", autoIncrement: true });
        };
        req.onsuccess = () => {
          const tx = req.result.transaction(["budgetItems", "cats"], "readwrite");
          tx.objectStore("cats").put({ id: "default-0", name: "Ăn uống", icon: "utensils", color: "#e8590c", type: "expense", order: 0 });
          const budgets = tx.objectStore("budgetItems");
          budgets.put({ id: "default-0:2027-01", categoryId: "default-0", month: "2027-01", limit: 2_000_000 });
          budgets.put({ id: "d1", name: "Vay cũ", kind: "loan", balance: 4_000_000, balanceDate: "2026-12-31", monthly: 1_000_000, note: "", order: 0 });
          budgets.put({ id: "d1:2027-01", debtId: "d1", month: "2027-01", amount: 2_500_000 });
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );

  await page.goto("/");
  await debtsTab(page).click();
  await expect(page.getByTestId("debt-list")).toContainText("Vay cũ");
  await expect(page.getByTestId("debt-due")).toContainText(vnd(2_500_000));
  // The real budget stays
  await nav(page, "Ngân sách").click();
  await expect(page.locator("main")).toContainText(vnd(2_000_000));
});
