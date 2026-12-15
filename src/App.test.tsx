// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { fireEvent, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { SessionProvider } from './app/session';
import { ToastProvider } from './app/toast';
import { DB_NAMES, FinanzasDB } from './data/db';
import { setSetting } from './data/repo';
import { SAVINGS_GOAL_KEY } from './domain/goal';
import { todayISO } from './lib/dates';
import { resetInstallForTests } from './lib/install';
import { preloadScreens } from './screens/lazy';

/**
 * Tests de interfaz: la app entera en modo demo, como la usa una persona (botones y textos
 * visibles, sin mirar el estado interno). IndexedDB es fake-indexeddb y sin red.
 */

// Las pantallas que van aparte se descargan (y en los tests se compilan) aquí, una vez, con la
// misma precarga que usa la app: así ningún test depende de lo cargada que esté la máquina.
beforeAll(async () => {
  await Promise.all([preloadScreens(), import('./data/demo')]);
}, 60_000);

beforeAll(() => {
  // jsdom no implementa <dialog>.showModal().
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  window.scrollTo = () => undefined;
});

beforeEach(() => {
  // Sin red: los precios no se descargan y se usan los de la última operación.
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('sin red'))),
  );
  history.replaceState(null, '', '/');
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/**
 * Fija la fecha a mitad de mes (solo Date; los temporizadores siguen siendo reales) para los tests
 * que dependen del día: el día 1 la demo apenas tiene gastos y el último día no quedan más días
 * entre los que repartir.
 */
function midMonth() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 5, 15, 12));
}

async function openDemo() {
  const user = userEvent.setup();
  render(
    <SessionProvider>
      <ToastProvider>
        <App />
      </ToastProvider>
    </SessionProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'Probar la demo' }));
  await screen.findByText('Gastado este mes', {}, { timeout: 5000 });
  return user;
}

/** «1.234,56 €» → 123456 céntimos. */
const cents = (text: string) =>
  Math.round(Number(text.replace(/[^\d,-]/g, '').replace(',', '.')) * 100);

