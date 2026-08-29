import type { Db } from '../db/connection';
import type { IsoDate } from '../domain/types';
import type { ScheduleRow } from '../domain/schedule';

export interface InstallmentRow {
  id: number;
  saleId: number;
  number: number;
  dueDate: IsoDate;
  amount: number;
}

interface RawInstallment {
  id: number;
  sale_id: number;
  number: number;
  due_date: string;
  amount: number;
}

function toInstallment(raw: RawInstallment): InstallmentRow {
  return {
    id: raw.id,
    saleId: raw.sale_id,
    number: raw.number,
    dueDate: raw.due_date,
    amount: raw.amount,
  };
}

export function insertInstallments(db: Db, saleId: number, rows: ScheduleRow[]): void {
  const statement = db.prepare(
    'INSERT INTO installments (sale_id, number, due_date, amount) VALUES (?, ?, ?, ?)',
  );
  for (const row of rows) {
    statement.run(saleId, row.number, row.dueDate, row.amount);
  }
}

/** Always ordered oldest first — payment allocation depends on this order. */
export function listInstallmentsBySale(db: Db, saleId: number): InstallmentRow[] {
  const rows = db
    .prepare('SELECT * FROM installments WHERE sale_id = ? ORDER BY number')
    .all(saleId) as RawInstallment[];
  return rows.map(toInstallment);
}

/** Every installment in the database, for callers deriving accounts for every sale at once. */
export function listAllInstallments(db: Db): InstallmentRow[] {
  const rows = db.prepare('SELECT * FROM installments ORDER BY sale_id, number').all() as RawInstallment[];
  return rows.map(toInstallment);
}
