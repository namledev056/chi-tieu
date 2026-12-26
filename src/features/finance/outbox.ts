import type { Table } from "dexie";
import { db, type Budget, type Category, type Debt, type DebtPlan, type Goal, type GoalEntry, type SyncKind, type Transaction } from "./db";

/**
 * Local change tracking for household sharing.
 *
 * Every write in repo.ts calls `track` inside its Dexie transaction (which must include db.outbox).
 * While no household is attached nothing is recorded, so a device that never shares keeps no outbox.
 */

const HOUSEHOLD_KEY = "chi-tieu-household";

let attached: string | null = typeof localStorage === "undefined" ? null : localStorage.getItem(HOUSEHOLD_KEY);
let onChange: (() => void) | null = null;

/** The household this device syncs with, or null. */
export const attachedHousehold = () => attached;

export function setAttachedHousehold(id: string | null) {
  attached = id;
  if (id) localStorage.setItem(HOUSEHOLD_KEY, id);
  else localStorage.removeItem(HOUSEHOLD_KEY);
}

/** Called (outside the transaction) after local changes are recorded, to schedule a push. */
export function onLocalChange(fn: (() => void) | null) {
  onChange = fn;
}

export type SyncRow = Transaction | Category | Budget | Debt | DebtPlan | Goal | GoalEntry;

export const tableOf = (kind: SyncKind) =>
  ({
    tx: db.txs,
    cat: db.cats,
    budget: db.budgetItems,
    debt: db.debts,
    debtPlan: db.debtPlans,
    goal: db.goals,
    goalEntry: db.goalEntries,
  })[kind] as unknown as Table<SyncRow, string>;

/** Record that rows changed (or were deleted). No-op when not sharing. */
export async function track(kind: SyncKind, ids: string | string[]) {
  if (!attached) return;
  const at = Date.now();
  const list = Array.isArray(ids) ? ids : [ids];
  if (!list.length) return;
  await db.outbox.bulkPut(list.map((id) => ({ key: `${kind}:${id}`, kind, id, at })));
  // Let the transaction commit before the sync engine reads the outbox.
  setTimeout(() => onChange?.(), 0);
}

/** Queue every local row, e.g. when this device starts sharing. */
export async function trackAll(except?: Set<string>) {
  const at = Date.now();
  const items = [];
  for (const kind of ["cat", "tx", "budget", "debt", "debtPlan", "goal", "goalEntry"] as const) {
    for (const id of (await tableOf(kind).toCollection().primaryKeys()) as string[]) {
      const key = `${kind}:${id}`;
      if (!except?.has(key)) items.push({ key, kind, id, at });
    }
  }
  await db.outbox.bulkPut(items);
}
