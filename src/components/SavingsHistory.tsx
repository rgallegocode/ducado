import { memo, useState, type PointerEvent } from 'react';
import { fmt, t } from '../app/config';
import { useSetting } from '../app/data';
import { parseGoal, SAVINGS_GOAL_KEY } from '../domain/goal';
import { averageSavingsRate, monthlySavings, type MonthSavings } from '../domain/trends';
import type { Expense, Income, MonthKey } from '../domain/types';
import { monthOf, todayISO } from '../lib/dates';

const MONTHS = 12;

/** Paso «redondo» para las líneas de porcentaje: 10 %, 20 % o 25 %. */
const stepFor = (span: number) => (span <= 0.5 ? 0.1 : span <= 1 ? 0.25 : 0.5);

/** Tasa de ahorro de los últimos 12 meses, para ver si vas mejorando. */
function SavingsHistoryView({
  expenses,
  incomes,
  month,
}: {
  expenses: Expense[];
  incomes: Income[];
  month: MonthKey;
}) {
  const months = monthlySavings(expenses, incomes, month, MONTHS);
  const goal = parseGoal(useSetting(SAVINGS_GOAL_KEY));
  const [picked, setPicked] = useState<MonthKey | null>(null);
  if (months.every((m) => m.rate === null)) return null;

  const current = monthOf(todayISO());
  const selected = months.find((m) => m.month === picked) ?? months[months.length - 1]!;
  const average = averageSavingsRate(months, current);
  const goalRate = goal?.kind === 'percent' ? goal.value : null;
  const diff =
    average !== null && selected.rate !== null && selected.month !== current
      ? selected.rate - average
      : null;

  return (
    <section className="card" aria-labelledby="savings-history">
      <h2 id="savings-history" className="section-title">
        {t('savingsHistory.title')}
      </h2>

      <div className="savings-readout" aria-live="polite">
        <span className="projection-years">
          {fmt.month(selected.month)}
          {selected.month === current && ` · ${t('savingsHistory.inProgress')}`}
        </span>
        {selected.rate === null ? (
          <span className="savings-rate muted">{t('savingsHistory.noIncome')}</span>
        ) : (
          <>
            <span
              className={`savings-rate amount ${selected.rate >= 0 ? 'status-ok' : 'status-over'}`}
            >
              {fmt.percent(selected.rate)}
            </span>
            <span className="expense-sub">
              {selected.saved >= 0
                ? t('savingsHistory.saved', {
                    saved: fmt.money(selected.saved),
                    income: fmt.money(selected.income),
                  })
                : t('savingsHistory.overspent', {
                    amount: fmt.money(-selected.saved),
                    income: fmt.money(selected.income),
                  })}
            </span>
          </>
        )}
      </div>

      <SavingsChart
        months={months}
        selected={selected.month}
        onSelect={setPicked}
        average={average}
        goal={goalRate}
      />

      {average !== null && (
        <p className="trend-line">
          {t('savingsHistory.average', { rate: fmt.percent(average) })}
          {diff !== null && Math.abs(diff) >= 0.005 && (
            <span className={diff > 0 ? 'status-ok' : 'status-over'}>
              {' · '}
              {diff > 0
                ? t('savingsHistory.above', { points: Math.round(diff * 100) })
                : t('savingsHistory.below', { points: Math.round(-diff * 100) })}
            </span>
          )}
        </p>
      )}
      <p className="hint">{t('savingsHistory.hint')}</p>
    </section>
  );
}

