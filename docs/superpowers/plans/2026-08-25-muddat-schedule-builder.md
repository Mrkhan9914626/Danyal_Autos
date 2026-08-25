# Muddat Schedule Builder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the auto-generated monthly schedule used for Muddat sales with a schedule staff build by hand (one row per negotiated installment) at contract time, enforce that it reconciles with the baqaya before the sale can be saved, and remove the now-obsolete post-creation row-editing feature.

**Architecture:** A new pure domain function (`scheduleFromRows`) validates and sorts hand-entered rows exactly the way the existing generators build a monthly schedule. The service layer branches `buildSchedule` on sale type instead of using one generator for both installment and Muddat sales. The New Sale screen gains a dynamic add/remove row builder for Muddat only. Once creation is strict, the Account screen's post-creation row editor and schedule-mismatch banner become unreachable dead code and are deleted, along with their IPC channel and repository primitive.

**Tech Stack:** Electron main process (TypeScript, better-sqlite3, zod), React renderer, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-08-25-muddat-schedule-builder-design.md`

## Global Constraints

- Money is always whole rupees — no floats, no decimals (`src/main/domain/money.ts`).
- Rupee amounts in error/UI text are formatted with `.toLocaleString('en-PK')` (produces `"145,000"` style grouping), matching every existing money-in-text message in this codebase.
- `tsconfig.json` has `noUncheckedIndexedAccess: true` and `exactOptionalPropertyTypes: true` — avoid raw array indexing where a `.map`/`.filter` callback will do, and never assign `undefined` to an optional field explicitly (omit the key instead).
- Follow the existing mutually-exclusive-fields validation style already used in `buildSchedule` (throw a descriptive `Error`, don't silently ignore extra fields).

---

## Task 1: Domain — `scheduleFromRows`

**Files:**
- Modify: `src/main/domain/schedule.ts`
- Test: `src/main/domain/schedule.test.ts`

**Interfaces:**
- Produces: `scheduleFromRows(rows: { dueDate: IsoDate; amount: number }[], baqaya: number): ScheduleRow[]` — exported from `src/main/domain/schedule.ts`, alongside the existing `generateScheduleByAmount` and `generateScheduleByCount`. `ScheduleRow` is the existing `{ number: number; dueDate: IsoDate; amount: number }` type already exported from this file.

- [x] **Step 1: Write the failing tests**

Add to `src/main/domain/schedule.test.ts`, after the existing `import` line (`import { generateScheduleByAmount, generateScheduleByCount } from './schedule';` becomes `import { generateScheduleByAmount, generateScheduleByCount, scheduleFromRows } from './schedule';`), and append a new `describe` block at the end of the file:

```ts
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

  it('rejects a zero baqaya', () => {
    expect(() =>
      scheduleFromRows([{ dueDate: '2026-09-10', amount: 50000 }], 0),
    ).toThrow('Baqaya Raqam must be at least 1 rupee');
  });
});
```

- [x] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/main/domain/schedule.test.ts`
Expected: FAIL — `scheduleFromRows is not a function` (or a TypeScript error that it doesn't exist).

- [x] **Step 3: Implement `scheduleFromRows`**

In `src/main/domain/schedule.ts`, add `sumRupees` to the import from `./money` (new import line, since this file currently imports nothing from `./money`):

```ts
import type { IsoDate } from './types';
import { monthlyDueDates } from './dates';
import { sumRupees } from './money';
```

Then append this function at the end of the file:

```ts
/**
 * Muddat schedules are negotiated per customer, so every row is hand-entered
 * rather than generated. Rows are sorted by due date before numbering so
 * staff don't have to enter them in chronological order.
 */
export function scheduleFromRows(
  rows: { dueDate: IsoDate; amount: number }[],
  baqaya: number,
): ScheduleRow[] {
  assertBaqaya(baqaya);

  if (rows.length === 0) {
    throw new Error('A Muddat schedule needs at least one installment');
  }
  for (const row of rows) {
    if (!Number.isInteger(row.amount) || row.amount < 1) {
      throw new Error('Every installment amount must be at least 1 rupee');
    }
  }

  const total = sumRupees(rows.map((row) => row.amount));
  if (total !== baqaya) {
    throw new Error(
      `Schedule totals Rs ${total.toLocaleString('en-PK')} but the baqaya is Rs ${baqaya.toLocaleString('en-PK')}`,
    );
  }

  const sorted = [...rows].sort((a, b) =>
    a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0,
  );
  return sorted.map((row, i) => ({ number: i + 1, dueDate: row.dueDate, amount: row.amount }));
}
```

- [x] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/main/domain/schedule.test.ts`
Expected: PASS, all tests in the file including the five new ones.

- [x] **Step 5: Commit**

```bash
git add src/main/domain/schedule.ts src/main/domain/schedule.test.ts
git commit -m "feat: add scheduleFromRows for hand-built Muddat schedules"
```

---

## Task 2: Service layer — row-based Muddat sale creation

**Files:**
- Modify: `src/main/services/sales.ts`
- Test: `src/main/services/sales.test.ts`

**Interfaces:**
- Consumes: `scheduleFromRows(rows, baqaya): ScheduleRow[]` from Task 1 (`src/main/domain/schedule.ts`).
- Produces: `CreateSaleInput` gains an `installments?: { dueDate: IsoDate; amount: number }[]` field. `src/renderer/ipc.ts` imports `CreateSaleInput` as a type directly from this file, so the renderer's `createSale` payload type picks up the new field automatically — no renderer file needs editing for this task.

- [x] **Step 1: Write the failing tests**

In `src/main/services/sales.test.ts`, replace the entire `describe('createSale — muddat', ...)` block (currently lines 248-278) with:

```ts
describe('createSale — muddat', () => {
  function muddatSale(overrides: Partial<CreateSaleInput> = {}): CreateSaleInput {
    return {
      khataNumber: '1188',
      type: 'muddat',
      motorcycleId,
      customerId,
      salePrice: 185000,
      advanceAmount: 55000,
      saleDate: '2026-08-10',
      method: 'cash',
      installments: [
        { dueDate: '2026-09-10', amount: 50000 },
        { dueDate: '2026-11-10', amount: 40000 },
        { dueDate: '2026-10-10', amount: 40000 },
      ],
      ...overrides,
    };
  }

  it('stores the schedule sorted by due date, not entry order', () => {
    const { saleId } = createSale(db, muddatSale(), NOW);
    const rows = listInstallmentsBySale(db, saleId);

    expect(rows.map((r) => r.dueDate)).toEqual(['2026-09-10', '2026-10-10', '2026-11-10']);
    expect(rows.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.amount)).toEqual([50000, 40000, 40000]);
  });

  it('rejects a schedule that does not sum to the baqaya', () => {
    expect(() =>
      createSale(
        db,
        muddatSale({ installments: [{ dueDate: '2026-09-10', amount: 50000 }] }),
        NOW,
      ),
    ).toThrow('Schedule totals Rs 50,000 but the baqaya is Rs 130,000');
  });

  it('rejects a Muddat sale with no installments', () => {
    expect(() => createSale(db, muddatSale({ installments: [] }), NOW)).toThrow(
      'A Muddat sale needs at least one scheduled installment',
    );
  });

  it('rejects installmentAmount, installmentCount or firstDueDate on a Muddat sale', () => {
    expect(() =>
      createSale(db, muddatSale({ installmentCount: 4 }), NOW),
    ).toThrow(
      'A Muddat sale takes an explicit installment schedule, not an amount, count or first due date',
    );
  });
});
```

This leaves the `describe('editMuddatInstallment — allocated money', ...)` block below it (currently lines 280-343) and the `editMuddatInstallment` import untouched — that feature is removed in Task 5, not here.

- [x] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/main/services/sales.test.ts`
Expected: FAIL — the new tests fail because `buildSchedule` still generates a monthly schedule from `installmentCount`/`installmentAmount` for Muddat sales and doesn't know about `installments`.

