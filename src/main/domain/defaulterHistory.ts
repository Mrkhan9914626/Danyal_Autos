import type { IsoDate, IsoTimestamp } from './types';

export interface AllocationEvent {
  installmentId: number;
  amount: number;
  paidAt: IsoTimestamp;
}

export interface HistoricalInstallment {
  id: number;
  amount: number;
  effectiveDueDate: IsoDate;
}

/**
 * The date each installment's running allocation first reached its full
 * amount, in payment order. An installment that never gets there (still
 * outstanding) is left out of the result entirely.
 */
export function clearedOnByInstallment(
  events: AllocationEvent[],
  installmentAmounts: Record<number, number>,
): Record<number, IsoDate> {
  const cumulative: Record<number, number> = {};
  const clearedOn: Record<number, IsoDate> = {};

  for (const event of events) {
    if (clearedOn[event.installmentId] !== undefined) continue;

    const total = (cumulative[event.installmentId] ?? 0) + event.amount;
    cumulative[event.installmentId] = total;
    const amount = installmentAmounts[event.installmentId];
    if (amount !== undefined && total >= amount) {
      clearedOn[event.installmentId] = event.paidAt.slice(0, 10);
    }
  }

  return clearedOn;
}

interface OverdueInterval {
  start: IsoDate;
  /** When it cleared, or `today` if it is still outstanding. */
  end: IsoDate;
}

/** Installments that were ever overdue, with the window each one spent that way. */
function overdueIntervals(
  installments: HistoricalInstallment[],
  clearedOn: Record<number, IsoDate>,
  today: IsoDate,
): OverdueInterval[] {
  const intervals: OverdueInterval[] = [];
  for (const installment of installments) {
    const end = clearedOn[installment.id] ?? today;
    if (end <= installment.effectiveDueDate) continue;
    intervals.push({ start: installment.effectiveDueDate, end });
  }
  return intervals;
}

/**
 * Whether at least `threshold` installments of this contract were ever
 * overdue at the same time, at any point in its history -- not just today.
 * A contract that settles stays flagged; the overlap already happened.
 */
export function wasEverDefaulter(
  installments: HistoricalInstallment[],
  clearedOn: Record<number, IsoDate>,
  today: IsoDate,
  threshold: number,
): boolean {
  const events: [IsoDate, number][] = [];

  for (const interval of overdueIntervals(installments, clearedOn, today)) {
    events.push([interval.start, 1]);
    events.push([interval.end, -1]);
  }

  events.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  let running = 0;
  let max = 0;
  for (const [, delta] of events) {
    running += delta;
    if (running > max) max = running;
  }

  return max >= threshold;
}

/**
 * How many installments of this contract were ever overdue -- unpaid past
 * their due date as of today, or eventually paid after it. Stays put once a
 * contract settles instead of dropping to 0 the moment nothing is left owing.
 */
export function lateInstallmentCount(
  installments: HistoricalInstallment[],
  clearedOn: Record<number, IsoDate>,
  today: IsoDate,
): number {
  return overdueIntervals(installments, clearedOn, today).length;
}
