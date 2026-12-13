import { defineConfig, devices } from '@playwright/test';

/**
 * Pruebas de maquetación en navegador real (Chromium): recorren todas las pantallas en móvil,
 * tablet y ordenador y fallan si algo se sale de la pantalla, se corta o es demasiado pequeño
 * para pulsarlo. Cada pantalla deja una captura en el informe para revisarla a ojo.
 *
 * En local se puede usar el Edge instalado en vez de descargar Chromium:
 *   PW_CHANNEL=msedge npm run test:e2e
 */
const PORT = 5179;
const channel = process.env.PW_CHANNEL;
const browser = channel ? { channel } : {};

const iphone = { ...devices['iPhone 15'], defaultBrowserType: 'chromium' as const };

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}/ducado/`,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    ...browser,
  },
  projects: [
    // Móvil más estrecho que soportamos (iPhone SE de 1.ª generación, Android pequeños).
    {
      name: 'movil-320',
      use: { ...iphone, viewport: { width: 320, height: 568 }, ...browser },
    },
    { name: 'iphone', use: { ...iphone, viewport: { width: 393, height: 852 }, ...browser } },
    {
      name: 'android',
      use: { ...devices['Pixel 7'], viewport: { width: 412, height: 915 }, ...browser },
    },
    {
      name: 'tablet',
      use: {
        viewport: { width: 820, height: 1180 },
        hasTouch: true,
        deviceScaleFactor: 2,
        ...browser,
      },
    },
    {
      name: 'tablet-apaisada',
      use: { viewport: { width: 1180, height: 820 }, hasTouch: true, ...browser },
    },
    { name: 'escritorio', use: { viewport: { width: 1440, height: 900 }, ...browser } },
    // En inglés: los textos son más largos en muchos sitios («Language», «Annualised return»…).
    // Donde más riesgo hay de desbordes es en pantallas estrechas.
    {
      name: 'movil-320-en',
      use: { ...iphone, viewport: { width: 320, height: 568 }, locale: 'en-GB', ...browser },
    },
    {
      name: 'iphone-en',
      use: { ...iphone, viewport: { width: 393, height: 852 }, locale: 'en-GB', ...browser },
    },
    {
      name: 'escritorio-en',
      use: { viewport: { width: 1440, height: 900 }, locale: 'en-GB', ...browser },
    },
    {
      name: 'escritorio-oscuro',
      use: { viewport: { width: 1280, height: 800 }, colorScheme: 'dark', ...browser },
    },
  ],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/ducado/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
