/**
 * Servicio de renovación del permiso de Google (Cloudflare Worker).
 *
 * El navegador solo puede conseguir de Google tokens de una hora, y renovarlos abre una ventana de
 * Google. Para evitarlo, al iniciar sesión la app pide un código (flujo «authorization code» de
 * Google Identity Services) y este servicio lo canjea con la clave secreta del cliente OAuth por
 * un permiso de renovación (refresh token). Con él da a la app tokens nuevos sin ventanas.
 *
 * - El refresh token nunca sale de aquí sin cifrar: la app guarda una «sesión» opaca (AES-GCM).
 * - Google solo entrega el refresh token la primera vez que una cuenta da permiso. Para que un
 *   segundo dispositivo también lo tenga, se guarda cifrado en KV por id de cuenta (`sub`).
 * - Los datos de la hoja nunca pasan por aquí: solo se piden tokens.
 * - Una sesión caduca a los SESSION_MAX_AGE_DAYS días de iniciar sesión (después basta con volver a
 *   entrar, sin pedir permiso de nuevo) y se puede anular al cerrar sesión (/revoke) sin afectar a
 *   los demás dispositivos de la cuenta.
 */

export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface Env {
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** 32 bytes aleatorios en base64url. Cambiarla invalida todas las sesiones. */
  SESSION_KEY: string;
  /** Orígenes de la app separados por comas, p. ej. https://usuario.github.io */
  ALLOWED_ORIGINS: string;
  TOKENS: KV;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
/** Vida máxima de una sesión desde que se inició sesión. */
export const SESSION_MAX_AGE_DAYS = 90;
const SESSION_MAX_AGE_S = SESSION_MAX_AGE_DAYS * 24 * 3600;
/** Prefijo en KV de las sesiones anuladas (las claves de los refresh tokens son ids numéricos). */
const REVOKED = 'revoked:';

interface GoogleToken {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  id_token?: string;
  scope?: string;
  error?: string;
}

interface Session {
  sub: string;
  rt: string;
  /** Segundos Unix del inicio de sesión. Las sesiones anteriores a este campo no lo llevan. */
  iat?: number;
  /** Id aleatorio de esta sesión, para poder anularla sola. */
  sid?: string;
}

type Result = [status: number, body: Record<string, unknown>];

export function toB64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function aesKey(env: Env): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', fromB64url(env.SESSION_KEY), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function seal(env: Env, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(text);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), data),
  );
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return toB64url(out);
}

export async function unseal(env: Env, sealed: string): Promise<string | null> {
  try {
    const raw = fromB64url(sealed);
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: raw.slice(0, 12) },
      await aesKey(env),
      raw.slice(12),
    );
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

async function callGoogle(env: Env, params: Record<string, string>) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      ...params,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as GoogleToken;
  return { ok: res.ok && !!body.access_token, body };
}

/** El id_token llega directamente de Google por TLS: basta con leer su contenido. */
function subOf(idToken: string | undefined): string | null {
  try {
    const payload = idToken?.split('.')[1];
    if (!payload) return null;
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as { sub?: unknown };
    return typeof claims.sub === 'string' ? claims.sub : null;
  } catch {
    return null;
  }
}

async function readStored(env: Env, sub: string): Promise<string | null> {
  const stored = await env.TOKENS.get(sub);
  return stored ? unseal(env, stored) : null;
}

const now = () => Math.floor(Date.now() / 1000);
const newSid = () => toB64url(crypto.getRandomValues(new Uint8Array(16)));
const newSession = (env: Env, s: Session) => seal(env, JSON.stringify(s));

/** Sesión descifrada y bien formada, o null. */
async function openSession(env: Env, sealed: string): Promise<Session | null> {
  try {
    const s = JSON.parse((await unseal(env, sealed)) ?? '') as Session;
    if (typeof s.sub !== 'string' || typeof s.rt !== 'string') return null;
    return s;
  } catch {
    return null;
  }
}

