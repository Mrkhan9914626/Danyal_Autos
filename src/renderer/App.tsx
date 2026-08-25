import type { JSX } from 'react';
import { useState } from 'react';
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

const NAV: { screen: Screen; label: string }[] = [
  { screen: 'dashboard', label: 'Dashboard' },
  { screen: 'search', label: 'Customers' },
  { screen: 'collections', label: 'Alerts' },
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
        {screen === 'search' && <Search onOpenAccount={openAccount} onOpenCustomer={openCustomer} />}
        {screen === 'stock' && <Stock />}
        {screen === 'newSale' && <NewSale onCreated={openAccount} />}
        {screen === 'recordPayment' && <RecordPayment onOpenAccount={openAccount} />}
        {screen === 'collections' && <Collections onOpenAccount={openAccount} />}
        {screen === 'dailyActivity' && <DailyActivity />}
        {screen === 'completedSales' && <CompletedSales onOpenAccount={openAccount} />}
        {screen === 'account' && saleId !== null && <Account saleId={saleId} />}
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
      </main>
    </div>
  );
}
