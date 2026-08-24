import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { BarRow } from '../components/BarRow';
import { Field } from '../components/Field';
import type { DashboardView } from '../../main/services/dashboard';

export function Dashboard(): JSX.Element {
  const [view, setView] = useState<DashboardView | null>(null);
  const [historyMonths, setHistoryMonths] = useState(12);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load(): Promise<void> {
      try {
        setView(await api.getDashboard({ historyMonths }));
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
    void load();
  }, [historyMonths]);

  if (!view) {
    return <p className={error ? 'error' : 'empty'}>{error ?? 'Loading…'}</p>;
  }

  const dayMax = Math.max(...view.dailyBreakdown.map((d) => d.total), 0);
  const monthMax = Math.max(...view.history.map((m) => m.total), 0);

  return (
    <>
      <h2>Dashboard</h2>

      <div className="panel">
        <div className="row">
          <div>
            <div className="field-label">Expected Profit</div>
            <strong className="figure"><Money amount={view.expectedProfit} /></strong>
            <div className="field-hint">across {view.activeSaleCount} active sales</div>
          </div>
          <div>
            <div className="field-label">Capital Tied Up</div>
            <strong className="figure"><Money amount={view.capitalTiedUp} /></strong>
            <div className="field-hint">Baqaya Raqam still owed</div>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="row">
          <div>
            <div className="field-label">Collected Today</div>
            <strong className="figure"><Money amount={view.today.total} /></strong>
            <div className="field-hint">
              Advances <Money amount={view.today.advance} /> · Installments{' '}
              <Money amount={view.today.installment} />
            </div>
          </div>
          <div>
            <div className="field-label">Collected This Month</div>
            <strong className="figure"><Money amount={view.month.total} /></strong>
            <div className="field-hint">
              Advances <Money amount={view.month.advance} /> · Installments{' '}
              <Money amount={view.month.installment} />
            </div>
          </div>
        </div>
      </div>

      <div className="panel">
        <h3>Collections Day by Day</h3>
        {view.dailyBreakdown.map((day) => (
          <BarRow key={day.date} label={day.date.slice(8)} value={day.total} max={dayMax} />
        ))}
      </div>

      <div className="panel">
        <h3>Monthly History</h3>
        <Field label="History">
          <select
            aria-label="History"
            value={historyMonths}
            onChange={(e) => setHistoryMonths(Number(e.target.value))}
          >
            <option value="6">6 months</option>
            <option value="12">12 months</option>
            <option value="24">24 months</option>
          </select>
        </Field>
        {view.history.map((month) => (
          <BarRow key={month.month} label={month.month} value={month.total} max={monthMax} />
        ))}
      </div>
    </>
  );
}
