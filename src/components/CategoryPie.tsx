import { memo } from 'react';
import { ChevronRight } from 'lucide-react';
import { fmt, t } from '../app/config';
import type { Category, Cents } from '../domain/types';
import { OTHER_COLOR, pieRows } from './pieRows';

const R = 40;
const STROKE = 18;
const C = 2 * Math.PI * R;
/** Hueco entre porciones (en unidades del contorno) para que se distingan colores parecidos. */
const GAP = 0.8;

/**
 * Gráfico circular (anillo) del gasto por categoría, con el total en el centro y una leyenda
 * de mayor a menor. Con `onSelect`, cada fila de la leyenda abre los gastos de esa categoría.
 */
function CategoryPieView({
  totals,
  lookup,
  onSelect,
}: {
  totals: Map<string, Cents>;
  lookup: (id: string) => Category;
  onSelect?: (categoryId: string) => void;
}) {
  const rows = pieRows(totals, lookup);
  const total = rows.reduce((s, r) => s + r.amount, 0);
  if (rows.length === 0) return null;

  // Porciones en el mismo orden que la leyenda (de mayor a menor, en el sentido del reloj desde
  // arriba); las pequeñas agrupadas van juntas en una sola porción al final.
  const parts = rows
    .filter((r) => !r.grouped)
    .map((r) => ({ key: r.id, amount: r.amount, color: r.color }));
  const otherAmount = rows.filter((r) => r.grouped).reduce((s, r) => s + r.amount, 0);
  if (otherAmount > 0) parts.push({ key: 'other', amount: otherAmount, color: OTHER_COLOR });
  const lens = parts.map((p) => (p.amount / total) * C);
  const slices = parts.map((p, i) => ({
    ...p,
    len: lens[i]!,
    start: lens.slice(0, i).reduce((a, b) => a + b, 0),
  }));
  const gap = slices.length > 1 ? GAP : 0;

  return (
    <div className="cat-pie">
      <figure className="cat-pie-chart">
        <svg
          viewBox="0 0 100 100"
          role="img"
          aria-label={t('details.pieLabel', { total: fmt.money(total) })}
        >
          <g transform="rotate(-90 50 50)">
            {slices.map((s) => (
              <circle
                key={s.key}
                cx="50"
                cy="50"
                r={R}
                fill="none"
                stroke={s.color}
                strokeWidth={STROKE}
                strokeDasharray={`${Math.max(0, s.len - gap)} ${C}`}
                strokeDashoffset={-s.start}
              />
            ))}
          </g>
        </svg>
        <figcaption className="cat-pie-center" aria-hidden>
          <span className="amount">{fmt.money(total)}</span>
        </figcaption>
      </figure>
      <ul className="cat-pie-legend">
        {rows.map((r) => {
          const content = (
            <>
              <span className="cat-pie-dot" style={{ background: r.color }} aria-hidden />
              <span className="cat-bar-name">{r.category.name}</span>
              <span className="cat-pie-pct">{fmt.percent(r.amount / total)}</span>
              <span className="amount">{fmt.money(r.amount)}</span>
              {onSelect && <ChevronRight className="cat-bar-chevron" size={18} aria-hidden />}
            </>
          );
          return (
            <li key={r.id} className="cat-bar-item">
              {onSelect ? (
                <button
                  type="button"
                  className="cat-pie-row cat-bar-btn"
                  onClick={() => onSelect(r.id)}
                >
                  {content}
                </button>
              ) : (
                <div className="cat-pie-row">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Memorizado: Detalles se vuelve a pintar cada vez que llega uno de sus datos. */
export const CategoryPie = memo(CategoryPieView);
