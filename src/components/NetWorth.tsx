import { ChevronRight } from 'lucide-react';
import { memo, useEffect, useState, type FormEvent } from 'react';
import { currencySymbol, fmt, settings, t } from '../app/config';
import { useMovementsSince, usePortfolio, useSetting } from '../app/data';
import { useDb } from '../app/session';
import { useToast } from '../app/toast';
import { refreshPrices } from '../data/prices';
import { setSetting } from '../data/repo';
import { portfolioSummary } from '../domain/investments';
import {
  CASH_BALANCE_KEY,
  cashAnchorToText,
  cashBalance,
  parseCashAnchor,
  type CashAnchor,
} from '../domain/networth';
import type { Cents } from '../domain/types';
import { todayISO } from '../lib/dates';
import { centsToInput, parseAmount } from '../lib/money';
import { Sheet } from './Sheet';

const gainClass = (cents: number) => (cents === 0 ? 'muted' : 'status-ok');

/**
 * «Tu dinero»: lo que tienes en cuentas (el saldo que indicaste más lo apuntado desde entonces)
 * más el valor actual de tus inversiones.
 */
function NetWorthView() {
  const db = useDb();
  const anchorText = useSetting(CASH_BALANCE_KEY);
  const anchor = parseCashAnchor(anchorText);
  const movements = useMovementsSince(anchor?.date ?? null);
  const { holdings, ops, positions } = usePortfolio();
  const [editing, setEditing] = useState(false);
  const today = todayISO();

  const hasInvestments = (holdings?.length ?? 0) > 0;
  useEffect(() => {
    if (hasInvestments) void refreshPrices(db);
  }, [db, hasInvestments]);

  if (anchorText === undefined || movements === undefined || ops === undefined) return null;

  const inv = portfolioSummary(positions, ops, today);
  const cash = anchor ? cashBalance(anchor, { ...movements, ops }) : null;

  return (
    <section className="card summary networth" aria-labelledby="networth">
      <p id="networth" className="summary-label">
        {t('worth.title')}
      </p>
      {cash !== null ? (
        <p className={`summary-total amount${cash + inv.value < 0 ? ' status-over' : ''}`}>
          {fmt.money(cash + inv.value)}
        </p>
      ) : (
        <p className="hint">{t('worth.needCash')}</p>
      )}
      <div className="available-stats">
        <button
          type="button"
          className="stat-row stat-row-btn"
          aria-label={
            cash === null ? t('worth.setCash') : t('worth.adjustLabel', { amount: fmt.money(cash) })
          }
          onClick={() => setEditing(true)}
        >
          <span className="stat-label">{t('worth.cash')}</span>
          <span
            className={`stat-value amount${cash === null ? ' muted' : cash < 0 ? ' status-over' : ''}`}
          >
            {cash === null ? t('worth.setCash') : fmt.money(cash)}
          </span>
          <ChevronRight className="cat-bar-chevron" size={18} aria-hidden />
        </button>
        {hasInvestments && (
          <div className="stat-row">
            <span className="stat-label">{t('worth.invested')}</span>
            <span className="stat-value amount">
              {fmt.money(inv.value)}{' '}
              <span className={`networth-gain ${gainClass(inv.gain)}`}>
                ({fmt.signedMoney(inv.gain)})
              </span>
            </span>
          </div>
        )}
      </div>
      {anchor && (
        <p className="hint">
          {t('worth.since', { amount: fmt.money(anchor.amount), date: fmt.date(anchor.date) })}
        </p>
      )}
      <CashSheet open={editing} onClose={() => setEditing(false)} anchor={anchor} current={cash} />
    </section>
  );
}

function CashSheet({
  open,
  onClose,
  anchor,
  current,
}: {
  open: boolean;
  onClose: () => void;
  anchor: CashAnchor | null;
  current: Cents | null;
}) {
  return (
    <Sheet title={t('worth.sheetTitle')} open={open} onClose={onClose}>
      <CashForm key={String(open)} anchor={anchor} current={current} onDone={onClose} />
    </Sheet>
  );
}

function CashForm({
  anchor,
  current,
  onDone,
}: {
  anchor: CashAnchor | null;
  current: Cents | null;
  onDone: () => void;
}) {
  const db = useDb();
  const toast = useToast();
  const [value, setValue] = useState(
    current === null ? '' : centsToInput(current, settings.locale),
  );
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = value.trim();
    const negative = text.startsWith('-');
    const cents = parseAmount(negative ? text.slice(1) : text);
    if (cents === null) return setError(t('worth.invalid'));
    const next: CashAnchor = {
      amount: negative ? -cents : cents,
      date: todayISO(),
      at: new Date().toISOString(),
    };
    await setSetting(db, CASH_BALANCE_KEY, cashAnchorToText(next));
    toast(t('worth.saved'));
    onDone();
  };

  return (
    <form className="form" onSubmit={submit} noValidate>
      <p className="hint">{t('worth.hint')}</p>
      <label className="field">
        <span>{t('worth.cashToday')}</span>
        <span className="money-input wide">
          <input
            inputMode="decimal"
            autoComplete="off"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <span aria-hidden className="currency">
            {currencySymbol}
          </span>
        </span>
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        {anchor && (
          <button
            type="button"
            className="btn btn-danger-outline"
            onClick={async () => {
              await setSetting(db, CASH_BALANCE_KEY, null);
              toast(t('worth.removed'));
              onDone();
            }}
          >
            {t('worth.remove')}
          </button>
        )}
        <button type="submit" className="btn btn-primary grow">
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}

/** Memorizado: Detalles se vuelve a pintar cada vez que llega uno de sus datos. */
export const NetWorth = memo(NetWorthView);
