import { useState } from 'react';
import { currencySymbol, settings } from '../app/config';
import type { Cents } from '../domain/types';
import { centsToInput, parseAmount } from '../lib/money';

/**
 * Campo de importe que guarda al salir (blur) o con Intro. Vacío = sin valor.
 * Con `suggestion`, el campo vacío la muestra en gris y Tab o Intro (el OK del teclado del móvil)
 * la fijan; salir tocando en otro sitio no la fija.
 */
export function MoneyInput({
  value,
  onCommit,
  label,
  placeholder = '—',
  suggestion = null,
  id,
}: {
  value: Cents | null;
  onCommit: (v: Cents | null) => void;
  label: string;
  placeholder?: string;
  suggestion?: Cents | null;
  id?: string;
}) {
  const [text, setText] = useState(value === null ? '' : centsToInput(value, settings.locale));
  // Si el valor cambia desde fuera (sincronización, copiar mes anterior), se refleja en el campo.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(value === null ? '' : centsToInput(value, settings.locale));
  }

  const commit = () => {
    const trimmed = text.trim();
    const next = trimmed === '' ? null : parseAmount(trimmed);
    if (trimmed !== '' && next === null) {
      setText(value === null ? '' : centsToInput(value, settings.locale));
      return;
    }
    if (next !== value) onCommit(next);
  };

  const acceptSuggestion = () => {
    if (suggestion === null || text.trim() !== '' || value !== null) return;
    setText(centsToInput(suggestion, settings.locale));
    onCommit(suggestion);
  };

  return (
    <span className="money-input">
      <input
        id={id}
        inputMode="decimal"
        enterKeyHint="done"
        aria-label={label}
        placeholder={
          suggestion !== null
            ? new Intl.NumberFormat(settings.locale, { maximumFractionDigits: 2 }).format(
                suggestion / 100,
              )
            : placeholder
        }
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Tab' && !e.shiftKey) acceptSuggestion();
          if (e.key === 'Enter') {
            acceptSuggestion();
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <span aria-hidden className="currency">
        {currencySymbol}
      </span>
    </span>
  );
}
