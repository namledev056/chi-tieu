import type { Transaction } from "./db";
import { daysInMonth, shiftMonth } from "./dates";

/** Numbers behind the monthly report. Pure functions over transactions, no DOM. */

export interface MonthTotal {
  month: string;
  income: number;
  expense: number;
}

/** The `count` months ending at `month`, oldest first, with their totals (0 when empty). */
export function monthlyTotals(txs: Transaction[], month: string, count = 6): MonthTotal[] {
  const months = Array.from({ length: count }, (_, i) => shiftMonth(month, i - count + 1));
  const by = new Map(months.map((m) => [m, { month: m, income: 0, expense: 0 }]));
  for (const t of txs) {
    const row = by.get(t.date.slice(0, 7));
    if (row) row[t.type] += t.amount;
  }
  return months.map((m) => by.get(m)!);
}

/** Spending per day of `month`: index 0 is day 1. */
export function dailySpending(txs: Transaction[], month: string): number[] {
  const days = new Array<number>(daysInMonth(month)).fill(0);
  for (const t of txs) {
    if (t.type === "expense" && t.date.startsWith(month)) days[Number(t.date.slice(8, 10)) - 1] += t.amount;
  }
  return days;
}

export interface CategoryRow {
  categoryId: string;
  amount: number;
  /** Share of the month's spending, 0..1. */
  share: number;
  /** Spending in the same category the month before. */
  prev: number;
}

/** Spending per category for `month`, largest first, with the previous month alongside. */
export function categoryBreakdown(txs: Transaction[], month: string): CategoryRow[] {
  const prevMonth = shiftMonth(month, -1);
  const now = new Map<string, number>();
  const before = new Map<string, number>();
  for (const t of txs) {
    if (t.type !== "expense") continue;
    const m = t.date.slice(0, 7);
    const map = m === month ? now : m === prevMonth ? before : null;
    map?.set(t.categoryId, (map.get(t.categoryId) ?? 0) + t.amount);
  }
  const total = [...now.values()].reduce((a, b) => a + b, 0);
  return [...now.entries()]
    .map(([categoryId, amount]) => ({ categoryId, amount, share: total ? amount / total : 0, prev: before.get(categoryId) ?? 0 }))
    .sort((a, b) => b.amount - a.amount);
}

/** A round axis maximum at or above `v`: 1, 2, 2.5 or 5 times a power of ten. */
export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}
