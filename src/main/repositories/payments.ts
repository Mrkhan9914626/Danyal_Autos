import type { Db } from '../db/connection';
import type { IsoTimestamp, PaymentKind, PaymentMethod } from '../domain/types';
import type { AllocationDraft } from '../domain/allocation';

export interface PaymentRow {
  id: number;
  saleId: number;
  receiptNo: string;
  amount: number;
  paidAt: IsoTimestamp;
  kind: PaymentKind;
  method: PaymentMethod;
  notes: string | null;
}

export interface NewPayment {
  saleId: number;
  receiptNo: string;
  amount: number;
  paidAt: IsoTimestamp;
  kind: PaymentKind;
  method: PaymentMethod;
  notes?: string | null;
}

interface RawPayment {
  id: number;
  sale_id: number;
  receipt_no: string;
  amount: number;
  paid_at: string;
  kind: PaymentKind;
  method: PaymentMethod;
  notes: string | null;
}

function toPayment(raw: RawPayment): PaymentRow {
  return {
    id: raw.id,
    saleId: raw.sale_id,
    receiptNo: raw.receipt_no,
    amount: raw.amount,
    paidAt: raw.paid_at,
    kind: raw.kind,
    method: raw.method,
    notes: raw.notes,
  };
}

export function insertPayment(db: Db, payment: NewPayment): number {
  const result = db
    .prepare(
      `INSERT INTO payments (sale_id, receipt_no, amount, paid_at, kind, method, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      payment.saleId,
      payment.receiptNo,
      payment.amount,
      payment.paidAt,
      payment.kind,
      payment.method,
      payment.notes ?? null,
    );
  return Number(result.lastInsertRowid);
}

export function insertAllocations(
  db: Db,
  paymentId: number,
  drafts: AllocationDraft[],
): void {
  const statement = db.prepare(
    'INSERT INTO allocations (payment_id, installment_id, amount) VALUES (?, ?, ?)',
  );
  for (const draft of drafts) {
    statement.run(paymentId, draft.installmentId, draft.amount);
  }
}

export function listPaymentsBySale(db: Db, saleId: number): PaymentRow[] {
  const rows = db
    .prepare('SELECT * FROM payments WHERE sale_id = ? ORDER BY paid_at, id')
    .all(saleId) as RawPayment[];
  return rows.map(toPayment);
}

export function listAllPayments(db: Db): PaymentRow[] {
  const rows = db.prepare('SELECT * FROM payments ORDER BY paid_at, id').all() as RawPayment[];
  return rows.map(toPayment);
}

/** Payment history follows the person, not the sale (PRD section 9). */
export function listPaymentsByPerson(db: Db, personId: number): PaymentRow[] {
  const rows = db
    .prepare(
      `SELECT p.* FROM payments p
       JOIN sales s ON s.id = p.sale_id
       WHERE s.customer_id = ?
       ORDER BY p.paid_at, p.id`,
    )
    .all(personId) as RawPayment[];
  return rows.map(toPayment);
}

export function allocatedByInstallmentId(db: Db, saleId: number): Record<number, number> {
  const rows = db
    .prepare(
      `SELECT a.installment_id AS installmentId, SUM(a.amount) AS total
       FROM allocations a
       JOIN payments p ON p.id = a.payment_id
       WHERE p.sale_id = ? AND a.installment_id IS NOT NULL
       GROUP BY a.installment_id`,
    )
    .all(saleId) as { installmentId: number; total: number }[];

  const totals: Record<number, number> = {};
  for (const row of rows) {
    totals[row.installmentId] = row.total;
  }
  return totals;
}

/** Allocations with a null installment are money not yet applied to any row. */
export function unappliedCredit(db: Db, saleId: number): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(a.amount), 0) AS total
       FROM allocations a
       JOIN payments p ON p.id = a.payment_id
       WHERE p.sale_id = ? AND a.installment_id IS NULL`,
    )
    .get(saleId) as { total: number };
  return row.total;
}
