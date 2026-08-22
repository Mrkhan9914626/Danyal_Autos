import type { IsoDate } from './types';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDate(d: IsoDate): { y: number; m: number; d: number } {
  const match = ISO_DATE.exec(d);
  if (!match) {
    throw new Error(`"${d}" is not a YYYY-MM-DD date`);
  }
  const y = Number(match[1]);
  const m = Number(match[2]);
  const day = Number(match[3]);

  if (m < 1 || m > 12 || day < 1 || day > daysInMonth(y, m)) {
    throw new Error(`"${d}" is not a real date`);
  }
  return { y, m, d: day };
}

export function formatIsoDate(y: number, m: number, d: number): IsoDate {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function daysInMonth(y: number, m: number): number {
  // Day 0 of the next month is the last day of this one.
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addMonthsClamped(from: IsoDate, months: number): IsoDate {
  const { y, m, d } = parseIsoDate(from);
  const zeroBased = m - 1 + months;
  const targetYear = y + Math.floor(zeroBased / 12);
  const targetMonth = ((zeroBased % 12) + 12) % 12 + 1;
  const clampedDay = Math.min(d, daysInMonth(targetYear, targetMonth));
  return formatIsoDate(targetYear, targetMonth, clampedDay);
}

/**
 * Every date is measured from `first`, never from the previously clamped date.
 * Otherwise a 31st that clamps to Feb 28 would stay on the 28th forever.
 */
export function monthlyDueDates(first: IsoDate, count: number): IsoDate[] {
  const dates: IsoDate[] = [];
  for (let i = 0; i < count; i += 1) {
    dates.push(addMonthsClamped(first, i));
  }
  return dates;
}

export function isOnOrBefore(a: IsoDate, b: IsoDate): boolean {
  return a <= b; // ISO dates sort lexicographically.
}
