import { describe, it, expect } from 'vitest';
import {
  monthKeyOf,
  dayKeyOf,
  computeDashboard,
  computeDailyBreakdown,
  computeWeeklyBreakdown,
  computeYearlyBreakdown,
  computeCollectionsChart,
  type ActiveSaleInput,
  type PaymentInput,
} from './dashboard';

const TODAY = '2026-09-15';

const sales: ActiveSaleInput[] = [
  { salePrice: 185000, costPrice: 150000, outstanding: 92500 },
  { salePrice: 190000, costPrice: 155000, outstanding: 40000 },
];

const payments: PaymentInput[] = [
  { paidAt: '2026-08-05T10:00:00.000Z', amount: 40000, kind: 'advance' },
  { paidAt: '2026-09-05T11:00:00.000Z', amount: 8500, kind: 'installment' },
  { paidAt: '2026-09-15T09:30:00.000Z', amount: 5000, kind: 'installment' },
  { paidAt: '2026-09-15T16:00:00.000Z', amount: 60000, kind: 'advance' },
  { paidAt: '2026-09-20T10:00:00.000Z', amount: 8500, kind: 'installment' },
];

describe('monthKeyOf and dayKeyOf', () => {
  it('reads the month from a timestamp', () => {
    expect(monthKeyOf('2026-09-15T16:00:00.000Z')).toBe('2026-09');
  });

  it('reads the month from a plain date', () => {
    expect(monthKeyOf('2026-09-15')).toBe('2026-09');
  });

  it('reads the day from a timestamp', () => {
    expect(dayKeyOf('2026-09-15T16:00:00.000Z')).toBe('2026-09-15');
  });
});

describe('computeDashboard', () => {
  it('sums expected profit across active sales', () => {
    // (185000-150000) + (190000-155000)
    expect(computeDashboard(sales, payments, TODAY).expectedProfit).toBe(70000);
  });

  it('sums capital tied up from outstanding balances', () => {
    expect(computeDashboard(sales, payments, TODAY).capitalTiedUp).toBe(132500);
  });

  it('reports zero profit and capital with no active sales', () => {
    const figures = computeDashboard([], payments, TODAY);
    expect(figures.expectedProfit).toBe(0);
    expect(figures.capitalTiedUp).toBe(0);
  });

  it('handles a sale priced below cost without clamping', () => {
    const loss: ActiveSaleInput[] = [{ salePrice: 140000, costPrice: 150000, outstanding: 0 }];
    expect(computeDashboard(loss, [], TODAY).expectedProfit).toBe(-10000);
  });

  it("totals today's collections", () => {
    const { today } = computeDashboard(sales, payments, TODAY);
    expect(today.total).toBe(65000);
    expect(today.advance).toBe(60000);
    expect(today.installment).toBe(5000);
  });

  it('totals the calendar month, not a rolling window', () => {
    const { month } = computeDashboard(sales, payments, TODAY);
    // 8,500 + 5,000 + 60,000 + 8,500 — every September payment, including the 20th.
    expect(month.total).toBe(82000);
    expect(month.advance).toBe(60000);
    expect(month.installment).toBe(22000);
  });

  it('leaves out payments from other months', () => {
    expect(computeDashboard(sales, payments, TODAY).month.total).toBe(82000);
    expect(computeDashboard(sales, payments, '2026-08-31').month.total).toBe(40000);
  });

  it('excludes opening-balance payments from every figure', () => {
    const withImport: PaymentInput[] = [
      ...payments,
      { paidAt: '2026-09-15T08:00:00.000Z', amount: 500000, kind: 'opening_balance' },
    ];
    const figures = computeDashboard(sales, withImport, TODAY);

    expect(figures.today.total).toBe(65000);
    expect(figures.month.total).toBe(82000);
  });
});

describe('computeDailyBreakdown', () => {
  it('gives one entry per day of the requested month', () => {
    expect(computeDailyBreakdown(payments, '2026-09')).toHaveLength(30);
  });

  it('gives 31 entries in a 31-day month and 28 in February', () => {
    expect(computeDailyBreakdown([], '2026-01')).toHaveLength(31);
    expect(computeDailyBreakdown([], '2026-02')).toHaveLength(28);
    expect(computeDailyBreakdown([], '2028-02')).toHaveLength(29);
  });

  it('starts on the first of the month', () => {
    expect(computeDailyBreakdown([], '2026-09')[0]!.date).toBe('2026-09-01');
  });

  it('shows zero on days with no collections', () => {
    const breakdown = computeDailyBreakdown(payments, '2026-09');
    expect(breakdown.find((d) => d.date === '2026-09-01')!.total).toBe(0);
  });

  it('adds up several payments on the same day', () => {
    const breakdown = computeDailyBreakdown(payments, '2026-09');
    expect(breakdown.find((d) => d.date === '2026-09-15')!.total).toBe(65000);
  });

  it('is scoped to the requested month, not the current one', () => {
    const breakdown = computeDailyBreakdown(payments, '2026-08');
    expect(breakdown).toHaveLength(31);
    expect(breakdown.find((d) => d.date === '2026-08-05')!.total).toBe(40000);
  });

  it('excludes opening-balance payments', () => {
    const withImport: PaymentInput[] = [
      ...payments,
      { paidAt: '2026-09-15T08:00:00.000Z', amount: 500000, kind: 'opening_balance' },
    ];
    const breakdown = computeDailyBreakdown(withImport, '2026-09');
    expect(breakdown.find((d) => d.date === '2026-09-15')!.total).toBe(65000);
  });
});

