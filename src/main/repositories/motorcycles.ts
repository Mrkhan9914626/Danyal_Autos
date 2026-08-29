import type { Db } from '../db/connection';
import type { ChitStatus, IsoDate, IsoTimestamp, StockStatus } from '../domain/types';

export interface MotorcycleRow {
  id: number;
  company: string;
  model: string;
  colour: string | null;
  engineNo: string;
  chassisNo: string;
  costPrice: number;
  salePrice: number;
  stockStatus: StockStatus;
  chitStatus: ChitStatus;
  acquiredOn: IsoDate;
  createdAt: IsoTimestamp;
}

export interface NewMotorcycle {
  company: string;
  model: string;
  colour?: string | null;
  engineNo: string;
  chassisNo: string;
  costPrice: number;
  salePrice: number;
  acquiredOn: IsoDate;
}

interface RawMotorcycle {
  id: number;
  company: string;
  model: string;
  colour: string | null;
  engine_no: string;
  chassis_no: string;
  cost_price: number;
  sale_price: number;
  stock_status: StockStatus;
  chit_status: ChitStatus;
  acquired_on: string;
  created_at: string;
}

function toMotorcycle(raw: RawMotorcycle): MotorcycleRow {
  return {
    id: raw.id,
    company: raw.company,
    model: raw.model,
    colour: raw.colour,
    engineNo: raw.engine_no,
    chassisNo: raw.chassis_no,
    costPrice: raw.cost_price,
    salePrice: raw.sale_price,
    stockStatus: raw.stock_status,
    chitStatus: raw.chit_status,
    acquiredOn: raw.acquired_on,
    createdAt: raw.created_at,
  };
}

export function insertMotorcycle(db: Db, bike: NewMotorcycle, now: IsoTimestamp): number {
  const result = db
    .prepare(
      `INSERT INTO motorcycles
         (company, model, colour, engine_no, chassis_no,
          cost_price, sale_price, acquired_on, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      bike.company,
      bike.model,
      bike.colour ?? null,
      bike.engineNo,
      bike.chassisNo,
      bike.costPrice,
      bike.salePrice,
      bike.acquiredOn,
      now,
    );
  return Number(result.lastInsertRowid);
}

export function findMotorcycleById(db: Db, id: number): MotorcycleRow | null {
  const raw = db.prepare('SELECT * FROM motorcycles WHERE id = ?').get(id) as
    | RawMotorcycle
    | undefined;
  return raw ? toMotorcycle(raw) : null;
}

export function findMotorcycleByEngineNo(db: Db, engineNo: string): MotorcycleRow | null {
  const raw = db.prepare('SELECT * FROM motorcycles WHERE engine_no = ?').get(engineNo) as
    | RawMotorcycle
    | undefined;
  return raw ? toMotorcycle(raw) : null;
}

/**
 * Stock status and chit status are independent axes: a sold motorcycle can
 * still be waiting for its chit, so they filter separately.
 */
export function listMotorcycles(
  db: Db,
  filter: { stockStatus?: StockStatus; chitStatus?: ChitStatus } = {},
): MotorcycleRow[] {
  const clauses: string[] = [];
  const params: string[] = [];

  if (filter.stockStatus) {
    clauses.push('stock_status = ?');
    params.push(filter.stockStatus);
  }
  if (filter.chitStatus) {
    clauses.push('chit_status = ?');
    params.push(filter.chitStatus);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM motorcycles ${where} ORDER BY company, model, engine_no`)
    .all(...params) as RawMotorcycle[];

  return rows.map(toMotorcycle);
}

export function markMotorcycleSold(db: Db, id: number): void {
  const result = db
    .prepare(`UPDATE motorcycles SET stock_status = 'sold' WHERE id = ? AND stock_status = 'available'`)
    .run(id);
  if (result.changes === 0) {
    throw new Error('That motorcycle has already been sold.');
  }
}

/**
 * Undoes the sale side of a motorcycle when its khata is erased. Without this a
 * bike would stay 'sold' with no sale behind it — invisible in available stock
 * and impossible to sell again.
 */
export function markMotorcycleAvailable(db: Db, id: number): void {
  db.prepare(`UPDATE motorcycles SET stock_status = 'available' WHERE id = ?`).run(id);
}

/**
 * Assumes the caller has already taken out any sale pointing at this bike —
 * `foreign_keys` is ON, so a surviving contract would block the delete.
 */
export function deleteMotorcycle(db: Db, id: number): void {
  db.prepare('DELETE FROM motorcycles WHERE id = ?').run(id);
}

export function setChitStatus(db: Db, id: number, status: ChitStatus): void {
  db.prepare('UPDATE motorcycles SET chit_status = ? WHERE id = ?').run(status, id);
}
