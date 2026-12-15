import { useMemo } from 'react';
import { fmt, t } from '../app/config';
import {
  useBudgets,
  useCategoryLookup,
  useExpensesUntil,
  useIncomesUntil,
  useInvestmentOps,
  useMonthExpenses,
  useMonthIncomes,
} from '../app/data';
import { navigate, ROUTES } from '../app/router';
import { AntHabits } from '../components/AntHabits';
import { CategoryPie } from '../components/CategoryPie';
import { MonthPicker } from '../components/MonthPicker';
import { NetWorth } from '../components/NetWorth';
import { ProgressBar } from '../components/ProgressBar';
import { SavingsGoalSummary } from '../components/SavingsGoal';
import { SavingsHistory } from '../components/SavingsHistory';
import { TopBar } from '../components/TopBar';
import { Trends } from '../components/Trends';
import { netInvested } from '../domain/projection';
import { budgetSummary, savings, totalsByCategory } from '../domain/stats';
import type { MonthKey } from '../domain/types';
import { monthOf, todayISO } from '../lib/dates';

const NONE: never[] = [];
const openCategory = (id: string) => navigate(ROUTES.category(id));

/** Detalles del mes: todo lo que antes saturaba Inicio (presupuesto, %, ahorro, tendencias). */
export function Details({ month, setMonth }: { month: MonthKey; setMonth: (m: MonthKey) => void }) {
  const expenses = useMonthExpenses(month) ?? NONE;
  const incomes = useMonthIncomes(month) ?? NONE;
  const budgets = useBudgets(month) ?? NONE;
  const history = useExpensesUntil(month, 12);
  const incomeHistory = useIncomesUntil(month, 12);
  const invested = netInvested(useInvestmentOps() ?? [], month);
  const lookup = useCategoryLookup();

  const byCategory = useMemo(() => totalsByCategory(expenses), [expenses]);
  const summary = budgetSummary(budgets, expenses);
  const saving = savings(incomes, expenses);
  const current = month === monthOf(todayISO());

  return (
    <>
      <TopBar>
        <MonthPicker month={month} onChange={setMonth} />
      </TopBar>
      <main className="screen" id="main">
        {current && <NetWorth />}

        <section
          className="card summary"
          aria-label={t('home.spentIn', { month: fmt.month(month) })}
        >
          <p className="summary-label">{t('home.spentIn', { month: fmt.month(month) })}</p>
          <p className="summary-total amount">{fmt.money(summary.spent)}</p>
          {summary.budgeted > 0 ? (
            <>
              <p className={`summary-remaining status-${summary.status}`}>
                {summary.remaining >= 0
                  ? t('home.remaining', {
                      amount: fmt.money(summary.remaining),
                      budget: fmt.money(summary.budgeted),
                    })
                  : t('home.over', {
                      amount: fmt.money(-summary.remaining),
                      budget: fmt.money(summary.budgeted),
                    })}
              </p>
              <ProgressBar
                ratio={summary.ratio ?? 0}
                status={summary.status}
                label={fmt.percent(summary.ratio ?? 0)}
              />
            </>
          ) : (
            <p className="summary-remaining muted">
              {t('home.noBudget')} ·{' '}
              <button type="button" className="link-btn" onClick={() => navigate(ROUTES.budget)}>
                {t('home.setBudget')}
              </button>
            </p>
          )}
          {saving.rate !== null && (
            <p className="summary-income">
              <span className={saving.saved >= 0 ? 'status-ok' : 'status-over'}>
                {saving.saved >= 0
                  ? t('income.summary', {
                      income: fmt.money(saving.income),
                      saved: fmt.money(saving.saved),
                      rate: fmt.percent(saving.rate),
                    })
                  : t('income.summaryNegative', {
                      income: fmt.money(saving.income),
                      amount: fmt.money(-saving.saved),
                    })}
                {invested > 0 && ` · ${t('income.invested', { amount: fmt.money(invested) })}`}
              </span>
            </p>
          )}
          {current && <SavingsGoalSummary income={saving.income} spent={saving.spent} />}
        </section>

        {history && incomeHistory && (
          <SavingsHistory expenses={history} incomes={incomeHistory} month={month} />
        )}

        {history && <Trends expenses={history} month={month} lookup={lookup} />}

        {current && <AntHabits lookup={lookup} />}

        {expenses.length > 0 && (
          <section className="card" aria-labelledby="details-cat">
            <h2 id="details-cat" className="section-title">
              {t('home.byCategory')}
            </h2>
            <CategoryPie totals={byCategory} lookup={lookup} onSelect={openCategory} />
          </section>
        )}

        <p className="hint">{t('home.swipeHint')}</p>
      </main>
    </>
  );
}
