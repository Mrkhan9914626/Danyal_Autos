import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import type { CompletedSale } from '../../main/services/activity';
import type { SaleType } from '../../main/domain/types';

const TYPE_LABELS: Record<SaleType, string> = {
  cash: 'Cash',
  installment: 'Installment',
  muddat: 'Muddat Plan',
};

export function CompletedSales({
  onOpenAccount,
}: {
  onOpenAccount: (saleId: number) => void;
}): JSX.Element {
  const [rows, setRows] = useState<CompletedSale[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    api
      .completedSales()
      .then(setRows)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  const q = query.trim().toLowerCase();
  const visible = q
    ? rows.filter((row) =>
        [row.khataNumber, row.customerName, row.motorcycle, row.engineNo]
          .join(' ')
          .toLowerCase()
          .includes(q),
      )
    : rows;

  return (
    <>
      <h2>Completed Sales</h2>

      <input
        className="filter-bar"
        aria-label="Filter completed sales"
        placeholder="Search by khata no, customer, motorcycle or engine no"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {error && (
        <div className="panel">
          <p className="error">{error}</p>
        </div>
      )}

      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Khata Number</th><th>Customer</th><th>Motorcycle</th>
              <th>Engine No</th><th>Type</th>
              <th className="num">Sale Price</th>
              <th>Settled On</th><th>Chit</th><th />
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.saleId}>
                <td>{row.khataNumber}</td>
                <td>{row.customerName}</td>
                <td>{row.motorcycle}</td>
                <td>{row.engineNo}</td>
                <td>{TYPE_LABELS[row.type]}</td>
                <td className="num"><Money amount={row.salePrice} /></td>
                <td>{row.settledOn ?? '—'}</td>
                <td>{row.chitStatus === 'received' ? 'Received' : 'Pending'}</td>
                <td><button className="btn-outline btn-open" onClick={() => onOpenAccount(row.saleId)}>Open</button></td>
              </tr>
            ))}
            {visible.length === 0 && !error && (
              <tr><td colSpan={9} className="empty">{q ? 'No matching completed sales.' : 'No completed sales yet.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
