import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { FinanzasDB, DB_NAMES } from '../data/db';
import { refreshPrices } from '../data/prices';
import { generateRecurringExpenses, onLocalChange } from '../data/repo';
import { saveLanguage, type Language } from '../i18n/language';
import * as auth from '../sync/auth';
import { SyncEngine } from '../sync/engine';
import { createGoogleClient } from '../sync/googleClient';
import { clearQueryCache } from './queryCache';

export type Mode = 'demo' | 'account';

const MODE_KEY = 'finanzas.mode';

interface SessionValue {
  mode: Mode | null;
  db: FinanzasDB | null;
  engine: SyncEngine | null;
  startDemo(): Promise<void>;
  /** Debe llamarse directamente desde un clic (abre el popup de Google). */
  signIn(): Promise<void>;
  reconnect(): Promise<void>;
  signOut(): void;
  wipeLocalData(): Promise<void>;
  /** Guarda el idioma y recarga la app. En la demo, antes la vuelve a crear en ese idioma. */
  changeLanguage(lang: Language): Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession fuera de SessionProvider');
  return s;
}

/** Para pantallas que solo se muestran con sesión iniciada. */
export function useDb(): FinanzasDB {
  const { db } = useSession();
  if (!db) throw new Error('sin base de datos');
  return db;
}

function readMode(): Mode | null {
  try {
    if (sessionStorage.getItem(MODE_KEY) === 'demo') return 'demo';
    if (localStorage.getItem(MODE_KEY) === 'account' && auth.isGoogleConfigured()) return 'account';
  } catch {
    /* almacenamiento bloqueado */
  }
  return null;
}

function writeMode(mode: Mode | null) {
  try {
    sessionStorage.removeItem(MODE_KEY);
    localStorage.removeItem(MODE_KEY);
    if (mode === 'demo') sessionStorage.setItem(MODE_KEY, 'demo');
    if (mode === 'account') localStorage.setItem(MODE_KEY, 'account');
  } catch {
    /* noop */
  }
}

/** La demo solo se descarga y evalúa al entrar en ella, no en cada arranque. */
const seedDemo: typeof import('../data/demo').seedDemo = async (...args) =>
  (await import('../data/demo')).seedDemo(...args);

/**
 * Abre IndexedDB ya, mientras React pinta la primera pantalla: si no, Dexie la abre con la
 * primera consulta, que llega después de pintar, y los datos tardan ~150 ms más en aparecer.
 * Un fallo de apertura lo verán las propias consultas.
 */
function openEarly(db: FinanzasDB): FinanzasDB {
  db.open().catch(() => undefined);
  return db;
}

