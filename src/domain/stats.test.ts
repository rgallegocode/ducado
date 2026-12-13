import { describe, expect, it } from 'vitest';
import {
  averageByCategory,
  budgetLines,
  budgetStatus,
  budgetSummary,
  categoriesByUsage,
  daysLeftInMonth,
  groupByDay,
  groupMovementsByDay,
  groupMovementsByMonth,
  savings,
} from './stats';
import type { Category, Expense, Income } from './types';

const cat = (id: string, order: number): Category => ({
  id,
  name: id,
  kind: 'expense',
  icon: 'help',
  color: '#000',
  order,
  updatedAt: '',
  deleted: false,
});
const exp = (
  id: string,
  date: string,
  amount: number,
  categoryId: string,
  recurringId = '',
): Expense => ({
  id,
  date,
  amount,
  categoryId,
  note: '',
  recurringId,
  createdAt: `${date}T10:00:00Z`,
  updatedAt: '',
  deleted: false,
});

describe('budgetStatus', () => {
  it('umbrales 75 % y 100 %', () => {
    expect(budgetStatus(7499, 10000)).toBe('ok');
    expect(budgetStatus(7500, 10000)).toBe('warning');
    expect(budgetStatus(10000, 10000)).toBe('warning');
    expect(budgetStatus(10001, 10000)).toBe('over');
    expect(budgetStatus(1, 0)).toBe('over');
    expect(budgetStatus(0, 0)).toBe('ok');
  });
});

describe('budgetLines', () => {
  it('cruza presupuestos y gastos por categoría', () => {
    const lines = budgetLines(
      [cat('b', 2), cat('a', 1)],
      [
        {
          id: 'x',
          updatedAt: '',
          deleted: false,
          month: '2026-11',
          categoryId: 'a',
          amount: 10000,
        },
      ],
      [
        exp('1', '2026-11-01', 3000, 'a'),
        exp('2', '2026-11-02', 5000, 'a'),
        exp('3', '2026-11-02', 700, 'b'),
      ],
    );
    expect(lines.map((l) => l.category.id)).toEqual(['a', 'b']);
    expect(lines[0]).toMatchObject({
      spent: 8000,
      budget: 10000,
      remaining: 2000,
      ratio: 0.8,
      status: 'warning',
    });
    expect(lines[1]).toMatchObject({
      spent: 700,
      budget: null,
      remaining: null,
      ratio: null,
      status: 'ok',
      average: null,
    });
  });

  it('añade la media de cada categoría', () => {
    const lines = budgetLines([cat('a', 1), cat('b', 2)], [], [], new Map([['a', 4200]]));
    expect(lines.map((l) => l.average)).toEqual([4200, null]);
  });

  it('resumen total', () => {
    expect(
      budgetSummary(
        [
          {
            id: 'x',
            updatedAt: '',
            deleted: false,
            month: '2026-11',
            categoryId: 'a',
            amount: 10000,
          },
          {
            id: 'x',
            updatedAt: '',
            deleted: false,
            month: '2026-11',
            categoryId: 'b',
            amount: 5000,
          },
        ],
        [exp('1', '2026-11-01', 16000, 'a')],
      ),
    ).toMatchObject({ budgeted: 15000, spent: 16000, remaining: -1000, status: 'over' });
  });
});

describe('averageByCategory', () => {
  const months = ['2026-11', '2026-10', '2026-09'];

  it('media de los 3 meses', () => {
    const avg = averageByCategory(
      [
        exp('1', '2026-09-05', 9000, 'a'),
        exp('2', '2026-10-05', 12000, 'a'),
        exp('3', '2026-11-05', 15000, 'a'),
      ],
      months,
    );
    expect(avg.get('a')).toBe(12000);
  });

  it('divide solo entre los meses con algún gasto', () => {
    const avg = averageByCategory(
      [exp('1', '2026-11-05', 3000, 'a'), exp('2', '2026-11-20', 2000, 'a')],
      months,
    );
    expect(avg.get('a')).toBe(5000);
  });

  it('una categoría que gastó en un solo mes se reparte entre los meses activos', () => {
    const avg = averageByCategory(
      [
        exp('1', '2026-09-05', 1000, 'a'),
        exp('2', '2026-10-05', 1000, 'a'),
        exp('3', '2026-11-05', 1000, 'a'),
        exp('4', '2026-10-10', 30000, 'seguro'),
      ],
      months,
    );
    expect(avg.get('seguro')).toBe(10000);
  });

  it('ignora los gastos fuera de la ventana', () => {
    const avg = averageByCategory(
      [
        exp('1', '2026-12-01', 99900, 'a'),
        exp('2', '2026-08-31', 99900, 'a'),
        exp('3', '2026-10-05', 3000, 'a'),
      ],
      months,
    );
    expect(avg.get('a')).toBe(3000);
  });

  it('sin datos, vacío', () => {
    expect(averageByCategory([], months).size).toBe(0);
  });
});

