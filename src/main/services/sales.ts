import type { Db } from '../db/connection';
import type { IsoDate, IsoTimestamp, PaymentMethod, SaleType } from '../domain/types';
import {
  generateScheduleByAmount,
  generateScheduleByCount,
  scheduleFromRows,
  type ScheduleRow,
} from '../domain/schedule';
import {
  insertSale,
  findSaleById,
  findSaleByKhata,
  setChitReceived,
} from '../repositories/sales';
import { insertInstallments } from '../repositories/installments';
import { insertPayment } from '../repositories/payments';
import { markMotorcycleSold, findMotorcycleById } from '../repositories/motorcycles';
import { findPersonById, type NewPerson } from '../repositories/people';
import { createPerson } from './people';
import { nextReceiptNumber, nextCashKhataNumber } from '../repositories/settings';
import { indexEntity } from '../repositories/searchIndex';

export interface CreateSaleInput {
  /** Omitted on a cash sale, which is numbered for us. */
  khataNumber?: string;
  type: SaleType;
  motorcycleId: number;
  /**
   * Either side of a sale is somebody already on file or somebody new. New
   * people are inserted inside the sale's own transaction rather than by a
   * call of their own beforehand, so a rejected sale leaves nobody behind —
   * and a corrected retry does not write a second copy of them.
   */
  customerId?: number;
  customer?: NewPerson;
  guarantorId?: number | null;
  guarantor?: NewPerson;
  salePrice: number;
  advanceAmount: number;
  saleDate: IsoDate;
  method: PaymentMethod;
  notes?: string | null;
  openingBaqaya?: number;
  firstDueDate?: IsoDate;
  dueDay?: number;
  /** Whether the customer received their chit at the time of the sale. */
  chitReceived?: boolean;
  installmentAmount?: number;
  installmentCount?: number;
  installments?: { dueDate: IsoDate; amount: number }[];
}

export interface CreateSaleResult {
  saleId: number;
  khataNumber: string;
  advanceReceiptNo: string | null;
  /** Who the sale ended up attached to — newly inserted here, or already on file. */
  customerId: number;
  guarantorId: number | null;
}

/**
 * A chit travels company -> showroom -> customer, never skipping the middle
 * step. Recording a customer chit on a motorcycle whose own chit is still
 * pending would claim the showroom handed over paper it has not received.
 */
const CHIT_NOT_YET_WITH_SHOWROOM =
  'The company chit for this motorcycle has not arrived yet, so it cannot be handed over.';

function requireCompanyChit(db: Db, motorcycleId: number): void {
  const bike = findMotorcycleById(db, motorcycleId);
  // A motorcycle that is not on file at all is a different fault, and the
  // foreign key already reports it; only judge the chit of one that exists.
  if (bike && bike.chitStatus !== 'received') {
    throw new Error(CHIT_NOT_YET_WITH_SHOWROOM);
  }
}

/** Steps past any number the owner happened to type into a credit sale. */
function generateCashKhataNumber(db: Db): string {
  let number = nextCashKhataNumber(db);
  while (findSaleByKhata(db, number)) {
    number = nextCashKhataNumber(db);
  }
  return number;
}

function buildSchedule(input: CreateSaleInput, baqaya: number): ScheduleRow[] {
  if (input.type === 'muddat') {
    if (
      input.installmentAmount !== undefined ||
      input.installmentCount !== undefined ||
      input.firstDueDate !== undefined
    ) {
      throw new Error(
        'A Muddat sale takes an explicit installment schedule, not an amount, count or first due date',
      );
    }
    if (!input.installments || input.installments.length === 0) {
      throw new Error('A Muddat sale needs at least one scheduled installment');
    }
    return scheduleFromRows(input.installments, baqaya);
  }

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

/** Nobody is both an id and a set of details, and a sale always has a customer. */
function assertPeopleGiven(input: CreateSaleInput): void {
  if (input.customerId !== undefined && input.customer !== undefined) {
    throw new Error('Send either a customer already on file or the details of a new one, not both');
  }
  if (input.customerId === undefined && input.customer === undefined) {
    throw new Error('A sale needs a customer');
  }
  if (input.guarantorId != null && input.guarantor !== undefined) {
    throw new Error('Send either a guarantor already on file or the details of a new one, not both');
  }
}

/**
 * One transaction covers the customer and guarantor, the sale row, the
 * motorcycle going out of stock, the generated schedule, the advance payment
 * with its receipt number, and the search index. A duplicate khata number
 * therefore leaves nothing behind.
 */
export function createSale(
  db: Db,
  input: CreateSaleInput,
  now: IsoTimestamp,
): CreateSaleResult {
  assertPeopleGiven(input);

  if (input.type === 'cash' && input.advanceAmount !== input.salePrice) {
    throw new Error('A cash sale must be paid in full');
  }

  if (input.type !== 'cash' && !input.khataNumber?.trim()) {
    throw new Error('A credit sale needs a khata number');
  }

  if (input.chitReceived) {
    requireCompanyChit(db, input.motorcycleId);
  }

  const baqaya =
    input.type === 'cash'
      ? 0
      : input.openingBaqaya ?? input.salePrice - input.advanceAmount;

  const schedule = input.type === 'cash' ? [] : buildSchedule(input, baqaya);

  return db.transaction(() => {
    // A person given as details is inserted here, inside the sale's own
    // transaction. better-sqlite3 runs a nested transaction as a savepoint, so
    // createPerson's insert and its search index row roll back with this one.
    const customerId = input.customer ? createPerson(db, input.customer, now) : input.customerId!;
    const guarantorId = input.guarantor
      ? createPerson(db, input.guarantor, now)
      : input.guarantorId ?? null;

    const khataNumber = input.khataNumber?.trim() || generateCashKhataNumber(db);

    if (findSaleByKhata(db, khataNumber)) {
      throw new Error(`Khata number "${khataNumber}" is already in use.`);
    }

    const saleId = insertSale(
      db,
      {
        khataNumber,
        type: input.type,
        motorcycleId: input.motorcycleId,
        customerId,
        guarantorId,
        salePrice: input.salePrice,
        advanceAmount: input.advanceAmount,
        openingBaqaya: baqaya,
        saleDate: input.saleDate,
        dueDay: input.dueDay ?? null,
        chitReceived: input.chitReceived ?? false,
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
        label: `Receipt ${advanceReceiptNo} — Khata ${khataNumber}`,
        terms: [advanceReceiptNo],
      });
    }

    const customer = findPersonById(db, customerId);
    const bike = findMotorcycleById(db, input.motorcycleId);

    indexEntity(db, {
      entity: 'sale',
      entityId: saleId,
      saleId,
      label: `Khata ${khataNumber} — ${customer?.name ?? 'Unknown'}`,
      terms: [khataNumber, customer?.name, bike?.engineNo, bike?.chassisNo],
    });

    return { saleId, khataNumber, advanceReceiptNo, customerId, guarantorId };
  })();
}

/**
 * The customer's chit rarely changes hands on the day of the sale. Whenever it
 * does arrive, the account it belongs to is where the owner marks it — the
 * motorcycle's own chit from the company is a separate errand, tracked on Stock.
 */
export function receiveCustomerChit(db: Db, saleId: number): void {
  const sale = findSaleById(db, saleId);
  if (!sale) {
    throw new Error(`Sale ${saleId} not found`);
  }
  requireCompanyChit(db, sale.motorcycleId);
  setChitReceived(db, saleId, true);
}

export { findSaleById };
