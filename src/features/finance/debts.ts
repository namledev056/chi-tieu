import type { Debt, DebtKind, DebtPlan, Transaction } from "./db";
import { shiftMonth } from "./dates";

/**
 * Debt arithmetic. Pure functions, no DOM.
 *
 * A debt starts from a known balance on `balanceDate`. Each later month adds interest (the plan's
 * figure, else balance × rate) and subtracts payments: what was actually paid for past months,
 * the larger of paid and planned for the current month, and the plan for future months.
 */

export interface DebtMonth {
  month: string;
  /** Planned payment, capped at what is owed. */
  due: number;
  /** Paid so far: expense transactions with this debtId dated in this month. */
  paid: number;
  interest: number;
  /** Projected balance at the end of the month. */
  end: number;
}

export interface DebtStatus {
  debt: Debt;
  /** Owed today: balance + interest so far − payments so far. */
  remaining: number;
  /** All payments made since the balance date. */
  paidTotal: number;
  /** From the balance month until the projection reaches 0 (or the plan ends). */
  months: DebtMonth[];
  /** First month the projection reaches 0, or null when the plan never pays it off. */
  payoffMonth: string | null;
}

/** How far past the last planned month to keep projecting a regular monthly payment. */
const MAX_MONTHS = 120;

export function debtStatus(debt: Debt, plans: DebtPlan[], payments: Transaction[], today: string): DebtStatus {
  const startMonth = debt.balanceDate.slice(0, 7);
  const current = today.slice(0, 7);
  const plan = new Map(plans.filter((p) => p.debtId === debt.id).map((p) => [p.month, p]));
  const paidBy = new Map<string, number>();
  let paidTotal = 0;
  for (const t of payments) {
    if (t.debtId !== debt.id || t.date <= debt.balanceDate) continue;
    paidBy.set(t.date.slice(0, 7), (paidBy.get(t.date.slice(0, 7)) ?? 0) + t.amount);
    paidTotal += t.amount;
  }
  const lastPlanned = [...plan.keys(), current].sort().at(-1)!;
  const regular = debt.monthly > 0 || (debt.rate ?? 0) > 0;
  const limit = shiftMonth(lastPlanned, MAX_MONTHS);

  const months: DebtMonth[] = [];
  let projected = debt.balance;
  let actual = debt.balance;
  let payoffMonth: string | null = debt.balance <= 0 ? startMonth : null;
  const interestOn = (m: string, balance: number) => {
    // The starting balance already includes that month's interest.
    if (m === startMonth || balance <= 0) return 0;
    const p = plan.get(m);
    if (p?.interest !== undefined) return p.interest;
    return Math.round((balance * (debt.rate ?? 0)) / 100);
  };

  for (let m = startMonth; m <= limit; m = shiftMonth(m, 1)) {
    if (m > current && m > startMonth && projected <= 0) break;
    if (m > lastPlanned && !regular) break;
    const p = plan.get(m);
    const interest = interestOn(m, projected);
    const owed = projected + interest;
    const planned = p ? (p.payoff ? owed : p.amount) : m === startMonth ? 0 : debt.monthly;
    const due = Math.max(0, Math.min(owed, planned));
    const paid = paidBy.get(m) ?? 0;
    const pay = m < current ? paid : m === current ? Math.max(paid, due) : due;
    const end = Math.max(0, owed - pay);
    months.push({ month: m, due, paid, interest, end });
    if (end === 0 && payoffMonth === null) payoffMonth = m;
    projected = end;
    if (m <= current) actual = Math.max(0, actual + interestOn(m, actual) - paid);
  }

  return { debt, remaining: actual, paidTotal, months, payoffMonth };
}

/** Projected total owed at the end of each month, across debts. */
export function projectedTotals(statuses: DebtStatus[], months: string[]): number[] {
  return months.map((m) =>
    statuses.reduce((sum, st) => {
      const row = st.months.find((r) => r.month === m);
      if (row) return sum + row.end;
      const first = st.months[0];
      if (!first || m < first.month) return sum + st.debt.balance;
      return sum + (st.months.at(-1)?.end ?? 0);
    }, 0),
  );
}

/** Due and paid for one month, across debts. */
export function monthTotals(statuses: DebtStatus[], month: string) {
  let due = 0;
  let paid = 0;
  for (const st of statuses) {
    const row = st.months.find((r) => r.month === month);
    due += row?.due ?? 0;
    paid += row?.paid ?? 0;
  }
  return { due, paid };
}

/* ---------- Plan file ---------- */

/** One debt in a plan file. Amounts are integer VND, months YYYY-MM, dates YYYY-MM-DD. */
export interface DebtImport {
  name: string;
  kind: DebtKind;
  balance: number;
  balanceDate: string;
  rate?: number;
  monthly: number;
  note: string;
  plan: { month: string; amount: number; interest?: number; payoff?: boolean }[];
}

export const DEBT_FILE_TYPE = "chi-tieu/debts";

export class DebtFileError extends Error {}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const money = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

/**
 * Read a plan file: { "type": "chi-tieu/debts", "version": 1, "debts": [...] }.
 * Throws DebtFileError when the file isn't one, or a debt is missing its name, balance or date.
 */
export function parseDebtFile(text: string): DebtImport[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new DebtFileError("not json");
  }
  const file = data as { type?: unknown; debts?: unknown };
  if (file?.type !== DEBT_FILE_TYPE || !Array.isArray(file.debts)) throw new DebtFileError("wrong type");

  return file.debts.map((raw: Record<string, unknown>, i: number) => {
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    const balance = money(raw.balance);
    const balanceDate = typeof raw.balanceDate === "string" && DATE.test(raw.balanceDate) ? raw.balanceDate : null;
    if (!name || balance === null || !balanceDate) throw new DebtFileError(`debt ${i + 1}`);
    const plan = (Array.isArray(raw.plan) ? raw.plan : []).flatMap((p: Record<string, unknown>) => {
      const amount = money(p.amount) ?? 0;
      if (typeof p.month !== "string" || !MONTH.test(p.month)) return [];
      const interest = money(p.interest);
      return [{ month: p.month, amount, ...(interest !== null && { interest }), ...(p.payoff === true && { payoff: true }) }];
    });
    const rate = typeof raw.rate === "number" && raw.rate >= 0 && raw.rate < 100 ? raw.rate : undefined;
    return {
      name: name.slice(0, 60),
      kind: raw.kind === "card" ? "card" : "loan",
      balance,
      balanceDate,
      ...(rate !== undefined && { rate }),
      monthly: money(raw.monthly) ?? 0,
      note: typeof raw.note === "string" ? raw.note.slice(0, 300) : "",
      plan,
    } satisfies DebtImport;
  });
}
