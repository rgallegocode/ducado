/**
 * Inicio de sesión con Google Identity Services. Dos modos:
 *
 * - Con servicio de renovación (VITE_AUTH_SERVER_URL, ver auth-server/): al entrar se pide un
 *   código a Google y el servicio lo canjea por un permiso de renovación que guarda cifrado. La app
 *   recibe una «sesión» opaca y, con ella, tokens nuevos cada hora sin abrir ninguna ventana.
 * - Sin él: Google entrega un access token de 1 hora directamente a la página y renovarlo abre
 *   brevemente la ventana de Google (en el siguiente toque).
 *
 * Scope drive.file: la app solo ve los archivos que ella misma ha creado. Los datos de la hoja
 * nunca pasan por el servicio de renovación.
 */

import { ApiError, NetworkError } from './client';

export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const TOKEN_KEY = 'finanzas.token';
const SESSION_KEY = 'finanzas.session';
const HINT_KEY = 'finanzas.loginHint';
/** Renovamos con 2 minutos de margen. */
const EXPIRY_MARGIN_MS = 2 * 60 * 1000;

export const clientId: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';
export const isGoogleConfigured = () => clientId.trim() !== '';
const authServer = (import.meta.env.VITE_AUTH_SERVER_URL ?? '').trim().replace(/\/+$/, '');
export const hasAuthServer = () => authServer !== '';

interface StoredToken {
  accessToken: string;
  expiresAt: number;
}

export class AuthRequiredError extends Error {
  constructor(message = 'auth-required') {
    super(message);
    this.name = 'AuthRequiredError';
  }
}

export class ScopeDeniedError extends Error {
  constructor() {
    super('scope-denied');
    this.name = 'ScopeDeniedError';
  }
}

function readItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeItem(key: string, value: string | null) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* almacenamiento no disponible */
  }
}

function readToken(): StoredToken | null {
  try {
    const raw = readItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as StoredToken) : null;
  } catch {
    return null;
  }
}

function writeToken(t: StoredToken | null) {
  writeItem(TOKEN_KEY, t ? JSON.stringify(t) : null);
}

const readSession = () => (hasAuthServer() ? readItem(SESSION_KEY) : null);

export function setLoginHint(email: string) {
  writeItem(HINT_KEY, email);
}

const loginHint = () => readItem(HINT_KEY) ?? undefined;

let gisPromise: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (typeof google !== 'undefined' && google.accounts?.oauth2) return Promise.resolve();
  gisPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisPromise = null;
      reject(new Error('gis-load-failed'));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

/** Carga el script de Google con antelación para que el popup se abra dentro del gesto del usuario. */
export function preloadGis(): void {
  if (isGoogleConfigured()) void loadGis().catch(() => undefined);
}

function saveToken(accessToken: string, expiresIn: number): StoredToken {
  const token = { accessToken, expiresAt: Date.now() + expiresIn * 1000 };
  writeToken(token);
  return token;
}

/** Modo sin servicio: token de una hora directo de Google. */
function request(prompt: '' | 'none' | 'consent' | 'select_account'): Promise<StoredToken> {
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (res) => {
        if (res.error) return reject(new AuthRequiredError(res.error));
        if (!google.accounts.oauth2.hasGrantedAllScopes(res, SCOPE))
          return reject(new ScopeDeniedError());
        resolve(saveToken(res.access_token, res.expires_in));
      },
      error_callback: (err) => reject(new AuthRequiredError(err.type)),
    });
    client.requestAccessToken({ prompt, login_hint: loginHint() });
  });
}

interface ServerToken {
  access_token: string;
  expires_in: number;
  scope?: string;
  session?: string;
}

async function callServer(path: '/exchange' | '/token', body: object): Promise<ServerToken> {
  let res: Response;
  try {
    res = await fetch(authServer + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XmlHttpRequest' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new NetworkError();
  }
  if (res.status === 401) throw new AuthRequiredError('session-revoked');
  if (!res.ok) throw new ApiError(res.status, 'auth-server');
  return (await res.json()) as ServerToken;
}

function acceptServerToken(data: ServerToken): StoredToken {
  if (data.session) writeItem(SESSION_KEY, data.session);
  return saveToken(data.access_token, data.expires_in);
}

/**
 * Modo con servicio: popup de Google que devuelve un código, canjeado por el servicio. Debe
 * llamarse dentro de un toque (requestCode abre el popup de forma síncrona).
 */
function requestCode(): Promise<StoredToken> {
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initCodeClient({
      client_id: clientId,
      scope: `openid ${SCOPE}`,
      ux_mode: 'popup',
      login_hint: loginHint(),
      callback: (res) => {
        if (res.error || !res.code) return reject(new AuthRequiredError(res.error ?? 'no-code'));
        if (!res.scope?.split(' ').includes(SCOPE)) return reject(new ScopeDeniedError());
        callServer('/exchange', { code: res.code }).then(acceptServerToken).then(resolve, reject);
      },
      error_callback: (err) => reject(new AuthRequiredError(err.type)),
    });
    client.requestCode();
  });
}

