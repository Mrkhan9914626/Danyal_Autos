import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { Field } from '../components/Field';
import { DateInput } from '../components/DateInput';
import type { DayActivity as DayActivityData } from '../../main/services/activity';
import { todayLocal } from '../today';

const KIND_LABELS: Record<string, string> = {
  advance: 'Advance',
  installment: 'Installment',
  opening_balance: 'Opening Balance',
};

function timeOf(paidAt: string): string {
  return new Date(paidAt).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function DailyActivity(): JSX.Element {
  const [date, setDate] = useState(() => todayLocal());
  const [day, setDay] = useState<DayActivityData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    setError(null);
    api
      .dayActivity({ date })
      .then(setDay)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [date]);

  return (
    <>
      <h2>Daily Activity</h2>

      <div className="panel">
        <Field label="Date">
          <DateInput aria-label="Date" value={date} onChange={setDate} />
        </Field>
      </div>

      {error && (
        <div className="panel">
          <p className="error">{error}</p>
        </div>
      )}

      {day && !error && (
        <>
          <div className="panel">
            <div className="row">
              <div>
                <div className="field-label">Total Collected</div>
                <strong><Money amount={day.total} /></strong>
              </div>
              <div>
                <div className="field-label">Advances</div>
                <Money amount={day.advanceTotal} />
              </div>
              <div>
                <div className="field-label">Installments</div>
                <Money amount={day.installmentTotal} />
              </div>
            </div>
          </div>

          <div className="panel">
            <table>
              <thead>
                <tr>
                  <th>Time</th><th>Receipt No</th><th>Customer</th>
                  <th>Khata Number</th><th>Type</th><th>Method</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {day.payments.map((payment) => (
                  <tr key={payment.paymentId}>
                    <td>{timeOf(payment.paidAt)}</td>
                    <td>{payment.receiptNo}</td>
                    <td>{payment.customerName}</td>
                    <td>{payment.khataNumber}</td>
                    <td>{KIND_LABELS[payment.kind]}</td>
                    <td>{payment.method}</td>
                    <td className="num"><Money amount={payment.amount} /></td>
                  </tr>
                ))}
                {day.payments.length === 0 && (
                  <tr>
                    <td colSpan={7} className="empty">No payments were taken on this day.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
