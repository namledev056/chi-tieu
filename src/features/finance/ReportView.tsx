"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import type { Category } from "./db";
import { currentMonth, monthParts, shiftMonth, today } from "./dates";
import { formatShort, formatVND } from "./money";
import { categoryBreakdown, dailySpending, monthlyTotals, niceMax } from "./report";
import { rangeTransactions } from "./repo";
import { Bubble, cx, Loading } from "./ui";
import { useI18n, useT } from "./i18n";
import s from "./finance.module.css";

const MONTHS = 6;

/** Monthly report: headline, 6-month trend, spending by day, categories vs last month. */
export default function Report({
  month,
  setMonth,
  catMap,
}: {
  month: string;
  setMonth: (m: string) => void;
  catMap: Map<string, Category>;
}) {
  const { lang, t } = useI18n();
  const txs = useLiveQuery(() => rangeTransactions(shiftMonth(month, -(MONTHS - 1)), month), [month]);
  if (!txs) return <Loading />;

  const trend = monthlyTotals(txs, month, MONTHS);
  const now = trend[MONTHS - 1];
  const prev = trend[MONTHS - 2];
  const { m } = monthParts(month);
  const prevM = monthParts(prev.month).m;
  const balance = now.income - now.expense;
  if (trend.every((r) => r.expense === 0 && r.income === 0)) return <p className={cx(s.note, s.mt)}>{t.reportEmpty}</p>;

  const days = dailySpending(txs, month);
  // Average over the days so far in the current month, or the whole month for past months.
  const isCurrent = month === currentMonth();
  const elapsed = isCurrent ? Number(today().slice(8)) : days.length;
  const avgDay = now.expense / Math.max(1, elapsed);
  const top = days.reduce((best, v, i) => (v > days[best] ? i : best), 0);
  const avgMonth = trend.reduce((a, r) => a + r.expense, 0) / MONTHS;
  const cats = categoryBreakdown(txs, month);

  const change = prev.expense ? Math.round(((now.expense - prev.expense) / prev.expense) * 100) : null;
  const dir = change === null ? null : change > 0 ? "up" : change < 0 ? "down" : "same";

  return (
    <>
      <section className={s.card}>
        <div className={s.heroLabel}>{t.reportSpent(m)}</div>
        <div className={s.heroNum}>{formatVND(now.expense)}</div>
        <p className={cx(s.note, dir === "up" && s.out, dir === "down" && s.in)} data-testid="report-delta">
          {dir === null
            ? t.prevNone(prevM)
            : `${dir === "up" ? "▲" : dir === "down" ? "▼" : "="} ${t.vsPrev(dir, Math.abs(change!), prevM)} (${formatVND(prev.expense)})`}
        </p>
      </section>

      <section className={cx(s.card, s.stats)}>
        <div>
          <span className={s.statL}>{t.income}</span>
          <span className={cx(s.statV, s.in)}>{formatVND(now.income)}</span>
        </div>
        <div>
          <span className={s.statL}>{t.balance}</span>
          <span className={cx(s.statV, balance < 0 && s.out)}>
            {`${balance < 0 ? "−" : "+"}${formatVND(Math.abs(balance))}`}
          </span>
        </div>
        <div>
          <span className={s.statL}>{t.avgPerDay}</span>
          <span className={s.statV}>{formatVND(Math.round(avgDay))}</span>
        </div>
        <div>
          <span className={s.statL}>{t.topDay}</span>
          <span className={s.statV}>
            {days[top] ? `${top + 1}/${m} · ${formatVND(days[top])}` : t.noSpend}
          </span>
        </div>
      </section>

      <div className={s.secHead}>
        <h2 className={s.secTitle}>{t.trendTitle}</h2>
      </div>
      <section className={s.card}>
        <ColumnChart
          testId="trend-chart"
          bars={trend.map((r) => {
            const p = monthParts(r.month);
            return {
              key: r.month,
              tick: t.monthTick(p.m),
              name: `${p.m}/${p.y}`,
              value: r.expense,
              label: t.monthAria(p.m, p.y, formatVND(r.expense)),
              emphasis: r.month === month,
            };
          })}
          avg={avgMonth}
          avgLabel={t.avgShort(formatShort(avgMonth, lang))}
          onSelect={(key) => setMonth(key)}
          lang={lang}
        />
        <p className={s.hint}>{t.trendHint}</p>
        <DataTable
          head={[t.colMonth, t.colSpent]}
          rows={trend.map((r) => [`${monthParts(r.month).m}/${monthParts(r.month).y}`, formatVND(r.expense)])}
        />
      </section>

      <div className={s.secHead}>
        <h2 className={s.secTitle}>{t.dailyTitle}</h2>
      </div>
      <section className={s.card}>
        <ColumnChart
          testId="daily-chart"
          bars={days.map((v, i) => ({
            key: String(i + 1),
            // 1, every 5th day and the last day, skipping a 5th that would crowd the last one
            tick: i === 0 || i === days.length - 1 || ((i + 1) % 5 === 0 && days.length - 1 - i > 2) ? String(i + 1) : "",
            name: `${i + 1}/${m}`,
            value: v,
            label: t.dayAria(i + 1, m, formatVND(v)),
            emphasis: true,
          }))}
          avg={avgDay}
          avgLabel={t.avgShort(formatShort(avgDay, lang))}
          lang={lang}
        />
        <DataTable
          head={[t.colDay, t.colSpent]}
          rows={days.flatMap((v, i) => (v ? [[`${i + 1}/${m}`, formatVND(v)]] : []))}
        />
      </section>

      {cats.length > 0 && (
        <>
          <div className={s.secHead}>
            <h2 className={s.secTitle}>{t.byCategory}</h2>
          </div>
          <div className={s.list} data-testid="report-categories">
            {cats.map((c) => {
              const cat = catMap.get(c.categoryId);
              const diff = c.amount - c.prev;
              const delta = !c.prev ? t.catNew : diff > 0 ? t.catUp(formatShort(diff, lang)) : diff < 0 ? t.catDown(formatShort(-diff, lang)) : "";
              return (
                <div key={c.categoryId} className={s.catRow}>
                  <Bubble cat={cat} />
                  <span className={s.rowName}>{cat?.name ?? t.unknown}</span>
                  <span className={s.catRight}>{formatVND(c.amount)}</span>
                  <div className={cx(s.bar, s.thin)} aria-hidden>
                    <i style={{ width: `${(c.amount / cats[0].amount) * 100}%`, background: cat?.color }} />
                  </div>
                  <div className={s.catSub}>
                    <span>{t.shareOfExpense(Math.round(c.share * 100))}</span>
                    <span>{delta}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

/* ---------- Column chart (SVG) ---------- */

interface Bar {
  key: string;
  /** X-axis label; empty to skip. */
  tick: string;
  value: number;
  /** Short name shown in the tooltip, e.g. "T5" or "12/5". */
  name: string;
  /** Accessible name. */
  label: string;
  /** Accent color; the rest are drawn in the context gray. */
  emphasis: boolean;
}

const H = 180;
const PAD = { top: 24, right: 8, bottom: 24, left: 40 };

/**
 * One series of columns on a zero baseline: 4px rounded tops, ≤24px wide, a dashed average line,
 * the value on emphasized-but-single bars only, a tooltip on hover/focus/tap, optional selection.
 */
export function ColumnChart({
  bars,
  avg,
  avgLabel,
  onSelect,
  lang,
  testId,
}: {
  bars: Bar[];
  avg: number;
  avgLabel: string;
  onSelect?: (key: string) => void;
  lang: "vi" | "en";
  testId: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const max = niceMax(Math.max(avg, ...bars.map((b) => b.value)));
  const plotW = width - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const band = plotW / bars.length;
  const barW = Math.max(2, Math.min(24, band * 0.6, band - 2));
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const single = bars.filter((b) => b.emphasis).length === 1;

  /** Column with a rounded top and a square base. */
  const column = (x: number, top: number) => {
    const h = PAD.top + plotH - top;
    if (h <= 0) return "";
    const r = Math.min(4, barW / 2, h);
    const base = PAD.top + plotH;
    return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + barW - r}Q${x + barW},${top} ${x + barW},${top + r}V${base}Z`;
  };

  const tip = hover !== null ? bars[hover] : null;
  const tipX = hover !== null ? PAD.left + band * hover + band / 2 : 0;

  return (
    <div ref={box} className={s.chart} data-testid={testId}>
      <svg width={width} height={H} role="group" aria-label={bars.map((b) => b.label).join("; ")}>
        {/* Gridlines and y-axis ticks */}
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className={s.chartGrid} />
            <text x={PAD.left - 6} y={y(v)} dy="0.32em" textAnchor="end" className={s.chartAxis}>
              {formatShort(v, lang)}
            </text>
          </g>
        ))}

        {bars.map((b, i) => {
          const x = PAD.left + band * i + (band - barW) / 2;
          const top = y(b.value);
          const active = hover === i;
          return (
            <g
              key={b.key}
              role={onSelect ? "button" : "img"}
              tabIndex={0}
              aria-label={b.label}
              aria-pressed={onSelect ? b.emphasis : undefined}
              className={s.chartBar}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={(e) => e.pointerType !== "touch" && setHover(null)}
              onPointerDown={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onClick={() => onSelect?.(b.key)}
              onKeyDown={(e) => {
                if (onSelect && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  onSelect(b.key);
                }
              }}
            >
              {/* Hit target: the whole band, taller than the mark */}
              <rect x={PAD.left + band * i} y={PAD.top} width={band} height={plotH} fill="transparent" />
              <path
                d={column(x, top)}
                className={cx(b.emphasis ? s.chartFill : s.chartContext, active && s.chartActive)}
              />
              {single && b.emphasis && b.value > 0 && (
                <text x={x + barW / 2} y={top - 6} textAnchor="middle" className={s.chartValue}>
                  {formatShort(b.value, lang)}
                </text>
              )}
              {b.tick && (
                <text x={PAD.left + band * i + band / 2} y={H - 6} textAnchor="middle" className={s.chartAxis}>
                  {b.tick}
                </text>
              )}
            </g>
          );
        })}

        {/* Average: dashed reference line over the bars, named in the key below */}
        {avg > 0 && <line x1={PAD.left} x2={width - PAD.right} y1={y(avg)} y2={y(avg)} className={s.chartRef} aria-hidden />}
      </svg>

      {avg > 0 && (
        <p className={s.chartKey}>
          <svg width="20" height="8" aria-hidden>
            <line x1="0" x2="20" y1="4" y2="4" className={s.chartRef} />
          </svg>
          {avgLabel}
        </p>
      )}
      {tip && (
        <div
          className={s.chartTip}
          role="status"
          style={{ left: Math.min(Math.max(tipX, 70), width - 70), top: Math.max(0, y(tip.value) - 52) }}
        >
          <b>{formatVND(tip.value)}</b>
          <span>{tip.name}</span>
        </div>
      )}
    </div>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: string[][] }) {
  const t = useT();
  return (
    <details className={s.dataTable}>
      <summary>{t.showTable}</summary>
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]}>
              {r.map((c, i) => (
                <td key={i}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
