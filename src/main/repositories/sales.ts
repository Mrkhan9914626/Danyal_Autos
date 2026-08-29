import type { Db } from '../db/connection';
import type { IsoDate, IsoTimestamp, SaleType } from '../domain/types';

export interface SaleRow {
  id: number;
  khataNumber: string;
  type: SaleType;
  motorcycleId: number;
  customerId: number;
  guarantorId: number | null;
  salePrice: number;
  advanceAmount: number;
  openingBaqaya: number;
  saleDate: IsoDate;
  dueDay: number | null;
  chitReceived: boolean;
  notes: string | null;
  createdAt: IsoTimestamp;
}

export interface NewSale {
  khataNumber: string;
  type: SaleType;
  motorcycleId: number;
  customerId: number;
  guarantorId?: number | null;
  salePrice: number;
  advanceAmount: number;
  openingBaqaya: number;
  saleDate: IsoDate;
  dueDay?: number | null;
  chitReceived?: boolean;
  notes?: string | null;
}

interface RawSale {
  id: number;
  khata_number: string;
  type: SaleType;
  motorcycle_id: number;
  customer_id: number;
  guarantor_id: number | null;
  sale_price: number;
  advance_amount: number;
  opening_baqaya: number;
  sale_date: string;
  due_day: number | null;
  chit_received: number;
  notes: string | null;
  created_at: string;
}

function toSale(raw: RawSale): SaleRow {
  return {
    id: raw.id,
    khataNumber: raw.khata_number,
    type: raw.type,
    motorcycleId: raw.motorcycle_id,
    customerId: raw.customer_id,
    guarantorId: raw.guarantor_id,
    salePrice: raw.sale_price,
    advanceAmount: raw.advance_amount,
    openingBaqaya: raw.opening_baqaya,
    saleDate: raw.sale_date,
    dueDay: raw.due_day,
    chitReceived: raw.chit_received === 1,
    notes: raw.notes,
    createdAt: raw.created_at,
  };
}

export function insertSale(db: Db, sale: NewSale, now: IsoTimestamp): number {
  const result = db
    .prepare(
      `INSERT INTO sales
         (khata_number, type, motorcycle_id, customer_id, guarantor_id,
          sale_price, advance_amount, opening_baqaya, sale_date, due_day,
          chit_received, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      sale.khataNumber,
      sale.type,
      sale.motorcycleId,
      sale.customerId,
      sale.guarantorId ?? null,
      sale.salePrice,
      sale.advanceAmount,
      sale.openingBaqaya,
      sale.saleDate,
      sale.dueDay ?? null,
      sale.chitReceived ? 1 : 0,
      sale.notes ?? null,
      now,
    );
  return Number(result.lastInsertRowid);
}

export function findSaleById(db: Db, id: number): SaleRow | null {
  const raw = db.prepare('SELECT * FROM sales WHERE id = ?').get(id) as RawSale | undefined;
  return raw ? toSale(raw) : null;
}

export function findSaleByKhata(db: Db, khataNumber: string): SaleRow | null {
  const raw = db.prepare('SELECT * FROM sales WHERE khata_number = ?').get(khataNumber) as
    | RawSale
    | undefined;
  return raw ? toSale(raw) : null;
}

export function listSales(db: Db): SaleRow[] {
  const rows = db.prepare('SELECT * FROM sales ORDER BY id DESC').all() as RawSale[];
  return rows.map(toSale);
}

/**
 * The chit the customer takes away is often handed over days after the sale
 * itself, so the flag captured at sale time has to stay changeable.
 */
export function setChitReceived(db: Db, id: number, received: boolean): void {
  db.prepare('UPDATE sales SET chit_received = ? WHERE id = ?').run(received ? 1 : 0, id);
}
