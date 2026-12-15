import type { Category, Expense, Holding, Income, InvestmentOp } from '../domain/types';
import { decimalSeparator, formatDate } from './format';

export interface CsvLabels {
  date: string;
  amount: string;
  category: string;
  note: string;
  recurring: string;
  yes: string;
}

function escape(value: string, sep: string): string {
  return /["\n\r]/.test(value) || value.includes(sep) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Texto libre (notas, nombres): si empieza por = + - @, tabulador o retorno de carro, Excel y
 * LibreOffice lo ejecutarían como fórmula al abrir el CSV (inyección de fórmulas, CWE-1236). Un
 * apóstrofo delante hace que se muestre como texto. Los importes y fechas los generamos nosotros y
 * no pasan por aquí: un importe negativo debe seguir siendo un número.
 */
export function plainText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** Separador y formato numérico según el idioma: con decimal "," se separa con ";". */
function csvFormat(locale: string) {
  const sep = decimalSeparator(locale) === ',' ? ';' : ',';
  const number = (n: number, decimals: number) =>
    new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      useGrouping: false,
    }).format(n);
  const join = (rows: string[][]) =>
    rows.map((r) => r.map((v) => escape(v, sep)).join(sep)).join('\r\n');
  return { sep, number, join };
}

/**
 * CSV de gastos listo para abrir en Excel/LibreOffice con la configuración regional del usuario:
 * si el decimal es "," (español) se separa con ";" y las fechas van en dd/mm/aaaa.
 */
export function expensesToCsv(
  expenses: Expense[],
  categories: Category[],
  labels: CsvLabels,
  locale: string,
): string {
  const sep = decimalSeparator(locale) === ',' ? ';' : ',';
  const amountFormat = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  });
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const rows = [...expenses]
    .filter((e) => !e.deleted)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
    .map((e) => [
      formatDate(e.date, locale),
      amountFormat.format(e.amount / 100),
      plainText(names.get(e.categoryId) ?? ''),
      plainText(e.note),
      e.recurringId ? labels.yes : '',
    ]);
  const header = [labels.date, labels.amount, labels.category, labels.note, labels.recurring];
  return [header, ...rows].map((r) => r.map((v) => escape(v, sep)).join(sep)).join('\r\n');
}

const byDate = <T extends { date: string; createdAt: string }>(a: T, b: T) =>
  a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);

/** CSV de ingresos: fecha, importe, nota y si lo generó un recurrente (la nómina). */
export function incomesToCsv(
  incomes: Income[],
  labels: Pick<CsvLabels, 'date' | 'amount' | 'note' | 'recurring' | 'yes'>,
  locale: string,
): string {
  const { number, join } = csvFormat(locale);
  const rows = incomes
    .filter((i) => !i.deleted)
    .sort(byDate)
    .map((i) => [
      formatDate(i.date, locale),
      number(i.amount / 100, 2),
      plainText(i.note),
      i.recurringId ? labels.yes : '',
    ]);
  return join([[labels.date, labels.amount, labels.note, labels.recurring], ...rows]);
}

export interface InvestmentCsvLabels {
  date: string;
  product: string;
  isin: string;
  type: string;
  buy: string;
  sell: string;
  amount: string;
  units: string;
  note: string;
}

/** CSV de operaciones de inversión, una fila por compra o venta. */
export function investmentOpsToCsv(
  ops: InvestmentOp[],
  holdings: Holding[],
  labels: InvestmentCsvLabels,
  locale: string,
): string {
  const { number, join } = csvFormat(locale);
  const byId = new Map(holdings.map((h) => [h.id, h]));
  const rows = ops
    .filter((o) => !o.deleted)
    .sort(byDate)
    .map((o) => [
      formatDate(o.date, locale),
      plainText(byId.get(o.holdingId)?.name ?? ''),
      plainText(byId.get(o.holdingId)?.isin ?? ''),
      o.type === 'buy' ? labels.buy : labels.sell,
      number(o.amount / 100, 2),
      number(o.units / 1_000_000, 6),
      plainText(o.note),
    ]);
  const header = [
    labels.date,
    labels.product,
    labels.isin,
    labels.type,
    labels.amount,
    labels.units,
    labels.note,
  ];
  return join([header, ...rows]);
}