/** Canjea el código del popup de Google. `postmessage` es el redirect_uri del modo popup de GIS. */
async function exchange(env: Env, code: string): Promise<Result> {
  const g = await callGoogle(env, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: 'postmessage',
  });
  if (!g.ok) return [400, { error: g.body.error ?? 'exchange_failed' }];
  const sub = subOf(g.body.id_token);
  let rt = g.body.refresh_token ?? null;
  if (sub && rt) await env.TOKENS.put(sub, await seal(env, rt));
  else if (sub) rt = await readStored(env, sub);
  return [
    200,
    {
      access_token: g.body.access_token,
      expires_in: g.body.expires_in ?? 3600,
      scope: g.body.scope ?? '',
      session:
        sub && rt ? await newSession(env, { sub, rt, iat: now(), sid: newSid() }) : undefined,
    },
  ];
}

/**
 * Da un token nuevo a partir de la sesión. Si el permiso se revocó, la sesión caducó o se anuló,
 * 401: hay que volver a entrar.
 */
async function refresh(env: Env, sealed: string): Promise<Result> {
  const session = await openSession(env, sealed);
  if (!session) return [401, { error: 'invalid_session' }];
  if (typeof session.iat === 'number' && now() - session.iat > SESSION_MAX_AGE_S) {
    return [401, { error: 'session_expired' }];
  }
  if (session.sid && (await env.TOKENS.get(REVOKED + session.sid)) !== null) {
    return [401, { error: 'session_revoked' }];
  }
  // Sesión de antes de existir la caducidad: se le pone fecha (desde hoy) e id.
  const upgrade = typeof session.iat !== 'number' || !session.sid;
  const iat = upgrade ? now() : session.iat!;
  const sid = upgrade ? newSid() : session.sid!;
  const grant = (rt: string) => callGoogle(env, { grant_type: 'refresh_token', refresh_token: rt });
  let g = await grant(session.rt);
  let replaced: string | undefined;
  if (g.body.error === 'invalid_grant') {
    // Puede que otro dispositivo haya dado permiso de nuevo y haya un refresh token más reciente.
    const other = await readStored(env, session.sub);
    if (other && other !== session.rt) {
      g = await grant(other);
      if (g.ok) replaced = await newSession(env, { sub: session.sub, rt: other, iat, sid });
    }
    if (g.body.error === 'invalid_grant') {
      await env.TOKENS.delete(session.sub);
      return [401, { error: 'invalid_grant' }];
    }
  }
  if (!g.ok) return [502, { error: g.body.error ?? 'refresh_failed' }];
  if (upgrade && !replaced) replaced = await newSession(env, { ...session, iat, sid });
  return [
    200,
    { access_token: g.body.access_token, expires_in: g.body.expires_in ?? 3600, session: replaced },
  ];
}

/**
 * Anula esta sesión (al cerrar sesión). No toca el permiso de Google ni el refresh token guardado:
 * los demás dispositivos de la cuenta siguen conectados. Siempre responde 200.
 */
async function revoke(env: Env, sealed: string): Promise<Result> {
  const session = await openSession(env, sealed);
  if (session?.sid) {
    const left = (session.iat ?? now()) + SESSION_MAX_AGE_S - now();
    // Basta con recordarla mientras podría seguir valiendo (KV pide al menos 60 s).
    if (left > 0) {
      await env.TOKENS.put(REVOKED + session.sid, '1', { expirationTtl: Math.max(60, left) });
    }
  }
  return [200, {}];
}

export async function handle(req: Request, env: Env): Promise<Response> {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim());
  if (!origin || !allowed.includes(origin)) return new Response('forbidden', { status: 403 });
  const cors = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': 'Content-Type, X-Requested-With',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const reply = ([status, body]: Result) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  // La cabecera propia obliga a una petición CORS con preflight (protección CSRF que pide Google).
  if (req.method !== 'POST' || req.headers.get('X-Requested-With') !== 'XmlHttpRequest') {
    return reply([400, { error: 'bad_request' }]);
  }
  let input: { code?: unknown; session?: unknown };
  try {
    input = (await req.json()) as typeof input;
  } catch {
    return reply([400, { error: 'bad_request' }]);
  }
  const path = new URL(req.url).pathname;
  try {
    if (path === '/exchange' && typeof input.code === 'string') {
      return reply(await exchange(env, input.code));
    }
    if (path === '/token' && typeof input.session === 'string') {
      return reply(await refresh(env, input.session));
    }
    if (path === '/revoke' && typeof input.session === 'string') {
      return reply(await revoke(env, input.session));
    }
  } catch {
    return reply([502, { error: 'upstream' }]);
  }
  return reply([404, { error: 'not_found' }]);
}
