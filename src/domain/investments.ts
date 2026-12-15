import type { PriceQuote } from '../lib/prices';
import type { Cents, Holding, ISODate, InvestmentOp, MicroUnits } from './types';

/** 1 participación = 1.000.000 millonésimas. */
export const UNIT_SCALE = 1_000_000;

/** Céntimos que valen `units` participaciones a `price` euros cada una. */
export function valueOf(units: MicroUnits, price: number): Cents {
  return Math.round((units / UNIT_SCALE) * price * 100);
}

const byDate = (a: InvestmentOp, b: InvestmentOp) =>
  a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);

export interface PositionTotals {
  units: MicroUnits;
  /** Coste de las participaciones que aún tienes (método de coste medio). */
  costBasis: Cents;
  /** Ganancia ya materializada con las ventas. */
  realized: Cents;
}

/**
 * Recorre las operaciones en orden. En cada venta sale una parte proporcional del coste
 * (coste medio ponderado), así la ganancia pendiente no se distorsiona al vender una parte.
 */
export function positionTotals(ops: InvestmentOp[]): PositionTotals {
  let units = 0;
  let cost = 0;
  let realized = 0;
  for (const op of [...ops].sort(byDate)) {
    if (op.type === 'buy') {
      units += op.units;
      cost += op.amount;
    } else {
      const sold = Math.min(op.units, units);
      const costOut = units > 0 ? Math.round((cost * sold) / units) : 0;
      realized += op.amount - costOut;
      units -= sold;
      cost -= costOut;
      if (units <= 0) {
        units = 0;
        cost = 0;
      }
    }
  }
  return { units, costBasis: cost, realized };
}

export type PriceSource = 'market' | 'lastOperation' | 'none';

export interface Position extends PositionTotals {
  holding: Holding;
  price: number | null;
  priceDate: ISODate | null;
  priceSource: PriceSource;
  /** Valor actual; null si no hay ningún precio. */
  value: Cents | null;
  /** Ganancia no materializada (valor − coste). */
  gain: Cents | null;
  gainRatio: number | null;
  /** Variación desde el cierre anterior. */
  dayChange: Cents | null;
}

/** Último precio conocido: el del mercado o, si no hay, el implícito en la última operación. */
function priceFor(
  ops: InvestmentOp[],
  quote: PriceQuote | undefined,
): { price: number | null; date: ISODate | null; source: PriceSource } {
  const lastOp = [...ops]
    .sort(byDate)
    .filter((o) => o.units > 0)
    .pop();
  if (quote && (!lastOp || quote.date >= lastOp.date))
    return { price: quote.price, date: quote.date, source: 'market' };
  if (lastOp)
    return {
      price: lastOp.amount / 100 / (lastOp.units / UNIT_SCALE),
      date: lastOp.date,
      source: 'lastOperation',
    };
  if (quote) return { price: quote.price, date: quote.date, source: 'market' };
  return { price: null, date: null, source: 'none' };
}

export function position(
  holding: Holding,
  ops: InvestmentOp[],
  quote: PriceQuote | undefined,
): Position {
  const totals = positionTotals(ops);
  const { price, date, source } = priceFor(ops, quote);
  const value = price === null ? null : valueOf(totals.units, price);
  const gain = value === null ? null : value - totals.costBasis;
  const dayChange =
    source === 'market' && quote?.prevPrice
      ? valueOf(totals.units, quote.price) - valueOf(totals.units, quote.prevPrice)
      : null;
  return {
    holding,
    ...totals,
    price,
    priceDate: date,
    priceSource: source,
    value,
    gain,
    gainRatio: gain !== null && totals.costBasis > 0 ? gain / totals.costBasis : null,
    dayChange,
  };
}

export interface PortfolioSummary {
  value: Cents;
  costBasis: Cents;
  gain: Cents;
  gainRatio: number | null;
  realized: Cents;
  dayChange: Cents | null;
  /** Rentabilidad anualizada (TIR); null si hay menos de un año de historia o no se puede calcular. */
  annualReturn: number | null;
}

export function portfolioSummary(
  positions: Position[],
  ops: InvestmentOp[],
  today: ISODate,
): PortfolioSummary {
  const value = positions.reduce((s, p) => s + (p.value ?? 0), 0);
  const costBasis = positions.reduce((s, p) => s + p.costBasis, 0);
  const changes = positions.filter((p) => p.dayChange !== null && p.units > 0);
  const gain = value - costBasis;

  const sorted = [...ops].sort(byDate);
  const first = sorted[0]?.date;
  let annualReturn: number | null = null;
  if (first && daysBetween(first, today) >= 365 && value > 0) {
    annualReturn = xirr([
      ...sorted.map((o) => ({ date: o.date, amount: o.type === 'buy' ? -o.amount : o.amount })),
      { date: today, amount: value },
    ]);
  }

  return {
    value,
    costBasis,
    gain,
    gainRatio: costBasis > 0 ? gain / costBasis : null,
    realized: positions.reduce((s, p) => s + p.realized, 0),
    dayChange: changes.length ? changes.reduce((s, p) => s + (p.dayChange ?? 0), 0) : null,
    annualReturn,
  };
}

const DAY_MS = 86_400_000;
export function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/**
 * TIR con fechas (como XIRR de Excel): la rentabilidad anual que hace que el valor actual de
 * todos los flujos sea 0. Aportaciones en negativo, retiradas y valor final en positivo.
 * Se resuelve por bisección, que siempre converge si hay cambio de signo.
 */
export function xirr(flows: { date: ISODate; amount: number }[]): number | null {
  if (flows.length < 2) return null;
  const t0 = flows[0]!.date;
  // Los años de cada flujo se calculan una vez, no en cada una de las (hasta 200) iteraciones.
  const years = flows.map((f) => daysBetween(t0, f.date) / 365);
  const npv = (rate: number) =>
    flows.reduce((s, f, i) => s + f.amount / Math.pow(1 + rate, years[i]!), 0);
  let lo = -0.9999;
  let hi = 10;
  let fLo = npv(lo);
  if (!Number.isFinite(fLo) || Math.sign(fLo) === Math.sign(npv(hi))) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-7) return mid;
    if (Math.sign(fMid) === Math.sign(fLo)) {
      lo = mid;
      fLo = fMid;
    } else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Un precio de mercado con más de 4 días naturales (fin de semana + festivo) está desactualizado. */
export function isStale(priceDate: ISODate | null, today: ISODate): boolean {
  return priceDate !== null && daysBetween(priceDate, today) > 4;
}
