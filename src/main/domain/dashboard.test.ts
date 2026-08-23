import { describe, it, expect } from 'vitest';
import {
  monthKeyOf,
  dayKeyOf,
  computeDashboard,
  computeMonthlyHistory,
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
    expect(computeDashboard(sales, payments, TODAY).month.total).not.toContain(40000);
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
    expect(figures.dailyBreakdown.find((d) => d.date === '2026-09-15')!.total).toBe(65000);
  });

  it('gives one breakdown entry per day of the month', () => {
    expect(computeDashboard(sales, payments, TODAY).dailyBreakdown).toHaveLength(30);
  });

  it('shows zero on days with no collections', () => {
    const breakdown = computeDashboard(sales, payments, TODAY).dailyBreakdown;
    expect(breakdown.find((d) => d.date === '2026-09-01')!.total).toBe(0);
  });

  it('adds up several payments on the same day', () => {
    const breakdown = computeDashboard(sales, payments, TODAY).dailyBreakdown;
    expect(breakdown.find((d) => d.date === '2026-09-15')!.total).toBe(65000);
  });

  it('gives 31 entries in a 31-day month and 28 in February', () => {
    expect(computeDashboard([], [], '2026-01-10').dailyBreakdown).toHaveLength(31);
    expect(computeDashboard([], [], '2026-02-10').dailyBreakdown).toHaveLength(28);
    expect(computeDashboard([], [], '2028-02-10').dailyBreakdown).toHaveLength(29);
  });

  it('starts the breakdown on the first of the month', () => {
    expect(computeDashboard([], [], TODAY).dailyBreakdown[0].date).toBe('2026-09-01');
  });
});

describe('computeMonthlyHistory', () => {
  it('returns one row per month, oldest first', () => {
    const history = computeMonthlyHistory(payments, 3, TODAY);
    expect(history.map((m) => m.month)).toEqual(['2026-07', '2026-08', '2026-09']);
  });

  it('totals each month separately', () => {
    const history = computeMonthlyHistory(payments, 3, TODAY);

    expect(history.find((m) => m.month === '2026-07')!.total).toBe(0);
    expect(history.find((m) => m.month === '2026-08')!.total).toBe(40000);
    expect(history.find((m) => m.month === '2026-09')!.total).toBe(82000);
  });

  it('splits each month by kind', () => {
    const september = computeMonthlyHistory(payments, 3, TODAY).find((m) => m.month === '2026-09')!;

    expect(september.advance).toBe(60000);
    expect(september.installment).toBe(22000);
  });

  it('crosses the year boundary', () => {
    const history = computeMonthlyHistory([], 3, '2027-01-15');
    expect(history.map((m) => m.month)).toEqual(['2026-11', '2026-12', '2027-01']);
  });

  it('excludes opening-balance payments', () => {
    const withImport: PaymentInput[] = [
      ...payments,
      { paidAt: '2026-08-10T08:00:00.000Z', amount: 500000, kind: 'opening_balance' },
    ];
    const august = computeMonthlyHistory(withImport, 3, TODAY).find((m) => m.month === '2026-08')!;

    expect(august.total).toBe(40000);
  });

  it('returns an empty list for a zero month count', () => {
    expect(computeMonthlyHistory(payments, 0, TODAY)).toEqual([]);
  });
});
