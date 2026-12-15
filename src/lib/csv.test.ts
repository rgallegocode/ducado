import { describe, expect, it } from 'vitest';
import type { Category, Expense } from '../domain/types';
import { expensesToCsv, incomesToCsv, investmentOpsToCsv, plainText } from './csv';

const labels = {
  date: 'fecha',
  amount: 'importe',
  category: 'categoría',
  note: 'nota',
  recurring: 'recurrente',
  yes: 'sí',
};
const cats: Category[] = [
  {
    id: 'c',
    name: 'Cafés',
    kind: 'expense',
    icon: 'coffee',
    color: '#000',
    order: 0,
    updatedAt: '',
    deleted: false,
  },
];
const e = (
  id: string,
  date: string,
  amount: number,
  note = '',
  recurringId = '',
  deleted = false,
): Expense => ({
  id,
  date,
  amount,
  categoryId: 'c',
  note,
  recurringId,
  createdAt: date,
  updatedAt: '',
  deleted,
});

describe('expensesToCsv', () => {
  it('formato español con ; y comillas cuando hace falta', () => {
    const csv = expensesToCsv(
      [
        e('2', '2026-11-12', 1200, 'con "Ana"; y Luis'),
        e('1', '2026-11-01', 250, '', 'r1'),
        e('3', '2026-11-02', 1, '', '', true),
      ],
      cats,
      labels,
      'es-ES',
    );
    expect(csv.split('\r\n')).toEqual([
      'fecha;importe;categoría;nota;recurrente',
      '01/11/2026;2,50;Cafés;;sí',
      '12/11/2026;12,00;Cafés;"con ""Ana""; y Luis";',
    ]);
  });

  it('formato inglés con comas', () => {
    expect(
      expensesToCsv([e('1', '2026-11-01', 123456)], cats, labels, 'en-GB').split('\r\n')[1],
    ).toBe('01/11/2026,1234.56,Cafés,,');
  });
});

describe('investmentOpsToCsv', () => {
  it('una fila por operación con producto, ISIN y participaciones con 6 decimales', () => {
    const csv = investmentOpsToCsv(
      [
        {
          id: 'o1',
          holdingId: 'h1',
          date: '2026-11-05',
          type: 'buy',
          amount: 15000,
          units: 11_941_573,
          note: '',
          createdAt: '2026-11-05T10:00:00.000Z',
          updatedAt: '',
          deleted: false,
        },
      ],
      [
        {
          id: 'h1',
          isin: 'IE000ZYRH0Q7',
          name: 'iShares Dev World',
          color: '',
          order: 0,
          updatedAt: '',
          deleted: false,
        },
      ],
      {
        date: 'fecha',
        product: 'producto',
        isin: 'isin',
        type: 'tipo',
        buy: 'compra',
        sell: 'venta',
        amount: 'importe',
        units: 'participaciones',
        note: 'nota',
      },
      'es-ES',
    );
    expect(csv.split('\r\n')).toEqual([
      'fecha;producto;isin;tipo;importe;participaciones;nota',
      '05/11/2026;iShares Dev World;IE000ZYRH0Q7;compra;150,00;11,941573;',
    ]);
  });
});

describe('incomesToCsv', () => {
  it('fecha, importe, nota y si es recurrente', () => {
    const base = { categoryId: '', createdAt: '', updatedAt: '', deleted: false };
    const csv = incomesToCsv(
      [
        { ...base, id: 'i1', date: '2026-11-01', amount: 215000, recurringId: 'n', note: 'Nómina' },
        { ...base, id: 'i2', date: '2026-11-03', amount: 4500, recurringId: '', note: 'Bizum' },
      ],
      { date: 'fecha', amount: 'importe', note: 'nota', recurring: 'recurrente', yes: 'sí' },
      'es-ES',
    );
    expect(csv).toBe(
      'fecha;importe;nota;recurrente\r\n01/11/2026;2150,00;Nómina;sí\r\n03/11/2026;45,00;Bizum;',
    );
  });
});

describe('inyección de fórmulas', () => {
  it('neutraliza el texto libre que una hoja de cálculo ejecutaría', () => {
    for (const bad of ['=HYPERLINK("http://x")', '+1', '-1+2', '@SUM(A1)', '\t=1', '\r=1']) {
      expect(plainText(bad)).toBe(`'${bad}`);
    }
    expect(plainText('Café = rico')).toBe('Café = rico');
    expect(plainText('')).toBe('');
  });

  it('en el CSV de gastos afecta a la nota pero no al importe negativo', () => {
    const csv = expensesToCsv([e('1', '2026-01-05', -1250, '=1+1')], cats, labels, 'es-ES');
    expect(csv.split('\r\n')[1]).toBe("05/01/2026;-12,50;Cafés;'=1+1;");
  });
});
