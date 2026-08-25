# Dashboard Collections Chart Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Dashboard's two fixed panels ("Collections Day by Day" and "Monthly History") with one "Collections" panel that toggles between Week / Month / Year views of the same column chart, with prev/next navigation.

**Architecture:** Follows the existing layering (`ipc` → `services` → `domain` + `repositories` → `db`). A new pure dispatcher, `computeCollectionsChart`, sits in the existing `domain/dashboard.ts` alongside three bucket-specific functions (day/week/month). A new service function `getCollectionsChart` and IPC channel `dashboard:getCollectionsChart` expose it. The renderer gets one new component, `CollectionsChart`, that owns its own mode/anchor state and fetches independently of the rest of the Dashboard — replacing `BarRow` and the two old panels in `Dashboard.tsx`.

**Tech Stack:** TypeScript, Electron (main/preload/renderer), React, Zod (IPC schemas), Vitest + Testing Library, SQLite (better-sqlite3). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-08-25-dashboard-collections-chart-design.md`

## Global Constraints

- Money is always whole rupees — no decimals (existing `rupees`/`sumRupees` convention).
- Dates are always `YYYY-MM-DD` (`IsoDate`); timestamps are ISO 8601 (`IsoTimestamp`).
- `opening_balance` payments are excluded from every income figure (existing `earned()` filter in `domain/dashboard.ts`) — every new aggregation function must go through it.
- The renderer never imports runtime code from `src/main/*` — only types. Any date arithmetic needed in a renderer component is a local, renderer-only reimplementation (see Task 5).
- Week starts on Monday.
- Every existing test that isn't explicitly called out as removed/changed below must still pass after these changes.

---

## Task 1: Date helpers — `addDays` and `mondayOnOrBefore`

**Files:**
- Modify: `src/main/domain/dates.ts`
- Test: `src/main/domain/dates.test.ts`

**Interfaces:**
- Produces: `addDays(from: IsoDate, days: number): IsoDate`, `mondayOnOrBefore(date: IsoDate): IsoDate` — both used by Task 2's `computeWeeklyBreakdown`/`computeCollectionsChart`.

- [ ] **Step 1: Write the failing tests**

Append to `src/main/domain/dates.test.ts` (add `addDays` and `mondayOnOrBefore` to the existing import on line 2–9, then add these two new `describe` blocks at the end of the file):

```ts
import {
  parseIsoDate,
  formatIsoDate,
  daysInMonth,
  addMonthsClamped,
  monthlyDueDates,
  isOnOrBefore,
  addDays,
  mondayOnOrBefore,
} from './dates';
```

```ts
describe('addDays', () => {
  it('adds days within a month', () => {
    expect(addDays('2026-03-10', 3)).toBe('2026-03-13');
  });

  it('subtracts days across a month boundary', () => {
    expect(addDays('2026-03-02', -5)).toBe('2026-02-25');
  });

  it('adds zero days', () => {
    expect(addDays('2026-03-10', 0)).toBe('2026-03-10');
  });

  it('crosses a year boundary', () => {
    expect(addDays('2026-12-30', 5)).toBe('2027-01-04');
  });
});

describe('mondayOnOrBefore', () => {
  it('returns the same date when already a Monday', () => {
    // 2026-03-09 is a Monday.
    expect(mondayOnOrBefore('2026-03-09')).toBe('2026-03-09');
  });

  it('steps back from mid-week', () => {
    // 2026-03-12 is a Thursday.
    expect(mondayOnOrBefore('2026-03-12')).toBe('2026-03-09');
  });

  it('steps back from Sunday', () => {
    // 2026-03-15 is a Sunday.
    expect(mondayOnOrBefore('2026-03-15')).toBe('2026-03-09');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/main/domain/dates.test.ts`
Expected: FAIL — `addDays` and `mondayOnOrBefore` are not exported from `./dates`.

- [ ] **Step 3: Implement `addDays` and `mondayOnOrBefore`**

Append to the end of `src/main/domain/dates.ts`:

```ts
export function addDays(from: IsoDate, days: number): IsoDate {
  const { y, m, d } = parseIsoDate(from);
  const shifted = new Date(Date.UTC(y, m - 1, d) + days * 86_400_000);
  return formatIsoDate(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

/** Monday-start week. Returns `date` itself if it already is a Monday. */
export function mondayOnOrBefore(date: IsoDate): IsoDate {
  const { y, m, d } = parseIsoDate(date);
  const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday .. 6 = Saturday
  const daysSinceMonday = (dayOfWeek + 6) % 7;
  return addDays(date, -daysSinceMonday);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/main/domain/dates.test.ts`
Expected: PASS, all tests including the new ones.

- [ ] **Step 5: Commit**

```bash
git add src/main/domain/dates.ts src/main/domain/dates.test.ts
git commit -m "feat: add addDays and mondayOnOrBefore date helpers"
```

---

## Task 2: Domain — Collections chart aggregation

Removes `dailyBreakdown` from `DashboardFigures` and deletes `computeMonthlyHistory` (nothing outside this file will call it after Task 3), replacing them with three bucket-specific functions and one dispatcher.

**Files:**
- Modify: `src/main/domain/types.ts`
- Modify: `src/main/domain/dashboard.ts`
- Test: `src/main/domain/dashboard.test.ts`

**Interfaces:**
- Consumes: `addDays(from: IsoDate, days: number): IsoDate`, `mondayOnOrBefore(date: IsoDate): IsoDate` from Task 1.
- Produces: `ChartMode = 'week' | 'month' | 'year'` (in `domain/types.ts`); `ChartBar { key: string; value: number }`, `computeDailyBreakdown(payments, monthKey: string): DayTotal[]`, `computeWeeklyBreakdown(payments, weekStart: IsoDate): DayTotal[]`, `computeYearlyBreakdown(payments, year: number): MonthTotals[]`, `computeCollectionsChart(payments, mode: ChartMode, anchor: IsoDate): ChartBar[]` (all in `domain/dashboard.ts`) — used by Task 3's `getCollectionsChart`. `DashboardFigures` no longer has a `dailyBreakdown` field.

- [ ] **Step 1: Add `ChartMode` to `domain/types.ts`**

Append to `src/main/domain/types.ts`:

```ts
/** The Dashboard's single Collections chart: Week (7 days), Month (all days of a month), or Year (12 months). */
export type ChartMode = 'week' | 'month' | 'year';
```

- [ ] **Step 2: Rewrite `domain/dashboard.test.ts`**

Replace the entire contents of `src/main/domain/dashboard.test.ts` with:

```ts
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
    expect(computeDailyBreakdown([], '2026-09')[0].date).toBe('2026-09-01');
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
    expect(bars[0].key).toBe('2026-09-14');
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
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run src/main/domain/dashboard.test.ts`
Expected: FAIL — `computeDailyBreakdown`, `computeWeeklyBreakdown`, `computeYearlyBreakdown`, `computeCollectionsChart` are not exported, and `DashboardFigures` still has `dailyBreakdown` (unused now, harmless) while `computeDashboard`'s existing tests should still pass on their own.

- [ ] **Step 4: Rewrite `domain/dashboard.ts`**

Replace the entire contents of `src/main/domain/dashboard.ts` with:

```ts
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
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run src/main/domain/dashboard.test.ts src/main/domain/dates.test.ts`
Expected: PASS, all tests.

- [ ] **Step 6: Commit**

```bash
git add src/main/domain/types.ts src/main/domain/dashboard.ts src/main/domain/dashboard.test.ts
git commit -m "feat: add Week/Month/Year collections chart aggregation to the domain layer"
```

---

## Task 3: Service layer — `getCollectionsChart`, trimmed `getDashboard`

**Files:**
- Modify: `src/main/services/dashboard.ts`
- Test: `src/main/services/dashboard.test.ts`

**Interfaces:**
- Consumes: `computeCollectionsChart`, `computeDashboard`, `ChartBar`, `DashboardFigures` from Task 2's `domain/dashboard.ts`; `ChartMode` from Task 2's `domain/types.ts`.
- Produces: `getDashboard(db, today: IsoDate): DashboardView` (no longer takes `historyMonths`); `getCollectionsChart(db, mode: ChartMode, anchor: IsoDate): CollectionsChartView` where `CollectionsChartView = { bars: ChartBar[] }` — both used by Task 4's IPC handlers. `DashboardView` no longer has a `history` field.

- [ ] **Step 1: Rewrite `services/dashboard.test.ts`**

Replace the entire contents of `src/main/services/dashboard.test.ts` with:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { insertPayment } from '../repositories/payments';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment } from './payments';
import { getDashboard, getCollectionsChart } from './dashboard';

const TODAY = '2026-09-15';
let db: Db;
let bikeIds: number[];
let customerId: number;
let installmentSaleId: number;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);

  bikeIds = addMotorcycleBatch(
    db,
    {
      company: 'Honda', model: 'CD70',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    [
      { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
      { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
      { engineNo: 'ENG-3', chassisNo: 'CHS-3' },
    ],
    '2026-08-01T09:00:00.000Z',
  );
  customerId = createPerson(db, { name: 'Ali Raza' }, '2026-08-05T10:00:00.000Z');

  // Installment: advance 160,000 on 5 Aug, baqaya 25,000.
  ({ saleId: installmentSaleId } = createSale(
    db,
    {
      khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0], customerId,
      salePrice: 185000, advanceAmount: 160000, saleDate: '2026-08-05', method: 'cash',
      firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
    },
    '2026-08-05T10:00:00.000Z',
  ));
});

describe('getDashboard', () => {
  it('counts profit on an active installment sale', () => {
    expect(getDashboard(db, TODAY).expectedProfit).toBe(35000);
  });

  it('counts the outstanding balance as capital tied up', () => {
    expect(getDashboard(db, TODAY).capitalTiedUp).toBe(25000);
  });

  it('counts one active sale', () => {
    expect(getDashboard(db, TODAY).activeSaleCount).toBe(1);
  });

  it('leaves a cash sale out of profit and capital', () => {
    createSale(
      db,
      {
        khataNumber: '1099', type: 'cash', motorcycleId: bikeIds[1], customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2026-09-15', method: 'cash',
      },
      '2026-09-15T12:00:00.000Z',
    );

    const view = getDashboard(db, TODAY);
    expect(view.expectedProfit).toBe(35000);
    expect(view.capitalTiedUp).toBe(25000);
    expect(view.activeSaleCount).toBe(1);
  });

  it('still counts a cash sale advance as income', () => {
    createSale(
      db,
      {
        khataNumber: '1099', type: 'cash', motorcycleId: bikeIds[1], customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2026-09-15', method: 'cash',
      },
      '2026-09-15T12:00:00.000Z',
    );

    expect(getDashboard(db, TODAY).today.advance).toBe(185000);
  });

  it('drops a settled installment sale out of profit and capital', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 25000, method: 'cash', paidAt: '2026-09-15T10:00:00.000Z' },
      TODAY,
    );

    const view = getDashboard(db, TODAY);
    expect(view.capitalTiedUp).toBe(0);
    expect(view.expectedProfit).toBe(0);
    expect(view.activeSaleCount).toBe(0);
  });

  it("reports today's collections", () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-15T10:00:00.000Z' },
      TODAY,
    );

    const view = getDashboard(db, TODAY);
    expect(view.today.total).toBe(8500);
    expect(view.today.installment).toBe(8500);
    expect(view.today.advance).toBe(0);
  });

  it('reports the calendar month', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      '2026-09-05',
    );
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 5000, method: 'cash', paidAt: '2026-09-15T10:00:00.000Z' },
      TODAY,
    );

    expect(getDashboard(db, TODAY).month.total).toBe(13500);
  });

  it('excludes an imported opening balance from every income figure', () => {
    insertPayment(db, {
      saleId: installmentSaleId,
      receiptNo: 'IMPORT-1',
      amount: 500000,
      paidAt: '2026-09-15T08:00:00.000Z',
      kind: 'opening_balance',
      method: 'other',
    });

    const view = getDashboard(db, TODAY);
    expect(view.today.total).toBe(0);
    expect(view.month.total).toBe(0);
  });

  it('reports zeroes on an empty database', () => {
    const empty = openInMemoryDatabase();
    runMigrations(empty);
    seedDefaultSettings(empty);

    const view = getDashboard(empty, TODAY);
    expect(view.expectedProfit).toBe(0);
    expect(view.capitalTiedUp).toBe(0);
    expect(view.today.total).toBe(0);
    expect(view.activeSaleCount).toBe(0);
  });
});

describe('getCollectionsChart', () => {
  it('returns one bar per day in Month mode', () => {
    expect(getCollectionsChart(db, 'month', TODAY).bars).toHaveLength(30);
  });

  it('returns seven bars in Week mode', () => {
    expect(getCollectionsChart(db, 'week', TODAY).bars).toHaveLength(7);
  });

  it('returns twelve bars in Year mode', () => {
    expect(getCollectionsChart(db, 'year', TODAY).bars).toHaveLength(12);
  });

  it('totals a real payment into the right Month-mode bar', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-15T10:00:00.000Z' },
      TODAY,
    );

    const bars = getCollectionsChart(db, 'month', TODAY).bars;
    expect(bars.find((b) => b.key === '2026-09-15')!.value).toBe(8500);
  });

  it("totals August's advance into the right Year-mode bar", () => {
    const bars = getCollectionsChart(db, 'year', TODAY).bars;
    expect(bars.find((b) => b.key === '2026-08')!.value).toBe(160000);
  });

  it('reports zero bars on an empty database', () => {
    const empty = openInMemoryDatabase();
    runMigrations(empty);
    seedDefaultSettings(empty);

    const bars = getCollectionsChart(empty, 'month', TODAY).bars;
    expect(bars.every((b) => b.value === 0)).toBe(true);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/main/services/dashboard.test.ts`
Expected: FAIL — `getCollectionsChart` is not exported from `./dashboard`, and `getDashboard(db, TODAY)` called with two arguments no longer matches the current three-parameter signature's behavior for `history` (TypeScript will also flag the removed `history`-based tests are gone, which is expected — the remaining ones fail at the `getCollectionsChart` import).

- [ ] **Step 3: Rewrite `services/dashboard.ts`**

Replace the entire contents of `src/main/services/dashboard.ts` with:

```ts
import type { Db } from '../db/connection';
import type { ChartMode, IsoDate } from '../domain/types';
import {
  computeCollectionsChart,
  computeDashboard,
  type ActiveSaleInput,
  type ChartBar,
  type DashboardFigures,
  type PaymentInput,
} from '../domain/dashboard';
import { listSales } from '../repositories/sales';
import { listAllPayments } from '../repositories/payments';
import { getAccount } from './payments';

export interface DashboardView extends DashboardFigures {
  activeSaleCount: number;
}

export interface CollectionsChartView {
  bars: ChartBar[];
}

/**
 * Reads every payment once. Cash sales tie up no capital and carry no
 * outstanding balance, so they are excluded from profit and capital — but
 * their advance is still income, because the money genuinely arrived.
 */
export function getDashboard(db: Db, today: IsoDate): DashboardView {
  const activeSales: ActiveSaleInput[] = [];

  for (const sale of listSales(db)) {
    if (sale.type === 'cash') continue;

    const account = getAccount(db, sale.id, today);
    if (account.isComplete) continue;

    activeSales.push({
      salePrice: sale.salePrice,
      costPrice: account.motorcycle.costPrice,
      outstanding: account.outstanding,
    });
  }

  const paymentInputs: PaymentInput[] = listAllPayments(db);

  return {
    ...computeDashboard(activeSales, paymentInputs, today),
    activeSaleCount: activeSales.length,
  };
}

/** Backs the Dashboard's single Collections chart panel — Week / Month / Year, one anchor date. */
export function getCollectionsChart(db: Db, mode: ChartMode, anchor: IsoDate): CollectionsChartView {
  return { bars: computeCollectionsChart(listAllPayments(db), mode, anchor) };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/main/services/dashboard.test.ts`
Expected: PASS, all tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/dashboard.ts src/main/services/dashboard.test.ts
git commit -m "feat: add getCollectionsChart service, drop historyMonths from getDashboard"
```

---

## Task 4: IPC — schema and handler for the Collections chart

**Files:**
- Modify: `src/main/ipc/schemas.ts`
- Modify: `src/main/ipc/index.ts`
- Test: `src/main/ipc/schemas.test.ts`

**Interfaces:**
- Consumes: `getDashboard(db, today)`, `getCollectionsChart(db, mode, anchor)` from Task 3.
- Produces: `collectionsChartSchema` (Zod), IPC channel `dashboard:getCollectionsChart` with payload `{ mode: 'week' | 'month' | 'year'; anchor: string }` — consumed by Task 5's `preload.ts`.

- [ ] **Step 1: Write the failing schema tests**

Add `collectionsChartSchema` to the import list at the top of `src/main/ipc/schemas.test.ts` (currently lines 2–13):

```ts
import {
  addBatchSchema,
  createPersonSchema,
  createSaleSchema,
  recordPaymentSchema,
  searchSchema,
  grantExtensionSchema,
  logCallSchema,
  dismissSchema,
  daySchema,
  setSettingSchema,
  collectionsChartSchema,
} from './schemas';
```

Append this `describe` block to the end of the file:

```ts
describe('collectionsChartSchema', () => {
  const valid = { mode: 'month', anchor: '2026-09-15' };

  it('accepts each of the three valid modes', () => {
    expect(collectionsChartSchema.parse(valid).mode).toBe('month');
    expect(collectionsChartSchema.parse({ ...valid, mode: 'week' }).mode).toBe('week');
    expect(collectionsChartSchema.parse({ ...valid, mode: 'year' }).mode).toBe('year');
  });

  it('rejects an unknown mode', () => {
    expect(() => collectionsChartSchema.parse({ ...valid, mode: 'day' })).toThrow();
  });

  it('rejects a malformed anchor date', () => {
    expect(() => collectionsChartSchema.parse({ ...valid, anchor: '15/09/2026' })).toThrow();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/main/ipc/schemas.test.ts`
Expected: FAIL — `collectionsChartSchema` is not exported from `./schemas`.

- [ ] **Step 3: Update `ipc/schemas.ts`**

Replace:

```ts
export const printContractSchema = z.object({ saleId: z.number().int().positive() });
export const dashboardSchema = z.object({
  historyMonths: z.number().int().positive().max(60).optional(),
});
```

with:

```ts
export const printContractSchema = z.object({ saleId: z.number().int().positive() });

export const collectionsChartSchema = z.object({
  mode: z.enum(['week', 'month', 'year']),
  anchor: isoDate,
});
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/main/ipc/schemas.test.ts`
Expected: PASS, all tests.

- [ ] **Step 5: Update `ipc/index.ts`**

Change the import on line 23:

```ts
import { getDashboard } from '../services/dashboard';
```

to:

```ts
import { getDashboard, getCollectionsChart } from '../services/dashboard';
```

Replace:

```ts
  handle('dashboard:get', schemas.dashboardSchema, ({ historyMonths }) =>
    getDashboard(db, today(), historyMonths),
  );
```

with:

```ts
  handle('dashboard:get', schemas.noPayloadSchema, () => getDashboard(db, today()));

  handle('dashboard:getCollectionsChart', schemas.collectionsChartSchema, ({ mode, anchor }) =>
    getCollectionsChart(db, mode, anchor),
  );
```

- [ ] **Step 6: Run the full main-process test suite to confirm nothing else broke**

Run: `npx vitest run src/main`
Expected: PASS, all tests (this exercises `ipc/schemas.test.ts`, `services/dashboard.test.ts`, `domain/dashboard.test.ts`, `domain/dates.test.ts`, and every other existing main-process test unaffected by this change).

- [ ] **Step 7: Commit**

```bash
git add src/main/ipc/schemas.ts src/main/ipc/index.ts src/main/ipc/schemas.test.ts
git commit -m "feat: add dashboard:getCollectionsChart IPC channel, trim dashboard:get"
```

---

## Task 5: Renderer plumbing + `CollectionsChart` component

**Files:**
- Modify: `src/main/preload.ts`
- Modify: `src/renderer/ipc.ts`
- Modify: `src/renderer/testing/mockApi.ts`
- Create: `src/renderer/components/ChartBar.tsx`
- Create: `src/renderer/components/CollectionsChart.tsx`
- Test: `src/renderer/components/CollectionsChart.test.tsx`
- Modify: `src/renderer/styles.css`

**Interfaces:**
- Consumes: IPC channels `dashboard:get` and `dashboard:getCollectionsChart` from Task 4; type `ChartBar { key: string; value: number }` and `DashboardView`/`CollectionsChartView` (type-only) from `main/domain/dashboard.ts` / `main/services/dashboard.ts`.
- Produces: `api.getCollectionsChart(payload: { mode: 'week'|'month'|'year'; anchor: string }): Promise<{ bars: ChartBar[] }>`; React component `<CollectionsChart />` (no props) — consumed by Task 6's `Dashboard.tsx`. `ChartBar` component (`{ label, tooltip, value, max, highlight? }`) — internal to `CollectionsChart`, not used elsewhere.

- [ ] **Step 1: Add the IPC channel to `preload.ts`**

In `src/main/preload.ts`, replace:

```ts
  printContract: (payload: unknown) => ipcRenderer.invoke('print:contract', payload),
  getDashboard: (payload: unknown) => ipcRenderer.invoke('dashboard:get', payload ?? {}),
```

with:

```ts
  printContract: (payload: unknown) => ipcRenderer.invoke('print:contract', payload),
  getDashboard: () => ipcRenderer.invoke('dashboard:get', {}),
  getCollectionsChart: (payload: unknown) =>
    ipcRenderer.invoke('dashboard:getCollectionsChart', payload),
```

- [ ] **Step 2: Update the `ShowroomApi` type in `renderer/ipc.ts`**

Add `ChartBar` to the type-only import on line 13 (change):

```ts
import type { DashboardView } from '../main/services/dashboard';
```

to:

```ts
import type { DashboardView, CollectionsChartView } from '../main/services/dashboard';
import type { ChartMode } from '../main/domain/types';
```

Replace:

```ts
  printContract(payload: { saleId: number }): Promise<void>;
  getDashboard(payload?: { historyMonths?: number }): Promise<DashboardView>;
```

with:

```ts
  printContract(payload: { saleId: number }): Promise<void>;
  getDashboard(): Promise<DashboardView>;
  getCollectionsChart(payload: { mode: ChartMode; anchor: string }): Promise<CollectionsChartView>;
```

- [ ] **Step 3: Add the mock to `testing/mockApi.ts`**

In `src/renderer/testing/mockApi.ts`, replace:

```ts
    printContract: vi.fn().mockResolvedValue(undefined),
    getDashboard: vi.fn().mockResolvedValue(null),
```

with:

```ts
    printContract: vi.fn().mockResolvedValue(undefined),
    getDashboard: vi.fn().mockResolvedValue(null),
    getCollectionsChart: vi.fn().mockResolvedValue({ bars: [] }),
```

- [ ] **Step 4: Write the failing `CollectionsChart` test**

Create `src/renderer/components/CollectionsChart.test.tsx`:

```tsx
/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { CollectionsChart } from './CollectionsChart';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function monthKey(): string {
  return todayIso().slice(0, 7);
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('CollectionsChart', () => {
  it('defaults to Month mode, fetching with today as the anchor', async () => {
    const getCollectionsChart = vi.fn().mockResolvedValue({ bars: [] });
    installMockApi({ getCollectionsChart });
    render(<CollectionsChart />);

    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenCalledWith({ mode: 'month', anchor: todayIso() }),
    );
  });

  it('draws one column per returned bar', async () => {
    const bars = [
      { key: `${monthKey()}-01`, value: 0 },
      { key: `${monthKey()}-02`, value: 500 },
      { key: todayIso(), value: 7800 },
    ];
    installMockApi({ getCollectionsChart: vi.fn().mockResolvedValue({ bars }) });
    const { container } = render(<CollectionsChart />);

    await waitFor(() => expect(container.querySelectorAll('.chart-col')).toHaveLength(3));
  });

  it("highlights today's bar", async () => {
    const bars = [
      { key: `${monthKey()}-01`, value: 0 },
      { key: todayIso(), value: 7800 },
    ];
    installMockApi({ getCollectionsChart: vi.fn().mockResolvedValue({ bars }) });
    const { container } = render(<CollectionsChart />);

    await waitFor(() => expect(container.querySelectorAll('.chart-col-highlight')).toHaveLength(1));
  });

  it('switches to Week mode and refetches', async () => {
    const getCollectionsChart = vi.fn().mockResolvedValue({ bars: [] });
    installMockApi({ getCollectionsChart });
    render(<CollectionsChart />);
    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenCalledWith({ mode: 'month', anchor: todayIso() }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Week' }));

    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenLastCalledWith({ mode: 'week', anchor: todayIso() }),
    );
  });

  it('switches to Year mode and refetches', async () => {
    const getCollectionsChart = vi.fn().mockResolvedValue({ bars: [] });
    installMockApi({ getCollectionsChart });
    render(<CollectionsChart />);
    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenCalledWith({ mode: 'month', anchor: todayIso() }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Year' }));

    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenLastCalledWith({ mode: 'year', anchor: todayIso() }),
    );
  });

  it('disables Next and hides Today on the current period', async () => {
    installMockApi({ getCollectionsChart: vi.fn().mockResolvedValue({ bars: [] }) });
    render(<CollectionsChart />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Next period' })).toBeDisabled());
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();
  });

  it('stepping back with Previous enables Next and shows Today', async () => {
    const getCollectionsChart = vi.fn().mockResolvedValue({ bars: [] });
    installMockApi({ getCollectionsChart });
    render(<CollectionsChart />);
    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenCalledWith({ mode: 'month', anchor: todayIso() }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Previous period' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Next period' })).not.toBeDisabled());
    expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument();
  });

  it('clicking Today jumps back to the current period', async () => {
    const getCollectionsChart = vi.fn().mockResolvedValue({ bars: [] });
    installMockApi({ getCollectionsChart });
    render(<CollectionsChart />);
    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenCalledWith({ mode: 'month', anchor: todayIso() }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Previous period' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Today' }));

    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenLastCalledWith({ mode: 'month', anchor: todayIso() }),
    );
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();
  });

  it('totals the visible bars in the header', async () => {
    const bars = [
      { key: `${monthKey()}-01`, value: 3000 },
      { key: `${monthKey()}-02`, value: 4500 },
    ];
    installMockApi({ getCollectionsChart: vi.fn().mockResolvedValue({ bars }) });
    render(<CollectionsChart />);

    expect(await screen.findByText('Rs 7,500')).toBeInTheDocument();
  });

  it('copes with an all-zero period without dividing by zero', async () => {
    const bars = [
      { key: `${monthKey()}-01`, value: 0 },
      { key: `${monthKey()}-02`, value: 0 },
    ];
    installMockApi({ getCollectionsChart: vi.fn().mockResolvedValue({ bars }) });
    const { container } = render(<CollectionsChart />);

    await waitFor(() => expect(container.querySelectorAll('.chart-col')).toHaveLength(2));
    const chartBars = Array.from(container.querySelectorAll('.chart-bar')) as HTMLElement[];
    expect(chartBars.every((el) => el.style.height === '0%')).toBe(true);
  });
});
```

- [ ] **Step 5: Run the test to verify it fails**

Run: `npx vitest run src/renderer/components/CollectionsChart.test.tsx`
Expected: FAIL — `./CollectionsChart` does not exist.

- [ ] **Step 6: Create `components/ChartBar.tsx`**

```tsx
import type { JSX, ReactNode } from 'react';