- [x] **Step 3: Implement the branch in `buildSchedule`**

In `src/main/services/sales.ts`, update the import from `../domain/schedule` to include `scheduleFromRows`:

```ts
import {
  generateScheduleByAmount,
  generateScheduleByCount,
  scheduleFromRows,
  type ScheduleRow,
} from '../domain/schedule';
```

Add the new field to `CreateSaleInput` (after `installmentCount?: number;`):

```ts
  installmentAmount?: number;
  installmentCount?: number;
  installments?: { dueDate: IsoDate; amount: number }[];
```

Replace the whole `buildSchedule` function with:

```ts
function buildSchedule(input: CreateSaleInput, baqaya: number): ScheduleRow[] {
  if (input.type === 'muddat') {
    if (
      input.installmentAmount !== undefined ||
      input.installmentCount !== undefined ||
      input.firstDueDate !== undefined
    ) {
      throw new Error(
        'A Muddat sale takes an explicit installment schedule, not an amount, count or first due date',
      );
    }
    if (!input.installments || input.installments.length === 0) {
      throw new Error('A Muddat sale needs at least one scheduled installment');
    }
    return scheduleFromRows(input.installments, baqaya);
  }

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
```

- [x] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/main/services/sales.test.ts`
Expected: PASS, all tests including the four rewritten Muddat tests and the still-untouched `editMuddatInstallment` tests.

- [x] **Step 5: Type-check and run the full suite**

Run: `npx tsc --noEmit`
Expected: no errors.

Run: `npm test`
Expected: PASS.

- [x] **Step 6: Commit**

```bash
git add src/main/services/sales.ts src/main/services/sales.test.ts
git commit -m "feat: build Muddat schedules from explicit rows instead of a monthly generator"
```

---

## Task 3: IPC contract — accept `installments` on `sales:create`

**Files:**
- Modify: `src/main/ipc/schemas.ts`

**Interfaces:**
- Consumes: `CreateSaleInput.installments` from Task 2.
- Produces: `createSaleSchema` validates `installments` as `{ dueDate: IsoDate; amount: number }[]` (min length 1) when present.

- [x] **Step 1: Add the field to `createSaleSchema`**

In `src/main/ipc/schemas.ts`, change:

```ts
  installmentAmount: positiveRupees.optional(),
  installmentCount: z.number().int().positive().optional(),
});
```

to:

```ts
  installmentAmount: positiveRupees.optional(),
  installmentCount: z.number().int().positive().optional(),
  installments: z
    .array(z.object({ dueDate: isoDate, amount: positiveRupees }))
    .min(1)
    .optional(),
});
```

(`editInstallmentSchema` immediately below is untouched here — it's removed in Task 5.)

- [x] **Step 2: Type-check**

Run: `npx tsc --noEmit`
Expected: no errors.

- [x] **Step 3: Run the full test suite**

Run: `npm test`
Expected: PASS (no test exercises this schema directly yet — that happens end-to-end via Task 4's UI tests, which use a mocked API and don't hit zod, and this is confirmed working by the fact nothing regresses).

- [x] **Step 4: Commit**

```bash
git add src/main/ipc/schemas.ts
git commit -m "feat: accept an explicit installment schedule on sales:create"
```

---

## Task 4: New Sale UI — Muddat schedule builder

**Files:**
- Modify: `src/renderer/screens/NewSale.tsx`
- Test: `src/renderer/screens/NewSale.test.tsx`

**Interfaces:**
- Consumes: `api.createSale(payload)` where `payload.installments` is `{ dueDate: string; amount: number }[]` (Task 2/3).

- [x] **Step 1: Write the failing tests**

Append to `src/renderer/screens/NewSale.test.tsx`, inside the `describe('NewSale screen', ...)` block (before its closing `});`):

```ts
  it('builds a Muddat schedule row by row and submits it', async () => {
    const createPerson = vi.fn().mockResolvedValue(11);
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1188', advanceReceiptNo: 'R-0001',
    });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'muddat');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '55000');

    await userEvent.type(screen.getByLabelText('Installment 1 Due Date'), '2026-09-10');
    await userEvent.type(screen.getByLabelText('Installment 1 Amount'), '50000');
    await userEvent.click(screen.getByRole('button', { name: 'Add Installment' }));
    await userEvent.type(screen.getByLabelText('Installment 2 Due Date'), '2026-11-10');
    await userEvent.type(screen.getByLabelText('Installment 2 Amount'), '80000');

    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'muddat',
          openingBaqaya: 130000,
          installments: [
            { dueDate: '2026-09-10', amount: 50000 },
            { dueDate: '2026-11-10', amount: 80000 },
          ],
        }),
      );
    });
    const payload = createSale.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload.firstDueDate).toBeUndefined();
    expect(payload.installmentAmount).toBeUndefined();
    expect(payload.installmentCount).toBeUndefined();
  });

  it('blocks submission when the Muddat schedule does not sum to the baqaya', async () => {
    const createSale = vi.fn();
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'muddat');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '55000');
    await userEvent.type(screen.getByLabelText('Installment 1 Due Date'), '2026-09-10');
    await userEvent.type(screen.getByLabelText('Installment 1 Amount'), '50000');

    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    expect(
      await screen.findByText('Schedule total (Rs 50,000) must equal the Baqaya Raqam (Rs 130,000).'),
    ).toBeInTheDocument();
    expect(createSale).not.toHaveBeenCalled();
  });

  it('adds and removes Muddat installment rows, never letting the last row be removed', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'muddat');

    expect(screen.getByLabelText('Installment 1 Due Date')).toBeInTheDocument();
    expect(screen.queryByLabelText('Installment 2 Due Date')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Remove' })[0]).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Add Installment' }));
    expect(screen.getByLabelText('Installment 2 Due Date')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Remove' })[0]).toBeEnabled();

    await userEvent.click(screen.getAllByRole('button', { name: 'Remove' })[1]);
    expect(screen.queryByLabelText('Installment 2 Due Date')).not.toBeInTheDocument();
  });
