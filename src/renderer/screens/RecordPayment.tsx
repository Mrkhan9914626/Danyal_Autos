import { useEffect, useState } from 'react';
import type { JSX } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { Field } from '../components/Field';
import { DateInput } from '../components/DateInput';
import { toRupees, formatRupees } from '../../main/domain/money';
import type { SearchHit } from '../../main/repositories/searchIndex';
import type { PaymentMethod } from '../../main/domain/types';
import { todayLocal } from '../today';

interface Confirmation {
  paymentId: number;
  receiptNo: string;
  saleId: number;
  outstanding: number;
  isComplete: boolean;
}

interface PendingOverpay {
  amount: number;
  outstanding: number;
}

export function RecordPayment({
  onOpenAccount,
}: {
  onOpenAccount: (saleId: number) => void;
}): JSX.Element {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SearchHit | null>(null);
  const [outstanding, setOutstanding] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [paidOn, setPaidOn] = useState(() => todayLocal());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);
  const [pendingOverpay, setPendingOverpay] = useState<PendingOverpay | null>(null);

  useEffect(() => {
    setSearchError(null);
    if (!query.trim()) {
      setHits([]);
      return;
    }

    let cancelled = false;
    // Wait for a pause in typing before searching, and drop the result if a
    // newer query has started by the time it comes back — otherwise a slow
    // answer to an earlier keystroke can overwrite a faster answer to a later one.
    const timer = setTimeout(() => {
      // Payable accounts only: a cash sale is settled at the counter and a
      // cleared khata owes nothing, so neither should be offered to pay against.
      api
        .searchPayableAccounts({ query })
        .then((results) => {
          if (!cancelled) setHits(results);
        })
        .catch((err) => {
          if (!cancelled) setSearchError(err instanceof Error ? err.message : String(err));
        });
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  async function submit(parsedAmount: number, confirmOverpayment: boolean): Promise<void> {
    if (!selected?.saleId) return;

    setError(null);
    setSaving(true);

    try {
      const result = await api.recordPayment({
        saleId: selected.saleId,
        amount: parsedAmount,
        method,
        notes: notes.trim() || null,
        paidOn,
        confirmOverpayment,
      });

      setPrintError(null);
      setPendingOverpay(null);
      setConfirmation({
        paymentId: result.paymentId,
        receiptNo: result.receiptNo,
        saleId: selected.saleId,
        outstanding: result.account.outstanding,
        isComplete: result.account.isComplete,
      });
      setAmount('');
      setNotes('');
      setPaidOn(todayLocal());
      setOutstanding(result.account.outstanding);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function record(): Promise<void> {
    if (!selected?.saleId) return;

    if (!amount.trim()) {
      setError('Enter the payment amount.');
      return;
    }
    let parsedAmount: number;
    try {
      parsedAmount = toRupees(amount);
    } catch (err) {
      setError(`Amount — ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (parsedAmount <= 0) {
      setError('Enter the payment amount.');
      return;
    }

    // A typo'd extra digit should not silently become unapplied credit — make
    // the owner say so out loud before it goes any further.
    if (outstanding !== null && parsedAmount > outstanding) {
      setError(null);
      setPendingOverpay({ amount: parsedAmount, outstanding });
      return;
    }

    await submit(parsedAmount, false);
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
              setOutstanding(null);
              setConfirmation(null);
              setPendingOverpay(null);
            }}
          />
        </Field>
        {searchError && <p className="error">{searchError}</p>}

        {!selected &&
          hits.map((hit) => (
            <button
              key={`${hit.entity}-${hit.entityId}`}
              className="hit"
              onClick={() => {
                setSelected(hit);
                setHits([]);
                setOutstanding(null);
                setPendingOverpay(null);
                if (hit.saleId) {
                  void api.getAccount({ saleId: hit.saleId }).then((account) => {
                    setOutstanding(account?.outstanding ?? null);
                  });
                }
              }}
            >
              {hit.label}
            </button>
          ))}

        {selected && (
          <p>
            <strong>{selected.label}</strong>
            {outstanding !== null && !confirmation && <> — Owes: <Money amount={outstanding} /></>}
          </p>
        )}
      </div>

      <div className="panel">
        <div className="row">
          <Field label="Amount">
            <input
              aria-label="Amount"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setPendingOverpay(null);
              }}
            />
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
          disabled={!selected || saving || !!pendingOverpay}
          onClick={() => void record()}
        >
          Record Payment
        </button>
        {error && <p className="error">{error}</p>}
      </div>

      {pendingOverpay && (
        <div className="panel">
          <p>
            {`Rs ${formatRupees(pendingOverpay.amount)} is more than the Rs ${formatRupees(pendingOverpay.outstanding)} still owed on this khata. Rs ${formatRupees(pendingOverpay.amount - pendingOverpay.outstanding)} would be recorded as credit instead of paying off an installment.`}
          </p>
          <button
            className="primary"
            disabled={saving}
            onClick={() => void submit(pendingOverpay.amount, true)}
          >
            Record Anyway
          </button>
          <button className="btn-outline" onClick={() => setPendingOverpay(null)}>
            Cancel
          </button>
        </div>
      )}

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