/** One column of a CollectionsChart. No charting library — the app stays dependency-free. */
export function ChartBar({
  label,
  tooltip,
  value,
  max,
  highlight = false,
}: {
  label: string;
  tooltip: ReactNode;
  value: number;
  max: number;
  highlight?: boolean;
}): JSX.Element {
  // Guard the empty period: every value zero must not divide by zero.
  const height = max > 0 ? Math.round((value / max) * 100) : 0;

  return (
    <div className={highlight ? 'chart-col chart-col-highlight' : 'chart-col'}>
      <div className="chart-bar" style={{ height: `${height}%` }}>
        <span className="chart-tooltip">{tooltip}</span>
      </div>
      <span className="chart-col-label">{label}</span>
    </div>
  );
}
```

- [ ] **Step 7: Create `components/CollectionsChart.tsx`**

```tsx
import type { JSX, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from './Money';
import { ChartBar } from './ChartBar';
import type { ChartMode } from '../../main/domain/types';
import type { ChartBar as ChartBarData } from '../../main/domain/dashboard';

const MODES: ChartMode[] = ['week', 'month', 'year'];
const MODE_LABELS: Record<ChartMode, string> = { week: 'Week', month: 'Month', year: 'Year' };
const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Indexed by `Date.getUTCDay()`: 0 = Sunday .. 6 = Saturday. */
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * The renderer never imports runtime code from `main/domain` — only types —
 * since main-process code isn't meant to ship in the renderer bundle. These
 * mirror `addDays` / `addMonthsClamped` / `mondayOnOrBefore` in
 * `main/domain/dates.ts`.
 */
function addDaysLocal(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d) + days * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

function addMonthsLocal(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const zeroBased = m - 1 + months;
  const targetYear = y + Math.floor(zeroBased / 12);
  const targetMonth = ((zeroBased % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDay);
  return new Date(Date.UTC(targetYear, targetMonth, clampedDay)).toISOString().slice(0, 10);
}

function mondayOnOrBeforeLocal(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDaysLocal(date, -((dayOfWeek + 6) % 7));
}

function stepAnchor(anchor: string, mode: ChartMode, direction: 1 | -1): string {
  if (mode === 'week') return addDaysLocal(anchor, 7 * direction);
  if (mode === 'month') return addMonthsLocal(anchor, direction);
  return addMonthsLocal(anchor, 12 * direction);
}

function isCurrentPeriod(anchor: string, mode: ChartMode, todayIso: string): boolean {
  if (mode === 'week') return mondayOnOrBeforeLocal(anchor) === mondayOnOrBeforeLocal(todayIso);
  if (mode === 'month') return anchor.slice(0, 7) === todayIso.slice(0, 7);
  return anchor.slice(0, 4) === todayIso.slice(0, 4);
}

function isHighlighted(mode: ChartMode, key: string, todayIso: string): boolean {
  if (mode === 'year') return key === todayIso.slice(0, 7);
  return key === todayIso;
}

/** "Mar 9, 2026" — used for the Week-mode period label, where both ends need the year. */
function periodDateLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return `${MONTH_LABELS[m - 1]} ${d}, ${y}`;
}

/** "Mon, Mar 9" — used in bar tooltips, where the weekday matters more than the year. */
function tooltipDateLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday}, ${MONTH_LABELS[m - 1]} ${d}`;
}

function periodLabel(mode: ChartMode, bars: ChartBarData[], anchor: string): string {
  if (mode === 'week' && bars.length === 7) {
    return `${periodDateLabel(bars[0].key)} – ${periodDateLabel(bars[6].key)}`;
  }
  if (mode === 'month') {
    const [y, m] = anchor.split('-').map(Number);
    return `${MONTH_NAMES[m - 1]} ${y}`;
  }
  return anchor.slice(0, 4);
}

function barLabel(mode: ChartMode, key: string, index: number): string {
  if (mode === 'week') return WEEKDAY_LABELS[index];
  if (mode === 'month') return String(Number(key.slice(8)));
  return MONTH_LABELS[Number(key.slice(5, 7)) - 1];
}

function barTooltip(mode: ChartMode, bar: ChartBarData, highlighted: boolean): ReactNode {
  const suffix = highlighted ? (mode === 'year' ? ' · current' : ' · today') : '';
  if (mode === 'year') {
    const [y, m] = bar.key.split('-').map(Number);
    return (
      <>
        <Money amount={bar.value} /> · {MONTH_NAMES[m - 1]} {y}
        {suffix}
      </>
    );
  }
  return (
    <>
      <Money amount={bar.value} /> · {tooltipDateLabel(bar.key)}
      {suffix}
    </>
  );
}

export function CollectionsChart(): JSX.Element {
  const [mode, setMode] = useState<ChartMode>('month');
  const [anchor, setAnchor] = useState(today);
  const [bars, setBars] = useState<ChartBarData[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    async function load(): Promise<void> {
      try {
        const result = await api.getCollectionsChart({ mode, anchor });
        if (!cancelled) {
          setBars(result.bars);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();

    return () => {
      cancelled = true;
    };
  }, [mode, anchor]);

  const todayIso = today();
  const current = isCurrentPeriod(anchor, mode, todayIso);
  const max = Math.max(...(bars ?? []).map((b) => b.value), 0);
  const total = (bars ?? []).reduce((sum, b) => sum + b.value, 0);

  return (
    <div className="dash-panel collections-panel">
      <div className="collections-header">
        <h3>Collections</h3>
        <div className="mode-toggle" role="group" aria-label="Chart period">
          {MODES.map((m) => (
            <button
              key={m}
              type="button"
              className={m === mode ? 'mode-toggle-btn mode-toggle-btn-active' : 'mode-toggle-btn'}
              onClick={() => setMode(m)}
            >
              {MODE_LABELS[m]}
            </button>
          ))}
        </div>
      </div>

      <div className="chart-nav">
        <div className="chart-nav-left">
          <button
            type="button"
            className="chart-nav-btn"
            aria-label="Previous period"
            onClick={() => setAnchor((a) => stepAnchor(a, mode, -1))}
          >
            ‹
          </button>
          <span className="chart-period-label">{bars ? periodLabel(mode, bars, anchor) : '…'}</span>
          <button
            type="button"
            className="chart-nav-btn"
            aria-label="Next period"
            disabled={current}
            onClick={() => setAnchor((a) => stepAnchor(a, mode, 1))}
          >
            ›
          </button>
          {!current && (
            <button type="button" className="chart-today-link" onClick={() => setAnchor(todayIso)}>
              Today
            </button>
          )}
        </div>
        <div className="chart-total">
          Total <strong><Money amount={total} /></strong>
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      {bars && (
        <div className={loading ? 'column-chart column-chart-loading' : 'column-chart'}>
          {bars.map((bar, index) => (
            <ChartBar
              key={bar.key}
              label={barLabel(mode, bar.key, index)}
              tooltip={barTooltip(mode, bar, isHighlighted(mode, bar.key, todayIso))}
              value={bar.value}
              max={max}
              highlight={isHighlighted(mode, bar.key, todayIso)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 8: Run the test to verify it passes**

Run: `npx vitest run src/renderer/components/CollectionsChart.test.tsx`
Expected: PASS, all tests.

- [ ] **Step 9: Add the new CSS**

Append to the end of `src/renderer/styles.css`:

```css

