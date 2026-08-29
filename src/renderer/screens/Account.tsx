import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { StatusPill } from '../components/StatusPill';
import { Field } from '../components/Field';
import { DateInput } from '../components/DateInput';
import {
  NoOwnerPassword,
  PasswordGate,
  EditPeopleForm,
  DeleteConfirm,
} from '../components/PersonOwnerActions';
import type { OwnerAction } from '../components/PersonOwnerActions';
import type { AccountView } from '../../main/services/payments';
import type { CustomerHistory } from '../../main/services/customerHistory';
import type { PersonRow } from '../../main/repositories/people';
import type { CallRow } from '../../main/repositories/collectionCalls';

const KIND_LABELS: Record<string, string> = {
  advance: 'Advance',
  installment: 'Installment',
  opening_balance: 'Opening Balance',
};

const PASSWORD_KEY = 'dashboard_password';

const CALL_LABELS: Record<string, string> = {
  promised: 'Promised to pay',
  no_answer: 'No answer',
  refused: 'Refused',
  paid: 'Paid',
  other: 'Other',
};

function Person({ role, person }: { role: string; person: PersonRow | null }): JSX.Element {
  if (!person) {
    return (
      <div>
        <div className="field-label">{role}</div>
        <div className="empty">None</div>
      </div>
    );
  }
  return (
    <div>
      <div className="field-label">{role}</div>
      <div><strong>{person.name}</strong></div>
      {person.fatherName && <div className="field-hint">Father Name: {person.fatherName}</div>}
      {person.cnic && <div className="field-hint">CNIC: {person.cnic}</div>}
      {person.phone && <div className="field-hint">Phone: {person.phone}</div>}
      {!person.cnicFrontPath && <div className="field-hint">No CNIC image</div>}
    </div>
  );
}

