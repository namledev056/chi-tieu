"use client";

import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Check, CreditCard, FileUp, HandCoins, Landmark, Plus } from "lucide-react";
import type { Debt, DebtKind, DebtPlan } from "./db";
import { currentMonth, monthParts, shiftMonth, today } from "./dates";
import { debtStatus, DebtFileError, monthTotals, parseDebtFile, projectedTotals, type DebtStatus } from "./debts";
import { formatAmountInput, formatShort, formatVND, parseAmount } from "./money";
import {
  debtPayments,
  deleteDebt,
  importDebts,
  listDebtPlans,
  listDebts,
  recordDebtPayment,
  saveDebt,
  setDebtPlan,
} from "./repo";
import { ColumnChart } from "./ReportView";
import { CloseButton, cx, Loading } from "./ui";
import { useI18n, useT } from "./i18n";
import s from "./finance.module.css";

/** "02/2028" */
const mmYYYY = (month: string) => `${month.slice(5)}/${month.slice(0, 4)}`;

const KIND_COLOR: Record<DebtKind, string> = { card: "#d6336c", loan: "#1c7ed6" };

function KindIcon({ kind }: { kind: DebtKind }) {
  return (
    <span className={s.bubble} style={{ "--c": KIND_COLOR[kind] } as React.CSSProperties} aria-hidden>
      {kind === "card" ? <CreditCard /> : <Landmark />}
    </span>
  );
}

