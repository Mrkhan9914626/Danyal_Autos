import type { Db } from '../db/connection';
import type { IsoDate, IsoTimestamp, PaymentMethod, PaymentTiming } from '../domain/types';
import { allocatePayment, type AllocationTarget } from '../domain/allocation';
import { sumRupees, formatRupees } from '../domain/money';
import { deriveAccount, type AccountSummary } from '../domain/account';
import { findSaleById, type SaleRow } from '../repositories/sales';
import { listInstallmentsBySale, listAllInstallments, type InstallmentRow } from '../repositories/installments';
import {
  insertPayment,
  insertAllocations,
  listPaymentsBySale,
  listAllPayments,
  allocatedByInstallmentId,
  allocatedByInstallmentIdAll,
  earliestDueDateByPaymentId,
  earliestDueDateByPaymentIdAll,
  unappliedCredit,
  unappliedCreditBySaleAll,
  type PaymentRow,
} from '../repositories/payments';
import { findMotorcycleById, listMotorcycles, type MotorcycleRow } from '../repositories/motorcycles';
import { findPersonById, listAllPeople, type PersonRow } from '../repositories/people';
import { getSetting, nextReceiptNumber } from '../repositories/settings';
import { indexEntity, searchIndex, saleLabel, type SearchHit } from '../repositories/searchIndex';
import { extensionsByInstallmentId, allExtensionsByInstallmentId } from '../repositories/extensions';
import { listSaleIdsByCustomer } from '../repositories/saleDeletion';

export interface RecordPaymentInput {
  saleId: number;
  amount: number;
  method: PaymentMethod;
  paidAt: IsoTimestamp;
  notes?: string | null;
  /** Must be true to record a payment larger than the baqaya still owed. */
  confirmOverpayment?: boolean | undefined;
}

export interface PaymentView extends PaymentRow {
  /** Effective due date of the oldest installment this payment paid down, extensions included; null for advance/opening-balance money. */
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

/**
 * What is still owed on a sale's schedule. Date-independent — an extension
 * moves when money is due, never whether it is owed — so this is the same
 * number `deriveAccount` reports as `outstanding`, without the full derive.
 * A cash sale has no schedule at all, so it is always 0.
 */
function outstandingOf(db: Db, saleId: number): number {
  const allocated = allocatedByInstallmentId(db, saleId);
  return sumRupees(
    listInstallmentsBySale(db, saleId).map((row) =>
      Math.max(0, row.amount - (allocated[row.id] ?? 0)),
    ),
  );
}

/**
 * Search restricted to accounts that can actually take a payment. A cash sale
 * was paid in full at the counter and a settled khata has nothing left to
 * collect; offering either in the Record Payment box invites a receipt that
 * lands nowhere but unapplied credit.
 *
 * A hit on a `person` row — a CNIC or phone number, say — carries no `saleId`
 * of its own, since the same person can be on file without a sale at all or
 * across several. Such a hit is resolved here to that person's own khatas via
 * `customer_id`, live, rather than baking CNIC/phone into the sale's indexed
 * terms — which would go stale the moment someone corrected a customer's CNIC
 * after the sale was created.
 */
export function searchPayableAccounts(db: Db, query: string): SearchHit[] {
  const seen = new Set<number>();
  const accounts: SearchHit[] = [];

  for (const hit of searchIndex(db, query)) {
    const saleIds =
      hit.saleId !== null ? [hit.saleId] : hit.entity === 'person' ? listSaleIdsByCustomer(db, hit.entityId) : [];

    for (const saleId of saleIds) {
      if (seen.has(saleId)) continue;

      const sale = findSaleById(db, saleId);
      if (!sale || sale.type === 'cash') continue;
      if (outstandingOf(db, saleId) === 0) continue;

      seen.add(saleId);
      // One row per account, under the account's own name. A receipt number and
      // an amount both match payment rows, so without this a khata with three
      // instalments of the same size would list itself three times, each row
      // named after a receipt rather than the account being paid.
      accounts.push({
        entity: 'sale',
        entityId: saleId,
        saleId,
        label: saleLabel(db, saleId) ?? hit.label,
      });
    }
  }

  return accounts.sort((a, b) => a.label.localeCompare(b.label));
}

function requireSale(db: Db, saleId: number): SaleRow {
  const sale = findSaleById(db, saleId);
  if (!sale) {
    throw new Error(`Sale ${saleId} not found`);
  }
  return sale;
}

/**
 * `foreign_keys = ON` guarantees a sale's motorcycle and customer are on file,
 * so reaching this throw means the database was hand-edited or restored from
 * something inconsistent. Saying which record is missing beats handing the
 * screen a null to crash on — a screen that throws while drawing takes the
 * whole window with it.
 */
function present<T>(row: T | null, missing: string): T {
  if (row === null) {
    throw new Error(`${missing}, so this khata cannot be opened. Restore a backup to repair it.`);
  }
  return row;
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
    motorcycle: present(
      findMotorcycleById(db, sale.motorcycleId),
      `Motorcycle ${sale.motorcycleId} is not on file`,
    ),
    customer: present(
      findPersonById(db, sale.customerId),
      `Customer ${sale.customerId} is not on file`,
    ),
    // A guarantor is genuinely optional, so a missing one is not a fault.
    guarantor: sale.guarantorId ? findPersonById(db, sale.guarantorId) : null,
    payments: listPaymentsBySale(db, saleId).map((payment) => withTiming(payment, dueDates[payment.id])),
  };
}

