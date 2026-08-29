import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import type { PersonRow } from '../../main/repositories/people';
import type { CustomerHistory } from '../../main/services/customerHistory';

/**
 * A read-only look at one person and everything they have bought. Correcting
 * their details or removing them is done from the account of one of their
 * sales, where the contract those details belong to is on screen beside them.
 */
export function CustomerProfile({
  personId,
  onOpenAccount,
}: {
  personId: number;
  onOpenAccount: (saleId: number) => void;
}): JSX.Element {
  const [person, setPerson] = useState<PersonRow | null>(null);
  const [history, setHistory] = useState<CustomerHistory | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      Promise.all([api.getPerson({ personId }), api.customerHistory({ personId })])
        .then(([personResult, historyResult]) => {
          setPerson(personResult);
          setHistory(historyResult);
        })
        .catch((err) => setError(err instanceof Error ? err.message : String(err))),
    [personId],
  );

  useEffect(() => {
    setPerson(null);
    setHistory(null);
    setError(null);

    void load();
  }, [load]);

  if (error) return <p className="error">{error}</p>;
  if (!person) return <p className="empty">Loading…</p>;

  // Late payments and extensions can only happen on a khata. A customer who
  // has only ever paid cash has no such record, so the two columns are left
  // out entirely rather than shown as a row of zeroes.
  const showCreditColumns = history?.contracts.some((c) => c.type === 'installment') ?? false;

  return (
    <>
      <h2>{person.name}</h2>

      <div className="panel">
        <div className="row">
          <div>
            <div className="field-label">Father Name</div>
            <div>{person.fatherName ?? '—'}</div>
          </div>
          <div>
            <div className="field-label">CNIC</div>
            <div>{person.cnic ?? '—'}</div>
          </div>
          <div>
            <div className="field-label">Phone</div>
            <div>{person.phone ?? '—'}</div>
          </div>
          <div>
            <div className="field-label">Address</div>
            <div>{person.address ?? '—'}</div>
          </div>
        </div>
        {!person.cnicFrontPath && <p className="field-hint">No CNIC image on file.</p>}
        {person.notes && <p className="field-hint">{person.notes}</p>}
      </div>

      {history && (
        <div className="panel">
          <h3>Customer History</h3>

          {history.everDefaulted && (
            <p className="error">This customer has been a defaulter before.</p>
          )}

          <div className="row">
            <div>
              <div className="field-label">Paid With Us, All Time</div>
              <strong><Money amount={history.totalPaid} /></strong>
            </div>
            <div>
              <div className="field-label">Still Owed, All Contracts</div>
              <strong><Money amount={history.totalOutstanding} /></strong>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th>Khata</th><th>Date</th><th>Motorcycle</th>
                <th className="num">Price</th>
                {showCreditColumns && <th className="num">Late</th>}
                {showCreditColumns && <th className="num">Extensions</th>}
                <th className="pad-left">Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {history.contracts.map((contract) => (
                <tr key={contract.saleId}>
                  <td>{contract.khataNumber}</td>
                  <td>{contract.saleDate}</td>
                  <td>{contract.motorcycle}</td>
                  <td className="num"><Money amount={contract.salePrice} /></td>
                  {showCreditColumns && (
                    <td className="num">
                      {contract.type === 'installment' ? contract.latePaymentCount : '—'}
                    </td>
                  )}
                  {showCreditColumns && (
                    <td className="num">
                      {contract.type === 'installment' ? contract.extensionCount : '—'}
                    </td>
                  )}
                  <td className="pad-left">{contract.isComplete ? 'Settled' : 'Active'}</td>
                  <td>
                    <button className="btn-outline btn-open" onClick={() => onOpenAccount(contract.saleId)}>
                      Open
                    </button>
                  </td>
                </tr>
              ))}
              {history.contracts.length === 0 && (
                <tr>
                  <td colSpan={showCreditColumns ? 8 : 6} className="empty">
                    This person has no purchases of their own yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
