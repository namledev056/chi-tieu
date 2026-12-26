import Dexie, { type EntityTable } from "dexie";
import { CATEGORY_ICONS, DEFAULT_ICON, EMOJI_TO_ICON } from "./icons";
import { DICTS, detectLang } from "./i18n";

export type TxType = "income" | "expense";

/** Row ids are strings so that rows created on different devices never collide (see newId). */
export interface Category {
  id: string;
  name: string;
  /** Lucide icon key, see CATEGORY_ICONS in icons.tsx */
  icon: string;
  color: string;
  type: TxType;
  order: number;
}

export interface Transaction {
  id: string;
  type: TxType;
  /** Integer VND, always positive. */
  amount: number;
  categoryId: string;
  /** YYYY-MM-DD in local time */
  date: string;
  note: string;
  createdAt: number;
  /** Supabase user id of whoever added it, when the data is shared with a household. */
  by?: string;
  /** Set when this expense is a payment towards a debt (see Debt). */
  debtId?: string;
}

export interface Budget {
  /** Always `${categoryId}:${month}` (budgetId), so two devices setting the same budget write the same row. */
  id: string;
  categoryId: string;
  /** YYYY-MM */
  month: string;
  limit: number;
}

export type DebtKind = "card" | "loan";

/** Something owed: a credit card or a loan. Payments are expense transactions with `debtId`. */
export interface Debt {
  id: string;
  name: string;
  kind: DebtKind;
  /** Amount owed on `balanceDate` (integer VND), e.g. from a statement or the credit report. */
  balance: number;
  /** YYYY-MM-DD. Payments dated after this day reduce the balance. */
  balanceDate: string;
  /** Monthly interest in percent (2.5 = 2.5%/month), used when a plan month has no interest figure. */
  rate?: number;
  /** Planned payment for months that have no plan entry. 0 = nothing planned. */
  monthly: number;
  note: string;
  order: number;
}

/** Planned payment for one debt in one month. Always `${debtId}:${month}` (debtPlanId). */
export interface DebtPlan {
  id: string;
  debtId: string;
  /** YYYY-MM */
  month: string;
  amount: number;
  /** Expected interest that month, when the plan knows it (keeps projections close to the bank's). */
  interest?: number;
  /** Pay off everything still owed this month (amount is ignored). */
  payoff?: boolean;
}

/** Something being saved for. The amount saved is `initial` plus its entries. */
export interface Goal {
  id: string;
  name: string;
  /** Integer VND; 0 = no target, just putting money aside. */
  target: number;
  /** Already saved when the goal was created. */
  initial: number;
  /** YYYY-MM-DD to reach the target by. */
  deadline?: string;
  order: number;
}

/** Money moved into (positive) or out of (negative) a goal. Not an expense: it is still yours. */
export interface GoalEntry {
  id: string;
  goalId: string;
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  createdAt: number;
}

export const debtPlanId = (debtId: string, month: string) => `${debtId}:${month}`;

/** Category for debt payments, created on first use; the same id on every device. */
export const DEBT_CATEGORY_ID = "debt-payment";

/** Default categories; names are replaced by the user's language on first run (see i18n.tsx). */
export const DEFAULT_CATEGORIES: Omit<Category, "id">[] = [
  { name: "Ăn uống", icon: "utensils", color: "#e8590c", type: "expense", order: 0 },
  { name: "Đi lại", icon: "bike", color: "#1c7ed6", type: "expense", order: 1 },
  { name: "Nhà ở", icon: "house", color: "#7048e8", type: "expense", order: 2 },
  { name: "Hóa đơn", icon: "lightbulb", color: "#f59f00", type: "expense", order: 3 },
  { name: "Mua sắm", icon: "shopping-bag", color: "#d6336c", type: "expense", order: 4 },
  { name: "Giải trí", icon: "clapperboard", color: "#0ca678", type: "expense", order: 5 },
  { name: "Sức khỏe", icon: "pill", color: "#e03131", type: "expense", order: 6 },
  { name: "Giáo dục", icon: "book-open", color: "#3b5bdb", type: "expense", order: 7 },
  { name: "Khác", icon: "package", color: "#868e96", type: "expense", order: 8 },
  { name: "Lương", icon: "briefcase", color: "#2f9e44", type: "income", order: 9 },
  { name: "Thưởng", icon: "gift", color: "#37b24d", type: "income", order: 10 },
  { name: "Kinh doanh", icon: "trending-up", color: "#099268", type: "income", order: 11 },
  { name: "Thu khác", icon: "piggy-bank", color: "#74b816", type: "income", order: 12 },
];

