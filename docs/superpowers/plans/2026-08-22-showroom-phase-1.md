# Motorcycle Showroom Management System — Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the working spine of the showroom system — stock, people, all three sale types, generated installment schedules, payment recording with allocation, the account view, universal search, and printed receipts.

**Architecture:** An offline Electron desktop app for a single Windows PC. The renderer (React) holds no business logic and issues no SQL; it calls the main process over a typed IPC bridge. Inside main, every business rule lives in `domain/` as pure functions with no I/O, `repositories/` are the only callers of `db/`, and `db/` is the only module containing SQL. Account status is never stored — it is derived at read time from schedule rows, payments and allocations.

**Tech Stack:** Electron, React 18, TypeScript, Vite, `better-sqlite3`, zod, sharp (image normalisation), Vitest, `@testing-library/react`, electron-builder.

**Spec:** `docs/superpowers/specs/2026-08-22-motorcycle-showroom-management-design.md`

## Global Constraints

Every task's requirements implicitly include this section.

- **Money is integer rupees.** No decimal or floating-point columns, values or arithmetic anywhere. Use `Math.floor` / `Math.round` deliberately, never implicit coercion.
- **Dates are `YYYY-MM-DD` text. Timestamps are ISO 8601.** `paid_at` carries both date and time.
- **`domain/` is pure.** No database access, no file access, no `Date.now()`, no `new Date()` without an argument. The current date is always passed in as an `IsoDate` argument.
- **`repositories/` are the only callers of `db/`. `db/` is the only module containing SQL.** Services never write SQL; the renderer never sees it.
- **Every write is one all-or-nothing SQLite transaction** — a payment, its allocations, its receipt number and its search index rows either all commit or none do.
- **Uniqueness is a database constraint**, not a UI check, on: `khata_number`, `engine_no`, `chassis_no`, `receipt_no`.
- **Exactly four installment statuses:** `paid` · `partial` · `due` · `overdue`. No others appear anywhere.
- **Payment `kind`:** `advance` · `installment` · `opening_balance`. **Payment `method`:** `cash` · `bank` · `other`.
- **UI is English, left-to-right.** These Urdu domain terms appear verbatim in the interface: **Khata Number**, **Baqaya Raqam**, **Muddat Plan**.
- **Defaulter threshold defaults to `2`**, held in Settings.
- **Vitest is the test runner.** Tests are co-located as `*.test.ts` beside the file they cover.
- **Node 20 LTS or later.**

---

## File Structure

```
package.json · tsconfig.json · vite.config.ts · vitest.config.ts · electron-builder.yml

src/main/
  index.ts                    app bootstrap, BrowserWindow, lifecycle
  logger.ts                   rotating log file in app-data
  preload.ts                  contextBridge surface
  db/
    connection.ts             open database, pragmas, app-data paths
    migrations/index.ts       versioned migration runner
    migrations/001_initial.ts schema
  domain/
    types.ts                  shared domain types and unions
    money.ts                  integer-rupee helpers
    dates.ts                  ISO dates, month arithmetic with clamping
    schedule.ts               generateScheduleByAmount / ByCount
    allocation.ts             allocatePayment
    account.ts                deriveAccount — status, missed count, outstanding
  repositories/
    people.ts · motorcycles.ts · sales.ts · installments.ts
    payments.ts · settings.ts · searchIndex.ts
  services/
    people.ts · stock.ts · sales.ts · payments.ts · search.ts · settings.ts
  files/images.ts             normalise and store CNIC front images
  printing/receipt.ts         render + print payment receipt
  ipc/schemas.ts              zod payload schemas
  ipc/index.ts                channel registration

src/renderer/
  main.tsx · App.tsx · ipc.ts (typed client)
  components/  Money.tsx · StatusPill.tsx · ImageDrop.tsx
  screens/     Stock.tsx · NewSale.tsx · Account.tsx
               RecordPayment.tsx · Search.tsx · Settings.tsx
```

Each domain file holds one rule family and is tested exhaustively without a database. Repositories map one aggregate each. Services own transactions. Screens are thin.

---

## Task 1: Project scaffold and money primitives

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/main/domain/money.ts`
- Test: `src/main/domain/money.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `toRupees(value: unknown): number`, `formatRupees(n: number): string`, `sumRupees(ns: number[]): number` from `src/main/domain/money.ts`.

- [ ] **Step 1: Initialise the project**

```bash
cd D:/Danyal_Bacha
npm init -y
npm install --save-dev typescript vitest @types/node
npx tsc --init --target ES2022 --module ESNext --moduleResolution bundler --strict --skipLibCheck --outDir dist
```

- [ ] **Step 2: Add the Vitest config**

Create `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
```

Add to `package.json` scripts:

```json
"scripts": {
  "test": "vitest run",
  "test:watch": "vitest"
}
```

- [ ] **Step 3: Write the failing test**

Create `src/main/domain/money.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { toRupees, formatRupees, sumRupees } from './money';

describe('toRupees', () => {
  it('accepts a whole number', () => {
    expect(toRupees(8500)).toBe(8500);
  });

  it('accepts a numeric string', () => {
    expect(toRupees('8500')).toBe(8500);
  });

  it('strips comma separators typed by staff', () => {
    expect(toRupees('145,000')).toBe(145000);
  });

  it('rejects a fractional value rather than silently rounding', () => {
    expect(() => toRupees(8500.5)).toThrow('must be a whole number of rupees');
  });

  it('rejects a negative value', () => {
    expect(() => toRupees(-1)).toThrow('cannot be negative');
  });

  it('rejects text that is not a number', () => {
    expect(() => toRupees('abc')).toThrow('is not a number');
  });
});

describe('formatRupees', () => {
  it('groups thousands', () => {
    expect(formatRupees(145000)).toBe('145,000');
  });

  it('leaves small numbers alone', () => {
    expect(formatRupees(500)).toBe('500');
  });

  it('formats zero', () => {
    expect(formatRupees(0)).toBe('0');
  });
});

describe('sumRupees', () => {
  it('adds a list', () => {
    expect(sumRupees([8500, 8500, 5500])).toBe(22500);
  });

  it('returns zero for an empty list', () => {
    expect(sumRupees([])).toBe(0);
  });
});
```

- [ ] **Step 4: Run the test to verify it fails**

Run: `npx vitest run src/main/domain/money.test.ts`
Expected: FAIL — cannot resolve `./money`.

- [ ] **Step 5: Write the minimal implementation**

Create `src/main/domain/money.ts`:

```ts
/**
 * Money is integer rupees everywhere in this system. No floats, no decimals.
 * Balances must reconcile exactly against a paper ledger.
 */

export function toRupees(value: unknown): number {
  const raw = typeof value === 'string' ? value.replace(/,/g, '').trim() : value;
  const n = Number(raw);

  if (raw === '' || raw === null || raw === undefined || Number.isNaN(n)) {
    throw new Error(`Amount "${String(value)}" is not a number`);
  }
  if (!Number.isInteger(n)) {
    throw new Error(`Amount ${n} must be a whole number of rupees`);
  }
  if (n < 0) {
    throw new Error(`Amount ${n} cannot be negative`);
  }
  return n;
}

export function formatRupees(n: number): string {
  return n.toLocaleString('en-PK');
}

export function sumRupees(ns: number[]): number {
  return ns.reduce((total, n) => total + n, 0);
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npx vitest run src/main/domain/money.test.ts`
Expected: PASS — 11 tests.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json tsconfig.json vitest.config.ts src/main/domain/money.ts src/main/domain/money.test.ts
git commit -m "feat: project scaffold and integer-rupee money primitives"
```

---

## Task 2: Date primitives with month-end clamping

**Files:**
- Create: `src/main/domain/types.ts`, `src/main/domain/dates.ts`
- Test: `src/main/domain/dates.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: type `IsoDate = string` and `IsoTimestamp = string` from `src/main/domain/types.ts`; `parseIsoDate(d: IsoDate): {y:number;m:number;d:number}`, `formatIsoDate(y:number,m:number,d:number): IsoDate`, `daysInMonth(y:number,m:number): number`, `addMonthsClamped(from: IsoDate, months: number): IsoDate`, `monthlyDueDates(first: IsoDate, count: number): IsoDate[]`, `isOnOrBefore(a: IsoDate, b: IsoDate): boolean` from `src/main/domain/dates.ts`.

- [ ] **Step 1: Write the failing test**

Create `src/main/domain/dates.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/domain/dates.test.ts`
Expected: FAIL — cannot resolve `./dates`.

- [ ] **Step 3: Write the domain types**

Create `src/main/domain/types.ts`:

```ts
/** A calendar date, always `YYYY-MM-DD`. */
export type IsoDate = string;

/** A point in time, always ISO 8601, e.g. `2026-08-22T18:40:12.000Z`. */
export type IsoTimestamp = string;

export type SaleType = 'cash' | 'installment' | 'muddat';
export type PaymentKind = 'advance' | 'installment' | 'opening_balance';
export type PaymentMethod = 'cash' | 'bank' | 'other';
export type InstallmentStatus = 'paid' | 'partial' | 'due' | 'overdue';
export type StockStatus = 'available' | 'sold';
export type ChitStatus = 'pending' | 'received';
```

- [ ] **Step 4: Write the minimal implementation**

Create `src/main/domain/dates.ts`:

```ts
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
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx vitest run src/main/domain/dates.test.ts`
Expected: PASS — 18 tests.

- [ ] **Step 6: Commit**

```bash
git add src/main/domain/types.ts src/main/domain/dates.ts src/main/domain/dates.test.ts
git commit -m "feat: ISO date helpers with month-end clamping"
```

---

## Task 3: Schedule generation

**Files:**
- Create: `src/main/domain/schedule.ts`
- Test: `src/main/domain/schedule.test.ts`

**Interfaces:**
- Consumes: `IsoDate` from `domain/types`; `monthlyDueDates` from `domain/dates`.
- Produces: `interface ScheduleRow { number: number; dueDate: IsoDate; amount: number }`, `generateScheduleByAmount(baqaya: number, installmentAmount: number, firstDueDate: IsoDate): ScheduleRow[]`, `generateScheduleByCount(baqaya: number, count: number, firstDueDate: IsoDate): ScheduleRow[]` from `src/main/domain/schedule.ts`.

- [ ] **Step 1: Write the failing test**

Create `src/main/domain/schedule.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/domain/schedule.test.ts`
Expected: FAIL — cannot resolve `./schedule`.

- [ ] **Step 3: Write the minimal implementation**

Create `src/main/domain/schedule.ts`:

```ts
import type { IsoDate } from './types';
import { monthlyDueDates } from './dates';

export interface ScheduleRow {
  number: number;
  dueDate: IsoDate;
  amount: number;
}

function assertBaqaya(baqaya: number): void {
  if (!Number.isInteger(baqaya) || baqaya < 1) {
    throw new Error('Baqaya Raqam must be at least 1 rupee');
  }
}

function withDates(amounts: number[], firstDueDate: IsoDate): ScheduleRow[] {
  const dates = monthlyDueDates(firstDueDate, amounts.length);
  return amounts.map((amount, i) => ({
    number: i + 1,
    dueDate: dates[i],
    amount,
  }));
}

/**
 * Seventeen rows of 8,500 plus a final row of 5,500 for a baqaya of 145,000.
 * The showroom agrees a monthly figure; the remainder lands at the end.
 */
export function generateScheduleByAmount(
  baqaya: number,
  installmentAmount: number,
  firstDueDate: IsoDate,
): ScheduleRow[] {
  assertBaqaya(baqaya);
  if (!Number.isInteger(installmentAmount) || installmentAmount < 1) {
    throw new Error('Installment amount must be at least 1 rupee');
  }

  const whole = Math.floor(baqaya / installmentAmount);
  const remainder = baqaya - whole * installmentAmount;

  const amounts = Array<number>(whole).fill(installmentAmount);
  if (remainder > 0) {
    amounts.push(remainder);
  }
  return withDates(amounts, firstDueDate);
}

/**
 * `floor`, not `ceil`: with `ceil` the first n-1 rows can exceed the baqaya and
 * the final row goes negative. With `floor` the final row absorbs the
 * difference and is never smaller than the others.
 */
export function generateScheduleByCount(
  baqaya: number,
  count: number,
  firstDueDate: IsoDate,
): ScheduleRow[] {
  assertBaqaya(baqaya);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error('Installment count must be at least 1');
  }
  if (count > baqaya) {
    throw new Error(`Cannot split ${baqaya} rupees into ${count} installments`);
  }

  const base = Math.floor(baqaya / count);
  const amounts = Array<number>(count - 1).fill(base);
  amounts.push(baqaya - base * (count - 1));
  return withDates(amounts, firstDueDate);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/domain/schedule.test.ts`
Expected: PASS — 13 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/domain/schedule.ts src/main/domain/schedule.test.ts
git commit -m "feat: installment schedule generation by amount and by count"
```

---

## Task 4: Payment allocation

**Files:**
- Create: `src/main/domain/allocation.ts`
- Test: `src/main/domain/allocation.test.ts`

**Interfaces:**
- Consumes: nothing beyond plain numbers.
- Produces: `interface AllocationTarget { installmentId: number; amount: number; alreadyAllocated: number }`, `interface AllocationDraft { installmentId: number | null; amount: number }`, `allocatePayment(paymentAmount: number, targets: AllocationTarget[]): AllocationDraft[]` from `src/main/domain/allocation.ts`.

`targets` must arrive sorted by installment number, oldest first. A draft with `installmentId: null` is unapplied credit on the sale.

- [ ] **Step 1: Write the failing test**

Create `src/main/domain/allocation.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { allocatePayment, type AllocationTarget } from './allocation';

/** #7 is 5,500 short; #8 and #9 untouched. */
const targets: AllocationTarget[] = [
  { installmentId: 7, amount: 8500, alreadyAllocated: 3000 },
  { installmentId: 8, amount: 8500, alreadyAllocated: 0 },
  { installmentId: 9, amount: 8500, alreadyAllocated: 0 },
];

