import { Suspense, useState } from 'react';
import { t } from './app/config';
import { usePath, ROUTES } from './app/router';
import { useSession } from './app/session';
import { BottomNav } from './components/BottomNav';
import { currentMonth } from './lib/dates';
import { ExpenseForm } from './screens/ExpenseForm';
import { Home } from './screens/Home';
import {
  Budget,
  Categories,
  CategoryExpenses,
  Details,
  HoldingDetail,
  Investments,
  Privacy,
  Recurring,
  Settings,
  usePrefetchScreens,
} from './screens/lazy';
import { Welcome } from './screens/Welcome';

export function App() {
  const path = usePath();
  const { mode, signOut } = useSession();
  const [month, setMonth] = useState(currentMonth);
  usePrefetchScreens(!!mode);

  if (path === ROUTES.privacy)
    return (
      <Suspense fallback={null}>
        <Privacy />
      </Suspense>
    );
  if (!mode) return <Welcome />;

  const editMatch = /^\/(gasto|ingreso)\/(.+)$/.exec(path);
  const categoryMatch = /^\/categoria\/(.+)$/.exec(path);
  const holdingMatch = /^\/inversiones\/(.+)$/.exec(path);
  let screen;
  let nav = true;
  if (path === ROUTES.add || editMatch) {
    screen = (
      <ExpenseForm
        key={editMatch?.[2] ?? 'new'}
        id={editMatch ? decodeURIComponent(editMatch[2]!) : null}
        kind={editMatch?.[1] === 'ingreso' ? 'income' : 'expense'}
      />
    );
    nav = false;
  } else if (categoryMatch) {
    screen = (
      <CategoryExpenses
        categoryId={decodeURIComponent(categoryMatch[1]!)}
        month={month}
        setMonth={setMonth}
      />
    );
    nav = false;
  } else if (path === ROUTES.details) screen = <Details month={month} setMonth={setMonth} />;
  else if (path === ROUTES.budget) screen = <Budget month={month} setMonth={setMonth} />;
  else if (path === ROUTES.recurring) screen = <Recurring />;
  else if (path === ROUTES.investments) screen = <Investments />;
  else if (holdingMatch) {
    const holdingId = decodeURIComponent(holdingMatch[1]!);
    screen = <HoldingDetail key={holdingId} id={holdingId} />;
    nav = false;
  } else if (path === ROUTES.settings) {
    screen = <Settings />;
    nav = false;
  } else if (path === ROUTES.categories) {
    screen = <Categories />;
    nav = false;
  } else screen = <Home month={month} setMonth={setMonth} />;

  return (
    <div className={`app${nav ? ' with-nav' : ''}${mode === 'demo' ? ' with-banner' : ''}`}>
      <a className="skip-link" href="#main">
        {t('common.skip')}
      </a>
      {mode === 'demo' && (
        <div className="demo-banner" role="note">
          <span>{t('demo.banner')}</span>
          <button type="button" className="link-btn" onClick={signOut}>
            {t('demo.exit')}
          </button>
        </div>
      )}
      <Suspense fallback={<main className="screen" id="main" />}>{screen}</Suspense>
      {nav && <BottomNav path={path} />}
    </div>
  );
}
