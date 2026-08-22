import { describe, it, expect } from 'vitest';
import {
  parseIsoDate,
  formatIsoDate,
  daysInMonth,
  addMonthsClamped,
  monthlyDueDates,
  isOnOrBefore,
} from './dates';

describe('parseIsoDate', () => {
  it('splits a valid date', () => {
    expect(parseIsoDate('2026-08-22')).toEqual({ y: 2026, m: 8, d: 22 });
  });

  it('rejects a malformed date', () => {
    expect(() => parseIsoDate('22/08/2026')).toThrow('not a YYYY-MM-DD date');
  });

  it('rejects an impossible day', () => {
    expect(() => parseIsoDate('2026-02-30')).toThrow('not a real date');
  });
});

describe('formatIsoDate', () => {
  it('pads month and day', () => {
    expect(formatIsoDate(2026, 3, 5)).toBe('2026-03-05');
  });
});

describe('daysInMonth', () => {
  it('knows a 31-day month', () => {
    expect(daysInMonth(2026, 1)).toBe(31);
  });

  it('knows a 30-day month', () => {
    expect(daysInMonth(2026, 6)).toBe(30);
  });

  it('knows February in a common year', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
  });

  it('knows February in a leap year', () => {
    expect(daysInMonth(2028, 2)).toBe(29);
  });
});

describe('addMonthsClamped', () => {
  it('adds a month normally', () => {
    expect(addMonthsClamped('2026-01-05', 1)).toBe('2026-02-05');
  });

  it('clamps day 31 into a 28-day February', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
  });

  it('clamps day 31 into a 30-day June', () => {
    expect(addMonthsClamped('2026-05-31', 1)).toBe('2026-06-30');
  });

  it('rolls over the year boundary', () => {
    expect(addMonthsClamped('2026-11-15', 3)).toBe('2027-02-15');
  });

  it('adds zero months', () => {
    expect(addMonthsClamped('2026-08-22', 0)).toBe('2026-08-22');
  });
});

describe('monthlyDueDates', () => {
  it('produces one date per installment', () => {
    expect(monthlyDueDates('2026-09-05', 3)).toEqual([
      '2026-09-05',
      '2026-10-05',
      '2026-11-05',
    ]);
  });

  it('measures every date from the original day, not the previous clamped one', () => {
    // Jan 31 -> Feb 28 -> Mar 31, NOT Feb 28 -> Mar 28.
    expect(monthlyDueDates('2026-01-31', 3)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
  });

  it('returns an empty list for zero installments', () => {
    expect(monthlyDueDates('2026-09-05', 0)).toEqual([]);
  });
});

describe('isOnOrBefore', () => {
  it('is true for an earlier date', () => {
    expect(isOnOrBefore('2026-08-01', '2026-08-22')).toBe(true);
  });

  it('is true for the same date', () => {
    expect(isOnOrBefore('2026-08-22', '2026-08-22')).toBe(true);
  });

  it('is false for a later date', () => {
    expect(isOnOrBefore('2026-09-01', '2026-08-22')).toBe(false);
  });
});