```

- [x] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/renderer/screens/NewSale.test.tsx`
Expected: FAIL — none of the `Installment N Due Date` / `Installment N Amount` / `Add Installment` / `Remove` elements exist yet.

- [x] **Step 3: Implement the schedule builder**

In `src/renderer/screens/NewSale.tsx`, add `useRef` to the React import:

```ts
import { useEffect, useRef, useState } from 'react';
```

Replace the state block (currently `installmentAmount`/`installmentCount` lines) by adding Muddat row state right after `const [installmentCount, setInstallmentCount] = useState('');`:

```ts
  const [installmentAmount, setInstallmentAmount] = useState('');
  const [installmentCount, setInstallmentCount] = useState('');
  const nextMuddatRowKey = useRef(1);
  const [muddatRows, setMuddatRows] = useState<{ key: number; dueDate: string; amount: string }[]>([
    { key: 0, dueDate: '', amount: '' },
  ]);
  const [method, setMethod] = useState<PaymentMethod>('cash');
```

Replace `const needsSchedule = type !== 'cash';` with:

```ts
  const needsSchedule = type !== 'cash';
  const isInstallment = type === 'installment';
  const isMuddat = type === 'muddat';
  const muddatTotal = muddatRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);

  function addMuddatRow(): void {
    const key = nextMuddatRowKey.current++;
    setMuddatRows((rows) => [...rows, { key, dueDate: '', amount: '' }]);
  }

  function removeMuddatRow(key: number): void {
    setMuddatRows((rows) => (rows.length === 1 ? rows : rows.filter((row) => row.key !== key)));
  }

  function updateMuddatRow(key: number, patch: Partial<{ dueDate: string; amount: string }>): void {
    setMuddatRows((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }
```

