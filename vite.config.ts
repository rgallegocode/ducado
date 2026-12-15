/// <reference types="vitest/config" />
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Ruta del project site en GitHub Pages: https://<usuario>.github.io/<repo>/
// Se puede cambiar con la variable de entorno BASE_PATH al hacer fork con otro nombre de repo.
const base = process.env.BASE_PATH ?? '/ducado/';

/**
 * GitHub Pages no sabe de rutas de una SPA. Copiamos index.html a:
 * - 404.html: cualquier ruta desconocida carga la app.
 * - privacidad/index.html: /privacidad responde 200 (Google lo exige para la pantalla de consentimiento).
 */
function spaFallback(): Plugin {
  return {
    name: 'spa-fallback',
    apply: 'build',
    closeBundle() {
      const dist = resolve(import.meta.dirname, 'dist');
      copyFileSync(resolve(dist, 'index.html'), resolve(dist, '404.html'));
      mkdirSync(resolve(dist, 'privacidad'), { recursive: true });
      copyFileSync(resolve(dist, 'index.html'), resolve(dist, 'privacidad/index.html'));
    },
  };
}

/**
 * Content-Security-Policy por <meta>: GitHub Pages no deja poner cabeceras. Si alguna vez se colara
 * un script ajeno (XSS), no podría cargar código de otro sitio ni mandar el token a ningún sitio
 * que no sea Google, el servicio de renovación o los precios. Solo en el build: el servidor de
 * desarrollo de Vite inyecta scripts en línea. (frame-ancestors no funciona por <meta>.)
 */
function contentSecurityPolicy(env: Record<string, string>): Plugin {
  const originOf = (url: string | undefined) => {
    try {
      return url ? new URL(url).origin : null;
    } catch {
      return null; // ruta relativa: mismo origen
    }
  };
  const connect = [
    "'self'",
    'https://sheets.googleapis.com',
    'https://www.googleapis.com',
    'https://accounts.google.com',
    originOf(env.VITE_AUTH_SERVER_URL),
    originOf(env.VITE_PRICES_URL),
  ].filter((s): s is string => !!s);
  const policy = [
    "default-src 'self'",
    "script-src 'self' https://accounts.google.com/gsi/",
    // El script de Google inyecta un <style> en línea. Permitirlo no abre la puerta a robar el
    // token: el CSS no ejecuta código ni lee localStorage; los scripts siguen restringidos.
    "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/",
    `connect-src ${[...new Set(connect)].join(' ')}`,
    'frame-src https://accounts.google.com',
    "img-src 'self' data:",
    "font-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) =>
        html.replace(
          /<meta charset="UTF-8" \/>/i,
          (charset) =>
            `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
        ),
    },
  };
}

const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as {
  version: string;
};

export default defineConfig(({ mode }) => ({
  base,
  define: {
    'import.meta.env.PACKAGE_VERSION': JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'logo.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Ducado',
        short_name: 'Ducado',
        description: 'Apunta tus gastos en segundos. Tus datos se quedan en tu Google Drive.',
        lang: 'es',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f3efe6',
        theme_color: '#f3efe6',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
        navigateFallback: `${base}index.html`,
      },
    }),
    contentSecurityPolicy(loadEnv(mode, import.meta.dirname, 'VITE_')),
    spaFallback(),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'auth-server/**/*.test.ts'],
    // Los tests de interfaz buscan los textos en español.
    env: { VITE_DEFAULT_LANG: 'es' },
  },
}));