describe('allocatePayment', () => {
  it('fills the oldest unpaid installment first, then spills forward', () => {
    expect(allocatePayment(20000, targets)).toEqual([
      { installmentId: 7, amount: 5500 },
      { installmentId: 8, amount: 8500 },
      { installmentId: 9, amount: 6000 },
    ]);
  });

  it('allocates the whole payment', () => {
    const drafts = allocatePayment(20000, targets);
    const total = drafts.reduce((sum, d) => sum + d.amount, 0);
    expect(total).toBe(20000);
  });

  it('stops when the payment runs out mid-installment', () => {
    expect(allocatePayment(2000, targets)).toEqual([
      { installmentId: 7, amount: 2000 },
    ]);
  });

  it('exactly clears one installment without touching the next', () => {
    expect(allocatePayment(5500, targets)).toEqual([
      { installmentId: 7, amount: 5500 },
    ]);
  });

  it('skips installments that are already fully paid', () => {
    const withPaid: AllocationTarget[] = [
      { installmentId: 5, amount: 8500, alreadyAllocated: 8500 },
      { installmentId: 6, amount: 8500, alreadyAllocated: 0 },
    ];
    expect(allocatePayment(3000, withPaid)).toEqual([
      { installmentId: 6, amount: 3000 },
    ]);
  });

  it('records the surplus as unapplied credit once every installment is covered', () => {
    const drafts = allocatePayment(30000, targets);
    expect(drafts).toEqual([
      { installmentId: 7, amount: 5500 },
      { installmentId: 8, amount: 8500 },
      { installmentId: 9, amount: 8500 },
      { installmentId: null, amount: 7500 },
    ]);
  });

  it('treats a payment on a fully settled schedule as pure credit', () => {
    const settled: AllocationTarget[] = [
      { installmentId: 1, amount: 8500, alreadyAllocated: 8500 },
    ];
    expect(allocatePayment(1000, settled)).toEqual([
      { installmentId: null, amount: 1000 },
    ]);
  });

  it('treats a cash sale with no schedule as pure credit', () => {
    expect(allocatePayment(1000, [])).toEqual([
      { installmentId: null, amount: 1000 },
    ]);
  });

  it('rejects a zero payment', () => {
    expect(() => allocatePayment(0, targets)).toThrow(
      'Payment must be at least 1 rupee',
    );
  });

  it('rejects a fractional payment', () => {
    expect(() => allocatePayment(100.5, targets)).toThrow(
      'Payment must be at least 1 rupee',
    );
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/domain/allocation.test.ts`
Expected: FAIL — cannot resolve `./allocation`.

- [ ] **Step 3: Write the minimal implementation**

Create `src/main/domain/allocation.ts`:

```ts
export interface AllocationTarget {
  installmentId: number;
  amount: number;
  alreadyAllocated: number;
}

export interface AllocationDraft {
  /** `null` means unapplied credit on the sale. */
  installmentId: number | null;
  amount: number;
}

/**
 * Oldest unpaid installment first, spilling forward. `targets` must arrive
 * sorted by installment number. Anything left after the final installment
 * becomes unapplied credit.
 */
export function allocatePayment(
  paymentAmount: number,
  targets: AllocationTarget[],
): AllocationDraft[] {
  if (!Number.isInteger(paymentAmount) || paymentAmount < 1) {
    throw new Error('Payment must be at least 1 rupee');
  }

  const drafts: AllocationDraft[] = [];
  let remaining = paymentAmount;

  for (const target of targets) {
    if (remaining === 0) break;

    const shortfall = target.amount - target.alreadyAllocated;
    if (shortfall <= 0) continue;

    const applied = Math.min(shortfall, remaining);
    drafts.push({ installmentId: target.installmentId, amount: applied });
    remaining -= applied;
  }

  if (remaining > 0) {
    drafts.push({ installmentId: null, amount: remaining });
  }
  return drafts;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/domain/allocation.test.ts`
Expected: PASS — 10 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/domain/allocation.ts src/main/domain/allocation.test.ts
git commit -m "feat: oldest-unpaid-first payment allocation"
```

---

## Task 5: Account derivation — status, missed count, outstanding

**Files:**
- Create: `src/main/domain/account.ts`
- Test: `src/main/domain/account.test.ts`

**Interfaces:**
- Consumes: `IsoDate`, `InstallmentStatus` from `domain/types`; `isOnOrBefore` from `domain/dates`; `sumRupees` from `domain/money`.
- Produces, from `src/main/domain/account.ts`:

```ts
interface InstallmentInput { id: number; number: number; dueDate: IsoDate; amount: number }
interface DeriveAccountInput {
  installments: InstallmentInput[];
  allocatedByInstallmentId: Record<number, number>;
  unappliedCredit: number;
  extensionsByInstallmentId: Record<number, IsoDate>;
  today: IsoDate;
  defaulterThreshold: number;
}
interface InstallmentView {
  id: number; number: number; dueDate: IsoDate; effectiveDueDate: IsoDate;
  amount: number; allocated: number; shortfall: number; status: InstallmentStatus;
  isExtended: boolean;
}
interface AccountSummary {
  installments: InstallmentView[]; scheduleTotal: number; totalAllocated: number;
  outstanding: number; unappliedCredit: number; missedCount: number;
  isDefaulter: boolean; isComplete: boolean;
  nextDue: InstallmentView | null;
}
deriveAccount(input: DeriveAccountInput): AccountSummary
```

- [ ] **Step 1: Write the failing test**

Create `src/main/domain/account.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { deriveAccount, type DeriveAccountInput } from './account';

const schedule = [
  { id: 5, number: 5, dueDate: '2026-04-05', amount: 8500 },
  { id: 6, number: 6, dueDate: '2026-05-05', amount: 8500 },
  { id: 7, number: 7, dueDate: '2026-06-05', amount: 8500 },
  { id: 8, number: 8, dueDate: '2026-07-05', amount: 8500 },
  { id: 9, number: 9, dueDate: '2026-09-05', amount: 8500 },
];

function input(overrides: Partial<DeriveAccountInput> = {}): DeriveAccountInput {
  return {
    installments: schedule,
    allocatedByInstallmentId: { 5: 8500, 6: 8500, 7: 3000 },
    unappliedCredit: 0,
    extensionsByInstallmentId: {},
    today: '2026-08-22',
    defaulterThreshold: 2,
    ...overrides,
  };
}

describe('deriveAccount statuses', () => {
  it('marks a fully allocated installment Paid', () => {
    const account = deriveAccount(input());
    expect(account.installments[0].status).toBe('paid');
  });

  it('marks a partly paid installment past its date Overdue, not Partial', () => {
    const account = deriveAccount(input());
    const seven = account.installments.find((i) => i.number === 7)!;
    expect(seven.status).toBe('overdue');
    expect(seven.shortfall).toBe(5500);
  });

  it('marks an untouched installment past its date Overdue', () => {
    const account = deriveAccount(input());
    expect(account.installments.find((i) => i.number === 8)!.status).toBe('overdue');
  });

  it('marks an untouched future installment Due', () => {
    const account = deriveAccount(input());
    expect(account.installments.find((i) => i.number === 9)!.status).toBe('due');
  });

  it('marks a partly paid future installment Partial', () => {
    const account = deriveAccount(
      input({ allocatedByInstallmentId: { 5: 8500, 6: 8500, 7: 8500, 8: 8500, 9: 2000 } }),
    );
    expect(account.installments.find((i) => i.number === 9)!.status).toBe('partial');
  });

  it('treats an installment due exactly today as not yet overdue', () => {
    const account = deriveAccount(
      input({ today: '2026-09-05', allocatedByInstallmentId: { 5: 8500, 6: 8500, 7: 8500, 8: 8500 } }),
    );
    expect(account.installments.find((i) => i.number === 9)!.status).toBe('due');
  });
});

describe('deriveAccount defaulters', () => {
  it('counts overdue installments, not overdue months', () => {
    expect(deriveAccount(input()).missedCount).toBe(2);
  });

  it('flags a defaulter at the threshold', () => {
    expect(deriveAccount(input()).isDefaulter).toBe(true);
  });

  it('does not flag a defaulter below the threshold', () => {
    expect(deriveAccount(input({ defaulterThreshold: 3 })).isDefaulter).toBe(false);
  });

  it('respects an extension that moves an installment into the future', () => {
    const account = deriveAccount(
      input({ extensionsByInstallmentId: { 8: '2026-09-20' } }),
    );
    const eight = account.installments.find((i) => i.number === 8)!;
    expect(eight.effectiveDueDate).toBe('2026-09-20');
    expect(eight.status).toBe('due');
    expect(eight.isExtended).toBe(true);
    expect(account.missedCount).toBe(1);
  });

  it('still counts an extension whose new date has also passed', () => {
    const account = deriveAccount(
      input({ extensionsByInstallmentId: { 8: '2026-08-01' } }),
    );
    expect(account.installments.find((i) => i.number === 8)!.status).toBe('overdue');
    expect(account.missedCount).toBe(2);
  });
});

describe('deriveAccount balances', () => {
  it('sums the schedule', () => {
    expect(deriveAccount(input()).scheduleTotal).toBe(42500);
  });

  it('reports what is still outstanding', () => {
    expect(deriveAccount(input()).outstanding).toBe(22500);
  });

  it('reports the next installment awaiting money', () => {
    expect(deriveAccount(input()).nextDue!.number).toBe(7);
  });

  it('is not complete while money is outstanding', () => {
    expect(deriveAccount(input()).isComplete).toBe(false);
  });

  it('is complete when every installment is covered', () => {
    const account = deriveAccount(
      input({
        allocatedByInstallmentId: { 5: 8500, 6: 8500, 7: 8500, 8: 8500, 9: 8500 },
      }),
    );
    expect(account.isComplete).toBe(true);
    expect(account.outstanding).toBe(0);
    expect(account.missedCount).toBe(0);
    expect(account.nextDue).toBeNull();
  });

  it('treats a cash sale with no schedule as complete', () => {
    const account = deriveAccount(
      input({ installments: [], allocatedByInstallmentId: {} }),
    );
    expect(account.isComplete).toBe(true);
    expect(account.outstanding).toBe(0);
  });

  it('carries unapplied credit through untouched', () => {
    expect(deriveAccount(input({ unappliedCredit: 7500 })).unappliedCredit).toBe(7500);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/domain/account.test.ts`
Expected: FAIL — cannot resolve `./account`.

- [ ] **Step 3: Write the minimal implementation**

Create `src/main/domain/account.ts`:

```ts
import type { IsoDate, InstallmentStatus } from './types';
import { isOnOrBefore } from './dates';
import { sumRupees } from './money';

export interface InstallmentInput {
  id: number;
  number: number;
  dueDate: IsoDate;
  amount: number;
}

export interface DeriveAccountInput {
  installments: InstallmentInput[];
  allocatedByInstallmentId: Record<number, number>;
  unappliedCredit: number;
  extensionsByInstallmentId: Record<number, IsoDate>;
  today: IsoDate;
  defaulterThreshold: number;
}

export interface InstallmentView {
  id: number;
  number: number;
  dueDate: IsoDate;
  effectiveDueDate: IsoDate;
  amount: number;
  allocated: number;
  shortfall: number;
  status: InstallmentStatus;
  isExtended: boolean;
}

export interface AccountSummary {
  installments: InstallmentView[];
  scheduleTotal: number;
  totalAllocated: number;
  outstanding: number;
  unappliedCredit: number;
  missedCount: number;
  isDefaulter: boolean;
  isComplete: boolean;
  nextDue: InstallmentView | null;
}

function statusOf(
  amount: number,
  allocated: number,
  effectiveDueDate: IsoDate,
  today: IsoDate,
): InstallmentStatus {
  if (allocated >= amount) return 'paid';

  const datePassed = !isOnOrBefore(today, effectiveDueDate);
  if (datePassed) return 'overdue';

  return allocated > 0 ? 'partial' : 'due';
}

/**
 * Nothing here is stored. Status, missed count and outstanding balance are
 * recomputed from schedule rows, allocations and today's date on every read,
 * so they can never go stale while the app sits closed.
 */
export function deriveAccount(input: DeriveAccountInput): AccountSummary {
  const {
    installments,
    allocatedByInstallmentId,
    unappliedCredit,
    extensionsByInstallmentId,
    today,
    defaulterThreshold,
  } = input;

  const views: InstallmentView[] = installments.map((row) => {
    const allocated = allocatedByInstallmentId[row.id] ?? 0;
    const extension = extensionsByInstallmentId[row.id];
    const effectiveDueDate = extension ?? row.dueDate;

    return {
      id: row.id,
      number: row.number,
      dueDate: row.dueDate,
      effectiveDueDate,
      amount: row.amount,
      allocated,
      shortfall: Math.max(0, row.amount - allocated),
      status: statusOf(row.amount, allocated, effectiveDueDate, today),
      isExtended: extension !== undefined,
    };
  });

  const scheduleTotal = sumRupees(views.map((v) => v.amount));
  const totalAllocated = sumRupees(views.map((v) => Math.min(v.allocated, v.amount)));
  const outstanding = sumRupees(views.map((v) => v.shortfall));
  const missedCount = views.filter((v) => v.status === 'overdue').length;

  return {
    installments: views,
    scheduleTotal,
    totalAllocated,
    outstanding,
    unappliedCredit,
    missedCount,
    isDefaulter: missedCount >= defaulterThreshold,
    isComplete: outstanding === 0,
    nextDue: views.find((v) => v.status !== 'paid') ?? null,
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/domain/account.test.ts`
Expected: PASS — 18 tests.

- [ ] **Step 5: Run the whole domain suite**

Run: `npx vitest run src/main/domain`
Expected: PASS — 70 tests across five files. This is the part of the system worth proving; everything after it is plumbing.

- [ ] **Step 6: Commit**

```bash
git add src/main/domain/account.ts src/main/domain/account.test.ts
git commit -m "feat: derive account status, missed count and outstanding balance"
```

---

## Task 6: Database connection, schema and migration runner

**Files:**
- Create: `src/main/db/connection.ts`, `src/main/db/migrations/001_initial.ts`, `src/main/db/migrations/index.ts`
- Test: `src/main/db/migrations/index.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `type Db = Database.Database`, `openDatabase(file: string): Db`, `openInMemoryDatabase(): Db` from `src/main/db/connection.ts`; `runMigrations(db: Db): number`, `CURRENT_VERSION: number` from `src/main/db/migrations/index.ts`.

- [ ] **Step 1: Install the database driver**

```bash
npm install better-sqlite3
npm install --save-dev @types/better-sqlite3
```

- [ ] **Step 2: Write the failing test**

Create `src/main/db/migrations/index.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { openInMemoryDatabase } from '../connection';
import { runMigrations, CURRENT_VERSION } from './index';

function migrated() {
  const db = openInMemoryDatabase();
  runMigrations(db);
  return db;
}

function tableNames(db: ReturnType<typeof openInMemoryDatabase>): string[] {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((r: { name: string }) => r.name);
}

describe('runMigrations', () => {
  it('creates every table the system needs', () => {
    expect(tableNames(migrated())).toEqual([
      'allocations',
      'installments',
      'motorcycles',
      'payments',
      'people',
      'sales',
      'search_index',
      'settings',
      'sqlite_sequence',
    ]);
  });

  it('records the schema version', () => {
    const db = migrated();
    const { user_version: version } = db.pragma('user_version', { simple: false })[0];
    expect(version).toBe(CURRENT_VERSION);
  });

  it('is safe to run twice', () => {
    const db = openInMemoryDatabase();
    expect(runMigrations(db)).toBe(CURRENT_VERSION);
    expect(runMigrations(db)).toBe(CURRENT_VERSION);
    expect(tableNames(db)).toContain('sales');
  });

  it('enforces unique engine numbers', () => {
    const db = migrated();
    const insert = db.prepare(
      `INSERT INTO motorcycles (company, model, colour, engine_no, chassis_no,
        cost_price, sale_price, acquired_on, created_at)
       VALUES ('Honda','CD70','Red',?,?,150000,185000,'2026-08-01','2026-08-01T10:00:00.000Z')`,
    );
    insert.run('ENG-1', 'CHS-1');
    expect(() => insert.run('ENG-1', 'CHS-2')).toThrow(/UNIQUE constraint failed/);
  });

  it('enforces unique khata numbers', () => {
    const db = migrated();
    db.prepare(
      `INSERT INTO people (name, created_at) VALUES ('Ali Raza','2026-08-01T10:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO motorcycles (company, model, colour, engine_no, chassis_no,
        cost_price, sale_price, acquired_on, created_at)
       VALUES ('Honda','CD70','Red','ENG-1','CHS-1',150000,185000,'2026-08-01','2026-08-01T10:00:00.000Z')`,
    ).run();

    const insert = db.prepare(
      `INSERT INTO sales (khata_number, type, motorcycle_id, customer_id,
        sale_price, advance_amount, opening_baqaya, sale_date, created_at)
       VALUES (?, 'cash', 1, 1, 185000, 185000, 0, '2026-08-01','2026-08-01T10:00:00.000Z')`,
    );
    insert.run('1042');
    expect(() => insert.run('1042')).toThrow(/UNIQUE constraint failed/);
  });

  it('rejects a payment kind outside the three allowed values', () => {
    const db = migrated();
    expect(() =>
      db
        .prepare(
          `INSERT INTO payments (sale_id, receipt_no, amount, paid_at, kind, method)
           VALUES (1, 'R-1', 8500, '2026-08-01T10:00:00.000Z', 'refund', 'cash')`,
        )
        .run(),
    ).toThrow(/CHECK constraint failed/);
  });

  it('turns on foreign key enforcement', () => {
    const db = migrated();
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npx vitest run src/main/db`
Expected: FAIL — cannot resolve `../connection`.

- [ ] **Step 4: Write the connection module**

Create `src/main/db/connection.ts`:

```ts
import Database from 'better-sqlite3';

export type Db = Database.Database;

function applyPragmas(db: Db): void {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
}

export function openDatabase(file: string): Db {
  const db = new Database(file);
  applyPragmas(db);
  return db;
}

/** Used by every repository and service test. */
export function openInMemoryDatabase(): Db {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  return db;
}
```

- [ ] **Step 5: Write the initial schema**

Create `src/main/db/migrations/001_initial.ts`:

```ts
export const up = `
CREATE TABLE people (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL,
  phone           TEXT,
  address         TEXT,
  cnic            TEXT,
  cnic_front_path TEXT,
  notes           TEXT,
  created_at      TEXT NOT NULL
);

CREATE TABLE motorcycles (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  company      TEXT NOT NULL,
  model        TEXT NOT NULL,
  colour       TEXT,
  engine_no    TEXT NOT NULL UNIQUE,
  chassis_no   TEXT NOT NULL UNIQUE,
  cost_price   INTEGER NOT NULL,
  sale_price   INTEGER NOT NULL,
  stock_status TEXT NOT NULL DEFAULT 'available'
               CHECK (stock_status IN ('available','sold')),
  chit_status  TEXT NOT NULL DEFAULT 'pending'
               CHECK (chit_status IN ('pending','received')),
  acquired_on  TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE TABLE sales (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  khata_number   TEXT NOT NULL UNIQUE,
  type           TEXT NOT NULL CHECK (type IN ('cash','installment','muddat')),
  motorcycle_id  INTEGER NOT NULL REFERENCES motorcycles(id),
  customer_id    INTEGER NOT NULL REFERENCES people(id),
  guarantor_id   INTEGER REFERENCES people(id),
  sale_price     INTEGER NOT NULL,
  advance_amount INTEGER NOT NULL DEFAULT 0,
  opening_baqaya INTEGER NOT NULL DEFAULT 0,
  sale_date      TEXT NOT NULL,
  due_day        INTEGER,
  notes          TEXT,
  created_at     TEXT NOT NULL
);

CREATE TABLE installments (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id  INTEGER NOT NULL REFERENCES sales(id),
  number   INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  amount   INTEGER NOT NULL,
  UNIQUE (sale_id, number)
);

CREATE TABLE payments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id    INTEGER NOT NULL REFERENCES sales(id),
  receipt_no TEXT NOT NULL UNIQUE,
  amount     INTEGER NOT NULL,
  paid_at    TEXT NOT NULL,
  kind       TEXT NOT NULL
             CHECK (kind IN ('advance','installment','opening_balance')),
  method     TEXT NOT NULL CHECK (method IN ('cash','bank','other')),
  notes      TEXT
);

CREATE TABLE allocations (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id     INTEGER NOT NULL REFERENCES payments(id),
  installment_id INTEGER REFERENCES installments(id),
  amount         INTEGER NOT NULL
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE search_index (
  entity    TEXT NOT NULL CHECK (entity IN ('person','motorcycle','sale','payment')),
  entity_id INTEGER NOT NULL,
  sale_id   INTEGER,
  term      TEXT NOT NULL,
  label     TEXT NOT NULL
);

CREATE INDEX idx_installments_sale   ON installments (sale_id);
CREATE INDEX idx_payments_sale       ON payments (sale_id);
CREATE INDEX idx_payments_paid_at    ON payments (paid_at);
CREATE INDEX idx_allocations_payment ON allocations (payment_id);
CREATE INDEX idx_allocations_inst    ON allocations (installment_id);
CREATE INDEX idx_search_term         ON search_index (term);
CREATE INDEX idx_motorcycles_stock   ON motorcycles (stock_status);
CREATE INDEX idx_motorcycles_chit    ON motorcycles (chit_status);
`;
```

- [ ] **Step 6: Write the migration runner**

Create `src/main/db/migrations/index.ts`:

```ts
import type { Db } from '../connection';
import { up as migration001 } from './001_initial';

/** Index 0 is version 1. Append new migrations; never edit an old one. */
const MIGRATIONS: string[] = [migration001];

export const CURRENT_VERSION = MIGRATIONS.length;

/**
 * Runs every migration the database has not yet seen, inside one transaction.
 * A failure rolls the whole thing back rather than leaving a half-migrated file.
 */
export function runMigrations(db: Db): number {
  const current = db.pragma('user_version', { simple: true }) as number;

  if (current >= CURRENT_VERSION) {
    return current;
  }

  db.transaction(() => {
    for (let version = current; version < CURRENT_VERSION; version += 1) {
      db.exec(MIGRATIONS[version]);
    }
    db.pragma(`user_version = ${CURRENT_VERSION}`);
  })();

  return CURRENT_VERSION;
}
```

- [ ] **Step 7: Run the test to verify it passes**

Run: `npx vitest run src/main/db`
Expected: PASS — 7 tests.

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json src/main/db
git commit -m "feat: SQLite schema and versioned migration runner"
```

---

## Task 7: People and motorcycle repositories

**Files:**
- Create: `src/main/repositories/people.ts`, `src/main/repositories/motorcycles.ts`
- Test: `src/main/repositories/people.test.ts`, `src/main/repositories/motorcycles.test.ts`

**Interfaces:**
- Consumes: `Db` from `db/connection`; `runMigrations` from `db/migrations`; `IsoDate`, `IsoTimestamp`, `StockStatus`, `ChitStatus` from `domain/types`.
- Produces, from `src/main/repositories/people.ts`:

```ts
interface PersonRow { id: number; name: string; phone: string | null; address: string | null;
  cnic: string | null; cnicFrontPath: string | null; notes: string | null; createdAt: IsoTimestamp }
interface NewPerson { name: string; phone?: string | null; address?: string | null;
  cnic?: string | null; notes?: string | null }
insertPerson(db: Db, person: NewPerson, now: IsoTimestamp): number
findPersonById(db: Db, id: number): PersonRow | null
updatePersonImagePath(db: Db, id: number, relativePath: string): void
listPeopleMissingCnicImage(db: Db): PersonRow[]
```

  and from `src/main/repositories/motorcycles.ts`:

```ts
interface MotorcycleRow { id: number; company: string; model: string; colour: string | null;
  engineNo: string; chassisNo: string; costPrice: number; salePrice: number;
  stockStatus: StockStatus; chitStatus: ChitStatus; acquiredOn: IsoDate; createdAt: IsoTimestamp }
interface NewMotorcycle { company: string; model: string; colour?: string | null;
  engineNo: string; chassisNo: string; costPrice: number; salePrice: number; acquiredOn: IsoDate }
insertMotorcycle(db: Db, bike: NewMotorcycle, now: IsoTimestamp): number
findMotorcycleById(db: Db, id: number): MotorcycleRow | null
listMotorcycles(db: Db, filter?: { stockStatus?: StockStatus; chitStatus?: ChitStatus }): MotorcycleRow[]
markMotorcycleSold(db: Db, id: number): void
setChitStatus(db: Db, id: number, status: ChitStatus): void
```

- [ ] **Step 1: Write the failing people test**

Create `src/main/repositories/people.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import {
  insertPerson,
  findPersonById,
  updatePersonImagePath,
  listPeopleMissingCnicImage,
} from './people';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
});

describe('people repository', () => {
  it('inserts and reads back a person', () => {
    const id = insertPerson(db, { name: 'Ali Raza', phone: '0300-1234567', cnic: '61101-1234567-1' }, NOW);
    const person = findPersonById(db, id)!;

    expect(person.name).toBe('Ali Raza');
    expect(person.phone).toBe('0300-1234567');
    expect(person.cnic).toBe('61101-1234567-1');
    expect(person.cnicFrontPath).toBeNull();
    expect(person.createdAt).toBe(NOW);
  });

  it('stores optional fields as null when omitted', () => {
    const id = insertPerson(db, { name: 'Guarantor Sahib' }, NOW);
    const person = findPersonById(db, id)!;

    expect(person.phone).toBeNull();
    expect(person.address).toBeNull();
    expect(person.cnic).toBeNull();
  });

  it('returns null for an unknown id', () => {
    expect(findPersonById(db, 999)).toBeNull();
  });

  it('attaches a CNIC image path', () => {
    const id = insertPerson(db, { name: 'Ali Raza' }, NOW);
    updatePersonImagePath(db, id, 'images/person-1.jpg');

    expect(findPersonById(db, id)!.cnicFrontPath).toBe('images/person-1.jpg');
  });

  it('lists only people with no CNIC image', () => {
    const withImage = insertPerson(db, { name: 'Has Image' }, NOW);
    insertPerson(db, { name: 'No Image' }, NOW);
    updatePersonImagePath(db, withImage, 'images/person-1.jpg');

    const missing = listPeopleMissingCnicImage(db);
    expect(missing).toHaveLength(1);
    expect(missing[0].name).toBe('No Image');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/repositories/people.test.ts`
Expected: FAIL — cannot resolve `./people`.

- [ ] **Step 3: Write the people repository**

Create `src/main/repositories/people.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoTimestamp } from '../domain/types';

export interface PersonRow {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  cnic: string | null;
  cnicFrontPath: string | null;
  notes: string | null;
  createdAt: IsoTimestamp;
}

export interface NewPerson {
  name: string;
  phone?: string | null;
  address?: string | null;
  cnic?: string | null;
  notes?: string | null;
}

interface RawPerson {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  cnic: string | null;
  cnic_front_path: string | null;
  notes: string | null;
  created_at: string;
}

function toPerson(raw: RawPerson): PersonRow {
  return {
    id: raw.id,
    name: raw.name,
    phone: raw.phone,
    address: raw.address,
    cnic: raw.cnic,
    cnicFrontPath: raw.cnic_front_path,
    notes: raw.notes,
    createdAt: raw.created_at,
  };
}

export function insertPerson(db: Db, person: NewPerson, now: IsoTimestamp): number {
  const result = db
    .prepare(
      `INSERT INTO people (name, phone, address, cnic, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      person.name,
      person.phone ?? null,
      person.address ?? null,
      person.cnic ?? null,
      person.notes ?? null,
      now,
    );
  return Number(result.lastInsertRowid);
}

export function findPersonById(db: Db, id: number): PersonRow | null {
  const raw = db.prepare('SELECT * FROM people WHERE id = ?').get(id) as RawPerson | undefined;
  return raw ? toPerson(raw) : null;
}

export function updatePersonImagePath(db: Db, id: number, relativePath: string): void {
  db.prepare('UPDATE people SET cnic_front_path = ? WHERE id = ?').run(relativePath, id);
}

export function listPeopleMissingCnicImage(db: Db): PersonRow[] {
  const rows = db
    .prepare('SELECT * FROM people WHERE cnic_front_path IS NULL ORDER BY name')
    .all() as RawPerson[];
  return rows.map(toPerson);
}
```

- [ ] **Step 4: Run the people test to verify it passes**

Run: `npx vitest run src/main/repositories/people.test.ts`
Expected: PASS — 5 tests.

- [ ] **Step 5: Write the failing motorcycle test**

Create `src/main/repositories/motorcycles.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import {
  insertMotorcycle,
  findMotorcycleById,
  listMotorcycles,
  markMotorcycleSold,
  setChitStatus,
  type NewMotorcycle,
} from './motorcycles';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;

function bike(overrides: Partial<NewMotorcycle> = {}): NewMotorcycle {
  return {
    company: 'Honda',
    model: 'CD70',
    colour: 'Red',
    engineNo: 'ENG-1',
    chassisNo: 'CHS-1',
    costPrice: 150000,
    salePrice: 185000,
    acquiredOn: '2026-08-01',
    ...overrides,
  };
}

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
});

describe('motorcycles repository', () => {
  it('inserts a motorcycle as available and chit pending', () => {
    const id = insertMotorcycle(db, bike(), NOW);
    const row = findMotorcycleById(db, id)!;

    expect(row.company).toBe('Honda');
    expect(row.engineNo).toBe('ENG-1');
    expect(row.costPrice).toBe(150000);
    expect(row.stockStatus).toBe('available');
    expect(row.chitStatus).toBe('pending');
  });

  it('refuses a duplicate chassis number', () => {
    insertMotorcycle(db, bike(), NOW);
    expect(() =>
      insertMotorcycle(db, bike({ engineNo: 'ENG-2' }), NOW),
    ).toThrow(/UNIQUE constraint failed/);
  });

  it('marks a motorcycle sold without touching its chit status', () => {
    const id = insertMotorcycle(db, bike(), NOW);
    markMotorcycleSold(db, id);
    const row = findMotorcycleById(db, id)!;

    expect(row.stockStatus).toBe('sold');
    expect(row.chitStatus).toBe('pending');
  });

  it('receives a chit independently of sale state', () => {
    const id = insertMotorcycle(db, bike(), NOW);
    setChitStatus(db, id, 'received');

    expect(findMotorcycleById(db, id)!.chitStatus).toBe('received');
    expect(findMotorcycleById(db, id)!.stockStatus).toBe('available');
  });

  it('filters by stock status', () => {
    const sold = insertMotorcycle(db, bike(), NOW);
    insertMotorcycle(db, bike({ engineNo: 'ENG-2', chassisNo: 'CHS-2' }), NOW);
    markMotorcycleSold(db, sold);

    expect(listMotorcycles(db, { stockStatus: 'available' })).toHaveLength(1);
    expect(listMotorcycles(db, { stockStatus: 'sold' })).toHaveLength(1);
  });

  it('filters chit-pending across both sold and available bikes', () => {
    const sold = insertMotorcycle(db, bike(), NOW);
    const spare = insertMotorcycle(db, bike({ engineNo: 'ENG-2', chassisNo: 'CHS-2' }), NOW);
    markMotorcycleSold(db, sold);
    setChitStatus(db, spare, 'received');

    const pending = listMotorcycles(db, { chitStatus: 'pending' });
    expect(pending).toHaveLength(1);
    expect(pending[0].engineNo).toBe('ENG-1');
  });

  it('lists everything when no filter is given', () => {
    insertMotorcycle(db, bike(), NOW);
    insertMotorcycle(db, bike({ engineNo: 'ENG-2', chassisNo: 'CHS-2' }), NOW);

    expect(listMotorcycles(db)).toHaveLength(2);
  });
});
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `npx vitest run src/main/repositories/motorcycles.test.ts`
Expected: FAIL — cannot resolve `./motorcycles`.

- [ ] **Step 7: Write the motorcycle repository**

Create `src/main/repositories/motorcycles.ts`:

```ts
import type { Db } from '../db/connection';
import type { ChitStatus, IsoDate, IsoTimestamp, StockStatus } from '../domain/types';

export interface MotorcycleRow {
  id: number;
  company: string;
  model: string;
  colour: string | null;
  engineNo: string;
  chassisNo: string;
  costPrice: number;
  salePrice: number;
  stockStatus: StockStatus;
  chitStatus: ChitStatus;
  acquiredOn: IsoDate;
  createdAt: IsoTimestamp;
}

export interface NewMotorcycle {
  company: string;
  model: string;
  colour?: string | null;
  engineNo: string;
  chassisNo: string;
  costPrice: number;
  salePrice: number;
  acquiredOn: IsoDate;
}

interface RawMotorcycle {
  id: number;
  company: string;
  model: string;
  colour: string | null;
  engine_no: string;
  chassis_no: string;
  cost_price: number;
  sale_price: number;
  stock_status: StockStatus;
  chit_status: ChitStatus;
  acquired_on: string;
  created_at: string;
}

function toMotorcycle(raw: RawMotorcycle): MotorcycleRow {
  return {
    id: raw.id,
    company: raw.company,
    model: raw.model,
    colour: raw.colour,
    engineNo: raw.engine_no,
    chassisNo: raw.chassis_no,
    costPrice: raw.cost_price,
    salePrice: raw.sale_price,
    stockStatus: raw.stock_status,
    chitStatus: raw.chit_status,
    acquiredOn: raw.acquired_on,
    createdAt: raw.created_at,
  };
}

export function insertMotorcycle(db: Db, bike: NewMotorcycle, now: IsoTimestamp): number {
  const result = db
    .prepare(
      `INSERT INTO motorcycles
         (company, model, colour, engine_no, chassis_no,
          cost_price, sale_price, acquired_on, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      bike.company,
      bike.model,
      bike.colour ?? null,
      bike.engineNo,
      bike.chassisNo,
      bike.costPrice,
      bike.salePrice,
      bike.acquiredOn,
      now,
    );
  return Number(result.lastInsertRowid);
}

export function findMotorcycleById(db: Db, id: number): MotorcycleRow | null {
  const raw = db.prepare('SELECT * FROM motorcycles WHERE id = ?').get(id) as
    | RawMotorcycle
    | undefined;
  return raw ? toMotorcycle(raw) : null;
}

/**
 * Stock status and chit status are independent axes: a sold motorcycle can
 * still be waiting for its chit, so they filter separately.
 */
export function listMotorcycles(
  db: Db,
  filter: { stockStatus?: StockStatus; chitStatus?: ChitStatus } = {},
): MotorcycleRow[] {
  const clauses: string[] = [];
  const params: string[] = [];

  if (filter.stockStatus) {
    clauses.push('stock_status = ?');
    params.push(filter.stockStatus);
  }
  if (filter.chitStatus) {
    clauses.push('chit_status = ?');
    params.push(filter.chitStatus);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM motorcycles ${where} ORDER BY company, model, engine_no`)
    .all(...params) as RawMotorcycle[];

  return rows.map(toMotorcycle);
}

export function markMotorcycleSold(db: Db, id: number): void {
  db.prepare(`UPDATE motorcycles SET stock_status = 'sold' WHERE id = ?`).run(id);
}

export function setChitStatus(db: Db, id: number, status: ChitStatus): void {
  db.prepare('UPDATE motorcycles SET chit_status = ? WHERE id = ?').run(status, id);
}
```

- [ ] **Step 8: Run the test to verify it passes**

Run: `npx vitest run src/main/repositories`
Expected: PASS — 12 tests.

- [ ] **Step 9: Commit**

```bash
git add src/main/repositories/people.ts src/main/repositories/people.test.ts src/main/repositories/motorcycles.ts src/main/repositories/motorcycles.test.ts
git commit -m "feat: people and motorcycle repositories"
```

---

## Task 8: Sales, installments and payments repositories

**Files:**
- Create: `src/main/repositories/sales.ts`, `src/main/repositories/installments.ts`, `src/main/repositories/payments.ts`
- Test: `src/main/repositories/sales.test.ts`, `src/main/repositories/payments.test.ts`

**Interfaces:**
- Consumes: `Db` from `db/connection`; `ScheduleRow` from `domain/schedule`; `AllocationDraft` from `domain/allocation`; `SaleType`, `PaymentKind`, `PaymentMethod`, `IsoDate`, `IsoTimestamp` from `domain/types`.
- Produces, from `src/main/repositories/sales.ts`:

```ts
interface SaleRow { id: number; khataNumber: string; type: SaleType; motorcycleId: number;
  customerId: number; guarantorId: number | null; salePrice: number; advanceAmount: number;
  openingBaqaya: number; saleDate: IsoDate; dueDay: number | null; notes: string | null;
  createdAt: IsoTimestamp }
interface NewSale { khataNumber: string; type: SaleType; motorcycleId: number; customerId: number;
  guarantorId?: number | null; salePrice: number; advanceAmount: number; openingBaqaya: number;
  saleDate: IsoDate; dueDay?: number | null; notes?: string | null }
insertSale(db: Db, sale: NewSale, now: IsoTimestamp): number
findSaleById(db: Db, id: number): SaleRow | null
findSaleByKhata(db: Db, khataNumber: string): SaleRow | null
listSales(db: Db): SaleRow[]
```

  from `src/main/repositories/installments.ts`:

```ts
interface InstallmentRow { id: number; saleId: number; number: number; dueDate: IsoDate; amount: number }
insertInstallments(db: Db, saleId: number, rows: ScheduleRow[]): void
listInstallmentsBySale(db: Db, saleId: number): InstallmentRow[]
updateInstallment(db: Db, id: number, patch: { dueDate: IsoDate; amount: number }): void
```

  and from `src/main/repositories/payments.ts`:

```ts
interface PaymentRow { id: number; saleId: number; receiptNo: string; amount: number;
  paidAt: IsoTimestamp; kind: PaymentKind; method: PaymentMethod; notes: string | null }
interface NewPayment { saleId: number; receiptNo: string; amount: number; paidAt: IsoTimestamp;
  kind: PaymentKind; method: PaymentMethod; notes?: string | null }
insertPayment(db: Db, payment: NewPayment): number
insertAllocations(db: Db, paymentId: number, drafts: AllocationDraft[]): void
listPaymentsBySale(db: Db, saleId: number): PaymentRow[]
listPaymentsByPerson(db: Db, personId: number): PaymentRow[]
allocatedByInstallmentId(db: Db, saleId: number): Record<number, number>
unappliedCredit(db: Db, saleId: number): number
```

- [ ] **Step 1: Write the failing sales test**

Create `src/main/repositories/sales.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { insertPerson } from './people';
import { insertMotorcycle } from './motorcycles';
import { insertSale, findSaleById, findSaleByKhata, listSales, type NewSale } from './sales';
import {
  insertInstallments,
  listInstallmentsBySale,
  updateInstallment,
} from './installments';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;
let customerId: number;
let motorcycleId: number;

function sale(overrides: Partial<NewSale> = {}): NewSale {
  return {
    khataNumber: '1042',
    type: 'installment',
    motorcycleId,
    customerId,
    salePrice: 185000,
    advanceAmount: 40000,
    openingBaqaya: 145000,
    saleDate: '2026-08-05',
    dueDay: 5,
    ...overrides,
  };
}

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  customerId = insertPerson(db, { name: 'Ali Raza' }, NOW);
  motorcycleId = insertMotorcycle(
    db,
    {
      company: 'Honda',
      model: 'CD70',
      engineNo: 'ENG-1',
      chassisNo: 'CHS-1',
      costPrice: 150000,
      salePrice: 185000,
      acquiredOn: '2026-08-01',
    },
    NOW,
  );
});

describe('sales repository', () => {
  it('inserts and reads back a sale', () => {
    const id = insertSale(db, sale(), NOW);
    const row = findSaleById(db, id)!;

    expect(row.khataNumber).toBe('1042');
    expect(row.type).toBe('installment');
    expect(row.openingBaqaya).toBe(145000);
    expect(row.dueDay).toBe(5);
    expect(row.guarantorId).toBeNull();
  });

  it('stores a guarantor when given one', () => {
    const guarantorId = insertPerson(db, { name: 'Guarantor Sahib' }, NOW);
    const id = insertSale(db, sale({ guarantorId }), NOW);

    expect(findSaleById(db, id)!.guarantorId).toBe(guarantorId);
  });

  it('finds a sale by its khata number', () => {
    insertSale(db, sale(), NOW);
    expect(findSaleByKhata(db, '1042')!.khataNumber).toBe('1042');
  });

  it('returns null for an unknown khata number', () => {
    expect(findSaleByKhata(db, '9999')).toBeNull();
  });

  it('refuses a duplicate khata number', () => {
    insertSale(db, sale(), NOW);
    expect(() => insertSale(db, sale(), NOW)).toThrow(/UNIQUE constraint failed/);
  });

  it('lists sales newest first', () => {
    insertSale(db, sale(), NOW);
    const second = insertMotorcycle(
      db,
      {
        company: 'Honda',
        model: 'CD70',
        engineNo: 'ENG-2',
        chassisNo: 'CHS-2',
        costPrice: 150000,
        salePrice: 185000,
        acquiredOn: '2026-08-01',
      },
      NOW,
    );
    insertSale(db, sale({ khataNumber: '1043', motorcycleId: second }), NOW);

    expect(listSales(db).map((s) => s.khataNumber)).toEqual(['1043', '1042']);
  });
});

describe('installments repository', () => {
  it('inserts a generated schedule and reads it back in order', () => {
    const saleId = insertSale(db, sale(), NOW);
    insertInstallments(db, saleId, [
      { number: 1, dueDate: '2026-09-05', amount: 8500 },
      { number: 2, dueDate: '2026-10-05', amount: 8500 },
      { number: 3, dueDate: '2026-11-05', amount: 5500 },
    ]);

    const rows = listInstallmentsBySale(db, saleId);
    expect(rows).toHaveLength(3);
    expect(rows[0].number).toBe(1);
    expect(rows[2].amount).toBe(5500);
    expect(rows[0].saleId).toBe(saleId);
  });

  it('refuses two installments with the same number on one sale', () => {
    const saleId = insertSale(db, sale(), NOW);
    insertInstallments(db, saleId, [{ number: 1, dueDate: '2026-09-05', amount: 8500 }]);

    expect(() =>
      insertInstallments(db, saleId, [{ number: 1, dueDate: '2026-10-05', amount: 8500 }]),
    ).toThrow(/UNIQUE constraint failed/);
  });

  it('edits one Muddat row without disturbing the others', () => {
    const saleId = insertSale(db, sale({ type: 'muddat' }), NOW);
    insertInstallments(db, saleId, [
      { number: 1, dueDate: '2026-09-10', amount: 50000 },
      { number: 2, dueDate: '2026-10-10', amount: 25000 },
    ]);

    const rows = listInstallmentsBySale(db, saleId);
    updateInstallment(db, rows[1].id, { dueDate: '2026-11-25', amount: 15000 });

    const updated = listInstallmentsBySale(db, saleId);
    expect(updated[0]).toEqual(rows[0]);
    expect(updated[1].dueDate).toBe('2026-11-25');
    expect(updated[1].amount).toBe(15000);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/repositories/sales.test.ts`
Expected: FAIL — cannot resolve `./sales`.

- [ ] **Step 3: Write the sales repository**

Create `src/main/repositories/sales.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoDate, IsoTimestamp, SaleType } from '../domain/types';

export interface SaleRow {
  id: number;
  khataNumber: string;
  type: SaleType;
  motorcycleId: number;
  customerId: number;
  guarantorId: number | null;
  salePrice: number;
  advanceAmount: number;
  openingBaqaya: number;
  saleDate: IsoDate;
  dueDay: number | null;
  notes: string | null;
  createdAt: IsoTimestamp;
}

export interface NewSale {
  khataNumber: string;
  type: SaleType;
  motorcycleId: number;
  customerId: number;
  guarantorId?: number | null;
  salePrice: number;
  advanceAmount: number;
  openingBaqaya: number;
  saleDate: IsoDate;
  dueDay?: number | null;
  notes?: string | null;
}

interface RawSale {
  id: number;
  khata_number: string;
  type: SaleType;
  motorcycle_id: number;
  customer_id: number;
  guarantor_id: number | null;
  sale_price: number;
  advance_amount: number;
  opening_baqaya: number;
  sale_date: string;
  due_day: number | null;
  notes: string | null;
  created_at: string;
}

function toSale(raw: RawSale): SaleRow {
  return {
    id: raw.id,
    khataNumber: raw.khata_number,
    type: raw.type,
    motorcycleId: raw.motorcycle_id,
    customerId: raw.customer_id,
    guarantorId: raw.guarantor_id,
    salePrice: raw.sale_price,
    advanceAmount: raw.advance_amount,
    openingBaqaya: raw.opening_baqaya,
    saleDate: raw.sale_date,
    dueDay: raw.due_day,
    notes: raw.notes,
    createdAt: raw.created_at,
  };
}

export function insertSale(db: Db, sale: NewSale, now: IsoTimestamp): number {
  const result = db
    .prepare(
      `INSERT INTO sales
         (khata_number, type, motorcycle_id, customer_id, guarantor_id,
          sale_price, advance_amount, opening_baqaya, sale_date, due_day, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      sale.khataNumber,
      sale.type,
      sale.motorcycleId,
      sale.customerId,
      sale.guarantorId ?? null,
      sale.salePrice,
      sale.advanceAmount,
      sale.openingBaqaya,
      sale.saleDate,
      sale.dueDay ?? null,
      sale.notes ?? null,
      now,
    );
  return Number(result.lastInsertRowid);
}

export function findSaleById(db: Db, id: number): SaleRow | null {
  const raw = db.prepare('SELECT * FROM sales WHERE id = ?').get(id) as RawSale | undefined;
  return raw ? toSale(raw) : null;
}

export function findSaleByKhata(db: Db, khataNumber: string): SaleRow | null {
  const raw = db.prepare('SELECT * FROM sales WHERE khata_number = ?').get(khataNumber) as
    | RawSale
    | undefined;
  return raw ? toSale(raw) : null;
}

export function listSales(db: Db): SaleRow[] {
  const rows = db.prepare('SELECT * FROM sales ORDER BY id DESC').all() as RawSale[];
  return rows.map(toSale);
}
```

- [ ] **Step 4: Write the installments repository**

Create `src/main/repositories/installments.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoDate } from '../domain/types';
import type { ScheduleRow } from '../domain/schedule';

export interface InstallmentRow {
  id: number;
  saleId: number;
  number: number;
  dueDate: IsoDate;
  amount: number;
}

interface RawInstallment {
  id: number;
  sale_id: number;
  number: number;
  due_date: string;
  amount: number;
}

function toInstallment(raw: RawInstallment): InstallmentRow {
  return {
    id: raw.id,
    saleId: raw.sale_id,
    number: raw.number,
    dueDate: raw.due_date,
    amount: raw.amount,
  };
}

export function insertInstallments(db: Db, saleId: number, rows: ScheduleRow[]): void {
  const statement = db.prepare(
    'INSERT INTO installments (sale_id, number, due_date, amount) VALUES (?, ?, ?, ?)',
  );
  for (const row of rows) {
    statement.run(saleId, row.number, row.dueDate, row.amount);
  }
}

/** Always ordered oldest first — payment allocation depends on this order. */
export function listInstallmentsBySale(db: Db, saleId: number): InstallmentRow[] {
  const rows = db
    .prepare('SELECT * FROM installments WHERE sale_id = ? ORDER BY number')
    .all(saleId) as RawInstallment[];
  return rows.map(toInstallment);
}

export function updateInstallment(
  db: Db,
  id: number,
  patch: { dueDate: IsoDate; amount: number },
): void {
  db.prepare('UPDATE installments SET due_date = ?, amount = ? WHERE id = ?').run(
    patch.dueDate,
    patch.amount,
    id,
  );
}
```

- [ ] **Step 5: Run the sales test to verify it passes**

Run: `npx vitest run src/main/repositories/sales.test.ts`
Expected: PASS — 9 tests.

- [ ] **Step 6: Write the failing payments test**

Create `src/main/repositories/payments.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { insertPerson } from './people';
import { insertMotorcycle } from './motorcycles';
import { insertSale } from './sales';
import { insertInstallments, listInstallmentsBySale } from './installments';
import {
  insertPayment,
  insertAllocations,
  listPaymentsBySale,
  listPaymentsByPerson,
  allocatedByInstallmentId,
  unappliedCredit,
} from './payments';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;
let saleId: number;
let customerId: number;
let installmentIds: number[];

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);

  customerId = insertPerson(db, { name: 'Ali Raza' }, NOW);
  const motorcycleId = insertMotorcycle(
    db,
    {
      company: 'Honda',
      model: 'CD70',
      engineNo: 'ENG-1',
      chassisNo: 'CHS-1',
      costPrice: 150000,
      salePrice: 185000,
      acquiredOn: '2026-08-01',
    },
    NOW,
  );
  saleId = insertSale(
    db,
    {
      khataNumber: '1042',
      type: 'installment',
      motorcycleId,
      customerId,
      salePrice: 185000,
      advanceAmount: 40000,
      openingBaqaya: 25500,
      saleDate: '2026-08-05',
      dueDay: 5,
    },
    NOW,
  );
  insertInstallments(db, saleId, [
    { number: 1, dueDate: '2026-09-05', amount: 8500 },
    { number: 2, dueDate: '2026-10-05', amount: 8500 },
    { number: 3, dueDate: '2026-11-05', amount: 8500 },
  ]);
  installmentIds = listInstallmentsBySale(db, saleId).map((i) => i.id);
});

describe('payments repository', () => {
  it('inserts a payment and reads it back', () => {
    const id = insertPayment(db, {
      saleId,
      receiptNo: 'R-0001',
      amount: 8500,
      paidAt: '2026-09-05T14:30:00.000Z',
      kind: 'installment',
      method: 'cash',
    });

    const payments = listPaymentsBySale(db, saleId);
    expect(payments).toHaveLength(1);
    expect(payments[0].id).toBe(id);
    expect(payments[0].receiptNo).toBe('R-0001');
    expect(payments[0].kind).toBe('installment');
    expect(payments[0].method).toBe('cash');
  });

  it('refuses a duplicate receipt number', () => {
    const payment = {
      saleId,
      receiptNo: 'R-0001',
      amount: 8500,
      paidAt: '2026-09-05T14:30:00.000Z',
      kind: 'installment' as const,
      method: 'cash' as const,
    };
    insertPayment(db, payment);
    expect(() => insertPayment(db, payment)).toThrow(/UNIQUE constraint failed/);
  });

  it('totals allocations per installment', () => {
    const paymentId = insertPayment(db, {
      saleId,
      receiptNo: 'R-0001',
      amount: 12000,
      paidAt: '2026-09-05T14:30:00.000Z',
      kind: 'installment',
      method: 'cash',
    });
    insertAllocations(db, paymentId, [
      { installmentId: installmentIds[0], amount: 8500 },
      { installmentId: installmentIds[1], amount: 3500 },
    ]);

    expect(allocatedByInstallmentId(db, saleId)).toEqual({
      [installmentIds[0]]: 8500,
      [installmentIds[1]]: 3500,
    });
  });

  it('adds up allocations from several payments to the same installment', () => {
    const first = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 3000,
      paidAt: '2026-09-05T14:30:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, first, [{ installmentId: installmentIds[0], amount: 3000 }]);

    const second = insertPayment(db, {
      saleId, receiptNo: 'R-0002', amount: 5500,
      paidAt: '2026-09-20T11:00:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, second, [{ installmentId: installmentIds[0], amount: 5500 }]);

    expect(allocatedByInstallmentId(db, saleId)[installmentIds[0]]).toBe(8500);
  });

  it('reports unapplied credit separately from installment allocations', () => {
    const paymentId = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 30000,
      paidAt: '2026-09-05T14:30:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, paymentId, [
      { installmentId: installmentIds[0], amount: 8500 },
      { installmentId: installmentIds[1], amount: 8500 },
      { installmentId: installmentIds[2], amount: 8500 },
      { installmentId: null, amount: 4500 },
    ]);

    expect(unappliedCredit(db, saleId)).toBe(4500);
    expect(allocatedByInstallmentId(db, saleId)).toEqual({
      [installmentIds[0]]: 8500,
      [installmentIds[1]]: 8500,
      [installmentIds[2]]: 8500,
    });
  });

  it('reports zero credit when everything is allocated', () => {
    const paymentId = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 8500,
      paidAt: '2026-09-05T14:30:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, paymentId, [{ installmentId: installmentIds[0], amount: 8500 }]);

    expect(unappliedCredit(db, saleId)).toBe(0);
  });

  it('lists payments oldest first so a ledger reads top to bottom', () => {
    insertPayment(db, {
      saleId, receiptNo: 'R-0002', amount: 8500,
      paidAt: '2026-10-05T10:00:00.000Z', kind: 'installment', method: 'cash',
    });
    insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 8500,
      paidAt: '2026-09-05T10:00:00.000Z', kind: 'installment', method: 'cash',
    });

    expect(listPaymentsBySale(db, saleId).map((p) => p.receiptNo)).toEqual([
      'R-0001',
      'R-0002',
    ]);
  });

  it('follows a person across every sale they hold', () => {
    insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 8500,
      paidAt: '2026-09-05T10:00:00.000Z', kind: 'installment', method: 'cash',
    });

    const secondBike = insertMotorcycle(
      db,
      {
        company: 'Honda', model: 'CD70', engineNo: 'ENG-2', chassisNo: 'CHS-2',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      NOW,
    );
    const secondSale = insertSale(
      db,
      {
        khataNumber: '1043', type: 'cash', motorcycleId: secondBike, customerId,
        salePrice: 185000, advanceAmount: 185000, openingBaqaya: 0,
        saleDate: '2026-09-10',
      },
      NOW,
    );
    insertPayment(db, {
      saleId: secondSale, receiptNo: 'R-0002', amount: 185000,
      paidAt: '2026-09-10T10:00:00.000Z', kind: 'advance', method: 'cash',
    });

    expect(listPaymentsByPerson(db, customerId)).toHaveLength(2);
  });
});
```

- [ ] **Step 7: Run the test to verify it fails**

Run: `npx vitest run src/main/repositories/payments.test.ts`
Expected: FAIL — cannot resolve `./payments`.

- [ ] **Step 8: Write the payments repository**

Create `src/main/repositories/payments.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoTimestamp, PaymentKind, PaymentMethod } from '../domain/types';
import type { AllocationDraft } from '../domain/allocation';

