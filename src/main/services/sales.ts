import type { Db } from '../db/connection';
import type { IsoDate, IsoTimestamp, PaymentMethod, SaleType } from '../domain/types';
import {
  generateScheduleByAmount,
  generateScheduleByCount,
  type ScheduleRow,
} from '../domain/schedule';
import { insertSale, findSaleById } from '../repositories/sales';
import { insertInstallments, updateInstallment } from '../repositories/installments';
import { insertPayment, allocatedByInstallmentId } from '../repositories/payments';
import { markMotorcycleSold, findMotorcycleById } from '../repositories/motorcycles';
import { findPersonById } from '../repositories/people';
import { nextReceiptNumber } from '../repositories/settings';
import { indexEntity } from '../repositories/searchIndex';

export interface CreateSaleInput {
  khataNumber: string;
  type: SaleType;
  motorcycleId: number;
  customerId: number;
  guarantorId?: number | null;
  salePrice: number;
  advanceAmount: number;
  saleDate: IsoDate;
  method: PaymentMethod;
  notes?: string | null;
  openingBaqaya?: number;
  firstDueDate?: IsoDate;
  dueDay?: number;
  installmentAmount?: number;
  installmentCount?: number;
}

export interface CreateSaleResult {
  saleId: number;
  khataNumber: string;
  advanceReceiptNo: string | null;
}

function buildSchedule(input: CreateSaleInput, baqaya: number): ScheduleRow[] {
  const { installmentAmount, installmentCount, firstDueDate } = input;

  if (installmentAmount !== undefined && installmentCount !== undefined) {
    throw new Error('Supply either an installment amount or an installment count, not both');
  }
  if (installmentAmount === undefined && installmentCount === undefined) {
    throw new Error('Supply either an installment amount or an installment count');
  }
  if (!firstDueDate) {
    throw new Error('An installment sale needs a first due date');
  }

  return installmentAmount !== undefined
    ? generateScheduleByAmount(baqaya, installmentAmount, firstDueDate)
    : generateScheduleByCount(baqaya, installmentCount!, firstDueDate);
}

/**
 * One transaction covers the sale row, the motorcycle going out of stock, the
 * generated schedule, the advance payment with its receipt number, and the
 * search index. A duplicate khata number therefore leaves nothing behind.
 */
export function createSale(
  db: Db,
  input: CreateSaleInput,
  now: IsoTimestamp,
): CreateSaleResult {
  if (input.type === 'cash' && input.advanceAmount !== input.salePrice) {
    throw new Error('A cash sale must be paid in full');
  }

  const baqaya =
    input.type === 'cash'
      ? 0
      : input.openingBaqaya ?? input.salePrice - input.advanceAmount;

  const schedule = input.type === 'cash' ? [] : buildSchedule(input, baqaya);

  return db.transaction(() => {
    const saleId = insertSale(
      db,
      {
        khataNumber: input.khataNumber,
        type: input.type,
        motorcycleId: input.motorcycleId,
        customerId: input.customerId,
        guarantorId: input.guarantorId ?? null,
        salePrice: input.salePrice,
        advanceAmount: input.advanceAmount,
        openingBaqaya: baqaya,
        saleDate: input.saleDate,
        dueDay: input.dueDay ?? null,
        notes: input.notes ?? null,
      },
      now,
    );

    if (schedule.length > 0) {
      insertInstallments(db, saleId, schedule);
    }

    markMotorcycleSold(db, input.motorcycleId);

    let advanceReceiptNo: string | null = null;
    if (input.advanceAmount > 0) {
      advanceReceiptNo = nextReceiptNumber(db);
      const advancePaymentId = insertPayment(db, {
        saleId,
        receiptNo: advanceReceiptNo,
        amount: input.advanceAmount,
        paidAt: now,
        kind: 'advance',
        method: input.method,
      });
      indexEntity(db, {
        entity: 'payment',
        // The payment's own id, never the sale's. `indexEntity` deletes by
        // (entity, entity_id), so using saleId here would wipe the index row
        // of whichever real payment happens to share that number.
        entityId: advancePaymentId,
        saleId,
        label: `Receipt ${advanceReceiptNo} — Khata ${input.khataNumber}`,
        terms: [advanceReceiptNo],
      });
    }

    const customer = findPersonById(db, input.customerId);
    const bike = findMotorcycleById(db, input.motorcycleId);

    indexEntity(db, {
      entity: 'sale',
      entityId: saleId,
      saleId,
      label: `Khata ${input.khataNumber} — ${customer?.name ?? 'Unknown'}`,
      terms: [input.khataNumber, customer?.name, bike?.engineNo, bike?.chassisNo],
    });

    return { saleId, khataNumber: input.khataNumber, advanceReceiptNo };
  })();
}

/** Muddat schedules are negotiated, so each row can be edited on its own. */
export function editMuddatInstallment(
  db: Db,
  installmentId: number,
  patch: { dueDate: IsoDate; amount: number },
): void {
  const row = db
    .prepare('SELECT sale_id AS saleId FROM installments WHERE id = ?')
    .get(installmentId) as { saleId: number } | undefined;
  if (!row) {
    throw new Error(`Installment ${installmentId} not found`);
  }

  const allocated = allocatedByInstallmentId(db, row.saleId)[installmentId] ?? 0;
  if (patch.amount < allocated) {
    throw new Error(
      `This installment already has Rs ${allocated.toLocaleString('en-PK')} allocated — the new amount can't be less than that.`,
    );
  }

  updateInstallment(db, installmentId, patch);
}

export { findSaleById };
