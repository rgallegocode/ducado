import { memo } from 'react';
import { fmt, t } from '../app/config';
import { monthlyTotals, paceVsPreviousMonth, risingCategories } from '../domain/trends';
import type { Category, Expense, MonthKey } from '../domain/types';
import { monthOf, todayISO } from '../lib/dates';

/** Evolución de los últimos 6 meses, ritmo frente al mes anterior y categorías que suben. */
function TrendsView({
  expenses,
  month,
  lookup,
}: {
  expenses: Expense[];
  month: MonthKey;
  lookup: (id: string) => Category;
}) {
  const today = todayISO();
  const isCurrent = monthOf(today) === month;
  const totals = monthlyTotals(expenses, month, 6);
  if (totals.every((m) => m.total === 0)) return null;

  const pace = isCurrent ? paceVsPreviousMonth(expenses, today) : null;
  const rises = isCurrent ? risingCategories(expenses, today) : [];

  return (
    <section className="card" aria-labelledby="trends">
      <h2 id="trends" className="section-title">
        {t('trends.title')}
      </h2>
      <SpendingChart totals={totals} month={month} />
      {pace && pace.change !== null && (
        <p className={`trend-line ${pace.change > 0 ? 'status-over' : 'status-ok'}`}>
          {pace.change > 0
            ? t('trends.paceUp', { percent: fmt.percent(pace.change) })
            : t('trends.paceDown', { percent: fmt.percent(-pace.change) })}
        </p>
      )}
      {rises.length > 0 && (
        <ul className="trend-rises">
          {rises.map((r) => (
            <li key={r.categoryId}>
              {t('trends.rise', {
                category: lookup(r.categoryId).name,
                percent: fmt.percent(r.change),
                average: fmt.money(r.average),
              })}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Línea del gasto mensual con el importe de cada mes; el mes que estás viendo, resaltado. */
function SpendingChart({
  totals,
  month,
}: {
  totals: { month: MonthKey; total: number }[];
  month: MonthKey;
}) {
  const W = 340;
  const H = 150;
  const pad = { top: 24, right: 8, bottom: 22, left: 8 };
  const max = Math.max(1, ...totals.map((m) => m.total));
  const slot = (W - pad.left - pad.right) / totals.length;
  const x = (i: number) => pad.left + slot * (i + 0.5);
  const y = (cents: number) => pad.top + (1 - cents / max) * (H - pad.top - pad.bottom);
  const base = y(0);
  const line = totals
    .map((m, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(m.total).toFixed(1)}`)
    .join('');
  const area = `${line}L${x(totals.length - 1).toFixed(1)},${base}L${x(0).toFixed(1)},${base}Z`;

  return (
    <figure className="projection-chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${t('trends.chart')}. ${totals
          .map((m) => `${fmt.month(m.month)}: ${fmt.moneyShort(m.total)}`)
          .join(', ')}`}
      >
        <line className="pc-axis" x1={pad.left} x2={W - pad.right} y1={base} y2={base} />
        <path className="sp-area" d={area} />
        <path className="sp-line" d={line} />
        {totals.map((m, i) => {
          const on = m.month === month;
          return (
            <g key={m.month}>
              <circle
                className={`sp-point${on ? ' sp-on' : ''}`}
                cx={x(i)}
                cy={y(m.total)}
                r={on ? 5 : 3.5}
              />
              <text
                className={`pc-label${on ? ' pc-label-on' : ''}`}
                x={x(i)}
                y={y(m.total) - 10}
                textAnchor="middle"
              >
                {fmt.moneyShort(m.total)}
              </text>
              <text
                className={`pc-label${on ? ' pc-label-on' : ''}`}
                x={x(i)}
                y={H - 6}
                textAnchor="middle"
              >
                {fmt.monthShort(m.month)}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** Memorizado: Detalles se vuelve a pintar cada vez que llega uno de sus datos. */
export const Trends = memo(TrendsView);