export interface PaymentRow {
  id: number;
  saleId: number;
  receiptNo: string;
  amount: number;
  paidAt: IsoTimestamp;
  kind: PaymentKind;
  method: PaymentMethod;
  notes: string | null;
}

export interface NewPayment {
  saleId: number;
  receiptNo: string;
  amount: number;
  paidAt: IsoTimestamp;
  kind: PaymentKind;
  method: PaymentMethod;
  notes?: string | null;
}

interface RawPayment {
  id: number;
  sale_id: number;
  receipt_no: string;
  amount: number;
  paid_at: string;
  kind: PaymentKind;
  method: PaymentMethod;
  notes: string | null;
}

function toPayment(raw: RawPayment): PaymentRow {
  return {
    id: raw.id,
    saleId: raw.sale_id,
    receiptNo: raw.receipt_no,
    amount: raw.amount,
    paidAt: raw.paid_at,
    kind: raw.kind,
    method: raw.method,
    notes: raw.notes,
  };
}

export function insertPayment(db: Db, payment: NewPayment): number {
  const result = db
    .prepare(
      `INSERT INTO payments (sale_id, receipt_no, amount, paid_at, kind, method, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      payment.saleId,
      payment.receiptNo,
      payment.amount,
      payment.paidAt,
      payment.kind,
      payment.method,
      payment.notes ?? null,
    );
  return Number(result.lastInsertRowid);
}

export function insertAllocations(
  db: Db,
  paymentId: number,
  drafts: AllocationDraft[],
): void {
  const statement = db.prepare(
    'INSERT INTO allocations (payment_id, installment_id, amount) VALUES (?, ?, ?)',
  );
  for (const draft of drafts) {
    statement.run(paymentId, draft.installmentId, draft.amount);
  }
}

export function listPaymentsBySale(db: Db, saleId: number): PaymentRow[] {
  const rows = db
    .prepare('SELECT * FROM payments WHERE sale_id = ? ORDER BY paid_at, id')
    .all(saleId) as RawPayment[];
  return rows.map(toPayment);
}

/** Payment history follows the person, not the sale (PRD section 9). */
export function listPaymentsByPerson(db: Db, personId: number): PaymentRow[] {
  const rows = db
    .prepare(
      `SELECT p.* FROM payments p
       JOIN sales s ON s.id = p.sale_id
       WHERE s.customer_id = ?
       ORDER BY p.paid_at, p.id`,
    )
    .all(personId) as RawPayment[];
  return rows.map(toPayment);
}

export function allocatedByInstallmentId(db: Db, saleId: number): Record<number, number> {
  const rows = db
    .prepare(
      `SELECT a.installment_id AS installmentId, SUM(a.amount) AS total
       FROM allocations a
       JOIN payments p ON p.id = a.payment_id
       WHERE p.sale_id = ? AND a.installment_id IS NOT NULL
       GROUP BY a.installment_id`,
    )
    .all(saleId) as { installmentId: number; total: number }[];

  const totals: Record<number, number> = {};
  for (const row of rows) {
    totals[row.installmentId] = row.total;
  }
  return totals;
}

/** Allocations with a null installment are money not yet applied to any row. */
export function unappliedCredit(db: Db, saleId: number): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(a.amount), 0) AS total
       FROM allocations a
       JOIN payments p ON p.id = a.payment_id
       WHERE p.sale_id = ? AND a.installment_id IS NULL`,
    )
    .get(saleId) as { total: number };
  return row.total;
}
```

- [ ] **Step 9: Run the test to verify it passes**

Run: `npx vitest run src/main/repositories`
Expected: PASS — 29 tests.

- [ ] **Step 10: Commit**

```bash
git add src/main/repositories/sales.ts src/main/repositories/sales.test.ts src/main/repositories/installments.ts src/main/repositories/payments.ts src/main/repositories/payments.test.ts
git commit -m "feat: sales, installments and payments repositories"
```

---

## Task 9: Settings and receipt numbering

**Files:**
- Create: `src/main/repositories/settings.ts`
- Test: `src/main/repositories/settings.test.ts`

**Interfaces:**
- Consumes: `Db` from `db/connection`.
- Produces, from `src/main/repositories/settings.ts`:

```ts
const DEFAULT_SETTINGS: Record<string, string>   // seeded on first run
getSetting(db: Db, key: string): string
setSetting(db: Db, key: string, value: string): void
getAllSettings(db: Db): Record<string, string>
seedDefaultSettings(db: Db): void
nextReceiptNumber(db: Db): string
```

Keys: `showroom_name`, `showroom_address`, `showroom_phone`, `receipt_prefix` (default `R-`), `receipt_counter` (default `0`), `defaulter_threshold` (default `2`), `backup_folder` (default empty), `backup_retention` (default `60`).

`nextReceiptNumber` increments the counter and returns the formatted number. It must be called **inside the caller's transaction** so a failed payment cannot consume a number.

- [ ] **Step 1: Write the failing test**

Create `src/main/repositories/settings.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import {
  seedDefaultSettings,
  getSetting,
  setSetting,
  getAllSettings,
  nextReceiptNumber,
} from './settings';

let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);
});

describe('settings repository', () => {
  it('seeds the defaulter threshold at 2', () => {
    expect(getSetting(db, 'defaulter_threshold')).toBe('2');
  });

  it('seeds the receipt prefix and counter', () => {
    expect(getSetting(db, 'receipt_prefix')).toBe('R-');
    expect(getSetting(db, 'receipt_counter')).toBe('0');
  });

  it('seeds backup retention at 60', () => {
    expect(getSetting(db, 'backup_retention')).toBe('60');
  });

  it('overwrites a value', () => {
    setSetting(db, 'defaulter_threshold', '3');
    expect(getSetting(db, 'defaulter_threshold')).toBe('3');
  });

  it('does not clobber existing values when seeded again', () => {
    setSetting(db, 'receipt_prefix', 'RCP-');
    seedDefaultSettings(db);
    expect(getSetting(db, 'receipt_prefix')).toBe('RCP-');
  });

  it('throws for an unknown key rather than returning undefined', () => {
    expect(() => getSetting(db, 'nonsense')).toThrow('Unknown setting "nonsense"');
  });

  it('returns every setting as a map', () => {
    const all = getAllSettings(db);
    expect(all.receipt_prefix).toBe('R-');
    expect(all.defaulter_threshold).toBe('2');
  });
});

