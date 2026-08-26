import type { Db } from '../db/connection';

export const DEFAULT_SETTINGS: Record<string, string> = {
  showroom_name: '',
  showroom_address: '',
  showroom_phone: '',
  receipt_prefix: 'R-',
  receipt_counter: '0',
  defaulter_threshold: '2',
  backup_folder: '',
  backup_retention: '60',
  dashboard_password: '',
};

/** Insert-if-absent, so re-running never clobbers what the owner has set. */
export function seedDefaultSettings(db: Db): void {
  const statement = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING',
  );
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    statement.run(key, value);
  }
}

export function getSetting(db: Db, key: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  if (!row) {
    throw new Error(`Unknown setting "${key}"`);
  }
  return row.value;
}

export function setSetting(db: Db, key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

export function getAllSettings(db: Db): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM settings').all() as {
    key: string;
    value: string;
  }[];
  const all: Record<string, string> = {};
  for (const row of rows) {
    all[row.key] = row.value;
  }
  return all;
}

/**
 * Must be called inside the caller's transaction. If the payment insert fails,
 * the counter increment rolls back with it, so no number is ever burned on a
 * payment that did not save, and no two payments can share one.
 */
export function nextReceiptNumber(db: Db): string {
  const counter = Number(getSetting(db, 'receipt_counter')) + 1;
  setSetting(db, 'receipt_counter', String(counter));
  return `${getSetting(db, 'receipt_prefix')}${String(counter).padStart(4, '0')}`;
}
