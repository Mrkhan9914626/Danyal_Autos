import type { IsoDate } from './types';
import { monthlyDueDates } from './dates';
import { sumRupees } from './money';

export interface ScheduleRow {
  number: number;
  dueDate: IsoDate;
  amount: number;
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
  if (!Number.isInteger(installmentAmount) || installmentAmount < 1) {
    throw new Error('Installment amount must be at least 1 rupee');
  }

  const whole = Math.floor(baqaya / installmentAmount);
  const remainder = baqaya - whole * installmentAmount;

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
