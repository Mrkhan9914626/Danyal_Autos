import { useEffect, useState } from 'react';
import type { JSX } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { Field } from '../components/Field';
import { DateInput } from '../components/DateInput';
import type { SearchHit } from '../../main/repositories/searchIndex';
import type { PaymentMethod } from '../../main/domain/types';

interface Confirmation {
  paymentId: number;
  receiptNo: string;
  saleId: number;
  outstanding: number;
  isComplete: boolean;
}

export function RecordPayment({
  onOpenAccount,
}: {
  onOpenAccount: (saleId: number) => void;
}): JSX.Element {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [selected, setSelected] = useState<SearchHit | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [paidOn, setPaidOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);

  useEffect(() => {
    if (!query.trim()) {
      setHits([]);
      return;
    }
    void api.search({ query }).then((results) =>
      setHits(results.filter((hit) => hit.saleId !== null)),
    );
  }, [query]);

  async function record(): Promise<void> {
    if (!selected?.saleId) return;

    setError(null);
    setSaving(true);

    try {
      const result = await api.recordPayment({
        saleId: selected.saleId,
        amount: Number(amount),
        method,
        notes: notes.trim() || null,
        paidOn,
      });

      setPrintError(null);
      setConfirmation({
        paymentId: result.paymentId,
        receiptNo: result.receiptNo,
        saleId: selected.saleId,
        outstanding: result.account.outstanding,
        isComplete: result.account.isComplete,
      });
      setAmount('');
      setNotes('');
      setPaidOn(new Date().toISOString().slice(0, 10));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function printReceipt(paymentId: number): Promise<void> {
    setPrintError(null);
    setPrinting(true);
    try {
      await api.printReceipt({ paymentId });
    } catch (err) {
      setPrintError(err instanceof Error ? err.message : String(err));
    } finally {
      setPrinting(false);
    }
  }

  return (
    <>
      <h2>Record Payment</h2>

      <div className="panel">
        <Field label="Find Account" hint="Khata number or customer name.">
          <input
            aria-label="Find Account"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(null);
              setConfirmation(null);
            }}
          />
        </Field>

        {!selected &&
          hits.map((hit) => (
            <button
              key={`${hit.entity}-${hit.entityId}`}
              className="hit"
              onClick={() => {
                setSelected(hit);
                setHits([]);
              }}
            >
              {hit.label}
            </button>
          ))}

        {selected && <p><strong>{selected.label}</strong></p>}
      </div>

      <div className="panel">
        <div className="row">
          <Field label="Amount">
            <input aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Method">
            <select aria-label="Method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              <option value="cash">Cash</option>
              <option value="bank">Bank</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Date Received" hint="Backdate this if you're logging a payment after the fact.">
            <DateInput aria-label="Date Received" value={paidOn} onChange={setPaidOn} placeholder="2026-08-24" />
          </Field>
          <Field label="Notes">
            <input aria-label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>

        <button
          className="primary"
          disabled={!selected || saving}
          onClick={() => void record()}
        >
          Record Payment
        </button>
        {error && <p className="error">{error}</p>}
      </div>

      {confirmation && (
        <div className="panel">
          <h3>Receipt {confirmation.receiptNo}</h3>
          <p>
            Baqaya Raqam: <Money amount={confirmation.outstanding} />
            {confirmation.isComplete && <strong> — account settled</strong>}
          </p>
          {printError && <p className="error">{printError}</p>}
          <button
            className="btn-outline"
            disabled={printing}
            onClick={() => void printReceipt(confirmation.paymentId)}
          >
            Print Receipt
          </button>
          <button onClick={() => onOpenAccount(confirmation.saleId)}>Open Account</button>
        </div>
      )}
    </>
  );
}
