// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SERVER = 'https://auth.example';

async function loadAuth(server = SERVER) {
  vi.resetModules();
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'cliente.apps.googleusercontent.com');
  vi.stubEnv('VITE_AUTH_SERVER_URL', server);
  return import('./auth');
}

const reply = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('renovación con el servicio', () => {
  it('con sesión, renueva el token caducado sin Google ni ventanas', async () => {
    const auth = await loadAuth();
    localStorage.setItem('finanzas.session', 'sesion-opaca');
    localStorage.setItem('finanzas.token', JSON.stringify({ accessToken: 'viejo', expiresAt: 0 }));
    fetchMock.mockResolvedValueOnce(reply(200, { access_token: 'nuevo', expires_in: 3599 }));

    expect(await auth.getAccessToken()).toBe('nuevo');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${SERVER}/token`);
    expect(JSON.parse(String(init.body))).toEqual({ session: 'sesion-opaca' });
    // Ya no hace falta renovar en el toque.
    expect(auth.renewInGesture()).toBeNull();
    // El token nuevo se reutiliza sin volver a llamar.
    expect(await auth.getAccessToken()).toBe('nuevo');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('guarda la sesión nueva si el servicio la cambia', async () => {
    const auth = await loadAuth();
    localStorage.setItem('finanzas.session', 's1');
    fetchMock.mockResolvedValueOnce(
      reply(200, { access_token: 'a', expires_in: 3599, session: 's2' }),
    );
    await auth.getAccessToken();
    expect(localStorage.getItem('finanzas.session')).toBe('s2');
  });

  it('si el permiso se revocó, olvida la sesión y pide volver a entrar', async () => {
    const auth = await loadAuth();
    localStorage.setItem('finanzas.session', 's1');
    fetchMock.mockResolvedValueOnce(reply(401, { error: 'invalid_grant' }));
    await expect(auth.getAccessToken()).rejects.toBeInstanceOf(auth.AuthRequiredError);
    expect(localStorage.getItem('finanzas.session')).toBeNull();
  });

  it('sin conexión con el servicio es un error de red (se reintenta solo)', async () => {
    const auth = await loadAuth();
    const { NetworkError } = await import('./client');
    localStorage.setItem('finanzas.session', 's1');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(auth.getAccessToken()).rejects.toBeInstanceOf(NetworkError);
    expect(localStorage.getItem('finanzas.session')).toBe('s1');
  });

  it('cerrar sesión borra token y sesión y la anula en el servicio', async () => {
    const auth = await loadAuth();
    localStorage.setItem('finanzas.session', 's1');
    fetchMock.mockResolvedValueOnce(reply(200, {}));
    expect(auth.hasSession()).toBe(true);
    auth.signOut();
    expect(auth.hasSession()).toBe(false);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${SERVER}/revoke`);
    expect(init.keepalive).toBe(true);
    expect(JSON.parse(String(init.body))).toEqual({ session: 's1' });
  });

  it('cerrar sesión sin conexión la olvida igualmente', async () => {
    const auth = await loadAuth();
    localStorage.setItem('finanzas.session', 's1');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    auth.signOut();
    expect(auth.hasSession()).toBe(false);
    await Promise.resolve();
  });

  it('cerrar sesión sin sesión del servicio no llama a nadie', async () => {
    const auth = await loadAuth();
    auth.signOut();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sin servicio configurado ignora cualquier sesión guardada', async () => {
    const auth = await loadAuth('');
    localStorage.setItem('finanzas.session', 's1');
    expect(auth.hasAuthServer()).toBe(false);
    expect(auth.hasSession()).toBe(false);
  });
});
