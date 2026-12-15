import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Env, handle, seal, SESSION_MAX_AGE_DAYS, toB64url, unseal } from './worker';

const ORIGIN = 'https://app.example';

function memoryKv() {
  const map = new Map<string, string>();
  const ttl = new Map<string, number | undefined>();
  return {
    map,
    ttl,
    get: async (k: string) => map.get(k) ?? null,
    put: async (k: string, v: string, o?: { expirationTtl?: number }) => {
      map.set(k, v);
      ttl.set(k, o?.expirationTtl);
    },
    delete: async (k: string) => void map.delete(k),
  };
}

const DAY = 24 * 3600;
const nowS = () => Math.floor(Date.now() / 1000);
const opened = async (session: string) =>
  JSON.parse((await unseal(env, session))!) as {
    sub: string;
    rt: string;
    iat: number;
    sid: string;
  };

function idToken(sub: string) {
  const part = (o: object) => toB64url(new TextEncoder().encode(JSON.stringify(o)));
  return `${part({ alg: 'RS256' })}.${part({ sub })}.firma`;
}

let env: Env & { TOKENS: ReturnType<typeof memoryKv> };
let google: ReturnType<typeof vi.fn>;

function googleReplies(...bodies: object[]) {
  for (const body of bodies) {
    const ok = !('error' in body);
    google.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: ok ? 200 : 400 }));
  }
}

