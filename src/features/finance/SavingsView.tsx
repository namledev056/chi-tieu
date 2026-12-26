"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight, Minus, Pencil, PiggyBank, Plus, Trash2 } from "lucide-react";
import type { Goal } from "./db";
import { currentMonth, dayLabel, today } from "./dates";
import { formatAmountInput, formatShort, formatVND, parseAmount } from "./money";
import { addGoalEntry, deleteGoal, deleteGoalEntry, listGoalEntries, listGoals, saveGoal } from "./repo";
import { goalStatus, type GoalStatus } from "./savings";
import { cx, Loading, Sheet } from "./ui";
import { useI18n, useT } from "./i18n";
import s from "./finance.module.css";

const signed = (n: number) => `${n < 0 ? "−" : "+"}${formatVND(Math.abs(n))}`;

function GoalIcon() {
  return (
    <span className={s.bubble} style={{ "--c": "#0ca678" } as React.CSSProperties} aria-hidden>
      <PiggyBank />
    </span>
  );
}

function useGoals(): GoalStatus[] | undefined {
  const goals = useLiveQuery(listGoals);
  const entries = useLiveQuery(listGoalEntries);
  if (!goals || !entries) return undefined;
  const now = today();
  return goals.map((g) => goalStatus(g, entries, now));
}

const totalSaved = (statuses: GoalStatus[]) => statuses.reduce((sum, st) => sum + st.saved, 0);

/** Overview row that opens the savings screen. */
export function SavingsLink({ onClick }: { onClick: () => void }) {
  const t = useT();
  const statuses = useGoals();
  return (
    <div className={cx(s.list, s.mt)}>
      <button type="button" className={s.row} onClick={onClick}>
        <GoalIcon />
        <span className={s.rowMain}>
          <span className={s.rowName}>{t.savings}</span>
          {statuses?.length === 0 && <span className={s.rowSub}>{t.savLinkHint}</span>}
        </span>
        {!!statuses?.length && <span className={s.amt}>{formatVND(totalSaved(statuses))}</span>}
        <ChevronRight className={s.muted} size={20} aria-hidden />
      </button>
    </div>
  );
}

type Open = { view: "new" } | { view: "goal" | "edit" | "deposit" | "withdraw"; id: string };

/** Savings: total put aside and each goal's progress. */
export default function Savings() {
  const t = useT();
  const statuses = useGoals();
  const [open, setOpen] = useState<Open | null>(null);

  if (!statuses) return <Loading />;

  const month = currentMonth();
  const thisMonth = statuses
    .flatMap((st) => st.entries)
    .reduce((sum, e) => (e.date.startsWith(month) ? sum + e.amount : sum), 0);
  const current = open && open.view !== "new" ? statuses.find((st) => st.goal.id === open.id) : undefined;
  const close = () => setOpen(null);

  const addButton = (
    <button type="button" className={cx(s.btn, s.mt)} onClick={() => setOpen({ view: "new" })}>
      <Plus aria-hidden />
      {t.savAdd}
    </button>
  );

  return (
    <>
      {statuses.length ? (
        <>
          <section className={s.card}>
            <div className={s.heroLabel}>{t.savTotal}</div>
            <div className={s.heroNum} data-testid="savings-total">
              {formatVND(totalSaved(statuses))}
            </div>
            {thisMonth !== 0 && <p className={s.note}>{t.savMonth(signed(thisMonth))}</p>}
            <p className={s.hint}>{t.savNotExpense}</p>
          </section>
          <div className={s.secHead}>
            <h2 className={s.secTitle}>{t.savList}</h2>
          </div>
          <div className={s.list} data-testid="savings-list">
            {statuses.map((st) => (
              <GoalRow key={st.goal.id} st={st} onClick={() => setOpen({ view: "goal", id: st.goal.id })} />
            ))}
          </div>
          {addButton}
        </>
      ) : (
        <section className={cx(s.card, s.empty)}>
          <div className={s.emptyIc}>
            <PiggyBank aria-hidden />
          </div>
          <h2>{t.savEmptyTitle}</h2>
          <p>{t.savIntro}</p>
          {addButton}
        </section>
      )}

      {open?.view === "new" && <GoalForm onClose={close} />}
      {current && open?.view === "edit" && <GoalForm goal={current.goal} onClose={close} />}
      {current && open?.view === "goal" && (
        <GoalSheet st={current} onOpen={(view) => setOpen({ view, id: current.goal.id })} onClose={close} />
      )}
      {current && (open?.view === "deposit" || open?.view === "withdraw") && (
        <MoveSheet st={current} out={open.view === "withdraw"} onClose={() => setOpen({ view: "goal", id: current.goal.id })} />
      )}
    </>
  );
}

function GoalProgress({ st }: { st: GoalStatus }) {
  const { lang, t } = useI18n();
  const { goal, progress } = st;
  const state = st.reached
    ? t.savReached
    : st.overdue
      ? t.savOverdue
      : st.perMonth !== null
        ? t.savPerMonth(formatVND(st.perMonth))
        : progress !== null
          ? `${Math.floor(progress * 100)}%`
          : "";
  return (
    <>
      {progress !== null && (
        <div className={cx(s.bar, s.thin)} aria-hidden>
          <i style={{ width: `${progress * 100}%` }} />
        </div>
      )}
      <div className={s.catSub}>
        <span>{goal.target ? t.savOf(formatShort(goal.target, lang)) : t.savNoTarget}</span>
        <span>{state}</span>
      </div>
    </>
  );
}