.collections-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.collections-header h3 { margin: 0; }

.mode-toggle { display: inline-flex; background: var(--bg); border-radius: 8px; padding: 3px; gap: 2px; }
.mode-toggle-btn {
  padding: 6px 14px; font-size: 12px; font-weight: 600; color: var(--muted);
  border: 0; border-radius: 6px; background: transparent; cursor: pointer;
  transition: background-color .15s, color .15s;
}
.mode-toggle-btn-active { background: var(--accent); color: #fff; }

.chart-nav { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.chart-nav-left { display: flex; align-items: center; gap: 10px; }
.chart-nav-btn {
  width: 26px; height: 26px; border-radius: 6px; border: 1px solid var(--line);
  background: #fff; color: var(--text); font-size: 13px; cursor: pointer;
}
.chart-nav-btn:disabled { opacity: .35; cursor: default; }
.chart-period-label { font-size: 14px; font-weight: 700; color: var(--text); min-width: 150px; text-align: center; }
.chart-today-link {
  font-size: 11px; color: var(--accent); font-weight: 600; border: 0; background: transparent;
  cursor: pointer; padding: 0;
}
.chart-total { font-size: 12px; color: var(--muted); }
.chart-total strong { color: var(--text); font-variant-numeric: tabular-nums; }

.column-chart { display: flex; align-items: flex-end; gap: 4px; height: 120px; transition: opacity .15s; }
.column-chart-loading { opacity: .5; }

.chart-col {
  position: relative; flex: 1; display: flex; flex-direction: column;
  justify-content: flex-end; align-items: center; height: 100%;
}
.chart-bar {
  position: relative; width: 100%; max-width: 24px; min-height: 3px;
  border-radius: 4px 4px 0 0; background: linear-gradient(180deg, #5b93f0, var(--accent));
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3);
}
.chart-col-highlight .chart-bar { background: linear-gradient(180deg, #ffcf4d, #f2a900); }
.chart-col-label { font-size: 9px; color: var(--muted); margin-top: 6px; white-space: nowrap; }
.chart-col-highlight .chart-col-label { color: var(--accent); font-weight: 700; }

.chart-tooltip {
  position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%) translateY(3px);
  background: var(--text); color: #fff; font-size: 11px; padding: 3px 7px; border-radius: 4px;
  white-space: nowrap; opacity: 0; pointer-events: none; margin-bottom: 6px;
  transition: opacity .12s, transform .12s; z-index: 2;
}
.chart-col:hover .chart-tooltip { opacity: 1; transform: translateX(-50%) translateY(0); }
.chart-col:hover .chart-bar { opacity: .85; }
```

- [ ] **Step 10: Run the renderer test suite to confirm nothing else broke**

Run: `npx vitest run src/renderer`
Expected: PASS, all tests (existing `Dashboard.test.tsx` still passes unmodified at this point — `CollectionsChart` isn't wired into `Dashboard.tsx` yet, so this only proves the new component and plumbing work in isolation).

- [ ] **Step 11: Commit**

```bash
git add src/main/preload.ts src/renderer/ipc.ts src/renderer/testing/mockApi.ts \
  src/renderer/components/ChartBar.tsx src/renderer/components/CollectionsChart.tsx \
  src/renderer/components/CollectionsChart.test.tsx src/renderer/styles.css
git commit -m "feat: add CollectionsChart component and renderer IPC plumbing"
```

---

## Task 6: Wire `CollectionsChart` into the Dashboard, remove the old panels

**Files:**
- Modify: `src/renderer/screens/Dashboard.tsx`
- Modify: `src/renderer/screens/Dashboard.test.tsx`
- Delete: `src/renderer/components/BarRow.tsx`
- Modify: `src/renderer/styles.css`

**Interfaces:**
- Consumes: `<CollectionsChart />` from Task 5.
- Produces: the finished Dashboard screen. Nothing downstream depends on this task.

- [ ] **Step 1: Rewrite `Dashboard.test.tsx`**

Replace the entire contents of `src/renderer/screens/Dashboard.test.tsx` with:

```tsx
/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { installMockApi } from '../testing/mockApi';
import { Dashboard } from './Dashboard';

const view = {
  expectedProfit: 70000,
  capitalTiedUp: 132500,
  activeSaleCount: 2,
  today: { total: 65000, advance: 60000, installment: 5000 },
  month: { total: 82000, advance: 60000, installment: 22000 },
};

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Dashboard screen', () => {
  it('shows expected profit and capital tied up', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect(await screen.findByText('Rs 70,000')).toBeInTheDocument();
    expect(screen.getByText('Rs 132,500')).toBeInTheDocument();
  });

  it('names capital tied up in the terms the owner uses', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect(await screen.findByText('Capital Tied Up')).toBeInTheDocument();
    expect(screen.getByText('Expected Profit')).toBeInTheDocument();
  });

  it('counts the active sales behind those figures', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect(await screen.findByText(/across 2 active sales/)).toBeInTheDocument();
  });

  it("shows today's total split by kind", async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect((await screen.findAllByText('Rs 65,000')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Rs 60,000').length).toBeGreaterThan(0);
    expect(screen.getByText('Rs 5,000')).toBeInTheDocument();
  });

  it('shows the month total', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect((await screen.findAllByText('Rs 82,000')).length).toBeGreaterThan(0);
  });

  it('renders the Collections chart panel', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect(await screen.findByText('Collections')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Month' })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify the last case fails**

Run: `npx vitest run src/renderer/screens/Dashboard.test.tsx`
Expected: The five stat-card tests PASS (unchanged behavior); "renders the Collections chart panel" FAILS because `Dashboard.tsx` still renders the old two panels, not `<CollectionsChart />`.

- [ ] **Step 3: Rewrite `Dashboard.tsx`**

Replace the entire contents of `src/renderer/screens/Dashboard.tsx` with:

```tsx
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { CollectionsChart } from '../components/CollectionsChart';
import type { DashboardView } from '../../main/services/dashboard';

export function Dashboard(): JSX.Element {
  const [view, setView] = useState<DashboardView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load(): Promise<void> {
      try {
        setView(await api.getDashboard());
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
    void load();
  }, []);

  if (!view) {
    return <p className={error ? 'error' : 'empty'}>{error ?? 'Loading…'}</p>;
  }

  return (
    <div className="dash">
      <h2>Dashboard</h2>

      <div className="dash-stats">
        <div className="dash-stat dash-stat-profit">
          <div className="dash-stat-label">Expected Profit</div>
          <strong className="dash-stat-figure"><Money amount={view.expectedProfit} /></strong>
          <div className="dash-stat-hint">across {view.activeSaleCount} active sales</div>
        </div>
        <div className="dash-stat dash-stat-capital">
          <div className="dash-stat-label">Capital Tied Up</div>
          <strong className="dash-stat-figure"><Money amount={view.capitalTiedUp} /></strong>
          <div className="dash-stat-hint">Baqaya Raqam still owed</div>
        </div>
        <div className="dash-stat dash-stat-today">
          <div className="dash-stat-label">Collected Today</div>
          <strong className="dash-stat-figure"><Money amount={view.today.total} /></strong>
          <div className="dash-stat-hint">
            Advances <Money amount={view.today.advance} /> · Installments{' '}
            <Money amount={view.today.installment} />
          </div>
        </div>
        <div className="dash-stat dash-stat-month">
          <div className="dash-stat-label">Collected This Month</div>
          <strong className="dash-stat-figure"><Money amount={view.month.total} /></strong>
          <div className="dash-stat-hint">
            Advances <Money amount={view.month.advance} /> · Installments{' '}
            <Money amount={view.month.installment} />
          </div>
        </div>
      </div>

      <CollectionsChart />
    </div>
  );
}
```

- [ ] **Step 4: Delete `components/BarRow.tsx`**

`BarRow` has no remaining callers — `Dashboard.tsx` no longer imports it, and it was never used elsewhere. Delete the file:

```bash
git rm src/renderer/components/BarRow.tsx
```

- [ ] **Step 5: Remove the now-dead CSS from `styles.css`**

Remove the base bar classes (only ever used by `BarRow`):

```css
.bar-row { display: flex; align-items: center; gap: 10px; margin-bottom: 3px; font-size: 13px; }
.bar-label { width: 62px; color: var(--muted); font-variant-numeric: tabular-nums; }
.bar-track { flex: 1; height: 14px; background: var(--bg); border-radius: 3px; overflow: hidden; }
.bar-fill { display: block; height: 100%; background: var(--accent); }
.bar-value { width: 110px; text-align: right; font-variant-numeric: tabular-nums; }
```

Remove the old panel-header layout (the History dropdown is gone — replaced by the Week/Month/Year toggle):

```css
.dash-panel-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
.dash-panel-header h3 { margin: 0; }
.dash-panel-header .field { margin-bottom: 0; width: 160px; }
```

Remove the custom select-arrow styling (no `<select>` left on the Dashboard):

```css
.dash-panel-header select {
  appearance: none;
  -webkit-appearance: none;
  padding-right: 28px;
  cursor: pointer;
  background-color: #fff;
  background-image:
    linear-gradient(45deg, transparent 50%, var(--muted) 50%),
    linear-gradient(135deg, var(--muted) 50%, transparent 50%);
  background-position: calc(100% - 15px) 55%, calc(100% - 10px) 55%;
  background-size: 5px 5px, 5px 5px;
  background-repeat: no-repeat;
  transition: border-color .15s ease;
}
.dash-panel-header select:hover,
.dash-panel-header select:focus { border-color: var(--accent); outline: none; }
```

Remove the horizontal-bar styling scoped to the old panels:

```css
.dash-bars .bar-row {
  margin-bottom: 4px; padding: 5px 8px; border-radius: 8px;
  transition: background-color .15s ease;
}
.dash-bars .bar-row:last-child { margin-bottom: 0; }
.dash-bars .bar-row:hover { background: var(--bg); }
.dash-bars .bar-track { height: 10px; background: var(--bg); border-radius: 999px; overflow: hidden; }
.dash-bars .bar-fill {
  display: block; height: 100%; border-radius: 999px;
  background: linear-gradient(90deg, var(--accent), #5b93f0);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3);
  transition: width .4s ease;
}
.dash-bars .bar-value { font-weight: 600; color: var(--text); }

.dash-bars .bar-row-highlight { background: #eaf1fb; }
.dash-bars .bar-row-highlight:hover { background: #dfebfa; }
.dash-bars .bar-row-highlight .bar-label,
.dash-bars .bar-row-highlight .bar-value { color: var(--accent); font-weight: 700; }
.dash-bars .bar-row-highlight .bar-fill { background: linear-gradient(90deg, #f2a900, #ffcf4d); }
```

For each of the four blocks above, delete it from `src/renderer/styles.css` (the `.dash-panel` and `.dash-panel h3`/`.dash-panel h3::before` rules just above them stay — `CollectionsChart` still uses the `dash-panel` wrapper class and the title-dot styling).

- [ ] **Step 6: Run the full renderer test suite**

Run: `npx vitest run src/renderer`
Expected: PASS, all tests, including the new "renders the Collections chart panel" case.

- [ ] **Step 7: Run the entire test suite**

Run: `npx vitest run`
Expected: PASS, every test in the project.

- [ ] **Step 8: Manually verify in the running app**

Start the app (use whatever this project's existing dev/run command is), open the Dashboard screen, and confirm:
- One "Collections" panel appears where the two old panels used to be.
- Week / Month / Year buttons switch the chart and its bar count.
- Hovering a bar shows the amount and date/period.
- `‹` pages backward; `›` and "Today" are hidden/disabled until you've paged back, then work to return to the present.
- Today's bar (Week/Month) or the current month's bar (Year) is highlighted amber.

- [ ] **Step 9: Commit**

```bash
git add src/renderer/screens/Dashboard.tsx src/renderer/screens/Dashboard.test.tsx src/renderer/styles.css
git commit -m "feat: replace the two dashboard panels with the unified Collections chart"
```

---

## Self-Review Notes

- **Spec coverage:** Every decision in the spec's Section 1 table, the domain/service/IPC/renderer signatures in Section 2, the interaction details in Section 3, and the testing plan in Section 4 map onto a task above. Section 5 (out of scope) required no tasks.
- **Placeholder scan:** No TBD/TODO markers; every step has complete, runnable code.
- **Type consistency:** `ChartBar { key: string; value: number }` is defined once (Task 2, `domain/dashboard.ts`) and referenced by exact name in every later task (service, IPC payload shape, renderer type imports). `ChartMode = 'week' | 'month' | 'year'` is defined once (Task 2, `domain/types.ts`) and reused verbatim through IPC schema, service, and renderer. `getCollectionsChart(db, mode, anchor)` has the same parameter order everywhere it's called (service definition in Task 3, IPC handler in Task 4).
