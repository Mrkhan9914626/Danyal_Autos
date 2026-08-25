import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { CollectionsChart } from '../components/CollectionsChart';
import type { DashboardView } from '../../main/services/dashboard';

export function Dashboard(): JSX.Element {
  const [view, setView] = useState<DashboardView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load(): Promise<void> {
      try {
        setView(await api.getDashboard());
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
    void load();
  }, []);

  if (!view) {
    return <p className={error ? 'error' : 'empty'}>{error ?? 'Loading…'}</p>;
  }

  return (
    <div className="dash">
      <h2>Dashboard</h2>

      <div className="dash-stats">
        <div className="dash-stat dash-stat-profit">
          <div className="dash-stat-label">Expected Profit</div>
          <strong className="dash-stat-figure"><Money amount={view.expectedProfit} /></strong>
          <div className="dash-stat-hint">across {view.activeSaleCount} active sales</div>
        </div>
        <div className="dash-stat dash-stat-capital">
          <div className="dash-stat-label">Capital Tied Up</div>
          <strong className="dash-stat-figure"><Money amount={view.capitalTiedUp} /></strong>
          <div className="dash-stat-hint">Baqaya Raqam still owed</div>
        </div>
        <div className="dash-stat dash-stat-today">
          <div className="dash-stat-label">Collected Today</div>
          <strong className="dash-stat-figure"><Money amount={view.today.total} /></strong>
          <div className="dash-stat-hint">
            Advances <Money amount={view.today.advance} /> · Installments{' '}
            <Money amount={view.today.installment} />
          </div>
        </div>
        <div className="dash-stat dash-stat-month">
          <div className="dash-stat-label">Collected This Month</div>
          <strong className="dash-stat-figure"><Money amount={view.month.total} /></strong>
          <div className="dash-stat-hint">
            Advances <Money amount={view.month.advance} /> · Installments{' '}
            <Money amount={view.month.installment} />
          </div>
        </div>
      </div>

      <CollectionsChart />
    </div>
  );
}
