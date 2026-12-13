import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { en } from '../src/i18n/en';
import { es, type MessageKey } from '../src/i18n/es';

/**
 * Recorre la app entera (modo demo) en cada tamaño de pantalla de playwright.config.ts y comprueba
 * en cada pantalla que:
 * - no hay scroll horizontal ni nada que se salga por los lados,
 * - ningún texto queda cortado sin puntos suspensivos,
 * - en pantallas táctiles, todo lo pulsable mide al menos 24 px (WCAG 2.5.8),
 * - no hay errores de JavaScript.
 * Además adjunta una captura de cada pantalla al informe.
 *
 * Cada proyecto fija el idioma de la app según su locale (en-* → inglés; el resto → español) y los
 * textos se buscan en el catálogo de ese idioma, nunca escritos a mano.
 */

const projectLang = () =>
  (test.info().project.use.locale ?? 'es-ES').startsWith('en') ? 'en' : 'es';

test.beforeEach(async ({ page }) => {
  // La app arranca en inglés por defecto; los proyectos en español eligen el idioma como lo haría
  // el usuario en Ajustes (queda guardado en localStorage).
  await page.addInitScript((lang) => localStorage.setItem('finanzas.lang', lang), projectLang());
});

/** Texto de la interfaz en el idioma del proyecto que se está ejecutando. */
function msg(key: MessageKey): string {
  return (projectLang() === 'en' ? en : es)[key];
}

interface Problem {
  what: string;
  el: string;
}