describe('nextReceiptNumber', () => {
  it('starts at one and pads to four digits', () => {
    expect(nextReceiptNumber(db)).toBe('R-0001');
  });

  it('increments on each call', () => {
    expect(nextReceiptNumber(db)).toBe('R-0001');
    expect(nextReceiptNumber(db)).toBe('R-0002');
    expect(nextReceiptNumber(db)).toBe('R-0003');
  });

  it('honours a changed prefix', () => {
    setSetting(db, 'receipt_prefix', 'RCP-');
    expect(nextReceiptNumber(db)).toBe('RCP-0001');
  });

  it('keeps counting past four digits', () => {
    setSetting(db, 'receipt_counter', '9999');
    expect(nextReceiptNumber(db)).toBe('R-10000');
  });

  it('consumes no number when the surrounding transaction rolls back', () => {
    expect(nextReceiptNumber(db)).toBe('R-0001');

    expect(() =>
      db.transaction(() => {
        nextReceiptNumber(db);
        throw new Error('payment failed');
      })(),
    ).toThrow('payment failed');

    // R-0002 was rolled back, so the next real payment gets it.
    expect(nextReceiptNumber(db)).toBe('R-0002');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/repositories/settings.test.ts`
Expected: FAIL — cannot resolve `./settings`.

- [ ] **Step 3: Write the settings repository**

Create `src/main/repositories/settings.ts`:

```ts
import type { Db } from '../db/connection';

export const DEFAULT_SETTINGS: Record<string, string> = {
  showroom_name: '',
  showroom_address: '',
  showroom_phone: '',
  receipt_prefix: 'R-',
  receipt_counter: '0',
  defaulter_threshold: '2',
  backup_folder: '',
  backup_retention: '60',
};

/** Insert-if-absent, so re-running never clobbers what the owner has set. */
export function seedDefaultSettings(db: Db): void {
  const statement = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING',
  );
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    statement.run(key, value);
  }
}

export function getSetting(db: Db, key: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  if (!row) {
    throw new Error(`Unknown setting "${key}"`);
  }
  return row.value;
}

export function setSetting(db: Db, key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

export function getAllSettings(db: Db): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM settings').all() as {
    key: string;
    value: string;
  }[];
  const all: Record<string, string> = {};
  for (const row of rows) {
    all[row.key] = row.value;
  }
  return all;
}

/**
 * Must be called inside the caller's transaction. If the payment insert fails,
 * the counter increment rolls back with it, so no number is ever burned on a
 * payment that did not save, and no two payments can share one.
 */
export function nextReceiptNumber(db: Db): string {
  const counter = Number(getSetting(db, 'receipt_counter')) + 1;
  setSetting(db, 'receipt_counter', String(counter));
  return `${getSetting(db, 'receipt_prefix')}${String(counter).padStart(4, '0')}`;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/repositories/settings.test.ts`
Expected: PASS — 12 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/repositories/settings.ts src/main/repositories/settings.test.ts
git commit -m "feat: settings store and transaction-safe receipt numbering"
```

---

## Task 10: Search index

**Files:**
- Create: `src/main/repositories/searchIndex.ts`
- Test: `src/main/repositories/searchIndex.test.ts`

**Interfaces:**
- Consumes: `Db` from `db/connection`.
- Produces, from `src/main/repositories/searchIndex.ts`:

```ts
type SearchEntity = 'person' | 'motorcycle' | 'sale' | 'payment';
interface SearchHit { entity: SearchEntity; entityId: number; saleId: number | null; label: string }
interface IndexEntry { entity: SearchEntity; entityId: number; saleId: number | null;
  label: string; terms: (string | null | undefined)[] }
indexEntity(db: Db, entry: IndexEntry): void
searchIndex(db: Db, query: string, limit?: number): SearchHit[]
```

`indexEntity` replaces every existing row for that entity id, so re-indexing after an edit never leaves stale terms. Terms are normalised to lowercase with punctuation stripped, so `61101-1234567-1` is found by typing `611011234567` or `1234567`.

- [ ] **Step 1: Write the failing test**

Create `src/main/repositories/searchIndex.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { indexEntity, searchIndex } from './searchIndex';

let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);

  indexEntity(db, {
    entity: 'person',
    entityId: 1,
    saleId: null,
    label: 'Ali Raza',
    terms: ['Ali Raza', '61101-1234567-1', '0300-1234567'],
  });
  indexEntity(db, {
    entity: 'motorcycle',
    entityId: 2,
    saleId: null,
    label: 'Honda CD70 — ENG-9981',
    terms: ['ENG-9981', 'CHS-4471'],
  });
  indexEntity(db, {
    entity: 'sale',
    entityId: 3,
    saleId: 3,
    label: 'Khata 1042 — Ali Raza',
    terms: ['1042'],
  });
});

describe('searchIndex', () => {
  it('finds a person by name', () => {
    const hits = searchIndex(db, 'Ali');
    expect(hits).toHaveLength(1);
    expect(hits[0].label).toBe('Ali Raza');
    expect(hits[0].entity).toBe('person');
  });

  it('is case insensitive', () => {
    expect(searchIndex(db, 'ali raza')).toHaveLength(1);
  });

  it('finds a CNIC typed with dashes', () => {
    expect(searchIndex(db, '61101-1234567-1')).toHaveLength(1);
  });

  it('finds a CNIC typed without dashes', () => {
    expect(searchIndex(db, '6110112345671')).toHaveLength(1);
  });

  it('finds a person by part of their CNIC', () => {
    expect(searchIndex(db, '1234567')).toHaveLength(1);
  });

  it('finds a motorcycle by engine number', () => {
    const hits = searchIndex(db, 'ENG-9981');
    expect(hits[0].entity).toBe('motorcycle');
    expect(hits[0].entityId).toBe(2);
  });

  it('finds a motorcycle by chassis number', () => {
    expect(searchIndex(db, 'CHS-4471')).toHaveLength(1);
  });

  it('finds a sale by khata number and carries the sale id for navigation', () => {
    const hits = searchIndex(db, '1042');
    expect(hits[0].entity).toBe('sale');
    expect(hits[0].saleId).toBe(3);
  });

  it('returns nothing for a query that matches nothing', () => {
    expect(searchIndex(db, 'zzzz')).toEqual([]);
  });

  it('returns nothing for a blank query', () => {
    expect(searchIndex(db, '   ')).toEqual([]);
  });

  it('replaces old terms when an entity is re-indexed', () => {
    indexEntity(db, {
      entity: 'person',
      entityId: 1,
      saleId: null,
      label: 'Ali Raza Khan',
      terms: ['Ali Raza Khan', '61101-1234567-1'],
    });

    expect(searchIndex(db, '0300-1234567')).toEqual([]);
    expect(searchIndex(db, 'Khan')[0].label).toBe('Ali Raza Khan');
  });

  it('returns one hit per entity even when several terms match', () => {
    expect(searchIndex(db, 'a')).toHaveLength(
      new Set(searchIndex(db, 'a').map((h) => `${h.entity}:${h.entityId}`)).size,
    );
  });

  it('ignores null and undefined terms', () => {
    indexEntity(db, {
      entity: 'person',
      entityId: 4,
      saleId: null,
      label: 'No Phone',
      terms: ['No Phone', null, undefined],
    });
    expect(searchIndex(db, 'No Phone')).toHaveLength(1);
  });

  it('respects the result limit', () => {
    for (let i = 10; i < 40; i += 1) {
      indexEntity(db, {
        entity: 'person', entityId: i, saleId: null,
        label: `Customer ${i}`, terms: [`Customer ${i}`],
      });
    }
    expect(searchIndex(db, 'Customer', 5)).toHaveLength(5);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/repositories/searchIndex.test.ts`
Expected: FAIL — cannot resolve `./searchIndex`.

- [ ] **Step 3: Write the search index repository**

Create `src/main/repositories/searchIndex.ts`:

```ts
import type { Db } from '../db/connection';

export type SearchEntity = 'person' | 'motorcycle' | 'sale' | 'payment';

export interface SearchHit {
  entity: SearchEntity;
  entityId: number;
  saleId: number | null;
  label: string;
}

export interface IndexEntry {
  entity: SearchEntity;
  entityId: number;
  saleId: number | null;
  label: string;
  terms: (string | null | undefined)[];
}

/**
 * Lowercase and strip punctuation, so a CNIC stored as 61101-1234567-1 is
 * found by typing it with dashes, without dashes, or by any fragment.
 */
function normalise(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function indexEntity(db: Db, entry: IndexEntry): void {
  db.prepare('DELETE FROM search_index WHERE entity = ? AND entity_id = ?').run(
    entry.entity,
    entry.entityId,
  );

  const statement = db.prepare(
    'INSERT INTO search_index (entity, entity_id, sale_id, term, label) VALUES (?, ?, ?, ?, ?)',
  );

  for (const term of entry.terms) {
    if (!term) continue;
    const normalised = normalise(term);
    if (!normalised) continue;
    statement.run(entry.entity, entry.entityId, entry.saleId, normalised, entry.label);
  }
}

export function searchIndex(db: Db, query: string, limit = 50): SearchHit[] {
  const needle = normalise(query);
  if (!needle) return [];

  const rows = db
    .prepare(
      `SELECT entity, entity_id AS entityId, sale_id AS saleId, label
       FROM search_index
       WHERE term LIKE ?
       GROUP BY entity, entity_id
       ORDER BY label
       LIMIT ?`,
    )
    .all(`%${needle}%`, limit) as SearchHit[];

  return rows;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/repositories`
Expected: PASS — 55 tests across five repository files.

- [ ] **Step 5: Commit**

```bash
git add src/main/repositories/searchIndex.ts src/main/repositories/searchIndex.test.ts
git commit -m "feat: maintained search index across people, stock, sales and payments"
```

---

## Task 11: People and stock services

**Files:**
- Create: `src/main/services/people.ts`, `src/main/services/stock.ts`
- Test: `src/main/services/stock.test.ts`

**Interfaces:**
- Consumes: repositories from Task 7 and Task 10.
- Produces, from `src/main/services/people.ts`:

```ts
createPerson(db: Db, input: NewPerson, now: IsoTimestamp): number
attachCnicImage(db: Db, personId: number, relativePath: string): void
getPerson(db: Db, id: number): PersonRow | null
listPeopleNeedingCnicImage(db: Db): PersonRow[]
```

  and from `src/main/services/stock.ts`:

```ts
interface SharedDetails { company: string; model: string; colour?: string | null;
  costPrice: number; salePrice: number; acquiredOn: IsoDate }
interface StockUnit { engineNo: string; chassisNo: string }
addMotorcycleBatch(db: Db, shared: SharedDetails, units: StockUnit[], now: IsoTimestamp): number[]
listStock(db: Db, filter?: { stockStatus?: StockStatus; chitStatus?: ChitStatus }): MotorcycleRow[]
receiveChit(db: Db, motorcycleId: number): void
```

`addMotorcycleBatch` is PRD section 2's efficient entry: shared details once, then a list of engine/chassis pairs. All units insert in one transaction, so a duplicate engine number in the middle of a paste rejects the whole batch rather than leaving half of it in.

- [ ] **Step 1: Write the failing test**

Create `src/main/services/stock.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { searchIndex } from '../repositories/searchIndex';
import { listMotorcycles } from '../repositories/motorcycles';
import { addMotorcycleBatch, listStock, receiveChit, type SharedDetails } from './stock';
import { createPerson, attachCnicImage, listPeopleNeedingCnicImage } from './people';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;

const shared: SharedDetails = {
  company: 'Honda',
  model: 'CD70',
  colour: 'Red',
  costPrice: 150000,
  salePrice: 185000,
  acquiredOn: '2026-08-01',
};

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
});

describe('addMotorcycleBatch', () => {
  it('creates one motorcycle per engine/chassis pair from shared details', () => {
    const ids = addMotorcycleBatch(
      db,
      shared,
      [
        { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
        { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
        { engineNo: 'ENG-3', chassisNo: 'CHS-3' },
      ],
      NOW,
    );

    expect(ids).toHaveLength(3);
    const stock = listMotorcycles(db);
    expect(stock).toHaveLength(3);
    expect(stock.every((m) => m.company === 'Honda' && m.costPrice === 150000)).toBe(true);
    expect(stock.map((m) => m.engineNo).sort()).toEqual(['ENG-1', 'ENG-2', 'ENG-3']);
  });

  it('rejects the whole batch when one engine number is a duplicate', () => {
    addMotorcycleBatch(db, shared, [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }], NOW);

    expect(() =>
      addMotorcycleBatch(
        db,
        shared,
        [
          { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
          { engineNo: 'ENG-1', chassisNo: 'CHS-9' },
          { engineNo: 'ENG-3', chassisNo: 'CHS-3' },
        ],
        NOW,
      ),
    ).toThrow(/UNIQUE constraint failed/);

    // ENG-2 must not have survived the failed batch.
    expect(listMotorcycles(db)).toHaveLength(1);
  });

  it('rejects an empty batch', () => {
    expect(() => addMotorcycleBatch(db, shared, [], NOW)).toThrow(
      'Add at least one motorcycle',
    );
  });

  it('makes each motorcycle findable by engine and chassis number', () => {
    addMotorcycleBatch(db, shared, [{ engineNo: 'ENG-9981', chassisNo: 'CHS-4471' }], NOW);

    expect(searchIndex(db, 'ENG-9981')).toHaveLength(1);
    expect(searchIndex(db, 'CHS-4471')).toHaveLength(1);
    expect(searchIndex(db, 'ENG-9981')[0].entity).toBe('motorcycle');
  });
});

describe('listStock', () => {
  beforeEach(() => {
    addMotorcycleBatch(
      db,
      shared,
      [
        { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
        { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
      ],
      NOW,
    );
  });

  it('lists everything by default', () => {
    expect(listStock(db)).toHaveLength(2);
  });

  it('lists chit-pending bikes', () => {
    expect(listStock(db, { chitStatus: 'pending' })).toHaveLength(2);
  });

  it('drops a bike from the pending list once its chit arrives', () => {
    const [first] = listStock(db);
    receiveChit(db, first.id);

    expect(listStock(db, { chitStatus: 'pending' })).toHaveLength(1);
    expect(listStock(db, { chitStatus: 'received' })).toHaveLength(1);
  });
});

describe('people service', () => {
  it('makes a person findable by name, CNIC and phone', () => {
    createPerson(db, { name: 'Ali Raza', cnic: '61101-1234567-1', phone: '0300-1234567' }, NOW);

    expect(searchIndex(db, 'Ali Raza')).toHaveLength(1);
    expect(searchIndex(db, '6110112345671')).toHaveLength(1);
    expect(searchIndex(db, '0300-1234567')).toHaveLength(1);
  });

  it('lists people with no CNIC image and drops them once one is attached', () => {
    const id = createPerson(db, { name: 'Ali Raza' }, NOW);
    expect(listPeopleNeedingCnicImage(db)).toHaveLength(1);

    attachCnicImage(db, id, 'images/person-1.jpg');
    expect(listPeopleNeedingCnicImage(db)).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/services`
Expected: FAIL — cannot resolve `./stock`.

- [ ] **Step 3: Write the people service**

Create `src/main/services/people.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoTimestamp } from '../domain/types';
import {
  insertPerson,
  findPersonById,
  updatePersonImagePath,
  listPeopleMissingCnicImage,
  type NewPerson,
  type PersonRow,
} from '../repositories/people';
import { indexEntity } from '../repositories/searchIndex';

export function createPerson(db: Db, input: NewPerson, now: IsoTimestamp): number {
  return db.transaction(() => {
    const id = insertPerson(db, input, now);
    indexEntity(db, {
      entity: 'person',
      entityId: id,
      saleId: null,
      label: input.name,
      terms: [input.name, input.cnic, input.phone],
    });
    return id;
  })();
}

export function attachCnicImage(db: Db, personId: number, relativePath: string): void {
  updatePersonImagePath(db, personId, relativePath);
}

export function getPerson(db: Db, id: number): PersonRow | null {
  return findPersonById(db, id);
}

export function listPeopleNeedingCnicImage(db: Db): PersonRow[] {
  return listPeopleMissingCnicImage(db);
}
```

- [ ] **Step 4: Write the stock service**

Create `src/main/services/stock.ts`:

```ts
import type { Db } from '../db/connection';
import type { ChitStatus, IsoDate, IsoTimestamp, StockStatus } from '../domain/types';
import {
  insertMotorcycle,
  listMotorcycles,
  setChitStatus,
  type MotorcycleRow,
} from '../repositories/motorcycles';
import { indexEntity } from '../repositories/searchIndex';

export interface SharedDetails {
  company: string;
  model: string;
  colour?: string | null;
  costPrice: number;
  salePrice: number;
  acquiredOn: IsoDate;
}

export interface StockUnit {
  engineNo: string;
  chassisNo: string;
}

/**
 * PRD section 2's efficient entry: shared details typed once, then a list of
 * engine/chassis pairs. One transaction, so a duplicate part-way through a
 * pasted list rejects the batch rather than half-adding it.
 */
export function addMotorcycleBatch(
  db: Db,
  shared: SharedDetails,
  units: StockUnit[],
  now: IsoTimestamp,
): number[] {
  if (units.length === 0) {
    throw new Error('Add at least one motorcycle');
  }

  return db.transaction(() => {
    const ids: number[] = [];

    for (const unit of units) {
      const id = insertMotorcycle(
        db,
        {
          company: shared.company,
          model: shared.model,
          colour: shared.colour ?? null,
          engineNo: unit.engineNo,
          chassisNo: unit.chassisNo,
          costPrice: shared.costPrice,
          salePrice: shared.salePrice,
          acquiredOn: shared.acquiredOn,
        },
        now,
      );

      indexEntity(db, {
        entity: 'motorcycle',
        entityId: id,
        saleId: null,
        label: `${shared.company} ${shared.model} — ${unit.engineNo}`,
        terms: [unit.engineNo, unit.chassisNo, `${shared.company} ${shared.model}`],
      });

      ids.push(id);
    }

    return ids;
  })();
}

export function listStock(
  db: Db,
  filter: { stockStatus?: StockStatus; chitStatus?: ChitStatus } = {},
): MotorcycleRow[] {
  return listMotorcycles(db, filter);
}

export function receiveChit(db: Db, motorcycleId: number): void {
  setChitStatus(db, motorcycleId, 'received');
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx vitest run src/main/services`
Expected: PASS — 9 tests.

- [ ] **Step 6: Commit**

```bash
git add src/main/services/people.ts src/main/services/stock.ts src/main/services/stock.test.ts
git commit -m "feat: people and stock services with batch motorcycle entry"
```

---

## Task 12: Sale creation service

**Files:**
- Create: `src/main/services/sales.ts`
- Test: `src/main/services/sales.test.ts`

**Interfaces:**
- Consumes: `generateScheduleByAmount`, `generateScheduleByCount` from `domain/schedule`; repositories from Tasks 7–10.
- Produces, from `src/main/services/sales.ts`:

```ts
interface CreateSaleInput {
  khataNumber: string;
  type: SaleType;
  motorcycleId: number;
  customerId: number;
  guarantorId?: number | null;
  salePrice: number;
  advanceAmount: number;
  saleDate: IsoDate;
  method: PaymentMethod;
  notes?: string | null;
  /** installment and muddat only */
  openingBaqaya?: number;          // omit to use salePrice - advanceAmount
  firstDueDate?: IsoDate;
  dueDay?: number;
  installmentAmount?: number;      // supply this OR installmentCount
  installmentCount?: number;
}
interface CreateSaleResult { saleId: number; khataNumber: string; advanceReceiptNo: string | null }
createSale(db: Db, input: CreateSaleInput, now: IsoTimestamp): CreateSaleResult
editMuddatInstallment(db: Db, installmentId: number, patch: { dueDate: IsoDate; amount: number }): void
```

Everything happens in one transaction: the sale row, the motorcycle marked sold, the generated schedule, the advance payment with its receipt number, and the search index rows.

- [ ] **Step 1: Write the failing test**

Create `src/main/services/sales.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings, setSetting } from '../repositories/settings';
import { findMotorcycleById } from '../repositories/motorcycles';
import { findSaleById, findSaleByKhata } from '../repositories/sales';
import { listInstallmentsBySale } from '../repositories/installments';
import { listPaymentsBySale } from '../repositories/payments';
import { searchIndex } from '../repositories/searchIndex';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale, editMuddatInstallment, type CreateSaleInput } from './sales';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;
let customerId: number;
let guarantorId: number;
let motorcycleId: number;

function installmentSale(overrides: Partial<CreateSaleInput> = {}): CreateSaleInput {
  return {
    khataNumber: '1042',
    type: 'installment',
    motorcycleId,
    customerId,
    guarantorId,
    salePrice: 185000,
    advanceAmount: 40000,
    saleDate: '2026-08-05',
    method: 'cash',
    firstDueDate: '2026-09-05',
    dueDay: 5,
    installmentAmount: 8500,
    ...overrides,
  };
}

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);

  customerId = createPerson(db, { name: 'Ali Raza', cnic: '61101-1234567-1' }, NOW);
  guarantorId = createPerson(db, { name: 'Guarantor Sahib' }, NOW);
  [motorcycleId] = addMotorcycleBatch(
    db,
    {
      company: 'Honda', model: 'CD70', colour: 'Red',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }],
    NOW,
  );
});

describe('createSale — installment', () => {
  it('computes the opening baqaya from sale price minus advance', () => {
    const { saleId } = createSale(db, installmentSale(), NOW);
    expect(findSaleById(db, saleId)!.openingBaqaya).toBe(145000);
  });

  it('honours a manually entered opening baqaya', () => {
    const { saleId } = createSale(db, installmentSale({ openingBaqaya: 150000 }), NOW);
    expect(findSaleById(db, saleId)!.openingBaqaya).toBe(150000);
  });

  it('generates the schedule from the installment amount', () => {
    const { saleId } = createSale(db, installmentSale(), NOW);
    const rows = listInstallmentsBySale(db, saleId);

    expect(rows).toHaveLength(18);
    expect(rows[0].amount).toBe(8500);
    expect(rows[0].dueDate).toBe('2026-09-05');
    // 145,000 baqaya: 17 x 8,500 = 144,500, remainder 500.
    expect(rows[17].amount).toBe(500);
  });

  it('generates the schedule from an installment count instead', () => {
    const { saleId } = createSale(
      db,
      installmentSale({ installmentAmount: undefined, installmentCount: 18 }),
      NOW,
    );
    const rows = listInstallmentsBySale(db, saleId);

    expect(rows).toHaveLength(18);
    expect(rows[0].amount).toBe(8055);
    expect(rows[17].amount).toBe(8065);
  });

  it('records the advance as a payment with its own receipt number', () => {
    const { saleId, advanceReceiptNo } = createSale(db, installmentSale(), NOW);
    const payments = listPaymentsBySale(db, saleId);

    expect(advanceReceiptNo).toBe('R-0001');
    expect(payments).toHaveLength(1);
    expect(payments[0].kind).toBe('advance');
    expect(payments[0].amount).toBe(40000);
    expect(payments[0].receiptNo).toBe('R-0001');
  });

  it('creates no advance payment when the advance is zero', () => {
    const { saleId, advanceReceiptNo } = createSale(
      db,
      installmentSale({ advanceAmount: 0 }),
      NOW,
    );

    expect(advanceReceiptNo).toBeNull();
    expect(listPaymentsBySale(db, saleId)).toHaveLength(0);
  });

  it('marks the motorcycle sold without touching its chit status', () => {
    createSale(db, installmentSale(), NOW);
    const bike = findMotorcycleById(db, motorcycleId)!;

    expect(bike.stockStatus).toBe('sold');
    expect(bike.chitStatus).toBe('pending');
  });

  it('makes the sale findable by khata number', () => {
    createSale(db, installmentSale(), NOW);
    const hits = searchIndex(db, '1042');

    expect(hits).toHaveLength(1);
    expect(hits[0].entity).toBe('sale');
  });

  it('requires either an installment amount or a count', () => {
    expect(() =>
      createSale(
        db,
        installmentSale({ installmentAmount: undefined, installmentCount: undefined }),
        NOW,
      ),
    ).toThrow('Supply either an installment amount or an installment count');
  });

  it('rejects supplying both an amount and a count', () => {
    expect(() =>
      createSale(db, installmentSale({ installmentCount: 18 }), NOW),
    ).toThrow('Supply either an installment amount or an installment count, not both');
  });

  it('requires a first due date', () => {
    expect(() =>
      createSale(db, installmentSale({ firstDueDate: undefined }), NOW),
    ).toThrow('An installment sale needs a first due date');
  });

  it('leaves nothing behind when the khata number is already taken', () => {
    createSale(db, installmentSale(), NOW);

    const [secondBike] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-2', chassisNo: 'CHS-2' }],
      NOW,
    );

    expect(() =>
      createSale(db, installmentSale({ motorcycleId: secondBike }), NOW),
    ).toThrow(/UNIQUE constraint failed/);

    // The second bike must still be available and no orphan payment created.
    expect(findMotorcycleById(db, secondBike)!.stockStatus).toBe('available');
    expect(listPaymentsBySale(db, 2)).toHaveLength(0);
  });

  it('rolls back the schedule and the stock change when a later step fails', () => {
    // The duplicate-khata test above fails on the transaction's *first*
    // statement, so control flow alone explains the clean state — it proves
    // nothing about rollback. This one forces a failure at the *last* step,
    // after the sale, its schedule and the stock change have all been written.
    createSale(db, installmentSale(), NOW); // issues receipt R-0001

    const [secondBike] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-2', chassisNo: 'CHS-2' }],
      NOW,
    );

    // Rewind the counter so the next advance re-requests R-0001 and collides
    // with the receipt already issued, tripping receipt_no's UNIQUE constraint
    // inside insertPayment.
    setSetting(db, 'receipt_counter', '0');

    expect(() =>
      createSale(db, installmentSale({ khataNumber: '1099', motorcycleId: secondBike }), NOW),
    ).toThrow(/UNIQUE constraint failed/);

    // Writes that had already succeeded inside the transaction must be undone.
    expect(findSaleByKhata(db, '1099')).toBeNull();
    expect(findMotorcycleById(db, secondBike)!.stockStatus).toBe('available');
  });
});

describe('createSale — cash', () => {
  it('records the full price as one advance payment and generates no schedule', () => {
    const { saleId, advanceReceiptNo } = createSale(
      db,
      {
        khataNumber: '1050',
        type: 'cash',
        motorcycleId,
        customerId,
        salePrice: 185000,
        advanceAmount: 185000,
        saleDate: '2026-08-05',
        method: 'cash',
      },
      NOW,
    );

    expect(listInstallmentsBySale(db, saleId)).toHaveLength(0);
    expect(findSaleById(db, saleId)!.openingBaqaya).toBe(0);

    const payments = listPaymentsBySale(db, saleId);
    expect(payments).toHaveLength(1);
    expect(payments[0].amount).toBe(185000);
    expect(payments[0].kind).toBe('advance');
    expect(advanceReceiptNo).toBe('R-0001');
  });

  it('rejects a cash sale whose advance does not equal the sale price', () => {
    expect(() =>
      createSale(
        db,
        {
          khataNumber: '1050', type: 'cash', motorcycleId, customerId,
          salePrice: 185000, advanceAmount: 100000,
          saleDate: '2026-08-05', method: 'cash',
        },
        NOW,
      ),
    ).toThrow('A cash sale must be paid in full');
  });
});

describe('createSale — muddat', () => {
  it('generates a schedule that can then be edited row by row', () => {
    const { saleId } = createSale(
      db,
      {
        khataNumber: '1188',
        type: 'muddat',
        motorcycleId,
        customerId,
        salePrice: 185000,
        advanceAmount: 55000,
        saleDate: '2026-08-10',
        method: 'cash',
        firstDueDate: '2026-09-10',
        dueDay: 10,
        installmentCount: 4,
      },
      NOW,
    );

    const rows = listInstallmentsBySale(db, saleId);
    expect(rows).toHaveLength(4);

    editMuddatInstallment(db, rows[2].id, { dueDate: '2026-11-25', amount: 15000 });

    const updated = listInstallmentsBySale(db, saleId);
    expect(updated[2].dueDate).toBe('2026-11-25');
    expect(updated[2].amount).toBe(15000);
    expect(updated[0].amount).toBe(rows[0].amount);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/services/sales.test.ts`
Expected: FAIL — cannot resolve `./sales`.

- [ ] **Step 3: Write the sale creation service**

Create `src/main/services/sales.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoDate, IsoTimestamp, PaymentMethod, SaleType } from '../domain/types';
import {
  generateScheduleByAmount,
  generateScheduleByCount,
  type ScheduleRow,
} from '../domain/schedule';
import { insertSale, findSaleById } from '../repositories/sales';
import { insertInstallments, updateInstallment } from '../repositories/installments';
import { insertPayment } from '../repositories/payments';
import { markMotorcycleSold, findMotorcycleById } from '../repositories/motorcycles';
import { findPersonById } from '../repositories/people';
import { nextReceiptNumber } from '../repositories/settings';
import { indexEntity } from '../repositories/searchIndex';

export interface CreateSaleInput {
  khataNumber: string;
  type: SaleType;
  motorcycleId: number;
  customerId: number;
  guarantorId?: number | null;
  salePrice: number;
  advanceAmount: number;
  saleDate: IsoDate;
  method: PaymentMethod;
  notes?: string | null;
  openingBaqaya?: number;
  firstDueDate?: IsoDate;
  dueDay?: number;
  installmentAmount?: number;
  installmentCount?: number;
}

export interface CreateSaleResult {
  saleId: number;
  khataNumber: string;
  advanceReceiptNo: string | null;
}

function buildSchedule(input: CreateSaleInput, baqaya: number): ScheduleRow[] {
  const { installmentAmount, installmentCount, firstDueDate } = input;

  if (installmentAmount !== undefined && installmentCount !== undefined) {
    throw new Error('Supply either an installment amount or an installment count, not both');
  }
  if (installmentAmount === undefined && installmentCount === undefined) {
    throw new Error('Supply either an installment amount or an installment count');
  }
  if (!firstDueDate) {
    throw new Error('An installment sale needs a first due date');
  }

  return installmentAmount !== undefined
    ? generateScheduleByAmount(baqaya, installmentAmount, firstDueDate)
    : generateScheduleByCount(baqaya, installmentCount!, firstDueDate);
}

/**
 * One transaction covers the sale row, the motorcycle going out of stock, the
 * generated schedule, the advance payment with its receipt number, and the
 * search index. A duplicate khata number therefore leaves nothing behind.
 */
export function createSale(
  db: Db,
  input: CreateSaleInput,
  now: IsoTimestamp,
): CreateSaleResult {
  if (input.type === 'cash' && input.advanceAmount !== input.salePrice) {
    throw new Error('A cash sale must be paid in full');
  }

  const baqaya =
    input.type === 'cash'
      ? 0
      : input.openingBaqaya ?? input.salePrice - input.advanceAmount;

  const schedule = input.type === 'cash' ? [] : buildSchedule(input, baqaya);

  return db.transaction(() => {
    const saleId = insertSale(
      db,
      {
        khataNumber: input.khataNumber,
        type: input.type,
        motorcycleId: input.motorcycleId,
        customerId: input.customerId,
        guarantorId: input.guarantorId ?? null,
        salePrice: input.salePrice,
        advanceAmount: input.advanceAmount,
        openingBaqaya: baqaya,
        saleDate: input.saleDate,
        dueDay: input.dueDay ?? null,
        notes: input.notes ?? null,
      },
      now,
    );

    if (schedule.length > 0) {
      insertInstallments(db, saleId, schedule);
    }

    markMotorcycleSold(db, input.motorcycleId);

    let advanceReceiptNo: string | null = null;
    if (input.advanceAmount > 0) {
      advanceReceiptNo = nextReceiptNumber(db);
      const advancePaymentId = insertPayment(db, {
        saleId,
        receiptNo: advanceReceiptNo,
        amount: input.advanceAmount,
        paidAt: now,
        kind: 'advance',
        method: input.method,
      });
      indexEntity(db, {
        entity: 'payment',
        // The payment's own id, never the sale's. `indexEntity` deletes by
        // (entity, entity_id), so using saleId here would wipe the index row
        // of whichever real payment happens to share that number.
        entityId: advancePaymentId,
        saleId,
        label: `Receipt ${advanceReceiptNo} — Khata ${input.khataNumber}`,
        terms: [advanceReceiptNo],
      });
    }

    const customer = findPersonById(db, input.customerId);
    const bike = findMotorcycleById(db, input.motorcycleId);

    indexEntity(db, {
      entity: 'sale',
      entityId: saleId,
      saleId,
      label: `Khata ${input.khataNumber} — ${customer?.name ?? 'Unknown'}`,
      terms: [input.khataNumber, customer?.name, bike?.engineNo, bike?.chassisNo],
    });

    return { saleId, khataNumber: input.khataNumber, advanceReceiptNo };
  })();
}

/** Muddat schedules are negotiated, so each row can be edited on its own. */
export function editMuddatInstallment(
  db: Db,
  installmentId: number,
  patch: { dueDate: IsoDate; amount: number },
): void {
  updateInstallment(db, installmentId, patch);
}

export { findSaleById };
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/services/sales.test.ts`
Expected: PASS — 16 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/sales.ts src/main/services/sales.test.ts
git commit -m "feat: sale creation for cash, installment and Muddat in one transaction"
```

---

## Task 13: Payment recording and account view

**Files:**
- Create: `src/main/services/payments.ts`
- Test: `src/main/services/payments.test.ts`

**Interfaces:**
- Consumes: `allocatePayment` from `domain/allocation`; `deriveAccount` from `domain/account`; repositories from Tasks 7–10.
- Produces, from `src/main/services/payments.ts`:

```ts
interface RecordPaymentInput { saleId: number; amount: number; method: PaymentMethod;
  paidAt: IsoTimestamp; notes?: string | null }
interface RecordPaymentResult { paymentId: number; receiptNo: string; account: AccountView }
interface AccountView extends AccountSummary {
  sale: SaleRow; motorcycle: MotorcycleRow; customer: PersonRow;
  guarantor: PersonRow | null; payments: PaymentRow[];
}
recordPayment(db: Db, input: RecordPaymentInput, today: IsoDate): RecordPaymentResult
getAccount(db: Db, saleId: number, today: IsoDate): AccountView
```

`extensionsByInstallmentId` is passed as an empty object in Phase 1 — the `extensions` table arrives in Phase 2. `deriveAccount` already handles it.

- [ ] **Step 1: Write the failing test**

Create `src/main/services/payments.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings, getSetting } from '../repositories/settings';
import { searchIndex } from '../repositories/searchIndex';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment, getAccount } from './payments';

const NOW = '2026-08-22T10:00:00.000Z';
const TODAY = '2026-11-20';
let db: Db;
let saleId: number;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);

  const customerId = createPerson(db, { name: 'Ali Raza' }, NOW);
  const [motorcycleId] = addMotorcycleBatch(
    db,
    {
      company: 'Honda', model: 'CD70',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }],
    NOW,
  );

  // Baqaya 25,500 => three installments of 8,500 due 5 Sep, 5 Oct, 5 Nov.
  ({ saleId } = createSale(
    db,
    {
      khataNumber: '1042',
      type: 'installment',
      motorcycleId,
      customerId,
      salePrice: 185000,
      advanceAmount: 159500,
      saleDate: '2026-08-05',
      method: 'cash',
      firstDueDate: '2026-09-05',
      dueDay: 5,
      installmentAmount: 8500,
    },
    NOW,
  ));
});

