import { expect, test } from "@playwright/test";
import { addTx, EMOJI, nav, smallTargets } from "./helpers";

test("category icons are SVG, with no emoji on any screen", async ({ page }) => {
  await page.goto("/");
  await addTx(page, { amount: 45000, category: "Ăn uống" });

  for (const tab of ["Tổng quan", "Giao dịch", "Ngân sách", "Cài đặt"] as const) {
    await nav(page, tab).click();
    await expect(page.locator("main")).not.toHaveText(EMOJI);
  }

  await page.getByRole("button", { name: "Thêm giao dịch" }).click();
  const radios = page.getByRole("radiogroup", { name: "Danh mục" }).getByRole("radio");
  await expect(radios.first()).toBeVisible();
  for (const r of await radios.all()) {
    await expect(r.locator("svg")).toHaveCount(1);
    await expect(r).not.toHaveText(EMOJI);
  }
});

test("add a new category with an icon and color from the pickers", async ({ page }) => {
  await page.goto("/");
  await nav(page, "Cài đặt").click();
  await page.getByRole("button", { name: "Thêm", exact: true }).first().click();

  await page.getByLabel("Tên danh mục").fill("Cà phê sáng");
  const icons = page.getByRole("radiogroup", { name: "Biểu tượng" });
  await icons.getByRole("radio", { name: "Cà phê" }).click();
  await expect(icons.getByRole("radio", { name: "Cà phê" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radiogroup", { name: "Màu" }).getByRole("radio", { name: "Xanh lá" }).click();
  await page.getByRole("button", { name: "Lưu" }).click();

  await expect(page.getByRole("button", { name: /Cà phê sáng/ })).toBeVisible();

  await page.getByRole("button", { name: "Thêm giao dịch" }).click();
  const radio = page.getByRole("radio", { name: "Cà phê sáng" });
  await expect(radio).toBeVisible();
  await expect(radio.locator("svg")).toHaveCount(1);
});

test("legacy data (emoji icons) is migrated to SVG icons", async ({ page }) => {
  // Create the DB exactly as v1 did (Dexie version 1 = IndexedDB version 10) before the app opens.
  await page.goto("/manifest.webmanifest");
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("chi-tieu", 10);
        req.onupgradeneeded = () => {
          const db = req.result;
          const tx = db.createObjectStore("transactions", { keyPath: "id", autoIncrement: true });
          tx.createIndex("date", "date");
          tx.createIndex("categoryId", "categoryId");
          tx.createIndex("type", "type");
          const cats = db.createObjectStore("categories", { keyPath: "id", autoIncrement: true });
          cats.createIndex("type", "type");
          const b = db.createObjectStore("budgets", { keyPath: "id", autoIncrement: true });
          b.createIndex("[categoryId+month]", ["categoryId", "month"], { unique: true });
          b.createIndex("month", "month");
          b.createIndex("categoryId", "categoryId");
          cats.add({ name: "Ăn uống", icon: "🍜", color: "#e8590c", type: "expense", order: 0 });
          cats.add({ name: "Thú cưng", icon: "🐶", color: "#1c7ed6", type: "expense", order: 1 });
          cats.add({ name: "Lương", icon: "💼", color: "#2f9e44", type: "income", order: 2 });
          // A transaction and a budget in "Thú cưng" (id 2), to check references survive the id change.
          tx.add({ type: "expense", amount: 120000, categoryId: 2, date: "2026-01-05", note: "Hạt cho mèo", createdAt: 1 });
          b.add({ categoryId: 2, month: "2026-01", limit: 500000 });
        };
        req.onsuccess = () => {
          req.result.close();
          resolve();
        };
        req.onerror = () => reject(req.error);
      }),
  );

  await page.goto("/");
  await nav(page, "Cài đặt").click();
  for (const name of ["Ăn uống", "Thú cưng", "Lương"]) {
    const row = page.getByRole("button", { name });
    await expect(row.locator("svg")).toHaveCount(1);
    await expect(row).not.toHaveText(EMOJI);
  }

  type Row = Record<string, string | number>;
  const { cats, txs, budgets } = await page.evaluate(
    () =>
      new Promise<{ cats: Row[]; txs: Row[]; budgets: Row[] }>((resolve) => {
        const req = indexedDB.open("chi-tieu");
        req.onsuccess = () => {
          const t = req.result.transaction(["cats", "txs", "budgetItems"]);
          const out: Record<string, Row[]> = {};
          for (const [name, key] of [["cats", "cats"], ["txs", "txs"], ["budgetItems", "budgets"]]) {
            const all = t.objectStore(name).getAll();
            all.onsuccess = () => (out[key] = all.result);
          }
          t.oncomplete = () => resolve(out as { cats: Row[]; txs: Row[]; budgets: Row[] });
        };
      }),
  );
  cats.sort((a, b) => Number(a.order) - Number(b.order));
  // An unknown emoji (🐶) falls back to the default expense icon.
  expect(cats.map((c) => c.icon)).toEqual(["utensils", "package", "briefcase"]);
  // v4 gave every row a string id and kept references pointing at the same category.
  const pet = cats[1];
  expect(typeof pet.id).toBe("string");
  expect(txs).toHaveLength(1);
  expect(txs[0]).toMatchObject({ categoryId: pet.id, note: "Hạt cho mèo", amount: 120000 });
  expect(budgets).toEqual([{ id: `${pet.id}:2026-01`, categoryId: pet.id, month: "2026-01", limit: 500000 }]);
});

test("every button has at least a 44px touch target", async ({ page }) => {
  await page.goto("/");
  await addTx(page, { amount: 45000, category: "Ăn uống" });

  for (const tab of ["Tổng quan", "Giao dịch", "Ngân sách", "Cài đặt"] as const) {
    await nav(page, tab).click();
    expect(await smallTargets(page), `màn ${tab}`).toEqual([]);
  }

  await page.getByRole("button", { name: "Thêm", exact: true }).first().click();
  expect(await smallTargets(page), "trình sửa danh mục").toEqual([]);
  await page.getByRole("button", { name: "Hủy" }).click();

  await page.getByRole("button", { name: "Thêm giao dịch" }).click();
  expect(await smallTargets(page), "sheet thêm giao dịch").toEqual([]);
});

test("focus ring shows for keyboard use", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Chọn tháng" })).toBeVisible();
  await page.keyboard.press("Tab");
  const outline = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    return el === document.body ? "no focus" : getComputedStyle(el).outlineStyle;
  });
  expect(outline).toBe("solid");
});
