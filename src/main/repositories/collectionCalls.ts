import type { Db } from '../db/connection';
import type { IsoDate } from '../domain/types';

export type CallOutcome = 'promised' | 'no_answer' | 'refused' | 'paid' | 'other';

export interface CallRow {
  id: number;
  saleId: number;
  calledOn: IsoDate;
  outcome: CallOutcome;
  notes: string | null;
}

interface RawCall {
  id: number;
  sale_id: number;
  called_on: string;
  outcome: CallOutcome;
  notes: string | null;
}

function toCall(raw: RawCall): CallRow {
  return {
    id: raw.id,
    saleId: raw.sale_id,
    calledOn: raw.called_on,
    outcome: raw.outcome,
    notes: raw.notes,
  };
}

export function logCall(
  db: Db,
  input: { saleId: number; calledOn: IsoDate; outcome: CallOutcome; notes?: string | null },
): number {
  const result = db
    .prepare(
      'INSERT INTO collection_calls (sale_id, called_on, outcome, notes) VALUES (?, ?, ?, ?)',
    )
    .run(input.saleId, input.calledOn, input.outcome, input.notes ?? null);
  return Number(result.lastInsertRowid);
}

export function listCallsBySale(db: Db, saleId: number): CallRow[] {
  const rows = db
    .prepare('SELECT * FROM collection_calls WHERE sale_id = ? ORDER BY called_on DESC, id DESC')
    .all(saleId) as RawCall[];
  return rows.map(toCall);
}

/** Powers the "last contacted" column on the collections panel. */
export function lastCallBySaleId(db: Db): Record<number, IsoDate> {
  const rows = db
    .prepare(
      `SELECT sale_id AS saleId, MAX(called_on) AS lastCalled
       FROM collection_calls GROUP BY sale_id`,
    )
    .all() as { saleId: number; lastCalled: string }[];

  const map: Record<number, IsoDate> = {};
  for (const row of rows) {
    map[row.saleId] = row.lastCalled;
  }
  return map;
}
