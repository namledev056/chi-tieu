import type { Goal, GoalEntry } from "./db";
import { monthParts } from "./dates";

/** Savings arithmetic. Pure functions, no DOM. */

export interface GoalStatus {
  goal: Goal;
  saved: number;
  /** Newest first. */
  entries: GoalEntry[];
  /** 0..1, or null without a target. */
  progress: number | null;
  reached: boolean;
  overdue: boolean;
  /** To put aside each month, this one included, to reach the target by the deadline (rounded up to 1,000). */
  perMonth: number | null;
  /** What's left of `perMonth` this month, after this month's deposits and withdrawals. */
  dueNow: number;
}

export function goalStatus(goal: Goal, all: GoalEntry[], today: string): GoalStatus {
  const entries = all
    .filter((e) => e.goalId === goal.id)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  const saved = entries.reduce((sum, e) => sum + e.amount, goal.initial);
  const reached = goal.target > 0 && saved >= goal.target;
  const open = goal.target > 0 && !reached && !!goal.deadline;
  const overdue = open && goal.deadline! < today;
  let perMonth: number | null = null;
  let dueNow = 0;
  if (open && !overdue) {
    const from = monthParts(today.slice(0, 7));
    const to = monthParts(goal.deadline!.slice(0, 7));
    const months = (to.y - from.y) * 12 + to.m - from.m + 1;
    // Counted from the start of the month, so depositing this month's share doesn't ask for more.
    const movedNow = entries.reduce((sum, e) => (e.date.startsWith(today.slice(0, 7)) ? sum + e.amount : sum), 0);
    const missing = goal.target - (saved - movedNow);
    perMonth = Math.min(missing, Math.ceil(missing / months / 1000) * 1000);
    dueNow = Math.max(0, Math.min(goal.target - saved, perMonth - movedNow));
  }
  return {
    goal,
    saved,
    entries,
    progress: goal.target > 0 ? Math.max(0, Math.min(1, saved / goal.target)) : null,
    reached,
    overdue,
    perMonth,
    dueNow,
  };
}
