import { addDays, daysInMonth, monthOf, parseISODate } from '../lib/dates';
import type { Budget, Category, Cents, Expense, ISODate, Income, MonthKey } from './types';

export function sumAmounts(items: { amount: Cents }[]): Cents {
  return items.reduce((s, e) => s + e.amount, 0);
}

export function totalsByCategory(expenses: Expense[]): Map<string, Cents> {
  const map = new Map<string, Cents>();
  for (const e of expenses) map.set(e.categoryId, (map.get(e.categoryId) ?? 0) + e.amount);
  return map;
}

/** Gastos agrupados por día, del más reciente al más antiguo. */
export function groupByDay(
  expenses: Expense[],
): { date: ISODate; items: Expense[]; total: Cents }[] {
  const sorted = [...expenses].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
  const groups: { date: ISODate; items: Expense[]; total: Cents }[] = [];
  for (const e of sorted) {
    const last = groups[groups.length - 1];
    if (last && last.date === e.date) {
      last.items.push(e);
      last.total += e.amount;
    } else groups.push({ date: e.date, items: [e], total: e.amount });
  }
  return groups;
}

/**
 * Categorías ordenadas por uso en los últimos `days` días (las más usadas primero).
 * En caso de empate se respeta el orden configurado por el usuario.
 */
