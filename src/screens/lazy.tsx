import { use, useEffect, type ComponentType } from 'react';

/**
 * Inicio, el formulario de gasto y la bienvenida van en el paquete principal: son lo primero que
 * se ve y lo más usado. El resto de pantallas se descarga aparte, así el arranque analiza y
 * ejecuta bastante menos JavaScript. Tras pintar Inicio se cargan todas en segundo plano para que
 * abrirlas por primera vez sea igual de inmediato.
 */
const loaders = {
  budget: () => import('./Budget'),
  categories: () => import('./Categories'),
  categoryExpenses: () => import('./CategoryExpenses'),
  details: () => import('./Details'),
  investments: () => import('./Investments'),
  privacy: () => import('./Privacy'),
  recurring: () => import('./Recurring'),
  settings: () => import('./Settings'),
};

const preloads: (() => Promise<unknown>)[] = [];

/** Promesa con el estado a la vista, como la entiende `use` de React. */
type Tracked<T> = Promise<T> & { status?: 'pending' | 'fulfilled' | 'rejected'; value?: T };

/**
 * Pantalla que se descarga aparte. A diferencia de React.lazy, si ya está descargada (por la
 * precarga) se pinta en el mismo instante: React.lazy suspende siempre en su primera pintada y
 * React retiene ~300 ms el contenido tras mostrar el hueco, lo que se notaba al cambiar de pestaña.
 * Para ello la promesa anota su estado (`status`/`value`): `use` lo lee y, si ya está resuelta,
 * devuelve la pantalla sin suspender.
 */
function lazyScreen<M, P extends object>(
  load: () => Promise<M>,
  pick: (m: M) => ComponentType<P>,
): ComponentType<P> {
  let pending: Tracked<ComponentType<P>> | null = null;
  const preload = (): Tracked<ComponentType<P>> => {
    if (pending) return pending;
    const promise: Tracked<ComponentType<P>> = load().then(pick);
    promise.status = 'pending';
    promise.then(
      (screen) => {
        promise.status = 'fulfilled';
        promise.value = screen;
      },
      () => {
        promise.status = 'rejected';
        pending = null; // sin conexión y sin caché: se reintenta en la próxima visita
      },
    );
    return (pending = promise);
  };
  preloads.push(() => preload().catch(() => undefined));
  return function LazyScreen(props: P) {
    const Screen = use(preload() as Promise<ComponentType<P>>);
    return <Screen {...props} />;
  };
}

export const Budget = lazyScreen(loaders.budget, (m) => m.Budget);
export const Categories = lazyScreen(loaders.categories, (m) => m.Categories);
export const CategoryExpenses = lazyScreen(loaders.categoryExpenses, (m) => m.CategoryExpenses);
export const Details = lazyScreen(loaders.details, (m) => m.Details);
export const Investments = lazyScreen(loaders.investments, (m) => m.Investments);
export const HoldingDetail = lazyScreen(loaders.investments, (m) => m.HoldingDetail);
export const Privacy = lazyScreen(loaders.privacy, (m) => m.Privacy);
export const Recurring = lazyScreen(loaders.recurring, (m) => m.Recurring);
export const Settings = lazyScreen(loaders.settings, (m) => m.Settings);

/** Descarga todas las pantallas que van aparte (también la usan los tests de interfaz). */
export function preloadScreens(): Promise<unknown> {
  return Promise.all(preloads.map((preload) => preload()));
}

export function usePrefetchScreens(enabled: boolean) {
  useEffect(() => {
    // En los tests cada import compila módulos al vuelo: precargarlo todo solo los ralentiza.
    if (!enabled || import.meta.env.MODE === 'test') return;
    const run = () => void preloadScreens();
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(run, { timeout: 2000 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(run, 1000);
    return () => window.clearTimeout(handle);
  }, [enabled]);
}
