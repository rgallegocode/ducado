import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { SessionProvider } from './app/session';
import { ToastProvider } from './app/toast';
import { reloadWhenHidden } from './lib/update';
import { trackKeyboard } from './lib/viewport';
import { currencyBefore } from './app/config';
import { currentLanguage } from './i18n/language';
// Fuentes alojadas en la app (sin peticiones a terceros y disponibles sin conexión).
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/newsreader/latin-500.css';
import '@fontsource/newsreader/latin-600.css';
import './styles.css';

// Una versión nueva se aplica al dejar la app en segundo plano, no en mitad de su uso.
registerSW({ immediate: true, onNeedReload: () => reloadWhenHidden() });
trackKeyboard();
document.documentElement.lang = currentLanguage;
// Los campos de importe colocan el símbolo de la moneda donde lo pone el idioma (ver styles.css).
document.documentElement.dataset.currency = currencyBefore ? 'before' : 'after';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionProvider>
      <ToastProvider>
        <App />
      </ToastProvider>
    </SessionProvider>
  </StrictMode>,
);