describe('recordPayment', () => {
  it('assigns the next receipt number', () => {
    // R-0001 went to the advance.
    const result = recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T14:30:00.000Z' },
      TODAY,
    );
    expect(result.receiptNo).toBe('R-0002');
  });

  it('clears the oldest installment first', () => {
    recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T14:30:00.000Z' },
      TODAY,
    );

    const account = getAccount(db, saleId, TODAY);
    expect(account.installments[0].status).toBe('paid');
    expect(account.installments[1].status).toBe('overdue');
    expect(account.outstanding).toBe(17000);
  });

  it('spills a large payment across several installments', () => {
    const { account } = recordPayment(
      db,
      { saleId, amount: 20000, method: 'cash', paidAt: '2026-11-01T10:00:00.000Z' },
      TODAY,
    );

    expect(account.installments[0].status).toBe('paid');
    expect(account.installments[1].status).toBe('paid');
    expect(account.installments[2].allocated).toBe(3000);
    expect(account.outstanding).toBe(5500);
  });

  it('leaves a partial payment attached to the installment it fell short on', () => {
    const { account } = recordPayment(
      db,
      { saleId, amount: 3000, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );

    expect(account.installments[0].allocated).toBe(3000);
    expect(account.installments[0].shortfall).toBe(5500);
    expect(account.installments[0].status).toBe('overdue');
  });

  it('records a surplus as unapplied credit', () => {
    const { account } = recordPayment(
      db,
      { saleId, amount: 30000, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );

    expect(account.outstanding).toBe(0);
    expect(account.unappliedCredit).toBe(4500);
    expect(account.isComplete).toBe(true);
  });

  it('stops the account being a defaulter once arrears are cleared', () => {
    expect(getAccount(db, saleId, TODAY).isDefaulter).toBe(true);

    recordPayment(
      db,
      { saleId, amount: 25500, method: 'cash', paidAt: '2026-11-20T10:00:00.000Z' },
      TODAY,
    );

    expect(getAccount(db, saleId, TODAY).isDefaulter).toBe(false);
  });

  it('makes the receipt findable by number', () => {
    const { receiptNo } = recordPayment(
      db,
      { saleId, amount: 8500, method: 'bank', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );

    const hits = searchIndex(db, receiptNo);
    expect(hits).toHaveLength(1);
    expect(hits[0].saleId).toBe(saleId);
  });

  it('rejects a payment on an unknown sale and burns no receipt number', () => {
    const before = getSetting(db, 'receipt_counter');

    expect(() =>
      recordPayment(
        db,
        { saleId: 999, amount: 8500, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
        TODAY,
      ),
    ).toThrow('Sale 999 not found');

    expect(getSetting(db, 'receipt_counter')).toBe(before);
  });

  it('rejects a zero payment', () => {
    expect(() =>
      recordPayment(
        db,
        { saleId, amount: 0, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
        TODAY,
      ),
    ).toThrow('Payment must be at least 1 rupee');
  });
});

describe('getAccount', () => {
  it('returns the sale with its motorcycle and people attached', () => {
    const account = getAccount(db, saleId, TODAY);

    expect(account.sale.khataNumber).toBe('1042');
    expect(account.motorcycle.engineNo).toBe('ENG-1');
    expect(account.customer.name).toBe('Ali Raza');
    expect(account.guarantor).toBeNull();
  });

  it('includes the advance in the payment ledger', () => {
    const account = getAccount(db, saleId, TODAY);

    expect(account.payments).toHaveLength(1);
    expect(account.payments[0].kind).toBe('advance');
    expect(account.payments[0].amount).toBe(159500);
  });

  it('counts every overdue installment as a missed payment', () => {
    const account = getAccount(db, saleId, TODAY);

    expect(account.missedCount).toBe(3);
    expect(account.outstanding).toBe(25500);
  });

  it('throws for an unknown sale', () => {
    expect(() => getAccount(db, 999, TODAY)).toThrow('Sale 999 not found');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/services/payments.test.ts`
Expected: FAIL — cannot resolve `./payments`.

- [ ] **Step 3: Write the payment service**

Create `src/main/services/payments.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoDate, IsoTimestamp, PaymentMethod } from '../domain/types';
import { allocatePayment, type AllocationTarget } from '../domain/allocation';
import { deriveAccount, type AccountSummary } from '../domain/account';
import { findSaleById, type SaleRow } from '../repositories/sales';
import { listInstallmentsBySale } from '../repositories/installments';
import {
  insertPayment,
  insertAllocations,
  listPaymentsBySale,
  allocatedByInstallmentId,
  unappliedCredit,
  type PaymentRow,
} from '../repositories/payments';
import { findMotorcycleById, type MotorcycleRow } from '../repositories/motorcycles';
import { findPersonById, type PersonRow } from '../repositories/people';
import { getSetting, nextReceiptNumber } from '../repositories/settings';
import { indexEntity } from '../repositories/searchIndex';

export interface RecordPaymentInput {
  saleId: number;
  amount: number;
  method: PaymentMethod;
  paidAt: IsoTimestamp;
  notes?: string | null;
}

export interface AccountView extends AccountSummary {
  sale: SaleRow;
  motorcycle: MotorcycleRow;
  customer: PersonRow;
  guarantor: PersonRow | null;
  payments: PaymentRow[];
}

export interface RecordPaymentResult {
  paymentId: number;
  receiptNo: string;
  account: AccountView;
}

function requireSale(db: Db, saleId: number): SaleRow {
  const sale = findSaleById(db, saleId);
  if (!sale) {
    throw new Error(`Sale ${saleId} not found`);
  }
  return sale;
}

export function getAccount(db: Db, saleId: number, today: IsoDate): AccountView {
  const sale = requireSale(db, saleId);
  const installments = listInstallmentsBySale(db, saleId);

  const summary = deriveAccount({
    installments,
    allocatedByInstallmentId: allocatedByInstallmentId(db, saleId),
    unappliedCredit: unappliedCredit(db, saleId),
    // The extensions table arrives in Phase 2; until then nothing is extended.
    extensionsByInstallmentId: {},
    today,
    defaulterThreshold: Number(getSetting(db, 'defaulter_threshold')),
  });

  return {
    ...summary,
    sale,
    motorcycle: findMotorcycleById(db, sale.motorcycleId)!,
    customer: findPersonById(db, sale.customerId)!,
    guarantor: sale.guarantorId ? findPersonById(db, sale.guarantorId) : null,
    payments: listPaymentsBySale(db, saleId),
  };
}

/**
 * The receipt number, the payment, its allocations and the search index all
 * commit together. If anything fails, no number is consumed.
 */
export function recordPayment(
  db: Db,
  input: RecordPaymentInput,
  today: IsoDate,
): RecordPaymentResult {
  const { paymentId, receiptNo } = db.transaction(() => {
    const sale = requireSale(db, input.saleId);
    const installments = listInstallmentsBySale(db, input.saleId);
    const allocated = allocatedByInstallmentId(db, input.saleId);

    const targets: AllocationTarget[] = installments.map((row) => ({
      installmentId: row.id,
      amount: row.amount,
      alreadyAllocated: allocated[row.id] ?? 0,
    }));

    const drafts = allocatePayment(input.amount, targets);
    const number = nextReceiptNumber(db);

    const id = insertPayment(db, {
      saleId: input.saleId,
      receiptNo: number,
      amount: input.amount,
      paidAt: input.paidAt,
      kind: 'installment',
      method: input.method,
      notes: input.notes ?? null,
    });

    insertAllocations(db, id, drafts);

    indexEntity(db, {
      entity: 'payment',
      entityId: id,
      saleId: input.saleId,
      label: `Receipt ${number} — Khata ${sale.khataNumber}`,
      terms: [number, String(input.amount)],
    });

    return { paymentId: id, receiptNo: number };
  })();

  return { paymentId, receiptNo, account: getAccount(db, input.saleId, today) };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/services`
Expected: PASS — 38 tests.

- [ ] **Step 5: Run the whole suite so far**

Run: `npx vitest run`
Expected: PASS — 163 tests. The business logic is now complete and proven; everything remaining is shell, IPC and screens.

- [ ] **Step 6: Commit**

```bash
git add src/main/services/payments.ts src/main/services/payments.test.ts
git commit -m "feat: payment recording with allocation and derived account view"
```

---

## Task 14: CNIC image normalisation and storage

**Files:**
- Create: `src/main/files/images.ts`
- Test: `src/main/files/images.test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces, from `src/main/files/images.ts`:

```ts
const MAX_EDGE = 1600;
const JPEG_QUALITY = 82;
interface StoredImage { relativePath: string; bytes: number }
storeCnicImage(imagesDir: string, personId: number, input: Buffer): Promise<StoredImage>
resolveImagePath(dataDir: string, relativePath: string): string
imageExists(dataDir: string, relativePath: string | null): boolean
```

The stored path is **relative** (`images/person-1.jpg`) so a database restored onto another PC still resolves. Re-storing for the same person overwrites, which is how "replace a blurred scan" works.

- [ ] **Step 1: Install the image library**

```bash
npm install sharp
```

- [ ] **Step 2: Write the failing test**

Create `src/main/files/images.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { storeCnicImage, resolveImagePath, imageExists } from './images';

let dataDir: string;
let imagesDir: string;

async function fakePhoto(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 200, b: 200 } },
  })
    .jpeg()
    .toBuffer();
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'showroom-'));
  imagesDir = join(dataDir, 'images');
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe('storeCnicImage', () => {
  it('returns a relative path named after the person', async () => {
    const stored = await storeCnicImage(imagesDir, 7, await fakePhoto(800, 600));
    expect(stored.relativePath).toBe('images/person-7.jpg');
  });

  it('creates the images directory if it does not exist', async () => {
    expect(existsSync(imagesDir)).toBe(false);
    await storeCnicImage(imagesDir, 1, await fakePhoto(800, 600));
    expect(existsSync(join(imagesDir, 'person-1.jpg'))).toBe(true);
  });

  it('shrinks a large photo to 1600px on the long edge', async () => {
    await storeCnicImage(imagesDir, 1, await fakePhoto(4000, 3000));
    const meta = await sharp(join(imagesDir, 'person-1.jpg')).metadata();

    expect(meta.width).toBe(1600);
    expect(meta.height).toBe(1200);
  });

  it('leaves a small image at its original size', async () => {
    await storeCnicImage(imagesDir, 1, await fakePhoto(800, 600));
    const meta = await sharp(join(imagesDir, 'person-1.jpg')).metadata();

    expect(meta.width).toBe(800);
  });

  it('handles a portrait photo', async () => {
    await storeCnicImage(imagesDir, 1, await fakePhoto(3000, 4000));
    const meta = await sharp(join(imagesDir, 'person-1.jpg')).metadata();

    expect(meta.height).toBe(1600);
    expect(meta.width).toBe(1200);
  });

  it('converts a PNG to JPEG', async () => {
    const png = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .png()
      .toBuffer();

    await storeCnicImage(imagesDir, 1, png);
    const meta = await sharp(join(imagesDir, 'person-1.jpg')).metadata();

    expect(meta.format).toBe('jpeg');
  });

  it('produces a much smaller file than a phone photo', async () => {
    const original = await fakePhoto(4000, 3000);
    const stored = await storeCnicImage(imagesDir, 1, original);

    expect(stored.bytes).toBe(statSync(join(imagesDir, 'person-1.jpg')).size);
    expect(stored.bytes).toBeLessThan(original.length);
  });

  it('overwrites when a scan is retaken', async () => {
    await storeCnicImage(imagesDir, 1, await fakePhoto(800, 600));
    await storeCnicImage(imagesDir, 1, await fakePhoto(1200, 900));

    const meta = await sharp(join(imagesDir, 'person-1.jpg')).metadata();
    expect(meta.width).toBe(1200);
  });

  it('rejects a buffer that is not an image', async () => {
    await expect(
      storeCnicImage(imagesDir, 1, Buffer.from('this is not a picture')),
    ).rejects.toThrow('not a readable image');
  });
});

describe('resolveImagePath and imageExists', () => {
  it('joins a relative path onto the data directory', () => {
    expect(resolveImagePath(dataDir, 'images/person-1.jpg')).toBe(
      join(dataDir, 'images', 'person-1.jpg'),
    );
  });

  it('reports a stored image as present', async () => {
    const stored = await storeCnicImage(imagesDir, 1, await fakePhoto(800, 600));
    expect(imageExists(dataDir, stored.relativePath)).toBe(true);
  });

  it('reports a missing file as absent rather than throwing', () => {
    expect(imageExists(dataDir, 'images/person-99.jpg')).toBe(false);
  });

  it('treats a null path as absent', () => {
    expect(imageExists(dataDir, null)).toBe(false);
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npx vitest run src/main/files`
Expected: FAIL — cannot resolve `./images`.

- [ ] **Step 4: Write the image module**

Create `src/main/files/images.ts`:

```ts
import { mkdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

/** A CNIC stays readable well below a phone camera's native size. */
export const MAX_EDGE = 1600;
export const JPEG_QUALITY = 82;

export interface StoredImage {
  relativePath: string;
  bytes: number;
}

/**
 * Normalises whatever arrives — JPEG, PNG, HEIC from a phone — into a JPEG of
 * at most 1600px on the long edge, roughly 200 KB. Returns a path relative to
 * the data directory so a restored database resolves on any machine.
 */
export async function storeCnicImage(
  imagesDir: string,
  personId: number,
  input: Buffer,
): Promise<StoredImage> {
  mkdirSync(imagesDir, { recursive: true });

  const filename = `person-${personId}.jpg`;
  const destination = join(imagesDir, filename);

  try {
    await sharp(input)
      .rotate() // honour EXIF orientation from phone cameras
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY })
      .toFile(destination);
  } catch (cause) {
    throw new Error('That file is not a readable image', { cause });
  }

  return { relativePath: `images/${filename}`, bytes: statSync(destination).size };
}

export function resolveImagePath(dataDir: string, relativePath: string): string {
  return join(dataDir, ...relativePath.split('/'));
}

/** A missing image is normal, never an error — the screen shows a placeholder. */
export function imageExists(dataDir: string, relativePath: string | null): boolean {
  if (!relativePath) return false;
  return existsSync(resolveImagePath(dataDir, relativePath));
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx vitest run src/main/files`
Expected: PASS — 13 tests.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/main/files
git commit -m "feat: CNIC image normalisation to 1600px JPEG with relative paths"
```

---

## Task 15: Electron shell, app paths and logging

**Files:**
- Create: `src/main/paths.ts`, `src/main/logger.ts`, `src/main/index.ts`, `src/main/preload.ts`, `vite.config.ts`, `index.html`, `src/renderer/main.tsx`, `src/renderer/App.tsx`
- Modify: `package.json` (scripts and dependencies)
- Test: `src/main/logger.test.ts`

**Interfaces:**
- Consumes: `openDatabase` from `db/connection`; `runMigrations` from `db/migrations`; `seedDefaultSettings` from `repositories/settings`.
- Produces: `appPaths(userDataDir: string): { dataDir: string; dbFile: string; imagesDir: string; logFile: string }` from `src/main/paths.ts`; `createLogger(logFile: string, maxBytes?: number): { info(msg: string): void; error(msg: string, err?: unknown): void; file: string }` from `src/main/logger.ts`.

- [ ] **Step 1: Install Electron and React**

```bash
npm install --save-dev electron electron-builder vite @vitejs/plugin-react concurrently
npm install react react-dom
npm install --save-dev @types/react @types/react-dom
```

- [ ] **Step 2: Write the failing logger test**

Create `src/main/logger.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogger } from './logger';

let dir: string;
let logFile: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'showroom-log-'));
  logFile = join(dir, 'showroom.log');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('createLogger', () => {
  it('writes an info line with a timestamp', () => {
    createLogger(logFile).info('database opened');
    expect(readFileSync(logFile, 'utf8')).toMatch(
      /^\d{4}-\d{2}-\d{2}T[\d:.]+Z INFO database opened$/m,
    );
  });

  it('writes an error with its message', () => {
    createLogger(logFile).error('save failed', new Error('disk full'));
    const contents = readFileSync(logFile, 'utf8');

    expect(contents).toContain('ERROR save failed');
    expect(contents).toContain('disk full');
  });

  it('handles a thrown value that is not an Error', () => {
    createLogger(logFile).error('odd failure', 'just a string');
    expect(readFileSync(logFile, 'utf8')).toContain('just a string');
  });

  it('appends rather than replacing', () => {
    const log = createLogger(logFile);
    log.info('first');
    log.info('second');

    const lines = readFileSync(logFile, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
  });

  it('rotates once the file passes its size limit', () => {
    const log = createLogger(logFile, 200);
    for (let i = 0; i < 20; i += 1) {
      log.info(`line number ${i} with enough text to push past the limit`);
    }

    expect(existsSync(`${logFile}.1`)).toBe(true);
    expect(readFileSync(logFile, 'utf8').length).toBeLessThan(400);
  });

  it('exposes its path so errors can tell the user where to look', () => {
    expect(createLogger(logFile).file).toBe(logFile);
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npx vitest run src/main/logger.test.ts`
Expected: FAIL — cannot resolve `./logger`.

- [ ] **Step 4: Write paths and logger**

Create `src/main/paths.ts`:

```ts
import { join } from 'node:path';

export interface AppPaths {
  dataDir: string;
  dbFile: string;
  imagesDir: string;
  logFile: string;
}

/**
 * Everything the showroom owns lives under one directory, so a backup is a
 * copy of this folder and nothing else.
 */
export function appPaths(userDataDir: string): AppPaths {
  const dataDir = join(userDataDir, 'showroom-data');
  return {
    dataDir,
    dbFile: join(dataDir, 'showroom.db'),
    imagesDir: join(dataDir, 'images'),
    logFile: join(dataDir, 'showroom.log'),
  };
}
```

Create `src/main/logger.ts`:

```ts
import { appendFileSync, mkdirSync, renameSync, statSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

export interface Logger {
  info(message: string): void;
  error(message: string, err?: unknown): void;
  file: string;
}

function describe(err: unknown): string {
  if (err instanceof Error) {
    return `${err.message}\n${err.stack ?? ''}`;
  }
  return String(err);
}

export function createLogger(logFile: string, maxBytes = DEFAULT_MAX_BYTES): Logger {
  mkdirSync(dirname(logFile), { recursive: true });

  function rotateIfNeeded(): void {
    if (existsSync(logFile) && statSync(logFile).size > maxBytes) {
      renameSync(logFile, `${logFile}.1`);
    }
  }

  function write(level: string, text: string): void {
    rotateIfNeeded();
    appendFileSync(logFile, `${new Date().toISOString()} ${level} ${text}\n`, 'utf8');
  }

  return {
    info: (message) => write('INFO', message),
    error: (message, err) =>
      write('ERROR', err === undefined ? message : `${message}: ${describe(err)}`),
    file: logFile,
  };
}
```

- [ ] **Step 5: Run the logger test to verify it passes**

Run: `npx vitest run src/main/logger.test.ts`
Expected: PASS — 6 tests.

- [ ] **Step 6: Write the Vite config and HTML entry**

Create `vite.config.ts`:

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react()],
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
  },
  server: { port: 5173 },
});
```

Create `src/renderer/index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Showroom</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 7: Write the Electron main process**

Create `src/main/index.ts`:

```ts
import { app, BrowserWindow, dialog } from 'electron';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { appPaths } from './paths';
import { createLogger, type Logger } from './logger';
import { openDatabase, type Db } from './db/connection';
import { runMigrations } from './db/migrations';
import { seedDefaultSettings } from './repositories/settings';
import { registerIpcHandlers } from './ipc';

const isDev = !app.isPackaged;

let db: Db;
let logger: Logger;

function startDatabase(): void {
  const paths = appPaths(app.getPath('userData'));
  mkdirSync(paths.dataDir, { recursive: true });

  logger = createLogger(paths.logFile);
  db = openDatabase(paths.dbFile);

  // Migrations run in a transaction; a failure rolls back rather than
  // leaving a half-migrated database.
  runMigrations(db);
  seedDefaultSettings(db);
  logger.info(`database ready at ${paths.dbFile}`);

  registerIpcHandlers({ db, paths, logger });
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1400,
    height: 900,
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  window.once('ready-to-show', () => window.show());

  if (isDev) {
    void window.loadURL('http://localhost:5173');
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  try {
    startDatabase();
    createWindow();
  } catch (err) {
    const where = logger?.file ?? 'the application data folder';
    logger?.error('startup failed', err);
    dialog.showErrorBox(
      'Showroom could not start',
      `${err instanceof Error ? err.message : String(err)}\n\nDetails were written to:\n${where}`,
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
  db?.close();
  app.quit();
});

process.on('uncaughtException', (err) => {
  logger?.error('uncaught exception', err);
  dialog.showErrorBox(
    'Something went wrong',
    `${err.message}\n\nDetails were written to:\n${logger?.file ?? 'the log file'}`,
  );
});
```

- [ ] **Step 8: Add the run scripts**

Replace the `scripts` block in `package.json`:

```json
"main": "dist/main/index.js",
"scripts": {
  "test": "vitest run",
  "test:watch": "vitest",
  "build:main": "tsc -p tsconfig.main.json",
  "build:renderer": "vite build",
  "build": "npm run build:main && npm run build:renderer",
  "dev": "concurrently \"vite\" \"npm run build:main && electron .\"",
  "dist": "npm run build && electron-builder"
}
```

Create `tsconfig.main.json`:

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "module": "CommonJS",
    "moduleResolution": "Node",
    "outDir": "dist/main",
    "rootDir": "src/main"
  },
  "include": ["src/main/**/*.ts"],
  "exclude": ["src/main/**/*.test.ts"]
}
```

- [ ] **Step 9: Commit**

```bash
git add package.json package-lock.json tsconfig.main.json vite.config.ts src/main/paths.ts src/main/logger.ts src/main/logger.test.ts src/main/index.ts src/renderer/index.html
git commit -m "feat: Electron shell with app paths, rotating log and startup error reporting"
```

---

## Task 16: IPC layer, preload bridge and typed renderer client

**Files:**
- Create: `src/main/ipc/schemas.ts`, `src/main/ipc/index.ts`, `src/main/preload.ts`, `src/renderer/ipc.ts`
- Test: `src/main/ipc/schemas.test.ts`

**Interfaces:**
- Consumes: every service from Tasks 11–14; `appPaths` and `Logger` from Task 15.
- Produces: `registerIpcHandlers(context: { db: Db; paths: AppPaths; logger: Logger }): void` from `src/main/ipc/index.ts`; `window.showroom` typed as `ShowroomApi` from `src/renderer/ipc.ts`.

Channels: `stock:list` · `stock:addBatch` · `stock:receiveChit` · `people:create` · `people:get` · `people:needingImage` · `people:attachImage` · `sales:create` · `sales:editInstallment` · `payments:record` · `payments:account` · `search:query` · `settings:getAll` · `settings:set`.

The `print:receipt` channel is registered in Task 17, once the printing module exists. Its schema and its preload/client entries are written here so the surface is defined in one place.

Every handler validates its payload with zod first, then calls exactly one service function. Errors are logged and re-thrown as plain messages the renderer can display.

- [ ] **Step 1: Install zod**

```bash
npm install zod
```

- [ ] **Step 2: Write the failing schema test**

Create `src/main/ipc/schemas.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import {
  addBatchSchema,
  createSaleSchema,
  recordPaymentSchema,
  searchSchema,
} from './schemas';

describe('addBatchSchema', () => {
  const valid = {
    shared: {
      company: 'Honda', model: 'CD70', colour: 'Red',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    units: [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }],
  };

  it('accepts a valid batch', () => {
    expect(addBatchSchema.parse(valid).units).toHaveLength(1);
  });

  it('rejects an empty unit list', () => {
    expect(() => addBatchSchema.parse({ ...valid, units: [] })).toThrow();
  });

  it('rejects a fractional price', () => {
    expect(() =>
      addBatchSchema.parse({ ...valid, shared: { ...valid.shared, costPrice: 150000.5 } }),
    ).toThrow();
  });

  it('rejects a malformed acquired date', () => {
    expect(() =>
      addBatchSchema.parse({ ...valid, shared: { ...valid.shared, acquiredOn: '01/08/2026' } }),
    ).toThrow();
  });

  it('rejects a blank engine number', () => {
    expect(() =>
      addBatchSchema.parse({ ...valid, units: [{ engineNo: '  ', chassisNo: 'CHS-1' }] }),
    ).toThrow();
  });
});

describe('createSaleSchema', () => {
  const base = {
    khataNumber: '1042',
    type: 'installment',
    motorcycleId: 1,
    customerId: 1,
    salePrice: 185000,
    advanceAmount: 40000,
    saleDate: '2026-08-05',
    method: 'cash',
    firstDueDate: '2026-09-05',
    dueDay: 5,
    installmentAmount: 8500,
  };

  it('accepts a valid installment sale', () => {
    expect(createSaleSchema.parse(base).khataNumber).toBe('1042');
  });

  it('rejects an unknown sale type', () => {
    expect(() => createSaleSchema.parse({ ...base, type: 'lease' })).toThrow();
  });

  it('rejects an unknown payment method', () => {
    expect(() => createSaleSchema.parse({ ...base, method: 'crypto' })).toThrow();
  });

  it('rejects a blank khata number', () => {
    expect(() => createSaleSchema.parse({ ...base, khataNumber: '' })).toThrow();
  });

  it('rejects a due day outside 1-31', () => {
    expect(() => createSaleSchema.parse({ ...base, dueDay: 32 })).toThrow();
  });

  it('accepts a cash sale with no schedule fields', () => {
    const cash = {
      khataNumber: '1050', type: 'cash', motorcycleId: 1, customerId: 1,
      salePrice: 185000, advanceAmount: 185000, saleDate: '2026-08-05', method: 'cash',
    };
    expect(createSaleSchema.parse(cash).type).toBe('cash');
  });
});

describe('recordPaymentSchema', () => {
  const valid = { saleId: 1, amount: 8500, method: 'cash', notes: null };

  it('accepts a valid payment', () => {
    expect(recordPaymentSchema.parse(valid).amount).toBe(8500);
  });

  it('rejects a zero amount', () => {
    expect(() => recordPaymentSchema.parse({ ...valid, amount: 0 })).toThrow();
  });

  it('rejects a negative amount', () => {
    expect(() => recordPaymentSchema.parse({ ...valid, amount: -100 })).toThrow();
  });

  it('rejects a fractional amount', () => {
    expect(() => recordPaymentSchema.parse({ ...valid, amount: 8500.75 })).toThrow();
  });
});

describe('searchSchema', () => {
  it('accepts a query', () => {
    expect(searchSchema.parse({ query: 'Ali' }).query).toBe('Ali');
  });

  it('rejects a missing query', () => {
    expect(() => searchSchema.parse({})).toThrow();
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npx vitest run src/main/ipc`
Expected: FAIL — cannot resolve `./schemas`.

- [ ] **Step 4: Write the zod schemas**

Create `src/main/ipc/schemas.ts`:

```ts
import { z } from 'zod';

/** Money is always whole rupees, never a decimal. */
const rupees = z.number().int().nonnegative();
const positiveRupees = z.number().int().positive();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a YYYY-MM-DD date');
const nonEmpty = z.string().trim().min(1);

export const paymentMethodSchema = z.enum(['cash', 'bank', 'other']);
export const saleTypeSchema = z.enum(['cash', 'installment', 'muddat']);

export const addBatchSchema = z.object({
  shared: z.object({
    company: nonEmpty,
    model: nonEmpty,
    colour: z.string().nullish(),
    costPrice: rupees,
    salePrice: rupees,
    acquiredOn: isoDate,
  }),
  units: z
    .array(z.object({ engineNo: nonEmpty, chassisNo: nonEmpty }))
    .min(1, 'Add at least one motorcycle'),
});

export const listStockSchema = z.object({
  stockStatus: z.enum(['available', 'sold']).optional(),
  chitStatus: z.enum(['pending', 'received']).optional(),
});

export const receiveChitSchema = z.object({ motorcycleId: z.number().int().positive() });

export const createPersonSchema = z.object({
  name: nonEmpty,
  phone: z.string().nullish(),
  address: z.string().nullish(),
  cnic: z.string().nullish(),
  notes: z.string().nullish(),
});

export const personIdSchema = z.object({ personId: z.number().int().positive() });

export const attachImageSchema = z.object({
  personId: z.number().int().positive(),
  /** Raw file bytes from Browse, drag-drop or paste. */
  bytes: z.instanceof(Uint8Array),
});

export const createSaleSchema = z.object({
  khataNumber: nonEmpty,
  type: saleTypeSchema,
  motorcycleId: z.number().int().positive(),
  customerId: z.number().int().positive(),
  guarantorId: z.number().int().positive().nullish(),
  salePrice: positiveRupees,
  advanceAmount: rupees,
  saleDate: isoDate,
  method: paymentMethodSchema,
  notes: z.string().nullish(),
  openingBaqaya: rupees.optional(),
  firstDueDate: isoDate.optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
  installmentAmount: positiveRupees.optional(),
  installmentCount: z.number().int().positive().optional(),
});

export const editInstallmentSchema = z.object({
  installmentId: z.number().int().positive(),
  dueDate: isoDate,
  amount: positiveRupees,
});

export const recordPaymentSchema = z.object({
  saleId: z.number().int().positive(),
  amount: positiveRupees,
  method: paymentMethodSchema,
  notes: z.string().nullish(),
});

export const saleIdSchema = z.object({ saleId: z.number().int().positive() });

export const searchSchema = z.object({ query: z.string() });

export const setSettingSchema = z.object({ key: nonEmpty, value: z.string() });

export const printReceiptSchema = z.object({ paymentId: z.number().int().positive() });
```

- [ ] **Step 5: Run the schema test to verify it passes**

Run: `npx vitest run src/main/ipc`
Expected: PASS — 16 tests.

- [ ] **Step 6: Write the IPC registration**

Create `src/main/ipc/index.ts`:

```ts
import { ipcMain } from 'electron';
import type { ZodSchema } from 'zod';
import type { Db } from '../db/connection';
import type { AppPaths } from '../paths';
import type { Logger } from '../logger';
import * as schemas from './schemas';
import { addMotorcycleBatch, listStock, receiveChit } from '../services/stock';
import {
  createPerson,
  getPerson,
  attachCnicImage,
  listPeopleNeedingCnicImage,
} from '../services/people';
import { createSale, editMuddatInstallment } from '../services/sales';
import { recordPayment, getAccount } from '../services/payments';
import { searchIndex } from '../repositories/searchIndex';
import { getAllSettings, setSetting } from '../repositories/settings';
import { storeCnicImage } from '../files/images';

export interface IpcContext {
  db: Db;
  paths: AppPaths;
  logger: Logger;
}

/** The showroom PC's clock is the source of "today" — never the domain layer's. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function nowTimestamp(): string {
  return new Date().toISOString();
}

export function registerIpcHandlers(context: IpcContext): void {
  const { db, paths, logger } = context;

  function handle<T>(
    channel: string,
    schema: ZodSchema<T>,
    run: (payload: T) => unknown,
  ): void {
    ipcMain.handle(channel, async (_event, raw) => {
      try {
        return await run(schema.parse(raw));
      } catch (err) {
        logger.error(`ipc ${channel} failed`, err);
        throw new Error(err instanceof Error ? err.message : String(err));
      }
    });
  }

  handle('stock:list', schemas.listStockSchema, (filter) => listStock(db, filter));

  handle('stock:addBatch', schemas.addBatchSchema, ({ shared, units }) =>
    addMotorcycleBatch(db, shared, units, nowTimestamp()),
  );

  handle('stock:receiveChit', schemas.receiveChitSchema, ({ motorcycleId }) =>
    receiveChit(db, motorcycleId),
  );

  handle('people:create', schemas.createPersonSchema, (person) =>
    createPerson(db, person, nowTimestamp()),
  );

  handle('people:get', schemas.personIdSchema, ({ personId }) => getPerson(db, personId));

  handle('people:needingImage', schemas.listStockSchema, () =>
    listPeopleNeedingCnicImage(db),
  );

  handle('people:attachImage', schemas.attachImageSchema, async ({ personId, bytes }) => {
    const stored = await storeCnicImage(paths.imagesDir, personId, Buffer.from(bytes));
    attachCnicImage(db, personId, stored.relativePath);
    return stored;
  });

  handle('sales:create', schemas.createSaleSchema, (input) =>
    createSale(db, input, nowTimestamp()),
  );

  handle('sales:editInstallment', schemas.editInstallmentSchema, (patch) =>
    editMuddatInstallment(db, patch.installmentId, {
      dueDate: patch.dueDate,
      amount: patch.amount,
    }),
  );

  handle('payments:record', schemas.recordPaymentSchema, (input) =>
    recordPayment(db, { ...input, paidAt: nowTimestamp() }, today()),
  );

  handle('payments:account', schemas.saleIdSchema, ({ saleId }) =>
    getAccount(db, saleId, today()),
  );

  handle('search:query', schemas.searchSchema, ({ query }) => searchIndex(db, query));

  handle('settings:getAll', schemas.listStockSchema, () => getAllSettings(db));

  handle('settings:set', schemas.setSettingSchema, ({ key, value }) =>
    setSetting(db, key, value),
  );

  // Task 17 adds: handle('print:receipt', ...)
}
```

- [ ] **Step 7: Write the preload bridge**

Create `src/main/preload.ts`:

```ts
import { contextBridge, ipcRenderer } from 'electron';

/**
 * The renderer can only reach the main process through these named calls.
 * No Node APIs, no database handle, no filesystem.
 */
const api = {
  listStock: (filter: unknown) => ipcRenderer.invoke('stock:list', filter ?? {}),
  addStockBatch: (payload: unknown) => ipcRenderer.invoke('stock:addBatch', payload),
  receiveChit: (payload: unknown) => ipcRenderer.invoke('stock:receiveChit', payload),

  createPerson: (payload: unknown) => ipcRenderer.invoke('people:create', payload),
  getPerson: (payload: unknown) => ipcRenderer.invoke('people:get', payload),
  peopleNeedingImage: () => ipcRenderer.invoke('people:needingImage', {}),
  attachCnicImage: (payload: unknown) => ipcRenderer.invoke('people:attachImage', payload),

  createSale: (payload: unknown) => ipcRenderer.invoke('sales:create', payload),
  editInstallment: (payload: unknown) => ipcRenderer.invoke('sales:editInstallment', payload),

  recordPayment: (payload: unknown) => ipcRenderer.invoke('payments:record', payload),
  getAccount: (payload: unknown) => ipcRenderer.invoke('payments:account', payload),

  search: (payload: unknown) => ipcRenderer.invoke('search:query', payload),

  getSettings: () => ipcRenderer.invoke('settings:getAll', {}),
  setSetting: (payload: unknown) => ipcRenderer.invoke('settings:set', payload),

  printReceipt: (payload: unknown) => ipcRenderer.invoke('print:receipt', payload),
};

contextBridge.exposeInMainWorld('showroom', api);

export type ShowroomApi = typeof api;
```

- [ ] **Step 8: Write the typed renderer client**

Create `src/renderer/ipc.ts`:

```ts
import type { MotorcycleRow } from '../main/repositories/motorcycles';
import type { PersonRow } from '../main/repositories/people';
import type { SearchHit } from '../main/repositories/searchIndex';
import type { AccountView, RecordPaymentResult } from '../main/services/payments';
import type { CreateSaleInput, CreateSaleResult } from '../main/services/sales';
import type { SharedDetails, StockUnit } from '../main/services/stock';
import type { ChitStatus, PaymentMethod, StockStatus } from '../main/domain/types';

export interface ShowroomApi {
  listStock(filter?: { stockStatus?: StockStatus; chitStatus?: ChitStatus }): Promise<MotorcycleRow[]>;
  addStockBatch(payload: { shared: SharedDetails; units: StockUnit[] }): Promise<number[]>;
  receiveChit(payload: { motorcycleId: number }): Promise<void>;

  createPerson(payload: {
    name: string; phone?: string | null; address?: string | null;
    cnic?: string | null; notes?: string | null;
  }): Promise<number>;
  getPerson(payload: { personId: number }): Promise<PersonRow | null>;
  peopleNeedingImage(): Promise<PersonRow[]>;
  attachCnicImage(payload: { personId: number; bytes: Uint8Array }): Promise<{
    relativePath: string; bytes: number;
  }>;

  createSale(payload: CreateSaleInput): Promise<CreateSaleResult>;
  editInstallment(payload: { installmentId: number; dueDate: string; amount: number }): Promise<void>;

  recordPayment(payload: {
    saleId: number; amount: number; method: PaymentMethod; notes?: string | null;
  }): Promise<RecordPaymentResult>;
  getAccount(payload: { saleId: number }): Promise<AccountView>;

  search(payload: { query: string }): Promise<SearchHit[]>;

  getSettings(): Promise<Record<string, string>>;
  setSetting(payload: { key: string; value: string }): Promise<void>;

  printReceipt(payload: { paymentId: number }): Promise<void>;
}

declare global {
  interface Window {
    showroom: ShowroomApi;
  }
}

export const api: ShowroomApi = window.showroom;
```

- [ ] **Step 9: Run the whole suite**

Run: `npx vitest run`
Expected: PASS — 198 tests.

- [ ] **Step 10: Commit**

```bash
git add package.json package-lock.json src/main/ipc src/main/preload.ts src/renderer/ipc.ts
git commit -m "feat: validated IPC layer, preload bridge and typed renderer client"
```

---

## Task 17: Receipt printing

**Files:**
- Create: `src/main/printing/receiptTemplate.ts`, `src/main/printing/receipt.ts`
- Modify: `src/main/ipc/index.ts` (register the `print:receipt` channel)
- Test: `src/main/printing/receiptTemplate.test.ts`

**Interfaces:**
- Consumes: repositories from Tasks 7–9; `getAccount` from `services/payments`; `formatRupees` from `domain/money`.
- Produces, from `src/main/printing/receiptTemplate.ts`:

```ts
interface ReceiptData { showroomName: string; showroomAddress: string; showroomPhone: string;
  receiptNo: string; paidAt: IsoTimestamp; customerName: string; khataNumber: string;
  amount: number; remainingBaqaya: number; method: PaymentMethod }
renderReceiptHtml(data: ReceiptData): string
```

  and from `src/main/printing/receipt.ts`:

```ts
printReceipt(db: Db, paymentId: number): Promise<void>
```

The template is a pure function so it can be tested without Electron. `printReceipt` loads the data, renders the HTML, and prints it through a hidden `BrowserWindow`.

- [ ] **Step 1: Write the failing template test**

Create `src/main/printing/receiptTemplate.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { renderReceiptHtml, type ReceiptData } from './receiptTemplate';

function data(overrides: Partial<ReceiptData> = {}): ReceiptData {
  return {
    showroomName: 'Danyal Motors',
    showroomAddress: 'Main Bazaar, Peshawar',
    showroomPhone: '091-1234567',
    receiptNo: 'R-0042',
    paidAt: '2026-09-05T14:30:00.000Z',
    customerName: 'Ali Raza',
    khataNumber: '1042',
    amount: 8500,
    remainingBaqaya: 92500,
    method: 'cash',
    ...overrides,
  };
}

describe('renderReceiptHtml', () => {
  it('shows the showroom details', () => {
    const html = renderReceiptHtml(data());
    expect(html).toContain('Danyal Motors');
    expect(html).toContain('Main Bazaar, Peshawar');
    expect(html).toContain('091-1234567');
  });

  it('shows the receipt number and khata number', () => {
    const html = renderReceiptHtml(data());
    expect(html).toContain('R-0042');
    expect(html).toContain('1042');
  });

  it('uses the Urdu domain terms the showroom knows', () => {
    const html = renderReceiptHtml(data());
    expect(html).toContain('Khata Number');
    expect(html).toContain('Baqaya Raqam');
  });

  it('formats money with thousands separators', () => {
    const html = renderReceiptHtml(data());
    expect(html).toContain('8,500');
    expect(html).toContain('92,500');
  });

  it('shows the payment date and time', () => {
    expect(renderReceiptHtml(data())).toMatch(/2026/);
  });

  it('names the payment method', () => {
    expect(renderReceiptHtml(data({ method: 'bank' }))).toContain('Bank');
  });

  it('escapes a customer name containing HTML', () => {
    const html = renderReceiptHtml(data({ customerName: '<script>alert(1)</script>' }));
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('shows a settled account as zero rather than blank', () => {
    expect(renderReceiptHtml(data({ remainingBaqaya: 0 }))).toContain('0');
  });

  it('produces a complete HTML document', () => {
    const html = renderReceiptHtml(data());
    expect(html.trimStart().startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('</html>');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/printing`
Expected: FAIL — cannot resolve `./receiptTemplate`.

- [ ] **Step 3: Write the template**

Create `src/main/printing/receiptTemplate.ts`:

```ts
import type { IsoTimestamp, PaymentMethod } from '../domain/types';
import { formatRupees } from '../domain/money';

export interface ReceiptData {
  showroomName: string;
  showroomAddress: string;
  showroomPhone: string;
  receiptNo: string;
  paidAt: IsoTimestamp;
  customerName: string;
  khataNumber: string;
  amount: number;
  remainingBaqaya: number;
  method: PaymentMethod;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  bank: 'Bank',
  other: 'Other',
};

function formatWhen(paidAt: IsoTimestamp): string {
  const when = new Date(paidAt);
  return `${when.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })} at ${when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

/**
 * A pure function, so the layout is testable without Electron. Chromium turns
 * this into the printed page, which is why an Urdu version later needs no new
 * machinery — only a different template.
 */
export function renderReceiptHtml(data: ReceiptData): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Receipt ${escapeHtml(data.receiptNo)}</title>
<style>
  @page { size: A5; margin: 12mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #111; font-size: 12pt; }
  header { text-align: center; border-bottom: 2px solid #111; padding-bottom: 8px; }
  h1 { font-size: 18pt; margin: 0 0 4px; }
  .sub { font-size: 10pt; color: #444; }
  .title { text-align: center; font-size: 14pt; font-weight: 600; margin: 14px 0; letter-spacing: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; }
  td { padding: 6px 0; vertical-align: top; }
  td.label { color: #444; width: 45%; }
  td.value { text-align: right; font-weight: 600; }
  .amount td { border-top: 1px solid #999; border-bottom: 2px solid #111; font-size: 15pt; padding: 10px 0; }
  footer { margin-top: 34px; display: flex; justify-content: space-between; font-size: 10pt; color: #444; }
  .sign { border-top: 1px solid #666; padding-top: 4px; width: 40%; text-align: center; }
</style>
</head>
<body>
  <header>
    <h1>${escapeHtml(data.showroomName)}</h1>
    <div class="sub">${escapeHtml(data.showroomAddress)}</div>
    <div class="sub">${escapeHtml(data.showroomPhone)}</div>
  </header>

  <div class="title">PAYMENT RECEIPT</div>

  <table>
    <tr><td class="label">Receipt Number</td><td class="value">${escapeHtml(data.receiptNo)}</td></tr>
    <tr><td class="label">Date</td><td class="value">${escapeHtml(formatWhen(data.paidAt))}</td></tr>
    <tr><td class="label">Customer</td><td class="value">${escapeHtml(data.customerName)}</td></tr>
    <tr><td class="label">Khata Number</td><td class="value">${escapeHtml(data.khataNumber)}</td></tr>
    <tr><td class="label">Payment Method</td><td class="value">${METHOD_LABELS[data.method]}</td></tr>
    <tr class="amount">
      <td class="label">Amount Received</td>
      <td class="value">Rs ${formatRupees(data.amount)}</td>
    </tr>
    <tr><td class="label">Baqaya Raqam</td><td class="value">Rs ${formatRupees(data.remainingBaqaya)}</td></tr>
  </table>

  <footer>
    <div class="sign">Received By</div>
    <div class="sign">Customer</div>
  </footer>
</body>
</html>`;
}
```

- [ ] **Step 4: Run the template test to verify it passes**

Run: `npx vitest run src/main/printing`
Expected: PASS — 9 tests.

- [ ] **Step 5: Write the printer**

Create `src/main/printing/receipt.ts`:

```ts
import { BrowserWindow } from 'electron';
import type { Db } from '../db/connection';
import { listPaymentsBySale } from '../repositories/payments';
import { getAllSettings } from '../repositories/settings';
import { getAccount } from '../services/payments';
import { renderReceiptHtml } from './receiptTemplate';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Prints through a hidden Chromium window — the same engine that draws the
 * app, so the template is authored as an ordinary web page.
 */
export async function printReceipt(db: Db, paymentId: number): Promise<void> {
  const row = db
    .prepare('SELECT sale_id AS saleId FROM payments WHERE id = ?')
    .get(paymentId) as { saleId: number } | undefined;

  if (!row) {
    throw new Error(`Payment ${paymentId} not found`);
  }

  const account = getAccount(db, row.saleId, today());
  const payment = listPaymentsBySale(db, row.saleId).find((p) => p.id === paymentId)!;
  const settings = getAllSettings(db);

  const html = renderReceiptHtml({
    showroomName: settings.showroom_name || 'Showroom',
    showroomAddress: settings.showroom_address,
    showroomPhone: settings.showroom_phone,
    receiptNo: payment.receiptNo,
    paidAt: payment.paidAt,
    customerName: account.customer.name,
    khataNumber: account.sale.khataNumber,
    amount: payment.amount,
    remainingBaqaya: account.outstanding,
    method: payment.method,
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

- [ ] **Step 6: Register the print channel**

In `src/main/ipc/index.ts`, add the import beside the others:

```ts
import { printReceipt } from '../printing/receipt';
```

and replace the `// Task 17 adds:` comment at the end of `registerIpcHandlers` with:

```ts
  handle('print:receipt', schemas.printReceiptSchema, ({ paymentId }) =>
    printReceipt(db, paymentId),
  );
```

- [ ] **Step 7: Run the whole suite**

Run: `npx vitest run`
Expected: PASS — 207 tests.

- [ ] **Step 8: Commit**

```bash
git add src/main/printing src/main/ipc/index.ts
git commit -m "feat: A5 payment receipt template and Chromium printing"
```

---

## Task 18: React shell, routing and shared components

**Files:**
- Create: `src/renderer/main.tsx`, `src/renderer/App.tsx`, `src/renderer/styles.css`, `src/renderer/components/Money.tsx`, `src/renderer/components/StatusPill.tsx`, `src/renderer/components/Field.tsx`
- Test: `src/renderer/components/StatusPill.test.tsx`

**Interfaces:**
- Consumes: `InstallmentStatus` from `main/domain/types`; `formatRupees` from `main/domain/money`.
- Produces: `<Money amount={number} />`, `<StatusPill status={InstallmentStatus} />`, `<Field label={string}>{children}</Field>`, and an `App` exposing screens by a `Screen` union: `'stock' | 'newSale' | 'account' | 'recordPayment' | 'search' | 'settings'`.

Routing is a `useState` screen switch, not a router library — there are six screens and no URLs to honour in a desktop app.

- [ ] **Step 1: Install the testing libraries**

```bash
npm install --save-dev @testing-library/react @testing-library/jest-dom jsdom
```

Add the jsdom environment to `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environmentMatchGlobs: [['src/renderer/**', 'jsdom']],
    setupFiles: ['./vitest.setup.ts'],
  },
});
```

Create `vitest.setup.ts`:

```ts
import '@testing-library/jest-dom/vitest';
```

- [ ] **Step 2: Write the failing component test**

Create `src/renderer/components/StatusPill.test.tsx`:

```tsx
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusPill } from './StatusPill';
import { Money } from './Money';

describe('StatusPill', () => {
  it('labels a paid installment', () => {
    render(<StatusPill status="paid" />);
    expect(screen.getByText('Paid')).toBeInTheDocument();
  });

  it('labels a partial installment', () => {
    render(<StatusPill status="partial" />);
    expect(screen.getByText('Partial')).toBeInTheDocument();
  });

  it('labels a due installment', () => {
    render(<StatusPill status="due" />);
    expect(screen.getByText('Due')).toBeInTheDocument();
  });

  it('labels an overdue installment', () => {
    render(<StatusPill status="overdue" />);
    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });

  it('gives each status its own class so colour is consistent everywhere', () => {
    const { container } = render(<StatusPill status="overdue" />);
    expect(container.firstChild).toHaveClass('pill', 'pill-overdue');
  });
});

describe('Money', () => {
  it('formats with thousands separators and a rupee prefix', () => {
    render(<Money amount={145000} />);
    expect(screen.getByText('Rs 145,000')).toBeInTheDocument();
  });

  it('renders zero rather than blank', () => {
    render(<Money amount={0} />);
    expect(screen.getByText('Rs 0')).toBeInTheDocument();
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npx vitest run src/renderer`
Expected: FAIL — cannot resolve `./StatusPill`.

- [ ] **Step 4: Write the shared components**

Create `src/renderer/components/Money.tsx`:

```tsx
import { formatRupees } from '../../main/domain/money';

export function Money({ amount }: { amount: number }): JSX.Element {
  return <span className="money">Rs {formatRupees(amount)}</span>;
}
```

Create `src/renderer/components/StatusPill.tsx`:

```tsx
import type { InstallmentStatus } from '../../main/domain/types';

const LABELS: Record<InstallmentStatus, string> = {
  paid: 'Paid',
  partial: 'Partial',
  due: 'Due',
  overdue: 'Overdue',
};

export function StatusPill({ status }: { status: InstallmentStatus }): JSX.Element {
  return <span className={`pill pill-${status}`}>{LABELS[status]}</span>;
}
```

Create `src/renderer/components/Field.tsx`:

```tsx
import type { ReactNode } from 'react';

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}
```

- [ ] **Step 5: Write the shell**

Create `src/renderer/App.tsx`:

```tsx
import { useState } from 'react';
import { Stock } from './screens/Stock';
import { NewSale } from './screens/NewSale';
import { Account } from './screens/Account';
import { RecordPayment } from './screens/RecordPayment';
import { Search } from './screens/Search';
import { Settings } from './screens/Settings';

export type Screen =
  | 'stock'
  | 'newSale'
  | 'account'
  | 'recordPayment'
  | 'search'
  | 'settings';

const NAV: { screen: Screen; label: string }[] = [
  { screen: 'search', label: 'Search' },
  { screen: 'stock', label: 'Stock' },
  { screen: 'newSale', label: 'New Sale' },
  { screen: 'recordPayment', label: 'Record Payment' },
  { screen: 'settings', label: 'Settings' },
];

export function App(): JSX.Element {
  const [screen, setScreen] = useState<Screen>('search');
  const [saleId, setSaleId] = useState<number | null>(null);

  function openAccount(id: number): void {
    setSaleId(id);
    setScreen('account');
  }

  return (
    <div className="app">
      <nav className="nav">
        <div className="brand">Showroom</div>
        {NAV.map((item) => (
          <button
            key={item.screen}
            className={screen === item.screen ? 'nav-item nav-item-active' : 'nav-item'}
            onClick={() => setScreen(item.screen)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <main className="main">
        {screen === 'search' && <Search onOpenAccount={openAccount} />}
        {screen === 'stock' && <Stock />}
        {screen === 'newSale' && <NewSale onCreated={openAccount} />}
        {screen === 'recordPayment' && <RecordPayment onOpenAccount={openAccount} />}
        {screen === 'account' && saleId !== null && <Account saleId={saleId} />}
        {screen === 'account' && saleId === null && (
          <p className="empty">Pick a sale from Search to see its account.</p>
        )}
        {screen === 'settings' && <Settings />}
      </main>
    </div>
  );
}
```

Create `src/renderer/main.tsx`:

```tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

- [ ] **Step 6: Write the stylesheet**

Create `src/renderer/styles.css`:

```css
:root {
  --bg: #f6f7f9;
  --panel: #ffffff;
  --line: #dfe3e8;
  --text: #16202c;
  --muted: #5d6b7a;
  --accent: #1b64c4;
  --paid: #157a4a;
  --partial: #9a6b00;
  --due: #40506180;
  --overdue: #b3261e;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  font-family: "Segoe UI", system-ui, sans-serif;
  background: var(--bg);
  color: var(--text);
}

.app { display: grid; grid-template-columns: 208px 1fr; min-height: 100vh; }

.nav { background: var(--panel); border-right: 1px solid var(--line); padding: 16px 10px; }
.brand { font-weight: 700; font-size: 18px; padding: 4px 10px 16px; }
.nav-item {
  display: block; width: 100%; text-align: left; padding: 9px 10px; margin-bottom: 2px;
  border: 0; border-radius: 6px; background: transparent; color: var(--text);
  font-size: 14px; cursor: pointer;
}
.nav-item:hover { background: var(--bg); }
.nav-item-active { background: var(--accent); color: #fff; }

.main { padding: 22px 26px; }
h2 { margin: 0 0 16px; font-size: 20px; }
.empty { color: var(--muted); }

.panel { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 16px; margin-bottom: 16px; }

table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line); font-size: 14px; }
th { color: var(--muted); font-weight: 600; }
td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }

.field { display: block; margin-bottom: 12px; }
.field-label { display: block; font-size: 13px; color: var(--muted); margin-bottom: 4px; }
.field-hint { display: block; font-size: 12px; color: var(--muted); margin-top: 3px; }
input, select, textarea {
  width: 100%; padding: 8px 10px; border: 1px solid var(--line);
  border-radius: 6px; font-size: 14px; font-family: inherit; background: #fff;
}

button.primary {
  background: var(--accent); color: #fff; border: 0; border-radius: 6px;
  padding: 9px 16px; font-size: 14px; cursor: pointer;
}
button.primary:disabled { opacity: 0.5; cursor: default; }

.pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; color: #fff; }
.pill-paid { background: var(--paid); }
.pill-partial { background: var(--partial); }
.pill-due { background: var(--due); }
.pill-overdue { background: var(--overdue); }

.money { font-variant-numeric: tabular-nums; }
.error { color: var(--overdue); font-size: 13px; margin-top: 8px; }
.row { display: flex; gap: 14px; }
.row > * { flex: 1; }
```

- [ ] **Step 7: Run the test to verify it passes**

Run: `npx vitest run src/renderer`
Expected: PASS — 7 tests. (`App.tsx` will not compile until Tasks 19–23 create the screens; the component tests here do not import it.)

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json vitest.config.ts vitest.setup.ts src/renderer/App.tsx src/renderer/main.tsx src/renderer/styles.css src/renderer/components
git commit -m "feat: React shell, navigation and shared money/status components"
```

---

## Task 19: Stock screen with batch entry

**Files:**
- Create: `src/renderer/screens/Stock.tsx`, `src/renderer/testing/mockApi.ts`
- Test: `src/renderer/screens/Stock.test.tsx`

**Interfaces:**
- Consumes: `api` from `renderer/ipc`; `Money` from `components/Money`.
- Produces: `<Stock />`; and `installMockApi(overrides?: Partial<ShowroomApi>): ShowroomApi` from `src/renderer/testing/mockApi.ts`, reused by every later screen test.

The batch form takes shared details once, then a textarea of `engineNo,chassisNo` lines — which is how a staff member pastes a delivery note.

- [ ] **Step 1: Install user-event**

Every screen test from here on drives the UI the way a person would, so install it before writing the first one.

```bash
npm install --save-dev @testing-library/user-event
```

- [ ] **Step 2: Write the shared test double**

Create `src/renderer/testing/mockApi.ts`:

```ts
import { vi } from 'vitest';
import type { ShowroomApi } from '../ipc';

/**
 * Installs a fake `window.showroom`. Every method resolves with an empty
 * result unless a test overrides it, so a screen test only states what it
 * cares about.
 */
export function installMockApi(overrides: Partial<ShowroomApi> = {}): ShowroomApi {
  const api: ShowroomApi = {
    listStock: vi.fn().mockResolvedValue([]),
    addStockBatch: vi.fn().mockResolvedValue([1]),
    receiveChit: vi.fn().mockResolvedValue(undefined),
    createPerson: vi.fn().mockResolvedValue(1),
    getPerson: vi.fn().mockResolvedValue(null),
    peopleNeedingImage: vi.fn().mockResolvedValue([]),
    attachCnicImage: vi.fn().mockResolvedValue({ relativePath: 'images/person-1.jpg', bytes: 1024 }),
    createSale: vi.fn().mockResolvedValue({ saleId: 1, khataNumber: '1042', advanceReceiptNo: 'R-0001' }),
    editInstallment: vi.fn().mockResolvedValue(undefined),
    recordPayment: vi.fn().mockResolvedValue({ paymentId: 1, receiptNo: 'R-0002', account: null }),
    getAccount: vi.fn().mockResolvedValue(null),
    search: vi.fn().mockResolvedValue([]),
    getSettings: vi.fn().mockResolvedValue({}),
    setSetting: vi.fn().mockResolvedValue(undefined),
    printReceipt: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };

  (window as unknown as { showroom: ShowroomApi }).showroom = api;
  return api;
}
```

- [ ] **Step 3: Write the failing screen test**

Create `src/renderer/screens/Stock.test.tsx`:

```tsx
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { Stock } from './Stock';

const bikes = [
  {
    id: 1, company: 'Honda', model: 'CD70', colour: 'Red',
    engineNo: 'ENG-1', chassisNo: 'CHS-1', costPrice: 150000, salePrice: 185000,
    stockStatus: 'available' as const, chitStatus: 'pending' as const,
    acquiredOn: '2026-08-01', createdAt: '2026-08-01T10:00:00.000Z',
  },
  {
    id: 2, company: 'Honda', model: 'CD70', colour: 'Black',
    engineNo: 'ENG-2', chassisNo: 'CHS-2', costPrice: 150000, salePrice: 185000,
    stockStatus: 'sold' as const, chitStatus: 'received' as const,
    acquiredOn: '2026-08-01', createdAt: '2026-08-01T10:00:00.000Z',
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Stock screen', () => {
  it('lists motorcycles with engine and chassis numbers', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(bikes) });
    render(<Stock />);

    expect(await screen.findByText('ENG-1')).toBeInTheDocument();
    expect(screen.getByText('CHS-2')).toBeInTheDocument();
  });

  it('shows sale prices', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(bikes) });
    render(<Stock />);

    expect(await screen.findAllByText('Rs 185,000')).toHaveLength(2);
  });

  it('filters to chit-pending bikes regardless of whether they are sold', async () => {
    const listStock = vi.fn().mockResolvedValue(bikes);
    installMockApi({ listStock });
    render(<Stock />);
    await screen.findByText('ENG-1');

    await userEvent.selectOptions(screen.getByLabelText('Chit Status'), 'pending');

    await waitFor(() => {
      expect(listStock).toHaveBeenLastCalledWith({ chitStatus: 'pending' });
    });
  });

  it('filters to available stock', async () => {
    const listStock = vi.fn().mockResolvedValue(bikes);
    installMockApi({ listStock });
    render(<Stock />);
    await screen.findByText('ENG-1');

    await userEvent.selectOptions(screen.getByLabelText('Stock Status'), 'available');

    await waitFor(() => {
      expect(listStock).toHaveBeenLastCalledWith({ stockStatus: 'available' });
    });
  });

  it('marks a chit received', async () => {
    const receiveChit = vi.fn().mockResolvedValue(undefined);
    installMockApi({ listStock: vi.fn().mockResolvedValue(bikes), receiveChit });
    render(<Stock />);
    await screen.findByText('ENG-1');

    await userEvent.click(screen.getByRole('button', { name: 'Mark chit received' }));

    expect(receiveChit).toHaveBeenCalledWith({ motorcycleId: 1 });
  });

  it('adds a batch from shared details plus pasted engine and chassis lines', async () => {
    const addStockBatch = vi.fn().mockResolvedValue([3, 4]);
    installMockApi({ listStock: vi.fn().mockResolvedValue([]), addStockBatch });
    render(<Stock />);

    await userEvent.click(screen.getByRole('button', { name: 'Add Stock' }));
    await userEvent.type(screen.getByLabelText('Company'), 'Honda');
    await userEvent.type(screen.getByLabelText('Model'), 'CD70');
    await userEvent.type(screen.getByLabelText('Colour'), 'Red');
    await userEvent.type(screen.getByLabelText('Cost Price'), '150000');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Acquired On'), '2026-08-01');
    await userEvent.type(
      screen.getByLabelText('Engine and Chassis Numbers'),
      'ENG-9,CHS-9{enter}ENG-10,CHS-10',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save Batch' }));

    await waitFor(() => {
      expect(addStockBatch).toHaveBeenCalledWith({
        shared: {
          company: 'Honda', model: 'CD70', colour: 'Red',
          costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
        },
        units: [
          { engineNo: 'ENG-9', chassisNo: 'CHS-9' },
          { engineNo: 'ENG-10', chassisNo: 'CHS-10' },
        ],
      });
    });
  });

  it('reports a rejected batch without clearing what was typed', async () => {
    installMockApi({
      listStock: vi.fn().mockResolvedValue([]),
      addStockBatch: vi.fn().mockRejectedValue(new Error('UNIQUE constraint failed: motorcycles.engine_no')),
    });
    render(<Stock />);

    await userEvent.click(screen.getByRole('button', { name: 'Add Stock' }));
    await userEvent.type(screen.getByLabelText('Company'), 'Honda');
    await userEvent.type(screen.getByLabelText('Model'), 'CD70');
    await userEvent.type(screen.getByLabelText('Cost Price'), '150000');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Acquired On'), '2026-08-01');
    await userEvent.type(screen.getByLabelText('Engine and Chassis Numbers'), 'ENG-1,CHS-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save Batch' }));

    expect(await screen.findByText(/UNIQUE constraint failed/)).toBeInTheDocument();
    expect(screen.getByLabelText('Company')).toHaveValue('Honda');
  });

  it('ignores blank lines in the pasted list', async () => {
    const addStockBatch = vi.fn().mockResolvedValue([3]);
    installMockApi({ listStock: vi.fn().mockResolvedValue([]), addStockBatch });
    render(<Stock />);

    await userEvent.click(screen.getByRole('button', { name: 'Add Stock' }));
    await userEvent.type(screen.getByLabelText('Company'), 'Honda');
    await userEvent.type(screen.getByLabelText('Model'), 'CD70');
    await userEvent.type(screen.getByLabelText('Cost Price'), '150000');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Acquired On'), '2026-08-01');
    await userEvent.type(
      screen.getByLabelText('Engine and Chassis Numbers'),
      'ENG-9,CHS-9{enter}{enter}   {enter}',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save Batch' }));

    await waitFor(() => {
      expect(addStockBatch.mock.calls[0][0].units).toHaveLength(1);
    });
  });
});
```

- [ ] **Step 4: Run the test to verify it fails**

Run: `npx vitest run src/renderer/screens/Stock.test.tsx`
Expected: FAIL — cannot resolve `./Stock`.

- [ ] **Step 5: Write the Stock screen**

Create `src/renderer/screens/Stock.tsx`:

```tsx
import { useCallback, useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { Field } from '../components/Field';
import type { MotorcycleRow } from '../../main/repositories/motorcycles';
import type { ChitStatus, StockStatus } from '../../main/domain/types';

interface BatchForm {
  company: string;
  model: string;
  colour: string;
  costPrice: string;
  salePrice: string;
  acquiredOn: string;
  units: string;
}

const EMPTY_FORM: BatchForm = {
  company: '', model: '', colour: '',
  costPrice: '', salePrice: '', acquiredOn: '', units: '',
};

/** One `engineNo,chassisNo` per line — how a delivery note gets pasted in. */
function parseUnits(text: string): { engineNo: string; chassisNo: string }[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [engineNo = '', chassisNo = ''] = line.split(',').map((part) => part.trim());
      return { engineNo, chassisNo };
    });
}

export function Stock(): JSX.Element {
  const [rows, setRows] = useState<MotorcycleRow[]>([]);
  const [stockStatus, setStockStatus] = useState<StockStatus | ''>('');
  const [chitStatus, setChitStatus] = useState<ChitStatus | ''>('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<BatchForm>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const filter: { stockStatus?: StockStatus; chitStatus?: ChitStatus } = {};
    if (stockStatus) filter.stockStatus = stockStatus;
    if (chitStatus) filter.chitStatus = chitStatus;
    setRows(await api.listStock(filter));
  }, [stockStatus, chitStatus]);

  useEffect(() => {
    void reload();
  }, [reload]);

  function set<K extends keyof BatchForm>(key: K, value: string): void {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function saveBatch(): Promise<void> {
    setError(null);
    try {
      await api.addStockBatch({
        shared: {
          company: form.company.trim(),
          model: form.model.trim(),
          colour: form.colour.trim() || null,
          costPrice: Number(form.costPrice),
          salePrice: Number(form.salePrice),
          acquiredOn: form.acquiredOn,
        },
        units: parseUnits(form.units),
      });
      setForm(EMPTY_FORM);
      setShowForm(false);
      await reload();
    } catch (err) {
      // Keep what was typed — a rejected batch is usually one bad line.
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function markChitReceived(motorcycleId: number): Promise<void> {
    await api.receiveChit({ motorcycleId });
    await reload();
  }

  return (
    <>
      <h2>Stock</h2>

      <div className="panel">
        <div className="row">
          <Field label="Stock Status">
            <select
              aria-label="Stock Status"
              value={stockStatus}
              onChange={(e) => setStockStatus(e.target.value as StockStatus | '')}
            >
              <option value="">All</option>
              <option value="available">Available</option>
              <option value="sold">Sold</option>
            </select>
          </Field>

          <Field label="Chit Status">
            <select
              aria-label="Chit Status"
              value={chitStatus}
              onChange={(e) => setChitStatus(e.target.value as ChitStatus | '')}
            >
              <option value="">All</option>
              <option value="pending">Pending</option>
              <option value="received">Received</option>
            </select>
          </Field>

          <div style={{ alignSelf: 'end' }}>
            <button className="primary" onClick={() => setShowForm((open) => !open)}>
              Add Stock
            </button>
          </div>
        </div>
      </div>

      {showForm && (
        <div className="panel">
          <div className="row">
            <Field label="Company">
              <input aria-label="Company" value={form.company} onChange={(e) => set('company', e.target.value)} />
            </Field>
            <Field label="Model">
              <input aria-label="Model" value={form.model} onChange={(e) => set('model', e.target.value)} />
            </Field>
            <Field label="Colour">
              <input aria-label="Colour" value={form.colour} onChange={(e) => set('colour', e.target.value)} />
            </Field>
          </div>

          <div className="row">
            <Field label="Cost Price">
              <input aria-label="Cost Price" value={form.costPrice} onChange={(e) => set('costPrice', e.target.value)} />
            </Field>
            <Field label="Sale Price">
              <input aria-label="Sale Price" value={form.salePrice} onChange={(e) => set('salePrice', e.target.value)} />
            </Field>
            <Field label="Acquired On">
              <input aria-label="Acquired On" value={form.acquiredOn} onChange={(e) => set('acquiredOn', e.target.value)} placeholder="2026-08-01" />
            </Field>
          </div>

          <Field label="Engine and Chassis Numbers" hint="One per line: ENG-1,CHS-1">
            <textarea
              aria-label="Engine and Chassis Numbers"
              rows={6}
              value={form.units}
              onChange={(e) => set('units', e.target.value)}
            />
          </Field>

          <button className="primary" onClick={() => void saveBatch()}>Save Batch</button>
          {error && <p className="error">{error}</p>}
        </div>
      )}

      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Company</th><th>Model</th><th>Colour</th>
              <th>Engine No</th><th>Chassis No</th>
              <th className="num">Sale Price</th>
              <th>Stock</th><th>Chit</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map((bike) => (
              <tr key={bike.id}>
                <td>{bike.company}</td>
                <td>{bike.model}</td>
                <td>{bike.colour}</td>
                <td>{bike.engineNo}</td>
                <td>{bike.chassisNo}</td>
                <td className="num"><Money amount={bike.salePrice} /></td>
                <td>{bike.stockStatus === 'sold' ? 'Sold' : 'Available'}</td>
                <td>{bike.chitStatus === 'received' ? 'Received' : 'Pending'}</td>
                <td>
                  {bike.chitStatus === 'pending' && (
                    <button onClick={() => void markChitReceived(bike.id)}>
                      Mark chit received
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={9} className="empty">No motorcycles match this filter.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npx vitest run src/renderer/screens/Stock.test.tsx`
Expected: PASS — 8 tests.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json src/renderer/screens/Stock.tsx src/renderer/screens/Stock.test.tsx src/renderer/testing/mockApi.ts
git commit -m "feat: stock screen with filters and pasted batch entry"
```

---

## Task 20: New Sale screen

**Files:**
- Create: `src/renderer/screens/NewSale.tsx`, `src/renderer/components/ImageDrop.tsx`
- Test: `src/renderer/screens/NewSale.test.tsx`

**Interfaces:**
- Consumes: `api` from `renderer/ipc`; `installMockApi` from `renderer/testing/mockApi`; `Field`, `Money`.
- Produces: `<NewSale onCreated={(saleId: number) => void} />`; `<ImageDrop personLabel={string} onBytes={(bytes: Uint8Array) => void} />`.

`ImageDrop` supports all three routes from spec section 6.3: Browse, drag-and-drop, and Ctrl+V paste. Webcam is out of Phase 1.

The screen creates the customer, optionally a guarantor, attaches images, then creates the sale — showing the sale-type fields that apply.

- [ ] **Step 1: Write the failing test**

Create `src/renderer/screens/NewSale.test.tsx`:

```tsx
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { NewSale } from './NewSale';

const availableBikes = [
  {
    id: 7, company: 'Honda', model: 'CD70', colour: 'Red',
    engineNo: 'ENG-1', chassisNo: 'CHS-1', costPrice: 150000, salePrice: 185000,
    stockStatus: 'available' as const, chitStatus: 'pending' as const,
    acquiredOn: '2026-08-01', createdAt: '2026-08-01T10:00:00.000Z',
  },
];

async function fillCustomerAndBike(): Promise<void> {
  await userEvent.type(screen.getByLabelText('Customer Name'), 'Ali Raza');
  await userEvent.type(screen.getByLabelText('Customer CNIC'), '61101-1234567-1');
  await userEvent.selectOptions(screen.getByLabelText('Motorcycle'), '7');
  await userEvent.type(screen.getByLabelText('Khata Number'), '1042');
  await userEvent.type(screen.getByLabelText('Sale Date'), '2026-08-05');
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('NewSale screen', () => {
  it('offers only available motorcycles', async () => {
    const listStock = vi.fn().mockResolvedValue(availableBikes);
    installMockApi({ listStock });
    render(<NewSale onCreated={vi.fn()} />);

    await waitFor(() => {
      expect(listStock).toHaveBeenCalledWith({ stockStatus: 'available' });
    });
    expect(await screen.findByText(/Honda CD70 — ENG-1/)).toBeInTheDocument();
  });

  it('uses the Urdu term Baqaya Raqam for the remaining balance', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    expect(screen.getByLabelText('Baqaya Raqam')).toBeInTheDocument();
  });

  it('computes the baqaya from sale price minus advance', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '40000');

    expect(screen.getByLabelText('Baqaya Raqam')).toHaveValue('145000');
  });

  it('lets the showroom override the computed baqaya', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '40000');
    await userEvent.clear(screen.getByLabelText('Baqaya Raqam'));
    await userEvent.type(screen.getByLabelText('Baqaya Raqam'), '150000');

    expect(screen.getByLabelText('Baqaya Raqam')).toHaveValue('150000');
  });

  it('hides schedule fields for a cash sale', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');

    expect(screen.queryByLabelText('First Due Date')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Installment Amount')).not.toBeInTheDocument();
  });

  it('shows Muddat Plan as a sale type', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    expect(screen.getByRole('option', { name: 'Muddat Plan' })).toBeInTheDocument();
  });

  it('creates the customer then the sale', async () => {
    const createPerson = vi.fn().mockResolvedValue(11);
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001',
    });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '40000');
    await userEvent.type(screen.getByLabelText('First Due Date'), '2026-09-05');
    await userEvent.type(screen.getByLabelText('Due Day'), '5');
    await userEvent.type(screen.getByLabelText('Installment Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createPerson).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Ali Raza', cnic: '61101-1234567-1' }),
      );
    });
    expect(createSale).toHaveBeenCalledWith(
      expect.objectContaining({
        khataNumber: '1042', type: 'installment', motorcycleId: 7, customerId: 11,
        salePrice: 185000, advanceAmount: 40000, openingBaqaya: 145000,
        firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
      }),
    );
  });

  it('creates a guarantor only when one is named', async () => {
    const createPerson = vi.fn().mockResolvedValue(11);
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '40000');
    await userEvent.type(screen.getByLabelText('First Due Date'), '2026-09-05');
    await userEvent.type(screen.getByLabelText('Due Day'), '5');
    await userEvent.type(screen.getByLabelText('Installment Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => expect(createPerson).toHaveBeenCalledTimes(1));
  });

  it('opens the new account when the sale is created', async () => {
    const onCreated = vi.fn();
    installMockApi({
      listStock: vi.fn().mockResolvedValue(availableBikes),
      createSale: vi.fn().mockResolvedValue({ saleId: 5, khataNumber: '1042', advanceReceiptNo: null }),
    });
    render(<NewSale onCreated={onCreated} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(5));
  });

  it('sets the advance to the full price for a cash sale', async () => {
    const createSale = vi.fn().mockResolvedValue({ saleId: 5, khataNumber: '1050', advanceReceiptNo: 'R-1' });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'cash', advanceAmount: 185000 }),
      );
    });
  });

  it('shows the error and creates nothing further when the khata number is taken', async () => {
    installMockApi({
      listStock: vi.fn().mockResolvedValue(availableBikes),
      createSale: vi.fn().mockRejectedValue(new Error('UNIQUE constraint failed: sales.khata_number')),
    });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    expect(await screen.findByText(/khata_number/)).toBeInTheDocument();
  });

  it('records a sale without a CNIC image', async () => {
    const attachCnicImage = vi.fn();
    const createSale = vi.fn().mockResolvedValue({ saleId: 5, khataNumber: '1042', advanceReceiptNo: null });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), attachCnicImage, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => expect(createSale).toHaveBeenCalled());
    expect(attachCnicImage).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/screens/NewSale.test.tsx`
Expected: FAIL — cannot resolve `./NewSale`.

- [ ] **Step 3: Write the image drop component**

Create `src/renderer/components/ImageDrop.tsx`:

```tsx
import { useEffect, useRef, useState } from 'react';

/**
 * Three ways in, per spec section 6.3: Browse, drag-and-drop, and Ctrl+V
 * paste. Paste matters most — CNIC photos usually arrive over WhatsApp.
 */
export function ImageDrop({
  personLabel,
  onBytes,
}: {
  personLabel: string;
  onBytes: (bytes: Uint8Array) => void;
}): JSX.Element {
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  async function accept(file: File): Promise<void> {
    const buffer = await file.arrayBuffer();
    setPreview(URL.createObjectURL(file));
    onBytes(new Uint8Array(buffer));
  }

  useEffect(() => {
    function onPaste(event: ClipboardEvent): void {
      const file = Array.from(event.clipboardData?.files ?? [])[0];
      if (file && file.type.startsWith('image/')) {
        void accept(file);
      }
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  return (
    <div className="field">
      <span className="field-label">{personLabel} CNIC Front</span>
      <div
        ref={boxRef}
        className={dragging ? 'imagedrop imagedrop-active' : 'imagedrop'}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files[0];
          if (file) void accept(file);
        }}
      >
        {preview ? (
          <img src={preview} alt={`${personLabel} CNIC front`} className="imagedrop-preview" />
        ) : (
          <span className="field-hint">Drag an image here, paste with Ctrl+V, or</span>
        )}
        <input
          type="file"
          accept="image/*"
          aria-label={`${personLabel} CNIC Front`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void accept(file);
          }}
        />
      </div>
      <span className="field-hint">Optional — a sale can be recorded without it.</span>
    </div>
  );
}
```

- [ ] **Step 4: Write the New Sale screen**

Create `src/renderer/screens/NewSale.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Field } from '../components/Field';
import { ImageDrop } from '../components/ImageDrop';
import type { MotorcycleRow } from '../../main/repositories/motorcycles';
import type { PaymentMethod, SaleType } from '../../main/domain/types';

export function NewSale({ onCreated }: { onCreated: (saleId: number) => void }): JSX.Element {
  const [bikes, setBikes] = useState<MotorcycleRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [customerName, setCustomerName] = useState('');
  const [customerCnic, setCustomerCnic] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerImage, setCustomerImage] = useState<Uint8Array | null>(null);

  const [guarantorName, setGuarantorName] = useState('');
  const [guarantorCnic, setGuarantorCnic] = useState('');
  const [guarantorImage, setGuarantorImage] = useState<Uint8Array | null>(null);

  const [type, setType] = useState<SaleType>('installment');
  const [motorcycleId, setMotorcycleId] = useState('');
  const [khataNumber, setKhataNumber] = useState('');
  const [saleDate, setSaleDate] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [advance, setAdvance] = useState('');
  const [baqayaOverride, setBaqayaOverride] = useState<string | null>(null);
  const [firstDueDate, setFirstDueDate] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [installmentAmount, setInstallmentAmount] = useState('');
  const [installmentCount, setInstallmentCount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');

  useEffect(() => {
    void api.listStock({ stockStatus: 'available' }).then(setBikes);
  }, []);

  const computedBaqaya = Math.max(0, (Number(salePrice) || 0) - (Number(advance) || 0));
  const baqaya = baqayaOverride ?? String(computedBaqaya);
  const needsSchedule = type !== 'cash';

  async function createSale(): Promise<void> {
    setError(null);
    setSaving(true);

    try {
      const customerId = await api.createPerson({
        name: customerName.trim(),
        cnic: customerCnic.trim() || null,
        phone: customerPhone.trim() || null,
      });
      if (customerImage) {
        await api.attachCnicImage({ personId: customerId, bytes: customerImage });
      }

      let guarantorId: number | null = null;
      if (guarantorName.trim()) {
        guarantorId = await api.createPerson({
          name: guarantorName.trim(),
          cnic: guarantorCnic.trim() || null,
        });
        if (guarantorImage) {
          await api.attachCnicImage({ personId: guarantorId, bytes: guarantorImage });
        }
      }

      const price = Number(salePrice);

      const result = await api.createSale({
        khataNumber: khataNumber.trim(),
        type,
        motorcycleId: Number(motorcycleId),
        customerId,
        guarantorId,
        salePrice: price,
        // A cash sale is settled in full on the day it is made.
        advanceAmount: type === 'cash' ? price : Number(advance) || 0,
        saleDate,
        method,
        ...(needsSchedule
          ? {
              openingBaqaya: Number(baqaya),
              firstDueDate,
              dueDay: Number(dueDay),
              ...(installmentAmount
                ? { installmentAmount: Number(installmentAmount) }
                : { installmentCount: Number(installmentCount) }),
            }
          : {}),
      });

      onCreated(result.saleId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <h2>New Sale</h2>

      <div className="panel">
        <h3>Customer</h3>
        <div className="row">
          <Field label="Customer Name">
            <input aria-label="Customer Name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
          </Field>
          <Field label="Customer CNIC">
            <input aria-label="Customer CNIC" value={customerCnic} onChange={(e) => setCustomerCnic(e.target.value)} />
          </Field>
          <Field label="Customer Phone">
            <input aria-label="Customer Phone" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
          </Field>
        </div>
        <ImageDrop personLabel="Customer" onBytes={setCustomerImage} />
      </div>

      <div className="panel">
        <h3>Guarantor</h3>
        <div className="row">
          <Field label="Guarantor Name" hint="Leave blank if there is no guarantor.">
            <input aria-label="Guarantor Name" value={guarantorName} onChange={(e) => setGuarantorName(e.target.value)} />
          </Field>
          <Field label="Guarantor CNIC">
            <input aria-label="Guarantor CNIC" value={guarantorCnic} onChange={(e) => setGuarantorCnic(e.target.value)} />
          </Field>
        </div>
        {guarantorName.trim() && <ImageDrop personLabel="Guarantor" onBytes={setGuarantorImage} />}
      </div>

      <div className="panel">
        <h3>Sale</h3>
        <div className="row">
          <Field label="Sale Type">
            <select aria-label="Sale Type" value={type} onChange={(e) => setType(e.target.value as SaleType)}>
              <option value="cash">Cash</option>
              <option value="installment">Installment</option>
              <option value="muddat">Muddat Plan</option>
            </select>
          </Field>
          <Field label="Motorcycle">
            <select aria-label="Motorcycle" value={motorcycleId} onChange={(e) => setMotorcycleId(e.target.value)}>
              <option value="">Choose…</option>
              {bikes.map((bike) => (
                <option key={bike.id} value={bike.id}>
                  {bike.company} {bike.model} — {bike.engineNo}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Khata Number">
            <input aria-label="Khata Number" value={khataNumber} onChange={(e) => setKhataNumber(e.target.value)} />
          </Field>
          <Field label="Sale Date">
            <input aria-label="Sale Date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} placeholder="2026-08-05" />
          </Field>
        </div>

        <div className="row">
          <Field label="Sale Price">
            <input aria-label="Sale Price" value={salePrice} onChange={(e) => setSalePrice(e.target.value)} />
          </Field>
          {needsSchedule && (
            <>
              <Field label="Advance">
                <input aria-label="Advance" value={advance} onChange={(e) => setAdvance(e.target.value)} />
              </Field>
              <Field label="Baqaya Raqam" hint="Computed, but you can type over it.">
                <input aria-label="Baqaya Raqam" value={baqaya} onChange={(e) => setBaqayaOverride(e.target.value)} />
              </Field>
            </>
          )}
          <Field label="Payment Method">
            <select aria-label="Payment Method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              <option value="cash">Cash</option>
              <option value="bank">Bank</option>
              <option value="other">Other</option>
            </select>
          </Field>
        </div>

        {needsSchedule && (
          <div className="row">
            <Field label="First Due Date">
              <input aria-label="First Due Date" value={firstDueDate} onChange={(e) => setFirstDueDate(e.target.value)} placeholder="2026-09-05" />
            </Field>
            <Field label="Due Day">
              <input aria-label="Due Day" value={dueDay} onChange={(e) => setDueDay(e.target.value)} placeholder="5" />
            </Field>
            <Field label="Installment Amount" hint="Or give a count instead.">
              <input aria-label="Installment Amount" value={installmentAmount} onChange={(e) => setInstallmentAmount(e.target.value)} />
            </Field>
            <Field label="Number of Installments">
              <input aria-label="Number of Installments" value={installmentCount} onChange={(e) => setInstallmentCount(e.target.value)} />
            </Field>
          </div>
        )}

        <button className="primary" disabled={saving} onClick={() => void createSale()}>
          Create Sale
        </button>
        {error && <p className="error">{error}</p>}
      </div>
    </>
  );
}
```

- [ ] **Step 5: Add the image drop styles**

Append to `src/renderer/styles.css`:

```css
.imagedrop {
  border: 2px dashed var(--line); border-radius: 8px; padding: 14px;
  display: flex; flex-direction: column; gap: 8px; align-items: flex-start;
  background: var(--bg);
}
.imagedrop-active { border-color: var(--accent); background: #eaf1fb; }
.imagedrop-preview { max-height: 150px; border-radius: 4px; }
h3 { margin: 0 0 12px; font-size: 15px; color: var(--muted); }
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npx vitest run src/renderer/screens/NewSale.test.tsx`
Expected: PASS — 12 tests.

- [ ] **Step 7: Commit**

```bash
git add src/renderer/screens/NewSale.tsx src/renderer/screens/NewSale.test.tsx src/renderer/components/ImageDrop.tsx src/renderer/styles.css
git commit -m "feat: new sale screen for cash, installment and Muddat with CNIC capture"
```

---

## Task 21: Account screen

**Files:**
- Create: `src/renderer/screens/Account.tsx`
- Test: `src/renderer/screens/Account.test.tsx`

**Interfaces:**
- Consumes: `api`, `Money`, `StatusPill`, `Field`; `AccountView` from `main/services/payments`.
- Produces: `<Account saleId={number} />`.

Shows the contract, the motorcycle, both people, the full schedule with derived statuses, the payment ledger, and — for a Muddat plan — inline editing of any schedule row.

- [ ] **Step 1: Write the failing test**

Create `src/renderer/screens/Account.test.tsx`:

```tsx
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { Account } from './Account';

function accountView(overrides: Record<string, unknown> = {}) {
  return {
    sale: {
      id: 1, khataNumber: '1042', type: 'installment', motorcycleId: 7, customerId: 11,
      guarantorId: 12, salePrice: 185000, advanceAmount: 40000, openingBaqaya: 145000,
      saleDate: '2026-08-05', dueDay: 5, notes: null, createdAt: '2026-08-05T10:00:00.000Z',
    },
    motorcycle: {
      id: 7, company: 'Honda', model: 'CD70', colour: 'Red',
      engineNo: 'ENG-1', chassisNo: 'CHS-1', costPrice: 150000, salePrice: 185000,
      stockStatus: 'sold', chitStatus: 'pending',
      acquiredOn: '2026-08-01', createdAt: '2026-08-01T10:00:00.000Z',
    },
    customer: {
      id: 11, name: 'Ali Raza', phone: '0300-1234567', address: null,
      cnic: '61101-1234567-1', cnicFrontPath: 'images/person-11.jpg',
      notes: null, createdAt: '2026-08-05T10:00:00.000Z',
    },
    guarantor: {
      id: 12, name: 'Guarantor Sahib', phone: null, address: null,
      cnic: null, cnicFrontPath: null, notes: null, createdAt: '2026-08-05T10:00:00.000Z',
    },
    payments: [
      {
        id: 1, saleId: 1, receiptNo: 'R-0001', amount: 40000,
        paidAt: '2026-08-05T10:00:00.000Z', kind: 'advance', method: 'cash', notes: null,
      },
      {
        id: 2, saleId: 1, receiptNo: 'R-0002', amount: 3000,
        paidAt: '2026-09-12T10:00:00.000Z', kind: 'installment', method: 'cash', notes: null,
      },
    ],
    installments: [
      {
        id: 101, number: 1, dueDate: '2026-09-05', effectiveDueDate: '2026-09-05',
        amount: 8500, allocated: 3000, shortfall: 5500, status: 'overdue', isExtended: false,
      },
      {
        id: 102, number: 2, dueDate: '2026-10-05', effectiveDueDate: '2026-10-05',
        amount: 8500, allocated: 0, shortfall: 8500, status: 'due', isExtended: false,
      },
    ],
    scheduleTotal: 17000,
    totalAllocated: 3000,
    outstanding: 14000,
    unappliedCredit: 0,
    missedCount: 1,
    isDefaulter: false,
    isComplete: false,
    nextDue: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Account screen', () => {
  it('shows the khata number and customer', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Khata 1042')).toBeInTheDocument();
    expect(screen.getByText('Ali Raza')).toBeInTheDocument();
  });

  it('shows the motorcycle and its guarantor', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/Honda CD70/)).toBeInTheDocument();
    expect(screen.getByText('ENG-1')).toBeInTheDocument();
    expect(screen.getByText('Guarantor Sahib')).toBeInTheDocument();
  });

  it('labels the outstanding balance Baqaya Raqam', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Baqaya Raqam')).toBeInTheDocument();
    expect(screen.getByText('Rs 14,000')).toBeInTheDocument();
  });

  it('shows each installment with its derived status', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('Due')).toBeInTheDocument();
  });

  it('shows the shortfall on a partly paid installment', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Rs 5,500')).toBeInTheDocument();
  });

  it('lists the payment ledger including the advance', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText('R-0001')).toBeInTheDocument();
    expect(screen.getByText('R-0002')).toBeInTheDocument();
    expect(screen.getByText('Advance')).toBeInTheDocument();
  });

  it('flags a defaulter account', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView({ isDefaulter: true, missedCount: 2 })),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/Defaulter/)).toBeInTheDocument();
    expect(screen.getByText(/2 missed/)).toBeInTheDocument();
  });

  it('shows a completed account as settled', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(
        accountView({ isComplete: true, outstanding: 0, missedCount: 0 }),
      ),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Settled')).toBeInTheDocument();
  });

  it('shows unapplied credit when the customer has paid ahead', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView({ unappliedCredit: 7500 })),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/Credit in hand/)).toBeInTheDocument();
    expect(screen.getByText('Rs 7,500')).toBeInTheDocument();
  });

  it('offers no schedule editing on an installment sale', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('edits one row of a Muddat schedule', async () => {
    const view = accountView();
    view.sale.type = 'muddat';
    const editInstallment = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view), editInstallment });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    const amount = screen.getByLabelText('Amount for installment 1');
    await userEvent.clear(amount);
    await userEvent.type(amount, '15000');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(editInstallment).toHaveBeenCalledWith({
        installmentId: 101, dueDate: '2026-09-05', amount: 15000,
      });
    });
  });

  it('warns when a Muddat schedule no longer sums to the baqaya', async () => {
    const view = accountView({ scheduleTotal: 20000 });
    view.sale.type = 'muddat';
    view.sale.openingBaqaya = 17000;
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view) });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/Schedule total .* differs from Baqaya Raqam/)).toBeInTheDocument();
  });

  it('shows a placeholder when a CNIC image is missing', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText('No CNIC image')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/screens/Account.test.tsx`
Expected: FAIL — cannot resolve `./Account`.

- [ ] **Step 3: Write the Account screen**

Create `src/renderer/screens/Account.tsx`:

```tsx
import { useCallback, useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { StatusPill } from '../components/StatusPill';
import type { AccountView } from '../../main/services/payments';
import type { PersonRow } from '../../main/repositories/people';

const KIND_LABELS: Record<string, string> = {
  advance: 'Advance',
  installment: 'Installment',
  opening_balance: 'Opening Balance',
};

function Person({ role, person }: { role: string; person: PersonRow | null }): JSX.Element {
  if (!person) {
    return (
      <div>
        <div className="field-label">{role}</div>
        <div className="empty">None</div>
      </div>
    );
  }
  return (
    <div>
      <div className="field-label">{role}</div>
      <div><strong>{person.name}</strong></div>
      {person.cnic && <div className="field-hint">{person.cnic}</div>}
      {person.phone && <div className="field-hint">{person.phone}</div>}
      {!person.cnicFrontPath && <div className="field-hint">No CNIC image</div>}
    </div>
  );
}

export function Account({ saleId }: { saleId: number }): JSX.Element {
  const [view, setView] = useState<AccountView | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [draftDate, setDraftDate] = useState('');
  const [draftAmount, setDraftAmount] = useState('');

  const reload = useCallback(async () => {
    setView(await api.getAccount({ saleId }));
  }, [saleId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  if (!view) return <p className="empty">Loading…</p>;

  const isMuddat = view.sale.type === 'muddat';
  const scheduleMismatch = isMuddat && view.scheduleTotal !== view.sale.openingBaqaya;

  async function saveRow(installmentId: number): Promise<void> {
    await api.editInstallment({
      installmentId,
      dueDate: draftDate,
      amount: Number(draftAmount),
    });
    setEditing(null);
    await reload();
  }

  return (
    <>
      <h2>Khata {view.sale.khataNumber}</h2>

      <div className="panel">
        <div className="row">
          <Person role="Customer" person={view.customer} />
          <Person role="Guarantor" person={view.guarantor} />
          <div>
            <div className="field-label">Motorcycle</div>
            <div><strong>{view.motorcycle.company} {view.motorcycle.model}</strong></div>
            <div className="field-hint">{view.motorcycle.engineNo}</div>
            <div className="field-hint">{view.motorcycle.chassisNo}</div>
            <div className="field-hint">
              Chit {view.motorcycle.chitStatus === 'received' ? 'received' : 'pending'}
            </div>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="row">
          <div>
            <div className="field-label">Sale Price</div>
            <Money amount={view.sale.salePrice} />
          </div>
          <div>
            <div className="field-label">Advance</div>
            <Money amount={view.sale.advanceAmount} />
          </div>
          <div>
            <div className="field-label">Baqaya Raqam</div>
            <strong><Money amount={view.outstanding} /></strong>
          </div>
          <div>
            <div className="field-label">Status</div>
            {view.isComplete ? (
              <strong>Settled</strong>
            ) : view.isDefaulter ? (
              <strong className="error">Defaulter — {view.missedCount} missed</strong>
            ) : (
              <span>{view.missedCount} missed</span>
            )}
          </div>
        </div>

        {view.unappliedCredit > 0 && (
          <p className="field-hint">
            Credit in hand: <Money amount={view.unappliedCredit} />
          </p>
        )}
        {scheduleMismatch && (
          <p className="error">
            Schedule total (Rs {view.scheduleTotal.toLocaleString('en-PK')}) differs from
            Baqaya Raqam (Rs {view.sale.openingBaqaya.toLocaleString('en-PK')}).
          </p>
        )}
      </div>

      {view.installments.length > 0 && (
        <div className="panel">
          <h3>Payment Schedule</h3>
          <table>
            <thead>
              <tr>
                <th>#</th><th>Due Date</th>
                <th className="num">Amount</th><th className="num">Paid</th>
                <th className="num">Shortfall</th><th>Status</th>
                {isMuddat && <th />}
              </tr>
            </thead>
            <tbody>
              {view.installments.map((row) => (
                <tr key={row.id}>
                  <td>{row.number}</td>
                  <td>
                    {editing === row.id ? (
                      <input
                        aria-label={`Due date for installment ${row.number}`}
                        value={draftDate}
                        onChange={(e) => setDraftDate(e.target.value)}
                      />
                    ) : (
                      <>
                        {row.effectiveDueDate}
                        {row.isExtended && <span className="field-hint"> (extended)</span>}
                      </>
                    )}
                  </td>
                  <td className="num">
                    {editing === row.id ? (
                      <input
                        aria-label={`Amount for installment ${row.number}`}
                        value={draftAmount}
                        onChange={(e) => setDraftAmount(e.target.value)}
                      />
                    ) : (
                      <Money amount={row.amount} />
                    )}
                  </td>
                  <td className="num"><Money amount={row.allocated} /></td>
                  <td className="num">
                    {row.shortfall > 0 ? <Money amount={row.shortfall} /> : '—'}
                  </td>
                  <td><StatusPill status={row.status} /></td>
                  {isMuddat && (
                    <td>
                      {editing === row.id ? (
                        <button onClick={() => void saveRow(row.id)}>Save</button>
                      ) : (
                        <button
                          onClick={() => {
                            setEditing(row.id);
                            setDraftDate(row.dueDate);
                            setDraftAmount(String(row.amount));
                          }}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel">
        <h3>Payment History</h3>
        <table>
          <thead>
            <tr>
              <th>Receipt No</th><th>Date</th><th>Type</th>
              <th>Method</th><th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {view.payments.map((payment) => (
              <tr key={payment.id}>
                <td>{payment.receiptNo}</td>
                <td>{payment.paidAt.slice(0, 10)}</td>
                <td>{KIND_LABELS[payment.kind]}</td>
                <td>{payment.method}</td>
                <td className="num"><Money amount={payment.amount} /></td>
              </tr>
            ))}
            {view.payments.length === 0 && (
              <tr><td colSpan={5} className="empty">No payments recorded yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/renderer/screens/Account.test.tsx`
Expected: PASS — 13 tests.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/screens/Account.tsx src/renderer/screens/Account.test.tsx
git commit -m "feat: account screen with schedule, ledger and Muddat row editing"
```

---

## Task 22: Record Payment screen

**Files:**
- Create: `src/renderer/screens/RecordPayment.tsx`
- Test: `src/renderer/screens/RecordPayment.test.tsx`

**Interfaces:**
- Consumes: `api`, `Money`, `Field`.
- Produces: `<RecordPayment onOpenAccount={(saleId: number) => void} />`.

Search for the account, enter the amount, save. The receipt prints straight after, because a payment with no receipt is not usable at a counter.

- [ ] **Step 1: Write the failing test**

Create `src/renderer/screens/RecordPayment.test.tsx`:

```tsx
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { RecordPayment } from './RecordPayment';

const hits = [
  { entity: 'sale' as const, entityId: 1, saleId: 1, label: 'Khata 1042 — Ali Raza' },
];

const afterPayment = {
  paymentId: 9,
  receiptNo: 'R-0007',
  account: {
    sale: { khataNumber: '1042' },
    customer: { name: 'Ali Raza' },
    outstanding: 92500,
    isComplete: false,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('RecordPayment screen', () => {
  it('searches for the account to pay against', async () => {
    const search = vi.fn().mockResolvedValue(hits);
    installMockApi({ search });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');

    await waitFor(() => expect(search).toHaveBeenCalledWith({ query: '1042' }));
    expect(await screen.findByText('Khata 1042 — Ali Raza')).toBeInTheDocument();
  });

  it('records a payment against the chosen account', async () => {
    const recordPayment = vi.fn().mockResolvedValue(afterPayment);
    installMockApi({ search: vi.fn().mockResolvedValue(hits), recordPayment });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    await waitFor(() => {
      expect(recordPayment).toHaveBeenCalledWith({
        saleId: 1, amount: 8500, method: 'cash', notes: null,
      });
    });
  });

  it('shows the receipt number and new balance after saving', async () => {
    installMockApi({
      search: vi.fn().mockResolvedValue(hits),
      recordPayment: vi.fn().mockResolvedValue(afterPayment),
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    expect(await screen.findByText(/R-0007/)).toBeInTheDocument();
    expect(screen.getByText('Rs 92,500')).toBeInTheDocument();
  });

  it('prints the receipt automatically', async () => {
    const printReceipt = vi.fn().mockResolvedValue(undefined);
    installMockApi({
      search: vi.fn().mockResolvedValue(hits),
      recordPayment: vi.fn().mockResolvedValue(afterPayment),
      printReceipt,
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    await waitFor(() => expect(printReceipt).toHaveBeenCalledWith({ paymentId: 9 }));
  });

  it('still reports success when printing fails', async () => {
    installMockApi({
      search: vi.fn().mockResolvedValue(hits),
      recordPayment: vi.fn().mockResolvedValue(afterPayment),
      printReceipt: vi.fn().mockRejectedValue(new Error('No printer found')),
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    // The money is recorded; only the printout failed.
    expect(await screen.findByText(/R-0007/)).toBeInTheDocument();
    expect(screen.getByText(/No printer found/)).toBeInTheDocument();
  });

  it('lets the user choose a payment method', async () => {
    const recordPayment = vi.fn().mockResolvedValue(afterPayment);
    installMockApi({ search: vi.fn().mockResolvedValue(hits), recordPayment });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.selectOptions(screen.getByLabelText('Method'), 'bank');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    await waitFor(() => {
      expect(recordPayment).toHaveBeenCalledWith(expect.objectContaining({ method: 'bank' }));
    });
  });

  it('will not record without an account selected', async () => {
    installMockApi({});
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Record Payment' })).toBeDisabled();
  });

  it('shows the error and keeps the amount when recording fails', async () => {
    installMockApi({
      search: vi.fn().mockResolvedValue(hits),
      recordPayment: vi.fn().mockRejectedValue(new Error('Payment must be at least 1 rupee')),
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    expect(await screen.findByText(/at least 1 rupee/)).toBeInTheDocument();
    expect(screen.getByLabelText('Amount')).toHaveValue('8500');
  });

  it('opens the full account from the confirmation', async () => {
    const onOpenAccount = vi.fn();
    installMockApi({
      search: vi.fn().mockResolvedValue(hits),
      recordPayment: vi.fn().mockResolvedValue(afterPayment),
    });
    render(<RecordPayment onOpenAccount={onOpenAccount} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Open Account' }));

    expect(onOpenAccount).toHaveBeenCalledWith(1);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/screens/RecordPayment.test.tsx`
Expected: FAIL — cannot resolve `./RecordPayment`.

- [ ] **Step 3: Write the Record Payment screen**

Create `src/renderer/screens/RecordPayment.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { Field } from '../components/Field';
import type { SearchHit } from '../../main/repositories/searchIndex';
import type { PaymentMethod } from '../../main/domain/types';

interface Confirmation {
  receiptNo: string;
  saleId: number;
  outstanding: number;
  isComplete: boolean;
  printError: string | null;
}

export function RecordPayment({
  onOpenAccount,
}: {
  onOpenAccount: (saleId: number) => void;
}): JSX.Element {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [selected, setSelected] = useState<SearchHit | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  useEffect(() => {
    if (!query.trim()) {
      setHits([]);
      return;
    }
    void api.search({ query }).then((results) =>
      setHits(results.filter((hit) => hit.saleId !== null)),
    );
  }, [query]);

  async function record(): Promise<void> {
    if (!selected?.saleId) return;

    setError(null);
    setSaving(true);

    try {
      const result = await api.recordPayment({
        saleId: selected.saleId,
        amount: Number(amount),
        method,
        notes: notes.trim() || null,
      });

      // The money is saved at this point. A printer failure must not read as
      // a failed payment, so it is reported separately.
      let printError: string | null = null;
      try {
        await api.printReceipt({ paymentId: result.paymentId });
      } catch (err) {
        printError = err instanceof Error ? err.message : String(err);
      }

      setConfirmation({
        receiptNo: result.receiptNo,
        saleId: selected.saleId,
        outstanding: result.account.outstanding,
        isComplete: result.account.isComplete,
        printError,
      });
      setAmount('');
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <h2>Record Payment</h2>

      <div className="panel">
        <Field label="Find Account" hint="Khata number, customer name, CNIC or phone.">
          <input
            aria-label="Find Account"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(null);
              setConfirmation(null);
            }}
          />
        </Field>

        {!selected &&
          hits.map((hit) => (
            <button
              key={`${hit.entity}-${hit.entityId}`}
              className="hit"
              onClick={() => {
                setSelected(hit);
                setHits([]);
              }}
            >
              {hit.label}
            </button>
          ))}

        {selected && <p><strong>{selected.label}</strong></p>}
      </div>

      <div className="panel">
        <div className="row">
          <Field label="Amount">
            <input aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Method">
            <select aria-label="Method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              <option value="cash">Cash</option>
              <option value="bank">Bank</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Notes">
            <input aria-label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>

        <button
          className="primary"
          disabled={!selected || saving}
          onClick={() => void record()}
        >
          Record Payment
        </button>
        {error && <p className="error">{error}</p>}
      </div>

      {confirmation && (
        <div className="panel">
          <h3>Receipt {confirmation.receiptNo}</h3>
          <p>
            Baqaya Raqam: <Money amount={confirmation.outstanding} />
            {confirmation.isComplete && <strong> — account settled</strong>}
          </p>
          {confirmation.printError && (
            <p className="error">
              Payment saved, but the receipt did not print: {confirmation.printError}
            </p>
          )}
          <button onClick={() => onOpenAccount(confirmation.saleId)}>Open Account</button>
        </div>
      )}
    </>
  );
}
```

- [ ] **Step 4: Add the search hit style**

Append to `src/renderer/styles.css`:

```css
.hit {
  display: block; width: 100%; text-align: left; padding: 9px 10px;
  border: 1px solid var(--line); border-radius: 6px; background: #fff;
  margin-bottom: 4px; font-size: 14px; cursor: pointer;
}
.hit:hover { border-color: var(--accent); }
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx vitest run src/renderer/screens/RecordPayment.test.tsx`
Expected: PASS — 9 tests.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/screens/RecordPayment.tsx src/renderer/screens/RecordPayment.test.tsx src/renderer/styles.css
git commit -m "feat: record payment screen with automatic receipt printing"
```

---

## Task 23: Search and Settings screens

**Files:**
- Create: `src/renderer/screens/Search.tsx`, `src/renderer/screens/Settings.tsx`
- Test: `src/renderer/screens/Search.test.tsx`, `src/renderer/screens/Settings.test.tsx`

**Interfaces:**
- Consumes: `api`, `Field`.
- Produces: `<Search onOpenAccount={(saleId: number) => void} />`, `<Settings />`.

Settings in Phase 1 covers the showroom details and receipt prefix used by printing, plus the defaulter threshold. Backup settings arrive in Phase 4.

- [ ] **Step 1: Write the failing tests**

Create `src/renderer/screens/Search.test.tsx`:

```tsx
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { Search } from './Search';

const results = [
  { entity: 'person' as const, entityId: 11, saleId: null, label: 'Ali Raza' },
  { entity: 'sale' as const, entityId: 1, saleId: 1, label: 'Khata 1042 — Ali Raza' },
  { entity: 'motorcycle' as const, entityId: 7, saleId: null, label: 'Honda CD70 — ENG-1' },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Search screen', () => {
  it('searches as the user types', async () => {
    const search = vi.fn().mockResolvedValue(results);
    installMockApi({ search });
    render(<Search onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');

    await waitFor(() => expect(search).toHaveBeenCalledWith({ query: 'Ali' }));
  });

  it('shows people, sales and motorcycles together', async () => {
    installMockApi({ search: vi.fn().mockResolvedValue(results) });
    render(<Search onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');

    expect(await screen.findByText('Ali Raza')).toBeInTheDocument();
    expect(screen.getByText('Khata 1042 — Ali Raza')).toBeInTheDocument();
    expect(screen.getByText('Honda CD70 — ENG-1')).toBeInTheDocument();
  });

  it('labels what kind of record each hit is', async () => {
    installMockApi({ search: vi.fn().mockResolvedValue(results) });
    render(<Search onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');

    expect(await screen.findByText('Customer')).toBeInTheDocument();
    expect(screen.getByText('Sale')).toBeInTheDocument();
    expect(screen.getByText('Motorcycle')).toBeInTheDocument();
  });

  it('opens the account for a hit that has one', async () => {
    const onOpenAccount = vi.fn();
    installMockApi({ search: vi.fn().mockResolvedValue(results) });
    render(<Search onOpenAccount={onOpenAccount} />);

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));

    expect(onOpenAccount).toHaveBeenCalledWith(1);
  });

  it('searches nothing for a blank box', async () => {
    const search = vi.fn().mockResolvedValue([]);
    installMockApi({ search });
    render(<Search onOpenAccount={vi.fn()} />);

    expect(search).not.toHaveBeenCalled();
  });

  it('says so when nothing matches', async () => {
    installMockApi({ search: vi.fn().mockResolvedValue([]) });
    render(<Search onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'zzzz');

    expect(await screen.findByText(/Nothing found/)).toBeInTheDocument();
  });
});
```

Create `src/renderer/screens/Settings.test.tsx`:

```tsx
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { Settings } from './Settings';

const settings = {
  showroom_name: 'Danyal Motors',
  showroom_address: 'Main Bazaar, Peshawar',
  showroom_phone: '091-1234567',
  receipt_prefix: 'R-',
  receipt_counter: '42',
  defaulter_threshold: '2',
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Settings screen', () => {
  it('loads the current values', async () => {
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings) });
    render(<Settings />);

    expect(await screen.findByLabelText('Showroom Name')).toHaveValue('Danyal Motors');
    expect(screen.getByLabelText('Defaulter Threshold')).toHaveValue('2');
  });

  it('saves a changed showroom name', async () => {
    const setSetting = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings), setSetting });
    render(<Settings />);

    const name = await screen.findByLabelText('Showroom Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Danyal Motors & Sons');
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    await waitFor(() => {
      expect(setSetting).toHaveBeenCalledWith({
        key: 'showroom_name', value: 'Danyal Motors & Sons',
      });
    });
  });

  it('saves a changed defaulter threshold', async () => {
    const setSetting = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings), setSetting });
    render(<Settings />);

    const threshold = await screen.findByLabelText('Defaulter Threshold');
    await userEvent.clear(threshold);
    await userEvent.type(threshold, '3');
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    await waitFor(() => {
      expect(setSetting).toHaveBeenCalledWith({ key: 'defaulter_threshold', value: '3' });
    });
  });

  it('shows the next receipt number without letting it be edited', async () => {
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings) });
    render(<Settings />);

    expect(await screen.findByText('R-0043')).toBeInTheDocument();
  });

  it('confirms when settings are saved', async () => {
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings) });
    render(<Settings />);

    await screen.findByLabelText('Showroom Name');
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    expect(await screen.findByText('Saved.')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/renderer/screens/Search.test.tsx src/renderer/screens/Settings.test.tsx`
Expected: FAIL — cannot resolve `./Search`.

- [ ] **Step 3: Write the Search screen**

Create `src/renderer/screens/Search.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Field } from '../components/Field';
import type { SearchHit } from '../../main/repositories/searchIndex';

const ENTITY_LABELS: Record<SearchHit['entity'], string> = {
  person: 'Customer',
  sale: 'Sale',
  motorcycle: 'Motorcycle',
  payment: 'Receipt',
};

export function Search({
  onOpenAccount,
}: {
  onOpenAccount: (saleId: number) => void;
}): JSX.Element {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    if (!query.trim()) {
      setHits([]);
      setSearched(false);
      return;
    }
    void api.search({ query }).then((results) => {
      setHits(results);
      setSearched(true);
    });
  }, [query]);

  return (
    <>
      <h2>Search</h2>

      <div className="panel">
        <Field
          label="Search"
          hint="Customer name, CNIC, phone, engine number, chassis number, khata number or receipt number."
        >
          <input aria-label="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
        </Field>
      </div>

      <div className="panel">
        {hits.map((hit) => (
          <button
            key={`${hit.entity}-${hit.entityId}`}
            className="hit"
            disabled={hit.saleId === null}
            onClick={() => hit.saleId !== null && onOpenAccount(hit.saleId)}
          >
            <span className="field-hint">{ENTITY_LABELS[hit.entity]}</span>
            <div>{hit.label}</div>
          </button>
        ))}

        {searched && hits.length === 0 && (
          <p className="empty">Nothing found for that search.</p>
        )}
        {!searched && <p className="empty">Start typing to search.</p>}
      </div>
    </>
  );
}
```

- [ ] **Step 4: Write the Settings screen**

Create `src/renderer/screens/Settings.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Field } from '../components/Field';

const EDITABLE = [
  { key: 'showroom_name', label: 'Showroom Name' },
  { key: 'showroom_address', label: 'Showroom Address' },
  { key: 'showroom_phone', label: 'Showroom Phone' },
  { key: 'receipt_prefix', label: 'Receipt Prefix' },
  { key: 'defaulter_threshold', label: 'Defaulter Threshold' },
] as const;

export function Settings(): JSX.Element {
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void api.getSettings().then(setValues);
  }, []);

  if (!values) return <p className="empty">Loading…</p>;

  const nextReceipt = `${values.receipt_prefix}${String(
    Number(values.receipt_counter) + 1,
  ).padStart(4, '0')}`;

  async function save(): Promise<void> {
    for (const { key } of EDITABLE) {
      await api.setSetting({ key, value: values![key] });
    }
    setSaved(true);
  }

  return (
    <>
      <h2>Settings</h2>

      <div className="panel">
        {EDITABLE.map(({ key, label }) => (
          <Field
            key={key}
            label={label}
            hint={
              key === 'defaulter_threshold'
                ? 'How many overdue installments before an account counts as a defaulter.'
                : undefined
            }
          >
            <input
              aria-label={label}
              value={values[key]}
              onChange={(e) => {
                setValues({ ...values, [key]: e.target.value });
                setSaved(false);
              }}
            />
          </Field>
        ))}

        <Field label="Next Receipt Number" hint="Assigned automatically; not editable.">
          <div>{nextReceipt}</div>
        </Field>

        <button className="primary" onClick={() => void save()}>Save Settings</button>
        {saved && <p className="field-hint">Saved.</p>}
      </div>
    </>
  );
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run src/renderer`
Expected: PASS — 53 tests across the renderer.

- [ ] **Step 6: Run the whole suite**

Run: `npx vitest run`
Expected: PASS — 260 tests.

- [ ] **Step 7: Commit**

```bash
git add src/renderer/screens/Search.tsx src/renderer/screens/Search.test.tsx src/renderer/screens/Settings.tsx src/renderer/screens/Settings.test.tsx
git commit -m "feat: universal search and settings screens"
```

---

## Task 24: End-to-end walkthrough and Windows packaging

**Files:**
- Create: `src/main/e2e/showroom.e2e.test.ts`, `electron-builder.yml`
- Modify: `package.json`
- Test: `src/main/e2e/showroom.e2e.test.ts`

**Interfaces:**
- Consumes: every service from Tasks 11–13.
- Produces: a packaged `Showroom Setup <version>.exe`.

The walkthrough drives the real services against a real SQLite database — no mocks, no Electron. It proves the pieces agree with each other, which unit tests cannot.

- [ ] **Step 1: Write the failing walkthrough**

Create `src/main/e2e/showroom.e2e.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { searchIndex } from '../repositories/searchIndex';
import { createPerson } from '../services/people';
import { addMotorcycleBatch, listStock, receiveChit } from '../services/stock';
import { createSale } from '../services/sales';
import { recordPayment, getAccount } from '../services/payments';

let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);
});

