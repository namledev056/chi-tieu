import { expect, test, type Browser, type Page } from "@playwright/test";
import { addTx, nav } from "./helpers";

/**
 * Household sharing against a real deployment and its Supabase project: two phones (two browser
 * contexts) create a household, join it by invite link, and see each other's changes.
 *
 * Skipped unless SHARING_E2E_URL is set, because it writes to a real Supabase project:
 *   SHARING_E2E_URL=https://your-app.vercel.app npx playwright test sharing
 * It cleans up after itself: both members leave, which deletes the household and its data.
 */
const URL = process.env.SHARING_E2E_URL?.replace(/\/$/, "");

test.skip(!URL, "set SHARING_E2E_URL to run against a deployment with Supabase configured");
test.describe.configure({ mode: "serial" });

async function phone(browser: Browser) {
  const ctx = await browser.newContext({ locale: "vi-VN", serviceWorkers: "block" });
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept()); // confirm "Rời nhóm"
  return page;
}

const sharing = (page: Page) => page.getByRole("region", { name: "Dùng chung với gia đình" });
const members = (page: Page) => page.getByRole("list", { name: "Thành viên" });

/** Push and pull now instead of waiting for realtime, then wait until the app says it's synced. */
async function syncNow(page: Page) {
  await nav(page, "Cài đặt").click();
  await sharing(page).getByRole("button", { name: "Đồng bộ ngay" }).click();
  await expect(page.getByTestId("sync-status")).toHaveText(/Đã đồng bộ lúc/, { timeout: 15_000 });
}

test("create a household, join by invite link, and sync both ways", async ({ browser }) => {
  test.setTimeout(120_000);
  const tag = Date.now().toString(36);
  const husband = `Chồng ${tag}`;
  const wife = `Vợ ${tag}`;
  const note = `Cà phê e2e ${tag}`;

  // Phone A creates the household.
  const a = await phone(browser);
  await a.goto(URL!);
  await nav(a, "Cài đặt").click();
  await sharing(a).getByLabel("Tên của bạn").fill(husband);
  await sharing(a).getByRole("button", { name: "Tạo nhóm gia đình" }).click();
  await expect(members(a)).toContainText(husband, { timeout: 20_000 });

  // A makes an invite; the QR image's alt text carries the code.
  await sharing(a).getByRole("button", { name: "Mời vợ/chồng" }).click();
  const qr = sharing(a).getByRole("img", { name: /Mã QR mời vào nhóm/ });
  const code = (await qr.getAttribute("alt"))!.match(/mã (\w{8})$/)![1];

  const b = await phone(browser);
  try {
    // Phone B opens the invite link: it lands on Settings, enters a name and joins.
    await b.goto(`${URL}/?join=${code}`);
    await expect(sharing(b)).toContainText("Bạn được mời dùng chung sổ chi tiêu");
    await expect(b).not.toHaveURL(/join=/);
    await sharing(b).getByLabel("Tên của bạn").fill(wife);
    await sharing(b).getByRole("button", { name: "Tham gia" }).click();
    await expect(members(b)).toContainText(husband, { timeout: 20_000 });
    await expect(members(b)).toContainText(wife);

    // A sees the new member too.
    await expect(async () => {
      await syncNow(a);
      await expect(members(a)).toContainText(wife);
    }).toPass({ timeout: 30_000 });

    // B adds an expense; A sees it, labelled with B's name.
    await addTx(b, { amount: 45000, category: "Ăn uống", note });
    await expect(async () => {
      await syncNow(a);
      await nav(a, "Giao dịch").click();
      await expect(a.getByRole("button", { name: new RegExp(note) })).toContainText(wife, { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });

    // A deletes it; it disappears on B.
    await a.getByRole("button", { name: new RegExp(note) }).click();
    await a.getByRole("dialog").getByRole("button", { name: "Xóa", exact: true }).click();
    await expect(async () => {
      await syncNow(a);
      await syncNow(b);
      await nav(b, "Giao dịch").click();
      await expect(b.getByRole("button", { name: new RegExp(note) })).toHaveCount(0, { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
  } finally {
    // Clean up: both leave; the last one out deletes the household and its rows.
    for (const page of [b, a]) {
      await page.keyboard.press("Escape"); // close a sheet left open by a failed step
      await nav(page, "Cài đặt").click();
      const leave = sharing(page).getByRole("button", { name: "Rời nhóm" });
      if (await leave.isVisible()) {
        await leave.click();
        await expect(sharing(page).getByRole("button", { name: "Tạo nhóm gia đình" })).toBeVisible({ timeout: 15_000 });
      }
      await page.context().close();
    }
  }
});
