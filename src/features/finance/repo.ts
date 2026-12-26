import {
  budgetId,
  db,
  DEBT_CATEGORY_ID,
  debtPlanId,
  newId,
  type Category,
  type Debt,
  type Goal,
  type Transaction,
  type TxType,
} from "./db";
import type { DebtImport } from "./debts";
import { attachedHousehold, track } from "./outbox";
import { DEFAULT_ICON } from "./icons";
import { parseAmount } from "./money";
import type { Payee } from "./vietqr";
import { DICTS, type Lang } from "./i18n";

export type TxInput = Omit<Transaction, "id" | "createdAt" | "by">;

/** Who is signed in to the household, recorded on new transactions. Set by sharing.ts. */
let currentUser: string | undefined;
export const setCurrentUser = (id: string | undefined) => {
  currentUser = id;
};

/* ---------- Transactions ---------- */

export const saveTransaction = (input: TxInput, id?: string) =>
  db.transaction("rw", db.txs, db.outbox, async () => {
    if (id) await db.txs.update(id, input);
    else {
      id = newId();
      const by = attachedHousehold() ? currentUser : undefined;
      await db.txs.add({ ...input, id, createdAt: Date.now(), ...(by && { by }) });
    }
    await track("tx", id);
  });

export const deleteTransaction = (id: string) =>
  db.transaction("rw", db.txs, db.outbox, async () => {
    await db.txs.delete(id);
    await track("tx", id);
  });

export const monthTransactions = (month: string) =>
  db.txs
    .where("date")
    .between(`${month}-01`, `${month}-31`, true, true)
    .toArray();

/** Transactions from the first day of `fromMonth` to the last of `toMonth`. */
export const rangeTransactions = (fromMonth: string, toMonth: string) =>
  db.txs.where("date").between(`${fromMonth}-01`, `${toMonth}-31`, true, true).toArray();

/* ---------- Categories ---------- */