/**
 * Batched form of `getAccount` for every sale in `sales`. Dashboard, Alerts
 * and Completed Sales each used to call `getAccount` once per khata — roughly
 * eight database round trips per sale, all of it on the main process, which
 * blocks the whole app while it runs (finding SHR-17). This fetches
 * installments, allocations, extensions, payments, motorcycles and people
 * once each for the whole table, then derives every account in memory —
 * `deriveAccount` is already pure and cheap; the per-sale queries were the
 * cost, not the math.
 *
 * Installment and payment ids are unique across every sale, so the
 * allocation/extension/due-date maps below are looked up directly per
 * installment or payment id with no per-sale slicing needed.
 */
export function getAccountsBySale(
  db: Db,
  today: IsoDate,
  sales: SaleRow[],
): Map<number, AccountView> {
  const installmentsBySale = new Map<number, InstallmentRow[]>();
  for (const row of listAllInstallments(db)) {
    const list = installmentsBySale.get(row.saleId);
    if (list) list.push(row);
    else installmentsBySale.set(row.saleId, [row]);
  }

  const paymentsBySale = new Map<number, PaymentRow[]>();
  for (const row of listAllPayments(db)) {
    const list = paymentsBySale.get(row.saleId);
    if (list) list.push(row);
    else paymentsBySale.set(row.saleId, [row]);
  }

  const allocated = allocatedByInstallmentIdAll(db);
  const unappliedBySale = unappliedCreditBySaleAll(db);
  const extensions = allExtensionsByInstallmentId(db);
  const dueDatesByPayment = earliestDueDateByPaymentIdAll(db);
  const defaulterThreshold = Number(getSetting(db, 'defaulter_threshold'));
  const motorcycles = new Map(listMotorcycles(db).map((m) => [m.id, m]));
  const people = new Map(listAllPeople(db).map((p) => [p.id, p]));

  const accounts = new Map<number, AccountView>();
  for (const sale of sales) {
    const installments = installmentsBySale.get(sale.id) ?? [];

    const summary = deriveAccount({
      installments,
      allocatedByInstallmentId: allocated,
      unappliedCredit: unappliedBySale[sale.id] ?? 0,
      extensionsByInstallmentId: extensions,
      today,
      defaulterThreshold,
    });

    const payments = (paymentsBySale.get(sale.id) ?? []).map((payment) =>
      withTiming(payment, dueDatesByPayment[payment.id]),
    );

    accounts.set(sale.id, {
      ...summary,
      sale,
      motorcycle: present(
        motorcycles.get(sale.motorcycleId) ?? null,
        `Motorcycle ${sale.motorcycleId} is not on file`,
      ),
      customer: present(
        people.get(sale.customerId) ?? null,
        `Customer ${sale.customerId} is not on file`,
      ),
      guarantor: sale.guarantorId ? (people.get(sale.guarantorId) ?? null) : null,
      payments,
    });
  }

  return accounts;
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
    if (sale.type === 'cash') {
      throw new Error('A cash sale is paid in full at the counter — there is nothing to collect');
    }
    const outstanding = outstandingOf(db, input.saleId);
    if (outstanding === 0) {
      throw new Error('This account is already settled — there is nothing left to pay');
    }
    if (input.amount > outstanding && !input.confirmOverpayment) {
      throw new Error(
        `Rs ${formatRupees(input.amount)} is more than the Rs ${formatRupees(outstanding)} owed on ` +
          `this khata. Rs ${formatRupees(input.amount - outstanding)} would be left as unapplied ` +
          `credit instead of paying off an installment.`,
      );
    }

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
