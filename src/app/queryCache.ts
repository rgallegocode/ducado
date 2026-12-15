import { useLiveQuery } from 'dexie-react-hooks';
import type { FinanzasDB } from '../data/db';
import { onLocalChange } from '../data/repo';

/**
 * Último resultado de cada consulta, por base de datos, nombre y argumentos. Sin esto, cada vez que
 * una pantalla vuelve a montarse (cambiar de pestaña, volver de guardar un gasto) sus consultas
 * empiezan sin datos: se pinta vacía y se rellena cuando responde IndexedDB, entre 0,1 y 1 s
 * después en un móvil modesto. Con la memoria se pinta al instante con lo último conocido y, en
 * cuanto llega la respuesta actual (normalmente idéntica), se actualiza.
 */
const cache = new Map<string, unknown>();
const dbIds = new WeakMap<FinanzasDB, number>();
let lastDbId = 0;

function dbId(db: FinanzasDB): number {
  let id = dbIds.get(db);
  if (id === undefined) {
    id = ++lastDbId;
    dbIds.set(db, id);
  }
  return id;
}

/** Olvida todo (al cerrar sesión, salir de la demo o borrar los datos). */
export function clearQueryCache(): void {
  cache.clear();
}

// Tras un cambio tuyo (guardar un gasto, ajustar el saldo…) la memoria se descarta: así nunca
// ves una cifra vieja que cambia un instante después. Las pantallas abiertas no lo notan, porque
// sus consultas se actualizan solas; la memoria solo sirve a las que se vuelvan a montar.
onLocalChange(clearQueryCache);

/**
 * useLiveQuery con memoria. `args` debe contener todo lo que cambia el resultado (además de la
 * base de datos): con ellos se forma la clave. Si hay memoria de la clave nueva (p. ej. un mes ya
 * visitado) se usa esa, nunca el resultado de otra clave.
 */
export function useCachedQuery<T>(
  db: FinanzasDB,
  name: string,
  args: readonly unknown[],
  querier: () => Promise<T>,
): T | undefined {
  const key = `${dbId(db)}|${name}|${JSON.stringify(args)}`;
  const fresh = useLiveQuery(async () => ({ key, value: await querier() }), [key]);
  if (fresh?.key === key) {
    cache.set(key, fresh.value);
    return fresh.value;
  }
  if (cache.has(key)) return cache.get(key) as T;
  // Sin memoria de esta clave, lo mismo que hacía useLiveQuery: el resultado anterior hasta que
  // llegue el nuevo (si no, una tarjeta desaparecería un instante al cambiar su consulta).
  return fresh?.value;
}
