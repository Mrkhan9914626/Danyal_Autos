import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { CollectionsChart } from '../components/CollectionsChart';
import { Field } from '../components/Field';
import type { DashboardView } from '../../main/services/dashboard';

const PASSWORD_KEY = 'dashboard_password';

export function Dashboard(): JSX.Element {
  const [password, setPassword] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState(false);

  useEffect(() => {
    api
      .getSettings()
      .then((settings) => setPassword(settings[PASSWORD_KEY] || ''))
      .catch((err) => setLoadError(err instanceof Error ? err.message : String(err)));
  }, []);

  if (password === null) {
    return <p className={loadError ? 'error' : 'empty'}>{loadError ?? 'Loading…'}</p>;
  }

  if (password !== '' && !unlocked) {
    return <LockScreen expected={password} onUnlock={() => setUnlocked(true)} />;
  }

  return (
    <DashboardContent
      hasPassword={password !== ''}
      onPasswordSet={(value) => {
        setPassword(value);
        setUnlocked(true);
      }}
      onLock={() => setUnlocked(false)}
    />
  );
}

function LockScreen({ expected, onUnlock }: { expected: string; onUnlock: () => void }): JSX.Element {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(): void {
    if (value === expected) {
      onUnlock();
    } else {
      setError('Incorrect password.');
    }
  }

  return (
    <div className="panel lock-panel">
      <h2>Dashboard Locked</h2>
      <p className="field-hint">Enter the password to view this tab.</p>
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
      <button className="primary" onClick={submit}>Unlock</button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function PasswordForm({
  title,
  hint,
  onSave,
  onCancel,
}: {
  title: string;
  hint?: string | undefined;
  onSave: (password: string) => void;
  onCancel: () => void;
}): JSX.Element {
  const [value, setValue] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(): Promise<void> {
    if (value.length < 4) {
      setError('Password must be at least 4 characters.');
      return;
    }
    if (value !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      await api.setSetting({ key: PASSWORD_KEY, value });
      onSave(value);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <div className="panel lock-panel">
      <h2>{title}</h2>
      {hint && <p className="field-hint">{hint}</p>}
      <Field label="New Password">
        <input type="password" autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
      <Field label="Confirm Password">
        <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </Field>
      <button className="primary" disabled={saving} onClick={() => void submit()}>
        Save Password
      </button>{' '}
      <button disabled={saving} onClick={onCancel}>Cancel</button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function DashboardContent({
  hasPassword,
  onPasswordSet,
  onLock,
}: {
  hasPassword: boolean;
  onPasswordSet: (password: string) => void;
  onLock: () => void;
}): JSX.Element {
  const [view, setView] = useState<DashboardView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingPassword, setEditingPassword] = useState(false);

  useEffect(() => {
    async function load(): Promise<void> {
      try {
        setView(await api.getDashboard());
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
    void load();
  }, []);

  if (editingPassword) {
    return (
      <PasswordForm
        title={hasPassword ? 'Change Password' : 'Protect the Dashboard'}
        hint={hasPassword ? undefined : 'Set a password so only you can open this tab.'}
        onSave={(value) => {
          onPasswordSet(value);
          setEditingPassword(false);
        }}
        onCancel={() => setEditingPassword(false)}
      />
    );
  }

  if (!view) {
    return <p className={error ? 'error' : 'empty'}>{error ?? 'Loading…'}</p>;
  }

  return (
    <div className="dash">
      <div className="dash-header">
        <h2>Dashboard</h2>
        <div className="dash-lock-actions">
          <button className="btn-outline btn-open" onClick={() => setEditingPassword(true)}>
            {hasPassword ? 'Change Password' : 'Set Password'}
          </button>
          {hasPassword && (
            <button className="btn-outline btn-open" onClick={onLock}>
              Lock
            </button>
          )}
        </div>
      </div>

      <div className="dash-stats">
        <div className="dash-stat dash-stat-profit">
          <div className="dash-stat-label">Expected Profit</div>
          <strong className="dash-stat-figure"><Money amount={view.expectedProfit} /></strong>
          <div className="dash-stat-hint">across {view.activeSaleCount} active sales</div>
        </div>
        <div className="dash-stat dash-stat-capital">
          <div className="dash-stat-label">Capital Tied Up</div>
          <strong className="dash-stat-figure"><Money amount={view.capitalTiedUp} /></strong>
          <div className="dash-stat-hint">Baqaya Raqam still owed</div>
        </div>
        <div className="dash-stat dash-stat-today">
          <div className="dash-stat-label">Collected Today</div>
          <strong className="dash-stat-figure"><Money amount={view.today.total} /></strong>
          <div className="dash-stat-hint">
            Advances <Money amount={view.today.advance} /> · Installments{' '}
            <Money amount={view.today.installment} />
          </div>
        </div>
        <div className="dash-stat dash-stat-month">
          <div className="dash-stat-label">Collected This Month</div>
          <strong className="dash-stat-figure"><Money amount={view.month.total} /></strong>
          <div className="dash-stat-hint">
            Advances <Money amount={view.month.advance} /> · Installments{' '}
            <Money amount={view.month.installment} />
          </div>
        </div>
      </div>

      <CollectionsChart />
    </div>
  );
}