describe('a full showroom day', () => {
  it('takes a bike from delivery through sale, arrears and settlement', () => {
    // 1. Three bikes arrive on one delivery note.
    const bikeIds = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70', colour: 'Red',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [
        { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
        { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
        { engineNo: 'ENG-3', chassisNo: 'CHS-3' },
      ],
      '2026-08-01T09:00:00.000Z',
    );
    expect(listStock(db, { stockStatus: 'available' })).toHaveLength(3);
    expect(listStock(db, { chitStatus: 'pending' })).toHaveLength(3);

    // 2. Ali buys one on installments with a guarantor.
    const customerId = createPerson(
      db,
      { name: 'Ali Raza', cnic: '61101-1234567-1', phone: '0300-1234567' },
      '2026-08-05T10:00:00.000Z',
    );
    const guarantorId = createPerson(
      db, { name: 'Guarantor Sahib' }, '2026-08-05T10:00:00.000Z',
    );

    const { saleId, advanceReceiptNo } = createSale(
      db,
      {
        khataNumber: '1042',
        type: 'installment',
        motorcycleId: bikeIds[0],
        customerId,
        guarantorId,
        salePrice: 185000,
        advanceAmount: 160000,
        saleDate: '2026-08-05',
        method: 'cash',
        firstDueDate: '2026-09-05',
        dueDay: 5,
        installmentAmount: 8500,
      },
      '2026-08-05T10:00:00.000Z',
    );

    // Baqaya 25,000 => two rows of 8,500 plus a final row of 8,000.
    expect(advanceReceiptNo).toBe('R-0001');
    expect(listStock(db, { stockStatus: 'available' })).toHaveLength(2);

    let account = getAccount(db, saleId, '2026-08-06');
    expect(account.installments).toHaveLength(3);
    expect(account.outstanding).toBe(25000);
    expect(account.installments[2].amount).toBe(8000);

    // 3. He pays the first installment in full, on time.
    const first = recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T14:00:00.000Z' },
      '2026-09-05',
    );
    expect(first.receiptNo).toBe('R-0002');
    expect(first.account.installments[0].status).toBe('paid');
    expect(first.account.outstanding).toBe(16500);

    // 4. The second is only part paid, and then falls behind.
    recordPayment(
      db,
      { saleId, amount: 3000, method: 'cash', paidAt: '2026-10-05T11:00:00.000Z' },
      '2026-10-05',
    );

    account = getAccount(db, saleId, '2026-10-05');
    expect(account.installments[1].status).toBe('partial');
    expect(account.installments[1].shortfall).toBe(5500);
    expect(account.isDefaulter).toBe(false);

    // 5. By late November two installments are overdue — a defaulter.
    account = getAccount(db, saleId, '2026-11-25');
    expect(account.installments[1].status).toBe('overdue');
    expect(account.installments[2].status).toBe('overdue');
    expect(account.missedCount).toBe(2);
    expect(account.isDefaulter).toBe(true);

    // 6. He clears everything with one payment, plus extra.
    const final = recordPayment(
      db,
      { saleId, amount: 15000, method: 'bank', paidAt: '2026-11-26T10:00:00.000Z' },
      '2026-11-26',
    );

    expect(final.account.outstanding).toBe(0);
    expect(final.account.unappliedCredit).toBe(1500);
    expect(final.account.isComplete).toBe(true);
    expect(final.account.isDefaulter).toBe(false);
    expect(final.account.installments.every((i) => i.status === 'paid')).toBe(true);

    // 7. The chit finally arrives for the sold bike.
    receiveChit(db, bikeIds[0]);
    expect(listStock(db, { chitStatus: 'pending' })).toHaveLength(2);

    // 8. Every record is findable, and the ledger holds four payments.
    expect(searchIndex(db, '1042')[0].saleId).toBe(saleId);
    expect(searchIndex(db, '6110112345671')).toHaveLength(1);
    expect(searchIndex(db, 'ENG-1').length).toBeGreaterThan(0);
    expect(searchIndex(db, 'R-0002')[0].saleId).toBe(saleId);
    expect(final.account.payments).toHaveLength(4);
  });

  it('settles a cash sale immediately and leaves no schedule', () => {
    const [motorcycleId] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-9', chassisNo: 'CHS-9' }],
      '2026-08-01T09:00:00.000Z',
    );
    const customerId = createPerson(db, { name: 'Cash Buyer' }, '2026-08-05T10:00:00.000Z');

    const { saleId } = createSale(
      db,
      {
        khataNumber: '1099', type: 'cash', motorcycleId, customerId,
        salePrice: 185000, advanceAmount: 185000,
        saleDate: '2026-08-05', method: 'cash',
      },
      '2026-08-05T10:00:00.000Z',
    );

    const account = getAccount(db, saleId, '2026-08-05');
    expect(account.installments).toHaveLength(0);
    expect(account.isComplete).toBe(true);
    expect(account.outstanding).toBe(0);
    expect(account.payments[0].amount).toBe(185000);
  });

  it('keeps a returning customer on one record across both purchases', () => {
    const bikeIds = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [
        { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
        { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
      ],
      '2026-08-01T09:00:00.000Z',
    );
    const customerId = createPerson(db, { name: 'Repeat Customer' }, '2026-08-05T10:00:00.000Z');

    const firstSale = createSale(
      db,
      {
        khataNumber: '2001', type: 'cash', motorcycleId: bikeIds[0], customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2026-08-05', method: 'cash',
      },
      '2026-08-05T10:00:00.000Z',
    );
    const secondSale = createSale(
      db,
      {
        khataNumber: '2002', type: 'cash', motorcycleId: bikeIds[1], customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2027-01-10', method: 'cash',
      },
      '2027-01-10T10:00:00.000Z',
    );

    expect(getAccount(db, firstSale.saleId, '2027-01-10').customer.id).toBe(customerId);
    expect(getAccount(db, secondSale.saleId, '2027-01-10').customer.id).toBe(customerId);
  });
});
```

- [ ] **Step 2: Run the walkthrough to verify it fails, then passes**

Run: `npx vitest run src/main/e2e`
Expected: FAIL first if any service disagrees with another. Fix the disagreement — this test exists precisely to surface it — then expect PASS, 3 tests.

- [ ] **Step 3: Write the packaging config**

Create `electron-builder.yml`:

```yaml
appId: com.danyal.showroom
productName: Showroom
directories:
  output: release
  buildResources: build
