import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { Field } from '../components/Field';
import { DateInput } from '../components/DateInput';
import type { MotorcycleRow } from '../../main/repositories/motorcycles';
import type { ChitStatus, StockStatus } from '../../main/domain/types';

interface BatchForm {
  company: string;
  model: string;
  colour: string;
  costPrice: string;
  salePrice: string;
  acquiredOn: string;
  units: string;
}

const EMPTY_FORM: BatchForm = {
  company: '', model: '', colour: '',
  costPrice: '', salePrice: '', acquiredOn: '', units: '',
};

/** One `engineNo,chassisNo` per line — how a delivery note gets pasted in. */
function parseUnits(text: string): { engineNo: string; chassisNo: string }[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [engineNo = '', chassisNo = ''] = line.split(',').map((part) => part.trim());
      return { engineNo, chassisNo };
    });
}

export function Stock(): JSX.Element {
  const [rows, setRows] = useState<MotorcycleRow[]>([]);
  const [stockStatus, setStockStatus] = useState<StockStatus | ''>('available');
  const [chitStatus, setChitStatus] = useState<ChitStatus | ''>('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<BatchForm>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const filter: { stockStatus?: StockStatus; chitStatus?: ChitStatus } = {};
      if (stockStatus) filter.stockStatus = stockStatus;
      if (chitStatus) filter.chitStatus = chitStatus;
      setRows(await api.listStock(filter));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [stockStatus, chitStatus]);

  useEffect(() => {
    void reload();
  }, [reload]);

  function set<K extends keyof BatchForm>(key: K, value: string): void {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function saveBatch(): Promise<void> {
    setError(null);
    try {
      await api.addStockBatch({
        shared: {
          company: form.company.trim(),
          model: form.model.trim(),
          colour: form.colour.trim() || null,
          costPrice: Number(form.costPrice),
          salePrice: Number(form.salePrice),
          acquiredOn: form.acquiredOn,
        },
        units: parseUnits(form.units),
      });
      setForm(EMPTY_FORM);
      setShowForm(false);
      await reload();
    } catch (err) {
      // Keep what was typed — a rejected batch is usually one bad line.
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function markChitReceived(motorcycleId: number): Promise<void> {
    try {
      await api.receiveChit({ motorcycleId });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <>
      <h2>Stock</h2>
      {error && <p className="error">{error}</p>}

      <div className="panel">
        <div className="row">
          <Field label="Stock Status">
            <select
              aria-label="Stock Status"
              value={stockStatus}
              onChange={(e) => setStockStatus(e.target.value as StockStatus | '')}
            >
              <option value="">All</option>
              <option value="available">Available</option>
              <option value="sold">Sold</option>
            </select>
          </Field>

          <Field label="Chit Status">
            <select
              aria-label="Chit Status"
              value={chitStatus}
              onChange={(e) => setChitStatus(e.target.value as ChitStatus | '')}
            >
              <option value="">All</option>
              <option value="pending">Pending</option>
              <option value="received">Received</option>
            </select>
          </Field>

          <div className="stock-filter-actions">
            <button className="primary" onClick={() => setShowForm((open) => !open)}>
              Add Stock
            </button>
          </div>
        </div>
      </div>

      {showForm && (
        <div className="panel">
          <div className="row">
            <Field label="Company">
              <input aria-label="Company" value={form.company} onChange={(e) => set('company', e.target.value)} />
            </Field>
            <Field label="Model">
              <input aria-label="Model" value={form.model} onChange={(e) => set('model', e.target.value)} />
            </Field>
            <Field label="Colour">
              <input aria-label="Colour" value={form.colour} onChange={(e) => set('colour', e.target.value)} />
            </Field>
          </div>

          <div className="row">
            <Field label="Cost Price">
              <input aria-label="Cost Price" value={form.costPrice} onChange={(e) => set('costPrice', e.target.value)} />
            </Field>
            <Field label="Sale Price">
              <input aria-label="Sale Price" value={form.salePrice} onChange={(e) => set('salePrice', e.target.value)} />
            </Field>
            <Field label="Acquired On">
              <DateInput aria-label="Acquired On" value={form.acquiredOn} onChange={(v) => set('acquiredOn', v)} placeholder="2026-08-01" />
            </Field>
          </div>

          <Field label="Engine and Chassis Numbers" hint="One per line: ENG-1,CHS-1">
            <textarea
              aria-label="Engine and Chassis Numbers"
              rows={6}
              value={form.units}
              onChange={(e) => set('units', e.target.value)}
            />
          </Field>

          <button className="primary" onClick={() => void saveBatch()}>Save Batch</button>
        </div>
      )}

      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Company</th><th>Model</th><th>Colour</th>
              <th>Engine No</th><th>Chassis No</th>
              <th className="num">Sale Price</th>
              <th>Stock</th><th>Chit</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map((bike) => (
              <tr key={bike.id}>
                <td>{bike.company}</td>
                <td>{bike.model}</td>
                <td>{bike.colour}</td>
                <td>{bike.engineNo}</td>
                <td>{bike.chassisNo}</td>
                <td className="num"><Money amount={bike.salePrice} /></td>
                <td>{bike.stockStatus === 'sold' ? 'Sold' : 'Available'}</td>
                <td>{bike.chitStatus === 'received' ? 'Received' : 'Pending'}</td>
                <td>
                  {bike.chitStatus === 'pending' && (
                    <button className="btn-outline btn-open" onClick={() => void markChitReceived(bike.id)}>
                      Mark chit received
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={9} className="empty">No motorcycles match this filter.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
