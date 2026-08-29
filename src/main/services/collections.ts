import type { Db } from '../db/connection';
import type { IsoDate, SaleType } from '../domain/types';
import { buildCollections, type CollectionRow } from '../domain/collections';
import { listSales } from '../repositories/sales';
import { grantExtension } from '../repositories/extensions';
import {
  logCall,
  listCallsBySale,
  lastCallBySaleId,
  type CallOutcome,
  type CallRow,
} from '../repositories/collectionCalls';
import { dismissAlert, activeDismissalBySaleId } from '../repositories/dismissals';
import { isOnOrBefore } from '../domain/dates';
import { getAccount, getAccountsBySale } from './payments';

/**
 * Builds the call list. Every account is derived fresh, which is the whole
 * point of not storing status: open the app after a fortnight away and the
 * panel is correct without any catch-up job.
 */
export function listCollections(
  db: Db,
  today: IsoDate,
  dueSoonDays = 7,
): CollectionRow[] {
  const dismissals = activeDismissalBySaleId(db, today);
  const lastCalls = lastCallBySaleId(db);
  const sales = listSales(db);
  const accounts = getAccountsBySale(db, today, sales);

  const candidates = sales
    .filter((sale) => sale.type !== 'cash')
    .map((sale) => {
      const account = accounts.get(sale.id)!;
      return {
        saleId: sale.id,
        khataNumber: sale.khataNumber,
        saleType: sale.type as Exclude<SaleType, 'cash'>,
        customerName: account.customer.name,
        customerPhone: account.customer.phone,
        account,
        dismissedUntil: dismissals[sale.id] ?? null,
        lastCalledOn: lastCalls[sale.id] ?? null,
      };
    });

  return buildCollections(candidates, today, dueSoonDays);
}

export function grantInstallmentExtension(
  db: Db,
  input: { installmentId: number; newDueDate: IsoDate; reason?: string | null },
  today: IsoDate,
): void {
  const installment = db
    .prepare('SELECT sale_id AS saleId, due_date AS dueDate FROM installments WHERE id = ?')
    .get(input.installmentId) as { saleId: number; dueDate: string } | undefined;

  if (!installment) {
    throw new Error(`Installment ${input.installmentId} not found`);
  }
  if (isOnOrBefore(input.newDueDate, installment.dueDate)) {
    throw new Error('An extension must move the due date later');
  }

  grantExtension(db, {
    installmentId: input.installmentId,
    newDueDate: input.newDueDate,
    reason: input.reason ?? null,
    grantedOn: today,
  });
}

/**
 * Extends every installment the customer is currently behind on to one new
 * date. The owner gives time on the whole arrears at once, which is what
 * makes the account leave the chase list: moving a single installment leaves
 * the rest overdue, so the alert simply stays put.
 *
 * Payments not yet due keep their own dates. The deal being struck is "clear
 * what you owe by this date", not "stop paying until then".
 */
export function extendOverdueInstallments(
  db: Db,
  input: { saleId: number; newDueDate: IsoDate; reason?: string | null },
  today: IsoDate,
): number {
  const account = getAccount(db, input.saleId, today);
  const overdue = account.installments.filter((i) => i.status === 'overdue');

  // Nothing late yet — a due-soon row, or one already extended. Move the next
  // payment instead, so the button still does the obvious thing.
  const targets =
    overdue.length > 0
      ? overdue
      : account.installments.filter((i) => i.status !== 'paid').slice(0, 1);

  if (targets.length === 0) {
    throw new Error('This account is settled, so there is nothing left to extend');
  }

  // Judged against the latest arrear: clearing that one clears them all, and
  // it keeps the rule identical to extending a single installment.
  const latestOriginalDue = targets.map((i) => i.dueDate).sort().at(-1)!;
  if (isOnOrBefore(input.newDueDate, latestOriginalDue)) {
    throw new Error('An extension must move the due date later');
  }

  db.transaction(() => {
    for (const target of targets) {
      grantExtension(db, {
        installmentId: target.id,
        newDueDate: input.newDueDate,
        reason: input.reason ?? null,
        grantedOn: today,
      });
    }
  })();

  return targets.length;
}

export function logCollectionCall(
  db: Db,
  input: { saleId: number; outcome: CallOutcome; notes?: string | null },
  today: IsoDate,
): number {
  return logCall(db, {
    saleId: input.saleId,
    calledOn: today,
    outcome: input.outcome,
    notes: input.notes ?? null,
  });
}

/** Hides the account from this panel only. No balance changes, nothing is deleted. */
export function dismissCollectionAlert(
  db: Db,
  input: { saleId: number; until: IsoDate; reason?: string | null },
  today: IsoDate,
): number {
  if (isOnOrBefore(input.until, today)) {
    throw new Error('A dismissal must end in the future');
  }
  return dismissAlert(db, {
    saleId: input.saleId,
    until: input.until,
    reason: input.reason ?? null,
    madeOn: today,
  });
}

export function getCallHistory(db: Db, saleId: number): CallRow[] {
  return listCallsBySale(db, saleId);
}
