import type { Db } from '../db/connection';
import type { IsoDate } from '../domain/types';

export interface ExtensionRow {
  id: number;
  installmentId: number;
  newDueDate: IsoDate;
  reason: string | null;
  grantedOn: IsoDate;
}

interface RawExtension {
  id: number;
  installment_id: number;
  new_due_date: string;
  reason: string | null;
  granted_on: string;
}

function toExtension(raw: RawExtension): ExtensionRow {
  return {
    id: raw.id,
    installmentId: raw.installment_id,
    newDueDate: raw.new_due_date,
    reason: raw.reason,
    grantedOn: raw.granted_on,
  };
}

/** Upsert: an installment carries at most one effective due date. */
export function grantExtension(
  db: Db,
  input: { installmentId: number; newDueDate: IsoDate; reason?: string | null; grantedOn: IsoDate },
): void {
  db.prepare(
    `INSERT INTO extensions (installment_id, new_due_date, reason, granted_on)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(installment_id) DO UPDATE SET
       new_due_date = excluded.new_due_date,
       reason       = excluded.reason,
       granted_on   = excluded.granted_on`,
  ).run(input.installmentId, input.newDueDate, input.reason ?? null, input.grantedOn);
}

export function listExtensionsBySale(db: Db, saleId: number): ExtensionRow[] {
  const rows = db
    .prepare(
      `SELECT e.* FROM extensions e
       JOIN installments i ON i.id = e.installment_id
       WHERE i.sale_id = ?
       ORDER BY i.number`,
    )
    .all(saleId) as RawExtension[];
  return rows.map(toExtension);
}

export function extensionsByInstallmentId(db: Db, saleId: number): Record<number, IsoDate> {
  const map: Record<number, IsoDate> = {};
  for (const row of listExtensionsBySale(db, saleId)) {
    map[row.installmentId] = row.newDueDate;
  }
  return map;
}

/** Every extension in the database, keyed by installment id — installment ids are unique across sales, so this covers every khata in one query. */
export function allExtensionsByInstallmentId(db: Db): Record<number, IsoDate> {
  const rows = db
    .prepare('SELECT installment_id AS installmentId, new_due_date AS newDueDate FROM extensions')
    .all() as { installmentId: number; newDueDate: string }[];

  const map: Record<number, IsoDate> = {};
  for (const row of rows) {
    map[row.installmentId] = row.newDueDate;
  }
  return map;
}
