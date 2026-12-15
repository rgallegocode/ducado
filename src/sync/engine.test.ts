import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { FinanzasDB } from '../data/db';
import {
  addExpense,
  deleteExpense,
  saveHolding,
  saveInvestmentOp,
  updateExpense,
} from '../data/repo';
import type { Expense, Recurring } from '../domain/types';
import { FULL_PULL_INTERVAL_MS, SyncEngine } from './engine';
import { FakeSpreadsheetStore } from './fakeClient';
import { expensesSchema } from './sheetSchema';

let n = 0;
const dbs: FinanzasDB[] = [];
function device(
  store: FakeSpreadsheetStore,
  opts: {
    today?: string;
    offline?: () => boolean;
    account?: { id: string; email: string };
    now?: () => number;
  } = {},
) {
  const db = new FinanzasDB(`test-${++n}`, true);
  dbs.push(db);
  const engine = new SyncEngine(db, store.client(opts.account, { offline: opts.offline }), {
    today: () => opts.today ?? '2026-11-12',
    now: opts.now,
  });
  return { db, engine };
}

afterEach(async () => {
  for (const db of dbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

const live = async (db: FinanzasDB) => (await db.expenses.toArray()).filter((e) => !e.deleted);
const sheetExpenses = (store: FakeSpreadsheetStore) =>
  store
    .rows('expenses')
    .map((r) => expensesSchema.fromRow(r))
    .filter((e): e is Expense => !!e);
const tick = () => new Promise((r) => setTimeout(r, 5));

const alquiler: Recurring = {
  kind: 'expense',
  id: 'alquiler',
  name: 'Alquiler',
  amount: 75000,
  categoryId: 'vivienda',
  frequency: 'monthly',
  chargeDay: 1,
  interval: 1,
  endDate: '',
  startDate: '2026-01-01',
  generateFrom: '2026-08-01',
  active: true,
  updatedAt: '2026-08-01T10:00:00.000Z',
  deleted: false,
};

describe('SyncEngine', () => {
  it('primer dispositivo crea la hoja y sube categorías y gastos; el segundo la encuentra y descarga', async () => {
    const store = new FakeSpreadsheetStore();
    const a = device(store);
    await addExpense(a.db, { date: '2026-11-12', amount: 320, categoryId: 'cafes', note: 'Café' });
    await a.engine.sync();

    expect(store.spreadsheets.size).toBe(1);
    // 10 de gastos + 5 de ingresos.
    expect(store.rows('categories')).toHaveLength(15);
    expect(sheetExpenses(store).map((e) => e.amount)).toEqual([320]);
    expect(a.engine.getState()).toMatchObject({ status: 'synced', pending: 0 });

    const b = device(store);
    await b.engine.sync();
    expect(store.spreadsheets.size).toBe(1); // no crea otra hoja
    expect((await live(b.db)).map((e) => e.note)).toEqual(['Café']);
  });

  it('las ediciones y los borrados solo tocan la fila de ese id', async () => {
    const store = new FakeSpreadsheetStore();
    const a = device(store);
    const e1 = await addExpense(a.db, {
      date: '2026-11-10',
      amount: 100,
      categoryId: 'cafes',
      note: '1',
    });
    await addExpense(a.db, { date: '2026-11-11', amount: 200, categoryId: 'cafes', note: '2' });
    await a.engine.sync();
    store.calls = [];

    await tick();
    await updateExpense(a.db, { ...e1, amount: 150 });
    await a.engine.sync();
    expect(store.calls).not.toContain('append');
    expect(store.rows('expenses')).toHaveLength(2);
    expect(sheetExpenses(store).find((e) => e.id === e1.id)?.amount).toBe(150);

    await tick();
    await deleteExpense(a.db, (await a.db.expenses.get(e1.id))!);
    await a.engine.sync();
    expect(store.rows('expenses')).toHaveLength(2);
    expect(sheetExpenses(store).find((e) => e.id === e1.id)?.deleted).toBe(true);
  });

  it('sin conexión los cambios quedan pendientes y se suben al volver', async () => {
    const store = new FakeSpreadsheetStore();
    let offline = true;
    const a = device(store, { offline: () => offline });
    await addExpense(a.db, { date: '2026-11-12', amount: 999, categoryId: 'ocio', note: '' });
    await a.engine.sync();
    // El gasto y las 5 categorías de ingreso iniciales, que esperan a subir.
    expect(a.engine.getState()).toMatchObject({ status: 'offline', pending: 6 });
    offline = false;
    await a.engine.sync();
    expect(a.engine.getState()).toMatchObject({ status: 'synced', pending: 0 });
    expect(sheetExpenses(store)).toHaveLength(1);
  });

  it('reintentar un envío cuya respuesta se perdió no duplica filas', async () => {
    const store = new FakeSpreadsheetStore();
    const a = device(store);
    await a.engine.sync();
    await addExpense(a.db, { date: '2026-11-12', amount: 500, categoryId: 'ocio', note: '' });
    store.loseNextAppendResponse = true;
    await a.engine.sync();
    expect(a.engine.getState().status).toBe('offline');
    expect(a.engine.getState().pending).toBe(1);
    await a.engine.sync();
    expect(sheetExpenses(store)).toHaveLength(1);
    expect(a.engine.getState().pending).toBe(0);
  });

  it('conflicto: gana el último cambio entre dos dispositivos', async () => {
    const store = new FakeSpreadsheetStore();
    const a = device(store);
    const b = device(store);
    const e = await addExpense(a.db, {
      date: '2026-11-12',
      amount: 1000,
      categoryId: 'ocio',
      note: 'original',
    });
    await a.engine.sync();
    await b.engine.sync();

    // B edita primero, A borra después; ambos sin conexión todavía.
    await tick();
    await updateExpense(b.db, { ...(await b.db.expenses.get(e.id))!, note: 'editado en B' });
    await tick();
    await deleteExpense(a.db, (await a.db.expenses.get(e.id))!);

    await b.engine.sync();
    await a.engine.sync();
    await b.engine.sync();
    expect(await live(a.db)).toEqual([]);
    expect(await live(b.db)).toEqual([]);
    expect(sheetExpenses(store)[0]?.deleted).toBe(true);
  });

  it('una fila borrada a mano en la hoja desaparece también en local', async () => {
    const store = new FakeSpreadsheetStore();
    const a = device(store);
    await addExpense(a.db, { date: '2026-11-12', amount: 1000, categoryId: 'ocio', note: '' });
    await a.engine.sync();
    store.rows('expenses').splice(0, 1);
    await a.engine.sync();
    expect(await live(a.db)).toEqual([]);
  });

  describe('recurrentes', () => {
    it('meses sin abrir la app: genera todos los cobros pendientes una sola vez', async () => {
      const store = new FakeSpreadsheetStore();
      const a = device(store, { today: '2026-11-12' });
      await a.db.recurring.put(alquiler);
      await a.engine.sync();
      expect((await live(a.db)).map((e) => e.id).sort()).toEqual([
        'alquiler-2026-08',
        'alquiler-2026-09',
        'alquiler-2026-10',
        'alquiler-2026-11',
      ]);
      await a.engine.sync();
      expect(sheetExpenses(store)).toHaveLength(4);
    });

    it('dos dispositivos generan el mismo cobro sin conexión: queda una sola fila', async () => {
      const store = new FakeSpreadsheetStore();
      const a = device(store, { today: '2026-10-20' });
      await a.db.recurring.put(alquiler);
      await a.db.outbox.put({ id: 'recurring|alquiler', table: 'recurring', key: 'alquiler' });
      await a.engine.sync();
      const b = device(store, { today: '2026-10-20' });
      await b.engine.sync();

      // Noviembre: los dos abren la app a la vez y generan alquiler-2026-11 antes de ver la hoja.
      const a2 = {
        db: a.db,
        engine: new SyncEngine(a.db, store.client(), { today: () => '2026-11-12' }),
      };
      const b2 = {
        db: b.db,
        engine: new SyncEngine(b.db, store.client(), { today: () => '2026-11-12' }),
      };
      const { generateRecurringExpenses } = await import('../data/repo');
      await generateRecurringExpenses(a2.db, '2026-11-12');
      await generateRecurringExpenses(b2.db, '2026-11-12');
      await a2.engine.sync();
      await b2.engine.sync();
      await a2.engine.sync();

      const ids = sheetExpenses(store).map((e) => e.id);
      expect(ids.filter((id) => id === 'alquiler-2026-11')).toHaveLength(1);
      expect((await live(a.db)).length).toBe((await live(b.db)).length);
    });

    it('un cobro borrado en un dispositivo no reaparece al generarse en otro', async () => {
      const store = new FakeSpreadsheetStore();
      const a = device(store, { today: '2026-11-12' });
      await a.db.recurring.put(alquiler);
      await a.engine.sync();
      const b = device(store, { today: '2026-11-12' });
      await b.engine.sync();

      await tick();
      await deleteExpense(a.db, (await a.db.expenses.get('alquiler-2026-11'))!);
      await a.engine.sync();
      await b.engine.sync();
      expect((await live(b.db)).map((e) => e.id)).not.toContain('alquiler-2026-11');
      expect((await b.db.expenses.get('alquiler-2026-11'))?.deleted).toBe(true);
    });
  });

  it('si entra otra cuenta de Google en el dispositivo, no mezcla sus datos', async () => {
    const store = new FakeSpreadsheetStore();
    const db = new FinanzasDB(`test-${++n}`, true);
    dbs.push(db);
    await addExpense(db, { date: '2026-11-12', amount: 100, categoryId: 'ocio', note: 'de Ana' });
    await new SyncEngine(db, store.client({ id: 'ana', email: 'ana@x' })).sync();
    await new SyncEngine(db, store.client({ id: 'luis', email: 'luis@x' })).sync();
    expect(await live(db)).toEqual([]);
    const luisSheet = [...store.spreadsheets.keys()].find((k) => k.startsWith('luis'))!;
    expect(store.rows('expenses', luisSheet)).toEqual([]);
  });

  it('si la hoja se borró de Drive, la recrea con los datos locales', async () => {
    const store = new FakeSpreadsheetStore();
    const a = device(store);
    await addExpense(a.db, { date: '2026-11-12', amount: 100, categoryId: 'ocio', note: 'x' });
    await a.engine.sync();
    store.spreadsheets.clear();
    const again = new SyncEngine(a.db, store.client());
    await again.sync();
    expect(again.getState().status).toBe('synced');
    expect(sheetExpenses(store)).toHaveLength(1);
  });

  it('sincroniza inversiones y operaciones entre dispositivos', async () => {
    const store = new FakeSpreadsheetStore();
    const a = device(store);
    const h = await saveHolding(a.db, {
      isin: 'ie000zyrh0q7',
      name: 'iShares Dev World',
      color: '#2563eb',
    });
    await saveInvestmentOp(a.db, {
      holdingId: h.id,
      date: '2026-11-05',
      type: 'buy',
      amount: 15000,
      units: 11_941_573,
      note: '',
    });
    await a.engine.sync();
    expect(store.rows('holdings')).toHaveLength(1);
    expect(store.rows('investmentOps')).toHaveLength(1);

    const b = device(store);
    await b.engine.sync();
    expect((await b.db.holdings.toArray()).map((x) => x.isin)).toEqual(['IE000ZYRH0Q7']);
    expect((await b.db.investmentOps.toArray())[0]).toMatchObject({
      units: 11_941_573,
      amount: 15000,
    });
  });

  it('si la hoja no ha cambiado no la vuelve a descargar entera', async () => {
    const store = new FakeSpreadsheetStore();
    let clock = 0;
    const a = device(store, { now: () => clock });
    await addExpense(a.db, { date: '2026-11-12', amount: 100, categoryId: 'cafes', note: '' });
    await a.engine.sync(); // descarga y sube
    await a.engine.sync(); // descarga (hubo subida) y queda limpia
    store.calls = [];

    await a.engine.sync();
    expect(store.calls).toEqual(['revision']);

    // Otro dispositivo escribe: la versión cambia y se descarga.
    const b = device(store);
    await addExpense(b.db, { date: '2026-11-12', amount: 200, categoryId: 'cafes', note: 'B' });
    await b.engine.sync();
    store.calls = [];
    await a.engine.sync();
    expect(store.calls).toContain('read');
    expect((await live(a.db)).map((e) => e.note)).toContain('B');

    // Sin cambios, pero han pasado más de 15 minutos: descarga completa de seguridad.
    await a.engine.sync();
    store.calls = [];
    clock += FULL_PULL_INTERVAL_MS + 1;
    await a.engine.sync();
    expect(store.calls).toContain('read');
  });

  it('al volver a abrir la app con la hoja sin cambios no la descarga entera', async () => {
    const store = new FakeSpreadsheetStore();
    let clock = 0;
    const a = device(store, { now: () => clock });
    await addExpense(a.db, { date: '2026-11-12', amount: 100, categoryId: 'cafes', note: '' });
    await a.engine.sync(); // sube
    await a.engine.sync(); // descarga limpia

    // App cerrada y abierta de nuevo a los 5 minutos: motor nuevo sobre la misma base de datos.
    clock += 5 * 60 * 1000;
    store.calls = [];
    const reopened = new SyncEngine(a.db, store.client(), { now: () => clock });
    await reopened.sync();
    expect(reopened.getState().status).toBe('synced');
    expect(store.calls).toEqual(['account', 'prepare', 'revision']);

    // Otro dispositivo escribe mientras estaba cerrada: se descarga al abrir.
    const b = device(store);
    await addExpense(b.db, { date: '2026-11-12', amount: 200, categoryId: 'cafes', note: 'B' });
    await b.engine.sync();
    store.calls = [];
    const again = new SyncEngine(a.db, store.client(), { now: () => clock });
    await again.sync();
    expect(store.calls).toContain('read');
    expect((await live(a.db)).map((e) => e.note)).toContain('B');
  });

  it('al abrir la app pasados 15 minutos hace la descarga completa de seguridad', async () => {
    const store = new FakeSpreadsheetStore();
    let clock = 0;
    const a = device(store, { now: () => clock });
    await a.engine.sync();
    await a.engine.sync();
    clock += FULL_PULL_INTERVAL_MS + 1;
    store.calls = [];
    await new SyncEngine(a.db, store.client(), { now: () => clock }).sync();
    expect(store.calls).toContain('read');
  });

  it('con cambios locales pendientes nunca se salta la descarga', async () => {
    const store = new FakeSpreadsheetStore();
    const a = device(store, { now: () => 0 });
    await a.engine.sync();
    await a.engine.sync();
    await addExpense(a.db, { date: '2026-11-12', amount: 100, categoryId: 'cafes', note: '' });
    store.calls = [];
    await a.engine.sync();
    expect(store.calls).toEqual(expect.arrayContaining(['read', 'append']));
  });
});
