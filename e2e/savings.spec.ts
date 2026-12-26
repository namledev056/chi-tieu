import { expect, test } from "@playwright/test";
import { addTx, nav, smallTargets, vnd } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-01-15T10:00:00"));
  await page.goto("/");
});

test("save towards a goal, withdraw, edit and delete it", async ({ page }) => {
  await addTx(page, { amount: 50000, category: "Ăn uống" });
  await page.getByRole("button", { name: /^Tiết kiệm/ }).click();
  await expect(page.getByText("Chưa có mục tiêu nào")).toBeVisible();

  await page.getByRole("button", { name: "Thêm mục tiêu" }).click();
  const add = page.getByRole("dialog", { name: "Thêm mục tiêu" });
  await add.getByLabel("Tên mục tiêu").fill("Du lịch");
  await add.getByLabel(/^Số tiền cần có/).fill("10000000");
  await add.getByLabel("Đã có sẵn").fill("1000000");
  await add.getByLabel(/^Cần đủ trước ngày/).fill("2027-03-31");
  await add.getByRole("button", { name: "Lưu" }).click();

  // 9tr left over January, February and March
  const list = page.getByTestId("savings-list");
  await expect(list).toContainText(`${vnd(3_000_000)}/tháng`);
  // The goal and monthly figure fit on one line on a small phone
  await page.setViewportSize({ width: 360, height: 700 });
  const line = list.getByText(`${vnd(3_000_000)}/tháng`);
  expect((await line.boundingBox())!.height).toBeLessThan(24);
  await list.getByRole("button", { name: /Du lịch/ }).click();

  const goal = page.getByRole("dialog", { name: "Du lịch", exact: true });
  await goal.getByRole("button", { name: "Gửi vào" }).click();
  const deposit = page.getByRole("dialog", { name: "Gửi vào: Du lịch" });
  await expect(deposit.getByLabel("Số tiền")).toHaveValue("3.000.000");
  await deposit.getByRole("button", { name: /^Gửi vào/ }).click();
  await expect(goal.getByTestId("goal-saved")).toHaveText(vnd(4_000_000));

  // This month's share is in: same monthly figure, and nothing more suggested
  await expect(goal).toContainText(`${vnd(3_000_000)}/tháng`);
  await goal.getByRole("button", { name: "Gửi vào" }).click();
  await expect(deposit.getByLabel("Số tiền")).toHaveValue("");
  await deposit.getByRole("button", { name: "Đóng" }).click();

  await goal.getByRole("button", { name: "Rút ra" }).click();
  const withdraw = page.getByRole("dialog", { name: "Rút ra: Du lịch" });
  await withdraw.getByLabel("Số tiền").fill("5000000");
  await expect(withdraw.getByRole("alert")).toHaveText(`Chỉ rút được tối đa ${vnd(4_000_000)}.`);
  await expect(withdraw.getByRole("button", { name: /^Rút ra/ })).toBeDisabled();
  await withdraw.getByLabel("Số tiền").fill("500000");
  await withdraw.getByRole("button", { name: /^Rút ra/ }).click();
  await expect(goal.getByTestId("goal-saved")).toHaveText(vnd(3_500_000));
  expect(await smallTargets(page)).toEqual([]);

  page.once("dialog", (d) => d.accept());
  await goal.getByRole("button", { name: /^Xóa lần ghi −/ }).click();
  await expect(goal.getByTestId("goal-saved")).toHaveText(vnd(4_000_000));

  // Clearing the deadline drops the monthly figure
  await goal.getByRole("button", { name: "Sửa mục tiêu" }).click();
  const edit = page.getByRole("dialog", { name: "Sửa mục tiêu" });
  await edit.getByLabel(/^Cần đủ trước ngày/).fill("");
  await edit.getByRole("button", { name: "Lưu" }).click();
  await expect(list).toContainText("40%");

  // Kept after a reload, shown on the overview, and not counted as spending
  await page.reload();
  await expect(page.getByRole("button", { name: /^Tiết kiệm/ })).toContainText(vnd(4_000_000));
  await nav(page, "Giao dịch").click();
  await expect(page.locator("main")).not.toContainText("Du lịch");
  await nav(page, "Tổng quan").click();

  await page.getByRole("button", { name: /^Tiết kiệm/ }).click();
  await list.getByRole("button", { name: /Du lịch/ }).click();
  await goal.getByRole("button", { name: "Sửa mục tiêu" }).click();
  page.once("dialog", (d) => d.accept());
  await edit.getByRole("button", { name: "Xóa" }).click();
  await expect(page.getByText("Chưa có mục tiêu nào")).toBeVisible();
});

test("the savings row is on the overview even when the month is empty", async ({ page }) => {
  await expect(page.getByRole("button", { name: /^Tiết kiệm/ })).toContainText("Đặt mục tiêu");
});