export async function listCategories() {
  const all = await db.cats.toArray();
  return all.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export const addCategory = (input: Omit<Category, "id" | "order">) =>
  db.transaction("rw", db.cats, db.outbox, async () => {
    const all = await db.cats.toArray();
    const order = all.reduce((max, c) => Math.max(max, c.order), -1) + 1;
    const id = newId();
    await db.cats.add({ ...input, id, order });
    await track("cat", id);
    return id;
  });

export const updateCategory = (id: string, patch: Partial<Omit<Category, "id">>) =>
  db.transaction("rw", db.cats, db.outbox, async () => {
    await db.cats.update(id, patch);
    await track("cat", id);
  });

/** Thrown by deleteCategory when it would remove the last category of a type. */
export class LastCategoryError extends Error {}

/** Delete a category, moving its transactions to an "Other" category of the same type. */
export async function deleteCategory(cat: Category) {
  const others = (await db.cats.where("type").equals(cat.type).toArray()).filter(
    (c) => c.id !== cat.id,
  );
  if (!others.length) {
    throw new LastCategoryError();
  }
  const fallback = others.find((c) => /khác|other/i.test(c.name)) ?? others[0];
  await db.transaction("rw", [db.txs, db.cats, db.budgetItems, db.outbox], async () => {
    const moved = (await db.txs.where("categoryId").equals(cat.id).primaryKeys()) as string[];
    await db.txs.where("categoryId").equals(cat.id).modify({ categoryId: fallback.id });
    const budgets = (await db.budgetItems.where("categoryId").equals(cat.id).primaryKeys()) as string[];
    await db.budgetItems.bulkDelete(budgets);
    await db.cats.delete(cat.id);
    await track("tx", moved);
    await track("budget", budgets);
    await track("cat", cat.id);
  });
  return fallback;
}

/* ---------- Budgets ---------- */

export const monthBudgets = (month: string) =>
  db.budgetItems.where("month").equals(month).toArray();

export const setBudget = (categoryId: string, month: string, limit: number) =>
  db.transaction("rw", db.budgetItems, db.outbox, async () => {
    const id = budgetId(categoryId, month);
    if (limit <= 0) {
      if (!(await db.budgetItems.get(id))) return;
      await db.budgetItems.delete(id);
    } else await db.budgetItems.put({ id, categoryId, month, limit });
    await track("budget", id);
  });

export async function copyBudgets(fromMonth: string, toMonth: string) {
  const prev = await monthBudgets(fromMonth);
  await db.transaction("rw", db.budgetItems, db.outbox, async () => {
    for (const b of prev) await setBudget(b.categoryId, toMonth, b.limit);
  });
  return prev.length;
}

/* ---------- Debts ---------- */

export const listDebts = async () => (await db.debts.toArray()).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

export const listDebtPlans = () => db.debtPlans.toArray();

/** Every transaction recorded as a debt payment. */
export const debtPayments = () => db.txs.where("debtId").above("").toArray();

export type DebtInput = Omit<Debt, "id" | "order">;

export const saveDebt = (input: DebtInput, id?: string) =>
  db.transaction("rw", db.debts, db.outbox, async () => {
    if (id) await db.debts.update(id, input);
    else {
      const all = await db.debts.toArray();
      id = newId();
      await db.debts.add({ ...input, id, order: all.reduce((max, d) => Math.max(max, d.order), -1) + 1 });
    }
    await track("debt", id);
    return id;
  });

/** Delete a debt and its plan. Its payments stay as ordinary expenses. */
export const deleteDebt = (id: string) =>
  db.transaction("rw", [db.debts, db.debtPlans, db.txs, db.outbox], async () => {
    const plans = (await db.debtPlans.where("debtId").equals(id).primaryKeys()) as string[];
    const payments = (await db.txs.where("debtId").equals(id).primaryKeys()) as string[];
    await db.debtPlans.bulkDelete(plans);
    await db.txs.where("debtId").equals(id).modify((t) => {
      delete t.debtId;
    });
    await db.debts.delete(id);
    await track("debtPlan", plans);
    await track("tx", payments);
    await track("debt", id);
  });

/** Change the planned payment of one month; 0 plans nothing that month. */
export const setDebtPlan = (debtId: string, month: string, amount: number) =>
  db.transaction("rw", db.debtPlans, db.outbox, async () => {
    const id = debtPlanId(debtId, month);
    const old = await db.debtPlans.get(id);
    await db.debtPlans.put({ ...old, id, debtId, month, amount, payoff: false });
    await track("debtPlan", id);
  });

/** Record a payment as an expense in the "Debt payments" category (created if missing). */
export async function recordDebtPayment(debt: Debt, amount: number, date: string, note: string, categoryName: string) {
  await db.transaction("rw", [db.cats, db.txs, db.outbox], async () => {
    if (!(await db.cats.get(DEBT_CATEGORY_ID))) {
      const all = await db.cats.toArray();
      const order = all.reduce((max, c) => Math.max(max, c.order), -1) + 1;
      await db.cats.add({ id: DEBT_CATEGORY_ID, name: categoryName, icon: "hand-coins", color: "#5c7cfa", type: "expense", order });
      await track("cat", DEBT_CATEGORY_ID);
    }
    await saveTransaction({ type: "expense", amount, categoryId: DEBT_CATEGORY_ID, date, note, debtId: debt.id });
  });
}

/**
 * Add debts from a plan file. A debt with the same name (ignoring case) is updated and its plan
 * replaced, so importing the same file twice changes nothing.
 */
export const importDebts = (items: DebtImport[]) =>
  db.transaction("rw", db.debts, db.debtPlans, db.outbox, async () => {
    const existing = await db.debts.toArray();
    const byName = new Map(existing.map((d) => [d.name.trim().toLowerCase(), d]));
    let order = existing.reduce((max, d) => Math.max(max, d.order), -1);
    for (const { plan, ...fields } of items) {
      const old = byName.get(fields.name.toLowerCase());
      const id = old?.id ?? newId();
      const { rate, ...rest } = fields;
      await db.debts.put({ ...rest, ...(rate !== undefined && { rate }), id, order: old?.order ?? ++order });
      const stale = (await db.debtPlans.where("debtId").equals(id).primaryKeys()) as string[];
      await db.debtPlans.bulkDelete(stale);
      const rows = plan.map((p) => ({ ...p, id: debtPlanId(id, p.month), debtId: id }));
      await db.debtPlans.bulkPut(rows);
      await track("debt", id);
      await track("debtPlan", [...new Set([...stale, ...rows.map((r) => r.id)])]);
      byName.set(fields.name.toLowerCase(), { ...rest, id, order: 0 });
    }
    return items.length;
  });

/* ---------- Savings goals ---------- */

export const listGoals = async () => (await db.goals.toArray()).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

export const listGoalEntries = () => db.goalEntries.toArray();

export const saveGoal = (input: Omit<Goal, "id" | "order">, id?: string) =>
  db.transaction("rw", db.goals, db.outbox, async () => {
    // An undefined deadline removes the stored one.
    if (id) await db.goals.update(id, input);
    else {
      const all = await db.goals.toArray();
      id = newId();
      await db.goals.add({ ...input, id, order: all.reduce((max, g) => Math.max(max, g.order), -1) + 1 });
    }
    await track("goal", id);
  });

export const deleteGoal = (id: string) =>
  db.transaction("rw", db.goals, db.goalEntries, db.outbox, async () => {
    const entries = (await db.goalEntries.where("goalId").equals(id).primaryKeys()) as string[];
    await db.goalEntries.bulkDelete(entries);
    await db.goals.delete(id);
    await track("goalEntry", entries);
    await track("goal", id);
  });

/** Put money into a goal (positive amount) or take it out (negative). */
export const addGoalEntry = (goalId: string, amount: number, date: string) =>
  db.transaction("rw", db.goalEntries, db.outbox, async () => {
    const id = newId();
    await db.goalEntries.add({ id, goalId, amount, date, createdAt: Date.now() });
    await track("goalEntry", id);
  });

export const deleteGoalEntry = (id: string) =>
  db.transaction("rw", db.goalEntries, db.outbox, async () => {
    await db.goalEntries.delete(id);
    await track("goalEntry", id);
  });

/* ---------- Receiving account (bill splitting) ---------- */

export const getPayee = async () =>
  ((await db.settings.get("payee"))?.value as Payee | undefined) ?? null;

export const savePayee = (payee: Payee) => db.settings.put({ key: "payee", value: payee });

export const clearPayee = () => db.settings.delete("payee");

/* ---------- Data ---------- */

export async function wipeData() {
  await db.transaction("rw", db.txs, db.budgetItems, db.outbox, async () => {
    const txs = (await db.txs.toCollection().primaryKeys()) as string[];
    const budgets = (await db.budgetItems.toCollection().primaryKeys()) as string[];
    await db.txs.clear();
    await db.budgetItems.clear();
    await track("tx", txs);
    await track("budget", budgets);
  });
}

/** CSV columns are date,type,amount,category,note. Headers and type words follow the language; import accepts both. */
const CSV_FORMAT: Record<Lang, { header: string; income: string; expense: string }> = {
  vi: { header: "ngay,loai,so_tien,danh_muc,ghi_chu", income: "thu", expense: "chi" },
  en: { header: "date,type,amount,category,note", income: "income", expense: "expense" },
};
export const csvHeader = (lang: Lang) => CSV_FORMAT[lang].header;

function csvEscape(v: string | number) {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function exportCSV(lang: Lang): Promise<string> {
  const f = CSV_FORMAT[lang];
  const [txs, cats] = await Promise.all([
    db.txs.orderBy("date").toArray(),
    db.cats.toArray(),
  ]);
  const names = new Map(cats.map((c) => [c.id, c.name]));
  const lines = txs.map((t) =>
    [t.date, t.type === "income" ? f.income : f.expense, t.amount, names.get(t.categoryId) ?? "", t.note]
      .map(csvEscape)
      .join(","),
  );
  // BOM so Excel reads UTF-8 (Vietnamese) correctly
  return "﻿" + [f.header, ...lines].join("\r\n");
}

export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function parseType(v: string | undefined): TxType | null {
  const s = (v ?? "").trim().toLowerCase();
  if (s === "thu" || s === "income") return "income";
  if (s === "chi" || s === "expense") return "expense";
  return null;
}

export async function importCSV(text: string, lang: Lang) {
  const t = DICTS[lang];
  const rows = parseCSV(text.replace(/^﻿/, "")).filter((r) => r.some((c) => c.trim()));
  const first = rows[0]?.[0]?.trim().toLowerCase();
  const body = first === "ngay" || first === "date" ? rows.slice(1) : rows;
  let added = 0;
  let skipped = 0;

  await db.transaction("rw", db.txs, db.cats, db.outbox, async () => {
    const cats = await db.cats.toArray();
    const resolveCategory = async (rawName: string, type: TxType) => {
      const name = rawName.trim() || (type === "income" ? t.otherIncome : t.otherExpense);
      const found = cats.find((c) => c.type === type && c.name.toLowerCase() === name.toLowerCase());
      if (found) return found.id;
      const cat: Category = {
        id: newId(),
        name,
        icon: DEFAULT_ICON[type],
        color: "#868e96",
        type,
        order: cats.length,
      };
      await db.cats.add(cat);
      await track("cat", cat.id);
      cats.push(cat);
      return cat.id;
    };

    for (const [date = "", kind, amount = "", category = "", note = ""] of body) {
      const type = parseType(kind);
      const value = parseAmount(amount);
      const d = date.trim();
      if (!type || !/^\d{4}-\d{2}-\d{2}$/.test(d) || value <= 0) {
        skipped++;
        continue;
      }
      const id = newId();
      const by = attachedHousehold() ? currentUser : undefined;
      await db.txs.add({
        id,
        ...(by && { by }),
        type,
        amount: value,
        categoryId: await resolveCategory(category, type),
        date: d,
        note: note.trim(),
        createdAt: Date.now(),
      });
      await track("tx", id);
      added++;
    }
  });

  return { added, skipped };
}