files:
  - dist/**/*
  - package.json
win:
  target:
    - target: nsis
      arch: [x64]
nsis:
  oneClick: false
  perMachine: false
  allowToChangeInstallationDirectory: true
  createDesktopShortcut: true
  shortcutName: Showroom
```

- [ ] **Step 4: Build the installer**

Run: `npm run dist`
Expected: `release/Showroom Setup 1.0.0.exe` exists.

- [ ] **Step 5: Verify the packaged app by hand**

Install and launch it, then confirm each of these:

1. The window opens with the navigation on the left.
2. **Stock → Add Stock** — enter Honda / CD70 / Red, cost 150000, sale 185000, acquired 2026-08-01, and paste two `ENG,CHS` lines. Both appear in the table as Available and chit Pending.
3. **New Sale** — installment, customer Ali Raza with CNIC, pick a bike, khata 1042, price 185000, advance 40000. Confirm Baqaya Raqam shows 145000. First due 2026-09-05, due day 5, installment 8500. Create.
4. The Account screen opens showing 18 installments, the last one 5,500.
5. **Record Payment** — search `1042`, pay 8500. A print dialog appears and the receipt shows the showroom name, `Khata Number`, and `Baqaya Raqam`.
6. Reopen the account: installment 1 is **Paid**, the ledger holds the advance and the payment.
7. **Search** — find the customer by name, by CNIC without dashes, and the bike by engine number.
8. **Settings** — change the showroom name, save, take another payment, and confirm the new name prints.
9. Close and reopen the app. Every record is still there.

- [ ] **Step 6: Commit**

```bash
git add src/main/e2e electron-builder.yml package.json
git commit -m "feat: end-to-end walkthrough and Windows installer packaging"
```

---

## Phase 1 done

At this point the showroom can record stock, make all three kinds of sale, take payments with correct allocation, print receipts, and find anything. What it cannot yet do: chase defaulters (Phase 2), see its finances (Phase 3), or back itself up (Phase 4).

**Do not put real showroom data in a Phase 1 build.** There is no backup until Phase 4. Use it with test data, gather the owner's corrections, and feed them into the Phase 2 plan.
