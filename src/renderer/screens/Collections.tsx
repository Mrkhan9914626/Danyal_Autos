import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { Field } from '../components/Field';
import type { CollectionRow, CollectionBucket } from '../../main/domain/collections';
import type { CallOutcome } from '../../main/repositories/collectionCalls';

const BUCKET_HEADINGS: { bucket: CollectionBucket; heading: string }[] = [
  { bucket: 'defaulter', heading: 'Defaulters' },
  { bucket: 'overdue', heading: 'Overdue' },
  { bucket: 'dueSoon', heading: 'Due Soon' },
];

type Dialog = 'call' | 'extend' | 'dismiss';

export function Collections({
  onOpenAccount,
}: {
  onOpenAccount: (saleId: number) => void;
}): JSX.Element {
  const [rows, setRows] = useState<CollectionRow[]>([]);
  const [showDismissed, setShowDismissed] = useState(false);
  const [open, setOpen] = useState<{ saleId: number; dialog: Dialog } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [outcome, setOutcome] = useState<CallOutcome>('promised');
  const [callNotes, setCallNotes] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [extensionReason, setExtensionReason] = useState('');
  const [hideUntil, setHideUntil] = useState('');
  const [dismissReason, setDismissReason] = useState('');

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

  const visible = rows.filter((row) => showDismissed || !row.isDismissed);

  return (
    <>
      <h2>Collections</h2>

      <div className="panel">
        <label className="inline">
          <input
            type="checkbox"
            aria-label="Show dismissed"
            checked={showDismissed}
            onChange={(e) => setShowDismissed(e.target.checked)}
          />
          <span>Show dismissed</span>
        </label>
      </div>

      {visible.length === 0 && (
        <div className="panel">
          <p className="empty">Nobody needs chasing today.</p>
        </div>
      )}

      {BUCKET_HEADINGS.map(({ bucket, heading }) => {
        const group = visible.filter((row) => row.bucket === bucket);
        if (group.length === 0) return null;

        return (
          <div className="panel" key={bucket}>
            <h3>{heading}</h3>
            <table>
              <thead>
                <tr>
                  <th>Khata</th><th>Customer</th><th>Phone</th>
                  <th className="num">Due Now</th><th className="num">Missed</th>
                  <th>Next Due</th><th>Last Called</th><th />
                </tr>
              </thead>
              <tbody>
                {group.map((row) => (
                  <tr key={row.saleId}>
                    <td>{row.khataNumber}</td>
                    <td>
                      {row.customerName}
                      {row.hasExtension && <span className="pill pill-due"> Extended</span>}
                      {row.isDismissed && <span className="field-hint"> dismissed</span>}
                    </td>
                    <td>{row.customerPhone}</td>
                    <td className="num"><Money amount={row.amountDueNow} /></td>
                    <td className="num">{row.account.missedCount}</td>
                    <td>{row.nextDueDate}</td>
                    <td>{row.lastCalledOn ?? '—'}</td>
                    <td>
                      <button onClick={() => onOpenAccount(row.saleId)}>Open</button>
                      <button onClick={() => setOpen({ saleId: row.saleId, dialog: 'call' })}>
                        Log Call
                      </button>
                      <button onClick={() => setOpen({ saleId: row.saleId, dialog: 'extend' })}>
                        Extend
                      </button>
                      <button onClick={() => setOpen({ saleId: row.saleId, dialog: 'dismiss' })}>
                        Dismiss
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}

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

      {open?.dialog === 'extend' && (
        <div className="panel">
          <h3>Extend Next Installment</h3>
          <div className="row">
            <Field label="New Due Date">
              <input
                aria-label="New Due Date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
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
            onClick={() => {
              const row = rows.find((r) => r.saleId === open.saleId)!;
              // Extensions are per installment, so this moves the oldest unpaid one.
              const target = row.account.installments.find((i) => i.status !== 'paid');
              if (!target) return;
              void run(() =>
                api.grantExtension({
                  installmentId: target.id,
                  newDueDate,
                  reason: extensionReason.trim() || null,
                }),
              );
            }}
          >
            Save Extension
          </button>
          <button onClick={closeDialog}>Cancel</button>
          {error && <p className="error">{error}</p>}
        </div>
      )}

      {open?.dialog === 'dismiss' && (
        <div className="panel">
          <h3>Dismiss Alert</h3>
          <p className="field-hint">
            This only hides the account from this panel. It does not change what is owed,
            and the account stays visible everywhere else.
          </p>
          <div className="row">
            <Field label="Hide Until">
              <input
                aria-label="Hide Until"
                value={hideUntil}
                onChange={(e) => setHideUntil(e.target.value)}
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
