import type { JSX } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { Field } from '../components/Field';
import { DateInput } from '../components/DateInput';
import type { MotorcycleRow } from '../../main/repositories/motorcycles';
import type { RemovedMotorcycle } from '../../main/services/stock';
import { filterStock } from '../../main/domain/stockSearch';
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

const PASSWORD_KEY = 'dashboard_password';

/**
 * The main process refuses to delete anything while no password is set, so the
 * window says why rather than letting the owner reach a confirm panel that can
 * only fail.
 */
const NO_PASSWORD_SET = 'Set an owner password on the Dashboard before deleting stock.';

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
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<BatchForm>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [expectedPassword, setExpectedPassword] = useState('');
  /** The bike waiting on the password panel. */
  const [asking, setAsking] = useState<MotorcycleRow | null>(null);
  /** The bike the owner got past the password panel with, and the password used. */
  const [open, setOpen] = useState<{ bike: MotorcycleRow; password: string } | null>(null);
  /** What the last delete took with it, shown once the row is gone. */
  const [note, setNote] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const filter: { stockStatus?: StockStatus; chitStatus?: ChitStatus } = {};
      if (stockStatus) filter.stockStatus = stockStatus;
      if (chitStatus) filter.chitStatus = chitStatus;
      const [stock, settings] = await Promise.all([api.listStock(filter), api.getSettings()]);
      setRows(stock);
      setExpectedPassword(settings[PASSWORD_KEY] ?? '');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [stockStatus, chitStatus]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // The status dropdowns are asked of the database; the search box sifts what
  // came back, so typing never waits on a round trip.
  const visible = useMemo(() => filterStock(rows, query), [rows, query]);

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

  function startDelete(bike: MotorcycleRow): void {
    setNote(null);
    setAsking(bike);
  }

  async function finishDelete(bike: MotorcycleRow, removed: RemovedMotorcycle): Promise<void> {
    setOpen(null);
    setNote(`${describe(bike)} deleted.${erasedAlongside(removed)}`);
    await reload();
  }

  return (
    <>
      <h2>Stock</h2>
      {error && <p className="error">{error}</p>}
      {note && <p className="field-hint">{note}</p>}

      {asking && (
        <PasswordGate
          bike={asking}
          expected={expectedPassword}
          onPass={(password) => {
            setOpen({ bike: asking, password });
            setAsking(null);
          }}
          onCancel={() => setAsking(null)}
        />
      )}

      {open && (
        <DeleteConfirm
          bike={open.bike}
          password={open.password}
          onDeleted={(removed) => void finishDelete(open.bike, removed)}
          onCancel={() => setOpen(null)}
        />
      )}

      <div className="panel">
        <div className="row">
          <div className="stock-search">
            <Field
              label="Search"
              hint={
                query.trim()
                  ? `${visible.length} of ${rows.length} shown`
                  : 'Company, model, colour, engine or chassis number'
              }
            >
              <input
                aria-label="Search Stock"
                placeholder="Honda CD70, ENG-1234, red"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </Field>
          </div>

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
            <button className="primary" onClick={() => setShowForm((showing) => !showing)}>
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
            {visible.map((bike) => (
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
                  <button
                    className="btn-outline btn-delete"
                    aria-label={`Delete ${bike.engineNo}`}
                    onClick={() => startDelete(bike)}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={9} className="empty">
                  {query.trim()
                    ? 'No motorcycles match this search.'
                    : 'No motorcycles match this filter.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** How a bike is named in a confirmation — enough to tell two of a model apart. */
function describe(bike: MotorcycleRow): string {
  return `${bike.company} ${bike.model} — ${bike.engineNo}`;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Silent when the bike was still in stock, because nothing else went with it. */
function erasedAlongside(removed: RemovedMotorcycle): string {
  if (removed.contractsDeleted === 0) return '';
  return ` Also erased: ${plural(removed.contractsDeleted, 'contract')} and ${plural(
    removed.paymentsDeleted,
    'payment',
  )}.`;
}

/**
 * The password is compared here only so a wrong one is caught before the owner
 * reaches the confirm panel. The main process checks it again before touching
 * the database, and that check is the one that counts.
 */
function PasswordGate({
  bike,
  expected,
  onPass,
  onCancel,
}: {
  bike: MotorcycleRow;
  expected: string;
  onPass: (password: string) => void;
  onCancel: () => void;
}): JSX.Element {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(): void {
    if (value === expected) {
      onPass(value);
    } else {
      setError('Incorrect password.');
    }
  }

  return (
    <div className="panel">
      <h3>Owner Password</h3>
      {expected === '' ? (
        <>
          <p className="error">{NO_PASSWORD_SET}</p>
          <div className="button-row">
            <button onClick={onCancel}>Close</button>
          </div>
        </>
      ) : (
        <>
          <p className="field-hint">
            {`Deleting ${describe(bike)} needs the Dashboard password.`}
          </p>
          <Field label="Password">
            <input
              type="password"
              autoFocus
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit();
              }}
            />
          </Field>
          <div className="button-row">
            <button className="primary" onClick={submit}>Continue</button>
            <button onClick={onCancel}>Cancel</button>
          </div>
          {error && <p className="error">{error}</p>}
        </>
      )}
    </div>
  );
}

/**
 * A sold bike cannot go on its own — its contract has to go first, taking every
 * payment on it. That is spelled out here, because from the stock table the
 * khata behind a row is out of sight.
 */
function DeleteConfirm({
  bike,
  password,
  onDeleted,
  onCancel,
}: {
  bike: MotorcycleRow;
  password: string;
  onDeleted: (removed: RemovedMotorcycle) => void;
  onCancel: () => void;
}): JSX.Element {
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function submit(): Promise<void> {
    setDeleting(true);
    try {
      onDeleted(await api.deleteStock({ motorcycleId: bike.id, password }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setDeleting(false);
    }
  }

  return (
    <div className="panel">
      <h3>Delete Motorcycle</h3>
      <p>{`This will permanently remove ${describe(bike)} from stock, and cannot be undone.`}</p>
      {bike.stockStatus === 'sold' && (
        <p className="error">
          This motorcycle is sold. Deleting it also erases its contract and every payment recorded
          against it. The customer stays on file.
        </p>
      )}
      <div className="button-row">
        <button className="danger" disabled={deleting} onClick={() => void submit()}>
          Delete Permanently
        </button>
        <button onClick={onCancel}>Cancel</button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
