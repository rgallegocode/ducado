import type { Table } from 'dexie';
import { dedupeRemote, mergeRecords, type RemoteRow } from '../domain/merge';
import type { Syncable } from '../domain/types';
import type { FinanzasDB } from '../data/db';
import { generateRecurringExpenses } from '../data/repo';
import { ApiError, AuthError, NetworkError, type SheetsClient } from './client';
import { AuthRequiredError } from './auth';
import { t } from '../app/config';
import { type Cell, SCHEMAS, SCHEMA_VERSION, type TableName, TABLES } from './sheetSchema';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'needsAuth' | 'error';

export interface SyncState {
  status: SyncStatus;
  pending: number;
  lastSyncAt: string | null;
  error: string | null;
}

const META = {
  spreadsheetId: 'spreadsheetId',
  accountId: 'accountId',
  accountEmail: 'accountEmail',
  /** Última descarga completa sin subidas posteriores: así sobrevive a cerrar y abrir la app. */
  clean: 'syncClean',
} as const;

interface CleanState {
  spreadsheetId: string;
  revision: string;
  at: number;
}

/** La hoja ya no existe o no es accesible con esta cuenta (borrada en Drive, otra cuenta). */
const isGone = (err: unknown) =>
  err instanceof ApiError && (err.status === 404 || err.status === 403);

/** Qué hay que escribir en la hoja para subir los cambios pendientes de una tabla. Función pura. */
export function planPush(
  table: TableName,
  records: Syncable[],
  rowIndex: ReadonlyMap<string, number>,
): { updates: { table: TableName; row: number; values: Cell[] }[]; appends: Syncable[] } {
  const schema = SCHEMAS[table];
  const updates: { table: TableName; row: number; values: Cell[] }[] = [];
  const appends: Syncable[] = [];
  for (const r of records) {
    const row = rowIndex.get(r.id);
    if (row !== undefined) updates.push({ table, row, values: schema.toRow(r) });
    else appends.push(r);
  }
  return { updates, appends };
}

/** Aunque la hoja no haya cambiado, se descarga entera al menos cada 15 minutos por seguridad. */
export const FULL_PULL_INTERVAL_MS = 15 * 60 * 1000;

export interface SyncEngineOptions {
  isOnline?: () => boolean;
  now?: () => number;
  today?: () => string;
  onAuthError?: () => void;
  onAccount?: (email: string) => void;
}

/**
 * Sincroniza IndexedDB con la Google Sheet del usuario:
 *   1. Localiza (o crea) la hoja y comprueba sus pestañas.
 *   2. Descarga todas las tablas, quita duplicados y fusiona por id ("gana el último cambio").
 *   3. Genera los cobros recurrentes que falten.
 *   4. Sube la cola de pendientes: filas nuevas con append, cambios sobre su fila exacta.
 * Nunca reescribe la hoja entera. Es seguro reintentar en cualquier punto: los ids son estables.
 */
export class SyncEngine {
  private state: SyncState = { status: 'idle', pending: 0, lastSyncAt: null, error: null };
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again = false;
  private prepared = false;
  /** Versión de la hoja justo antes de la última descarga completa sin subidas posteriores. */
  private cleanRevision: string | null = null;
  private lastFullPullAt = 0;
  private cleanLoaded = false;

  constructor(
    private readonly db: FinanzasDB,
    private readonly client: SheetsClient,
    private readonly options: SyncEngineOptions = {},
  ) {}

  // ---- Estado observable (para useSyncExternalStore) ----

