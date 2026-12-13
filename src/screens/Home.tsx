import { Plus, Search, X } from 'lucide-react';
import { useState } from 'react';
import { fmt, t } from '../app/config';
import {
  useAllExpenses,
  useAllIncomes,
  useBudgets,
  useCategoryLookup,
  useMonthExpenses,
  useMonthIncomes,
  useRecurring,
  useSetting,
} from '../app/data';
import { navigate, ROUTES, useHistoryState } from '../app/router';
import { CategoryBars } from '../components/CategoryBars';
import { InstallCard } from '../components/InstallApp';
import { MonthPicker } from '../components/MonthPicker';
import { MovementList } from '../components/MovementList';
import { GoalSheet } from '../components/SavingsGoal';
import { TopBar } from '../components/TopBar';
import {
  homeSummary,
  monthClose,
  parseGoal,
  pendingRecurring,
  SAVINGS_GOAL_KEY,
  type MonthClose,
} from '../domain/goal';
import { expenseRecurring, nextCharges } from '../domain/schedule';
import { searchExpenses, searchIncomes } from '../domain/search';
import type { MessageKey } from '../i18n';
import { nextChargeText } from '../app/recurringText';
import {
  groupMovementsByDay,
  groupMovementsByMonth,
  sumAmounts,
  totalsByCategory,
} from '../domain/stats';
import type { MonthKey } from '../domain/types';
import { monthOf, todayISO } from '../lib/dates';

const PAGE_SIZE = 30;

/** Qué movimientos se ven en la lista de Inicio. */
type MovementFilter = 'all' | 'expense' | 'income';
/** Cada filtro con su etiqueta, el texto de mes vacío y el de búsqueda sin resultados. */
type FilterInfo = {
  value: MovementFilter;
  label: MessageKey;
  empty: MessageKey;
  noMatch: MessageKey;
};
const FILTERS: readonly [FilterInfo, ...FilterInfo[]] = [
  { value: 'all', label: 'home.filterAll', empty: 'home.empty', noMatch: 'search.empty' },
  {
    value: 'expense',
    label: 'home.filterExpenses',
    empty: 'home.empty',
    noMatch: 'search.emptyExpenses',
  },
  {
    value: 'income',
    label: 'home.filterIncomes',
    empty: 'home.emptyIncomes',
    noMatch: 'search.emptyIncomes',
  },
];

/**
 * Inicio: lo gastado en el mes (la cifra grande), lo que aún puedes gastar, el dinero del mes, el reparto por categoría y todos los
 * movimientos por días (paginados). Las cifras de detalle viven en la pestaña Detalles.
 */
