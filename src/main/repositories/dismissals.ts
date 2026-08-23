import type { Db } from '../db/connection';
import type { IsoDate } from '../domain/types';

export interface DismissalRow {
  id: number;
  saleId: number;
  until: IsoDate;
  reason: string | null;
  madeOn: IsoDate;
}

export function dismissAlert(
  db: Db,
  input: { saleId: number; until: IsoDate; reason?: string | null; madeOn: IsoDate },
): number {
  const result = db
    .prepare('INSERT INTO dismissals (sale_id, until, reason, made_on) VALUES (?, ?, ?, ?)')
    .run(input.saleId, input.until, input.reason ?? null, input.madeOn);
  return Number(result.lastInsertRowid);
}

/**
 * A dismissal only hides the account from the collections panel. It changes no
 * balance and deletes nothing, and the account stays visible everywhere else.
 */
export function activeDismissalBySaleId(db: Db, today: IsoDate): Record<number, IsoDate> {
  const rows = db
    .prepare(
      `SELECT sale_id AS saleId, MAX(until) AS until
       FROM dismissals WHERE until >= ? GROUP BY sale_id`,
    )
    .all(today) as { saleId: number; until: string }[];

  const map: Record<number, IsoDate> = {};
  for (const row of rows) {
    map[row.saleId] = row.until;
  }
  return map;
}
