import type { IsoDate, IsoTimestamp, PaymentKind } from './types';
import { daysInMonth, formatIsoDate, parseIsoDate } from './dates';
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
  dailyBreakdown: DayTotal[];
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
  const earnedPayments = earned(payments);

  const byDay = new Map<IsoDate, number>();
  for (const payment of earnedPayments) {
    const day = dayKeyOf(payment.paidAt);
    byDay.set(day, (byDay.get(day) ?? 0) + payment.amount);
  }

  return {
    expectedProfit: sumRupees(sales.map((s) => s.salePrice - s.costPrice)),
    capitalTiedUp: sumRupees(sales.map((s) => s.outstanding)),
    today: totalsFor(payments, (key) => key === today, (p) => dayKeyOf(p.paidAt)),
    month: totalsFor(payments, (key) => key === thisMonth, (p) => monthKeyOf(p.paidAt)),
    dailyBreakdown: everyDayOf(thisMonth).map((date) => ({
      date,
      total: byDay.get(date) ?? 0,
    })),
  };
}

export function computeMonthlyHistory(
  payments: PaymentInput[],
  monthCount: number,
  today: IsoDate,
): MonthTotals[] {
  const { y, m } = parseIsoDate(today);
  const months: MonthTotals[] = [];

  for (let back = monthCount - 1; back >= 0; back -= 1) {
    const zeroBased = m - 1 - back;
    const year = y + Math.floor(zeroBased / 12);
    const month = ((zeroBased % 12) + 12) % 12 + 1;
    const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;

    months.push({
      month: key,
      ...totalsFor(payments, (candidate) => candidate === key, (p) => monthKeyOf(p.paidAt)),
    });
  }

  return months;
}
