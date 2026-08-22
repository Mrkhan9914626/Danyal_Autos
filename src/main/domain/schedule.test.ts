import { describe, it, expect } from 'vitest';
import { generateScheduleByAmount, generateScheduleByCount } from './schedule';
import { sumRupees } from './money';

describe('generateScheduleByAmount', () => {
  it('produces whole installments plus a smaller final row for the remainder', () => {
    // 17 x 8,500 = 144,500, leaving a remainder of 500.
    const rows = generateScheduleByAmount(145000, 8500, '2026-09-05');
    expect(rows).toHaveLength(18);
    expect(rows[0]).toEqual({ number: 1, dueDate: '2026-09-05', amount: 8500 });
    expect(rows[16]).toEqual({ number: 17, dueDate: '2028-01-05', amount: 8500 });
    expect(rows[17]).toEqual({ number: 18, dueDate: '2028-02-05', amount: 500 });
  });

  it('always sums to the baqaya', () => {
    const rows = generateScheduleByAmount(145000, 8500, '2026-09-05');
    expect(sumRupees(rows.map((r) => r.amount))).toBe(145000);
  });

  it('produces no remainder row when the amount divides exactly', () => {
    const rows = generateScheduleByAmount(85000, 8500, '2026-09-05');
    expect(rows).toHaveLength(10);
    expect(rows.every((r) => r.amount === 8500)).toBe(true);
  });

  it('produces a single row when the installment exceeds the baqaya', () => {
    const rows = generateScheduleByAmount(5000, 8500, '2026-09-05');
    expect(rows).toEqual([{ number: 1, dueDate: '2026-09-05', amount: 5000 }]);
  });

  it('clamps due dates in short months', () => {
    const rows = generateScheduleByAmount(30000, 10000, '2026-01-31');
    expect(rows.map((r) => r.dueDate)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
  });

  it('rejects a zero installment amount', () => {
    expect(() => generateScheduleByAmount(145000, 0, '2026-09-05')).toThrow(
      'Installment amount must be at least 1 rupee',
    );
  });

  it('rejects a zero baqaya', () => {
    expect(() => generateScheduleByAmount(0, 8500, '2026-09-05')).toThrow(
      'Baqaya Raqam must be at least 1 rupee',
    );
  });
});

describe('generateScheduleByCount', () => {
  it('spreads the baqaya with the final row absorbing the difference', () => {
    const rows = generateScheduleByCount(145000, 18, '2026-09-05');
    expect(rows).toHaveLength(18);
    expect(rows[0].amount).toBe(8055);
    expect(rows[16].amount).toBe(8055);
    expect(rows[17].amount).toBe(8065);
  });

  it('always sums to the baqaya', () => {
    const rows = generateScheduleByCount(145000, 18, '2026-09-05');
    expect(sumRupees(rows.map((r) => r.amount))).toBe(145000);
  });

  it('never produces a negative final row', () => {
    // floor(10/9) = 1, so eight rows of 1 and a final row of 2.
    const rows = generateScheduleByCount(10, 9, '2026-09-05');
    expect(rows).toHaveLength(9);
    expect(rows[8].amount).toBe(2);
    expect(rows.every((r) => r.amount > 0)).toBe(true);
  });

  it('produces one row for a count of one', () => {
    const rows = generateScheduleByCount(145000, 1, '2026-09-05');
    expect(rows).toEqual([{ number: 1, dueDate: '2026-09-05', amount: 145000 }]);
  });

  it('rejects a count larger than the baqaya', () => {
    expect(() => generateScheduleByCount(10, 11, '2026-09-05')).toThrow(
      'Cannot split 10 rupees into 11 installments',
    );
  });

  it('rejects a zero count', () => {
    expect(() => generateScheduleByCount(145000, 0, '2026-09-05')).toThrow(
      'Installment count must be at least 1',
    );
  });
});
