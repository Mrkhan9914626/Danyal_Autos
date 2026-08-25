import type { Db } from '../db/connection';
import type { IsoDate, IsoTimestamp, PaymentMethod, PaymentTiming } from '../domain/types';
import { allocatePayment, type AllocationTarget } from '../domain/allocation';
import { deriveAccount, type AccountSummary } from '../domain/account';
import { findSaleById, type SaleRow } from '../repositories/sales';
import { listInstallmentsBySale } from '../repositories/installments';
import {
  insertPayment,
  insertAllocations,
  listPaymentsBySale,
  allocatedByInstallmentId,
  earliestDueDateByPaymentId,
  unappliedCredit,
  type PaymentRow,
} from '../repositories/payments';
import { findMotorcycleById, type MotorcycleRow } from '../repositories/motorcycles';
import { findPersonById, type PersonRow } from '../repositories/people';
import { getSetting, nextReceiptNumber } from '../repositories/settings';
import { indexEntity } from '../repositories/searchIndex';
import { extensionsByInstallmentId } from '../repositories/extensions';

export interface RecordPaymentInput {
  saleId: number;
  amount: number;
  method: PaymentMethod;
  paidAt: IsoTimestamp;
  notes?: string | null;
}

export interface PaymentView extends PaymentRow {
  /** Due date of the oldest installment this payment paid down; null for advance/opening-balance money. */
  dueDate: IsoDate | null;
  /** Whether the payment landed on or before that due date; null when there is no due date to judge it against. */
  timing: PaymentTiming | null;
}

export interface AccountView extends AccountSummary {
  sale: SaleRow;
  motorcycle: MotorcycleRow;
  customer: PersonRow;
  guarantor: PersonRow | null;
  payments: PaymentView[];
}

function withTiming(payment: PaymentRow, dueDate: IsoDate | undefined): PaymentView {
  const resolvedDueDate = dueDate ?? null;
  return {
    ...payment,
    dueDate: resolvedDueDate,
    timing: resolvedDueDate === null ? null : payment.paidAt.slice(0, 10) <= resolvedDueDate ? 'on_time' : 'late',
  };
}

export interface RecordPaymentResult {
  paymentId: number;
  receiptNo: string;
  account: AccountView;
}

function requireSale(db: Db, saleId: number): SaleRow {
  const sale = findSaleById(db, saleId);
  if (!sale) {
    throw new Error(`Sale ${saleId} not found`);
  }
  return sale;
}

export function getAccount(db: Db, saleId: number, today: IsoDate): AccountView {
  const sale = requireSale(db, saleId);
  const installments = listInstallmentsBySale(db, saleId);

  const summary = deriveAccount({
    installments,
    allocatedByInstallmentId: allocatedByInstallmentId(db, saleId),
    unappliedCredit: unappliedCredit(db, saleId),
    extensionsByInstallmentId: extensionsByInstallmentId(db, saleId),
    today,
    defaulterThreshold: Number(getSetting(db, 'defaulter_threshold')),
  });

  const dueDates = earliestDueDateByPaymentId(db, saleId);

  return {
    ...summary,
    sale,
    motorcycle: findMotorcycleById(db, sale.motorcycleId)!,
    customer: findPersonById(db, sale.customerId)!,
    guarantor: sale.guarantorId ? findPersonById(db, sale.guarantorId) : null,
    payments: listPaymentsBySale(db, saleId).map((payment) => withTiming(payment, dueDates[payment.id])),
  };
}

/**
 * The receipt number, the payment, its allocations and the search index all
 * commit together. If anything fails, no number is consumed.
 */
export function recordPayment(
  db: Db,
  input: RecordPaymentInput,
  today: IsoDate,
): RecordPaymentResult {
  const { paymentId, receiptNo } = db.transaction(() => {
    const sale = requireSale(db, input.saleId);
    const installments = listInstallmentsBySale(db, input.saleId);
    const allocated = allocatedByInstallmentId(db, input.saleId);

    const targets: AllocationTarget[] = installments.map((row) => ({
      installmentId: row.id,
      amount: row.amount,
      alreadyAllocated: allocated[row.id] ?? 0,
    }));

    const drafts = allocatePayment(input.amount, targets);
    const number = nextReceiptNumber(db);

    const id = insertPayment(db, {
      saleId: input.saleId,
      receiptNo: number,
      amount: input.amount,
      paidAt: input.paidAt,
      kind: 'installment',
      method: input.method,
      notes: input.notes ?? null,
    });

    insertAllocations(db, id, drafts);

    indexEntity(db, {
      entity: 'payment',
      entityId: id,
      saleId: input.saleId,
      label: `Receipt ${number} — Khata ${sale.khataNumber}`,
      terms: [number, String(input.amount)],
    });

    return { paymentId: id, receiptNo: number };
  })();

  return { paymentId, receiptNo, account: getAccount(db, input.saleId, today) };
}