/** Debts: total owed, what's due in the selected month, the projected balance and each debt. */
export default function Debts({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const { lang, t } = useI18n();
  const debts = useLiveQuery(listDebts);
  const plans = useLiveQuery(listDebtPlans);
  const payments = useLiveQuery(debtPayments);
  const [editing, setEditing] = useState<Debt | "new" | null>(null);
  const [paying, setPaying] = useState<{ debt: Debt; amount: number } | null>(null);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!debts || !plans || !payments) return <Loading />;

  const now = today();
  const statuses = debts.map((d) => debtStatus(d, plans, payments, now));
  const total = statuses.reduce((sum, st) => sum + st.remaining, 0);
  const paidTotal = statuses.reduce((sum, st) => sum + st.paidTotal, 0);
  const open = statuses.filter((st) => st.remaining > 0 || st.months.some((r) => r.end > 0));
  const noPayoff = open.filter((st) => !st.payoffMonth).length;
  const lastPayoff = open.map((st) => st.payoffMonth).filter(Boolean).sort().at(-1);
  const { m } = monthParts(month);
  const dueRows = statuses
    .map((st) => ({ st, row: st.months.find((r) => r.month === month) }))
    .filter(({ row }) => row && (row.due > 0 || row.paid > 0));
  const due = monthTotals(statuses, month);

  const importFile = async (file: File) => {
    try {
      const n = await importDebts(parseDebtFile(await file.text()));
      setMsg({ text: t.debtImported(n) });
    } catch (err) {
      if (!(err instanceof DebtFileError)) throw err;
      setMsg({ text: t.debtImportError, error: true });
    }
  };

  const actions = (
    <div className={s.debtActions}>
      <button type="button" className={cx(s.btn, s.btnGhost, s.btnSm)} onClick={() => fileRef.current?.click()}>
        <FileUp aria-hidden />
        {t.debtImport}
      </button>
      <button type="button" className={cx(s.btn, s.btnSm)} onClick={() => setEditing("new")}>
        <Plus aria-hidden />
        {t.debtAdd}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        aria-label={t.debtImport}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) importFile(file);
        }}
      />
    </div>
  );

  const status = msg && (
    <p className={cx(msg.error ? s.errorText : s.note, s.mt)} role="status">
      {msg.text}
    </p>
  );

  const sheets = (
    <>
      {editing && (
        <DebtSheet
          debt={editing === "new" ? null : editing}
          plans={editing === "new" ? [] : plans.filter((p) => p.debtId === editing.id)}
          status={editing === "new" ? undefined : statuses.find((st) => st.debt.id === editing.id)}
          onClose={() => setEditing(null)}
        />
      )}
      {paying && (
        <PaySheet
          debt={paying.debt}
          amount={paying.amount}
          month={month}
          onClose={() => setPaying(null)}
          categoryName={t.debtCategory}
        />
      )}
    </>
  );

  if (!debts.length)
    return (
      <>
        <section className={cx(s.card, s.empty)}>
          <div className={s.emptyIc}>
            <HandCoins aria-hidden />
          </div>
          <h2>{t.debtEmptyTitle}</h2>
          <p>{t.debtIntro}</p>
          {actions}
          {status}
        </section>
        {sheets}
      </>
    );

  // Projection from the current month for two years, or until everything is paid off.
  const from = currentMonth();
  const horizon = Array.from({ length: 24 }, (_, i) => shiftMonth(from, i));
  const projected = projectedTotals(statuses, horizon);
  const lastNonZero = projected.findLastIndex((v) => v > 0);
  const shown = horizon.slice(0, Math.max(6, Math.min(24, lastNonZero + 2)));

  return (
    <>
      <section className={s.card}>
        <div className={s.heroLabel}>{t.debtTotal}</div>
        <div className={s.heroNum} data-testid="debt-total">
          {formatVND(total)}
        </div>
        {lastPayoff && (
          <p className={s.note}>
            {noPayoff ? t.debtOthersBy(mmYYYY(lastPayoff)) : t.debtFreeBy(mmYYYY(lastPayoff))}
          </p>
        )}
        {noPayoff > 0 && <p className={s.note}>{t.debtNoPayoff(noPayoff)}</p>}
        {paidTotal > 0 && <p className={s.note}>{t.debtPaidSince(formatVND(paidTotal))}</p>}
      </section>

      <div className={s.secHead}>
        <h2 className={s.secTitle}>{t.debtDueTitle(m)}</h2>
      </div>
      {dueRows.length ? (
        <section className={s.card} data-testid="debt-due">
          <div className={s.meta}>
            <span>{t.debtPaidOf(formatVND(due.paid), formatVND(due.due))}</span>
          </div>
          <div className={cx(s.bar, s.thin, s.mbSm)} aria-hidden>
            <i style={{ width: `${due.due ? Math.min(100, (due.paid / due.due) * 100) : 100}%` }} />
          </div>
          {dueRows.map(({ st, row }) => {
            const left = Math.max(0, row!.due - row!.paid);
            return (
              <div key={st.debt.id} className={s.dueRow}>
                <KindIcon kind={st.debt.kind} />
                <div className={s.rowMain}>
                  <span className={s.rowName}>{st.debt.name}</span>
                  <span className={s.rowSub}>
                    {!left
                      ? t.debtPaidDone
                      : row!.paid
                        ? t.debtLeftPaid(formatVND(left), formatShort(row!.paid, lang))
                        : t.debtLeft(formatVND(left))}
                  </span>
                </div>
                {left ? (
                  <button
                    type="button"
                    className={cx(s.btn, s.btnSm, s.btnAuto)}
                    aria-label={`${t.debtPayFor(st.debt.name)} ${formatVND(left)}`}
                    onClick={() => setPaying({ debt: st.debt, amount: left })}
                  >
                    {t.debtPay}
                  </button>
                ) : (
                  <Check className={s.in} aria-label={t.debtPaidDone} />
                )}
              </div>
            );
          })}
        </section>
      ) : (
        <p className={cx(s.note, s.card)}>{t.debtDueNone}</p>
      )}

      <div className={s.secHead}>
        <h2 className={s.secTitle}>{t.debtProjection}</h2>
      </div>
      <section className={s.card}>
        <ColumnChart
          testId="debt-chart"
          bars={shown.map((mo, i) => {
            const p = monthParts(mo);
            return {
              key: mo,
              tick: i === 0 || p.m === 1 || i % 3 === 0 ? t.monthTick(p.m) : "",
              name: `${p.m}/${p.y}`,
              value: projected[i],
              label: t.debtMonthAria(p.m, p.y, formatVND(projected[i])),
              emphasis: mo === month,
            };
          })}
          avg={0}
          avgLabel=""
          onSelect={setMonth}
          lang={lang}
        />
        <p className={s.hint}>{t.debtProjectionHint}</p>
      </section>

      <div className={s.secHead}>
        <h2 className={s.secTitle}>{t.debtList}</h2>
      </div>
      <div className={s.list} data-testid="debt-list">
        {statuses.map((st) => (
          <DebtRow key={st.debt.id} st={st} onClick={() => setEditing(st.debt)} />
        ))}
      </div>
      {actions}
      {status}
      {sheets}
    </>
  );
}