export function categoriesByUsage(
  categories: Category[],
  expenses: Expense[],
  today: ISODate,
  days = 90,
): Category[] {
  const since = addDays(today, -days);
  const counts = new Map<string, number>();
  for (const e of expenses) {
    if (e.date >= since && !e.recurringId)
      counts.set(e.categoryId, (counts.get(e.categoryId) ?? 0) + 1);
  }
  return [...categories].sort(
    (a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.order - b.order,
  );
}

export interface Savings {
  income: Cents;
  spent: Cents;
  /** Ingresos − gastos (negativo si gastas más de lo que entra). */
  saved: Cents;
  /** Ahorro / ingresos; null si no hay ingresos. */
  rate: number | null;
}

export function savings(incomes: { amount: Cents }[], expenses: { amount: Cents }[]): Savings {
  const income = sumAmounts(incomes);
  const spent = sumAmounts(expenses);
  const saved = income - spent;
  return { income, spent, saved, rate: income > 0 ? saved / income : null };
}

export type BudgetStatus = 'ok' | 'warning' | 'over';

export interface BudgetLine {
  category: Category;
  budget: Cents | null;
  spent: Cents;
  remaining: Cents | null;
  /** gastado / presupuesto; null si no hay presupuesto. */
  ratio: number | null;
  status: BudgetStatus;
  /** Gasto medio mensual de los meses anteriores (referencia para fijarlo); null si no hay. */
  average: Cents | null;
}

/** Verde por debajo del 75 %, ámbar entre 75 % y 100 %, rojo por encima del 100 %. */
export function budgetStatus(spent: Cents, budget: Cents): BudgetStatus {
  if (budget <= 0) return spent > 0 ? 'over' : 'ok';
  const ratio = spent / budget;
  if (ratio > 1) return 'over';
  if (ratio >= 0.75) return 'warning';
  return 'ok';
}

export function budgetLines(
  categories: Category[],
  budgets: Budget[],
  monthExpenses: Expense[],
  averages: Map<string, Cents> = new Map(),
): BudgetLine[] {
  const spentBy = totalsByCategory(monthExpenses);
  const budgetBy = new Map(budgets.map((b) => [b.categoryId, b.amount]));
  return [...categories]
    .sort((a, b) => a.order - b.order)
    .map((category) => {
      const spent = spentBy.get(category.id) ?? 0;
      const budget = budgetBy.get(category.id) ?? null;
      return {
        category,
        spent,
        budget,
        remaining: budget === null ? null : budget - spent,
        ratio: budget === null ? null : budget > 0 ? spent / budget : null,
        status: budget === null ? 'ok' : budgetStatus(spent, budget),
        average: averages.get(category.id) || null,
      };
    });
}

/**
 * Gasto medio mensual por categoría en `months`. Divide entre los meses de la ventana que tienen
 * algún gasto (de cualquier categoría), para no infravalorar la media si se lleva poco tiempo
 * usando la app; una categoría que solo gastó en uno de esos meses se reparte entre todos.
 */
export function averageByCategory(expenses: Expense[], months: MonthKey[]): Map<string, Cents> {
  const window = new Set(months);
  const inWindow = expenses.filter((e) => window.has(monthOf(e.date)));
  const activeMonths = new Set(inWindow.map((e) => monthOf(e.date))).size;
  const averages = new Map<string, Cents>();
  if (activeMonths === 0) return averages;
  for (const [id, total] of totalsByCategory(inWindow))
    averages.set(id, Math.round(total / activeMonths));
  return averages;
}

export function budgetSummary(budgets: Budget[], monthExpenses: Expense[]) {
  const budgeted = sumAmounts(budgets);
  const spent = sumAmounts(monthExpenses);
  return {
    budgeted,
    spent,
    remaining: budgeted - spent,
    ratio: budgeted > 0 ? spent / budgeted : null,
    status: budgetStatus(spent, budgeted),
  };
}

/** Movimiento de la lista de Inicio: un gasto o un ingreso. */
export type Movement = { kind: 'expense'; item: Expense } | { kind: 'income'; item: Income };

export interface MovementDay {
  date: ISODate;
  items: Movement[];
  /** Total gastado ese día (los ingresos no restan, para que la cifra no confunda). */
  spent: Cents;
  /** Total ingresado ese día. */
  earned: Cents;
}

/**
 * Gastos e ingresos mezclados y agrupados por día (del más reciente al más antiguo).
 * `limit` corta la lista tras ese número de movimientos, pero los totales de cada día se calculan
 * siempre con el día completo.
 */
export function groupMovementsByDay(
  expenses: Expense[],
  incomes: Income[],
  limit = Infinity,
): { days: MovementDay[]; total: number } {
  const all: Movement[] = [
    ...expenses.map((item) => ({ kind: 'expense' as const, item })),
    ...incomes.map((item) => ({ kind: 'income' as const, item })),
  ].sort(
    (a, b) =>
      b.item.date.localeCompare(a.item.date) || b.item.createdAt.localeCompare(a.item.createdAt),
  );
  const days: MovementDay[] = [];
  let shown = 0;
  for (const m of all) {
    let day = days[days.length - 1];
    if (!day || day.date !== m.item.date) {
      day = { date: m.item.date, items: [], spent: 0, earned: 0 };
      days.push(day);
    }
    if (m.kind === 'expense') day.spent += m.item.amount;
    else day.earned += m.item.amount;
    if (shown < limit) {
      day.items.push(m);
      shown++;
    }
  }
  return { days: days.filter((d) => d.items.length > 0), total: all.length };
}

/**
 * Movimientos agrupados por mes (para los resultados de búsqueda), del más reciente al más
 * antiguo. Cada grupo usa `date` = MonthKey y suma lo gastado e ingresado ese mes.
 */
export function groupMovementsByMonth(expenses: Expense[], incomes: Income[]): MovementDay[] {
  const { days } = groupMovementsByDay(expenses, incomes);
  const months: MovementDay[] = [];
  for (const d of days) {
    const key = monthOf(d.date);
    let m = months[months.length - 1];
    if (!m || m.date !== key) {
      m = { date: key, items: [], spent: 0, earned: 0 };
      months.push(m);
    }
    m.items.push(...d.items);
    m.spent += d.spent;
    m.earned += d.earned;
  }
  return months;
}

/** Días que quedan del mes contando hoy; null si el mes ya pasó. */
export function daysLeftInMonth(month: MonthKey, today: ISODate): number | null {
  const [y, m] = month.split('-').map(Number);
  const total = daysInMonth(y!, m!);
  const current = monthOf(today);
  if (month < current) return null;
  if (month > current) return total;
  return total - parseISODate(today).d + 1;
}