function post(path: string, body: object, headers: Record<string, string> = {}) {
  return handle(
    new Request(`https://auth.example${path}`, {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        'Content-Type': 'application/json',
        'X-Requested-With': 'XmlHttpRequest',
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    env,
  );
}

beforeEach(() => {
  env = {
    GOOGLE_CLIENT_ID: 'cliente',
    GOOGLE_CLIENT_SECRET: 'secreto',
    SESSION_KEY: toB64url(crypto.getRandomValues(new Uint8Array(32))),
    ALLOWED_ORIGINS: `${ORIGIN}, http://localhost:5173`,
    TOKENS: memoryKv(),
  };
  google = vi.fn();
  vi.stubGlobal('fetch', google);
});

afterEach(() => vi.unstubAllGlobals());

describe('sesión cifrada', () => {
  it('se descifra con la misma clave y no con otra', async () => {
    const sealed = await seal(env, 'hola');
    expect(sealed).not.toContain('hola');
    expect(await unseal(env, sealed)).toBe('hola');
    const other = { ...env, SESSION_KEY: toB64url(crypto.getRandomValues(new Uint8Array(32))) };
    expect(await unseal(other, sealed)).toBeNull();
    expect(await unseal(env, 'basura')).toBeNull();
  });
});

describe('peticiones', () => {
  it('rechaza orígenes no permitidos y peticiones sin la cabecera propia', async () => {
    expect(
      (await post('/token', { session: 'x' }, { Origin: 'https://malo.example' })).status,
    ).toBe(403);
    expect((await post('/token', { session: 'x' }, { 'X-Requested-With': '' })).status).toBe(400);
  });

  it('responde al preflight CORS', async () => {
    const res = await handle(
      new Request('https://auth.example/token', { method: 'OPTIONS', headers: { Origin: ORIGIN } }),
      env,
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
  });
});

describe('inicio de sesión y renovación', () => {
  it('canjea el código, guarda el refresh token cifrado y renueva sin ventanas', async () => {
    googleReplies({
      access_token: 'a1',
      expires_in: 3599,
      refresh_token: 'rt1',
      id_token: idToken('u1'),
      scope: 'openid drive.file',
    });
    const res = await post('/exchange', { code: 'c' });
    const data = (await res.json()) as { access_token: string; session: string };
    expect(res.status).toBe(200);
    expect(data.access_token).toBe('a1');
    expect(data.session).toBeTruthy();
    expect(data.session).not.toContain('rt1');
    const sent = google.mock.calls[0]![1] as RequestInit;
    expect(String(sent.body)).toContain('redirect_uri=postmessage');
    expect(String(sent.body)).toContain('client_secret=secreto');
    expect(await unseal(env, env.TOKENS.map.get('u1')!)).toBe('rt1');

    googleReplies({ access_token: 'a2', expires_in: 3599 });
    const renewed = await post('/token', { session: data.session });
    expect(renewed.status).toBe(200);
    expect(((await renewed.json()) as { access_token: string }).access_token).toBe('a2');
    expect(String((google.mock.calls[1]![1] as RequestInit).body)).toContain('refresh_token=rt1');
  });

  it('en un segundo dispositivo (Google ya no da refresh token) usa el guardado', async () => {
    env.TOKENS.map.set('u1', await seal(env, 'rt1'));
    googleReplies({ access_token: 'a1', expires_in: 3599, id_token: idToken('u1') });
    const data = (await (await post('/exchange', { code: 'c' })).json()) as { session?: string };
    expect(await opened(data.session!)).toMatchObject({ sub: 'u1', rt: 'rt1' });
  });

  it('sin refresh token ni guardado no hay sesión, pero sí token de una hora', async () => {
    googleReplies({ access_token: 'a1', expires_in: 3599, id_token: idToken('u1') });
    const data = (await (await post('/exchange', { code: 'c' })).json()) as {
      access_token: string;
      session?: string;
    };
    expect(data.access_token).toBe('a1');
    expect(data.session).toBeUndefined();
  });

  it('si el permiso se revocó responde 401 y lo olvida', async () => {
    env.TOKENS.map.set('u1', await seal(env, 'rt1'));
    const session = await seal(env, JSON.stringify({ sub: 'u1', rt: 'rt1' }));
    googleReplies({ error: 'invalid_grant' });
    expect((await post('/token', { session })).status).toBe(401);
    expect(env.TOKENS.map.has('u1')).toBe(false);
  });

  it('si otro dispositivo renovó el permiso, cambia a ese refresh token', async () => {
    env.TOKENS.map.set('u1', await seal(env, 'rt2'));
    const session = await seal(env, JSON.stringify({ sub: 'u1', rt: 'rt1' }));
    googleReplies({ error: 'invalid_grant' }, { access_token: 'a2', expires_in: 3599 });
    const data = (await (await post('/token', { session })).json()) as { session?: string };
    expect(await opened(data.session!)).toMatchObject({ sub: 'u1', rt: 'rt2' });
  });

  it('una sesión manipulada es 401', async () => {
    expect((await post('/token', { session: 'abc' })).status).toBe(401);
    expect(google).not.toHaveBeenCalled();
  });
});

describe('caducidad y cierre de sesión', () => {
  async function login() {
    googleReplies({
      access_token: 'a1',
      expires_in: 3599,
      refresh_token: 'rt1',
      id_token: idToken('u1'),
    });
    return ((await (await post('/exchange', { code: 'c' })).json()) as { session: string }).session;
  }

  it('la sesión lleva fecha de inicio y un id propio en cada inicio de sesión', async () => {
    const first = await opened(await login());
    expect(Math.abs(first.iat - nowS())).toBeLessThan(5);
    expect(first.sid).toMatch(/^[\w-]{20,}$/);
    expect((await opened(await login())).sid).not.toBe(first.sid);
  });

  it(`caduca a los ${SESSION_MAX_AGE_DAYS} días sin llamar a Google`, async () => {
    const iat = nowS() - SESSION_MAX_AGE_DAYS * DAY - 10;
    const session = await seal(env, JSON.stringify({ sub: 'u1', rt: 'rt1', iat, sid: 's1' }));
    const res = await post('/token', { session });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'session_expired' });
    expect(google).not.toHaveBeenCalled();
  });

  it('a una sesión antigua (sin fecha) le pone fecha e id desde hoy', async () => {
    const session = await seal(env, JSON.stringify({ sub: 'u1', rt: 'rt1' }));
    googleReplies({ access_token: 'a2', expires_in: 3599 });
    const data = (await (await post('/token', { session })).json()) as { session?: string };
    const upgraded = await opened(data.session!);
    expect(upgraded).toMatchObject({ sub: 'u1', rt: 'rt1' });
    expect(Math.abs(upgraded.iat - nowS())).toBeLessThan(5);
    expect(upgraded.sid).toBeTruthy();
  });

  it('/revoke anula solo esa sesión, hasta que habría caducado', async () => {
    const mine = await login();
    const other = await login();
    expect((await post('/revoke', { session: mine })).status).toBe(200);
    const { sid } = await opened(mine);
    const ttl = env.TOKENS.ttl.get(`revoked:${sid}`)!;
    expect(Math.abs(ttl - SESSION_MAX_AGE_DAYS * DAY)).toBeLessThan(5);

    google.mockClear();
    const res = await post('/token', { session: mine });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'session_revoked' });
    expect(google).not.toHaveBeenCalled();
    // El refresh token sigue guardado: el otro dispositivo sigue conectado.
    expect(await unseal(env, env.TOKENS.map.get('u1')!)).toBe('rt1');
    googleReplies({ access_token: 'a3', expires_in: 3599 });
    expect((await post('/token', { session: other })).status).toBe(200);
  });

  it('/revoke con una sesión inválida responde 200 y no guarda nada', async () => {
    expect((await post('/revoke', { session: 'basura' })).status).toBe(200);
    expect(env.TOKENS.map.size).toBe(0);
  });
});