/** Revisión de la maquetación que corre dentro de la página. */
function auditLayout(touch: boolean): Problem[] {
  const problems: Problem[] = [];
  const vw = document.documentElement.clientWidth;
  const describe = (el: Element) => {
    const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const cls =
      typeof el.className === 'string' && el.className
        ? `.${el.className.split(' ').join('.')}`
        : '';
    const label = el.getAttribute('aria-label');
    return `<${el.tagName.toLowerCase()}${cls}>${label ? ` [${label}]` : ''} «${text}»`;
  };
  const visible = (el: Element, r: DOMRect) => {
    if (r.width === 0 || r.height === 0) return false;
    // Tiene en cuenta la opacidad y visibilidad de los padres (p. ej. la papelera que solo
    // aparece al deslizar un gasto).
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    // Solo para lectores de pantalla (clase sr-only, skip-link...).
    if (r.width <= 1 || r.height <= 1) return false;
    return true;
  };
  /** Dentro de un contenedor con scroll o recorte propio, salirse de la pantalla es intencionado. */
  const insideClip = (el: Element) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o !== 'visible') return true;
    }
    return false;
  };

  if (document.documentElement.scrollWidth > vw + 1) {
    problems.push({
      what: `la página tiene scroll horizontal (${document.documentElement.scrollWidth}px > ${vw}px)`,
      el: 'html',
    });
  }

  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('dialog:not([open]), [aria-hidden="true"], svg')) continue;
    const r = el.getBoundingClientRect();
    if (!visible(el, r)) continue;
    const s = getComputedStyle(el);

    if ((r.left < -1 || r.right > vw + 1) && !insideClip(el)) {
      problems.push({
        what: `se sale de la pantalla (x ${Math.round(r.left)}–${Math.round(r.right)}, ancho ${vw})`,
        el: describe(el),
      });
    }

    const hasText = [...el.childNodes].some(
      (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim(),
    );
    if (
      hasText &&
      s.overflowX !== 'visible' &&
      s.textOverflow !== 'ellipsis' &&
      el.scrollWidth > el.clientWidth + 1 &&
      !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
    ) {
      problems.push({ what: 'texto cortado', el: describe(el) });
    }

    // Un interruptor dentro de su <label>: se pulsa toda la fila, no solo la casilla.
    const label = el.closest('label');
    const target = label ? label.getBoundingClientRect() : r;
    if (
      touch &&
      el.matches('button, a[href], input:not([type="hidden"]), select, [role="button"]') &&
      !el.closest('p') && // enlaces dentro de un párrafo: excepción de WCAG
      (target.width < 24 || target.height < 24)
    ) {
      problems.push({
        what: `demasiado pequeño para pulsarlo (${Math.round(target.width)}×${Math.round(target.height)})`,
        el: describe(el),
      });
    }
  }

  problems.push(...findOverlaps());
  return problems;

  /**
   * Textos, iconos y campos que se pisan entre sí (p. ej. un nombre largo que se mete debajo de
   * un botón). No cuenta lo fijo o pegajoso (barras, botón +), que flota encima a propósito.
   */
  function findOverlaps(): Problem[] {
    type Ink = { el: Element; r: { l: number; t: number; r: number; b: number } };
    const inks: Ink[] = [];
    const modal = document.querySelector('dialog[open]');
    const scope = modal ?? document.body;
    const skip = (el: Element) => {
      if (el.closest('dialog:not([open])')) return true;
      for (let p: Element | null = el; p && p !== scope; p = p.parentElement) {
        if (['fixed', 'sticky'].includes(getComputedStyle(p).position)) return true;
      }
      return false;
    };
    /** Lo que se ve de una caja: recortada por los contenedores con overflow. */
    const clipBox = (el: Element, b: Ink['r']): Ink['r'] | null => {
      const box = { ...b };
      for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
        if (getComputedStyle(p).overflowX === 'visible') continue;
        const c = p.getBoundingClientRect();
        box.l = Math.max(box.l, c.left);
        box.r = Math.min(box.r, c.right);
        box.t = Math.max(box.t, c.top);
        box.b = Math.min(box.b, c.bottom);
      }
      return box.r - box.l > 1 && box.b - box.t > 1 ? box : null;
    };
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || !(n.textContent ?? '').trim() || parent.closest('svg, script, style, option'))
        continue;
      if (skip(parent)) continue;
      const pr = parent.getBoundingClientRect();
      if (!visible(parent, pr)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const lr of range.getClientRects()) {
        if (lr.width < 2) continue;
        // Solo la franja central de cada línea: la caja del glifo es más alta que la línea.
        const pad = lr.height * 0.25;
        const box = clipBox(parent, {
          l: lr.left,
          r: lr.right,
          t: lr.top + pad,
          b: lr.bottom - pad,
        });
        if (box) inks.push({ el: parent, r: box });
      }
    }
    for (const el of scope.querySelectorAll('svg, input, select, textarea, img')) {
      if (el.parentElement?.closest('svg') || skip(el)) continue;
      const r = el.getBoundingClientRect();
      if (!visible(el, r)) continue;
      // Los gráficos son fondo (el total del gráfico circular va dentro a propósito): solo
      // cuentan los iconos.
      if (el instanceof SVGSVGElement && (r.width > 48 || r.height > 48)) continue;
      const box = clipBox(el, { l: r.left + 1, r: r.right - 1, t: r.top + 1, b: r.bottom - 1 });
      if (box) inks.push({ el, r: box });
    }
    const found: Problem[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < inks.length; i++) {
      for (let j = i + 1; j < inks.length; j++) {
        const a = inks[i]!;
        const b = inks[j]!;
        if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const w = Math.min(a.r.r, b.r.r) - Math.max(a.r.l, b.r.l);
        const h = Math.min(a.r.b, b.r.b) - Math.max(a.r.t, b.r.t);
        if (w <= 2 || h <= 2) continue;
        const key = `${describe(a.el)} / ${describe(b.el)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ what: 'se pisan', el: key });
      }
    }
    return found;
  }
}

const BASE = '/ducado';

/** Navega dentro de la app (sin recargar: el modo demo vive en memoria y sessionStorage). */
async function go(page: Page, path: string) {
  await page.evaluate(
    ({ base, to }) => {
      history.pushState({ key: Math.random().toString(36).slice(2), idx: 1 }, '', base + to);
      window.dispatchEvent(new PopStateEvent('popstate'));
    },
    { base: BASE, to: path },
  );
  await settle(page);
}

async function settle(page: Page) {
  await page.waitForLoadState('domcontentloaded');
  // Los datos llegan de IndexedDB justo después de pintar.
  await page.waitForTimeout(400);
  await page.evaluate(() => document.fonts.ready);
}

async function check(page: Page, testInfo: TestInfo, name: string) {
  const touch = !!testInfo.project.use.hasTouch;
  const shot = await page.screenshot({ fullPage: true });
  await testInfo.attach(`${name}.png`, { body: shot, contentType: 'image/png' });
  // Para revisarlas todas juntas: SHOTS_DIR=capturas npm run test:e2e
  if (process.env.SHOTS_DIR) {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    mkdirSync(process.env.SHOTS_DIR, { recursive: true });
    writeFileSync(`${process.env.SHOTS_DIR}/${testInfo.project.name}-${name}.png`, shot);
  }
  const problems = await page.evaluate(auditLayout, touch);
  // soft: se revisan todas las pantallas aunque una falle, y el informe las lista todas.
  expect
    .soft(
      problems.map((p) => `${p.what}: ${p.el}`),
      `Problemas de maquetación en «${name}»`,
    )
    .toEqual([]);
}

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // Sin red de verdad: los 404 de precios.json y similares no son errores de la app.
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  return errors;
}

async function openDemo(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: msg('welcome.demo') }).click();
  await expect(page.getByText(msg('home.spentMonth')).first()).toBeVisible({ timeout: 15_000 });
  // Asegura que la app está de verdad en el idioma del proyecto (no en el de por defecto).
  await expect(page.locator('html')).toHaveAttribute('lang', projectLang());
  await settle(page);
}

test('bienvenida y privacidad', async ({ page }, testInfo) => {
  const errors = trackErrors(page);
  await page.goto('./');
  await expect(page.getByRole('button', { name: msg('welcome.demo') })).toBeVisible();
  await settle(page);
  await check(page, testInfo, 'bienvenida');
  await page.goto('./privacidad');
  await settle(page);
  await check(page, testInfo, 'privacidad');
  expect(errors).toEqual([]);
});

test('pantallas principales', async ({ page }, testInfo) => {
  const errors = trackErrors(page);
  await openDemo(page);
  await check(page, testInfo, 'inicio');

  for (const [path, name] of [
    ['/detalles', 'detalles'],
    ['/presupuesto', 'presupuesto'],
    ['/recurrentes', 'recurrentes'],
    ['/inversiones', 'inversiones'],
    ['/ajustes', 'ajustes'],
    ['/ajustes/categorias', 'categorias'],
    ['/nuevo', 'nuevo-gasto'],
  ] as const) {
    await go(page, path);
    await expect(page.locator('main')).toBeVisible();
    await check(page, testInfo, name);
  }
  expect(errors).toEqual([]);
});

test('detalle de categoría, de un gasto y de un fondo', async ({ page }, testInfo) => {
  const errors = trackErrors(page);
  await openDemo(page);

  await page.locator('.cat-bar-btn').first().click();
  await settle(page);
  await check(page, testInfo, 'categoria');

  await page.locator('.expense-row').first().click();
  await settle(page);
  await check(page, testInfo, 'editar-gasto');

  await go(page, '/inversiones');
  await page.getByText('WisdomTree Physical Bitcoin').click();
  await settle(page);
  await check(page, testInfo, 'fondo');
  expect(errors).toEqual([]);
});

test('mes pasado y hojas modales', async ({ page }, testInfo) => {
  const errors = trackErrors(page);
  await openDemo(page);

  await page
    .getByRole('button', { name: msg('month.prev') })
    .first()
    .click();
  await settle(page);
  await check(page, testInfo, 'mes-pasado');

  await go(page, '/ajustes/categorias');
  await page.getByRole('button', { name: msg('settings.addCategory') }).click();
  await expect(page.locator('dialog[open]')).toBeVisible();
  await settle(page);
  await check(page, testInfo, 'hoja-nueva-categoria');
  expect(errors).toEqual([]);
});

test('sin idioma elegido arranca en inglés, aunque el navegador esté en español', async ({
  browser,
}) => {
  test.skip(test.info().project.name !== 'iphone', 'basta con comprobarlo en un tamaño');
  // Contexto propio: sin el beforeEach que fija el idioma y con el navegador en español.
  const context = await browser.newContext({
    locale: 'es-ES',
    baseURL: test.info().project.use.baseURL,
  });
  const page = await context.newPage();
  await page.goto('./');
  await expect(page.getByRole('button', { name: en['welcome.demo'] })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await context.close();
});
