import { memo } from 'react';
import { fmt, settings, t } from '../app/config';
import { useRecentExpenses } from '../app/data';
import { antHabits } from '../domain/antExpenses';
import type { Category } from '../domain/types';
import { todayISO } from '../lib/dates';
import { CategoryIcon } from './CategoryIcon';

const weekly = new Intl.NumberFormat(settings.locale, { maximumFractionDigits: 1 });

/** «Cafés: 3,5 veces por semana = 520 €/año». */
function AntHabitsView({ lookup }: { lookup: (id: string) => Category }) {
  const recent = useRecentExpenses(90);
  const habits = antHabits(recent ?? [], todayISO());
  if (habits.length === 0) return null;
  return (
    <section className="card" aria-labelledby="ants">
      <h2 id="ants" className="section-title">
        {t('ants.title')}
      </h2>
      <ul className="ant-list">
        {habits.map((h) => {
          const c = lookup(h.categoryId);
          return (
            <li key={h.categoryId}>
              <CategoryIcon category={c} size={32} />
              <span>
                {t('ants.line', {
                  category: c.name,
                  times: weekly.format(h.perWeek),
                  amount: fmt.moneyShort(h.perYear),
                })}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="hint">{t('ants.hint')}</p>
    </section>
  );
}

/** Memorizado: Detalles se vuelve a pintar cada vez que llega uno de sus datos. */
export const AntHabits = memo(AntHabitsView);
