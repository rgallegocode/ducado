import { useCallback, useState, useSyncExternalStore } from 'react';

/**
 * Router mínimo sobre la History API, relativo a la base de Vite (p. ej. /ducado/).
 * GitHub Pages sirve 404.html (copia de index.html) para cualquier ruta, así que las URLs
 * profundas funcionan al recargar.
 *
 * Cada entrada del historial lleva en `history.state` una clave (`key`) y su posición (`idx`).
 * Con la clave guardamos el scroll de cada pantalla para devolverte al mismo punto al volver
 * atrás: el navegador no puede hacerlo solo porque los datos llegan de IndexedDB después de
 * pintar la pantalla, cuando la página aún es corta.
 */
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const SCROLL_STORE = 'finanzas.scroll';

interface EntryState {
  key: string;
  idx: number;
  [extra: string]: unknown;
}

function currentPath(): string {
  const path = window.location.pathname;
  const rel = path.startsWith(BASE) ? path.slice(BASE.length) : path;
  return (rel || '/').replace(/\/+$/, '') || '/';
}

const newKey = () => Math.random().toString(36).slice(2, 10);
const entry = (): EntryState | null => {
  const s = history.state as Partial<EntryState> | null;
  return s && typeof s.key === 'string' ? (s as EntryState) : null;
};

// ---- Posiciones de scroll por entrada ----

const positions: Record<string, number> = (() => {
  try {
    return JSON.parse(sessionStorage.getItem(SCROLL_STORE) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
})();

function persistPositions() {
  try {
    sessionStorage.setItem(SCROLL_STORE, JSON.stringify(positions));
  } catch {
    /* sin almacenamiento: el scroll se recuerda solo mientras la página siga abierta */
  }
}

let restoring = false;
let saveQueued = false;

function saveScroll() {
  const e = entry();
  if (!e || restoring) return;
  positions[e.key] = window.scrollY;
}

/** Lleva el scroll a `y` en cuanto la página sea lo bastante alta (máx. ~1,5 s). */
function restoreScroll(y: number) {
  if (y <= 0) {
    window.scrollTo(0, 0);
    return;
  }
  restoring = true;
  const start = performance.now();
  const cancel = () => {
    restoring = false;
  };
  window.addEventListener('touchstart', cancel, { once: true, passive: true });
  window.addEventListener('wheel', cancel, { once: true, passive: true });
  const step = () => {
    if (!restoring) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, Math.min(y, max));
    if (max >= y || performance.now() - start > 1500) {
      restoring = false;
      window.removeEventListener('touchstart', cancel);
      window.removeEventListener('wheel', cancel);
      return;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

if (typeof window !== 'undefined') {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  // La primera entrada (la que abre la app) también necesita clave.
  if (!entry()) history.replaceState({ ...(history.state ?? {}), key: newKey(), idx: 0 }, '');
  window.addEventListener(
    'scroll',
    () => {
      if (saveQueued) return;
      saveQueued = true;
      requestAnimationFrame(() => {
        saveQueued = false;
        saveScroll();
      });
    },
    { passive: true },
  );
  window.addEventListener('pagehide', persistPositions);
  window.addEventListener('popstate', () => {
    notify();
    const e = entry();
    restoreScroll(e ? (positions[e.key] ?? 0) : 0);
  });
}

export function navigate(to: string, { replace = false } = {}): void {
  // Tocar la pestaña en la que ya estás te sube arriba en vez de apilar otra entrada.
  if (!replace && to === currentPath()) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  saveScroll();
  persistPositions();
  const url = `${BASE}${to}`;
  const idx = entry()?.idx ?? 0;
  if (replace) history.replaceState({ key: newKey(), idx }, '', url);
  else history.pushState({ key: newKey(), idx: idx + 1 }, '', url);
  restoring = false;
  window.scrollTo(0, 0);
  notify();
}

/** Vuelve a la pantalla anterior (con su scroll) o, si se entró directamente aquí, a `fallback`. */
export function back(fallback = '/'): void {
  if ((entry()?.idx ?? 0) > 0) history.back();
  else navigate(fallback, { replace: true });
}

export function usePath(): string {
  return useSyncExternalStore((fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, currentPath);
}

/**
 * Estado ligado a la entrada actual del historial: sobrevive a ir y volver atrás
 * (p. ej. cuántas páginas de gastos tenías cargadas), pero empieza de cero en una visita nueva.
 */
export function useHistoryState<T>(name: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const saved = entry()?.[name];
    return saved === undefined ? initial : (saved as T);
  });
  const set = useCallback(
    (v: T) => {
      history.replaceState({ ...(history.state ?? {}), [name]: v }, '');
      setValue(v);
    },
    [name],
  );
  return [value, set];
}

export const href = (to: string) => `${BASE}${to}`;

export const ROUTES = {
  home: '/',
  add: '/nuevo',
  edit: (id: string) => `/gasto/${id}`,
  editIncome: (id: string) => `/ingreso/${id}`,
  category: (id: string) => `/categoria/${encodeURIComponent(id)}`,
  details: '/detalles',
  budget: '/presupuesto',
  recurring: '/recurrentes',
  investments: '/inversiones',
  holding: (id: string) => `/inversiones/${id}`,
  settings: '/ajustes',
  categories: '/ajustes/categorias',
  privacy: '/privacidad',
} as const;