describe('computeWeeklyBreakdown', () => {
  const weekPayments: PaymentInput[] = [
    { paidAt: '2026-03-09T10:00:00.000Z', amount: 1200, kind: 'installment' }, // Mon
    { paidAt: '2026-03-11T10:00:00.000Z', amount: 3600, kind: 'advance' }, // Wed
    { paidAt: '2026-03-15T10:00:00.000Z', amount: 2000, kind: 'installment' }, // Sun
  ];

  it('returns seven days starting from weekStart', () => {
    const week = computeWeeklyBreakdown(weekPayments, '2026-03-09');
    expect(week.map((d) => d.date)).toEqual([
      '2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12',
      '2026-03-13', '2026-03-14', '2026-03-15',
    ]);
  });

  it('totals each day separately', () => {
    const week = computeWeeklyBreakdown(weekPayments, '2026-03-09');
    expect(week.find((d) => d.date === '2026-03-09')!.total).toBe(1200);
    expect(week.find((d) => d.date === '2026-03-11')!.total).toBe(3600);
    expect(week.find((d) => d.date === '2026-03-15')!.total).toBe(2000);
  });

  it('shows zero on days with no collections', () => {
    const week = computeWeeklyBreakdown(weekPayments, '2026-03-09');
    expect(week.find((d) => d.date === '2026-03-10')!.total).toBe(0);
  });

  it('crosses a month boundary', () => {
    const week = computeWeeklyBreakdown([], '2026-02-23');
    expect(week.map((d) => d.date)).toEqual([
      '2026-02-23', '2026-02-24', '2026-02-25', '2026-02-26',
      '2026-02-27', '2026-02-28', '2026-03-01',
    ]);
  });

  it('excludes opening-balance payments', () => {
    const withImport: PaymentInput[] = [
      ...weekPayments,
      { paidAt: '2026-03-09T08:00:00.000Z', amount: 500000, kind: 'opening_balance' },
    ];
    const week = computeWeeklyBreakdown(withImport, '2026-03-09');
    expect(week.find((d) => d.date === '2026-03-09')!.total).toBe(1200);
  });
});

describe('computeYearlyBreakdown', () => {
  it('returns twelve months, January through December', () => {
    const year = computeYearlyBreakdown(payments, 2026);
    expect(year.map((m) => m.month)).toEqual([
      '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
      '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
    ]);
  });

  it('totals each month separately', () => {
    const year = computeYearlyBreakdown(payments, 2026);
    expect(year.find((m) => m.month === '2026-08')!.total).toBe(40000);
    expect(year.find((m) => m.month === '2026-09')!.total).toBe(82000);
    expect(year.find((m) => m.month === '2026-07')!.total).toBe(0);
  });

  it('splits each month by kind', () => {
    const september = computeYearlyBreakdown(payments, 2026).find((m) => m.month === '2026-09')!;
    expect(september.advance).toBe(60000);
    expect(september.installment).toBe(22000);
  });

  it('does not include months from other years', () => {
    const withOtherYear: PaymentInput[] = [
      ...payments,
      { paidAt: '2025-09-05T10:00:00.000Z', amount: 99000, kind: 'installment' },
    ];
    const year2026 = computeYearlyBreakdown(withOtherYear, 2026);
    expect(year2026.find((m) => m.month === '2026-09')!.total).toBe(82000);
  });

  it('excludes opening-balance payments', () => {
    const withImport: PaymentInput[] = [
      ...payments,
      { paidAt: '2026-08-10T08:00:00.000Z', amount: 500000, kind: 'opening_balance' },
    ];
    const august = computeYearlyBreakdown(withImport, 2026).find((m) => m.month === '2026-08')!;
    expect(august.total).toBe(40000);
  });
});

describe('computeCollectionsChart', () => {
  it('dispatches Week mode to the weekly breakdown, keyed by date', () => {
    // 2026-09-15 is a Tuesday; its Monday-start week begins 2026-09-14.
    const bars = computeCollectionsChart(payments, 'week', '2026-09-15');
    expect(bars).toHaveLength(7);
    expect(bars[0]!.key).toBe('2026-09-14');
    expect(bars.find((b) => b.key === '2026-09-15')!.value).toBe(65000);
  });

  it('dispatches Month mode to the daily breakdown, keyed by date', () => {
    const bars = computeCollectionsChart(payments, 'month', '2026-09-15');
    expect(bars).toHaveLength(30);
    expect(bars.find((b) => b.key === '2026-09-15')!.value).toBe(65000);
  });

  it('dispatches Year mode to the yearly breakdown, keyed by month', () => {
    const bars = computeCollectionsChart(payments, 'year', '2026-09-15');
    expect(bars).toHaveLength(12);
    expect(bars.find((b) => b.key === '2026-09')!.value).toBe(82000);
  });
});
