import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Field } from '../components/Field';
import type { BackupStatus } from '../../main/services/backup';
import type { ImportKind } from '../../main/domain/types';

const EDITABLE = [
  { key: 'showroom_name', label: 'Showroom Name' },
  { key: 'showroom_address', label: 'Showroom Address' },
  { key: 'showroom_phone', label: 'Showroom Phone' },
  { key: 'receipt_prefix', label: 'Receipt Prefix' },
  { key: 'defaulter_threshold', label: 'Defaulter Threshold' },
  { key: 'backup_folder', label: 'Backup Folder' },
  { key: 'backup_retention', label: 'Backups To Keep' },
] as const;

export function Settings(): JSX.Element {
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [backup, setBackup] = useState<BackupStatus | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [importKind, setImportKind] = useState<ImportKind>('motorcycles');
  const [csvText, setCsvText] = useState('');
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    api.getSettings().then(setValues).catch((err) => {
      setError(err instanceof Error ? err.message : String(err));
    });
    api.backupStatus().then(setBackup).catch((err) => {
      setBackupError(err instanceof Error ? err.message : String(err));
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

  async function backUpNow(): Promise<void> {
    setBackupError(null);
    setBackupMessage(null);
    try {
      const result = await api.runBackup();
      setBackupMessage(
        `Wrote ${result.name} (${Math.round(result.bytes / 1024)} KB)` +
          (result.imagesCopied > 0 ? ` and ${result.imagesCopied} new images.` : '.'),
      );
      setBackup(await api.backupStatus());
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : String(err));
    }
  }

  async function restoreNow(snapshotFile: string): Promise<void> {
    setRestoreError(null);
    try {
      await api.restoreBackup({ snapshotFile });
      // On success the main process relaunches the app; there is nothing
      // further to update here before this renderer is gone.
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : String(err));
    }
  }

  async function runImport(): Promise<void> {
    setImportError(null);
    setImportMessage(null);
    try {
      const report = await api.importCsv({ kind: importKind, text: csvText });
      setImportMessage(`Imported ${report.imported} rows.`);
      setCsvText('');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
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

      <div className="panel">
        <h3>Backup</h3>

        {backup?.lastBackupAt ? (
          <p className={backup.isStale ? 'error' : 'field-hint'}>
            Last backup {backup.lastBackupAt.slice(0, 10)}
            {backup.daysSinceLastBackup !== null &&
              backup.daysSinceLastBackup > 0 &&
              ` — ${backup.daysSinceLastBackup} days ago`}
          </p>
        ) : (
          <p className="error">
            No backup has been taken yet. Do not enter real showroom records until one has.
          </p>
        )}

        <p className="field-hint">
          Point the backup folder at your Google Drive for Desktop folder. This app writes the
          file; Google uploads it. The app can confirm it wrote the backup, but not that Google
          uploaded it.
        </p>

        <button className="primary" onClick={() => void backUpNow()}>Back Up Now</button>
        {backupMessage && <p className="field-hint">{backupMessage}</p>}
        {backupError && <p className="error">{backupError}</p>}
      </div>

      <div className="panel">
        <h3>Restore</h3>
        <table>
          <thead>
            <tr><th>Backup</th><th className="num">Size</th><th /></tr>
          </thead>
          <tbody>
            {(backup?.snapshots ?? []).map((snapshot) => (
              <tr key={snapshot.file}>
                <td>{snapshot.name}</td>
                <td className="num">{Math.round(snapshot.bytes / 1024)} KB</td>
                <td>
                  <button
                    onClick={() => {
                      setConfirmRestore(snapshot.file);
                      setRestoreError(null);
                    }}
                  >
                    Restore
                  </button>
                </td>
              </tr>
            ))}
            {(backup?.snapshots ?? []).length === 0 && (
              <tr><td colSpan={3} className="empty">No backups available.</td></tr>
            )}
          </tbody>
        </table>

        {confirmRestore && (
          <>
            <p className="error">
              This will replace all current data with the contents of that backup and restart the
              app. The data being replaced is saved to a new backup first, so this can be undone.
            </p>
            <button className="primary" onClick={() => void restoreNow(confirmRestore)}>
              Yes, Restore and Restart
            </button>
            <button
              onClick={() => {
                setConfirmRestore(null);
                setRestoreError(null);
              }}
            >
              Cancel
            </button>
            {restoreError && <p className="error">{restoreError}</p>}
          </>
        )}
      </div>

      <div className="panel">
        <h3>Import Existing Records</h3>
        <p className="field-hint">
          Import motorcycles first, then people, then sales — a sale is matched to its motorcycle
          by engine number and to its people by CNIC, so those must already exist.
        </p>
        <p className="field-hint">
          For a customer already part way through a contract, put the total already collected in an
          <code> already_paid </code> column. It is recorded against the account but never counted
          as income.
        </p>

        <div className="row">
          <Field label="Import Type">
            <select
              aria-label="Import Type"
              value={importKind}
              onChange={(e) => setImportKind(e.target.value as ImportKind)}
            >
              <option value="motorcycles">Motorcycles</option>
              <option value="people">People</option>
              <option value="sales">Sales</option>
            </select>
          </Field>
        </div>

        <Field label="CSV Contents" hint="Paste the file contents, including the header row.">
          <textarea
            aria-label="CSV Contents"
            rows={8}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />
        </Field>

        <button className="primary" disabled={!csvText.trim()} onClick={() => void runImport()}>
          Import
        </button>

        {importMessage && <p className="field-hint">{importMessage}</p>}
        {importError && (
          <>
            <p className="error">{importError}</p>
            <p className="field-hint">Nothing was imported — fix that row and try the whole file again.</p>
          </>
        )}
      </div>
    </>
  );
}
