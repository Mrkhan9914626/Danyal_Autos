import type { JSX } from 'react';
import { useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Dashboard } from './screens/Dashboard';
import { Stock } from './screens/Stock';
import { NewSale } from './screens/NewSale';
import { Account } from './screens/Account';
import { RecordPayment } from './screens/RecordPayment';
import { Search } from './screens/Search';
import { CustomerProfile } from './screens/CustomerProfile';
import { Settings } from './screens/Settings';
import { Collections } from './screens/Collections';
import { DailyActivity } from './screens/DailyActivity';
import { CompletedSales } from './screens/CompletedSales';

export type Screen =
  | 'dashboard'
  | 'stock'
  | 'newSale'
  | 'account'
  | 'recordPayment'
  | 'collections'
  | 'dailyActivity'
  | 'completedSales'
  | 'search'
  | 'customerProfile'
  | 'settings';

/**
 * Every screen's name in one place: the menu reads it, and so does the error
 * panel when a screen fails to draw. Account and Customer are reached from
 * other screens rather than the menu, which is why NAV is a shorter list.
 */
const SCREEN_LABELS: Record<Screen, string> = {
  dashboard: 'Dashboard',
  search: 'Customers',
  collections: 'Alerts',
  stock: 'Stock',
  newSale: 'New Sale',
  recordPayment: 'Record Payment',
  dailyActivity: 'Daily Activity',
  completedSales: 'Completed Sales',
  settings: 'Settings',
  account: 'This account',
  customerProfile: 'This customer',
};

const NAV: Screen[] = [
  'dashboard',
  'search',
  'collections',
  'stock',
  'newSale',
  'recordPayment',
  'dailyActivity',
  'completedSales',
  'settings',
];

export function App(): JSX.Element {
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [saleId, setSaleId] = useState<number | null>(null);
  const [personId, setPersonId] = useState<number | null>(null);

  function openAccount(id: number): void {
    setSaleId(id);
    setScreen('account');
  }

  function openCustomer(id: number): void {
    setPersonId(id);
    setScreen('customerProfile');
  }

  return (
    <div className="app">
      <nav className="nav">
        <div className="brand">Showroom</div>
        {NAV.map((item) => (
          <button
            key={item}
            className={screen === item ? 'nav-item nav-item-active' : 'nav-item'}
            onClick={() => setScreen(item)}
          >
            {SCREEN_LABELS[item]}
          </button>
        ))}
      </nav>

      {/*
        Keyed by screen so moving to another one mounts a fresh boundary: a
        screen that broke is forgotten as soon as the owner navigates away,
        rather than staying broken until the app restarts. The menu sits
        outside it and keeps working either way.
      */}
      <main className="main">
        <ErrorBoundary key={screen} where={SCREEN_LABELS[screen]}>
          {screen === 'dashboard' && <Dashboard />}
          {screen === 'search' && <Search onOpenAccount={openAccount} onOpenCustomer={openCustomer} />}
          {screen === 'stock' && <Stock />}
          {screen === 'newSale' && <NewSale onCreated={openAccount} />}
          {screen === 'recordPayment' && <RecordPayment onOpenAccount={openAccount} />}
          {screen === 'collections' && <Collections onOpenAccount={openAccount} />}
          {screen === 'dailyActivity' && <DailyActivity />}
          {screen === 'completedSales' && <CompletedSales onOpenAccount={openAccount} />}
          {screen === 'account' && saleId !== null && (
            <Account
              saleId={saleId}
              onDeleted={() => {
                setSaleId(null);
                setPersonId(null);
                setScreen('search');
              }}
            />
          )}
          {screen === 'account' && saleId === null && (
            <p className="empty">Pick a sale from Customers to see its account.</p>
          )}
          {screen === 'customerProfile' && personId !== null && (
            <CustomerProfile personId={personId} onOpenAccount={openAccount} />
          )}
          {screen === 'customerProfile' && personId === null && (
            <p className="empty">Pick a customer to see their record.</p>
          )}
          {screen === 'settings' && <Settings />}
        </ErrorBoundary>
      </main>
    </div>
  );
}