export function Account({
  saleId,
  onDeleted,
}: {
  saleId: number;
  /** Deleting the customer takes this sale with it, so the screen must be left. */
  onDeleted: () => void;
}): JSX.Element {
  const [view, setView] = useState<AccountView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [calls, setCalls] = useState<CallRow[]>([]);
  const [history, setHistory] = useState<CustomerHistory | null>(null);
  const [extending, setExtending] = useState<number | null>(null);
  const [newDueDate, setNewDueDate] = useState('');
  const [extensionReason, setExtensionReason] = useState('');
  const [extensionError, setExtensionError] = useState<string | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const [chitError, setChitError] = useState<string | null>(null);
  const [expectedPassword, setExpectedPassword] = useState('');
  const [passwordLoadError, setPasswordLoadError] = useState<string | null>(null);
  /** The action waiting on the password panel. */
  const [asking, setAsking] = useState<OwnerAction | null>(null);
  /** The action the owner got past the password panel with, and the password they used. */
  const [open, setOpen] = useState<{ action: OwnerAction; password: string } | null>(null);
  /** Set when Edit or Delete was pressed but no owner password exists yet. */
  const [locked, setLocked] = useState(false);

  const reload = useCallback(async () => {
    try {
      const account = await api.getAccount({ saleId });
      setView(account);

      // A cash sale is chased by nobody and lends nothing, so neither the call
      // log nor the customer's credit record has anything to say about it.
      if (account.sale.type === 'cash') {
        setCalls([]);
        setHistory(null);
        return;
      }

      setCalls(await api.callHistory({ saleId }));
      setHistory(await api.customerHistory({ personId: account.customer.id }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [saleId]);

  useEffect(() => {
    setAsking(null);
    setOpen(null);
    setLocked(false);

    void reload();
  }, [reload]);

  useEffect(() => {
    // A password that cannot be read stays empty, which locks both actions
    // rather than opening them.
    void api
      .getSettings()
      .then((settings) => setExpectedPassword(settings[PASSWORD_KEY] ?? ''))
      .catch((err) => {
        setExpectedPassword('');
        setPasswordLoadError(err instanceof Error ? err.message : String(err));
      });
  }, []);

  if (!view) {
    return <p className={error ? 'error' : 'empty'}>{error ?? 'Loading…'}</p>;
  }

  // A cash sale is paid in full on the day it is made: no guarantor stands
  // behind it, no advance is separate from the price, no baqaya is left.
  const isCash = view.sale.type === 'cash';

  // The chit only reaches the customer after it reaches the showroom, so there
  // is nothing to hand over while the motorcycle's own chit is still pending.
  const companyChitInHand = view.motorcycle.chitStatus === 'received';

  async function saveExtension(installmentId: number): Promise<void> {
    setExtensionError(null);
    try {
      await api.grantExtension({
        installmentId,
        newDueDate,
        reason: extensionReason.trim() || null,
      });
      setExtending(null);
      setNewDueDate('');
      setExtensionReason('');
      await reload();
    } catch (err) {
      setExtensionError(err instanceof Error ? err.message : String(err));
    }
  }

  /**
   * With no password set there is nothing to prove the owner is the one at the
   * keyboard, so both actions are refused rather than waved through. The main
   * process refuses them too — this is only so the reason is shown up front
   * instead of after a filled-in form.
   */
  function start(action: OwnerAction): void {
    if (expectedPassword === '') {
      setLocked(true);
    } else {
      setAsking(action);
    }
  }

  async function markCustomerChitReceived(): Promise<void> {
    setChitError(null);
    try {
      await api.receiveCustomerChit({ saleId });
      await reload();
    } catch (err) {
      setChitError(err instanceof Error ? err.message : String(err));
    }
  }

  async function printContract(): Promise<void> {
    setPrintError(null);
    try {
      await api.printContract({ saleId });
    } catch (err) {
      setPrintError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <>
      <div className="header-row">
        <h2>{isCash ? 'Cash Sale' : 'Khata'} {view.sale.khataNumber}</h2>
        <div className="header-actions">
          <button className="btn-outline btn-open" onClick={() => void printContract()}>
            Print Contract
          </button>
          <button className="btn-outline btn-edit" onClick={() => start('edit')}>
            Edit
          </button>
          <button className="btn-outline btn-delete" onClick={() => start('delete')}>
            Delete
          </button>
        </div>
      </div>
      {printError && <p className="error">{printError}</p>}
      {error && <p className="error">{error}</p>}

      {locked && (
        <NoOwnerPassword loadError={passwordLoadError} onClose={() => setLocked(false)} />
      )}

      {asking && (
        <PasswordGate
          action={asking}
          expected={expectedPassword}
          onPass={(password) => {
            setOpen({ action: asking, password });
            setAsking(null);
          }}
          onCancel={() => setAsking(null)}
        />
      )}

      {open?.action === 'edit' && (
        <EditPeopleForm
          customer={view.customer}
          guarantor={view.guarantor}
          password={open.password}
          onSaved={() => {
            setOpen(null);
            void reload();
          }}
          onCancel={() => setOpen(null)}
        />
      )}

      {open?.action === 'delete' && (
        <DeleteConfirm
          person={view.customer}
          password={open.password}
          onDeleted={onDeleted}
          onCancel={() => setOpen(null)}
        />
      )}

      <div className="panel">
        <div className="row">
          <Person role="Customer" person={view.customer} />
          {(!isCash || view.guarantor) && <Person role="Guarantor" person={view.guarantor} />}
          <div>
            <div className="field-label">Motorcycle</div>
            <div><strong>{view.motorcycle.company} {view.motorcycle.model}</strong></div>
            <div className="field-hint">Engine No: {view.motorcycle.engineNo}</div>
            <div className="field-hint">Chassis No: {view.motorcycle.chassisNo}</div>
            <div className="field-hint">
              Company Chit: {view.motorcycle.chitStatus === 'received' ? 'received' : 'pending'}
            </div>
            <div className="field-hint">
              Customer Chit: {view.sale.chitReceived ? 'Received' : 'Not Received'}
            </div>
            {!view.sale.chitReceived && (
              <>
                <button
                  className="btn-outline btn-open btn-chit"
                  disabled={!companyChitInHand}
                  onClick={() => void markCustomerChitReceived()}
                >
                  Mark Chit Received
                </button>
                {!companyChitInHand && (
                  <div className="field-hint">
                    Waiting on the company chit for this motorcycle.
                  </div>
                )}
              </>
            )}
            {chitError && <p className="error">{chitError}</p>}
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="row">
          <div>
            <div className="field-label">Sale Price</div>
            <Money amount={view.sale.salePrice} />
          </div>
          {!isCash && (
            <>
              <div>
                <div className="field-label">Advance</div>
                <Money amount={view.sale.advanceAmount} />
              </div>
              <div>
                <div className="field-label">Baqaya Raqam</div>
                <strong><Money amount={view.outstanding} /></strong>
              </div>
            </>
          )}
          <div>
            <div className="field-label">Status</div>
            {isCash ? (
              <strong>Paid in Full</strong>
            ) : view.isComplete ? (
              <strong>Settled</strong>
            ) : view.isDefaulter ? (
              <strong className="error">Defaulter — {view.missedCount} missed</strong>
            ) : (
              <span>{view.missedCount} missed</span>
            )}
          </div>
        </div>

        {view.unappliedCredit > 0 && (
          <p className="field-hint">
            Credit in hand: <Money amount={view.unappliedCredit} />
          </p>
        )}
      </div>

      {view.installments.length > 0 && (
        <div className="panel">
          <h3>Payment Schedule</h3>
          <table>
            <thead>
              <tr>
                <th>#</th><th>Due Date</th>
                <th className="num">Amount</th><th className="num">Paid</th>
                <th className="num">Shortfall</th><th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {view.installments.map((row) => (
                <tr key={row.id}>
                  <td>{row.number}</td>
                  <td>
                    {row.effectiveDueDate}
                    {row.isExtended && <span className="field-hint"> (extended)</span>}
                  </td>
                  <td className="num"><Money amount={row.amount} /></td>
                  <td className="num"><Money amount={row.allocated} /></td>
                  <td className="num">
                    {row.shortfall > 0 ? <Money amount={row.shortfall} /> : '—'}
                  </td>
                  <td><StatusPill status={row.status} /></td>
                  <td>
                    {row.status !== 'paid' && (
                      <button className="btn-outline btn-open" onClick={() => setExtending(row.id)}>
                        Extend
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel">
        <h3>Payment History</h3>
        {/*
          A cash sale has no due date to be early or late against, so the
          timing column would only ever be a row of dashes.
        */}
        <table>
          <thead>
            <tr>
              <th>Receipt No</th><th>Date</th><th>Type</th>
              <th>Method</th><th className="num">Amount</th>
              {!isCash && <th>Timing</th>}
            </tr>
          </thead>
          <tbody>
            {view.payments.map((payment) => (
              <tr key={payment.id}>
                <td>{payment.receiptNo}</td>
                <td>{payment.paidAt.slice(0, 10)}</td>
                <td>
                  {isCash && payment.kind === 'advance' ? 'Full Payment' : KIND_LABELS[payment.kind]}
                </td>
                <td>{payment.method}</td>
                <td className="num"><Money amount={payment.amount} /></td>
                {!isCash && (
                  <td>
                    {payment.timing === 'on_time' && <span className="pill pill-paid">On Time</span>}
                    {payment.timing === 'late' && <span className="pill pill-overdue">Late</span>}
                    {payment.timing === null && '—'}
                  </td>
                )}
              </tr>
            ))}
            {view.payments.length === 0 && (
              <tr>
                <td colSpan={isCash ? 5 : 6} className="empty">No payments recorded yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {extending !== null && (
        <div className="panel">
          <h3>Extend Installment</h3>
          <div className="row">
            <Field label="New Due Date">
              <DateInput
                aria-label="New Due Date"
                value={newDueDate}
                onChange={setNewDueDate}
                placeholder="2027-01-05"
              />
            </Field>
            <Field label="Extension Reason">
              <input
                aria-label="Extension Reason"
                value={extensionReason}
                onChange={(e) => setExtensionReason(e.target.value)}
              />
            </Field>
          </div>
          <button className="primary" onClick={() => void saveExtension(extending)}>
            Save Extension
          </button>
          <button onClick={() => setExtending(null)}>Cancel</button>
          {extensionError && <p className="error">{extensionError}</p>}
        </div>
      )}

      {!isCash && (
        <div className="panel">
          <h3>Collection Calls</h3>
          <table>
            <thead>
              <tr><th>Date</th><th>Outcome</th><th>Notes</th></tr>
            </thead>
            <tbody>
              {calls.map((call) => (
                <tr key={call.id}>
                  <td>{call.calledOn}</td>
                  <td>{CALL_LABELS[call.outcome]}</td>
                  <td>{call.notes ?? '—'}</td>
                </tr>
              ))}
              {calls.length === 0 && (
                <tr><td colSpan={3} className="empty">No collection calls logged.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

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
                <th className="num">Price</th><th className="num">Late</th>
                <th className="num">Extensions</th><th className="pad-left">Status</th>
              </tr>
            </thead>
            <tbody>
              {history.contracts.map((contract) => (
                <tr key={contract.saleId}>
                  <td>{contract.khataNumber}</td>
                  <td>{contract.saleDate}</td>
                  <td>{contract.motorcycle}</td>
                  <td className="num"><Money amount={contract.salePrice} /></td>
                  <td className="num">
                    {contract.type === 'installment' ? contract.latePaymentCount : '—'}
                  </td>
                  <td className="num">
                    {contract.type === 'installment' ? contract.extensionCount : '—'}
                  </td>
                  <td className="pad-left">{contract.isComplete ? 'Settled' : 'Active'}</td>
                </tr>
              ))}
              {history.contracts.length === 0 && (
                <tr>
                  <td colSpan={7} className="empty">
                    This is the customer's first purchase.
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
