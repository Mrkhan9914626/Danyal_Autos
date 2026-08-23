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

  useEffect(() => {
    void api.completedSales().then(setRows);
  }, []);

  return (
    <>
      <h2>Completed Sales</h2>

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
            {rows.map((row) => (
              <tr key={row.saleId}>
                <td>{row.khataNumber}</td>
                <td>{row.customerName}</td>
                <td>{row.motorcycle}</td>
                <td>{row.engineNo}</td>
                <td>{TYPE_LABELS[row.type]}</td>
                <td className="num"><Money amount={row.salePrice} /></td>
                <td>{row.settledOn ?? '—'}</td>
                <td>{row.chitStatus === 'received' ? 'Received' : 'Pending'}</td>
                <td><button onClick={() => onOpenAccount(row.saleId)}>Open</button></td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={9} className="empty">No completed sales yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