export function Home({ month, setMonth }: { month: MonthKey; setMonth: (m: MonthKey) => void }) {
  const expenses = useMonthExpenses(month);
  const incomes = useMonthIncomes(month);
  const budgets = useBudgets(month);
  const recurring = useRecurring();
  const goalText = useSetting(SAVINGS_GOAL_KEY);
  const lookup = useCategoryLookup();
  // Páginas cargadas y filtro: se recuerdan al volver de editar un gasto, igual que el scroll.
  const [pages, setPages] = useHistoryState('pages', 1);
  const [filter, setFilter] = useHistoryState<MovementFilter>('movementFilter', 'all');
  const filterInfo = FILTERS.find((f) => f.value === filter) ?? FILTERS[0];
  const [query, setQuery] = useState('');
  const showExpenses = filter !== 'income';
  const showIncomes = filter !== 'expense';
  const [goalOpen, setGoalOpen] = useState(false);
  const searching = query.trim().length > 0;
  // Solo se carga (y se vigila) la tabla del tipo que el filtro deja ver.
  const all = useAllExpenses(searching && showExpenses);
  const allIncomes = useAllIncomes(searching && showIncomes);

  const today = todayISO();
  const list = expenses ?? [];
  const incomeList = incomes ?? [];
  const spent = sumAmounts(list);
  const income = sumAmounts(incomeList);
  const budgeted = sumAmounts(budgets ?? []);
  const goal = parseGoal(goalText);
  const past = month < monthOf(today);
  const recurringLeft = pendingRecurring(recurring ?? [], today);
  const next = nextChargeText(nextCharges(expenseRecurring(recurring ?? []), today));
  const s = homeSummary({
    month,
    today,
    income,
    spent,
    recurringSpent: sumAmounts(list.filter((e) => e.recurringId)),
    budgeted,
    goal,
    pendingRecurring: recurringLeft,
    todaySpent: sumAmounts(list.filter((e) => e.date === today && !e.recurringId)),
  });

  // Al buscar no se recorta: los totales y el balance cuentan todo lo que coincide.
  const results =
    searching && showExpenses ? searchExpenses(all ?? [], query, lookup, Infinity) : [];
  const incomeResults =
    searching && showIncomes ? searchIncomes(allIncomes ?? [], query, lookup, Infinity) : [];
  const found = results.length + incomeResults.length;
  const foundSpent = sumAmounts(results);
  const foundEarned = sumAmounts(incomeResults);
  // El filtro solo afecta a la lista: el resumen del mes sigue contando todo. Los resultados de
  // búsqueda se agrupan por mes (de todos los meses), los del mes por día.
  const { days, total } = searching
    ? { days: groupMovementsByMonth(results, incomeResults), total: found }
    : groupMovementsByDay(
        showExpenses ? list : [],
        showIncomes ? incomeList : [],
        pages * PAGE_SIZE,
      );
  const shown = Math.min(total, pages * PAGE_SIZE);
  const loaded = expenses !== undefined && incomes !== undefined;
  // La tarjeta espera a todo lo que usa el cálculo: si no, la cifra salta mientras carga.
  const summaryReady =
    loaded && budgets !== undefined && recurring !== undefined && goalText !== undefined;

  return (
    <>
      <TopBar>
        <MonthPicker
          month={month}
          onChange={(m) => {
            setMonth(m);
            setPages(1);
          }}
        />
      </TopBar>
      <main className="screen" id="main">
        {past ? (
          summaryReady && (
            <MonthCloseCard month={month} close={monthClose({ income, spent, budgeted, goal })} />
          )
        ) : (
          <section className="card summary available" aria-labelledby="month-spent">
            {summaryReady && (
              <>
                <p id="month-spent" className="summary-label">
                  {t('home.spentMonth')}
                </p>
                <p className="summary-total available-total amount">{fmt.money(spent)}</p>
              </>
            )}
            {!summaryReady ? null : s.leftToday !== null && s.available !== null ? (
              <>
                {s.leftToday >= 0 ? (
                  <p className="today-left">
                    {t('home.today')}{' '}
                    <span className="amount today-amount">{fmt.money(s.leftToday)}</span>
                  </p>
                ) : (
                  <p className="today-left status-over">
                    {t('home.overToday', { amount: fmt.money(-s.leftToday) })}
                  </p>
                )}
                {s.available >= 0 ? (
                  <p className="available-sub">
                    {s.daysLeft === 1
                      ? t('home.untilEndLast', { amount: fmt.money(s.available) })
                      : t('home.untilEnd', { amount: fmt.money(s.available), days: s.daysLeft! })}
                  </p>
                ) : (
                  <p className="available-sub status-over">
                    {t('home.overMonth', { amount: fmt.money(-s.available) })}
                  </p>
                )}
                {s.pace !== null && (
                  <p
                    className={`pace ${Math.abs(s.pace) < 100 || s.pace > 0 ? 'status-ok' : 'status-over'}`}
                  >
                    {Math.abs(s.pace) < 100
                      ? t('home.paceOn')
                      : s.pace > 0
                        ? t('home.paceUnder', { amount: fmt.money(s.pace) })
                        : t('home.paceOver', { amount: fmt.money(-s.pace) })}
                  </p>
                )}
              </>
            ) : s.available !== null ? (
              <p className={`today-left${s.available < 0 ? ' status-over' : ''}`}>
                {s.available >= 0
                  ? t('goal.canSpend', { amount: fmt.money(s.available) })
                  : t('home.overMonth', { amount: fmt.money(-s.available) })}
              </p>
            ) : (
              <p className="summary-remaining muted">
                {goal && s.daysLeft !== null && income === 0
                  ? t('goal.needIncome')
                  : t('home.noBudget')}{' '}
                ·{' '}
                <button type="button" className="link-btn" onClick={() => navigate(ROUTES.budget)}>
                  {t('home.setBudget')}
                </button>
                {!goal && s.daysLeft !== null && (
                  <>
                    {' '}
                    ·{' '}
                    <button type="button" className="link-btn" onClick={() => setGoalOpen(true)}>
                      {t('goal.set')}
                    </button>
                  </>
                )}
              </p>
            )}
            {summaryReady && (s.balance !== null || recurringLeft > 0) && (
              <dl className="available-stats">
                {s.balance !== null && (
                  <div className="stat-row">
                    <dt>{t('home.balance')}</dt>
                    <dd className={`amount ${s.balance >= 0 ? 'status-ok' : 'status-over'}`}>
                      {fmt.money(s.balance)}
                    </dd>
                  </div>
                )}
                {recurringLeft > 0 && (
                  <div className="stat-row">
                    <dt>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => navigate(ROUTES.recurring)}
                      >
                        {t('home.recurringLeft')}
                      </button>
                    </dt>
                    <dd className="amount">{fmt.money(recurringLeft)}</dd>
                  </div>
                )}
              </dl>
            )}
            {summaryReady && next && <p className="hint next-charge">{next}</p>}
          </section>
        )}

        <InstallCard />

        {list.length > 0 && (
          <section className="card" aria-labelledby="by-cat">
            <h2 id="by-cat" className="section-title">
              {t('home.byCategory')}
            </h2>
            <CategoryBars
              totals={totalsByCategory(list)}
              lookup={lookup}
              showPercent={false}
              limit={4}
              onSelect={(id) => navigate(ROUTES.category(id))}
            />
          </section>
        )}

        <section aria-labelledby="latest">
          <h2 id="latest" className="section-title">
            {t('home.latest')}
          </h2>
          <div className="search-box">
            <Search size={18} aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('search.placeholder')}
              aria-label={t('search.label')}
            />
            {searching && (
              <button
                type="button"
                className="icon-btn small"
                aria-label={t('search.clear')}
                onClick={() => setQuery('')}
              >
                <X size={18} aria-hidden />
              </button>
            )}
          </div>
          {loaded && (
            <div
              className="segmented movement-filter"
              role="radiogroup"
              aria-label={t('home.filterLabel')}
            >
              {FILTERS.map((f) => (
                <label key={f.value} className={filter === f.value ? 'selected' : undefined}>
                  <input
                    type="radio"
                    name="movement-filter"
                    checked={filter === f.value}
                    onChange={() => {
                      setFilter(f.value);
                      setPages(1);
                    }}
                  />
                  {t(f.label)}
                </label>
              ))}
            </div>
          )}
          {searching ? (
            <p className="hint" role="status">
              {found > 0 ? (
                <>
                  {t('search.results', { n: found })}
                  {showExpenses && results.length > 0 && (
                    <> · {t('search.spent', { amount: fmt.money(foundSpent) })}</>
                  )}
                  {showIncomes && incomeResults.length > 0 && (
                    <> · {t('search.earned', { amount: fmt.money(foundEarned) })}</>
                  )}
                  {filter === 'all' && (
                    <span className="search-balance">
                      {t('search.balance')}{' '}
                      <span className="amount">{fmt.signedMoney(foundEarned - foundSpent)}</span>
                    </span>
                  )}
                </>
              ) : (
                <>
                  {t(filterInfo.noMatch, { query: query.trim() })}
                  {filter !== 'all' && (
                    <>
                      {' '}
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => {
                          setFilter('all');
                          setPages(1);
                        }}
                      >
                        {t('search.searchAll')}
                      </button>
                    </>
                  )}
                </>
              )}
            </p>
          ) : (
            loaded && total === 0 && <p className="empty">{t(filterInfo.empty)}</p>
          )}
          <MovementList days={days} lookup={lookup} byMonth={searching} />
          {!searching && shown < total && (
            <button
              type="button"
              className="btn btn-secondary full more-btn"
              onClick={() => setPages(pages + 1)}
            >
              {t('home.more', { shown, total })}
            </button>
          )}
        </section>
      </main>
      <GoalSheet open={goalOpen} onClose={() => setGoalOpen(false)} />
      <button
        type="button"
        className="fab"
        aria-label={t('home.add')}
        onClick={() => navigate(ROUTES.add)}
      >
        <Plus size={30} aria-hidden />
      </button>
    </>
  );
}

