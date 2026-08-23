import type { Db } from '../db/connection';
import type { IsoDate } from '../domain/types';
import { buildCollections, type CollectionRow } from '../domain/collections';
import { listSales } from '../repositories/sales';
import { listInstallmentsBySale } from '../repositories/installments';
import { grantExtension } from '../repositories/extensions';
import {
  logCall,
  listCallsBySale,
  lastCallBySaleId,
  type CallOutcome,
  type CallRow,
} from '../repositories/collectionCalls';
import { dismissAlert, activeDismissalBySaleId } from '../repositories/dismissals';
import { findPersonById } from '../repositories/people';
import { isOnOrBefore } from '../domain/dates';
import { getAccount } from './payments';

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

  const candidates = listSales(db)
    .filter((sale) => sale.type !== 'cash')
    .map((sale) => {
      const account = getAccount(db, sale.id, today);
      return {
        saleId: sale.id,
        khataNumber: sale.khataNumber,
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

export { listInstallmentsBySale };
