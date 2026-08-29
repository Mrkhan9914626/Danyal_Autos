import { useEffect, useMemo, useRef, useState } from 'react';
import type { JSX } from 'react';
import { api } from '../ipc';
import { Field } from '../components/Field';
import { DateInput } from '../components/DateInput';
import { ImageDrop } from '../components/ImageDrop';
import { MIN_INSTALLMENT_AMOUNT, MAX_INSTALLMENT_COUNT } from '../../main/domain/schedule';
import { toRupees } from '../../main/domain/money';
import type { MotorcycleRow } from '../../main/repositories/motorcycles';
import type { PaymentMethod, SaleType } from '../../main/domain/types';

/** Live display only: a field mid-typing shouldn't throw, so blank/invalid reads as 0. */
function safeRupees(value: string): number {
  if (!value.trim()) return 0;
  try {
    return toRupees(value);
  } catch {
    return 0;
  }
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Engine numbers get written with dashes or spaces in some places and not others. */
function normalizeEngineNo(value: string): string {
  return value.toLowerCase().replace(/[\s-]/g, '');
}

function filterBikes(bikes: MotorcycleRow[], company: string, engineQuery: string): MotorcycleRow[] {
  const query = normalizeEngineNo(engineQuery.trim());
  return bikes.filter(
    (bike) =>
      (company === '' || bike.company === company) &&
      (query === '' || normalizeEngineNo(bike.engineNo).includes(query)),
  );
}

export function NewSale({ onCreated }: { onCreated: (saleId: number) => void }): JSX.Element {
  const [bikes, setBikes] = useState<MotorcycleRow[]>([]);
  const [stockError, setStockError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Set only when the sale went through but something after it did not. */
  const [created, setCreated] = useState<{ saleId: number; khataNumber: string } | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerFatherName, setCustomerFatherName] = useState('');
  const [customerCnic, setCustomerCnic] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerImage, setCustomerImage] = useState<Uint8Array | null>(null);

  const [guarantorName, setGuarantorName] = useState('');
  const [guarantorFatherName, setGuarantorFatherName] = useState('');
  const [guarantorCnic, setGuarantorCnic] = useState('');
  const [guarantorPhone, setGuarantorPhone] = useState('');
  const [guarantorAddress, setGuarantorAddress] = useState('');
  const [guarantorImage, setGuarantorImage] = useState<Uint8Array | null>(null);

  const [type, setType] = useState<SaleType>('installment');
  const [motorcycleId, setMotorcycleId] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [engineQuery, setEngineQuery] = useState('');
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
    api
      .listStock({ stockStatus: 'available' })
      .then(setBikes)
      .catch((err) => setStockError(reason(err)));
  }, []);

  const companies = useMemo(
    () => [...new Set(bikes.map((bike) => bike.company))].sort((a, b) => a.localeCompare(b)),
    [bikes],
  );
  const filteredBikes = useMemo(
    () => filterBikes(bikes, companyFilter, engineQuery),
    [bikes, companyFilter, engineQuery],
  );

  // Never leave a bike selected that the filters have hidden - the hidden id would still
  // be the one sold. When an engine search leaves exactly one bike, take that as the pick.
  useEffect(() => {
    setMotorcycleId((current) => {
      if (current !== '' && filteredBikes.some((bike) => String(bike.id) === current)) return current;
      if (engineQuery.trim() !== '' && filteredBikes.length === 1) return String(filteredBikes[0]!.id);
      return '';
    });
  }, [filteredBikes, engineQuery]);

  const selectedBike = bikes.find((bike) => String(bike.id) === motorcycleId);

  // The chit reaches the showroom from the company first; until it has, there
  // is no chit for the customer to take away with the sale.
  const companyChitInHand = selectedBike?.chitStatus === 'received';
  const handingOverChit = chitReceived && companyChitInHand;
  const filtersActive = companyFilter !== '' || engineQuery.trim() !== '';
  const motorcycleHint = stockError
    ? `Could not load stock: ${stockError}`
    : selectedBike
      ? `Chassis: ${selectedBike.chassisNo}`
      : filtersActive
        ? `${filteredBikes.length} of ${bikes.length} available`
        : undefined;

  const computedBaqaya = Math.max(0, safeRupees(salePrice) - safeRupees(advance));
  const baqaya = baqayaOverride ?? String(computedBaqaya);
  const isCash = type === 'cash';
  const needsSchedule = !isCash;
  const isInstallment = type === 'installment';
  const isMuddat = type === 'muddat';
  const muddatTotal = muddatRows.reduce((sum, row) => sum + safeRupees(row.amount), 0);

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

  /** A comma or a stray letter should name the field, not surface as "not a number" or a silent 0. */
  function parseMoneyField(label: string, value: string): number {
    try {
      return toRupees(value);
    } catch (err) {
      throw new Error(`${label} — ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function validate(): string | null {
    if (!customerName.trim()) return 'Enter the customer name.';
    if (!motorcycleId || Number(motorcycleId) <= 0) return 'Choose a motorcycle.';
    if (!isCash && !khataNumber.trim()) return 'Enter the khata number.';
    if (!saleDate) return 'Enter the sale date.';
    if (!salePrice) return 'Enter the sale price.';

    try {
      if (parseMoneyField('Sale Price', salePrice) <= 0) return 'Enter the sale price.';
      if (needsSchedule && advance.trim()) parseMoneyField('Advance', advance);
      if (needsSchedule) parseMoneyField('Baqaya Raqam', baqaya);

      if (isInstallment) {
        if (!firstDueDate) return 'Enter the first due date.';
        if (!installmentAmount && !installmentCount) return 'Enter an installment amount or a count.';
        // The schedule builder refuses this too. Catching it here is what keeps a
        // slipped digit from reaching the server at all — the customer is already
        // saved by the time it answers.
        if (installmentAmount && parseMoneyField('Installment Amount', installmentAmount) < MIN_INSTALLMENT_AMOUNT) {
          return `An installment must be at least Rs ${MIN_INSTALLMENT_AMOUNT.toLocaleString('en-PK')}. A smaller figure would split this khata into thousands of rows.`;
        }
        if (installmentCount && Number(installmentCount) > MAX_INSTALLMENT_COUNT) {
          return `A schedule cannot run past ${MAX_INSTALLMENT_COUNT} installments — that is over eight years.`;
        }
      }
      if (isMuddat) {
        for (const [index, row] of muddatRows.entries()) {
          if (!row.dueDate) return 'Enter a due date for every installment.';
          if (!row.amount) return 'Enter an amount for every installment.';
          if (parseMoneyField(`Installment ${index + 1} Amount`, row.amount) <= 0) {
            return 'Enter an amount for every installment.';
          }
        }
        const baqayaAmount = parseMoneyField('Baqaya Raqam', baqaya);
        if (muddatTotal !== baqayaAmount) {
          return `Schedule total (Rs ${muddatTotal.toLocaleString('en-PK')}) must equal the Baqaya Raqam (Rs ${baqayaAmount.toLocaleString('en-PK')}).`;
        }
      }
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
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
      // The people travel inside the sale's payload rather than being saved by
      // calls of their own first. A sale the server rejects — a taken khata
      // number, a schedule it will not build — then leaves nobody on file, and
      // the corrected retry is a clean first attempt instead of a second copy.
      const customer = {
        name: customerName.trim(),
        fatherName: customerFatherName.trim() || null,
        cnic: customerCnic.trim() || null,
        phone: customerPhone.trim() || null,
        address: customerAddress.trim() || null,
      };
      const guarantor =
        !isCash && guarantorName.trim()
          ? {
              name: guarantorName.trim(),
              fatherName: guarantorFatherName.trim() || null,
              cnic: guarantorCnic.trim() || null,
              phone: guarantorPhone.trim() || null,
              address: guarantorAddress.trim() || null,
            }
          : null;

      // validate() has already parsed every money field above without throwing, so these are safe.
      const price = toRupees(salePrice);

      const result = await api.createSale({
        // A cash sale has no khata; the app numbers it C-0001 and up.
        ...(isCash ? {} : { khataNumber: khataNumber.trim() }),
        type,
        motorcycleId: Number(motorcycleId),
        customer,
        ...(guarantor ? { guarantor } : {}),
        salePrice: price,
        // A cash sale is settled in full on the day it is made.
        advanceAmount: type === 'cash' ? price : safeRupees(advance),
        saleDate,
        method,
        chitReceived: handingOverChit,
        ...(needsSchedule ? { openingBaqaya: toRupees(baqaya) } : {}),
        ...(isInstallment
          ? {
              firstDueDate,
              ...(installmentAmount
                ? { installmentAmount: toRupees(installmentAmount) }
                : { installmentCount: Number(installmentCount) }),
            }
          : {}),
        ...(isMuddat
          ? {
              installments: muddatRows.map((row) => ({
                dueDate: row.dueDate,
                amount: toRupees(row.amount),
              })),
            }
          : {}),
      });

      // A photo is a file on disk named after the person's id, so it can only
      // be written once the sale has committed and handed those ids back. A
      // photo that fails now costs the scan and nothing else; before, the
      // photo survived and the sale was the part that vanished.
      const photoFailures: string[] = [];
      if (customerImage) {
        try {
          await api.attachCnicImage({ personId: result.customerId, bytes: customerImage });
        } catch (err) {
          photoFailures.push(`Customer — ${reason(err)}`);
        }
      }
      if (guarantorImage && result.guarantorId !== null) {
        try {
          await api.attachCnicImage({ personId: result.guarantorId, bytes: guarantorImage });
        } catch (err) {
          photoFailures.push(`Guarantor — ${reason(err)}`);
        }
      }

      if (photoFailures.length > 0) {
        // The khata is already on file, so pressing Create Sale again would
        // only collide with its own number. Say so, and offer the way onward.
        setCreated({ saleId: result.saleId, khataNumber: result.khataNumber });
        setError(
          `Khata ${result.khataNumber} was created, but a CNIC photo could not be saved: ${photoFailures.join(' ')}`,
        );
        return;
      }

      onCreated(result.saleId);
    } catch (err) {
      setError(reason(err));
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
          <Field label="Customer Father Name">
            <input aria-label="Customer Father Name" value={customerFatherName} onChange={(e) => setCustomerFatherName(e.target.value)} />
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

      {!isCash && (
        <div className="panel">
          <h3>Guarantor</h3>
          <div className="field-row">
            <Field label="Guarantor Name" hint="Leave blank if there is no guarantor.">
              <input aria-label="Guarantor Name" value={guarantorName} onChange={(e) => setGuarantorName(e.target.value)} />
            </Field>
            <Field label="Guarantor Father Name">
              <input aria-label="Guarantor Father Name" value={guarantorFatherName} onChange={(e) => setGuarantorFatherName(e.target.value)} />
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
      )}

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
          <Field label="Company">
            <select aria-label="Company" value={companyFilter} onChange={(e) => setCompanyFilter(e.target.value)}>
              <option value="">All companies</option>
              {companies.map((company) => (
                <option key={company} value={company}>
                  {company}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Engine No">
            <input
              aria-label="Engine No"
              value={engineQuery}
              onChange={(e) => setEngineQuery(e.target.value)}
              placeholder="Last few digits"
            />
          </Field>
          <Field label="Motorcycle" hint={motorcycleHint}>
            <select aria-label="Motorcycle" value={motorcycleId} onChange={(e) => setMotorcycleId(e.target.value)}>
              <option value="">Choose…</option>
              {filteredBikes.map((bike) => (
                <option key={bike.id} value={bike.id}>
                  {bike.company} {bike.model} — {bike.engineNo}
                </option>
              ))}
            </select>
          </Field>
          {!isCash && (
            <Field label="Khata Number">
              <input aria-label="Khata Number" value={khataNumber} onChange={(e) => setKhataNumber(e.target.value)} />
            </Field>
          )}
          <Field label="Sale Date">
            <DateInput aria-label="Sale Date" value={saleDate} onChange={setSaleDate} placeholder="2026-08-05" />
          </Field>
        </div>
        {stockError && (
          <p className="error">Motorcycle list could not load: {stockError}</p>
        )}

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
          <Field
            label="Chit Received"
            hint={
              companyChitInHand
                ? 'Did the customer receive their chit with this sale?'
                : selectedBike
                  ? 'The company chit for this motorcycle has not arrived yet.'
                  : 'Choose a motorcycle first.'
            }
          >
            <select
              aria-label="Chit Received"
              value={handingOverChit ? 'yes' : 'no'}
              disabled={!companyChitInHand}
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
              <Field
                label="Installment Amount"
                hint={`At least Rs ${MIN_INSTALLMENT_AMOUNT.toLocaleString('en-PK')}. Or give a count instead.`}
              >
                <input aria-label="Installment Amount" value={installmentAmount} onChange={(e) => setInstallmentAmount(e.target.value)} />
              </Field>
              <Field label="Number of Installments" hint={`Up to ${MAX_INSTALLMENT_COUNT}.`}>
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
            <p className={muddatTotal === safeRupees(baqaya) ? 'field-hint' : 'error'}>
              Schedule total: Rs {muddatTotal.toLocaleString('en-PK')} — Baqaya: Rs {safeRupees(baqaya).toLocaleString('en-PK')}
            </p>
          </div>
        )}

        <button className="primary" disabled={saving || created !== null} onClick={() => void createSale()}>
          Create Sale
        </button>
        {created && (
          <button type="button" onClick={() => onCreated(created.saleId)}>
            Open Khata {created.khataNumber}
          </button>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </>
  );
}