function DebtRow({ st, onClick }: { st: DebtStatus; onClick: () => void }) {
  const t = useT();
  const { debt, remaining, payoffMonth } = st;
  const start = Math.max(debt.balance, remaining);
  const done = start ? (start - remaining) / start : 1;
  const when = remaining <= 0 ? t.debtCleared : payoffMonth ? t.debtEndsBy(mmYYYY(payoffMonth)) : t.debtNoEnd;
  return (
    <button type="button" className={s.catRow} onClick={onClick}>
      <KindIcon kind={debt.kind} />
      <span className={s.rowName}>{debt.name}</span>
      <span className={s.catRight}>{formatVND(remaining)}</span>
      <div className={cx(s.bar, s.thin)} aria-hidden>
        <i style={{ width: `${done * 100}%`, background: KIND_COLOR[debt.kind] }} />
      </div>
      <div className={s.catSub}>
        <span>{debt.kind === "card" ? t.debtCard : t.debtLoan}</span>
        <span>{when}</span>
      </div>
    </button>
  );
}

function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEscape(onClose);
  return (
    <>
      <div className={s.scrim} onClick={onClose} aria-hidden />
      <div className={s.sheet} role="dialog" aria-modal="true" aria-label={title}>
        <div className={s.grab} />
        <div className={s.sheetTop}>
          <span className={s.sheetTitle}>{title}</span>
          <CloseButton onClick={onClose} />
        </div>
        {children}
      </div>
    </>
  );
}

/** Pay towards a debt: saved as an expense in the "Debt payments" category. */
function PaySheet({
  debt,
  amount,
  month,
  categoryName,
  onClose,
}: {
  debt: Debt;
  amount: number;
  month: string;
  categoryName: string;
  onClose: () => void;
}) {
  const t = useT();
  const [amountText, setAmountText] = useState(formatAmountInput(String(amount)));
  const [date, setDate] = useState(month === currentMonth() ? today() : `${month}-01`);
  const value = parseAmount(amountText);

  const save = async () => {
    if (!value || !date) return;
    await recordDebtPayment(debt, value, date, debt.name, categoryName);
    onClose();
  };

  return (
    <Sheet title={t.debtPayFor(debt.name)} onClose={onClose}>
      <label className={s.field}>
        <span>{t.amount}</span>
        <input
          className={s.input}
          inputMode="numeric"
          autoComplete="off"
          value={amountText}
          onChange={(e) => setAmountText(formatAmountInput(e.target.value))}
        />
      </label>
      <label className={s.field}>
        <span>{t.debtPayDate}</span>
        <input className={s.input} type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
      </label>
      <p className={s.hint}>{t.debtPayNote}</p>
      <div className={s.saveRow}>
        <button type="button" className={s.btn} onClick={save} disabled={!value || !date}>
          {t.debtPay} {value ? formatVND(value) : ""}
        </button>
      </div>
    </Sheet>
  );
}