Replace the `validate` function's schedule check:

```ts
    if (needsSchedule) {
      if (!firstDueDate) return 'Enter the first due date.';
      if (!installmentAmount && !installmentCount) return 'Enter an installment amount or a count.';
    }
    return null;
```

with:

```ts
    if (isInstallment) {
      if (!firstDueDate) return 'Enter the first due date.';
      if (!installmentAmount && !installmentCount) return 'Enter an installment amount or a count.';
    }
    if (isMuddat) {
      for (const row of muddatRows) {
        if (!row.dueDate) return 'Enter a due date for every installment.';
        if (!row.amount || Number(row.amount) <= 0) return 'Enter an amount for every installment.';
      }
      if (muddatTotal !== Number(baqaya)) {
        return `Schedule total (Rs ${muddatTotal.toLocaleString('en-PK')}) must equal the Baqaya Raqam (Rs ${Number(baqaya).toLocaleString('en-PK')}).`;
      }
    }
    return null;
```

Replace the payload's schedule spread in `createSale`:

```ts
        ...(needsSchedule
          ? {
              openingBaqaya: Number(baqaya),
              firstDueDate,
              ...(installmentAmount
                ? { installmentAmount: Number(installmentAmount) }
                : { installmentCount: Number(installmentCount) }),
            }
          : {}),
```

