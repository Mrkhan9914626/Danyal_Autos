import type { IsoDate } from './types';
import { monthlyDueDates } from './dates';
import { sumRupees } from './money';

export interface ScheduleRow {
  number: number;
  dueDate: IsoDate;
  amount: number;
}

/**
 * The floor under a generated installment. Row count is the baqaya divided by
 * this figure, so without it a slipped digit — `1` where `1000` was meant —
 * turns a 100,000 rupee baqaya into 100,000 schedule rows, and an Account
 * screen that never finishes drawing.
 *
 * Rs 2,000 sits well below any figure the showroom actually writes: the
 * longest plans run to about 4,000 a month, so nothing legitimate is refused.
 */
export const MIN_INSTALLMENT_AMOUNT = 2000;

/**
 * The ceiling on how many rows any schedule may hold, whichever door it came
 * through. The floor above only bounds the schedules built from an amount;
 * a count is the other way in, and `100` typed as `1000` explodes just the
 * same. A hundred monthly payments is over eight years — far beyond any plan
 * the showroom writes — so this refuses only mistakes.
 */
export const MAX_INSTALLMENT_COUNT = 100;

function assertWithinMaximum(count: number): void {
  if (count > MAX_INSTALLMENT_COUNT) {
    throw new Error(
      `A schedule cannot run past ${MAX_INSTALLMENT_COUNT} installments, and this one comes to ${count.toLocaleString('en-PK')}.`,
    );
  }
}

function assertBaqaya(baqaya: number): void {
  if (!Number.isInteger(baqaya) || baqaya < 1) {
    throw new Error('Baqaya Raqam must be at least 1 rupee');
  }
}

function withDates(amounts: number[], firstDueDate: IsoDate): ScheduleRow[] {
  const dates = monthlyDueDates(firstDueDate, amounts.length);
  return amounts.map((amount, i) => ({
    number: i + 1,
    dueDate: dates[i]!,
    amount,
  }));
}

/**
 * Seventeen rows of 8,500 plus a final row of 500 for a baqaya of 145,000.
 * The showroom agrees a monthly figure; the remainder lands at the end.
 */
export function generateScheduleByAmount(
  baqaya: number,
  installmentAmount: number,
  firstDueDate: IsoDate,
): ScheduleRow[] {
  assertBaqaya(baqaya);
  if (!Number.isInteger(installmentAmount) || installmentAmount < MIN_INSTALLMENT_AMOUNT) {
    throw new Error(
      `An installment must be at least Rs ${MIN_INSTALLMENT_AMOUNT.toLocaleString('en-PK')}. ` +
        'A smaller figure would split this khata into thousands of rows.',
    );
  }

  const whole = Math.floor(baqaya / installmentAmount);
  const remainder = baqaya - whole * installmentAmount;

  // Counted before the array is built, because allocating it is itself the cost
  // this guards against. The floor alone does not close this door: rows are the
  // baqaya divided by the installment, and a sale price typed with two extra
  // zeros still runs to thousands of rows at a perfectly legal Rs 2,000.
  assertWithinMaximum(whole + (remainder > 0 ? 1 : 0));

  const amounts = Array<number>(whole).fill(installmentAmount);
  if (remainder > 0) {
    amounts.push(remainder);
  }
  return withDates(amounts, firstDueDate);
}

/**
 * `floor`, not `ceil`: with `ceil` the first n-1 rows can exceed the baqaya and
 * the final row goes negative. With `floor` the final row absorbs the
 * difference and is never smaller than the others.
 */
export function generateScheduleByCount(
  baqaya: number,
  count: number,
  firstDueDate: IsoDate,
): ScheduleRow[] {
  assertBaqaya(baqaya);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error('Installment count must be at least 1');
  }
  assertWithinMaximum(count);
  if (count > baqaya) {
    throw new Error(`Cannot split ${baqaya} rupees into ${count} installments`);
  }

  const base = Math.floor(baqaya / count);
  const amounts = Array<number>(count - 1).fill(base);
  amounts.push(baqaya - base * (count - 1));
  return withDates(amounts, firstDueDate);
}

/**
 * Muddat schedules are negotiated per customer, so every row is hand-entered
 * rather than generated. Rows are sorted by due date before numbering so
 * staff don't have to enter them in chronological order.
 */
export function scheduleFromRows(
  rows: { dueDate: IsoDate; amount: number }[],
  baqaya: number,
): ScheduleRow[] {
  assertBaqaya(baqaya);

  if (rows.length === 0) {
    throw new Error('A Muddat schedule needs at least one installment');
  }
  // Hand-entered a row at a time, so this is the least likely door of the three
  // — but the cap is only an invariant if it holds on all of them.
  assertWithinMaximum(rows.length);
  for (const row of rows) {
    if (!Number.isInteger(row.amount) || row.amount < 1) {
      throw new Error('Every installment amount must be at least 1 rupee');
    }
  }

  const total = sumRupees(rows.map((row) => row.amount));
  if (total !== baqaya) {
    throw new Error(
      `Schedule totals Rs ${total.toLocaleString('en-PK')} but the baqaya is Rs ${baqaya.toLocaleString('en-PK')}`,
    );
  }

  const sorted = [...rows].sort((a, b) =>
    a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0,
  );
  return sorted.map((row, i) => ({ number: i + 1, dueDate: row.dueDate, amount: row.amount }));
}
