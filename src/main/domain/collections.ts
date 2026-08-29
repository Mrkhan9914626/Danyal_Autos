import type { AccountSummary } from './account';
import type { IsoDate, SaleType } from './types';
import { isOnOrBefore } from './dates';
import { sumRupees } from './money';

export type CollectionBucket = 'defaulter' | 'overdue' | 'extended' | 'dueSoon';

export interface CollectionCandidate {
  saleId: number;
  khataNumber: string;
  saleType: Exclude<SaleType, 'cash'>;
  customerName: string;
  customerPhone: string | null;
  account: AccountSummary;
  dismissedUntil: IsoDate | null;
  lastCalledOn: IsoDate | null;
}

export interface CollectionRow extends CollectionCandidate {
  bucket: CollectionBucket;
  amountDueNow: number;
  nextDueDate: IsoDate | null;
  hasExtension: boolean;
  isDismissed: boolean;
}

const BUCKET_ORDER: Record<CollectionBucket, number> = {
  defaulter: 0,
  overdue: 1,
  dueSoon: 2,
  extended: 3,
};

/** Days from `today`, inclusive, using the same clamped calendar as schedules. */
function withinDays(target: IsoDate, today: IsoDate, days: number): boolean {
  const limit = new Date(`${today}T00:00:00.000Z`);
  limit.setUTCDate(limit.getUTCDate() + days);
  return target <= limit.toISOString().slice(0, 10);
}

/**
 * Turns accounts into the call list. Nothing here reads the clock or the
 * database: `today` is supplied, so the panel can be tested at any date.
 */
export function buildCollections(
  candidates: CollectionCandidate[],
  today: IsoDate,
  dueSoonDays = 7,
): CollectionRow[] {
  const rows: CollectionRow[] = [];

  for (const candidate of candidates) {
    const { account } = candidate;
    if (account.isComplete) continue;

    const unpaid = account.installments.filter((i) => i.status !== 'paid');
    if (unpaid.length === 0) continue;

    // What is owed right now: shortfalls whose effective date has arrived.
    const amountDueNow = sumRupees(
      unpaid
        .filter((i) => isOnOrBefore(i.effectiveDueDate, today))
        .map((i) => i.shortfall),
    );

    const nextDueDate =
      unpaid
        .map((i) => i.effectiveDueDate)
        .sort()
        .at(0) ?? null;

    let bucket: CollectionBucket;
    if (account.isDefaulter) {
      bucket = 'defaulter';
    } else if (account.missedCount > 0) {
      bucket = 'overdue';
    } else if (unpaid.some((i) => i.isExtended)) {
      // Given more time, so nothing is late right now — but the owner still
      // wants to find them. They drop back into overdue on their own once the
      // new date passes, because status is recomputed from `today` every read.
      bucket = 'extended';
    } else if (nextDueDate && withinDays(nextDueDate, today, dueSoonDays)) {
      bucket = 'dueSoon';
    } else {
      continue; // nothing needs chasing yet
    }

    rows.push({
      ...candidate,
      bucket,
      amountDueNow,
      nextDueDate,
      hasExtension: account.installments.some((i) => i.isExtended),
      isDismissed:
        candidate.dismissedUntil !== null && isOnOrBefore(today, candidate.dismissedUntil),
    });
  }

  return rows.sort((a, b) => {
    const byBucket = BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket];
    return byBucket !== 0 ? byBucket : b.amountDueNow - a.amountDueNow;
  });
}