with:

```ts
        ...(needsSchedule ? { openingBaqaya: Number(baqaya) } : {}),
        ...(isInstallment
          ? {
              firstDueDate,
              ...(installmentAmount
                ? { installmentAmount: Number(installmentAmount) }
                : { installmentCount: Number(installmentCount) }),
            }
          : {}),
        ...(isMuddat
          ? {
              installments: muddatRows.map((row) => ({
                dueDate: row.dueDate,
                amount: Number(row.amount),
              })),
            }
          : {}),
```

Replace the JSX block that currently renders `{needsSchedule && (<><Field label="First Due Date">...`:

```jsx
          {needsSchedule && (
            <>
              <Field label="First Due Date">
                <DateInput aria-label="First Due Date" value={firstDueDate} onChange={setFirstDueDate} placeholder="2026-09-05" />
              </Field>
              <Field label="Installment Amount" hint="Or give a count instead.">
                <input aria-label="Installment Amount" value={installmentAmount} onChange={(e) => setInstallmentAmount(e.target.value)} />
              </Field>
              <Field label="Number of Installments">
                <input aria-label="Number of Installments" value={installmentCount} onChange={(e) => setInstallmentCount(e.target.value)} />
              </Field>
            </>
          )}
        </div>

        <button className="primary" disabled={saving} onClick={() => void createSale()}>
```

with:

```jsx
          {isInstallment && (
            <>
              <Field label="First Due Date">
                <DateInput aria-label="First Due Date" value={firstDueDate} onChange={setFirstDueDate} placeholder="2026-09-05" />
              </Field>
              <Field label="Installment Amount" hint="Or give a count instead.">
                <input aria-label="Installment Amount" value={installmentAmount} onChange={(e) => setInstallmentAmount(e.target.value)} />
              </Field>
              <Field label="Number of Installments">
                <input aria-label="Number of Installments" value={installmentCount} onChange={(e) => setInstallmentCount(e.target.value)} />
              </Field>
            </>
          )}
        </div>

        {isMuddat && (
          <div className="panel">
            <h3>Installment Schedule</h3>
            <table>
              <thead>
                <tr>
                  <th>#</th><th>Due Date</th><th className="num">Amount</th><th />
                </tr>
              </thead>
              <tbody>
                {muddatRows.map((row, index) => (
                  <tr key={row.key}>
                    <td>{index + 1}</td>
                    <td>
                      <DateInput
                        aria-label={`Installment ${index + 1} Due Date`}
                        value={row.dueDate}
                        onChange={(value) => updateMuddatRow(row.key, { dueDate: value })}
                        placeholder="2026-09-05"
                      />
                    </td>
                    <td className="num">
                      <input
                        aria-label={`Installment ${index + 1} Amount`}
                        value={row.amount}
                        onChange={(e) => updateMuddatRow(row.key, { amount: e.target.value })}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => removeMuddatRow(row.key)}
                        disabled={muddatRows.length === 1}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" onClick={addMuddatRow}>Add Installment</button>
            <p className={muddatTotal === Number(baqaya) ? 'field-hint' : 'error'}>
              Schedule total: Rs {muddatTotal.toLocaleString('en-PK')} — Baqaya: Rs {Number(baqaya || 0).toLocaleString('en-PK')}
            </p>
          </div>
        )}

        <button className="primary" disabled={saving} onClick={() => void createSale()}>
```