/**
 * Tarjeta de un mes ya cerrado, con la misma forma que la del mes en curso: lo gastado en grande,
 * si cumpliste (presupuesto y objetivo) y lo ingresado y ahorrado. La etiqueta «Mes cerrado» lo
 * distingue sin depender del color.
 */
function MonthCloseCard({ month, close }: { month: MonthKey; close: MonthClose }) {
  return (
    <section className="card summary available" aria-labelledby="month-close">
      <p id="month-close" className="summary-label close-title">
        {t('home.closeTitle', { month: fmt.month(month) })}{' '}
        <span className="closed-tag">{t('home.closedTag')}</span>
      </p>
      <p className="summary-total available-total amount">{fmt.money(close.spent)}</p>
      {close.budgetLeft !== null && (
        <p className={`close-verdict ${close.budgetLeft >= 0 ? 'status-ok' : 'status-over'}`}>
          {close.budgetLeft >= 0
            ? t('home.closeBudgetOk', { amount: fmt.money(close.budgetLeft) })
            : t('home.closeBudgetOver', { amount: fmt.money(-close.budgetLeft) })}
        </p>
      )}
      {close.goalDiff !== null && (
        <p className={`close-verdict ${close.goalDiff >= 0 ? 'status-ok' : 'status-over'}`}>
          {close.goalDiff >= 0
            ? t('home.closeGoalOk')
            : t('home.closeGoalShort', { amount: fmt.money(-close.goalDiff) })}
        </p>
      )}
      {close.saved !== null && (
        <dl className="available-stats">
          <div className="stat-row">
            <dt>{t('home.closeIncome')}</dt>
            <dd className="amount">{fmt.money(close.income)}</dd>
          </div>
          <div className="stat-row">
            <dt>{t('home.closeSaved')}</dt>
            <dd className={`amount ${close.saved >= 0 ? 'status-ok' : 'status-over'}`}>
              {fmt.money(close.saved)} · {fmt.percent(close.rate ?? 0)}
            </dd>
          </div>
        </dl>
      )}
    </section>
  );
}