describe('App (modo demo)', () => {
  it('Inicio va al grano y el detalle del mes está en Detalles', async () => {
    const user = await openDemo();
    const card = await screen.findByRole('region', { name: 'Gastado este mes' });
    expect(card.querySelector('.available-total')!.textContent).toMatch(/€/);
    expect(await screen.findByText(/Hoy puedes gastar|Hoy te has pasado/)).toBeTruthy();
    expect(await screen.findByText(/hasta fin de mes|Te has pasado/)).toBeTruthy();
    expect(await screen.findByText(/lo previsto|a tu ritmo/)).toBeTruthy();
    expect(screen.queryByText('Queda del presupuesto')).toBeNull();
    expect(await screen.findByText('Dinero del mes')).toBeTruthy();
    expect(screen.queryByText(/Gastado en/)).toBeNull();
    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).queryByRole('link', { name: 'Añadir' })).toBeNull();
    await user.click(within(nav).getByRole('link', { name: 'Detalles' }));
    expect(await screen.findByText(/Gastado en/)).toBeTruthy();
    expect(await screen.findByText(/Ingresos 2\.150,00 €/)).toBeTruthy();
    expect(await screen.findByText(/Puedes gastar .* este mes|Te has comido/)).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Tasa de ahorro' })).toBeTruthy();
    expect(
      screen.getByRole('img', { name: /Tasa de ahorro de los últimos 12 meses/ }),
    ).toBeTruthy();
    expect(screen.getByText(/^Tu media: /)).toBeTruthy();
  });

  it('el cupo de hoy baja lo mismo que gastas hoy', async () => {
    const user = await openDemo();
    await screen.findByRole('region', { name: 'Gastado este mes' });
    const total = () =>
      screen.getByRole('region', { name: 'Gastado este mes' }).querySelector('.today-amount')
        ?.textContent ?? '0';
    const before = cents(total());
    await user.click(screen.getByRole('button', { name: 'Añadir gasto' }));
    await user.type(await screen.findByLabelText(/Importe/), '1');
    await user.click(screen.getByRole('button', { name: /Cafés/ }));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await screen.findByText(/Gasto guardado/);
    await screen.findByRole('region', { name: 'Gastado este mes' });
    if (before >= 100) expect(cents(total())).toBe(before - 100);
    else expect(await screen.findByText(/Hoy te has pasado/)).toBeTruthy();
  });

  it('un mes pasado muestra su cierre, no lo que puedes gastar', async () => {
    const user = await openDemo();
    await user.click(screen.getByRole('button', { name: 'Mes anterior' }));
    const card = await screen.findByRole('region', { name: /^Gastado en .* Mes cerrado$/ });
    expect(screen.queryByText(/puedes gastar/i)).toBeNull();
    expect(within(card).getByText(/\d €$/, { selector: '.summary-total' })).toBeTruthy();
    expect(within(card).getByText(/presupuesto/)).toBeTruthy();
  });

  it('Inicio enseña 4 categorías y se puede desplegar el resto', async () => {
    midMonth();
    const user = await openDemo();
    const region = await screen.findByRole('region', { name: 'Por categoría' });
    expect(within(region).getAllByRole('listitem')).toHaveLength(4);
    await user.click(within(region).getByRole('button', { name: /^Ver todas \(\d+\)$/ }));
    expect(within(region).getAllByRole('listitem').length).toBeGreaterThan(4);
    await user.click(within(region).getByRole('button', { name: 'Ver menos' }));
    expect(within(region).getAllByRole('listitem')).toHaveLength(4);
  });

  it('un cobro de recurrente hoy no se come el cupo de hoy', async () => {
    midMonth();
    await openDemo();
    await screen.findByRole('region', { name: 'Gastado este mes' });
    // Cupo de hoy con signo: según el día, la demo puede ir ya pasada («Hoy te has pasado X»).
    const total = () => {
      const p = screen
        .getByRole('region', { name: 'Gastado este mes' })
        .querySelector('.today-left');
      const value = cents(p?.textContent ?? '0');
      return p?.classList.contains('status-over') ? -value : value;
    };
    const before = total();
    const db = new FinanzasDB(DB_NAMES.demo, false);
    const today = todayISO();
    await db.expenses.put({
      id: `prueba-${today}`,
      date: today,
      amount: 100,
      categoryId: 'cafes',
      note: '',
      recurringId: 'prueba',
      createdAt: `${today}T08:00:00.000Z`,
      updatedAt: `${today}T08:00:00.000Z`,
      deleted: false,
    });
    await waitFor(() => expect(total()).not.toBe(before));
    // El euro sale del mes y se reparte entre los días que quedan; no se resta entero de hoy.
    const drop = before - total();
    expect(drop).toBeGreaterThan(0);
    expect(drop).toBeLessThan(100);
  });

  it('con objetivo pero sin ingresos ni presupuesto, pide apuntar ingresos', async () => {
    await openDemo();
    await screen.findByRole('region', { name: 'Gastado este mes' });
    const db = new FinanzasDB(DB_NAMES.demo, false);
    await db.budgets.clear();
    await db.incomes.clear();
    expect(await screen.findByText(/Apunta tus ingresos del mes/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Fijar objetivo de ahorro' })).toBeNull();
  });

  it('sin presupuesto ni objetivo, Inicio deja fijar el objetivo de ahorro', async () => {
    const user = await openDemo();
    await screen.findByRole('region', { name: 'Gastado este mes' });
    const db = new FinanzasDB(DB_NAMES.demo, false);
    await db.budgets.clear();
    await setSetting(db, SAVINGS_GOAL_KEY, null);
    expect(await screen.findByRole('button', { name: 'Crear presupuesto' })).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: 'Fijar objetivo de ahorro' }));
    expect(await screen.findByRole('dialog', { name: 'Objetivo de ahorro mensual' })).toBeTruthy();
  });

  it('en Presupuesto, sin fijar se ve la media de los meses anteriores como referencia', async () => {
    midMonth();
    const user = await openDemo();
    const db = new FinanzasDB(DB_NAMES.demo, false);
    const month = todayISO().slice(0, 7);
    const current = await db.budgets.where('month').equals(month).toArray();
    const [kept, ...cleared] = current;
    await db.budgets.bulkDelete(cleared.map((b) => b.id));
    await user.click(screen.getByRole('link', { name: 'Presupuesto' }));

    expect((await screen.findAllByText(/^Media 3 meses: /)).length).toBeGreaterThan(0);
    // El campo vacío muestra la media redondeada; Tab la fija como presupuesto.
    const suggested = screen
      .getAllByRole('textbox')
      .filter((i): i is HTMLInputElement => /^\d[\d.]*$/.test(i.getAttribute('placeholder') ?? ''));
    expect(suggested.length).toBeGreaterThan(0);
    const first = suggested[0]!;
    const second = suggested[1];
    const expected = first.placeholder;
    await user.click(first);
    await user.tab();
    await waitFor(() => expect(first.value).toBe(expected));
    // Salir tocando en otro sitio no la fija.
    if (second) {
      await user.click(second);
      await user.click(document.body);
      expect(second.value).toBe('');
    }
    // La categoría que conserva el presupuesto sigue mostrando gastado / presupuesto.
    expect(kept).toBeTruthy();
    expect(screen.getAllByText(/^(Quedan|Te pasas) /).length).toBeGreaterThan(0);
  });

  it('en Detalles, «Tu dinero» suma el saldo de cuentas y lo invertido', async () => {
    const user = await openDemo();
    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    await user.click(within(nav).getByRole('link', { name: 'Detalles' }));
    const card = await screen.findByRole('region', { name: 'Tu dinero' });
    const row = (label: string) =>
      cents(
        within(card).getByText(label).closest('.stat-row')!.querySelector('.stat-value')!
          .firstChild!.textContent!,
      );
    const total = () => cents(card.querySelector('.summary-total')!.textContent!);
    // La demo trae un saldo inventado.
    expect(total()).toBe(row('En cuentas') + row('Invertido (valor hoy)'));
    await user.click(within(card).getByRole('button', { name: /^En cuentas: .* Ajustar saldo$/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Saldo de tus cuentas' });
    const input = within(dialog).getByLabelText(/Saldo de hoy/);
    await user.clear(input);
    await user.type(input, '1000');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await screen.findByText(/Saldo guardado/);
    await waitFor(() => expect(row('En cuentas')).toBe(100000));
    expect(total()).toBe(100000 + row('Invertido (valor hoy)'));
  });

  it('en Detalles el gasto por categoría se ve siempre en gráfico circular', async () => {
    const user = await openDemo();
    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    await user.click(within(nav).getByRole('link', { name: 'Detalles' }));
    const region = await screen.findByRole('region', { name: 'Por categoría' });
    expect(within(region).getByRole('img', { name: /Gráfico circular/ })).toBeTruthy();
    expect(within(region).queryByRole('radio')).toBeNull();
    const amounts = within(region)
      .getAllByRole('listitem')
      .map((li) => li.querySelector('.amount')!.textContent!);
    const cents = amounts.map((a) => Number(a.replace(/[^\d,]/g, '').replace(',', '.')));
    expect(cents).toEqual([...cents].sort((a, b) => b - a));
  });

  it('el + abre siempre un gasto; el selector lo cambia a ingreso', async () => {
    const user = await openDemo();
    await user.click(screen.getByRole('button', { name: 'Añadir gasto' }));
    expect(await screen.findByRole('heading', { name: 'Nuevo gasto' })).toBeTruthy();
    expect((screen.getByRole('radio', { name: 'Gasto' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('button', { name: /Cafés/ })).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'Ingreso' }));
    expect(screen.getByRole('heading', { name: 'Nuevo ingreso' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Cafés/ })).toBeNull();
    await user.type(screen.getByLabelText(/Importe/), '45');
    await user.type(screen.getByLabelText('Nota'), 'Bizum');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(/Ingreso guardado/)).toBeTruthy();
    expect(await screen.findAllByText('+45,00 €')).not.toHaveLength(0);
  });

  it('al pulsar una categoría se ven solo sus gastos', async () => {
    const user = await openDemo();
    const bars = await screen.findByRole('region', { name: 'Por categoría' }).catch(() => null);
    const scope = bars ?? document.body;
    const first = within(scope as HTMLElement).getAllByRole('button')[0]!;
    const name = first.querySelector('.cat-bar-name')!.textContent!;
    await user.click(first);
    expect(await screen.findByRole('heading', { name })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Volver' })).toBeTruthy();
  });

  it('apunta un gasto en tres pasos: importe, categoría y guardar', async () => {
    const user = await openDemo();
    await user.click(screen.getByRole('button', { name: 'Añadir gasto' }));
    await user.type(await screen.findByLabelText(/Importe/), '12,34');
    await user.click(screen.getByRole('button', { name: /Cafés/ }));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(/Gasto guardado/)).toBeTruthy();
    expect(await screen.findAllByText('12,34 €')).not.toHaveLength(0);
  });

  it('busca gastos e ingresos en todos los meses', async () => {
    const user = await openDemo();
    const box = () => screen.getByLabelText('Buscar movimientos');
    await user.type(box(), 'mercadona');
    expect(await screen.findByText(/\d+ resultados/)).toBeTruthy();
    await user.clear(box());
    await user.type(box(), 'nómina');
    expect(await screen.findByText(/\d+ resultados?/)).toBeTruthy();
    expect((await screen.findAllByText(/^\+[\d.]+,\d{2} €$/)).length).toBeGreaterThan(0);
    await user.clear(box());
    await user.type(box(), 'zzzz');
    expect(await screen.findByText(/Ningún movimiento coincide/)).toBeTruthy();
  });

  it('filtra Movimientos por gastos o ingresos, también al buscar', async () => {
    const user = await openDemo();
    const earned = () => screen.queryAllByLabelText(/^Ingresado/);
    const spent = () => screen.queryAllByLabelText(/^Total del día/);
    expect(spent().length).toBeGreaterThan(0);
    await user.click(screen.getByRole('radio', { name: 'Ingresos' }));
    expect(spent().length).toBe(0);
    expect(earned().length).toBeGreaterThan(0);
    await user.click(screen.getByRole('radio', { name: 'Gastos' }));
    expect(earned().length).toBe(0);
    expect(spent().length).toBeGreaterThan(0);
    await user.type(screen.getByLabelText('Buscar movimientos'), 'nómina');
    expect(await screen.findByText(/Ningún gasto coincide/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Buscar en todo' }));
    expect(screen.getByRole('radio', { name: 'Todo' })).toHaveProperty('checked', true);
    expect(await screen.findByText(/\d+ resultados?/)).toBeTruthy();
  });

  it('enseña la cartera de inversiones y el detalle de un fondo', async () => {
    const user = await openDemo();
    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    await user.click(within(nav).getByRole('link', { name: 'Inversiones' }));
    expect(await screen.findByText('Valor de tu cartera')).toBeTruthy();
    // La pantalla se descarga aparte y sus datos pueden llegar un instante después.
    expect(await screen.findByText(/Proyección/)).toBeTruthy();
    expect(screen.getByRole('img', { name: /Gráfica de la proyección/ })).toBeTruthy();
    const total = () => screen.getByText(/^Dentro de \d+ años?/).nextSibling?.textContent;
    const before = total();
    const monthly = screen.getByLabelText('Aportación mensual');
    await user.clear(monthly);
    await user.type(monthly, '1000{Enter}');
    expect(await screen.findByRole('button', { name: 'Usar la media' })).toBeTruthy();
    expect(total()).not.toBe(before);
    await user.click(screen.getByRole('button', { name: 'Usar la media' }));
    expect(total()).toBe(before);
    const rate = screen.getByLabelText('Rentabilidad anual');
    await user.clear(rate);
    await user.type(rate, '5{Enter}');
    expect(await screen.findByRole('button', { name: /Volver al 8/ })).toBeTruthy();
    expect(total()).not.toBe(before);
    await user.click(screen.getByRole('button', { name: /Volver al 8/ }));
    expect(total()).toBe(before);
    fireEvent.change(screen.getByRole('slider', { name: 'Año de la proyección' }), {
      target: { value: '20' },
    });
    expect(screen.getByText(/^Dentro de 20 años/)).toBeTruthy();
    await user.click(await screen.findByText('WisdomTree Physical Bitcoin'));
    expect(await screen.findByText('GB00BJYDH287')).toBeTruthy();
    expect(screen.getAllByText(/Compra ·/).length).toBe(18);
  });

  it('el botón + de Recurrentes abre el formulario sin bajar por la lista', async () => {
    const user = await openDemo();
    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    await user.click(within(nav).getByRole('link', { name: 'Recurrentes' }));
    expect(await screen.findByText(/Pagas .* al año/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Añadir recurrente' }));
    expect(await screen.findByRole('heading', { name: 'Nuevo recurrente' })).toBeTruthy();
  });

  it('en iPhone explica cómo instalarla; se puede cerrar y queda en Ajustes', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    );
    resetInstallForTests();
    const user = await openDemo();
    const card = await screen.findByRole('region', { name: 'Instala Ducado en tu iPhone' });
    expect(within(card).getByText(/Añadir a pantalla de inicio/)).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: 'No mostrar más' }));
    expect(screen.queryByRole('region', { name: 'Instala Ducado en tu iPhone' })).toBeNull();
    expect(localStorage.getItem('finanzas.installDismissed')).toBe('1');
    await user.click(screen.getByRole('button', { name: 'Ajustes' }));
    await user.click(await screen.findByRole('button', { name: 'Instalar la app' }));
    expect(
      await screen.findByRole('heading', { name: 'Instala Ducado en tu iPhone' }),
    ).toBeTruthy();
    vi.restoreAllMocks();
  });

  it('en un navegador de escritorio no aparece el aviso de instalar', async () => {
    resetInstallForTests();
    await openDemo();
    expect(screen.queryByRole('region', { name: /^Instala Ducado/ })).toBeNull();
  });
});
