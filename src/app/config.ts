import { getMessages, getPrivacy, translate, type MessageKey } from '../i18n';
import { currentLanguage, localeFor } from '../i18n/language';
import {
  formatDate,
  formatDayHeading,
  formatMoney,
  formatMonth,
  formatPercent,
  formatPrice,
  formatSignedPercent,
  formatUnits,
  weekdayName,
} from '../lib/format';
import type { Cents, ISODate, MonthKey } from '../domain/types';

/**
 * Configuración regional del usuario. Todo el formateo pasa por aquí. El idioma se elige en Ajustes
 * (i18n/language.ts) y cambiarlo recarga la app, así que estos valores son fijos en cada carga.
 */
export const language = currentLanguage;
export const settings: { locale: string; currency: string } = {
  locale: localeFor(language),
  currency: 'EUR',
};

const messages = getMessages(language);
export const privacyText = getPrivacy(language);

export const t = (key: MessageKey, vars?: Record<string, string | number>) =>
  translate(messages, key, vars);

export const fmt = {
  money: (cents: Cents) => formatMoney(cents, settings),
  date: (date: ISODate) => formatDate(date, settings.locale),
  month: (month: MonthKey) => formatMonth(month, settings.locale),
  dayHeading: (date: ISODate) => formatDayHeading(date, settings.locale),
  percent: (ratio: number) => formatPercent(ratio, settings.locale),
  weekday: (day: number) => weekdayName(day, settings.locale),
  price: (price: number) => formatPrice(price, settings),
  /** Importe redondeado a euros para gráficos: "1.234 €". */
  moneyShort: (cents: number) => moneyShortFormat().format(cents / 100),
  /** "nov" */
  monthShort: (month: string) =>
    monthShortFormat()
      .format(new Date(`${month}-15T12:00:00`))
      .replace('.', ''),
  units: (micro: number) => formatUnits(micro, settings.locale),
  signedPercent: (ratio: number) => formatSignedPercent(ratio, settings.locale),
  /** Importe con signo: "+12,30 €" / "−4,00 €". */
  signedMoney: (cents: number) =>
    (cents > 0 ? '+' : cents < 0 ? '−' : '') + formatMoney(Math.abs(cents), settings),
  time: (iso: string) => timeFormat().format(new Date(iso)),
};

/**
 * Crear un Intl.*Format cuesta mucho más que usarlo (en un móvil modesto, ~1 ms cada uno): los
 * gráficos llaman a estos formatos decenas de veces por pintada, así que se crean una vez.
 */
function once<T>(make: () => T): () => T {
  let value: T | undefined;
  return () => (value ??= make());
}
const moneyShortFormat = once(
  () =>
    new Intl.NumberFormat(settings.locale, {
      style: 'currency',
      currency: settings.currency,
      maximumFractionDigits: 0,
      useGrouping: 'always',
    } as Intl.NumberFormatOptions),
);
const monthShortFormat = once(() => new Intl.DateTimeFormat(settings.locale, { month: 'short' }));
const timeFormat = once(
  () =>
    new Intl.DateTimeFormat(settings.locale, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }),
);

const currencyParts = new Intl.NumberFormat(settings.locale, {
  style: 'currency',
  currency: settings.currency,
}).formatToParts(0);

/** Símbolo de la moneda configurada ("€"). */
export const currencySymbol =
  currencyParts.find((p) => p.type === 'currency')?.value ?? settings.currency;

/** Si el símbolo va delante del número en este idioma ("€12" en inglés, "12 €" en español). */
export const currencyBefore = currencyParts.findIndex((p) => p.type === 'currency') === 0;

export const REPO_URL = 'https://github.com/rgallegocode/ducado';
/**
 * precios.json se publica junto a la app en GitHub Pages (mismo origen, funciona aunque el
 * repositorio sea privado). VITE_PRICES_URL permite apuntarlo a otro sitio.
 */
export const PRICES_URL =
  import.meta.env.VITE_PRICES_URL || `${import.meta.env.BASE_URL}precios.json`;
export const APP_VERSION = import.meta.env.PACKAGE_VERSION ?? '1.0.0';
