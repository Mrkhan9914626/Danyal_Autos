import { describe, it, expect } from 'vitest';
import {
  generateScheduleByAmount,
  generateScheduleByCount,
  scheduleFromRows,
  MIN_INSTALLMENT_AMOUNT,
  MAX_INSTALLMENT_COUNT,
} from './schedule';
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

  /**
   * The row count is the baqaya divided by the installment, so a slipped digit
   * here is what turns one khata into a schedule nothing can draw.
   */
  describe('the floor under a generated installment', () => {
    it('rejects a zero installment amount', () => {
      expect(() => generateScheduleByAmount(145000, 0, '2026-09-05')).toThrow(
        'An installment must be at least Rs 2,000',
      );
    });

    it('rejects the slipped digit that used to make 100,000 rows', () => {
      expect(() => generateScheduleByAmount(100000, 1, '2026-09-05')).toThrow(
        'An installment must be at least Rs 2,000',
      );
    });

    it('says why, so the figure does not look arbitrary', () => {
      expect(() => generateScheduleByAmount(145000, 1, '2026-09-05')).toThrow(
        /thousands of rows/,
      );
    });

    it('rejects anything under the floor, not just the obvious typos', () => {
      expect(() => generateScheduleByAmount(145000, 1999, '2026-09-05')).toThrow(
        'An installment must be at least Rs 2,000',
      );
    });

    it('accepts the floor itself', () => {
      const rows = generateScheduleByAmount(145000, MIN_INSTALLMENT_AMOUNT, '2026-09-05');
      expect(rows).toHaveLength(73);
    });

    it('leaves every figure the showroom actually writes alone', () => {
      expect(() => generateScheduleByAmount(145000, 8500, '2026-09-05')).not.toThrow();
      expect(() => generateScheduleByAmount(400000, 4000, '2026-09-05')).not.toThrow();
    });

    /**
     * The floor alone leaves the other input unbounded: rows are the baqaya
     * divided by the installment, so a sale price typed with extra zeros still
     * explodes at a perfectly legal Rs 2,000. The ceiling is what closes it.
     */
    it('refuses a legal installment against a baqaya with an extra zero', () => {
      expect(() =>
        generateScheduleByAmount(1_850_000, MIN_INSTALLMENT_AMOUNT, '2026-09-05'),
      ).toThrow('A schedule cannot run past 100 installments');
    });

    it('names the length it came to, so the wrong figure is findable', () => {
      expect(() =>
        generateScheduleByAmount(1_850_000, MIN_INSTALLMENT_AMOUNT, '2026-09-05'),
      ).toThrow(/comes to 925/);
    });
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
    expect(rows[0]!.amount).toBe(8055);
    expect(rows[16]!.amount).toBe(8055);
    expect(rows[17]!.amount).toBe(8065);
  });

  it('always sums to the baqaya', () => {
    const rows = generateScheduleByCount(145000, 18, '2026-09-05');
    expect(sumRupees(rows.map((r) => r.amount))).toBe(145000);
  });

  it('never produces a negative final row', () => {
    // floor(10/9) = 1, so eight rows of 1 and a final row of 2.
    const rows = generateScheduleByCount(10, 9, '2026-09-05');
    expect(rows).toHaveLength(9);
    expect(rows[8]!.amount).toBe(2);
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

  /**
   * The other door into the same crash. A floor on the installment amount does
   * nothing here — the count is stated outright, so it needs its own ceiling.
   */
  describe('the ceiling on a stated count', () => {
    it('rejects the slipped digit that used to make 100,000 rows', () => {
      expect(() => generateScheduleByCount(1_000_000, 100000, '2026-09-05')).toThrow(
        'A schedule cannot run past 100 installments',
      );
    });

    it('names the length it came to', () => {
      expect(() => generateScheduleByCount(1_000_000, 100000, '2026-09-05')).toThrow(
        /comes to 1,00,000|comes to 100,000/,
      );
    });

    it('rejects one past the ceiling, not just the obvious typos', () => {
      expect(() => generateScheduleByCount(1_000_000, 101, '2026-09-05')).toThrow(
        'A schedule cannot run past 100 installments',
      );
    });

    it('accepts the ceiling itself', () => {
      const rows = generateScheduleByCount(1_000_000, MAX_INSTALLMENT_COUNT, '2026-09-05');
      expect(rows).toHaveLength(100);
    });

    it('leaves every plan the showroom actually writes alone', () => {
      expect(() => generateScheduleByCount(145000, 18, '2026-09-05')).not.toThrow();
      expect(() => generateScheduleByCount(400000, 60, '2026-09-05')).not.toThrow();
    });
  });
});

describe('scheduleFromRows', () => {
  it('sorts rows by due date and assigns sequential numbers, regardless of entry order', () => {
    const rows = scheduleFromRows(
      [
        { dueDate: '2026-11-25', amount: 30000 },
        { dueDate: '2026-09-10', amount: 50000 },
        { dueDate: '2026-10-15', amount: 20000 },
      ],
      100000,
    );

    expect(rows).toEqual([
      { number: 1, dueDate: '2026-09-10', amount: 50000 },
      { number: 2, dueDate: '2026-10-15', amount: 20000 },
      { number: 3, dueDate: '2026-11-25', amount: 30000 },
    ]);
  });

  it('rejects a schedule whose total does not equal the baqaya', () => {
    expect(() =>
      scheduleFromRows(
        [
          { dueDate: '2026-09-10', amount: 50000 },
          { dueDate: '2026-10-10', amount: 20000 },
        ],
        100000,
      ),
    ).toThrow('Schedule totals Rs 70,000 but the baqaya is Rs 100,000');
  });

  it('rejects a non-integer or non-positive installment amount', () => {
    expect(() =>
      scheduleFromRows([{ dueDate: '2026-09-10', amount: 1.5 }], 100000),
    ).toThrow('Every installment amount must be at least 1 rupee');

    expect(() =>
      scheduleFromRows([{ dueDate: '2026-09-10', amount: 0 }], 100000),
    ).toThrow('Every installment amount must be at least 1 rupee');
  });

  it('rejects an empty schedule', () => {
    expect(() => scheduleFromRows([], 100000)).toThrow(
      'A Muddat schedule needs at least one installment',
    );
  });

  it('holds to the same ceiling as a generated one, so the cap is an invariant', () => {
    const rows = Array.from({ length: 101 }, (_, i) => ({
      dueDate: `2026-09-${String((i % 28) + 1).padStart(2, '0')}`,
      amount: 1000,
    }));
    expect(() => scheduleFromRows(rows, 101000)).toThrow(
      'A schedule cannot run past 100 installments',
    );
  });

  it('rejects a zero baqaya', () => {
    expect(() =>
      scheduleFromRows([{ dueDate: '2026-09-10', amount: 50000 }], 0),
    ).toThrow('Baqaya Raqam must be at least 1 rupee');
  });
});
