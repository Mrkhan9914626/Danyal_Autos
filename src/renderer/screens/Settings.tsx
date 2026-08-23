import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Field } from '../components/Field';

const EDITABLE = [
  { key: 'showroom_name', label: 'Showroom Name' },
  { key: 'showroom_address', label: 'Showroom Address' },
  { key: 'showroom_phone', label: 'Showroom Phone' },
  { key: 'receipt_prefix', label: 'Receipt Prefix' },
  { key: 'defaulter_threshold', label: 'Defaulter Threshold' },
] as const;

export function Settings(): JSX.Element {
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getSettings().then(setValues).catch((err) => {
      setError(err instanceof Error ? err.message : String(err));
    });
  }, []);

  if (!values) return <p className={error ? 'error' : 'empty'}>{error ?? 'Loading…'}</p>;

  const nextReceipt = `${values.receipt_prefix}${String(
    Number(values.receipt_counter) + 1,
  ).padStart(4, '0')}`;

  async function save(): Promise<void> {
    setError(null);
    try {
      for (const { key } of EDITABLE) {
        await api.setSetting({ key, value: values![key] ?? '' });
      }
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <>
      <h2>Settings</h2>

      <div className="panel">
        {EDITABLE.map(({ key, label }) => (
          <Field
            key={key}
            label={label}
            hint={
              key === 'defaulter_threshold'
                ? 'How many overdue installments before an account counts as a defaulter.'
                : undefined
            }
          >
            <input
              aria-label={label}
              value={values[key]}
              onChange={(e) => {
                setValues({ ...values, [key]: e.target.value });
                setSaved(false);
              }}
            />
          </Field>
        ))}

        <Field label="Next Receipt Number" hint="Assigned automatically; not editable.">
          <div>{nextReceipt}</div>
        </Field>

        <button className="primary" onClick={() => void save()}>Save Settings</button>
        {saved && <p className="field-hint">Saved.</p>}
        {error && <p className="error">{error}</p>}
      </div>
    </>
  );
}
