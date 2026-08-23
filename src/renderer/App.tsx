import type { JSX } from 'react';
import { useState } from 'react';
import { Dashboard } from './screens/Dashboard';
import { Stock } from './screens/Stock';
import { NewSale } from './screens/NewSale';
import { Account } from './screens/Account';
import { RecordPayment } from './screens/RecordPayment';
import { Search } from './screens/Search';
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
  | 'settings';

const NAV: { screen: Screen; label: string }[] = [
  { screen: 'dashboard', label: 'Dashboard' },
  { screen: 'search', label: 'Search' },
  { screen: 'collections', label: 'Collections' },
  { screen: 'stock', label: 'Stock' },
  { screen: 'newSale', label: 'New Sale' },
  { screen: 'recordPayment', label: 'Record Payment' },
  { screen: 'dailyActivity', label: 'Daily Activity' },
  { screen: 'completedSales', label: 'Completed Sales' },
  { screen: 'settings', label: 'Settings' },
];

export function App(): JSX.Element {
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [saleId, setSaleId] = useState<number | null>(null);

  function openAccount(id: number): void {
    setSaleId(id);
    setScreen('account');
  }

  return (
    <div className="app">
      <nav className="nav">
        <div className="brand">Showroom</div>
        {NAV.map((item) => (
          <button
            key={item.screen}
            className={screen === item.screen ? 'nav-item nav-item-active' : 'nav-item'}
            onClick={() => setScreen(item.screen)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <main className="main">
        {screen === 'dashboard' && <Dashboard />}
        {screen === 'search' && <Search onOpenAccount={openAccount} />}
        {screen === 'stock' && <Stock />}
        {screen === 'newSale' && <NewSale onCreated={openAccount} />}
        {screen === 'recordPayment' && <RecordPayment onOpenAccount={openAccount} />}
        {screen === 'collections' && <Collections onOpenAccount={openAccount} />}
        {screen === 'dailyActivity' && <DailyActivity />}
        {screen === 'completedSales' && <CompletedSales onOpenAccount={openAccount} />}
        {screen === 'account' && saleId !== null && <Account saleId={saleId} />}
        {screen === 'account' && saleId === null && (
          <p className="empty">Pick a sale from Search to see its account.</p>
        )}
        {screen === 'settings' && <Settings />}
      </main>
    </div>
  );
}