(The closing `</div>` that used to end the "Sale" panel right after the button/error paragraph is unaffected — the new Muddat panel is its own sibling `<div className="panel">`, opened and closed entirely within this replacement.)

- [x] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/renderer/screens/NewSale.test.tsx`
Expected: PASS, all tests including the three new ones and the pre-existing `installment`/`cash` flows (which are unaffected since they still go through the `isInstallment` branch).

- [x] **Step 5: Type-check and run the full suite**

Run: `npx tsc --noEmit`
Expected: no errors.

Run: `npm test`
Expected: PASS.

- [x] **Step 6: Commit**

```bash
git add src/renderer/screens/NewSale.tsx src/renderer/screens/NewSale.test.tsx
git commit -m "feat: add Muddat installment schedule builder to New Sale"
```

---

## Task 5: Remove the post-creation Muddat edit feature

This is a single deletion that must land as one commit: every touchpoint below references the same feature, and removing only some of them leaves the other files failing to compile or failing their tests. There is no new behavior here, so there's no red/green test cycle — each step is an edit, and the whole task is verified together at the end.

**Files:**
- Modify: `src/main/services/sales.ts`
- Modify: `src/main/repositories/installments.ts`
- Modify: `src/main/repositories/sales.test.ts`
- Modify: `src/main/services/sales.test.ts`
- Modify: `src/main/ipc/schemas.ts`
- Modify: `src/main/ipc/index.ts`
- Modify: `src/main/preload.ts`
- Modify: `src/renderer/ipc.ts`
- Modify: `src/renderer/testing/mockApi.ts`
- Modify: `src/main/domain/account.ts`
- Modify: `src/main/domain/account.test.ts`
- Modify: `src/main/domain/collections.test.ts`
- Modify: `src/renderer/screens/Account.tsx`
- Modify: `src/renderer/screens/Account.test.tsx`

**Interfaces:**
- Consumes: nothing new.
- Produces: `editMuddatInstallment`, `updateInstallment`, the `sales:editInstallment` IPC channel, `ShowroomApi.editInstallment`, and `AccountSummary.scheduleTotal` no longer exist anywhere in the codebase after this task.

- [x] **Step 1: Remove `editMuddatInstallment` from the service layer**

In `src/main/services/sales.ts`:

Change the import from `../repositories/installments`:
```ts
import { insertInstallments, updateInstallment } from '../repositories/installments';
```
to:
```ts
import { insertInstallments } from '../repositories/installments';
```

Change the import from `../repositories/payments`:
```ts
import { insertPayment, allocatedByInstallmentId } from '../repositories/payments';
```
to:
```ts
import { insertPayment } from '../repositories/payments';
```

Delete the entire `editMuddatInstallment` function (the block starting with `/** Muddat schedules are negotiated, so each row can be edited on its own. */` and ending with its closing `}`, immediately before `export { findSaleById };`).

- [x] **Step 2: Remove `updateInstallment` from the repository layer**

In `src/main/repositories/installments.ts`, delete the `updateInstallment` function (the last function in the file):

```ts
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

- [x] **Step 3: Remove the repository-level test for `updateInstallment`**

In `src/main/repositories/sales.test.ts`, change the import:
```ts
import {
  insertInstallments,
  listInstallmentsBySale,
  updateInstallment,
} from './installments';
```
to:
```ts
import { insertInstallments, listInstallmentsBySale } from './installments';
```