function SavingsChart({
  months,
  selected,
  onSelect,
  average,
  goal,
}: {
  months: MonthSavings[];
  selected: MonthKey;
  onSelect: (m: MonthKey) => void;
  average: number | null;
  goal: number | null;
}) {
  const W = 340;
  const H = 170;
  const pad = { top: 12, right: 6, bottom: 22, left: 40 };
  const clamp = (r: number) => Math.max(-1, Math.min(1, r));
  const rates = months.flatMap((m) => (m.rate === null ? [] : [clamp(m.rate)]));
  const rawTop = Math.max(0.1, ...rates, goal ?? 0, average ?? 0);
  const rawBottom = Math.min(0, ...rates);
  const step = stepFor(rawTop - rawBottom);
  const top = Math.ceil(rawTop / step) * step;
  const bottom = Math.floor(rawBottom / step) * step;
  const plotW = W - pad.left - pad.right;
  const slot = plotW / months.length;
  const y = (r: number) => pad.top + ((top - r) / (top - bottom)) * (H - pad.top - pad.bottom);
  const cx = (i: number) => pad.left + slot * (i + 0.5);
  const selectedIndex = Math.max(
    0,
    months.findIndex((m) => m.month === selected),
  );
  // La línea se corta en los meses sin ingresos: no hay tasa que dibujar.
  let path = '';
  months.forEach((m, i) => {
    if (m.rate === null) return;
    const joined = i > 0 && months[i - 1]!.rate !== null;
    path += `${joined ? 'L' : 'M'}${cx(i).toFixed(1)},${y(clamp(m.rate)).toFixed(1)}`;
  });
  const ticks: number[] = [];
  for (let v = bottom; v <= top + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - box.left) / box.width) * W;
    const i = Math.floor((svgX - pad.left) / slot);
    const m = months[Math.max(0, Math.min(months.length - 1, i))];
    if (m) onSelect(m.month);
  };

  return (
    <figure className="projection-chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={t('savingsHistory.chart', {
          months: months
            .map(
              (m) =>
                `${fmt.month(m.month)}: ${m.rate === null ? t('savingsHistory.noIncome') : fmt.percent(m.rate)}`,
            )
            .join(', '),
        })}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e);
        }}
        onPointerMove={(e) => e.buttons && pick(e)}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line
              className={v === 0 ? 'pc-axis' : 'pc-grid'}
              x1={pad.left}
              x2={W - pad.right}
              y1={y(v)}
              y2={y(v)}
            />
            <text className="pc-label" x={pad.left - 6} y={y(v) + 4} textAnchor="end">
              {fmt.percent(v)}
            </text>
          </g>
        ))}
        {goal !== null && (
          <line className="sh-goal" x1={pad.left} x2={W - pad.right} y1={y(goal)} y2={y(goal)} />
        )}
        {average !== null && (
          <line
            className="sh-average"
            x1={pad.left}
            x2={W - pad.right}
            y1={y(average)}
            y2={y(average)}
          />
        )}
        <line
          className="pc-marker"
          x1={cx(selectedIndex)}
          x2={cx(selectedIndex)}
          y1={pad.top}
          y2={H - pad.bottom}
        />
        <path className="pc-line-value" d={path} />
        {months.map((m, i) => {
          const on = m.month === selected;
          return (
            <g key={m.month}>
              {m.rate === null ? (
                <circle className="sh-empty" cx={cx(i)} cy={y(0)} r={2.5} />
              ) : (
                <circle
                  className={`sh-point${m.rate < 0 ? ' sh-neg' : ''}${on ? ' sh-on' : ''}`}
                  cx={cx(i)}
                  cy={y(clamp(m.rate))}
                  r={on ? 5 : 3.5}
                />
              )}
              <text
                className={`pc-label${on ? ' pc-label-on' : ''}`}
                x={cx(i)}
                y={H - 6}
                textAnchor="middle"
              >
                {fmt.monthShort(m.month).slice(0, 3)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="projection-legend">
        <span>
          <i className="swatch swatch-average" aria-hidden /> {t('savingsHistory.legendAverage')}
        </span>
        {goal !== null && (
          <span>
            <i className="swatch swatch-goal" aria-hidden />{' '}
            {t('savingsHistory.legendGoal', { rate: fmt.percent(goal) })}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/** Memorizado: Detalles se vuelve a pintar cada vez que llega uno de sus datos. */
export const SavingsHistory = memo(SavingsHistoryView);
