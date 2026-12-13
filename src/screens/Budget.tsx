import { catVar } from '../components/categoryColor';
import { Copy } from 'lucide-react';
import { fmt, t } from '../app/config';
import { useBudgets, useCategories, useExpensesUntil, useMonthExpenses } from '../app/data';
import { useDb } from '../app/session';
import { useToast } from '../app/toast';
import { CategoryIcon } from '../components/CategoryIcon';
import { MoneyInput } from '../components/MoneyInput';
import { MonthPicker } from '../components/MonthPicker';
import { ProgressBar } from '../components/ProgressBar';
import { TopBar } from '../components/TopBar';
import { copyBudgetFromPreviousMonth, setBudget } from '../data/repo';
import { averageByCategory, budgetLines, budgetSummary } from '../domain/stats';
import type { Cents, MonthKey } from '../domain/types';
import { addMonths } from '../lib/dates';

/** Meses completos anteriores con los que se calcula la media de referencia. */
const AVERAGE_MONTHS = 3;

/** La media redondeada hacia arriba a unidades enteras, como sugerencia para el campo vacío. */
const suggestedBudget = (average: Cents | null): Cents | null =>
  average === null ? null : Math.ceil(average / 100) * 100;

export function Budget({ month, setMonth }: { month: MonthKey; setMonth: (m: MonthKey) => void }) {
  const db = useDb();
  const toast = useToast();
  const categories = useCategories() ?? [];
  const budgets = useBudgets(month) ?? [];
  const previous = useBudgets(addMonths(month, -1)) ?? [];
  const expenses = useMonthExpenses(month) ?? [];
  const history = useExpensesUntil(addMonths(month, -1), AVERAGE_MONTHS) ?? [];

  const averages = averageByCategory(
    history,
    Array.from({ length: AVERAGE_MONTHS }, (_, i) => addMonths(month, -(i + 1))),
  );
  const lines = budgetLines(categories, budgets, expenses, averages);
  const summary = budgetSummary(budgets, expenses);

  const copy = async () => {
    if (previous.length === 0) return toast(t('budget.nothingToCopy'));
    if (budgets.length > 0 && !window.confirm(t('budget.copyConfirm', { month: fmt.month(month) })))
      return;
    await copyBudgetFromPreviousMonth(db, month);
    toast(t('budget.copied'));
  };

  return (
    <>
      <TopBar>
        <MonthPicker month={month} onChange={setMonth} />
      </TopBar>
      <main className="screen" id="main">
        <section className="card summary" aria-label={t('budget.total')}>
          <div className="totals-row">
            <div>
              <p className="summary-label">{t('budget.spent')}</p>
              <p className="summary-total amount">{fmt.money(summary.spent)}</p>
            </div>
            <div className="right">
              <p className="summary-label">{t('budget.budgeted')}</p>
              <p className="summary-sub amount">{fmt.money(summary.budgeted)}</p>
            </div>
          </div>
          {summary.budgeted > 0 && (
            <>
              <ProgressBar
                ratio={summary.ratio ?? 0}
                status={summary.status}
                label={fmt.percent(summary.ratio ?? 0)}
              />
              <p className={`summary-remaining status-${summary.status}`}>
                {summary.remaining >= 0
                  ? t('budget.remaining', { amount: fmt.money(summary.remaining) })
                  : t('budget.over', { amount: fmt.money(-summary.remaining) })}{' '}
                · {fmt.percent(summary.ratio ?? 0)}
              </p>
            </>
          )}
        </section>

        <button type="button" className="btn btn-secondary full" onClick={copy}>
          <Copy size={18} aria-hidden /> {t('budget.copyPrevious')}
        </button>

        <ul className="budget-list">
          {lines.map((l) => {
            const pct = l.ratio !== null ? fmt.percent(l.ratio) : null;
            return (
              <li key={l.category.id} className="card budget-item" style={catVar(l.category.color)}>
                <div className="budget-head">
                  <CategoryIcon category={l.category} size={36} />
                  <span className="budget-name">{l.category.name}</span>
                  <MoneyInput
                    value={l.budget}
                    label={t('budget.amountFor', { category: l.category.name })}
                    placeholder={t('budget.none')}
                    suggestion={l.budget === null ? suggestedBudget(l.average) : null}
                    onCommit={(v) => void setBudget(db, month, l.category.id, v)}
                  />
                </div>
                {l.budget !== null ? (
                  <>
                    <ProgressBar
                      ratio={l.ratio ?? (l.spent > 0 ? 2 : 0)}
                      status={l.status}
                      label={t('budget.progress', {
                        spent: fmt.money(l.spent),
                        budget: fmt.money(l.budget),
                        percent: pct ?? '—',
                      })}
                    />
                    <p className="budget-foot">
                      <span>
                        {fmt.money(l.spent)} / {fmt.money(l.budget)} <strong>({pct ?? '—'})</strong>
                      </span>
                      <span className={`status-${l.status}`}>
                        {l.remaining! >= 0
                          ? t('budget.remaining', { amount: fmt.money(l.remaining!) })
                          : t('budget.over', { amount: fmt.money(-l.remaining!) })}
                      </span>
                    </p>
                  </>
                ) : l.average !== null ? (
                  <p className="budget-foot muted">
                    <span>
                      {t('budget.average', { amount: fmt.money(l.average) })}
                      {l.spent > 0 && ` · ${t('budget.thisMonth', { amount: fmt.money(l.spent) })}`}
                    </span>
                  </p>
                ) : (
                  l.spent > 0 && (
                    <p className="budget-foot muted">
                      <span>
                        {t('budget.spent')}: {fmt.money(l.spent)}
                      </span>
                    </p>
                  )
                )}
              </li>
            );
          })}
        </ul>
      </main>
    </>
  );
}