Delete this test (immediately before the `describe` block's closing `});`):
```ts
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
```

- [x] **Step 4: Remove the service-level `editMuddatInstallment` tests**

In `src/main/services/sales.test.ts`, change the import:
```ts
import { createSale, editMuddatInstallment, type CreateSaleInput } from './sales';
```
to:
```ts
import { createSale, type CreateSaleInput } from './sales';
```

Delete the entire `describe('editMuddatInstallment — allocated money', ...)` block (from `describe('editMuddatInstallment — allocated money', () => {` to its matching closing `});`, currently the last block in the file).

- [x] **Step 5: Remove the IPC schema and handler**

In `src/main/ipc/schemas.ts`, delete:
```ts
export const editInstallmentSchema = z.object({
  installmentId: z.number().int().positive(),
  dueDate: isoDate,
  amount: positiveRupees,
});
```

In `src/main/ipc/index.ts`, change the import:
```ts
import { createSale, editMuddatInstallment } from '../services/sales';
```
to:
```ts
import { createSale } from '../services/sales';
```

Delete this handler:
```ts
  handle('sales:editInstallment', schemas.editInstallmentSchema, (patch) =>
    editMuddatInstallment(db, patch.installmentId, {
      dueDate: patch.dueDate,
      amount: patch.amount,
    }),
  );
```

- [x] **Step 6: Remove the renderer-side plumbing**

In `src/main/preload.ts`, delete:
```ts
  editInstallment: (payload: unknown) => ipcRenderer.invoke('sales:editInstallment', payload),
```

In `src/renderer/ipc.ts`, delete this line from the `ShowroomApi` interface:
```ts
  editInstallment(payload: { installmentId: number; dueDate: string; amount: number }): Promise<void>;
```

In `src/renderer/testing/mockApi.ts`, delete:
```ts
    editInstallment: vi.fn().mockResolvedValue(undefined),
```

- [x] **Step 7: Remove `scheduleTotal` from the domain layer**

In `src/main/domain/account.ts`:

Delete `scheduleTotal: number;` from the `AccountSummary` interface.

Delete `const scheduleTotal = sumRupees(views.map((v) => v.amount));` from `deriveAccount`.

Delete `scheduleTotal,` from the object `deriveAccount` returns.

- [x] **Step 8: Fix the tests and fixtures that referenced `scheduleTotal`**

In `src/main/domain/account.test.ts`, delete this test:
```ts
describe('deriveAccount balances', () => {
  it('sums the schedule', () => {
    expect(deriveAccount(input()).scheduleTotal).toBe(42500);
  });

```
(Leave the `describe('deriveAccount balances', () => {` line and the rest of that block's tests — only the `it('sums the schedule', ...)` test inside it goes away.)

In `src/main/domain/collections.test.ts`, delete the line `scheduleTotal: 0,` from the `account()` fixture function.

- [x] **Step 9: Remove the edit UI and mismatch banner from the Account screen**

In `src/renderer/screens/Account.tsx`:

Delete these three state declarations:
```ts
  const [editing, setEditing] = useState<number | null>(null);
  const [draftDate, setDraftDate] = useState('');
  const [draftAmount, setDraftAmount] = useState('');
```

Delete:
```ts
  const isMuddat = view.sale.type === 'muddat';
  const scheduleMismatch = isMuddat && view.scheduleTotal !== view.sale.openingBaqaya;

```

Delete the entire `saveRow` function:
```ts
  async function saveRow(installmentId: number): Promise<void> {
    try {
      await api.editInstallment({
        installmentId,
        dueDate: draftDate,
        amount: Number(draftAmount),
      });
      setEditing(null);
      setError(null);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

```

Delete the mismatch banner:
```jsx
        {scheduleMismatch && (
          <p className="error">
            Schedule total (Rs {view.scheduleTotal.toLocaleString('en-PK')}) differs from
            Baqaya Raqam (Rs {view.sale.openingBaqaya.toLocaleString('en-PK')}).
          </p>
        )}
```

Replace the installments table's `<thead>` row:
```jsx
              <tr>
                <th>#</th><th>Due Date</th>
                <th className="num">Amount</th><th className="num">Paid</th>
                <th className="num">Shortfall</th><th>Status</th>
                <th />
                {isMuddat && <th />}
              </tr>
```
with:
```jsx
              <tr>
                <th>#</th><th>Due Date</th>
                <th className="num">Amount</th><th className="num">Paid</th>
                <th className="num">Shortfall</th><th>Status</th>
                <th />
              </tr>
```

Replace the row body — from the "Due Date" `<td>` through the end of the Edit/Save `<td>` — currently:
```jsx
                  <td>
                    {editing === row.id ? (
                      <DateInput
                        aria-label={`Due date for installment ${row.number}`}
                        value={draftDate}
                        onChange={setDraftDate}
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
                  <td>
                    {row.status !== 'paid' && (
                      <button onClick={() => setExtending(row.id)}>Extend</button>
                    )}
                  </td>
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
```
with:
```jsx
                  <td>
                    {row.effectiveDueDate}
                    {row.isExtended && <span className="field-hint"> (extended)</span>}
                  </td>
                  <td className="num"><Money amount={row.amount} /></td>
                  <td className="num"><Money amount={row.allocated} /></td>
                  <td className="num">
                    {row.shortfall > 0 ? <Money amount={row.shortfall} /> : '—'}
                  </td>
                  <td><StatusPill status={row.status} /></td>
                  <td>
                    {row.status !== 'paid' && (
                      <button onClick={() => setExtending(row.id)}>Extend</button>
                    )}
                  </td>
```

- [x] **Step 10: Update Account.test.tsx**

In `src/renderer/screens/Account.test.tsx`, delete `scheduleTotal: 17000,` from the `accountView()` fixture.

Replace this test:
```ts
  it('offers no schedule editing on an installment sale', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });
```
with:
```ts
  it('never offers schedule editing, even on a Muddat sale', async () => {
    const view = accountView();
    view.sale.type = 'muddat';
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view) });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });
```

Delete these three tests entirely:
```ts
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

  it('shows an error and keeps the row in edit mode when a Muddat edit is rejected', async () => {
    const view = accountView();
    view.sale.type = 'muddat';
    const editInstallment = vi.fn().mockRejectedValue(
      new Error('This installment already has Rs 3,000 allocated — the new amount can\'t be less than that.'),
    );
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view), editInstallment });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    const amount = screen.getByLabelText('Amount for installment 1');
    await userEvent.clear(amount);
    await userEvent.type(amount, '1000');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText("This installment already has Rs 3,000 allocated — the new amount can't be less than that."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Amount for installment 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('warns when a Muddat schedule no longer sums to the baqaya', async () => {
    const view = accountView({ scheduleTotal: 20000 });
    view.sale.type = 'muddat';
    view.sale.openingBaqaya = 17000;
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view) });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/Schedule total .* differs from Baqaya Raqam/)).toBeInTheDocument();
  });
```

- [x] **Step 11: Type-check and run the full suite**

Run: `npx tsc --noEmit`
Expected: no errors. This is the step that catches any leftover reference to `editInstallment`, `updateInstallment`, `editMuddatInstallment`, `editInstallmentSchema` or `scheduleTotal` anywhere in the codebase.

Run: `npm test`
Expected: PASS, full suite.

- [x] **Step 12: Commit**

```bash
git add src/main/services/sales.ts src/main/repositories/installments.ts \
  src/main/repositories/sales.test.ts src/main/services/sales.test.ts \
  src/main/ipc/schemas.ts src/main/ipc/index.ts src/main/preload.ts \
  src/renderer/ipc.ts src/renderer/testing/mockApi.ts \
  src/main/domain/account.ts src/main/domain/account.test.ts src/main/domain/collections.test.ts \
  src/renderer/screens/Account.tsx src/renderer/screens/Account.test.tsx
git commit -m "refactor: remove the Muddat post-creation edit feature

Muddat schedules are now locked once the sale is created (see Task 4),
so the row-by-row editor, its IPC channel, and the schedule-mismatch
banner it existed to explain are all dead code."
```

---

## Out of scope

`src/main/services/import.ts` (CSV import of historical records) calls `generateScheduleByAmount` and `insertInstallments` directly — it deliberately bypasses `createSale`/`buildSchedule` entirely (see the comment at `import.ts:240`) and is unaffected by this plan. It is not touched by any task above.
