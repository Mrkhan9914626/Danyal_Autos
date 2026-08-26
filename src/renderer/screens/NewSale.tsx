import { useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';
import { api } from '../ipc';
import { Field } from '../components/Field';
import { DateInput } from '../components/DateInput';
import { ImageDrop } from '../components/ImageDrop';
import type { MotorcycleRow } from '../../main/repositories/motorcycles';
import type { PaymentMethod, SaleType } from '../../main/domain/types';

export function NewSale({ onCreated }: { onCreated: (saleId: number) => void }): JSX.Element {
  const [bikes, setBikes] = useState<MotorcycleRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [customerName, setCustomerName] = useState('');
  const [customerCnic, setCustomerCnic] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerImage, setCustomerImage] = useState<Uint8Array | null>(null);

  const [guarantorName, setGuarantorName] = useState('');
  const [guarantorCnic, setGuarantorCnic] = useState('');
  const [guarantorPhone, setGuarantorPhone] = useState('');
  const [guarantorAddress, setGuarantorAddress] = useState('');
  const [guarantorImage, setGuarantorImage] = useState<Uint8Array | null>(null);

  const [type, setType] = useState<SaleType>('installment');
  const [motorcycleId, setMotorcycleId] = useState('');
  const [khataNumber, setKhataNumber] = useState('');
  const [saleDate, setSaleDate] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [advance, setAdvance] = useState('');
  const [baqayaOverride, setBaqayaOverride] = useState<string | null>(null);
  const [firstDueDate, setFirstDueDate] = useState('');
  const [chitReceived, setChitReceived] = useState(false);
  const [installmentAmount, setInstallmentAmount] = useState('');
  const [installmentCount, setInstallmentCount] = useState('');
  const nextMuddatRowKey = useRef(1);
  const [muddatRows, setMuddatRows] = useState<{ key: number; dueDate: string; amount: string }[]>([
    { key: 0, dueDate: '', amount: '' },
  ]);
  const [method, setMethod] = useState<PaymentMethod>('cash');

  useEffect(() => {
    void api.listStock({ stockStatus: 'available' }).then(setBikes);
  }, []);

  const selectedBike = bikes.find((bike) => String(bike.id) === motorcycleId);

  const computedBaqaya = Math.max(0, (Number(salePrice) || 0) - (Number(advance) || 0));
  const baqaya = baqayaOverride ?? String(computedBaqaya);
  const needsSchedule = type !== 'cash';
  const isInstallment = type === 'installment';
  const isMuddat = type === 'muddat';
  const muddatTotal = muddatRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);

  function addMuddatRow(): void {
    const key = nextMuddatRowKey.current++;
    setMuddatRows((rows) => [...rows, { key, dueDate: '', amount: '' }]);
  }

  function removeMuddatRow(key: number): void {
    setMuddatRows((rows) => (rows.length === 1 ? rows : rows.filter((row) => row.key !== key)));
  }

  function updateMuddatRow(key: number, patch: Partial<{ dueDate: string; amount: string }>): void {
    setMuddatRows((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function validate(): string | null {
    if (!customerName.trim()) return 'Enter the customer name.';
    if (!motorcycleId || Number(motorcycleId) <= 0) return 'Choose a motorcycle.';
    if (!khataNumber.trim()) return 'Enter the khata number.';
    if (!saleDate) return 'Enter the sale date.';
    if (!salePrice || Number(salePrice) <= 0) return 'Enter the sale price.';
    if (isInstallment) {
      if (!firstDueDate) return 'Enter the first due date.';
      if (!installmentAmount && !installmentCount) return 'Enter an installment amount or a count.';
    }
    if (isMuddat) {
      for (const row of muddatRows) {
        if (!row.dueDate) return 'Enter a due date for every installment.';
        if (!row.amount || Number(row.amount) <= 0) return 'Enter an amount for every installment.';
      }
      if (muddatTotal !== Number(baqaya)) {
        return `Schedule total (Rs ${muddatTotal.toLocaleString('en-PK')}) must equal the Baqaya Raqam (Rs ${Number(baqaya).toLocaleString('en-PK')}).`;
      }
    }
    return null;
  }

  async function createSale(): Promise<void> {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setSaving(true);

    try {
      const customerId = await api.createPerson({
        name: customerName.trim(),
        cnic: customerCnic.trim() || null,
        phone: customerPhone.trim() || null,
        address: customerAddress.trim() || null,
      });
      if (customerImage) {
        await api.attachCnicImage({ personId: customerId, bytes: customerImage });
      }

      let guarantorId: number | null = null;
      if (guarantorName.trim()) {
        guarantorId = await api.createPerson({
          name: guarantorName.trim(),
          cnic: guarantorCnic.trim() || null,
          phone: guarantorPhone.trim() || null,
          address: guarantorAddress.trim() || null,
        });
        if (guarantorImage) {
          await api.attachCnicImage({ personId: guarantorId, bytes: guarantorImage });
        }
      }

      const price = Number(salePrice);

      const result = await api.createSale({
        khataNumber: khataNumber.trim(),
        type,
        motorcycleId: Number(motorcycleId),
        customerId,
        guarantorId,
        salePrice: price,
        // A cash sale is settled in full on the day it is made.
        advanceAmount: type === 'cash' ? price : Number(advance) || 0,
        saleDate,
        method,
        chitReceived,
        ...(needsSchedule ? { openingBaqaya: Number(baqaya) } : {}),
        ...(isInstallment
          ? {
              firstDueDate,
              ...(installmentAmount
                ? { installmentAmount: Number(installmentAmount) }
                : { installmentCount: Number(installmentCount) }),
            }
          : {}),
        ...(isMuddat
          ? {
              installments: muddatRows.map((row) => ({
                dueDate: row.dueDate,
                amount: Number(row.amount),
              })),
            }
          : {}),
      });

      onCreated(result.saleId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <h2>New Sale</h2>

      <div className="panel">
        <h3>Customer</h3>
        <div className="field-row">
          <Field label="Customer Name">
            <input aria-label="Customer Name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
          </Field>
          <Field label="Customer CNIC">
            <input aria-label="Customer CNIC" value={customerCnic} onChange={(e) => setCustomerCnic(e.target.value)} />
          </Field>
          <Field label="Customer Phone">
            <input aria-label="Customer Phone" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
          </Field>
          <Field label="Customer Address">
            <input aria-label="Customer Address" value={customerAddress} onChange={(e) => setCustomerAddress(e.target.value)} />
          </Field>
        </div>
        <ImageDrop personLabel="Customer" onBytes={setCustomerImage} />
      </div>

      <div className="panel">
        <h3>Guarantor</h3>
        <div className="field-row">
          <Field label="Guarantor Name" hint="Leave blank if there is no guarantor.">
            <input aria-label="Guarantor Name" value={guarantorName} onChange={(e) => setGuarantorName(e.target.value)} />
          </Field>
          <Field label="Guarantor CNIC">
            <input aria-label="Guarantor CNIC" value={guarantorCnic} onChange={(e) => setGuarantorCnic(e.target.value)} />
          </Field>
          <Field label="Guarantor Phone">
            <input aria-label="Guarantor Phone" value={guarantorPhone} onChange={(e) => setGuarantorPhone(e.target.value)} />
          </Field>
          <Field label="Guarantor Address">
            <input aria-label="Guarantor Address" value={guarantorAddress} onChange={(e) => setGuarantorAddress(e.target.value)} />
          </Field>
        </div>
        {guarantorName.trim() && <ImageDrop personLabel="Guarantor" onBytes={setGuarantorImage} />}
      </div>

      <div className="panel">
        <h3>Sale</h3>
        <div className="field-row">
          <Field label="Sale Type">
            <select aria-label="Sale Type" value={type} onChange={(e) => setType(e.target.value as SaleType)}>
              <option value="cash">Cash</option>
              <option value="installment">Installment</option>
              <option value="muddat">Muddat Plan</option>
            </select>
          </Field>
          <Field label="Motorcycle" hint={selectedBike ? `Chassis: ${selectedBike.chassisNo}` : undefined}>
            <select aria-label="Motorcycle" value={motorcycleId} onChange={(e) => setMotorcycleId(e.target.value)}>
              <option value="">Choose…</option>
              {bikes.map((bike) => (
                <option key={bike.id} value={bike.id}>
                  {bike.company} {bike.model} — {bike.engineNo}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Khata Number">
            <input aria-label="Khata Number" value={khataNumber} onChange={(e) => setKhataNumber(e.target.value)} />
          </Field>
          <Field label="Sale Date">
            <DateInput aria-label="Sale Date" value={saleDate} onChange={setSaleDate} placeholder="2026-08-05" />
          </Field>
        </div>

        <div className="field-row">
          <Field label="Sale Price">
            <input aria-label="Sale Price" value={salePrice} onChange={(e) => { setSalePrice(e.target.value); setBaqayaOverride(null); }} />
          </Field>
          {needsSchedule && (
            <>
              <Field label="Advance">
                <input aria-label="Advance" value={advance} onChange={(e) => { setAdvance(e.target.value); setBaqayaOverride(null); }} />
              </Field>
              <Field label="Baqaya Raqam" hint="Computed, but you can type over it.">
                <input aria-label="Baqaya Raqam" value={baqaya} onChange={(e) => setBaqayaOverride(e.target.value)} />
              </Field>
            </>
          )}
          <Field label="Payment Method">
            <select aria-label="Payment Method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              <option value="cash">Cash</option>
              <option value="bank">Bank</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Chit Received" hint="Did the customer receive their chit with this sale?">
            <select
              aria-label="Chit Received"
              value={chitReceived ? 'yes' : 'no'}
              onChange={(e) => setChitReceived(e.target.value === 'yes')}
            >
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </select>
          </Field>
          {isInstallment && (
            <>
              <Field label="First Due Date">
                <DateInput aria-label="First Due Date" value={firstDueDate} onChange={setFirstDueDate} placeholder="2026-09-05" />
              </Field>
              <Field label="Installment Amount" hint="Or give a count instead.">
                <input aria-label="Installment Amount" value={installmentAmount} onChange={(e) => setInstallmentAmount(e.target.value)} />
              </Field>
              <Field label="Number of Installments">
                <input aria-label="Number of Installments" value={installmentCount} onChange={(e) => setInstallmentCount(e.target.value)} />
              </Field>
            </>
          )}
        </div>

        {isMuddat && (
          <div className="panel">
            <h3>Installment Schedule</h3>
            <table>
              <thead>
                <tr>
                  <th>#</th><th>Due Date</th><th className="num">Amount</th><th />
                </tr>
              </thead>
              <tbody>
                {muddatRows.map((row, index) => (
                  <tr key={row.key}>
                    <td>{index + 1}</td>
                    <td>
                      <DateInput
                        aria-label={`Installment ${index + 1} Due Date`}
                        value={row.dueDate}
                        onChange={(value) => updateMuddatRow(row.key, { dueDate: value })}
                        placeholder="2026-09-05"
                      />
                    </td>
                    <td className="num">
                      <input
                        aria-label={`Installment ${index + 1} Amount`}
                        value={row.amount}
                        onChange={(e) => updateMuddatRow(row.key, { amount: e.target.value })}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => removeMuddatRow(row.key)}
                        disabled={muddatRows.length === 1}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" onClick={addMuddatRow}>Add Installment</button>
            <p className={muddatTotal === Number(baqaya) ? 'field-hint' : 'error'}>
              Schedule total: Rs {muddatTotal.toLocaleString('en-PK')} — Baqaya: Rs {Number(baqaya || 0).toLocaleString('en-PK')}
            </p>
          </div>
        )}

        <button className="primary" disabled={saving} onClick={() => void createSale()}>
          Create Sale
        </button>
        {error && <p className="error">{error}</p>}
      </div>
    </>
  );
}