describe('categoriesByUsage', () => {
  it('ordena por uso reciente e ignora los gastos generados por recurrentes', () => {
    const cats = [cat('a', 1), cat('b', 2), cat('c', 3)];
    const sorted = categoriesByUsage(
      cats,
      [
        exp('1', '2026-11-10', 1, 'c'),
        exp('2', '2026-11-11', 1, 'c'),
        exp('3', '2026-11-11', 1, 'b'),
        exp('4', '2026-11-01', 1, 'a', 'alquiler'),
        exp('5', '2026-11-01', 1, 'a', 'alquiler'),
        exp('6', '2026-11-01', 1, 'a', 'alquiler'),
        exp('7', '2025-01-01', 1, 'b'), // demasiado antiguo
        exp('8', '2025-01-01', 1, 'b'),
      ],
      '2026-11-12',
    );
    expect(sorted.map((c) => c.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('groupByDay', () => {
  it('agrupa por fecha descendente con totales', () => {
    const groups = groupByDay([
      exp('1', '2026-11-10', 100, 'a'),
      exp('2', '2026-11-11', 200, 'a'),
      exp('3', '2026-11-10', 300, 'a'),
    ]);
    expect(groups.map((g) => [g.date, g.total])).toEqual([
      ['2026-11-11', 200],
      ['2026-11-10', 400],
    ]);
  });
});

describe('savings', () => {
  it('calcula el ahorro y la tasa sobre los ingresos', () => {
    expect(savings([{ amount: 200000 }], [{ amount: 150000 }])).toEqual({
      income: 200000,
      spent: 150000,
      saved: 50000,
      rate: 0.25,
    });
  });

  it('sin ingresos no hay tasa', () => {
    expect(savings([], [{ amount: 100 }]).rate).toBeNull();
  });
});

const inc = (id: string, date: string, amount: number): Income => ({
  id,
  date,
  amount,
  categoryId: '',
  recurringId: '',
  note: '',
  createdAt: `${date}T09:00:00Z`,
  updatedAt: '',
  deleted: false,
});

describe('groupMovementsByDay', () => {
  it('mezcla gastos e ingresos por día, del más reciente al más antiguo', () => {
    const { days, total } = groupMovementsByDay(
      [exp('a', '2026-11-02', 500, 'x'), exp('b', '2026-11-01', 300, 'x')],
      [inc('n', '2026-11-01', 200000)],
    );
    expect(total).toBe(3);
    expect(days.map((d) => d.date)).toEqual(['2026-11-02', '2026-11-01']);
    expect(days[1]).toMatchObject({ spent: 300, earned: 200000 });
    expect(days[1]!.items.map((m) => m.kind)).toEqual(['expense', 'income']);
  });

  it('el límite corta la lista pero los totales del día son completos', () => {
    const { days, total } = groupMovementsByDay(
      [
        exp('a', '2026-11-02', 100, 'x'),
        exp('b', '2026-11-01', 200, 'x'),
        exp('c', '2026-11-01', 300, 'x'),
      ],
      [],
      2,
    );
    expect(total).toBe(3);
    expect(days).toHaveLength(2);
    expect(days[1]!.items).toHaveLength(1);
    expect(days[1]!.spent).toBe(500);
  });
});

describe('daysLeftInMonth', () => {
  it('cuenta hoy y devuelve null para meses pasados', () => {
    expect(daysLeftInMonth('2026-11', '2026-11-13')).toBe(18);
    expect(daysLeftInMonth('2026-11', '2026-11-30')).toBe(1);
    expect(daysLeftInMonth('2026-10', '2026-11-13')).toBeNull();
    expect(daysLeftInMonth('2026-12', '2026-11-13')).toBe(31);
  });
});

describe('groupMovementsByMonth', () => {
  it('agrupa por mes con lo gastado e ingresado de cada uno', () => {
    const months = groupMovementsByMonth(
      [
        exp('a', '2026-11-20', 500, 'x'),
        exp('b', '2026-11-02', 300, 'x'),
        exp('c', '2026-09-15', 100, 'x'),
      ],
      [inc('n', '2026-11-01', 200000)],
    );
    expect(months.map((m) => m.date)).toEqual(['2026-11', '2026-09']);
    expect(months[0]).toMatchObject({ spent: 800, earned: 200000 });
    expect(months[0]!.items.map((m) => m.item.id)).toEqual(['a', 'b', 'n']);
    expect(months[1]).toMatchObject({ spent: 100, earned: 0 });
  });
});