  getState = (): SyncState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private setState(patch: Partial<SyncState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  async refreshPending(): Promise<void> {
    const pending = await this.db.outbox.count();
    if (pending !== this.state.pending) this.setState({ pending });
  }

  async spreadsheetId(): Promise<string | null> {
    return ((await this.db.meta.get(META.spreadsheetId))?.value as string | undefined) ?? null;
  }

  // ---- Ciclo de sincronización ----

  /** Lanza una sincronización; si ya hay una en curso, se repite al terminar. */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.runOnce();
        } while (this.again);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async runOnce(): Promise<void> {
    await this.refreshPending();
    if (this.options.isOnline && !this.options.isOnline()) {
      this.setState({ status: 'offline' });
      return;
    }
    this.setState({ status: 'syncing', error: null });
    try {
      const { id, revision: known } = await this.ensureSpreadsheet();
      await this.loadClean(id);
      // La versión se lee ANTES de descargar: si alguien escribe durante la descarga, la
      // versión cambia y la próxima vez se vuelve a descargar.
      const revision = known ?? (await this.client.revision(id));
      if (!(await this.canSkip(revision))) {
        const rowIndex = await this.pull(id);
        await generateRecurringExpenses(this.db, this.options.today?.());
        const pushed = await this.push(id, rowIndex);
        // Si hemos subido algo, la versión ya no es la leída: la próxima vez se descarga.
        await this.markClean(id, pushed ? null : revision);
      }
      await this.refreshPending();
      this.setState({ status: 'synced', lastSyncAt: new Date().toISOString() });
    } catch (err) {
      await this.refreshPending();
      if (err instanceof NetworkError) this.setState({ status: 'offline' });
      else if (err instanceof AuthError || err instanceof AuthRequiredError) {
        this.options.onAuthError?.();
        this.setState({ status: 'needsAuth' });
      } else {
        console.error('[sync]', err);
        this.setState({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  /**
   * Evita descargar todas las pestañas si no hay nada que subir y la hoja no ha cambiado desde la
   * última descarga: basta una petición de unos bytes a Drive en vez de leer todo el historial.
   */
  private async canSkip(revision: string): Promise<boolean> {
    if (this.cleanRevision === null) return false;
    if (this.now() - this.lastFullPullAt > FULL_PULL_INTERVAL_MS) return false;
    if ((await this.db.outbox.count()) > 0) return false;
    return revision === this.cleanRevision;
  }

  /** Recupera, una vez por arranque, la última descarga limpia guardada (si es de esta hoja). */
  private async loadClean(id: string): Promise<void> {
    if (this.cleanLoaded) return;
    this.cleanLoaded = true;
    const saved = (await this.db.meta.get(META.clean))?.value as CleanState | undefined;
    if (saved?.spreadsheetId === id && this.cleanRevision === null) {
      this.cleanRevision = saved.revision;
      this.lastFullPullAt = saved.at;
    }
  }

  private async markClean(id: string, revision: string | null): Promise<void> {
    this.lastFullPullAt = this.now();
    this.cleanRevision = revision;
    if (revision === null) await this.db.meta.delete(META.clean);
    else {
      const value: CleanState = { spreadsheetId: id, revision, at: this.lastFullPullAt };
      await this.db.meta.put({ key: META.clean, value });
    }
  }

  /**
   * Comprueba la cuenta, localiza o crea la hoja y la deja lista. Devuelve su id y, si ya la ha
   * leído, la versión actual de la hoja.
   *
   * Al arrancar con la hoja ya conocida, la cuenta, las pestañas y la versión se piden a la vez:
   * una sola espera de red en vez de tres seguidas. Son lecturas (prepare solo escribe si faltan
   * pestañas) y con el token de otra cuenta la hoja no es accesible, así que nada se mezcla.
   */
  private async ensureSpreadsheet(): Promise<{ id: string; revision: string | null }> {
    let id = await this.spreadsheetId();
    if (this.prepared && id) return { id, revision: null };

    const [account, prepared, revision] = await Promise.allSettled([
      this.client.account(),
      id ? this.client.prepare(id) : null,
      id ? this.client.revision(id) : null,
    ]);
    if (account.status === 'rejected') throw account.reason;
    const switched = await this.checkAccount(account.value);

    if (id && !switched) {
      if (prepared.status === 'fulfilled' && revision.status === 'fulfilled') {
        this.checkSchema(prepared.value!);
        return { id, revision: revision.value };
      }
      const err =
        prepared.status === 'rejected'
          ? prepared.reason
          : (revision as PromiseRejectedResult).reason;
      if (!isGone(err)) throw err;
      // La hoja ya no existe (se borró en Drive): buscamos otra o la recreamos con los datos locales.
      await this.db.meta.delete(META.spreadsheetId);
    }

    id = await this.locateOrCreate();
    let version: number;
    try {
      version = await this.client.prepare(id);
    } catch (err) {
      if (!isGone(err)) throw err;
      await this.db.meta.delete(META.spreadsheetId);
      id = await this.locateOrCreate();
      version = await this.client.prepare(id);
    }
    this.checkSchema(version);
    return { id, revision: null };
  }

  /** Guarda la cuenta. Devuelve true si es otra distinta de la anterior (y borra sus datos locales). */
  private async checkAccount(account: { id: string; email: string }): Promise<boolean> {
    const previous = (await this.db.meta.get(META.accountId))?.value;
    const switched = !!previous && previous !== account.id;
    // Otra cuenta de Google en este dispositivo: sus datos no deben mezclarse con los nuevos.
    if (switched) await this.resetLocalData();
    await this.db.meta.bulkPut([
      { key: META.accountId, value: account.id },
      { key: META.accountEmail, value: account.email },
    ]);
    this.options.onAccount?.(account.email);
    return switched;
  }

  private checkSchema(version: number): void {
    if (version > SCHEMA_VERSION) throw new Error(t('sync.newerSchema'));
    this.prepared = true;
  }

  private async locateOrCreate(): Promise<string> {
    let id = await this.client.findSpreadsheet();
    if (!id) {
      id = await this.client.createSpreadsheet();
      // Hoja nueva y vacía: todo lo que haya en local debe subir.
      await this.enqueueEverything();
    }
    await this.db.meta.put({ key: META.spreadsheetId, value: id });
    return id;
  }

  private async enqueueEverything(): Promise<void> {
    await this.db.transaction(
      'rw',
      [...TABLES.map((t) => this.db.table(t)), this.db.outbox],
      async () => {
        for (const table of TABLES) {
          const keys = (await this.db.table(table).toCollection().primaryKeys()) as string[];
          await this.db.outbox.bulkPut(keys.map((key) => ({ id: `${table}|${key}`, table, key })));
        }
      },
    );
  }

  private async resetLocalData(): Promise<void> {
    await this.db.transaction(
      'rw',
      [...TABLES.map((t) => this.db.table(t)), this.db.outbox, this.db.meta],
      async () => {
        for (const t of TABLES) await this.db.table(t).clear();
        await this.db.outbox.clear();
        await this.db.meta.clear();
      },
    );
    this.cleanRevision = null;
  }

  /** Descarga y fusiona. Devuelve, por tabla, el número de fila de cada id en la hoja. */
  private async pull(id: string): Promise<Map<TableName, Map<string, number>>> {
    const raw = await this.client.readTables(id, TABLES);
    const index = new Map<TableName, Map<string, number>>();
    const toClear: { table: TableName; row: number }[] = [];

    for (const table of TABLES) {
      const schema = SCHEMAS[table];
      const rows: RemoteRow<Syncable>[] = [];
      (raw[table] ?? []).forEach((cells, i) => {
        const record = schema.fromRow(cells) as Syncable | null;
        if (record) rows.push({ row: i + 2, record });
      });
      const { winners, duplicateRows } = dedupeRemote(rows);
      toClear.push(...duplicateRows.map((row) => ({ table, row })));
      index.set(table, new Map([...winners].map(([key, r]) => [key, r.row])));
      const remote = new Map([...winners].map(([key, r]) => [key, r.record]));

      const tbl = this.db.table(table) as Table<Syncable, string>;
      await this.db.transaction('rw', [tbl, this.db.outbox], async () => {
        const local = await tbl.toArray();
        const pendingKeys = (await this.db.outbox.where('table').equals(table).toArray()).map(
          (o) => o.key,
        );
        const result = mergeRecords(local, remote, new Set(pendingKeys));
        if (result.put.length) await tbl.bulkPut(result.put);
        if (result.remove.length) await tbl.bulkDelete(result.remove);
        if (result.clearPending.length)
          await this.db.outbox.bulkDelete(result.clearPending.map((k) => `${table}|${k}`));
        if (result.enqueue.length)
          await this.db.outbox.bulkPut(
            result.enqueue.map((key) => ({ id: `${table}|${key}`, table, key })),
          );
      });
    }

    await this.client.clearRows(id, toClear);
    return index;
  }

  /** Sube la cola de pendientes. Devuelve si se escribió algo en la hoja. */
  private async push(id: string, index: Map<TableName, Map<string, number>>): Promise<boolean> {
    const entries = await this.db.outbox.toArray();
    if (entries.length === 0) return false;

    const sent: { table: TableName; record: Syncable }[] = [];
    const allUpdates: { table: TableName; row: number; values: Cell[] }[] = [];

    for (const table of TABLES) {
      const keys = entries.filter((e) => e.table === table).map((e) => e.key);
      if (keys.length === 0) continue;
      const records = (await this.db.table(table).bulkGet(keys)).filter((r): r is Syncable => !!r);
      // Entradas huérfanas (la fila ya no existe en local): se descartan.
      const missing = keys.filter((k) => !records.some((r) => r.id === k));
      if (missing.length) await this.db.outbox.bulkDelete(missing.map((k) => `${table}|${k}`));

      const rowIndex = index.get(table) ?? new Map<string, number>();
      const { updates, appends } = planPush(table, records, rowIndex);
      allUpdates.push(...updates);
      if (appends.length > 0) {
        const first = await this.client.appendRows(
          id,
          table,
          appends.map((r) => SCHEMAS[table].toRow(r)),
        );
        appends.forEach((r, i) => rowIndex.set(r.id, first + i));
      }
      sent.push(...records.map((record) => ({ table, record })));
    }

    await this.client.updateRows(id, allUpdates);

    // Solo se limpia de la cola lo que no ha vuelto a cambiar mientras subíamos.
    await this.db.transaction(
      'rw',
      [...TABLES.map((t) => this.db.table(t)), this.db.outbox],
      async () => {
        for (const { table, record } of sent) {
          const current = (await this.db.table(table).get(record.id)) as Syncable | undefined;
          if (!current || current.updatedAt === record.updatedAt)
            await this.db.outbox.delete(`${table}|${record.id}`);
        }
      },
    );
    return true;
  }

  /** Para el botón "Volver a conectar": tras obtener un token nuevo, reintentar. */
  reset(): void {
    this.prepared = false;
    this.cleanRevision = null;
  }
}