/** Inicio de sesión interactivo (debe llamarse desde un clic). */
export async function signInInteractive(): Promise<void> {
  await loadGis();
  if (hasAuthServer()) await requestCode();
  else await request('');
}

let renewing: Promise<StoredToken> | null = null;

async function renewWithSession(session: string): Promise<StoredToken> {
  try {
    return acceptServerToken(await callServer('/token', { session }));
  } catch (err) {
    // Permiso revocado o sesión inválida: hay que volver a entrar.
    if (err instanceof AuthRequiredError) writeItem(SESSION_KEY, null);
    throw err;
  }
}

/**
 * Devuelve un token válido. Si caducó, lo renueva en silencio: con el servicio de renovación, sin
 * ventanas; sin él, intentándolo con Google sin interacción. Si Google necesita que el usuario
 * intervenga, lanza AuthRequiredError y la UI muestra "Volver a conectar".
 */
export async function getAccessToken(): Promise<string> {
  const t = readToken();
  if (t && t.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return t.accessToken;
  if (!isGoogleConfigured()) throw new AuthRequiredError('not-configured');
  const session = readSession();
  renewing ??= (
    session ? renewWithSession(session) : loadGis().then(() => request('none'))
  ).finally(() => (renewing = null));
  return (await renewing).accessToken;
}

/** Con menos de 10 minutos de vida, el token se renueva en cuanto toques la pantalla. */
const RENEW_AHEAD_MS = 10 * 60 * 1000;
let lastGestureRenewal = 0;
/** Si en esta visita se cerró el popup del nuevo inicio de sesión, no se insiste hasta la próxima. */
let codeFlowDeclined = false;

/**
 * Sin servicio de renovación (o sin sesión con él todavía), renueva el token si falta o está a
 * punto de caducar. Debe llamarse dentro de un toque: así el navegador deja a Google abrir su
 * ventana. Con el servicio configurado y sin sesión (quien inició sesión antes de existir), ese
 * toque hace el nuevo inicio de sesión una única vez; a partir de ahí ya no hacen falta ventanas.
 * Devuelve null si no hacía falta o se intentó hace poco.
 */
export function renewInGesture(): Promise<void> | null {
  if (readSession()) return null;
  if (!isGoogleConfigured() || typeof google === 'undefined' || !google.accounts?.oauth2) {
    return null;
  }
  const t = readToken();
  if (t && t.expiresAt - RENEW_AHEAD_MS > Date.now()) return null;
  if (renewing || Date.now() - lastGestureRenewal < 60 * 1000) return null;
  lastGestureRenewal = Date.now();
  // La petición a Google sale de forma síncrona, todavía dentro del gesto.
  const attempt =
    hasAuthServer() && !codeFlowDeclined
      ? requestCode().catch((err: unknown) => {
          codeFlowDeclined = true;
          throw err;
        })
      : request('none');
  renewing = attempt.finally(() => (renewing = null));
  return renewing.then(() => undefined);
}

/** El token actual dejó de valer (401): lo olvidamos para forzar la renovación. */
export function invalidateToken(): void {
  writeToken(null);
}

export function hasSession(): boolean {
  return readToken() !== null || readSession() !== null;
}

/**
 * Cierra la sesión en este dispositivo. Con servicio de renovación, además la anula en él: aunque
 * alguien se hubiera llevado una copia, deja de dar tokens. Si no hay conexión, se olvida solo aquí
 * (la sesión caduca de todos modos a los 90 días). Los demás dispositivos siguen conectados.
 */
export function signOut(): void {
  const session = readSession();
  writeToken(null);
  writeItem(SESSION_KEY, null);
  if (session) {
    // keepalive: la petición sobrevive aunque la página se recargue o se cierre justo después.
    void fetch(`${authServer}/revoke`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XmlHttpRequest' },
      body: JSON.stringify({ session }),
    }).catch(() => undefined);
  }
}