/** Add or edit a debt; for an existing one, also its month-by-month plan. */
function DebtSheet({
  debt,
  plans,
  status,
  onClose,
}: {
  debt: Debt | null;
  plans: DebtPlan[];
  status?: DebtStatus;
  onClose: () => void;
}) {
  const { lang, t } = useI18n();
  const [name, setName] = useState(debt?.name ?? "");
  const [kind, setKind] = useState<DebtKind>(debt?.kind ?? "card");
  const [balance, setBalance] = useState(debt ? formatAmountInput(String(debt.balance)) : "");
  const [balanceDate, setBalanceDate] = useState(debt?.balanceDate ?? today());
  const [monthly, setMonthly] = useState(debt?.monthly ? formatAmountInput(String(debt.monthly)) : "");
  const [rate, setRate] = useState(debt?.rate !== undefined ? String(debt.rate).replace(".", lang === "vi" ? "," : ".") : "");

  const rateValue = rate.trim() ? Number(rate.replace(",", ".")) : undefined;
  const valid = name.trim() && balanceDate && (rateValue === undefined || (rateValue >= 0 && rateValue < 100));

  const save = async () => {
    if (!valid) return;
    await saveDebt(
      {
        name: name.trim(),
        kind,
        balance: parseAmount(balance),
        balanceDate,
        ...(rateValue !== undefined && { rate: rateValue }),
        monthly: parseAmount(monthly),
        note: debt?.note ?? "",
      },
      debt?.id,
    );
    onClose();
  };

  const remove = async () => {
    if (!debt || !window.confirm(t.debtDeleteConfirm(debt.name))) return;
    await deleteDebt(debt.id);
    onClose();
  };

  // Months from the plan, from the current month on (past months are history).
  const planMonths = [...plans].sort((a, b) => a.month.localeCompare(b.month)).filter((p) => p.month >= currentMonth());

  return (
    <Sheet title={debt ? t.debtEdit : t.debtAdd} onClose={onClose}>
      <label className={s.field}>
        <span>{t.debtName}</span>
        <input className={s.input} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
      </label>
      <div className={s.field}>
        <span>{t.debtKind}</span>
        <div className={s.seg} role="group" aria-label={t.debtKind}>
          {(["card", "loan"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k === "card" ? t.debtCard : t.debtLoan}
            </button>
          ))}
        </div>
      </div>
      <div className={s.formRow}>
        <label className={s.field}>
          <span>{t.debtBalance}</span>
          <input
            className={s.input}
            inputMode="numeric"
            autoComplete="off"
            value={balance}
            onChange={(e) => setBalance(formatAmountInput(e.target.value))}
            placeholder="0"
          />
        </label>
        <label className={s.field}>
          <span>{t.debtBalanceDate}</span>
          <input className={s.input} type="date" value={balanceDate} onChange={(e) => setBalanceDate(e.target.value)} />
        </label>
      </div>
      <p className={cx(s.hint, s.mbSm)}>{t.debtBalanceHint}</p>
      <label className={s.field}>
        <span>{t.debtMonthly}</span>
        <input
          className={s.input}
          inputMode="numeric"
          autoComplete="off"
          value={monthly}
          onChange={(e) => setMonthly(formatAmountInput(e.target.value))}
          placeholder="0"
        />
      </label>
      <p className={cx(s.hint, s.mbSm)}>{t.debtMonthlyHint}</p>
      <label className={s.field}>
        <span>{t.debtRate}</span>
        <input
          className={s.input}
          inputMode="decimal"
          autoComplete="off"
          value={rate}
          onChange={(e) => setRate(e.target.value.replace(/[^\d.,]/g, ""))}
          placeholder="0"
        />
      </label>

      {debt && planMonths.length > 0 && (
        <>
          <h3 className={cx(s.secTitle, s.mt)}>{t.debtPlanTitle}</h3>
          <div className={s.planList}>
            {planMonths.map((p) => (
              <PlanRow key={p.id} plan={p} due={status?.months.find((r) => r.month === p.month)?.due} />
            ))}
          </div>
        </>
      )}
      {debt && !plans.some((p) => p.interest !== undefined) && debt.rate === undefined && (
        <p className={cx(s.hint, s.mt)}>{t.debtEstimate}</p>
      )}

      <div className={s.saveRow}>
        {debt && (
          <button type="button" className={s.textDanger} onClick={remove}>
            {t.delete}
          </button>
        )}
        <button type="button" className={s.btn} onClick={save} disabled={!valid}>
          {t.save}
        </button>
      </div>
    </Sheet>
  );
}

/** One plan month: the planned payment is editable (e.g. when a statement's minimum changes). */
function PlanRow({ plan, due }: { plan: DebtPlan; due?: number }) {
  const { lang, t } = useI18n();
  const { m, y } = monthParts(plan.month);
  const shown = plan.payoff ? (due ?? 0) : plan.amount;
  const [text, setText] = useState(formatAmountInput(String(shown)));
  const commit = () => {
    const v = parseAmount(text);
    if (v !== shown) setDebtPlan(plan.debtId, plan.month, v);
  };
  return (
    <label className={s.planRow}>
      <span>
        {mmYYYY(plan.month)}
        <small>
          {[plan.payoff && t.debtPlanPayoff, plan.interest && t.debtPlanInterest(formatShort(plan.interest, lang))]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </span>
      <input
        className={cx(s.input, s.inputSm)}
        inputMode="numeric"
        autoComplete="off"
        aria-label={t.debtPlanMonth(m, y)}
        value={text}
        onChange={(e) => setText(formatAmountInput(e.target.value))}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        placeholder="0"
      />
    </label>
  );
}
