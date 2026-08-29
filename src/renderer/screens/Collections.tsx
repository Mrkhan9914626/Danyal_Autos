import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { Field } from '../components/Field';
import { DateInput } from '../components/DateInput';
import type { CollectionRow, CollectionBucket } from '../../main/domain/collections';
import type { CallOutcome } from '../../main/repositories/collectionCalls';
import type { PaymentMethod } from '../../main/domain/types';
import { todayLocal } from '../today';

const BUCKET_SECTIONS: {
  bucket: CollectionBucket;
  heading: string;
  label: string;
  pillClass: string;
}[] = [
  { bucket: 'defaulter', heading: 'Defaulters', label: 'Defaulter', pillClass: 'pill-overdue' },
  { bucket: 'overdue', heading: 'Overdue', label: 'Overdue', pillClass: 'pill-partial' },
  { bucket: 'extended', heading: 'Extended', label: 'Extended', pillClass: 'pill-due' },
];

type Dialog = 'call' | 'extend' | 'dismiss' | 'pay';

function today(): string {
  return todayLocal();
}

export function Collections({
  onOpenAccount,
}: {
  onOpenAccount: (saleId: number) => void;
}): JSX.Element {
  const [rows, setRows] = useState<CollectionRow[]>([]);
  const [showDismissed, setShowDismissed] = useState(false);
  const [showExtended, setShowExtended] = useState(false);
  const [open, setOpen] = useState<{ saleId: number; dialog: Dialog } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [outcome, setOutcome] = useState<CallOutcome>('promised');
  const [callNotes, setCallNotes] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [extensionReason, setExtensionReason] = useState('');
  const [hideUntil, setHideUntil] = useState('');
  const [dismissReason, setDismissReason] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payNotes, setPayNotes] = useState('');
  const [payDate, setPayDate] = useState(today());

  const reload = useCallback(async () => {
    setRows(await api.listCollections());
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  function closeDialog(): void {
    setOpen(null);
    setError(null);
    setCallNotes('');
    setNewDueDate('');
    setExtensionReason('');
    setHideUntil('');
    setDismissReason('');
    setPayAmount('');
    setPayMethod('cash');
    setPayNotes('');
    setPayDate(today());
  }

  async function run(action: () => Promise<unknown>): Promise<void> {
    setError(null);
    try {
      await action();
      closeDialog();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const visible = rows.filter(
    (row) =>
      row.bucket !== 'dueSoon' &&
      (showExtended || row.bucket !== 'extended') &&
      (showDismissed || !row.isDismissed),
  );

  return (
    <>
      <h2>Alerts</h2>

      <div className="panel collection-filters">
        <label className="inline">
          <input
            type="checkbox"
            aria-label="Show dismissed"
            checked={showDismissed}
            onChange={(e) => setShowDismissed(e.target.checked)}
          />
          <span>Show dismissed</span>
        </label>
        <label className="inline">
          <input
            type="checkbox"
            aria-label="Show extended"
            checked={showExtended}
            onChange={(e) => setShowExtended(e.target.checked)}
          />
          <span>Show extended</span>
        </label>
      </div>

      {visible.length === 0 && (
        <div className="panel">
          <p className="empty">Nobody needs chasing today.</p>
        </div>
      )}

      {BUCKET_SECTIONS.map(({ bucket, heading, label, pillClass }) => {
        const group = visible.filter((row) => row.bucket === bucket);
        if (group.length === 0) return null;

        return (
          <div className="panel" key={bucket}>
            <h3>{heading}</h3>
            <div className="collection-cards">
              {group.map((row) => (
                <div className="collection-card" key={row.saleId}>
                  <div className="collection-card-header">
                    <div className="collection-card-labels">
                      <span className={`pill ${pillClass}`}>{label}</span>
                      <span className="pill pill-due">
                        {row.saleType === 'muddat' ? 'Muddat' : 'Installment'}
                      </span>
                    </div>
                    <button
                      className="primary"
                      onClick={() => {
                        setPayAmount(String(row.amountDueNow));
                        setPayDate(today());
                        setOpen({ saleId: row.saleId, dialog: 'pay' });
                      }}
                    >
                      Record Payment
                    </button>
                  </div>
                  <div className="collection-card-body">
                    <div>
                      <div className="field-label">Khata</div>
                      <div>{row.khataNumber}</div>
                    </div>
                    <div>
                      <div className="field-label">Customer</div>
                      <div>
                        {row.customerName}
                        {row.hasExtension && row.bucket !== 'extended' && (
                          <span className="pill pill-due"> Extended</span>
                        )}
                        {row.isDismissed && <span className="field-hint"> dismissed</span>}
                      </div>
                    </div>
                    <div>
                      <div className="field-label">Phone</div>
                      <div>{row.customerPhone}</div>
                    </div>
                    <div>
                      <div className="field-label">Due Now</div>
                      <div><Money amount={row.amountDueNow} /></div>
                    </div>
                    <div>
                      <div className="field-label">Missed</div>
                      <div>{row.account.missedCount}</div>
                    </div>
                    <div>
                      <div className="field-label">Next Due</div>
                      <div>{row.nextDueDate}</div>
                    </div>
                    <div>
                      <div className="field-label">Last Called</div>
                      <div>{row.lastCalledOn ?? '—'}</div>
                    </div>
                  </div>
                  <div className="collection-card-actions">
                    <button className="btn-outline btn-open" onClick={() => onOpenAccount(row.saleId)}>
                      Open
                    </button>
                    <button
                      className="btn-outline btn-open"
                      onClick={() => setOpen({ saleId: row.saleId, dialog: 'call' })}
                    >
                      Log Call
                    </button>
                    <button
                      className="btn-outline btn-open"
                      onClick={() => setOpen({ saleId: row.saleId, dialog: 'extend' })}
                    >
                      Extend
                    </button>
                    <button
                      className="btn-outline btn-open"
                      onClick={() => setOpen({ saleId: row.saleId, dialog: 'dismiss' })}
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {open?.dialog === 'pay' && (() => {
        const payingRow = rows.find((r) => r.saleId === open.saleId);
        const isLate = payingRow?.nextDueDate ? payDate > payingRow.nextDueDate : null;

        return (
          <div className="panel">
            <h3>Record Payment</h3>
            <div className="row">
              <Field label="Amount">
                <input
                  aria-label="Payment Amount"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                />
              </Field>
              <Field label="Method">
                <select
                  aria-label="Payment Method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                >
                  <option value="cash">Cash</option>
                  <option value="bank">Bank</option>
                  <option value="other">Other</option>
                </select>
              </Field>
              <Field label="Date Received" hint="Backdate this if you're logging it after the fact.">
                <DateInput
                  aria-label="Payment Date"
                  value={payDate}
                  onChange={setPayDate}
                  placeholder="2026-08-24"
                />
              </Field>
              <Field label="Notes">
                <input
                  aria-label="Payment Notes"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                />
              </Field>
            </div>
            {isLate !== null && (
              <p className="field-hint">
                Next due {payingRow!.nextDueDate} —{' '}
                {isLate ? <span className="error">this payment is late</span> : 'this payment is on time'}
              </p>
            )}
            <button
              className="primary"
              disabled={!payAmount || Number(payAmount) <= 0}
              onClick={() =>
                void run(() =>
                  api.recordPayment({
                    saleId: open.saleId,
                    amount: Number(payAmount),
                    method: payMethod,
                    notes: payNotes.trim() || null,
                    paidOn: payDate,
                  }),
                )
              }
            >
              Save Payment
            </button>
            <button onClick={closeDialog}>Cancel</button>
            {error && <p className="error">{error}</p>}
          </div>
        );
      })()}

      {open?.dialog === 'call' && (
        <div className="panel">
          <h3>Log Call</h3>
          <div className="row">
            <Field label="Outcome">
              <select
                aria-label="Outcome"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as CallOutcome)}
              >
                <option value="promised">Promised to pay</option>
                <option value="no_answer">No answer</option>
                <option value="refused">Refused</option>
                <option value="paid">Paid</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Call Notes">
              <input
                aria-label="Call Notes"
                value={callNotes}
                onChange={(e) => setCallNotes(e.target.value)}
              />
            </Field>
          </div>
          <button
            className="primary"
            onClick={() =>
              void run(() =>
                api.logCall({
                  saleId: open.saleId,
                  outcome,
                  notes: callNotes.trim() || null,
                }),
              )
            }
          >
            Save Call
          </button>
          <button onClick={closeDialog}>Cancel</button>
          {error && <p className="error">{error}</p>}
        </div>
      )}

      {open?.dialog === 'extend' && (() => {
        const extendingRow = rows.find((r) => r.saleId === open.saleId);
        const overdueCount =
          extendingRow?.account.installments.filter((i) => i.status === 'overdue').length ?? 0;

        return (
          <div className="panel">
            <h3>Extend Overdue Installments</h3>
            <p className="field-hint">
              {overdueCount > 0
                ? `${overdueCount} overdue payment${overdueCount === 1 ? '' : 's'} will ` +
                  'move to the new date. Payments due later keep their own dates.'
                : 'Nothing is overdue on this account, so the next payment due will move instead.'}
            </p>
            <div className="row">
              <Field label="New Due Date">
                <DateInput
                  aria-label="New Due Date"
                  value={newDueDate}
                  onChange={setNewDueDate}
                  placeholder="2026-12-20"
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
            <button
              className="primary"
              onClick={() =>
                void run(() =>
                  api.extendOverdue({
                    saleId: open.saleId,
                    newDueDate,
                    reason: extensionReason.trim() || null,
                  }),
                )
              }
            >
              Save Extension
            </button>
            <button onClick={closeDialog}>Cancel</button>
            {error && <p className="error">{error}</p>}
          </div>
        );
      })()}

      {open?.dialog === 'dismiss' && (
        <div className="panel">
          <h3>Dismiss Alert</h3>
          <p className="field-hint">
            This only hides the account from this panel. It does not change what is owed,
            and the account stays visible everywhere else.
          </p>
          <div className="row">
            <Field label="Hide Until">
              <DateInput
                aria-label="Hide Until"
                value={hideUntil}
                onChange={setHideUntil}
                placeholder="2026-12-31"
              />
            </Field>
            <Field label="Dismiss Reason">
              <input
                aria-label="Dismiss Reason"
                value={dismissReason}
                onChange={(e) => setDismissReason(e.target.value)}
              />
            </Field>
          </div>
          <button
            className="primary"
            onClick={() =>
              void run(() =>
                api.dismissAlert({
                  saleId: open.saleId,
                  until: hideUntil,
                  reason: dismissReason.trim() || null,
                }),
              )
            }
          >
            Save Dismissal
          </button>
          <button onClick={closeDialog}>Cancel</button>
          {error && <p className="error">{error}</p>}
        </div>
      )}
    </>
  );
}
