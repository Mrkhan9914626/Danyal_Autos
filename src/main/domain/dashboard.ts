import type { ChartMode, IsoDate, IsoTimestamp, PaymentKind } from './types';
import { addDays, daysInMonth, formatIsoDate, mondayOnOrBefore } from './dates';
import { sumRupees } from './money';

export interface ActiveSaleInput {
  salePrice: number;
  costPrice: number;
  outstanding: number;
}

export interface PaymentInput {
  paidAt: IsoTimestamp;
  amount: number;
  kind: PaymentKind;
}

export interface PeriodTotals {
  total: number;
  advance: number;
  installment: number;
}

export interface DayTotal {
  date: IsoDate;
  total: number;
}

export interface MonthTotals extends PeriodTotals {
  /** `YYYY-MM` */
  month: string;
}

export interface DashboardFigures {
  expectedProfit: number;
  capitalTiedUp: number;
  today: PeriodTotals;
  month: PeriodTotals;
}

/** One column of the Collections chart. `key` is an IsoDate for week/month bars, `"YYYY-MM"` for year bars. */
export interface ChartBar {
  key: string;
  value: number;
}

export function monthKeyOf(at: IsoTimestamp | IsoDate): string {
  return at.slice(0, 7);
}

export function dayKeyOf(at: IsoTimestamp | IsoDate): IsoDate {
  return at.slice(0, 10);
}

/**
 * Money collected before this system existed is not income (spec 4.6).
 * Filtering here means no caller can forget to.
 */
function earned(payments: PaymentInput[]): PaymentInput[] {
  return payments.filter((p) => p.kind !== 'opening_balance');
}

export function totalsFor(
  payments: PaymentInput[],
  matches: (key: string) => boolean,
  keyOf: (payment: PaymentInput) => string,
): PeriodTotals {
  const inPeriod = earned(payments).filter((p) => matches(keyOf(p)));

  return {
    total: sumRupees(inPeriod.map((p) => p.amount)),
    advance: sumRupees(inPeriod.filter((p) => p.kind === 'advance').map((p) => p.amount)),
    installment: sumRupees(
      inPeriod.filter((p) => p.kind === 'installment').map((p) => p.amount),
    ),
  };
}

function everyDayOf(month: string): IsoDate[] {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const days: IsoDate[] = [];

  for (let day = 1; day <= daysInMonth(year, monthNumber); day += 1) {
    days.push(formatIsoDate(year, monthNumber, day));
  }
  return days;
}

function byDayMap(payments: PaymentInput[]): Map<IsoDate, number> {
  const byDay = new Map<IsoDate, number>();
  for (const payment of earned(payments)) {
    const day = dayKeyOf(payment.paidAt);
    byDay.set(day, (byDay.get(day) ?? 0) + payment.amount);
  }
  return byDay;
}

/**
 * Nothing is stored. Every figure is recomputed from the payment records and
 * the live outstanding balances, so the dashboard can never drift from the
 * ledger the way a snapshotted monthly total would.
 */
export function computeDashboard(
  sales: ActiveSaleInput[],
  payments: PaymentInput[],
  today: IsoDate,
): DashboardFigures {
  const thisMonth = monthKeyOf(today);

  return {
    expectedProfit: sumRupees(sales.map((s) => s.salePrice - s.costPrice)),
    capitalTiedUp: sumRupees(sales.map((s) => s.outstanding)),
    today: totalsFor(payments, (key) => key === today, (p) => dayKeyOf(p.paidAt)),
    month: totalsFor(payments, (key) => key === thisMonth, (p) => monthKeyOf(p.paidAt)),
  };
}

/** One entry per day of `monthKey` (`"YYYY-MM"`), in calendar order. */
export function computeDailyBreakdown(payments: PaymentInput[], monthKey: string): DayTotal[] {
  const byDay = byDayMap(payments);

  return everyDayOf(monthKey).map((date) => ({
    date,
    total: byDay.get(date) ?? 0,
  }));
}

/** Exactly 7 entries: `weekStart` through `weekStart + 6 days`. */
export function computeWeeklyBreakdown(payments: PaymentInput[], weekStart: IsoDate): DayTotal[] {
  const byDay = byDayMap(payments);
  const days: DayTotal[] = [];

  for (let i = 0; i < 7; i += 1) {
    const date = addDays(weekStart, i);
    days.push({ date, total: byDay.get(date) ?? 0 });
  }
  return days;
}

/** Exactly 12 entries: January through December of `year`. */
export function computeYearlyBreakdown(payments: PaymentInput[], year: number): MonthTotals[] {
  const months: MonthTotals[] = [];

  for (let month = 1; month <= 12; month += 1) {
    const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
    months.push({
      month: key,
      ...totalsFor(payments, (candidate) => candidate === key, (p) => monthKeyOf(p.paidAt)),
    });
  }

  return months;
}

/** The one entry point the Collections chart's service call uses. */
export function computeCollectionsChart(
  payments: PaymentInput[],
  mode: ChartMode,
  anchor: IsoDate,
): ChartBar[] {
  if (mode === 'week') {
    return computeWeeklyBreakdown(payments, mondayOnOrBefore(anchor)).map((d) => ({
      key: d.date,
      value: d.total,
    }));
  }
  if (mode === 'month') {
    return computeDailyBreakdown(payments, monthKeyOf(anchor)).map((d) => ({
      key: d.date,
      value: d.total,
    }));
  }
  return computeYearlyBreakdown(payments, Number(anchor.slice(0, 4))).map((m) => ({
    key: m.month,
    value: m.total,
  }));
}