function openAccount(): { db: FinanzasDB; engine: SyncEngine } {
  const db = openEarly(new FinanzasDB(DB_NAMES.account, true));
  const client = createGoogleClient(auth.getAccessToken, auth.invalidateToken);
  const engine = new SyncEngine(db, client, {
    isOnline: () => navigator.onLine,
    onAccount: (email) => email && auth.setLoginHint(email),
  });
  return { db, engine };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode | null>(readMode);
  const [handles, setHandles] = useState<{ db: FinanzasDB; engine: SyncEngine | null } | null>(
    () => {
      const m = readMode();
      if (m === 'account') return openAccount();
      if (m === 'demo')
        return { db: openEarly(new FinanzasDB(DB_NAMES.demo, false)), engine: null };
      return null;
    },
  );

  // El script de Google solo se carga con sesión de Google: la demo no se conecta a Google. Se
  // espera a que el navegador quede libre para no competir con la primera pantalla y sus datos.
  useEffect(() => {
    if (mode !== 'account') return;
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(() => auth.preloadGis(), { timeout: 3000 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(() => auth.preloadGis(), 1500);
    return () => window.clearTimeout(handle);
  }, [mode]);

  // Al abrir: datos locales al instante, cobros recurrentes pendientes y sincronización en segundo plano.
  useEffect(() => {
    if (!handles) return;
    const { db, engine } = handles;
    void generateRecurringExpenses(db);
    void refreshPrices(db, true);
    const onVisiblePrices = () => document.visibilityState === 'visible' && void refreshPrices(db);
    document.addEventListener('visibilitychange', onVisiblePrices);
    if (!engine) return () => document.removeEventListener('visibilitychange', onVisiblePrices);

    let debounce: number | undefined;
    const syncSoon = (delay = 1200) => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => void engine.sync(), delay);
    };
    void engine.sync();
    const offChange = onLocalChange(() => {
      void engine.refreshPending();
      syncSoon();
    });
    const onOnline = () => syncSoon(0);
    const onOffline = () => void engine.sync();
    const onVisible = () => document.visibilityState === 'visible' && syncSoon(0);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    const interval = window.setInterval(() => void engine.sync(), 5 * 60 * 1000);

    // Si algo falla (red inestable, error puntual de Google) se reintenta solo, cada vez más
    // espaciado: 10 s, 30 s, 1 min, 2 min, 5 min… sin tener que pulsar la nube.
    const RETRY_DELAYS = [10, 30, 60, 120, 300].map((s) => s * 1000);
    let retry: number | undefined;
    let attempt = 0;
    const offState = engine.subscribe(() => {
      const { status } = engine.getState();
      if (status === 'synced') attempt = 0;
      if (status !== 'error' && status !== 'offline') return;
      if (retry !== undefined || !navigator.onLine) return;
      const delay = RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)]!;
      attempt++;
      retry = window.setTimeout(() => {
        retry = undefined;
        void engine.sync();
      }, delay);
    });

    // El permiso de Google dura una hora. Al tocar la pantalla con el token a punto de caducar (o ya
    // caducado) se renueva dentro del toque, que es cuando el navegador lo permite.
    const onTap = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('.sync-reconnect')) return;
      const renewal = auth.renewInGesture();
      renewal
        ?.then(() => {
          if (engine.getState().status === 'needsAuth') engine.reset();
          syncSoon(0);
        })
        .catch(() => undefined);
    };
    document.addEventListener('click', onTap, true);

    return () => {
      offChange();
      offState();
      document.removeEventListener('click', onTap, true);
      window.clearTimeout(retry);
      window.clearTimeout(debounce);
      window.clearInterval(interval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('visibilitychange', onVisiblePrices);
    };
  }, [handles]);

  const close = useCallback(() => {
    handles?.db.close();
    clearQueryCache();
    setHandles(null);
    setMode(null);
    writeMode(null);
  }, [handles]);

  const value = useMemo<SessionValue>(
    () => ({
      mode,
      db: handles?.db ?? null,
      engine: handles?.engine ?? null,
      async startDemo() {
        handles?.db.close();
        clearQueryCache();
        await new FinanzasDB(DB_NAMES.demo, false).delete();
        const db = new FinanzasDB(DB_NAMES.demo, false);
        await seedDemo(db);
        writeMode('demo');
        setHandles({ db, engine: null });
        setMode('demo');
      },
      async signIn() {
        await auth.signInInteractive();
        handles?.db.close();
        writeMode('account');
        setHandles(openAccount());
        setMode('account');
      },
      async reconnect() {
        await auth.signInInteractive();
        handles?.engine?.reset();
        await handles?.engine?.sync();
      },
      signOut() {
        auth.signOut();
        close();
      },
      async changeLanguage(lang) {
        if (mode === 'demo') {
          handles?.db.close();
          await new FinanzasDB(DB_NAMES.demo, false).delete();
          const db = new FinanzasDB(DB_NAMES.demo, false);
          await seedDemo(db, new Date(), lang);
          db.close();
        }
        saveLanguage(lang);
        window.location.reload();
      },
      async wipeLocalData() {
        const name = handles?.db.name;
        auth.signOut();
        close();
        if (name) await new FinanzasDB(name, false).delete();
      },
    }),
    [mode, handles, close],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