function GoalRow({ st, onClick }: { st: GoalStatus; onClick: () => void }) {
  return (
    <button type="button" className={s.catRow} onClick={onClick}>
      <GoalIcon />
      <span className={s.rowName}>{st.goal.name}</span>
      <span className={s.catRight}>{formatVND(st.saved)}</span>
      <GoalProgress st={st} />
    </button>
  );
}

/** One goal: progress, deposit / withdraw, and its history. */
function GoalSheet({
  st,
  onOpen,
  onClose,
}: {
  st: GoalStatus;
  onOpen: (view: "edit" | "deposit" | "withdraw") => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Sheet title={st.goal.name} onClose={onClose}>
      <section className={s.card}>
        <div className={s.heroNum} data-testid="goal-saved">
          {formatVND(st.saved)}
        </div>
        <GoalProgress st={st} />
      </section>
      <div className={s.debtActions}>
        <button
          type="button"
          className={cx(s.btn, s.btnGhost, s.btnSm)}
          disabled={st.saved <= 0}
          onClick={() => onOpen("withdraw")}
        >
          <Minus aria-hidden />
          {t.savWithdraw}
        </button>
        <button type="button" className={cx(s.btn, s.btnSm)} onClick={() => onOpen("deposit")}>
          <Plus aria-hidden />
          {t.savDeposit}
        </button>
      </div>

      <div className={s.secHead}>
        <h3 className={s.secTitle}>{t.savHistory}</h3>
        <button type="button" className={s.link} onClick={() => onOpen("edit")}>
          <Pencil size={16} aria-hidden />
          {t.savEdit}
        </button>
      </div>
      {st.entries.length ? (
        <section className={s.card} data-testid="goal-history">
          {st.entries.map((e) => (
            <div key={e.id} className={s.dueRow}>
              <span className={s.rowMain}>{dayLabel(e.date, t)}</span>
              <span className={cx(s.amt, e.amount > 0 && s.in)}>{signed(e.amount)}</span>
              <button
                type="button"
                className={cx(s.iconBtn, s.iconBtnPlain)}
                aria-label={t.savDeleteEntry(signed(e.amount))}
                onClick={() => window.confirm(t.savDeleteEntryConfirm(signed(e.amount))) && deleteGoalEntry(e.id)}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </section>
      ) : (
        <p className={cx(s.note, s.card)}>{t.savNoHistory}</p>
      )}
    </Sheet>
  );
}

function AmountField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className={s.field}>
      <span>{label}</span>
      <input
        className={s.input}
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(formatAmountInput(e.target.value))}
        placeholder="0"
      />
    </label>
  );
}

function MoveSheet({ st, out, onClose }: { st: GoalStatus; out: boolean; onClose: () => void }) {
  const t = useT();
  const [amount, setAmount] = useState(!out && st.dueNow ? formatAmountInput(String(st.dueNow)) : "");
  const [date, setDate] = useState(today);
  const value = parseAmount(amount);
  const tooMuch = out && value > st.saved;
  const valid = value > 0 && !!date && !tooMuch;
  const action = out ? t.savWithdraw : t.savDeposit;

  const save = async () => {
    if (!valid) return;
    await addGoalEntry(st.goal.id, out ? -value : value, date);
    onClose();
  };

  return (
    <Sheet title={`${action}: ${st.goal.name}`} onClose={onClose}>
      <AmountField label={t.amount} value={amount} onChange={setAmount} />
      {tooMuch && (
        <p className={cx(s.errorText, s.mbSm)} role="alert">
          {t.savTooMuch(formatVND(st.saved))}
        </p>
      )}
      <label className={s.field}>
        <span>{t.savDate}</span>
        <input className={s.input} type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
      </label>
      <div className={s.saveRow}>
        <button type="button" className={s.btn} onClick={save} disabled={!valid}>
          {action} {value ? formatVND(value) : ""}
        </button>
      </div>
    </Sheet>
  );
}

function GoalForm({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const t = useT();
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(formatAmountInput(String(goal?.target ?? "")));
  const [initial, setInitial] = useState(formatAmountInput(String(goal?.initial ?? "")));
  const [deadline, setDeadline] = useState(goal?.deadline ?? "");

  const save = async () => {
    if (!name.trim()) return;
    await saveGoal(
      { name: name.trim(), target: parseAmount(target), initial: parseAmount(initial), deadline: deadline || undefined },
      goal?.id,
    );
    onClose();
  };

  const remove = async () => {
    if (!goal || !window.confirm(t.savDeleteConfirm(goal.name))) return;
    await deleteGoal(goal.id);
    onClose();
  };

  return (
    <Sheet title={goal ? t.savEdit : t.savAdd} onClose={onClose}>
      <label className={s.field}>
        <span>{t.savName}</span>
        <input className={s.input} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
      </label>
      <AmountField label={t.savTarget} value={target} onChange={setTarget} />
      <AmountField label={t.savInitial} value={initial} onChange={setInitial} />
      <label className={s.field}>
        <span>{t.savDeadline}</span>
        <input className={s.input} type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
      </label>
      <div className={s.saveRow}>
        {goal && (
          <button type="button" className={s.textDanger} onClick={remove}>
            {t.delete}
          </button>
        )}
        <button type="button" className={s.btn} onClick={save} disabled={!name.trim()}>
          {t.save}
        </button>
      </div>
    </Sheet>
  );
}