export type SyncKind = "tx" | "cat" | "budget" | "debt" | "debtPlan" | "goal" | "goalEntry";

/** A local change not yet pushed to the household: the row's current state is read at push time. */
export interface OutboxItem {
  /** `${kind}:${id}` */
  key: string;
  kind: SyncKind;
  id: string;
  /** When the change was made (ms); the newer change wins when both people edit the same row. */
  at: number;
}

export const budgetId = (categoryId: string, month: string) => `${categoryId}:${month}`;

/** Ids of the seeded categories, the same on every device so that two fresh installs share them. */
export const defaultCategoryId = (i: number) => `default-${i}`;

/** Random UUID v4. crypto.randomUUID needs a secure context, which a LAN http:// address is not. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Key–value settings, e.g. { key: "payee", value: Payee } */
export interface Setting {
  key: string;
  value: unknown;
}

class FinanceDB extends Dexie {
  txs!: EntityTable<Transaction, "id">;
  cats!: EntityTable<Category, "id">;
  budgetItems!: EntityTable<Budget, "id">;
  settings!: EntityTable<Setting, "key">;
  outbox!: EntityTable<OutboxItem, "key">;
  debts!: EntityTable<Debt, "id">;
  debtPlans!: EntityTable<DebtPlan, "id">;
  goals!: EntityTable<Goal, "id">;
  goalEntries!: EntityTable<GoalEntry, "id">;

  constructor() {
    super("chi-tieu");
    this.version(1).stores({
      transactions: "++id, date, categoryId, type",
      categories: "++id, type",
      budgets: "++id, &[categoryId+month], month, categoryId",
    });
    // v2: category icons moved from emoji to SVG icon keys.
    this.version(2).upgrade((tx) =>
      tx
        .table("categories")
        .toCollection()
        .modify((c: Category) => {
          if (CATEGORY_ICONS[c.icon]) return;
          c.icon = EMOJI_TO_ICON[c.icon.trim()] ?? DEFAULT_ICON[c.type] ?? "tag";
        }),
    );
    // v3: settings table (receiving account for bill splitting).
    this.version(3).stores({ settings: "key" });
    // v4: string ids for household sync. IndexedDB can't change a primary key in place, so rows are
    // copied to new tables with fresh ids (references remapped) and the old tables are dropped.
    this.version(4)
      .stores({
        txs: "id, date, categoryId, type",
        cats: "id, type",
        budgetItems: "id, [categoryId+month], month, categoryId",
        outbox: "key",
      })
      .upgrade(async (tx) => {
        const catIds = new Map<number, string>();
        const oldCats = await tx.table("categories").toArray();
        await tx.table("cats").bulkAdd(
          oldCats.map((c) => {
            const id = newId();
            catIds.set(c.id, id);
            return { ...c, id };
          }),
        );
        const cat = (old: number) => catIds.get(old) ?? String(old);
        const oldTxs = await tx.table("transactions").toArray();
        await tx.table("txs").bulkAdd(oldTxs.map((t) => ({ ...t, id: newId(), categoryId: cat(t.categoryId) })));
        const oldBudgets = await tx.table("budgets").toArray();
        await tx.table("budgetItems").bulkAdd(
          oldBudgets.map((b) => ({ ...b, id: budgetId(cat(b.categoryId), b.month), categoryId: cat(b.categoryId) })),
        );
      });
    this.version(5).stores({ transactions: null, categories: null, budgets: null });
    // v6: debts and their monthly payment plans; payments are transactions with a debtId.
    // An older app version in the same household files unknown synced kinds into budgetItems; move
    // such rows to their tables here, since the sync cursor has already passed them.
    this.version(6)
      .stores({ debts: "id", debtPlans: "id, debtId, month", txs: "id, date, categoryId, type, debtId" })
      .upgrade(async (tx) => {
        for (const row of await tx.table("budgetItems").toArray()) {
          const target = "debtId" in row ? "debtPlans" : "balance" in row ? "debts" : null;
          if (!target) continue;
          await tx.table(target).put(row);
          await tx.table("budgetItems").delete(row.id);
        }
      });
    // v7: savings goals and the money moved in and out of them.
    this.version(7).stores({ goals: "id", goalEntries: "id, goalId" });
    this.on("populate", (tx) => {
      // Seed default categories in the user's language.
      const names = DICTS[detectLang()].defaultCategories;
      tx.table("cats").bulkAdd(
        DEFAULT_CATEGORIES.map((c, i) => ({ ...c, id: defaultCategoryId(i), name: names[i] ?? c.name })),
      );
    });
  }
}

export const db = new FinanceDB();
