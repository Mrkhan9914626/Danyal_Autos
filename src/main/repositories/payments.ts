import type { Db } from '../db/connection';
import type { IsoDate, IsoTimestamp, PaymentKind, PaymentMethod } from '../domain/types';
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

/**
 * The effective due date of the oldest installment each payment was applied
 * against — what "on time or late" is judged against. Effective means an
 * extension is honoured when it moved the date later, matching `deriveAccount`,
 * so time granted before a payment lands is not held against it. Payments that
 * only cover unapplied credit (advance, opening balance) have no entry here.
 */
export function earliestDueDateByPaymentId(db: Db, saleId: number): Record<number, IsoDate> {
  const rows = db
    .prepare(
      `SELECT a.payment_id AS paymentId,
              MIN(CASE WHEN e.new_due_date > i.due_date THEN e.new_due_date ELSE i.due_date END)
                AS dueDate
       FROM allocations a
       JOIN installments i ON i.id = a.installment_id
       JOIN payments p ON p.id = a.payment_id
       LEFT JOIN extensions e ON e.installment_id = i.id
       WHERE p.sale_id = ? AND a.installment_id IS NOT NULL
       GROUP BY a.payment_id`,
    )
    .all(saleId) as { paymentId: number; dueDate: string }[];

  const dueDates: Record<number, IsoDate> = {};
  for (const row of rows) {
    dueDates[row.paymentId] = row.dueDate;
  }
  return dueDates;
}

export interface AllocationEvent {
  installmentId: number;
  amount: number;
  paidAt: IsoTimestamp;
}

/**
 * Every installment allocation on this sale, in the order the money actually
 * arrived. Lets a caller replay, for each installment, the running total it
 * had received as of any past date -- rather than only its current total.
 */
export function allocationEventsBySale(db: Db, saleId: number): AllocationEvent[] {
  const rows = db
    .prepare(
      `SELECT a.installment_id AS installmentId, a.amount AS amount, p.paid_at AS paidAt
       FROM allocations a
       JOIN payments p ON p.id = a.payment_id
       WHERE p.sale_id = ? AND a.installment_id IS NOT NULL
       ORDER BY p.paid_at, p.id, a.id`,
    )
    .all(saleId) as AllocationEvent[];
  return rows;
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

/**
 * Batched forms of `allocatedByInstallmentId`, `unappliedCredit` and
 * `earliestDueDateByPaymentId`, one query each for every sale rather than one
 * per khata. Installment and payment ids are unique across the whole table,
 * so a caller deriving several accounts at once can look each sale's rows up
 * in these maps directly instead of re-querying per sale (finding SHR-17).
 */
export function allocatedByInstallmentIdAll(db: Db): Record<number, number> {
  const rows = db
    .prepare(
      `SELECT installment_id AS installmentId, SUM(amount) AS total
       FROM allocations
       WHERE installment_id IS NOT NULL
       GROUP BY installment_id`,
    )
    .all() as { installmentId: number; total: number }[];

  const totals: Record<number, number> = {};
  for (const row of rows) {
    totals[row.installmentId] = row.total;
  }
  return totals;
}

export function unappliedCreditBySaleAll(db: Db): Record<number, number> {
  const rows = db
    .prepare(
      `SELECT p.sale_id AS saleId, SUM(a.amount) AS total
       FROM allocations a
       JOIN payments p ON p.id = a.payment_id
       WHERE a.installment_id IS NULL
       GROUP BY p.sale_id`,
    )
    .all() as { saleId: number; total: number }[];

  const totals: Record<number, number> = {};
  for (const row of rows) {
    totals[row.saleId] = row.total;
  }
  return totals;
}

export function earliestDueDateByPaymentIdAll(db: Db): Record<number, IsoDate> {
  const rows = db
    .prepare(
      `SELECT a.payment_id AS paymentId,
              MIN(CASE WHEN e.new_due_date > i.due_date THEN e.new_due_date ELSE i.due_date END)
                AS dueDate
       FROM allocations a
       JOIN installments i ON i.id = a.installment_id
       LEFT JOIN extensions e ON e.installment_id = i.id
       WHERE a.installment_id IS NOT NULL
       GROUP BY a.payment_id`,
    )
    .all() as { paymentId: number; dueDate: string }[];

  const dueDates: Record<number, IsoDate> = {};
  for (const row of rows) {
    dueDates[row.paymentId] = row.dueDate;
  }
  return dueDates;
}
