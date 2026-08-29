import type { Db } from '../db/connection';

/**
 * Erasing a sale reaches into six tables, and the order matters: `foreign_keys`
 * is ON, so a child row left behind blocks its parent's delete. Everything here
 * assumes the caller has opened a transaction, so a failure part-way leaves the
 * khata whole rather than half-erased.
 */

export function listSaleIdsByCustomer(db: Db, personId: number): number[] {
  const rows = db
    .prepare('SELECT id FROM sales WHERE customer_id = ? ORDER BY id')
    .all(personId) as { id: number }[];
  return rows.map((row) => row.id);
}

/**
 * Normally one — `markMotorcycleSold` stops a bike being sold twice over. It
 * returns a list anyway because an erased-and-resold bike can leave more than
 * one contract behind, and a delete has to take all of them.
 */
export function listSaleIdsByMotorcycle(db: Db, motorcycleId: number): number[] {
  const rows = db
    .prepare('SELECT id FROM sales WHERE motorcycle_id = ? ORDER BY id')
    .all(motorcycleId) as { id: number }[];
  return rows.map((row) => row.id);
}

export function listPaymentIdsBySale(db: Db, saleId: number): number[] {
  const rows = db
    .prepare('SELECT id FROM payments WHERE sale_id = ? ORDER BY id')
    .all(saleId) as { id: number }[];
  return rows.map((row) => row.id);
}

/** Innermost rows first: allocations, then what they point at, then the sale. */
export function deleteSaleWithHistory(db: Db, saleId: number): void {
  db.prepare(
    'DELETE FROM allocations WHERE payment_id IN (SELECT id FROM payments WHERE sale_id = ?)',
  ).run(saleId);
  db.prepare('DELETE FROM payments WHERE sale_id = ?').run(saleId);
  db.prepare(
    'DELETE FROM extensions WHERE installment_id IN (SELECT id FROM installments WHERE sale_id = ?)',
  ).run(saleId);
  db.prepare('DELETE FROM installments WHERE sale_id = ?').run(saleId);
  db.prepare('DELETE FROM collection_calls WHERE sale_id = ?').run(saleId);
  db.prepare('DELETE FROM dismissals WHERE sale_id = ?').run(saleId);
  db.prepare('DELETE FROM sales WHERE id = ?').run(saleId);
}

/**
 * A contract that merely named this person as guarantor belongs to a different
 * customer, so it survives — only the link to the departing person goes.
 */
export function clearGuarantorLinks(db: Db, personId: number): void {
  db.prepare('UPDATE sales SET guarantor_id = NULL WHERE guarantor_id = ?').run(personId);
}

/**
 * True once no sale names this person as either customer or guarantor —
 * the only two ways `sales` points at `people`.
 */
export function isPersonUnreferenced(db: Db, personId: number): boolean {
  const row = db
    .prepare('SELECT 1 FROM sales WHERE customer_id = ? OR guarantor_id = ? LIMIT 1')
    .get(personId, personId);
  return row === undefined;
}
