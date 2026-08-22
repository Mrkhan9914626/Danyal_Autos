# Motorcycle Showroom Management System — Phase 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the owner the money view — expected profit, capital tied up in installment sales, what came in today and this month, a day-by-day breakdown, and historical monthly performance — plus a printed sale contract.

**Architecture:** No new tables. Every figure is recomputed from `payments` and `sales` at read time, exactly as spec section 2.2 requires, so the dashboard can never disagree with the ledger. A new pure `domain/dashboard.ts` does all the arithmetic; the service only fetches rows and hands them over. Contract printing reuses the hidden-Chromium mechanism built in Phase 1.

**Tech Stack:** Unchanged — Electron, React 18, TypeScript, Vite, `better-sqlite3`, zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-08-22-motorcycle-showroom-management-design.md`

**Depends on:** Phase 1 and Phase 2 plans, both complete with tests passing.

## Global Constraints

Every task's requirements implicitly include this section.

- **Money is integer rupees.** No decimals or floats anywhere, including in aggregates.
- **Dates are `YYYY-MM-DD` text. Timestamps are ISO 8601.** A month key is `YYYY-MM`.
- **`domain/` is pure.** No database, no files, no clock — `today` is always an argument.
- **`repositories/` are the only callers of `db/`. `db/` is the only module containing SQL.**
- **Nothing is snapshotted.** Monthly history is recomputed from payment records, which are never deleted (spec section 2.2). No monthly totals table.
- **Payments of `kind = 'opening_balance'` are excluded from every income figure** (spec section 4.6).
- **Exactly four installment statuses:** `paid` · `partial` · `due` · `overdue`.
- **UI is English, left-to-right,** with **Khata Number**, **Baqaya Raqam** and **Muddat Plan** verbatim.
- **Vitest is the test runner.** Tests co-located as `*.test.ts` beside the file they cover.

---

## File Structure

```
src/main/
  domain/dashboard.ts               NEW  all financial arithmetic, pure
  services/dashboard.ts             NEW  fetch rows, hand to the domain
  printing/contractTemplate.ts      NEW  A4 sale contract
  printing/contract.ts              NEW  render and print
  ipc/schemas.ts                    EDIT dashboard and contract payloads
  ipc/index.ts                      EDIT new channels

src/renderer/
  ipc.ts                            EDIT new methods
  components/BarRow.tsx             NEW  dependency-free daily bar chart
  screens/Dashboard.tsx             NEW
  screens/Account.tsx               EDIT Print Contract button
  App.tsx                           EDIT dashboard nav entry
```

---

## Task 1: Dashboard domain — all the arithmetic, pure

**Files:**
- Create: `src/main/domain/dashboard.ts`
- Test: `src/main/domain/dashboard.test.ts`

**Interfaces:**
- Consumes: `IsoDate`, `IsoTimestamp`, `PaymentKind` from `domain/types`; `daysInMonth`, `formatIsoDate` from `domain/dates`; `sumRupees` from `domain/money`.
- Produces, from `src/main/domain/dashboard.ts`:

```ts
interface ActiveSaleInput { salePrice: number; costPrice: number; outstanding: number }
interface PaymentInput { paidAt: IsoTimestamp; amount: number; kind: PaymentKind }
interface PeriodTotals { total: number; advance: number; installment: number }
interface DayTotal { date: IsoDate; total: number }
interface MonthTotals extends PeriodTotals { month: string }   // 'YYYY-MM'
interface DashboardFigures {
  expectedProfit: number;
  capitalTiedUp: number;
  today: PeriodTotals;
  month: PeriodTotals;
  dailyBreakdown: DayTotal[];
}
monthKeyOf(at: IsoTimestamp | IsoDate): string
dayKeyOf(at: IsoTimestamp | IsoDate): IsoDate
totalsFor(payments: PaymentInput[], matches: (key: string) => boolean, keyOf: (p: PaymentInput) => string): PeriodTotals
computeDashboard(sales: ActiveSaleInput[], payments: PaymentInput[], today: IsoDate): DashboardFigures
computeMonthlyHistory(payments: PaymentInput[], monthCount: number, today: IsoDate): MonthTotals[]
```

`dailyBreakdown` has one entry per day of the current month, including days with nothing — PRD section 10 asks for daily collection information across the month, and gaps matter as much as takings.

- [ ] **Step 1: Write the failing test**

Create `src/main/domain/dashboard.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/domain/dashboard.test.ts`
Expected: FAIL — cannot resolve `./dashboard`.

- [ ] **Step 3: Write the domain module**

Create `src/main/domain/dashboard.ts`:

```ts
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/domain/dashboard.test.ts`
Expected: PASS — 21 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/domain/dashboard.ts src/main/domain/dashboard.test.ts
git commit -m "feat: pure dashboard arithmetic for profit, capital and collections"
```

---

## Task 2: Dashboard service

**Files:**
- Create: `src/main/services/dashboard.ts`
- Test: `src/main/services/dashboard.test.ts`

**Interfaces:**
- Consumes: `computeDashboard`, `computeMonthlyHistory` from `domain/dashboard`; `listSales`; `getAccount` from `services/payments`.
- Produces, from `src/main/services/dashboard.ts`:

```ts
interface DashboardView extends DashboardFigures {
  activeSaleCount: number;
  history: MonthTotals[];
}
getDashboard(db: Db, today: IsoDate, historyMonths?: number): DashboardView
```

"Active" means an installment or Muddat sale that has not settled. Cash sales carry no outstanding balance and tie up no capital, so they are excluded from profit and capital — but their advance payment still counts as income, because the money genuinely arrived.

- [ ] **Step 1: Write the failing test**

Create `src/main/services/dashboard.test.ts`:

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
import { getDashboard } from './dashboard';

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

  it('gives a breakdown covering every day of the month', () => {
    expect(getDashboard(db, TODAY).dailyBreakdown).toHaveLength(30);
  });

  it('returns twelve months of history by default', () => {
    const history = getDashboard(db, TODAY).history;
    expect(history).toHaveLength(12);
    expect(history.at(-1)!.month).toBe('2026-09');
  });

  it('shows the advance in the month it was taken', () => {
    const august = getDashboard(db, TODAY).history.find((m) => m.month === '2026-08')!;
    expect(august.advance).toBe(160000);
    expect(august.total).toBe(160000);
  });

  it('honours a custom history length', () => {
    expect(getDashboard(db, TODAY, 3).history).toHaveLength(3);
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
    expect(view.dailyBreakdown.find((d) => d.date === TODAY)!.total).toBe(0);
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
    expect(view.dailyBreakdown).toHaveLength(30);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/services/dashboard.test.ts`
Expected: FAIL — cannot resolve `./dashboard`.

- [ ] **Step 3: Write the service**

Create `src/main/services/dashboard.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoDate, PaymentKind } from '../domain/types';
import {
  computeDashboard,
  computeMonthlyHistory,
  type ActiveSaleInput,
  type DashboardFigures,
  type MonthTotals,
  type PaymentInput,
} from '../domain/dashboard';
import { listSales } from '../repositories/sales';
import { findMotorcycleById } from '../repositories/motorcycles';
import { getAccount } from './payments';

export interface DashboardView extends DashboardFigures {
  activeSaleCount: number;
  history: MonthTotals[];
}

/**
 * Reads every payment once. Cash sales tie up no capital and carry no
 * outstanding balance, so they are excluded from profit and capital — but
 * their advance is still income, because the money genuinely arrived.
 */
export function getDashboard(db: Db, today: IsoDate, historyMonths = 12): DashboardView {
  const activeSales: ActiveSaleInput[] = [];

  for (const sale of listSales(db)) {
    if (sale.type === 'cash') continue;

    const account = getAccount(db, sale.id, today);
    if (account.isComplete) continue;

    const motorcycle = findMotorcycleById(db, sale.motorcycleId);

    activeSales.push({
      salePrice: sale.salePrice,
      costPrice: motorcycle?.costPrice ?? 0,
      outstanding: account.outstanding,
    });
  }

  const payments = db
    .prepare('SELECT paid_at AS paidAt, amount, kind FROM payments')
    .all() as { paidAt: string; amount: number; kind: PaymentKind }[];

  const paymentInputs: PaymentInput[] = payments;

  return {
    ...computeDashboard(activeSales, paymentInputs, today),
    activeSaleCount: activeSales.length,
    history: computeMonthlyHistory(paymentInputs, historyMonths, today),
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/services/dashboard.test.ts`
Expected: PASS — 14 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/dashboard.ts src/main/services/dashboard.test.ts
git commit -m "feat: dashboard service over live sales and payment records"
```

---

## Task 3: Sale contract printing

**Files:**
- Create: `src/main/printing/contractTemplate.ts`, `src/main/printing/contract.ts`
- Modify: `src/main/ipc/schemas.ts`, `src/main/ipc/index.ts`, `src/main/preload.ts`, `src/renderer/ipc.ts`, `src/renderer/testing/mockApi.ts`
- Test: `src/main/printing/contractTemplate.test.ts`

**Interfaces:**
- Consumes: `getAccount` from `services/payments`; `getAllSettings`; `resolveImagePath`, `imageExists` from `files/images`; `formatRupees`.
- Produces, from `src/main/printing/contractTemplate.ts`:

```ts
interface ContractPerson { role: string; name: string; cnic: string | null;
  phone: string | null; address: string | null; cnicImageDataUri: string | null }
interface ContractData {
  showroomName: string; showroomAddress: string; showroomPhone: string;
  khataNumber: string; saleType: SaleType; saleDate: IsoDate;
  motorcycle: { company: string; model: string; colour: string | null;
    engineNo: string; chassisNo: string };
  customer: ContractPerson; guarantor: ContractPerson | null;
  salePrice: number; advanceAmount: number; openingBaqaya: number;
  schedule: { number: number; dueDate: IsoDate; amount: number }[];
}
renderContractHtml(data: ContractData): string
```

  and from `src/main/printing/contract.ts`:

```ts
printContract(db: Db, saleId: number): Promise<void>
```

CNIC images are embedded as `data:` URIs so the printed page needs no file access. A missing image leaves its space blank and never blocks printing (spec section 6.1).

- [ ] **Step 1: Write the failing template test**

Create `src/main/printing/contractTemplate.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { renderContractHtml, type ContractData } from './contractTemplate';

function data(overrides: Partial<ContractData> = {}): ContractData {
  return {
    showroomName: 'Danyal Motors',
    showroomAddress: 'Main Bazaar, Peshawar',
    showroomPhone: '091-1234567',
    khataNumber: '1042',
    saleType: 'installment',
    saleDate: '2026-08-05',
    motorcycle: {
      company: 'Honda', model: 'CD70', colour: 'Red',
      engineNo: 'ENG-9981', chassisNo: 'CHS-4471',
    },
    customer: {
      role: 'Customer', name: 'Ali Raza', cnic: '61101-1234567-1',
      phone: '0300-1234567', address: 'Charsadda Road',
      cnicImageDataUri: 'data:image/jpeg;base64,AAAA',
    },
    guarantor: {
      role: 'Guarantor', name: 'Guarantor Sahib', cnic: '61101-7654321-1',
      phone: null, address: null, cnicImageDataUri: null,
    },
    salePrice: 185000,
    advanceAmount: 40000,
    openingBaqaya: 145000,
    schedule: [
      { number: 1, dueDate: '2026-09-05', amount: 8500 },
      { number: 2, dueDate: '2026-10-05', amount: 8500 },
      { number: 3, dueDate: '2026-11-05', amount: 5500 },
    ],
    ...overrides,
  };
}

describe('renderContractHtml', () => {
  it('shows the showroom header', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('Danyal Motors');
    expect(html).toContain('091-1234567');
  });

  it('shows the khata number and sale date', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('1042');
    expect(html).toContain('2026-08-05');
  });

  it('names the sale type in the showroom vocabulary', () => {
    expect(renderContractHtml(data({ saleType: 'muddat' }))).toContain('Muddat Plan');
    expect(renderContractHtml(data({ saleType: 'cash' }))).toContain('Cash Sale');
  });

  it('shows the motorcycle with engine and chassis numbers', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('Honda');
    expect(html).toContain('ENG-9981');
    expect(html).toContain('CHS-4471');
  });

  it('shows both parties with their CNIC numbers', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('Ali Raza');
    expect(html).toContain('61101-1234567-1');
    expect(html).toContain('Guarantor Sahib');
    expect(html).toContain('61101-7654321-1');
  });

  it('embeds a CNIC image as a data URI', () => {
    expect(renderContractHtml(data())).toContain('data:image/jpeg;base64,AAAA');
  });

  it('leaves the space blank when an image is missing', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('No CNIC image on file');
  });

  it('omits the guarantor block when there is none', () => {
    const html = renderContractHtml(data({ guarantor: null }));
    expect(html).not.toContain('Guarantor Sahib');
    expect(html).toContain('Ali Raza');
  });

  it('uses the Urdu domain terms', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('Khata Number');
    expect(html).toContain('Baqaya Raqam');
  });

  it('prints the full payment schedule', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('2026-09-05');
    expect(html).toContain('2026-11-05');
    expect(html).toContain('5,500');
  });

  it('omits the schedule table on a cash sale', () => {
    const html = renderContractHtml(data({ saleType: 'cash', schedule: [] }));
    expect(html).not.toContain('Payment Schedule');
  });

  it('escapes HTML in a name', () => {
    const evil = data();
    evil.customer.name = '<script>alert(1)</script>';
    const html = renderContractHtml(evil);

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('produces a complete HTML document', () => {
    const html = renderContractHtml(data());
    expect(html.trimStart().startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('</html>');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/printing/contractTemplate.test.ts`
Expected: FAIL — cannot resolve `./contractTemplate`.

- [ ] **Step 3: Write the template**

Create `src/main/printing/contractTemplate.ts`:

```ts
import type { IsoDate, SaleType } from '../domain/types';
import { formatRupees } from '../domain/money';

export interface ContractPerson {
  role: string;
  name: string;
  cnic: string | null;
  phone: string | null;
  address: string | null;
  cnicImageDataUri: string | null;
}

export interface ContractData {
  showroomName: string;
  showroomAddress: string;
  showroomPhone: string;
  khataNumber: string;
  saleType: SaleType;
  saleDate: IsoDate;
  motorcycle: {
    company: string;
    model: string;
    colour: string | null;
    engineNo: string;
    chassisNo: string;
  };
  customer: ContractPerson;
  guarantor: ContractPerson | null;
  salePrice: number;
  advanceAmount: number;
  openingBaqaya: number;
  schedule: { number: number; dueDate: IsoDate; amount: number }[];
}

const TYPE_LABELS: Record<SaleType, string> = {
  cash: 'Cash Sale',
  installment: 'Installment Sale',
  muddat: 'Muddat Plan',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function personBlock(person: ContractPerson): string {
  const image = person.cnicImageDataUri
    ? `<img class="cnic" src="${person.cnicImageDataUri}" alt="CNIC front" />`
    : `<div class="cnic cnic-missing">No CNIC image on file</div>`;

  return `
  <div class="party">
    <div class="party-role">${escapeHtml(person.role)}</div>
    <table>
      <tr><td class="label">Name</td><td class="value">${escapeHtml(person.name)}</td></tr>
      <tr><td class="label">CNIC</td><td class="value">${escapeHtml(person.cnic ?? '—')}</td></tr>
      <tr><td class="label">Phone</td><td class="value">${escapeHtml(person.phone ?? '—')}</td></tr>
      <tr><td class="label">Address</td><td class="value">${escapeHtml(person.address ?? '—')}</td></tr>
    </table>
    ${image}
  </div>`;
}

function scheduleBlock(schedule: ContractData['schedule']): string {
  if (schedule.length === 0) return '';

  const rows = schedule
    .map(
      (row) => `<tr>
        <td>${row.number}</td>
        <td>${escapeHtml(row.dueDate)}</td>
        <td class="num">Rs ${formatRupees(row.amount)}</td>
      </tr>`,
    )
    .join('');

  return `
  <h2>Payment Schedule</h2>
  <table class="schedule">
    <thead><tr><th>#</th><th>Due Date</th><th class="num">Amount</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

/**
 * Pure, so the layout is testable without Electron. Images arrive as data
 * URIs, meaning the printed page needs no filesystem access.
 */
export function renderContractHtml(data: ContractData): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Contract ${escapeHtml(data.khataNumber)}</title>
<style>
  @page { size: A4; margin: 15mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #111; font-size: 11pt; }
  header { text-align: center; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 14px; }
  header h1 { font-size: 18pt; margin: 0 0 3px; }
  .sub { font-size: 9pt; color: #444; }
  .title { text-align: center; font-size: 13pt; font-weight: 600; letter-spacing: 2px; margin: 12px 0 18px; }
  h2 { font-size: 11pt; text-transform: uppercase; letter-spacing: 1px; color: #444;
       border-bottom: 1px solid #ccc; padding-bottom: 3px; margin: 18px 0 8px; }
  table { width: 100%; border-collapse: collapse; }
  td, th { padding: 4px 6px; font-size: 10pt; vertical-align: top; }
  td.label { color: #555; width: 34%; }
  td.value { font-weight: 600; }
  .num { text-align: right; }
  .parties { display: flex; gap: 16px; }
  .party { flex: 1; border: 1px solid #ccc; border-radius: 4px; padding: 8px; }
  .party-role { font-weight: 700; text-transform: uppercase; font-size: 9pt;
                letter-spacing: 1px; color: #444; margin-bottom: 4px; }
  .cnic { display: block; margin-top: 8px; max-width: 100%; max-height: 130px; border: 1px solid #ddd; }
  .cnic-missing { padding: 22px 8px; text-align: center; color: #888; font-size: 9pt;
                  border-style: dashed; }
  .schedule th { background: #f0f0f0; border-bottom: 1px solid #999; text-align: left; }
  .schedule td { border-bottom: 1px solid #eee; }
  .terms { font-size: 9pt; color: #444; margin-top: 14px; line-height: 1.5; }
  footer { margin-top: 34px; display: flex; justify-content: space-between; }
  .sign { border-top: 1px solid #666; padding-top: 4px; width: 28%; text-align: center; font-size: 9pt; }
</style>
</head>
<body>
  <header>
    <h1>${escapeHtml(data.showroomName)}</h1>
    <div class="sub">${escapeHtml(data.showroomAddress)}</div>
    <div class="sub">${escapeHtml(data.showroomPhone)}</div>
  </header>

  <div class="title">SALE CONTRACT — ${TYPE_LABELS[data.saleType].toUpperCase()}</div>

  <table>
    <tr>
      <td class="label">Khata Number</td><td class="value">${escapeHtml(data.khataNumber)}</td>
      <td class="label">Sale Date</td><td class="value">${escapeHtml(data.saleDate)}</td>
    </tr>
  </table>

  <h2>Motorcycle</h2>
  <table>
    <tr>
      <td class="label">Company</td><td class="value">${escapeHtml(data.motorcycle.company)}</td>
      <td class="label">Model</td><td class="value">${escapeHtml(data.motorcycle.model)}</td>
    </tr>
    <tr>
      <td class="label">Colour</td><td class="value">${escapeHtml(data.motorcycle.colour ?? '—')}</td>
      <td class="label">Engine No</td><td class="value">${escapeHtml(data.motorcycle.engineNo)}</td>
    </tr>
    <tr>
      <td class="label">Chassis No</td><td class="value">${escapeHtml(data.motorcycle.chassisNo)}</td>
      <td class="label"></td><td class="value"></td>
    </tr>
  </table>

  <h2>Parties</h2>
  <div class="parties">
    ${personBlock(data.customer)}
    ${data.guarantor ? personBlock(data.guarantor) : ''}
  </div>

  <h2>Terms</h2>
  <table>
    <tr><td class="label">Sale Price</td><td class="value num">Rs ${formatRupees(data.salePrice)}</td></tr>
    <tr><td class="label">Advance Paid</td><td class="value num">Rs ${formatRupees(data.advanceAmount)}</td></tr>
    <tr><td class="label">Baqaya Raqam</td><td class="value num">Rs ${formatRupees(data.openingBaqaya)}</td></tr>
  </table>

  ${scheduleBlock(data.schedule)}

  <p class="terms">
    The purchaser agrees to pay the Baqaya Raqam according to the schedule above. The guarantor
    accepts joint responsibility for any amount left unpaid. The motorcycle documentation remains
    with the showroom until the account is settled in full.
  </p>

  <footer>
    <div class="sign">Customer</div>
    <div class="sign">Guarantor</div>
    <div class="sign">For ${escapeHtml(data.showroomName)}</div>
  </footer>
</body>
</html>`;
}
```

- [ ] **Step 4: Run the template test to verify it passes**

Run: `npx vitest run src/main/printing/contractTemplate.test.ts`
Expected: PASS — 13 tests.

- [ ] **Step 5: Write the printer**

Create `src/main/printing/contract.ts`:

```ts
import { BrowserWindow } from 'electron';
import { readFileSync } from 'node:fs';
import type { Db } from '../db/connection';
import type { AppPaths } from '../paths';
import type { PersonRow } from '../repositories/people';
import { getAllSettings } from '../repositories/settings';
import { listInstallmentsBySale } from '../repositories/installments';
import { imageExists, resolveImagePath } from '../files/images';
import { getAccount } from './../services/payments';
import { renderContractHtml, type ContractPerson } from './contractTemplate';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** A missing image is normal, and must never stop a contract printing. */
function toContractPerson(
  paths: AppPaths,
  role: string,
  person: PersonRow,
): ContractPerson {
  let cnicImageDataUri: string | null = null;

  if (imageExists(paths.dataDir, person.cnicFrontPath)) {
    const bytes = readFileSync(resolveImagePath(paths.dataDir, person.cnicFrontPath!));
    cnicImageDataUri = `data:image/jpeg;base64,${bytes.toString('base64')}`;
  }

  return {
    role,
    name: person.name,
    cnic: person.cnic,
    phone: person.phone,
    address: person.address,
    cnicImageDataUri,
  };
}

export async function printContract(db: Db, paths: AppPaths, saleId: number): Promise<void> {
  const account = getAccount(db, saleId, today());
  const settings = getAllSettings(db);

  const html = renderContractHtml({
    showroomName: settings.showroom_name || 'Showroom',
    showroomAddress: settings.showroom_address,
    showroomPhone: settings.showroom_phone,
    khataNumber: account.sale.khataNumber,
    saleType: account.sale.type,
    saleDate: account.sale.saleDate,
    motorcycle: {
      company: account.motorcycle.company,
      model: account.motorcycle.model,
      colour: account.motorcycle.colour,
      engineNo: account.motorcycle.engineNo,
      chassisNo: account.motorcycle.chassisNo,
    },
    customer: toContractPerson(paths, 'Customer', account.customer),
    guarantor: account.guarantor
      ? toContractPerson(paths, 'Guarantor', account.guarantor)
      : null,
    salePrice: account.sale.salePrice,
    advanceAmount: account.sale.advanceAmount,
    openingBaqaya: account.sale.openingBaqaya,
    schedule: listInstallmentsBySale(db, saleId).map((row) => ({
      number: row.number,
      dueDate: row.dueDate,
      amount: row.amount,
    })),
  });

  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });

  try {
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

    await new Promise<void>((resolve, reject) => {
      window.webContents.print({ silent: false, printBackground: true }, (success, reason) => {
        if (!success && reason !== 'cancelled') {
          reject(new Error(`Printing failed: ${reason}`));
          return;
        }
        resolve();
      });
    });
  } finally {
    window.destroy();
  }
}
```

- [ ] **Step 6: Register the channel**

In `src/main/ipc/schemas.ts`, append:

```ts
export const printContractSchema = z.object({ saleId: z.number().int().positive() });
export const dashboardSchema = z.object({
  historyMonths: z.number().int().positive().max(60).optional(),
});
```

In `src/main/ipc/index.ts`, add the imports:

```ts
import { printContract } from '../printing/contract';
import { getDashboard } from '../services/dashboard';
```

and the handlers:

```ts
  handle('print:contract', schemas.printContractSchema, ({ saleId }) =>
    printContract(db, paths, saleId),
  );

  handle('dashboard:get', schemas.dashboardSchema, ({ historyMonths }) =>
    getDashboard(db, today(), historyMonths),
  );
```

In `src/main/preload.ts`, add to the `api` object:

```ts
  printContract: (payload: unknown) => ipcRenderer.invoke('print:contract', payload),
  getDashboard: (payload: unknown) => ipcRenderer.invoke('dashboard:get', payload ?? {}),
```

In `src/renderer/ipc.ts`, add the import and the two methods:

```ts
import type { DashboardView } from '../main/services/dashboard';
```

```ts
  printContract(payload: { saleId: number }): Promise<void>;
  getDashboard(payload?: { historyMonths?: number }): Promise<DashboardView>;
```

In `src/renderer/testing/mockApi.ts`, add to the defaults:

```ts
    printContract: vi.fn().mockResolvedValue(undefined),
    getDashboard: vi.fn().mockResolvedValue(null),
```

- [ ] **Step 7: Run the whole suite**

Run: `npx vitest run`
Expected: PASS — every earlier test plus 13 new.

- [ ] **Step 8: Commit**

```bash
git add src/main/printing/contractTemplate.ts src/main/printing/contractTemplate.test.ts src/main/printing/contract.ts src/main/ipc src/main/preload.ts src/renderer/ipc.ts src/renderer/testing/mockApi.ts
git commit -m "feat: A4 sale contract with embedded CNIC images, plus dashboard IPC"
```

---

## Task 4: Dashboard screen

**Files:**
- Create: `src/renderer/components/BarRow.tsx`, `src/renderer/screens/Dashboard.tsx`
- Modify: `src/renderer/App.tsx`, `src/renderer/styles.css`
- Test: `src/renderer/screens/Dashboard.test.tsx`

**Interfaces:**
- Consumes: `api`, `Money`; `DashboardView` from `main/services/dashboard`.
- Produces: `<Dashboard />`; `<BarRow label={string} value={number} max={number} />`; `Screen` gains `'dashboard'`, which becomes the opening screen.

The daily and monthly charts are plain `div` bars sized as a percentage. No charting library — a dozen CSS rules do the job, and the app stays dependency-free.

- [ ] **Step 1: Write the failing test**

Create `src/renderer/screens/Dashboard.test.tsx`:

```tsx
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { Dashboard } from './Dashboard';

const view = {
  expectedProfit: 70000,
  capitalTiedUp: 132500,
  activeSaleCount: 2,
  today: { total: 65000, advance: 60000, installment: 5000 },
  month: { total: 82000, advance: 60000, installment: 22000 },
  dailyBreakdown: [
    { date: '2026-09-01', total: 0 },
    { date: '2026-09-05', total: 8500 },
    { date: '2026-09-15', total: 65000 },
  ],
  history: [
    { month: '2026-07', total: 0, advance: 0, installment: 0 },
    { month: '2026-08', total: 40000, advance: 40000, installment: 0 },
    { month: '2026-09', total: 82000, advance: 60000, installment: 22000 },
  ],
};

beforeEach(() => {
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

    expect(await screen.findByText('Rs 65,000')).toBeInTheDocument();
    expect(screen.getAllByText('Rs 60,000').length).toBeGreaterThan(0);
    expect(screen.getByText('Rs 5,000')).toBeInTheDocument();
  });

  it('shows the month total', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect(await screen.findByText('Rs 82,000')).toBeInTheDocument();
  });

  it('draws a bar for each day of the month', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    const { container } = render(<Dashboard />);
    await screen.findByText('Rs 70,000');

    expect(container.querySelectorAll('.bar-row')).toHaveLength(
      view.dailyBreakdown.length + view.history.length,
    );
  });

  it('sizes the biggest day at full width', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    const { container } = render(<Dashboard />);
    await screen.findByText('Rs 70,000');

    const fills = Array.from(container.querySelectorAll('.bar-fill')) as HTMLElement[];
    expect(fills.some((el) => el.style.width === '100%')).toBe(true);
  });

  it('draws a zero-width bar for an empty day rather than omitting it', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    const { container } = render(<Dashboard />);
    await screen.findByText('Rs 70,000');

    const fills = Array.from(container.querySelectorAll('.bar-fill')) as HTMLElement[];
    expect(fills.some((el) => el.style.width === '0%')).toBe(true);
  });

  it('lists monthly history', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect(await screen.findByText('2026-08')).toBeInTheDocument();
    expect(screen.getByText('2026-09')).toBeInTheDocument();
  });

  it('lets the owner change the history length', async () => {
    const getDashboard = vi.fn().mockResolvedValue(view);
    installMockApi({ getDashboard });
    render(<Dashboard />);
    await screen.findByText('Rs 70,000');

    await userEvent.selectOptions(screen.getByLabelText('History'), '24');

    await waitFor(() => {
      expect(getDashboard).toHaveBeenLastCalledWith({ historyMonths: 24 });
    });
  });

  it('copes with an all-zero month without dividing by zero', async () => {
    installMockApi({
      getDashboard: vi.fn().mockResolvedValue({
        ...view,
        dailyBreakdown: [{ date: '2026-09-01', total: 0 }],
        history: [{ month: '2026-09', total: 0, advance: 0, installment: 0 }],
      }),
    });
    const { container } = render(<Dashboard />);
    await screen.findByText('Rs 70,000');

    const fills = Array.from(container.querySelectorAll('.bar-fill')) as HTMLElement[];
    expect(fills.every((el) => el.style.width === '0%')).toBe(true);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/screens/Dashboard.test.tsx`
Expected: FAIL — cannot resolve `./Dashboard`.

- [ ] **Step 3: Write the bar component**

Create `src/renderer/components/BarRow.tsx`:

```tsx
import { Money } from './Money';

/** A CSS bar. No charting library — the app stays dependency-free. */
export function BarRow({
  label,
  value,
  max,
}: {
  label: string;
  value: number;
  max: number;
}): JSX.Element {
  // Guard the empty month: every value zero must not divide by zero.
  const width = max > 0 ? Math.round((value / max) * 100) : 0;

  return (
    <div className="bar-row">
      <span className="bar-label">{label}</span>
      <span className="bar-track">
        <span className="bar-fill" style={{ width: `${width}%` }} />
      </span>
      <span className="bar-value"><Money amount={value} /></span>
    </div>
  );
}
```

- [ ] **Step 4: Write the screen**

Create `src/renderer/screens/Dashboard.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { BarRow } from '../components/BarRow';
import { Field } from '../components/Field';
import type { DashboardView } from '../../main/services/dashboard';

export function Dashboard(): JSX.Element {
  const [view, setView] = useState<DashboardView | null>(null);
  const [historyMonths, setHistoryMonths] = useState(12);

  useEffect(() => {
    void api.getDashboard({ historyMonths }).then(setView);
  }, [historyMonths]);

  if (!view) return <p className="empty">Loading…</p>;

  const dayMax = Math.max(...view.dailyBreakdown.map((d) => d.total), 0);
  const monthMax = Math.max(...view.history.map((m) => m.total), 0);

  return (
    <>
      <h2>Dashboard</h2>

      <div className="panel">
        <div className="row">
          <div>
            <div className="field-label">Expected Profit</div>
            <strong className="figure"><Money amount={view.expectedProfit} /></strong>
            <div className="field-hint">across {view.activeSaleCount} active sales</div>
          </div>
          <div>
            <div className="field-label">Capital Tied Up</div>
            <strong className="figure"><Money amount={view.capitalTiedUp} /></strong>
            <div className="field-hint">Baqaya Raqam still owed</div>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="row">
          <div>
            <div className="field-label">Collected Today</div>
            <strong className="figure"><Money amount={view.today.total} /></strong>
            <div className="field-hint">
              Advances <Money amount={view.today.advance} /> · Installments{' '}
              <Money amount={view.today.installment} />
            </div>
          </div>
          <div>
            <div className="field-label">Collected This Month</div>
            <strong className="figure"><Money amount={view.month.total} /></strong>
            <div className="field-hint">
              Advances <Money amount={view.month.advance} /> · Installments{' '}
              <Money amount={view.month.installment} />
            </div>
          </div>
        </div>
      </div>

      <div className="panel">
        <h3>Collections Day by Day</h3>
        {view.dailyBreakdown.map((day) => (
          <BarRow key={day.date} label={day.date.slice(8)} value={day.total} max={dayMax} />
        ))}
      </div>

      <div className="panel">
        <h3>Monthly History</h3>
        <Field label="History">
          <select
            aria-label="History"
            value={historyMonths}
            onChange={(e) => setHistoryMonths(Number(e.target.value))}
          >
            <option value="6">6 months</option>
            <option value="12">12 months</option>
            <option value="24">24 months</option>
          </select>
        </Field>
        {view.history.map((month) => (
          <BarRow key={month.month} label={month.month} value={month.total} max={monthMax} />
        ))}
      </div>
    </>
  );
}
```

- [ ] **Step 5: Add the styles**

Append to `src/renderer/styles.css`:

```css
.figure { font-size: 22px; display: block; margin: 2px 0 3px; }

.bar-row { display: flex; align-items: center; gap: 10px; margin-bottom: 3px; font-size: 13px; }
.bar-label { width: 62px; color: var(--muted); font-variant-numeric: tabular-nums; }
.bar-track { flex: 1; height: 14px; background: var(--bg); border-radius: 3px; overflow: hidden; }
.bar-fill { display: block; height: 100%; background: var(--accent); }
.bar-value { width: 110px; text-align: right; font-variant-numeric: tabular-nums; }
```

- [ ] **Step 6: Make it the opening screen**

In `src/renderer/App.tsx`:

```tsx
import { Dashboard } from './screens/Dashboard';
```

Add `'dashboard'` to the `Screen` union, put it first in `NAV`, change the initial state to `useState<Screen>('dashboard')`, and add the branch:

```tsx
        {screen === 'dashboard' && <Dashboard />}
```

- [ ] **Step 7: Run the test to verify it passes**

Run: `npx vitest run src/renderer/screens/Dashboard.test.tsx`
Expected: PASS — 11 tests.

- [ ] **Step 8: Commit**

```bash
git add src/renderer/components/BarRow.tsx src/renderer/screens/Dashboard.tsx src/renderer/screens/Dashboard.test.tsx src/renderer/App.tsx src/renderer/styles.css
git commit -m "feat: financial dashboard with daily and monthly collection bars"
```

---

## Task 5: Print Contract from the Account screen

**Files:**
- Modify: `src/renderer/screens/Account.tsx`
- Test: `src/renderer/screens/Account.test.tsx` (extend)

**Interfaces:**
- Consumes: `api.printContract`.
- Produces: a **Print Contract** button on the account header.

- [ ] **Step 1: Write the failing test**

Append to `src/renderer/screens/Account.test.tsx`:

```tsx
describe('Account screen contract printing', () => {
  it('prints the contract for this sale', async () => {
    const printContract = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()), printContract });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getByRole('button', { name: 'Print Contract' }));

    await waitFor(() => expect(printContract).toHaveBeenCalledWith({ saleId: 1 }));
  });

  it('reports a printing failure without breaking the screen', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      printContract: vi.fn().mockRejectedValue(new Error('No printer found')),
    });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getByRole('button', { name: 'Print Contract' }));

    expect(await screen.findByText(/No printer found/)).toBeInTheDocument();
    expect(screen.getByText('Khata 1042')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/screens/Account.test.tsx`
Expected: FAIL — no `Print Contract` button.

- [ ] **Step 3: Add the button**

In `src/renderer/screens/Account.tsx`, add to the state:

```tsx
  const [printError, setPrintError] = useState<string | null>(null);
```

Add the handler beside `saveExtension`:

```tsx
  async function printContract(): Promise<void> {
    setPrintError(null);
    try {
      await api.printContract({ saleId });
    } catch (err) {
      setPrintError(err instanceof Error ? err.message : String(err));
    }
  }
```

Replace the heading line:

```tsx
      <h2>Khata {view.sale.khataNumber}</h2>
```

with:

```tsx
      <div className="header-row">
        <h2>Khata {view.sale.khataNumber}</h2>
        <button onClick={() => void printContract()}>Print Contract</button>
      </div>
      {printError && <p className="error">{printError}</p>}
```

Append to `src/renderer/styles.css`:

```css
.header-row { display: flex; align-items: center; justify-content: space-between; }
.header-row h2 { margin-bottom: 0; }
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/renderer/screens/Account.test.tsx`
Expected: PASS — 22 tests.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/screens/Account.tsx src/renderer/screens/Account.test.tsx src/renderer/styles.css
git commit -m "feat: print the sale contract from the account screen"
```

---

## Task 6: Phase 3 end-to-end walkthrough

**Files:**
- Create: `src/main/e2e/dashboard.e2e.test.ts`

**Interfaces:**
- Consumes: every service from Phases 1–3.

- [ ] **Step 1: Write the walkthrough**

Create `src/main/e2e/dashboard.e2e.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { insertPayment } from '../repositories/payments';
import { createPerson } from '../services/people';
import { addMotorcycleBatch } from '../services/stock';
import { createSale } from '../services/sales';
import { recordPayment } from '../services/payments';
import { getDashboard } from '../services/dashboard';
import { getDayActivity } from '../services/activity';

let db: Db;
let bikeIds: number[];
let customerId: number;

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
});

describe('the money view over a trading month', () => {
  it('tracks profit and capital as sales are made and settled', () => {
    // An empty showroom shows zeroes, not errors.
    let view = getDashboard(db, '2026-08-01');
    expect(view.expectedProfit).toBe(0);
    expect(view.capitalTiedUp).toBe(0);
    expect(view.activeSaleCount).toBe(0);

    // One installment sale: profit 35,000, baqaya 25,000.
    const { saleId } = createSale(
      db,
      {
        khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0], customerId,
        salePrice: 185000, advanceAmount: 160000, saleDate: '2026-08-05', method: 'cash',
        firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
      },
      '2026-08-05T10:00:00.000Z',
    );

    view = getDashboard(db, '2026-08-05');
    expect(view.expectedProfit).toBe(35000);
    expect(view.capitalTiedUp).toBe(25000);
    expect(view.activeSaleCount).toBe(1);
    expect(view.today.advance).toBe(160000);
    expect(view.today.total).toBe(160000);

    // A cash sale the same month adds income but no capital.
    createSale(
      db,
      {
        khataNumber: '1099', type: 'cash', motorcycleId: bikeIds[1], customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2026-08-20', method: 'bank',
      },
      '2026-08-20T14:00:00.000Z',
    );

    view = getDashboard(db, '2026-08-20');
    expect(view.capitalTiedUp).toBe(25000);
    expect(view.expectedProfit).toBe(35000);
    expect(view.month.total).toBe(345000);
    expect(view.month.advance).toBe(345000);

    // September: two installments come in.
    recordPayment(
      db, { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:00:00.000Z' }, '2026-09-05',
    );
    recordPayment(
      db, { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-18T11:00:00.000Z' }, '2026-09-18',
    );

    view = getDashboard(db, '2026-09-18');
    expect(view.capitalTiedUp).toBe(8000);
    expect(view.month.total).toBe(17000);
    expect(view.month.installment).toBe(17000);
    expect(view.month.advance).toBe(0);
    expect(view.today.total).toBe(8500);

    // The day-by-day breakdown covers all of September and marks both days.
    expect(view.dailyBreakdown).toHaveLength(30);
    expect(view.dailyBreakdown.find((d) => d.date === '2026-09-05')!.total).toBe(8500);
    expect(view.dailyBreakdown.find((d) => d.date === '2026-09-18')!.total).toBe(8500);
    expect(view.dailyBreakdown.find((d) => d.date === '2026-09-19')!.total).toBe(0);

    // History separates the two months.
    const august = view.history.find((m) => m.month === '2026-08')!;
    const september = view.history.find((m) => m.month === '2026-09')!;
    expect(august.total).toBe(345000);
    expect(september.total).toBe(17000);

    // Settling the last installment clears profit and capital together.
    recordPayment(
      db, { saleId, amount: 8000, method: 'cash', paidAt: '2026-10-05T11:00:00.000Z' }, '2026-10-05',
    );

    view = getDashboard(db, '2026-10-05');
    expect(view.capitalTiedUp).toBe(0);
    expect(view.expectedProfit).toBe(0);
    expect(view.activeSaleCount).toBe(0);
    // The money still shows as income in the month it arrived.
    expect(view.month.total).toBe(8000);
  });

  it('agrees with the daily activity view to the rupee', () => {
    const { saleId } = createSale(
      db,
      {
        khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0], customerId,
        salePrice: 185000, advanceAmount: 160000, saleDate: '2026-08-05', method: 'cash',
        firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
      },
      '2026-08-05T10:00:00.000Z',
    );
    recordPayment(
      db, { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:00:00.000Z' }, '2026-09-05',
    );
    recordPayment(
      db, { saleId, amount: 3000, method: 'bank', paidAt: '2026-09-05T17:00:00.000Z' }, '2026-09-05',
    );

    const dashboard = getDashboard(db, '2026-09-05');
    const day = getDayActivity(db, '2026-09-05');

    expect(dashboard.today.total).toBe(day.total);
    expect(dashboard.today.advance).toBe(day.advanceTotal);
    expect(dashboard.today.installment).toBe(day.installmentTotal);
  });

  it('keeps an imported opening balance out of the dashboard entirely', () => {
    const { saleId } = createSale(
      db,
      {
        khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0], customerId,
        salePrice: 185000, advanceAmount: 160000, saleDate: '2026-08-05', method: 'cash',
        firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
      },
      '2026-08-05T10:00:00.000Z',
    );

    insertPayment(db, {
      saleId,
      receiptNo: 'IMPORT-1',
      amount: 900000,
      paidAt: '2026-09-05T08:00:00.000Z',
      kind: 'opening_balance',
      method: 'other',
    });

    const view = getDashboard(db, '2026-09-05');
    expect(view.today.total).toBe(0);
    expect(view.month.total).toBe(0);
    expect(view.history.find((m) => m.month === '2026-09')!.total).toBe(0);
    // But the money did reduce what is owed.
    expect(view.capitalTiedUp).toBe(0);
  });
});
```

- [ ] **Step 2: Run the walkthrough**

Run: `npx vitest run src/main/e2e`
Expected: PASS — 8 tests across the three walkthroughs.

- [ ] **Step 3: Run the whole suite**

Run: `npx vitest run`
Expected: PASS — every Phase 1, 2 and 3 test.

- [ ] **Step 4: Verify by hand in the running app**

Run `npm run dev`, then:

1. The app opens on **Dashboard**. Expected Profit and Capital Tied Up match the active sales.
2. Record a payment. Return to Dashboard — Collected Today rises by that amount and the bar for today grows.
3. **Collections day by day** shows one bar per day of the month, including empty days.
4. Change **History** to 24 months. The list lengthens and past months keep their totals.
5. Open an account and click **Print Contract**. The A4 preview shows the motorcycle, both parties, the CNIC image where one exists, Baqaya Raqam, and the full schedule.
6. Open an account whose customer has no CNIC image. The contract still prints, with "No CNIC image on file" in its place.
7. Cross-check: **Daily Activity** for today shows the same total as the Dashboard's Collected Today.

- [ ] **Step 5: Commit**

```bash
git add src/main/e2e/dashboard.e2e.test.ts
git commit -m "feat: end-to-end walkthrough for the dashboard over a trading month"
```

---

## Phase 3 done

The owner can now see expected profit, capital tied up, what came in today and this month, a day-by-day breakdown, and monthly history going back as far as the records do — every figure recomputed from the ledger, so none of it can drift. Contracts print on A4 with the CNIC images embedded.

Remaining: backup, restore, and importing the showroom's existing records (Phase 4). **There is still no backup, so a Phase 3 build must not hold real showroom data.**
