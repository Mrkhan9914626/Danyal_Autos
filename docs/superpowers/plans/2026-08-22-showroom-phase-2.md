# Motorcycle Showroom Management System — Phase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the showroom its collection workflow — who owes money, who to chase, what was said last time — plus the daily reconciliation view and a permanent record of finished contracts.

**Architecture:** Extends Phase 1 without changing its shape. Migration 002 adds three tables (`extensions`, `collection_calls`, `dismissals`). `deriveAccount` already accepts extensions, so wiring them in is a one-line change to `getAccount`. A new pure `domain/collections.ts` turns a set of accounts into the panel's buckets. Three new screens.

**Tech Stack:** Unchanged from Phase 1 — Electron, React 18, TypeScript, Vite, `better-sqlite3`, zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-08-22-motorcycle-showroom-management-design.md`

**Depends on:** `docs/superpowers/plans/2026-08-22-showroom-phase-1.md` — every task here assumes Phase 1 is complete and its tests pass.

## Global Constraints

Every task's requirements implicitly include this section. These carry over unchanged from Phase 1.

- **Money is integer rupees.** No decimal or floating-point columns, values or arithmetic anywhere.
- **Dates are `YYYY-MM-DD` text. Timestamps are ISO 8601.**
- **`domain/` is pure.** No database access, no file access, no `Date.now()`. The current date is always passed in as an `IsoDate` argument.
- **`repositories/` are the only callers of `db/`. `db/` is the only module containing SQL.**
- **Every write is one all-or-nothing SQLite transaction.**
- **Exactly four installment statuses:** `paid` · `partial` · `due` · `overdue`.
- **Payment `kind`:** `advance` · `installment` · `opening_balance`. **Payment `method`:** `cash` · `bank` · `other`.
- **UI is English, left-to-right,** with **Khata Number**, **Baqaya Raqam** and **Muddat Plan** verbatim.
- **Defaulter threshold** comes from Settings, default `2`.
- **Never edit a shipped migration.** Append `002_collections.ts`; leave `001_initial.ts` alone.
- **Dismissing an alert changes no balance and deletes no record** (spec section 4.4).
- **Extensions are per installment, not per account** (spec section 4.4).

---

## File Structure

```
src/main/
  db/migrations/002_collections.ts    NEW  extensions, collection_calls, dismissals
  db/migrations/index.ts              EDIT append to MIGRATIONS
  domain/collections.ts               NEW  pure bucketing of accounts into the panel
  repositories/extensions.ts          NEW
  repositories/collectionCalls.ts     NEW
  repositories/dismissals.ts          NEW
  services/payments.ts                EDIT feed real extensions into deriveAccount
  services/collections.ts             NEW  panel, grant extension, log call, dismiss
  services/activity.ts                NEW  daily collections, completed sales
  ipc/schemas.ts                      EDIT new payloads
  ipc/index.ts                        EDIT new channels

src/renderer/
  ipc.ts                              EDIT new methods
  screens/Collections.tsx             NEW
  screens/DailyActivity.tsx           NEW
  screens/CompletedSales.tsx          NEW
  App.tsx                             EDIT three nav entries
```

---

## Task 1: Migration 002 — extensions, calls and dismissals

**Files:**
- Create: `src/main/db/migrations/002_collections.ts`
- Modify: `src/main/db/migrations/index.ts`
- Test: `src/main/db/migrations/index.test.ts` (extend)

**Interfaces:**
- Consumes: `Db` from `db/connection`.
- Produces: three new tables; `CURRENT_VERSION` becomes `2`.

- [ ] **Step 1: Write the failing test**

Append to `src/main/db/migrations/index.test.ts`:

```ts
describe('migration 002', () => {
  it('creates the collections tables', () => {
    const names = tableNames(migrated());
    expect(names).toContain('extensions');
    expect(names).toContain('collection_calls');
    expect(names).toContain('dismissals');
  });

  it('reports schema version 2', () => {
    expect(CURRENT_VERSION).toBe(2);
    const db = migrated();
    expect(db.pragma('user_version', { simple: true })).toBe(2);
  });

  it('allows only one extension per installment', () => {
    const db = migrated();
    db.prepare(
      `INSERT INTO people (name, created_at) VALUES ('Ali','2026-08-01T10:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO motorcycles (company, model, engine_no, chassis_no,
        cost_price, sale_price, acquired_on, created_at)
       VALUES ('Honda','CD70','ENG-1','CHS-1',150000,185000,'2026-08-01','2026-08-01T10:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO sales (khata_number, type, motorcycle_id, customer_id,
        sale_price, advance_amount, opening_baqaya, sale_date, created_at)
       VALUES ('1042','installment',1,1,185000,40000,145000,'2026-08-05','2026-08-05T10:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO installments (sale_id, number, due_date, amount)
       VALUES (1, 1, '2026-09-05', 8500)`,
    ).run();

    const insert = db.prepare(
      `INSERT INTO extensions (installment_id, new_due_date, reason, granted_on)
       VALUES (1, ?, 'customer travelling', '2026-09-04')`,
    );
    insert.run('2026-09-20');
    expect(() => insert.run('2026-09-25')).toThrow(/UNIQUE constraint failed/);
  });

  it('leaves an existing version 1 database intact when upgrading', () => {
    const db = openInMemoryDatabase();
    // Simulate a database created before Phase 2 existed.
    db.exec(migration001);
    db.pragma('user_version = 1');
    db.prepare(
      `INSERT INTO people (name, created_at) VALUES ('Existing','2026-08-01T10:00:00.000Z')`,
    ).run();

    runMigrations(db);

    expect(db.pragma('user_version', { simple: true })).toBe(2);
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM people').get(),
    ).toEqual({ n: 1 });
    expect(tableNames(db)).toContain('extensions');
  });
});
```

Add the import needed by the last test at the top of the file:

```ts
import { up as migration001 } from './001_initial';
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/db`
Expected: FAIL — `expected 1 to be 2` and no `extensions` table.

- [ ] **Step 3: Write the migration**

Create `src/main/db/migrations/002_collections.ts`:

```ts
export const up = `
CREATE TABLE extensions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  installment_id INTEGER NOT NULL UNIQUE REFERENCES installments(id),
  new_due_date   TEXT NOT NULL,
  reason         TEXT,
  granted_on     TEXT NOT NULL
);

CREATE TABLE collection_calls (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id   INTEGER NOT NULL REFERENCES sales(id),
  called_on TEXT NOT NULL,
  outcome   TEXT NOT NULL
            CHECK (outcome IN ('promised','no_answer','refused','paid','other')),
  notes     TEXT
);

CREATE TABLE dismissals (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL REFERENCES sales(id),
  until   TEXT NOT NULL,
  reason  TEXT,
  made_on TEXT NOT NULL
);

CREATE INDEX idx_calls_sale       ON collection_calls (sale_id);
CREATE INDEX idx_dismissals_sale  ON dismissals (sale_id);
`;
```

The `UNIQUE` on `installment_id` enforces spec section 4.4's rule that an installment carries at most one effective due date — a second extension replaces the first rather than stacking.

- [ ] **Step 4: Register it**

In `src/main/db/migrations/index.ts`, add the import and extend the list:

```ts
import { up as migration001 } from './001_initial';
import { up as migration002 } from './002_collections';

/** Index 0 is version 1. Append new migrations; never edit an old one. */
const MIGRATIONS: string[] = [migration001, migration002];
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx vitest run src/main/db`
Expected: PASS — 11 tests.

- [ ] **Step 6: Commit**

```bash
git add src/main/db/migrations
git commit -m "feat: migration 002 adds extensions, collection calls and dismissals"
```

---

## Task 2: Extensions repository, wired into the account view

**Files:**
- Create: `src/main/repositories/extensions.ts`
- Modify: `src/main/services/payments.ts` (feed real extensions into `deriveAccount`)
- Test: `src/main/repositories/extensions.test.ts`, `src/main/services/payments.test.ts` (extend)

**Interfaces:**
- Consumes: `Db`; `IsoDate` from `domain/types`.
- Produces, from `src/main/repositories/extensions.ts`:

```ts
interface ExtensionRow { id: number; installmentId: number; newDueDate: IsoDate;
  reason: string | null; grantedOn: IsoDate }
grantExtension(db: Db, input: { installmentId: number; newDueDate: IsoDate;
  reason?: string | null; grantedOn: IsoDate }): void
listExtensionsBySale(db: Db, saleId: number): ExtensionRow[]
extensionsByInstallmentId(db: Db, saleId: number): Record<number, IsoDate>
```

`grantExtension` upserts, so re-extending an installment moves its date rather than failing.

- [ ] **Step 1: Write the failing repository test**

Create `src/main/repositories/extensions.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { insertPerson } from './people';
import { insertMotorcycle } from './motorcycles';
import { insertSale } from './sales';
import { insertInstallments, listInstallmentsBySale } from './installments';
import {
  grantExtension,
  listExtensionsBySale,
  extensionsByInstallmentId,
} from './extensions';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;
let saleId: number;
let installmentIds: number[];

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);

  const customerId = insertPerson(db, { name: 'Ali Raza' }, NOW);
  const motorcycleId = insertMotorcycle(
    db,
    {
      company: 'Honda', model: 'CD70', engineNo: 'ENG-1', chassisNo: 'CHS-1',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    NOW,
  );
  saleId = insertSale(
    db,
    {
      khataNumber: '1042', type: 'installment', motorcycleId, customerId,
      salePrice: 185000, advanceAmount: 160000, openingBaqaya: 25000,
      saleDate: '2026-08-05', dueDay: 5,
    },
    NOW,
  );
  insertInstallments(db, saleId, [
    { number: 1, dueDate: '2026-09-05', amount: 8500 },
    { number: 2, dueDate: '2026-10-05', amount: 8500 },
    { number: 3, dueDate: '2026-11-05', amount: 8000 },
  ]);
  installmentIds = listInstallmentsBySale(db, saleId).map((i) => i.id);
});

describe('extensions repository', () => {
  it('grants an extension on one installment', () => {
    grantExtension(db, {
      installmentId: installmentIds[0],
      newDueDate: '2026-09-25',
      reason: 'customer travelling',
      grantedOn: '2026-09-04',
    });

    const rows = listExtensionsBySale(db, saleId);
    expect(rows).toHaveLength(1);
    expect(rows[0].newDueDate).toBe('2026-09-25');
    expect(rows[0].reason).toBe('customer travelling');
  });

  it('maps extensions by installment id for the account view', () => {
    grantExtension(db, {
      installmentId: installmentIds[1], newDueDate: '2026-10-20', grantedOn: '2026-10-04',
    });

    expect(extensionsByInstallmentId(db, saleId)).toEqual({
      [installmentIds[1]]: '2026-10-20',
    });
  });

  it('moves the date rather than stacking when re-extended', () => {
    grantExtension(db, {
      installmentId: installmentIds[0], newDueDate: '2026-09-20', grantedOn: '2026-09-04',
    });
    grantExtension(db, {
      installmentId: installmentIds[0], newDueDate: '2026-09-30', grantedOn: '2026-09-19',
    });

    const rows = listExtensionsBySale(db, saleId);
    expect(rows).toHaveLength(1);
    expect(rows[0].newDueDate).toBe('2026-09-30');
  });

  it('returns an empty map for a sale with no extensions', () => {
    expect(extensionsByInstallmentId(db, saleId)).toEqual({});
  });

  it('does not leak extensions from another sale', () => {
    const otherBike = insertMotorcycle(
      db,
      {
        company: 'Honda', model: 'CD70', engineNo: 'ENG-2', chassisNo: 'CHS-2',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      NOW,
    );
    const otherSale = insertSale(
      db,
      {
        khataNumber: '1043', type: 'installment', motorcycleId: otherBike,
        customerId: 1, salePrice: 185000, advanceAmount: 0, openingBaqaya: 8500,
        saleDate: '2026-08-05', dueDay: 5,
      },
      NOW,
    );
    insertInstallments(db, otherSale, [{ number: 1, dueDate: '2026-09-05', amount: 8500 }]);

    grantExtension(db, {
      installmentId: installmentIds[0], newDueDate: '2026-09-25', grantedOn: '2026-09-04',
    });

    expect(extensionsByInstallmentId(db, otherSale)).toEqual({});
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/repositories/extensions.test.ts`
Expected: FAIL — cannot resolve `./extensions`.

- [ ] **Step 3: Write the repository**

Create `src/main/repositories/extensions.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoDate } from '../domain/types';

export interface ExtensionRow {
  id: number;
  installmentId: number;
  newDueDate: IsoDate;
  reason: string | null;
  grantedOn: IsoDate;
}

interface RawExtension {
  id: number;
  installment_id: number;
  new_due_date: string;
  reason: string | null;
  granted_on: string;
}

function toExtension(raw: RawExtension): ExtensionRow {
  return {
    id: raw.id,
    installmentId: raw.installment_id,
    newDueDate: raw.new_due_date,
    reason: raw.reason,
    grantedOn: raw.granted_on,
  };
}

/** Upsert: an installment carries at most one effective due date. */
export function grantExtension(
  db: Db,
  input: { installmentId: number; newDueDate: IsoDate; reason?: string | null; grantedOn: IsoDate },
): void {
  db.prepare(
    `INSERT INTO extensions (installment_id, new_due_date, reason, granted_on)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(installment_id) DO UPDATE SET
       new_due_date = excluded.new_due_date,
       reason       = excluded.reason,
       granted_on   = excluded.granted_on`,
  ).run(input.installmentId, input.newDueDate, input.reason ?? null, input.grantedOn);
}

export function listExtensionsBySale(db: Db, saleId: number): ExtensionRow[] {
  const rows = db
    .prepare(
      `SELECT e.* FROM extensions e
       JOIN installments i ON i.id = e.installment_id
       WHERE i.sale_id = ?
       ORDER BY i.number`,
    )
    .all(saleId) as RawExtension[];
  return rows.map(toExtension);
}

export function extensionsByInstallmentId(db: Db, saleId: number): Record<number, IsoDate> {
  const map: Record<number, IsoDate> = {};
  for (const row of listExtensionsBySale(db, saleId)) {
    map[row.installmentId] = row.newDueDate;
  }
  return map;
}
```

- [ ] **Step 4: Write the failing account-view test**

Append to `src/main/services/payments.test.ts`:

```ts
import { grantExtension } from '../repositories/extensions';
import { listInstallmentsBySale } from '../repositories/installments';

describe('getAccount with extensions', () => {
  it('uses the extended date as the effective due date', () => {
    const [first] = listInstallmentsBySale(db, saleId);
    grantExtension(db, {
      installmentId: first.id, newDueDate: '2026-12-20', grantedOn: '2026-09-04',
    });

    const account = getAccount(db, saleId, TODAY);
    const row = account.installments[0];

    expect(row.effectiveDueDate).toBe('2026-12-20');
    expect(row.isExtended).toBe(true);
    expect(row.status).toBe('due');
  });

  it('drops the missed count when an overdue installment is extended', () => {
    expect(getAccount(db, saleId, TODAY).missedCount).toBe(3);

    const [first] = listInstallmentsBySale(db, saleId);
    grantExtension(db, {
      installmentId: first.id, newDueDate: '2026-12-20', grantedOn: '2026-09-04',
    });

    expect(getAccount(db, saleId, TODAY).missedCount).toBe(2);
  });

  it('counts an extension whose new date has also passed', () => {
    const [first] = listInstallmentsBySale(db, saleId);
    grantExtension(db, {
      installmentId: first.id, newDueDate: '2026-10-01', grantedOn: '2026-09-04',
    });

    expect(getAccount(db, saleId, TODAY).installments[0].status).toBe('overdue');
    expect(getAccount(db, saleId, TODAY).missedCount).toBe(3);
  });
});
```

- [ ] **Step 5: Run the test to verify it fails**

Run: `npx vitest run src/main/services/payments.test.ts`
Expected: FAIL — `effectiveDueDate` is still `2026-09-05`, because `getAccount` passes an empty extensions map.

- [ ] **Step 6: Wire extensions into the account view**

In `src/main/services/payments.ts`, add the import:

```ts
import { extensionsByInstallmentId } from '../repositories/extensions';
```

and in `getAccount`, replace the placeholder line:

```ts
    // The extensions table arrives in Phase 2; until then nothing is extended.
    extensionsByInstallmentId: {},
```

with:

```ts
    extensionsByInstallmentId: extensionsByInstallmentId(db, saleId),
```

- [ ] **Step 7: Run the tests to verify they pass**

Run: `npx vitest run src/main`
Expected: PASS — every Phase 1 test still green, plus 8 new.

- [ ] **Step 8: Commit**

```bash
git add src/main/repositories/extensions.ts src/main/repositories/extensions.test.ts src/main/services/payments.ts src/main/services/payments.test.ts
git commit -m "feat: per-installment extensions, wired into the derived account"
```

---

## Task 3: Collection calls and dismissals repositories

**Files:**
- Create: `src/main/repositories/collectionCalls.ts`, `src/main/repositories/dismissals.ts`
- Test: `src/main/repositories/collections.test.ts`

**Interfaces:**
- Consumes: `Db`; `IsoDate` from `domain/types`.
- Produces, from `src/main/repositories/collectionCalls.ts`:

```ts
type CallOutcome = 'promised' | 'no_answer' | 'refused' | 'paid' | 'other';
interface CallRow { id: number; saleId: number; calledOn: IsoDate; outcome: CallOutcome; notes: string | null }
logCall(db: Db, input: { saleId: number; calledOn: IsoDate; outcome: CallOutcome; notes?: string | null }): number
listCallsBySale(db: Db, saleId: number): CallRow[]
lastCallBySaleId(db: Db): Record<number, IsoDate>
```

  and from `src/main/repositories/dismissals.ts`:

```ts
interface DismissalRow { id: number; saleId: number; until: IsoDate; reason: string | null; madeOn: IsoDate }
dismissAlert(db: Db, input: { saleId: number; until: IsoDate; reason?: string | null; madeOn: IsoDate }): number
activeDismissalBySaleId(db: Db, today: IsoDate): Record<number, IsoDate>
```

- [ ] **Step 1: Write the failing test**

Create `src/main/repositories/collections.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { insertPerson } from './people';
import { insertMotorcycle } from './motorcycles';
import { insertSale } from './sales';
import { logCall, listCallsBySale, lastCallBySaleId } from './collectionCalls';
import { dismissAlert, activeDismissalBySaleId } from './dismissals';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;
let saleId: number;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);

  const customerId = insertPerson(db, { name: 'Ali Raza' }, NOW);
  const motorcycleId = insertMotorcycle(
    db,
    {
      company: 'Honda', model: 'CD70', engineNo: 'ENG-1', chassisNo: 'CHS-1',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    NOW,
  );
  saleId = insertSale(
    db,
    {
      khataNumber: '1042', type: 'installment', motorcycleId, customerId,
      salePrice: 185000, advanceAmount: 160000, openingBaqaya: 25000,
      saleDate: '2026-08-05', dueDay: 5,
    },
    NOW,
  );
});

describe('collection calls', () => {
  it('logs a call with its outcome', () => {
    logCall(db, {
      saleId, calledOn: '2026-11-20', outcome: 'promised', notes: 'will pay Friday',
    });

    const calls = listCallsBySale(db, saleId);
    expect(calls).toHaveLength(1);
    expect(calls[0].outcome).toBe('promised');
    expect(calls[0].notes).toBe('will pay Friday');
  });

  it('lists calls newest first so the latest is on top', () => {
    logCall(db, { saleId, calledOn: '2026-11-10', outcome: 'no_answer' });
    logCall(db, { saleId, calledOn: '2026-11-20', outcome: 'promised' });

    expect(listCallsBySale(db, saleId).map((c) => c.calledOn)).toEqual([
      '2026-11-20',
      '2026-11-10',
    ]);
  });

  it('reports the most recent contact date per sale', () => {
    logCall(db, { saleId, calledOn: '2026-11-10', outcome: 'no_answer' });
    logCall(db, { saleId, calledOn: '2026-11-20', outcome: 'promised' });

    expect(lastCallBySaleId(db)).toEqual({ [saleId]: '2026-11-20' });
  });

  it('reports nothing for a sale never called', () => {
    expect(lastCallBySaleId(db)).toEqual({});
  });

  it('rejects an outcome outside the allowed set', () => {
    expect(() =>
      // @ts-expect-error deliberately invalid outcome
      logCall(db, { saleId, calledOn: '2026-11-20', outcome: 'shouted' }),
    ).toThrow(/CHECK constraint failed/);
  });
});

describe('dismissals', () => {
  it('hides an account until the chosen date', () => {
    dismissAlert(db, {
      saleId, until: '2026-12-01', reason: 'owner said leave him', madeOn: '2026-11-20',
    });

    expect(activeDismissalBySaleId(db, '2026-11-25')).toEqual({ [saleId]: '2026-12-01' });
  });

  it('stops hiding once the date passes', () => {
    dismissAlert(db, { saleId, until: '2026-12-01', madeOn: '2026-11-20' });

    expect(activeDismissalBySaleId(db, '2026-12-02')).toEqual({});
  });

  it('still counts on the final day', () => {
    dismissAlert(db, { saleId, until: '2026-12-01', madeOn: '2026-11-20' });

    expect(activeDismissalBySaleId(db, '2026-12-01')).toEqual({ [saleId]: '2026-12-01' });
  });

  it('uses the latest dismissal when several exist', () => {
    dismissAlert(db, { saleId, until: '2026-12-01', madeOn: '2026-11-20' });
    dismissAlert(db, { saleId, until: '2027-01-15', madeOn: '2026-11-25' });

    expect(activeDismissalBySaleId(db, '2026-12-10')).toEqual({ [saleId]: '2027-01-15' });
  });

  it('keeps the debt record untouched', () => {
    dismissAlert(db, { saleId, until: '2026-12-01', madeOn: '2026-11-20' });

    const sale = db.prepare('SELECT opening_baqaya AS b FROM sales WHERE id = ?').get(saleId);
    expect(sale).toEqual({ b: 25000 });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/repositories/collections.test.ts`
Expected: FAIL — cannot resolve `./collectionCalls`.

- [ ] **Step 3: Write the calls repository**

Create `src/main/repositories/collectionCalls.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoDate } from '../domain/types';

export type CallOutcome = 'promised' | 'no_answer' | 'refused' | 'paid' | 'other';

export interface CallRow {
  id: number;
  saleId: number;
  calledOn: IsoDate;
  outcome: CallOutcome;
  notes: string | null;
}

interface RawCall {
  id: number;
  sale_id: number;
  called_on: string;
  outcome: CallOutcome;
  notes: string | null;
}

function toCall(raw: RawCall): CallRow {
  return {
    id: raw.id,
    saleId: raw.sale_id,
    calledOn: raw.called_on,
    outcome: raw.outcome,
    notes: raw.notes,
  };
}

export function logCall(
  db: Db,
  input: { saleId: number; calledOn: IsoDate; outcome: CallOutcome; notes?: string | null },
): number {
  const result = db
    .prepare(
      'INSERT INTO collection_calls (sale_id, called_on, outcome, notes) VALUES (?, ?, ?, ?)',
    )
    .run(input.saleId, input.calledOn, input.outcome, input.notes ?? null);
  return Number(result.lastInsertRowid);
}

export function listCallsBySale(db: Db, saleId: number): CallRow[] {
  const rows = db
    .prepare('SELECT * FROM collection_calls WHERE sale_id = ? ORDER BY called_on DESC, id DESC')
    .all(saleId) as RawCall[];
  return rows.map(toCall);
}

/** Powers the "last contacted" column on the collections panel. */
export function lastCallBySaleId(db: Db): Record<number, IsoDate> {
  const rows = db
    .prepare(
      `SELECT sale_id AS saleId, MAX(called_on) AS lastCalled
       FROM collection_calls GROUP BY sale_id`,
    )
    .all() as { saleId: number; lastCalled: string }[];

  const map: Record<number, IsoDate> = {};
  for (const row of rows) {
    map[row.saleId] = row.lastCalled;
  }
  return map;
}
```

- [ ] **Step 4: Write the dismissals repository**

Create `src/main/repositories/dismissals.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoDate } from '../domain/types';

export interface DismissalRow {
  id: number;
  saleId: number;
  until: IsoDate;
  reason: string | null;
  madeOn: IsoDate;
}

export function dismissAlert(
  db: Db,
  input: { saleId: number; until: IsoDate; reason?: string | null; madeOn: IsoDate },
): number {
  const result = db
    .prepare('INSERT INTO dismissals (sale_id, until, reason, made_on) VALUES (?, ?, ?, ?)')
    .run(input.saleId, input.until, input.reason ?? null, input.madeOn);
  return Number(result.lastInsertRowid);
}

/**
 * A dismissal only hides the account from the collections panel. It changes no
 * balance and deletes nothing, and the account stays visible everywhere else.
 */
export function activeDismissalBySaleId(db: Db, today: IsoDate): Record<number, IsoDate> {
  const rows = db
    .prepare(
      `SELECT sale_id AS saleId, MAX(until) AS until
       FROM dismissals WHERE until >= ? GROUP BY sale_id`,
    )
    .all(today) as { saleId: number; until: string }[];

  const map: Record<number, IsoDate> = {};
  for (const row of rows) {
    map[row.saleId] = row.until;
  }
  return map;
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx vitest run src/main/repositories/collections.test.ts`
Expected: PASS — 10 tests.

- [ ] **Step 6: Commit**

```bash
git add src/main/repositories/collectionCalls.ts src/main/repositories/dismissals.ts src/main/repositories/collections.test.ts
git commit -m "feat: collection call log and non-destructive alert dismissals"
```

---

## Task 4: Collections domain — bucketing accounts into a panel

**Files:**
- Create: `src/main/domain/collections.ts`
- Test: `src/main/domain/collections.test.ts`

**Interfaces:**
- Consumes: `AccountSummary` from `domain/account`; `IsoDate` from `domain/types`; `isOnOrBefore`, `addMonthsClamped` from `domain/dates`; `sumRupees` from `domain/money`.
- Produces, from `src/main/domain/collections.ts`:

```ts
type CollectionBucket = 'defaulter' | 'overdue' | 'dueSoon';
interface CollectionCandidate {
  saleId: number; khataNumber: string; customerName: string; customerPhone: string | null;
  account: AccountSummary; dismissedUntil: IsoDate | null; lastCalledOn: IsoDate | null;
}
interface CollectionRow extends CollectionCandidate {
  bucket: CollectionBucket; amountDueNow: number; nextDueDate: IsoDate | null;
  hasExtension: boolean; isDismissed: boolean;
}
buildCollections(candidates: CollectionCandidate[], today: IsoDate, dueSoonDays?: number): CollectionRow[]
```

Rules, all from spec sections 4.3, 4.4 and 6:

- Settled accounts never appear.
- `amountDueNow` sums the shortfall on installments whose **effective** due date is today or earlier — what the customer owes right now, not the whole remaining balance.
- Bucket: `defaulter` if the account is flagged, else `overdue` if anything is overdue, else `dueSoon` if the next unpaid installment falls within `dueSoonDays` (default 7). Anything further out does not appear.
- Sorted defaulters first, then overdue, then due soon; within a bucket by `amountDueNow` descending, so the biggest debt is at the top of the call list.
- Dismissed accounts are returned with `isDismissed: true` rather than removed, so the screen can offer a "show dismissed" toggle without a second query.

- [ ] **Step 1: Write the failing test**

Create `src/main/domain/collections.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { buildCollections, type CollectionCandidate } from './collections';
import type { AccountSummary } from './account';
import type { InstallmentStatus } from './types';

const TODAY = '2026-11-20';

function installment(
  number: number,
  dueDate: string,
  amount: number,
  allocated: number,
  status: InstallmentStatus,
  effectiveDueDate = dueDate,
) {
  return {
    id: number * 10,
    number,
    dueDate,
    effectiveDueDate,
    amount,
    allocated,
    shortfall: Math.max(0, amount - allocated),
    status,
    isExtended: effectiveDueDate !== dueDate,
  };
}

function account(overrides: Partial<AccountSummary> = {}): AccountSummary {
  return {
    installments: [],
    scheduleTotal: 0,
    totalAllocated: 0,
    outstanding: 0,
    unappliedCredit: 0,
    missedCount: 0,
    isDefaulter: false,
    isComplete: false,
    nextDue: null,
    ...overrides,
  };
}

function candidate(
  saleId: number,
  name: string,
  acc: AccountSummary,
  extras: Partial<CollectionCandidate> = {},
): CollectionCandidate {
  return {
    saleId,
    khataNumber: String(1000 + saleId),
    customerName: name,
    customerPhone: '0300-1234567',
    account: acc,
    dismissedUntil: null,
    lastCalledOn: null,
    ...extras,
  };
}

describe('buildCollections', () => {
  it('leaves out settled accounts', () => {
    const settled = account({ isComplete: true, outstanding: 0 });
    expect(buildCollections([candidate(1, 'Settled', settled)], TODAY)).toEqual([]);
  });

  it('leaves out accounts whose next payment is far off', () => {
    const acc = account({
      installments: [installment(1, '2027-03-05', 8500, 0, 'due')],
      outstanding: 8500,
    });
    expect(buildCollections([candidate(1, 'Far Off', acc)], TODAY)).toEqual([]);
  });

  it('includes an account due within the next week', () => {
    const acc = account({
      installments: [installment(1, '2026-11-25', 8500, 0, 'due')],
      outstanding: 8500,
    });
    const rows = buildCollections([candidate(1, 'Due Soon', acc)], TODAY);

    expect(rows).toHaveLength(1);
    expect(rows[0].bucket).toBe('dueSoon');
    expect(rows[0].nextDueDate).toBe('2026-11-25');
  });

  it('counts nothing as due now when the date has not arrived', () => {
    const acc = account({
      installments: [installment(1, '2026-11-25', 8500, 0, 'due')],
      outstanding: 8500,
    });
    expect(buildCollections([candidate(1, 'Due Soon', acc)], TODAY)[0].amountDueNow).toBe(0);
  });

  it('buckets an overdue account below the defaulter threshold as overdue', () => {
    const acc = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'overdue')],
      outstanding: 8500,
      missedCount: 1,
    });
    const rows = buildCollections([candidate(1, 'One Behind', acc)], TODAY);

    expect(rows[0].bucket).toBe('overdue');
    expect(rows[0].amountDueNow).toBe(8500);
  });

  it('buckets a flagged account as a defaulter', () => {
    const acc = account({
      installments: [
        installment(1, '2026-10-05', 8500, 0, 'overdue'),
        installment(2, '2026-11-05', 8500, 3000, 'overdue'),
      ],
      outstanding: 14000,
      missedCount: 2,
      isDefaulter: true,
    });
    const rows = buildCollections([candidate(1, 'Defaulter', acc)], TODAY);

    expect(rows[0].bucket).toBe('defaulter');
    expect(rows[0].amountDueNow).toBe(14000);
  });

  it('counts only what is due now, not the whole remaining balance', () => {
    const acc = account({
      installments: [
        installment(1, '2026-11-05', 8500, 0, 'overdue'),
        installment(2, '2026-12-05', 8500, 0, 'due'),
        installment(3, '2027-01-05', 8500, 0, 'due'),
      ],
      outstanding: 25500,
      missedCount: 1,
    });
    expect(buildCollections([candidate(1, 'Partly Behind', acc)], TODAY)[0].amountDueNow).toBe(8500);
  });

  it('respects an extension when deciding what is due now', () => {
    const acc = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'due', '2026-12-15')],
      outstanding: 8500,
      missedCount: 0,
    });
    const rows = buildCollections([candidate(1, 'Extended', acc)], TODAY);

    expect(rows).toEqual([]);
  });

  it('flags an account that carries an extension', () => {
    const acc = account({
      installments: [
        installment(1, '2026-10-05', 8500, 0, 'overdue'),
        installment(2, '2026-11-05', 8500, 0, 'due', '2026-11-24'),
      ],
      outstanding: 17000,
      missedCount: 1,
    });
    expect(buildCollections([candidate(1, 'Mixed', acc)], TODAY)[0].hasExtension).toBe(true);
  });

  it('marks a dismissed account without removing it', () => {
    const acc = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'overdue')],
      outstanding: 8500,
      missedCount: 1,
    });
    const rows = buildCollections(
      [candidate(1, 'Dismissed', acc, { dismissedUntil: '2026-12-31' })],
      TODAY,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].isDismissed).toBe(true);
  });

  it('carries the last contact date through', () => {
    const acc = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'overdue')],
      outstanding: 8500,
      missedCount: 1,
    });
    const rows = buildCollections(
      [candidate(1, 'Called', acc, { lastCalledOn: '2026-11-18' })],
      TODAY,
    );

    expect(rows[0].lastCalledOn).toBe('2026-11-18');
  });

  it('sorts defaulters first, then overdue, then due soon', () => {
    const dueSoon = account({
      installments: [installment(1, '2026-11-22', 8500, 0, 'due')],
      outstanding: 8500,
    });
    const overdue = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'overdue')],
      outstanding: 8500,
      missedCount: 1,
    });
    const defaulter = account({
      installments: [
        installment(1, '2026-10-05', 8500, 0, 'overdue'),
        installment(2, '2026-11-05', 8500, 0, 'overdue'),
      ],
      outstanding: 17000,
      missedCount: 2,
      isDefaulter: true,
    });

    const rows = buildCollections(
      [
        candidate(1, 'Due Soon', dueSoon),
        candidate(2, 'Overdue', overdue),
        candidate(3, 'Defaulter', defaulter),
      ],
      TODAY,
    );

    expect(rows.map((r) => r.customerName)).toEqual(['Defaulter', 'Overdue', 'Due Soon']);
  });

  it('puts the biggest debt at the top within a bucket', () => {
    const small = account({
      installments: [installment(1, '2026-11-05', 3000, 0, 'overdue')],
      outstanding: 3000,
      missedCount: 1,
    });
    const large = account({
      installments: [installment(1, '2026-11-05', 12000, 0, 'overdue')],
      outstanding: 12000,
      missedCount: 1,
    });

    const rows = buildCollections(
      [candidate(1, 'Small', small), candidate(2, 'Large', large)],
      TODAY,
    );

    expect(rows.map((r) => r.customerName)).toEqual(['Large', 'Small']);
  });

  it('honours a custom due-soon window', () => {
    const acc = account({
      installments: [installment(1, '2026-12-10', 8500, 0, 'due')],
      outstanding: 8500,
    });

    expect(buildCollections([candidate(1, 'Later', acc)], TODAY)).toEqual([]);
    expect(buildCollections([candidate(1, 'Later', acc)], TODAY, 30)).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/domain/collections.test.ts`
Expected: FAIL — cannot resolve `./collections`.

- [ ] **Step 3: Write the domain module**

Create `src/main/domain/collections.ts`:

```ts
import type { AccountSummary } from './account';
import type { IsoDate } from './types';
import { isOnOrBefore } from './dates';
import { sumRupees } from './money';

export type CollectionBucket = 'defaulter' | 'overdue' | 'dueSoon';

export interface CollectionCandidate {
  saleId: number;
  khataNumber: string;
  customerName: string;
  customerPhone: string | null;
  account: AccountSummary;
  dismissedUntil: IsoDate | null;
  lastCalledOn: IsoDate | null;
}

export interface CollectionRow extends CollectionCandidate {
  bucket: CollectionBucket;
  amountDueNow: number;
  nextDueDate: IsoDate | null;
  hasExtension: boolean;
  isDismissed: boolean;
}

const BUCKET_ORDER: Record<CollectionBucket, number> = {
  defaulter: 0,
  overdue: 1,
  dueSoon: 2,
};

/** Days from `today`, inclusive, using the same clamped calendar as schedules. */
function withinDays(target: IsoDate, today: IsoDate, days: number): boolean {
  const limit = new Date(`${today}T00:00:00.000Z`);
  limit.setUTCDate(limit.getUTCDate() + days);
  return target <= limit.toISOString().slice(0, 10);
}

/**
 * Turns accounts into the call list. Nothing here reads the clock or the
 * database: `today` is supplied, so the panel can be tested at any date.
 */
export function buildCollections(
  candidates: CollectionCandidate[],
  today: IsoDate,
  dueSoonDays = 7,
): CollectionRow[] {
  const rows: CollectionRow[] = [];

  for (const candidate of candidates) {
    const { account } = candidate;
    if (account.isComplete) continue;

    const unpaid = account.installments.filter((i) => i.status !== 'paid');
    if (unpaid.length === 0) continue;

    // What is owed right now: shortfalls whose effective date has arrived.
    const amountDueNow = sumRupees(
      unpaid
        .filter((i) => isOnOrBefore(i.effectiveDueDate, today))
        .map((i) => i.shortfall),
    );

    const nextDueDate =
      unpaid
        .map((i) => i.effectiveDueDate)
        .sort()
        .at(0) ?? null;

    let bucket: CollectionBucket;
    if (account.isDefaulter) {
      bucket = 'defaulter';
    } else if (account.missedCount > 0) {
      bucket = 'overdue';
    } else if (nextDueDate && withinDays(nextDueDate, today, dueSoonDays)) {
      bucket = 'dueSoon';
    } else {
      continue; // nothing needs chasing yet
    }

    rows.push({
      ...candidate,
      bucket,
      amountDueNow,
      nextDueDate,
      hasExtension: account.installments.some((i) => i.isExtended),
      isDismissed:
        candidate.dismissedUntil !== null && isOnOrBefore(today, candidate.dismissedUntil),
    });
  }

  return rows.sort((a, b) => {
    const byBucket = BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket];
    return byBucket !== 0 ? byBucket : b.amountDueNow - a.amountDueNow;
  });
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/domain/collections.test.ts`
Expected: PASS — 15 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/domain/collections.ts src/main/domain/collections.test.ts
git commit -m "feat: pure collections bucketing into defaulter, overdue and due soon"
```

---

## Task 5: Collections service

**Files:**
- Create: `src/main/services/collections.ts`
- Test: `src/main/services/collections.test.ts`

**Interfaces:**
- Consumes: `buildCollections` from `domain/collections`; `getAccount` from `services/payments`; repositories from Tasks 2–3; `listSales` from `repositories/sales`; `getSetting` from `repositories/settings`.
- Produces, from `src/main/services/collections.ts`:

```ts
listCollections(db: Db, today: IsoDate, dueSoonDays?: number): CollectionRow[]
grantInstallmentExtension(db: Db, input: { installmentId: number; newDueDate: IsoDate;
  reason?: string | null }, today: IsoDate): void
logCollectionCall(db: Db, input: { saleId: number; outcome: CallOutcome;
  notes?: string | null }, today: IsoDate): number
dismissCollectionAlert(db: Db, input: { saleId: number; until: IsoDate;
  reason?: string | null }, today: IsoDate): number
getCallHistory(db: Db, saleId: number): CallRow[]
```

- [ ] **Step 1: Write the failing test**

Create `src/main/services/collections.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings, setSetting } from '../repositories/settings';
import { listInstallmentsBySale } from '../repositories/installments';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment } from './payments';
import {
  listCollections,
  grantInstallmentExtension,
  logCollectionCall,
  dismissCollectionAlert,
  getCallHistory,
} from './collections';

const NOW = '2026-08-05T10:00:00.000Z';
const TODAY = '2026-11-20';
let db: Db;
let behindSaleId: number;
let currentSaleId: number;

/** Two accounts: one badly behind, one paid up to date. */
beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);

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
    NOW,
  );

  const behindCustomer = createPerson(db, { name: 'Behind Sahib', phone: '0300-1111111' }, NOW);
  ({ saleId: behindSaleId } = createSale(
    db,
    {
      khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0],
      customerId: behindCustomer, salePrice: 185000, advanceAmount: 160000,
      saleDate: '2026-08-05', method: 'cash',
      firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
    },
    NOW,
  ));

  const goodCustomer = createPerson(db, { name: 'Paid Up', phone: '0300-2222222' }, NOW);
  ({ saleId: currentSaleId } = createSale(
    db,
    {
      khataNumber: '1043', type: 'installment', motorcycleId: bikeIds[1],
      customerId: goodCustomer, salePrice: 185000, advanceAmount: 176500,
      saleDate: '2026-08-05', method: 'cash',
      firstDueDate: '2026-12-05', dueDay: 5, installmentAmount: 8500,
    },
    NOW,
  ));
});

describe('listCollections', () => {
  it('lists the account that is behind and not the one that is not yet due', () => {
    const rows = listCollections(db, TODAY);

    expect(rows).toHaveLength(1);
    expect(rows[0].customerName).toBe('Behind Sahib');
    expect(rows[0].khataNumber).toBe('1042');
  });

  it('flags the behind account as a defaulter with what is owed now', () => {
    const [row] = listCollections(db, TODAY);

    expect(row.bucket).toBe('defaulter');
    expect(row.account.missedCount).toBe(3);
    expect(row.amountDueNow).toBe(25000);
  });

  it('carries the customer phone number for calling', () => {
    expect(listCollections(db, TODAY)[0].customerPhone).toBe('0300-1111111');
  });

  it('picks up the paid-up account once its due date is near', () => {
    const rows = listCollections(db, '2026-12-01');
    expect(rows.map((r) => r.khataNumber).sort()).toEqual(['1042', '1043']);
    expect(rows.find((r) => r.khataNumber === '1043')!.bucket).toBe('dueSoon');
  });

  it('drops an account once it settles', () => {
    recordPayment(
      db,
      { saleId: behindSaleId, amount: 25000, method: 'cash', paidAt: '2026-11-20T10:00:00.000Z' },
      TODAY,
    );
    expect(listCollections(db, TODAY)).toEqual([]);
  });

  it('honours a raised defaulter threshold', () => {
    setSetting(db, 'defaulter_threshold', '5');
    expect(listCollections(db, TODAY)[0].bucket).toBe('overdue');
  });
});

describe('grantInstallmentExtension', () => {
  it('moves one installment and reduces the missed count', () => {
    const [first] = listInstallmentsBySale(db, behindSaleId);
    grantInstallmentExtension(
      db,
      { installmentId: first.id, newDueDate: '2026-12-20', reason: 'crop money due' },
      TODAY,
    );

    const [row] = listCollections(db, TODAY);
    expect(row.account.missedCount).toBe(2);
    expect(row.hasExtension).toBe(true);
  });

  it('keeps the account visible while marking it extended', () => {
    const installments = listInstallmentsBySale(db, behindSaleId);
    for (const row of installments) {
      grantInstallmentExtension(db, { installmentId: row.id, newDueDate: '2027-03-05' }, TODAY);
    }

    // Every installment pushed out, so nothing is due now — but the account
    // is not gone, it is simply no longer overdue.
    expect(listCollections(db, TODAY)).toEqual([]);
    expect(listCollections(db, '2027-03-01')).toHaveLength(1);
  });

  it('rejects an extension earlier than the original due date', () => {
    const [first] = listInstallmentsBySale(db, behindSaleId);
    expect(() =>
      grantInstallmentExtension(db, { installmentId: first.id, newDueDate: '2026-08-01' }, TODAY),
    ).toThrow('An extension must move the due date later');
  });

  it('rejects an extension on an unknown installment', () => {
    expect(() =>
      grantInstallmentExtension(db, { installmentId: 999, newDueDate: '2027-01-01' }, TODAY),
    ).toThrow('Installment 999 not found');
  });
});

describe('logCollectionCall', () => {
  it('records a call dated today', () => {
    logCollectionCall(db, { saleId: behindSaleId, outcome: 'promised', notes: 'Friday' }, TODAY);

    const calls = getCallHistory(db, behindSaleId);
    expect(calls).toHaveLength(1);
    expect(calls[0].calledOn).toBe(TODAY);
    expect(calls[0].outcome).toBe('promised');
  });

  it('shows the last contact date on the panel', () => {
    logCollectionCall(db, { saleId: behindSaleId, outcome: 'no_answer' }, '2026-11-18');
    logCollectionCall(db, { saleId: behindSaleId, outcome: 'promised' }, TODAY);

    expect(listCollections(db, TODAY)[0].lastCalledOn).toBe(TODAY);
  });

  it('shows no contact date before any call', () => {
    expect(listCollections(db, TODAY)[0].lastCalledOn).toBeNull();
  });
});

describe('dismissCollectionAlert', () => {
  it('marks the account dismissed without changing its debt', () => {
    dismissCollectionAlert(
      db,
      { saleId: behindSaleId, until: '2026-12-31', reason: 'owner said wait' },
      TODAY,
    );

    const [row] = listCollections(db, TODAY);
    expect(row.isDismissed).toBe(true);
    expect(row.account.outstanding).toBe(25000);
    expect(row.amountDueNow).toBe(25000);
  });

  it('stops marking it dismissed once the date passes', () => {
    dismissCollectionAlert(db, { saleId: behindSaleId, until: '2026-11-30' }, TODAY);

    expect(listCollections(db, '2026-12-01')[0].isDismissed).toBe(false);
  });

  it('rejects a dismissal date in the past', () => {
    expect(() =>
      dismissCollectionAlert(db, { saleId: behindSaleId, until: '2026-11-01' }, TODAY),
    ).toThrow('A dismissal must end in the future');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/services/collections.test.ts`
Expected: FAIL — cannot resolve `./collections`.

- [ ] **Step 3: Write the service**

Create `src/main/services/collections.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoDate } from '../domain/types';
import { buildCollections, type CollectionRow } from '../domain/collections';
import { listSales } from '../repositories/sales';
import { listInstallmentsBySale } from '../repositories/installments';
import { grantExtension } from '../repositories/extensions';
import {
  logCall,
  listCallsBySale,
  lastCallBySaleId,
  type CallOutcome,
  type CallRow,
} from '../repositories/collectionCalls';
import { dismissAlert, activeDismissalBySaleId } from '../repositories/dismissals';
import { findPersonById } from '../repositories/people';
import { isOnOrBefore } from '../domain/dates';
import { getAccount } from './payments';

/**
 * Builds the call list. Every account is derived fresh, which is the whole
 * point of not storing status: open the app after a fortnight away and the
 * panel is correct without any catch-up job.
 */
export function listCollections(
  db: Db,
  today: IsoDate,
  dueSoonDays = 7,
): CollectionRow[] {
  const dismissals = activeDismissalBySaleId(db, today);
  const lastCalls = lastCallBySaleId(db);

  const candidates = listSales(db)
    .filter((sale) => sale.type !== 'cash')
    .map((sale) => {
      const account = getAccount(db, sale.id, today);
      return {
        saleId: sale.id,
        khataNumber: sale.khataNumber,
        customerName: account.customer.name,
        customerPhone: account.customer.phone,
        account,
        dismissedUntil: dismissals[sale.id] ?? null,
        lastCalledOn: lastCalls[sale.id] ?? null,
      };
    });

  return buildCollections(candidates, today, dueSoonDays);
}

export function grantInstallmentExtension(
  db: Db,
  input: { installmentId: number; newDueDate: IsoDate; reason?: string | null },
  today: IsoDate,
): void {
  const installment = db
    .prepare('SELECT sale_id AS saleId, due_date AS dueDate FROM installments WHERE id = ?')
    .get(input.installmentId) as { saleId: number; dueDate: string } | undefined;

  if (!installment) {
    throw new Error(`Installment ${input.installmentId} not found`);
  }
  if (isOnOrBefore(input.newDueDate, installment.dueDate)) {
    throw new Error('An extension must move the due date later');
  }

  grantExtension(db, {
    installmentId: input.installmentId,
    newDueDate: input.newDueDate,
    reason: input.reason ?? null,
    grantedOn: today,
  });
}

export function logCollectionCall(
  db: Db,
  input: { saleId: number; outcome: CallOutcome; notes?: string | null },
  today: IsoDate,
): number {
  return logCall(db, {
    saleId: input.saleId,
    calledOn: today,
    outcome: input.outcome,
    notes: input.notes ?? null,
  });
}

/** Hides the account from this panel only. No balance changes, nothing is deleted. */
export function dismissCollectionAlert(
  db: Db,
  input: { saleId: number; until: IsoDate; reason?: string | null },
  today: IsoDate,
): number {
  if (isOnOrBefore(input.until, today)) {
    throw new Error('A dismissal must end in the future');
  }
  return dismissAlert(db, {
    saleId: input.saleId,
    until: input.until,
    reason: input.reason ?? null,
    madeOn: today,
  });
}

export function getCallHistory(db: Db, saleId: number): CallRow[] {
  return listCallsBySale(db, saleId);
}

export { listInstallmentsBySale };
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/services/collections.test.ts`
Expected: PASS — 16 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/collections.ts src/main/services/collections.test.ts
git commit -m "feat: collections service for the panel, extensions, calls and dismissals"
```

---

## Task 6: Daily activity and completed sales

**Files:**
- Create: `src/main/services/activity.ts`
- Test: `src/main/services/activity.test.ts`

**Interfaces:**
- Consumes: repositories from Phase 1; `getAccount` from `services/payments`.
- Produces, from `src/main/services/activity.ts`:

```ts
interface DayPayment { paymentId: number; paidAt: IsoTimestamp; customerName: string;
  khataNumber: string; receiptNo: string; amount: number; kind: PaymentKind; method: PaymentMethod }
interface DayActivity { date: IsoDate; payments: DayPayment[]; total: number;
  advanceTotal: number; installmentTotal: number }
getDayActivity(db: Db, date: IsoDate): DayActivity

interface CompletedSale { saleId: number; khataNumber: string; type: SaleType;
  customerName: string; motorcycle: string; engineNo: string; chitStatus: ChitStatus;
  salePrice: number; settledOn: IsoDate | null }
listCompletedSales(db: Db, today: IsoDate): CompletedSale[]
```

`getDayActivity` excludes `opening_balance` payments from every total, per spec section 4.6 — they are money collected before the system existed.

- [ ] **Step 1: Write the failing test**

Create `src/main/services/activity.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { insertPayment } from '../repositories/payments';
import { setChitStatus } from '../repositories/motorcycles';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment } from './payments';
import { getDayActivity, listCompletedSales } from './activity';

const NOW = '2026-08-05T10:00:00.000Z';
let db: Db;
let bikeIds: number[];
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
    ],
    NOW,
  );

  const customerId = createPerson(db, { name: 'Ali Raza' }, NOW);

  // Installment sale, advance 160,000, baqaya 25,000 in three rows.
  ({ saleId: installmentSaleId } = createSale(
    db,
    {
      khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0],
      customerId, salePrice: 185000, advanceAmount: 160000,
      saleDate: '2026-08-05', method: 'cash',
      firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
    },
    '2026-08-05T09:15:00.000Z',
  ));
});

describe('getDayActivity', () => {
  it('lists every payment taken on the chosen day', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:30:00.000Z' },
      '2026-09-05',
    );
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 3000, method: 'bank', paidAt: '2026-09-05T16:45:00.000Z' },
      '2026-09-05',
    );

    const day = getDayActivity(db, '2026-09-05');
    expect(day.payments).toHaveLength(2);
    expect(day.total).toBe(11500);
  });

  it('shows customer, khata number, receipt number and time for each', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:30:00.000Z' },
      '2026-09-05',
    );

    const [row] = getDayActivity(db, '2026-09-05').payments;
    expect(row.customerName).toBe('Ali Raza');
    expect(row.khataNumber).toBe('1042');
    expect(row.receiptNo).toBe('R-0002');
    expect(row.paidAt).toBe('2026-09-05T11:30:00.000Z');
  });

  it('separates advance money from installment money', () => {
    const day = getDayActivity(db, '2026-08-05');

    expect(day.advanceTotal).toBe(160000);
    expect(day.installmentTotal).toBe(0);
    expect(day.total).toBe(160000);
  });

  it('ignores payments from other days', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:30:00.000Z' },
      '2026-09-05',
    );

    expect(getDayActivity(db, '2026-09-06').payments).toEqual([]);
    expect(getDayActivity(db, '2026-09-06').total).toBe(0);
  });

  it('orders payments by the time they were taken', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 3000, method: 'cash', paidAt: '2026-09-05T16:45:00.000Z' },
      '2026-09-05',
    );
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 5000, method: 'cash', paidAt: '2026-09-05T09:15:00.000Z' },
      '2026-09-05',
    );

    expect(getDayActivity(db, '2026-09-05').payments.map((p) => p.amount)).toEqual([5000, 3000]);
  });

  it('excludes opening-balance payments from the totals', () => {
    insertPayment(db, {
      saleId: installmentSaleId,
      receiptNo: 'IMPORT-1',
      amount: 99999,
      paidAt: '2026-09-05T08:00:00.000Z',
      kind: 'opening_balance',
      method: 'other',
    });
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:30:00.000Z' },
      '2026-09-05',
    );

    const day = getDayActivity(db, '2026-09-05');
    expect(day.total).toBe(8500);
    expect(day.payments).toHaveLength(1);
  });

  it('reports an empty day rather than throwing', () => {
    const day = getDayActivity(db, '2027-01-01');
    expect(day).toEqual({
      date: '2027-01-01', payments: [], total: 0, advanceTotal: 0, installmentTotal: 0,
    });
  });
});

describe('listCompletedSales', () => {
  it('lists a cash sale immediately', () => {
    const customerId = createPerson(db, { name: 'Cash Buyer' }, NOW);
    createSale(
      db,
      {
        khataNumber: '1099', type: 'cash', motorcycleId: bikeIds[1], customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2026-08-06', method: 'cash',
      },
      '2026-08-06T10:00:00.000Z',
    );

    const completed = listCompletedSales(db, '2026-08-06');
    expect(completed).toHaveLength(1);
    expect(completed[0].khataNumber).toBe('1099');
    expect(completed[0].type).toBe('cash');
  });

  it('leaves out an installment sale still carrying a balance', () => {
    expect(listCompletedSales(db, '2026-09-05').map((s) => s.khataNumber)).not.toContain('1042');
  });

  it('adds an installment sale once its balance reaches zero', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 25000, method: 'cash', paidAt: '2026-11-26T10:00:00.000Z' },
      '2026-11-26',
    );

    const completed = listCompletedSales(db, '2026-11-26');
    expect(completed.map((s) => s.khataNumber)).toContain('1042');
  });

  it('carries the motorcycle and its chit status', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 25000, method: 'cash', paidAt: '2026-11-26T10:00:00.000Z' },
      '2026-11-26',
    );

    const row = listCompletedSales(db, '2026-11-26').find((s) => s.khataNumber === '1042')!;
    expect(row.engineNo).toBe('ENG-1');
    expect(row.motorcycle).toBe('Honda CD70');
    expect(row.chitStatus).toBe('pending');
  });

  it('reflects a chit that has since arrived', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 25000, method: 'cash', paidAt: '2026-11-26T10:00:00.000Z' },
      '2026-11-26',
    );
    setChitStatus(db, bikeIds[0], 'received');

    const row = listCompletedSales(db, '2026-11-26').find((s) => s.khataNumber === '1042')!;
    expect(row.chitStatus).toBe('received');
  });

  it('reports the date of the payment that settled the account', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 25000, method: 'cash', paidAt: '2026-11-26T10:00:00.000Z' },
      '2026-11-26',
    );

    const row = listCompletedSales(db, '2026-11-26').find((s) => s.khataNumber === '1042')!;
    expect(row.settledOn).toBe('2026-11-26');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/services/activity.test.ts`
Expected: FAIL — cannot resolve `./activity`.

- [ ] **Step 3: Write the service**

Create `src/main/services/activity.ts`:

```ts
import type { Db } from '../db/connection';
import type {
  ChitStatus,
  IsoDate,
  IsoTimestamp,
  PaymentKind,
  PaymentMethod,
  SaleType,
} from '../domain/types';
import { sumRupees } from '../domain/money';
import { listSales } from '../repositories/sales';
import { getAccount } from './payments';

export interface DayPayment {
  paymentId: number;
  paidAt: IsoTimestamp;
  customerName: string;
  khataNumber: string;
  receiptNo: string;
  amount: number;
  kind: PaymentKind;
  method: PaymentMethod;
}

export interface DayActivity {
  date: IsoDate;
  payments: DayPayment[];
  total: number;
  advanceTotal: number;
  installmentTotal: number;
}

/**
 * Opening-balance payments are money collected before this system existed
 * (spec section 4.6). They belong in a customer's ledger but never in income.
 */
export function getDayActivity(db: Db, date: IsoDate): DayActivity {
  const payments = db
    .prepare(
      `SELECT p.id AS paymentId, p.paid_at AS paidAt, p.receipt_no AS receiptNo,
              p.amount AS amount, p.kind AS kind, p.method AS method,
              s.khata_number AS khataNumber, c.name AS customerName
       FROM payments p
       JOIN sales  s ON s.id = p.sale_id
       JOIN people c ON c.id = s.customer_id
       WHERE substr(p.paid_at, 1, 10) = ?
         AND p.kind != 'opening_balance'
       ORDER BY p.paid_at, p.id`,
    )
    .all(date) as DayPayment[];

  return {
    date,
    payments,
    total: sumRupees(payments.map((p) => p.amount)),
    advanceTotal: sumRupees(
      payments.filter((p) => p.kind === 'advance').map((p) => p.amount),
    ),
    installmentTotal: sumRupees(
      payments.filter((p) => p.kind === 'installment').map((p) => p.amount),
    ),
  };
}

export interface CompletedSale {
  saleId: number;
  khataNumber: string;
  type: SaleType;
  customerName: string;
  motorcycle: string;
  engineNo: string;
  chitStatus: ChitStatus;
  salePrice: number;
  settledOn: IsoDate | null;
}

/**
 * A sale is complete when its outstanding balance reaches zero (spec 4.5).
 * Completion is derived, so this list is always in step with the ledger.
 */
export function listCompletedSales(db: Db, today: IsoDate): CompletedSale[] {
  const completed: CompletedSale[] = [];

  for (const sale of listSales(db)) {
    const account = getAccount(db, sale.id, today);
    if (!account.isComplete) continue;

    const last = account.payments.at(-1) ?? null;

    completed.push({
      saleId: sale.id,
      khataNumber: sale.khataNumber,
      type: sale.type,
      customerName: account.customer.name,
      motorcycle: `${account.motorcycle.company} ${account.motorcycle.model}`,
      engineNo: account.motorcycle.engineNo,
      chitStatus: account.motorcycle.chitStatus,
      salePrice: sale.salePrice,
      settledOn: last ? last.paidAt.slice(0, 10) : null,
    });
  }

  return completed;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/services/activity.test.ts`
Expected: PASS — 13 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/activity.ts src/main/services/activity.test.ts
git commit -m "feat: daily collection activity and completed sales history"
```

---

## Task 7: IPC and renderer client additions

**Files:**
- Modify: `src/main/ipc/schemas.ts`, `src/main/ipc/index.ts`, `src/main/preload.ts`, `src/renderer/ipc.ts`
- Test: `src/main/ipc/schemas.test.ts` (extend)

**Interfaces:**
- Consumes: services from Tasks 5–6.
- Produces new channels: `collections:list` · `collections:grantExtension` · `collections:logCall` · `collections:dismiss` · `collections:callHistory` · `activity:day` · `sales:completed`.

- [ ] **Step 1: Write the failing schema test**

Append to `src/main/ipc/schemas.test.ts`:

```ts
import {
  grantExtensionSchema,
  logCallSchema,
  dismissSchema,
  daySchema,
} from './schemas';

describe('grantExtensionSchema', () => {
  const valid = { installmentId: 1, newDueDate: '2026-12-20', reason: 'crop money' };

  it('accepts a valid extension', () => {
    expect(grantExtensionSchema.parse(valid).newDueDate).toBe('2026-12-20');
  });

  it('accepts an extension with no reason', () => {
    expect(grantExtensionSchema.parse({ installmentId: 1, newDueDate: '2026-12-20' })).toBeTruthy();
  });

  it('rejects a malformed date', () => {
    expect(() => grantExtensionSchema.parse({ ...valid, newDueDate: '20/12/2026' })).toThrow();
  });
});

describe('logCallSchema', () => {
  it('accepts each allowed outcome', () => {
    for (const outcome of ['promised', 'no_answer', 'refused', 'paid', 'other']) {
      expect(logCallSchema.parse({ saleId: 1, outcome }).outcome).toBe(outcome);
    }
  });

  it('rejects an outcome outside the set', () => {
    expect(() => logCallSchema.parse({ saleId: 1, outcome: 'shouted' })).toThrow();
  });
});

describe('dismissSchema', () => {
  it('accepts a dismissal with an end date', () => {
    expect(dismissSchema.parse({ saleId: 1, until: '2026-12-31' }).until).toBe('2026-12-31');
  });

  it('requires an end date', () => {
    expect(() => dismissSchema.parse({ saleId: 1 })).toThrow();
  });
});

describe('daySchema', () => {
  it('accepts an ISO date', () => {
    expect(daySchema.parse({ date: '2026-09-05' }).date).toBe('2026-09-05');
  });

  it('rejects a non-ISO date', () => {
    expect(() => daySchema.parse({ date: '05-09-2026' })).toThrow();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/ipc`
Expected: FAIL — `grantExtensionSchema` is not exported.

- [ ] **Step 3: Add the schemas**

Append to `src/main/ipc/schemas.ts`:

```ts
export const callOutcomeSchema = z.enum([
  'promised',
  'no_answer',
  'refused',
  'paid',
  'other',
]);

export const listCollectionsSchema = z.object({
  dueSoonDays: z.number().int().positive().optional(),
});

export const grantExtensionSchema = z.object({
  installmentId: z.number().int().positive(),
  newDueDate: isoDate,
  reason: z.string().nullish(),
});

export const logCallSchema = z.object({
  saleId: z.number().int().positive(),
  outcome: callOutcomeSchema,
  notes: z.string().nullish(),
});

export const dismissSchema = z.object({
  saleId: z.number().int().positive(),
  until: isoDate,
  reason: z.string().nullish(),
});

export const daySchema = z.object({ date: isoDate });
```

- [ ] **Step 4: Register the channels**

In `src/main/ipc/index.ts`, add the imports:

```ts
import {
  listCollections,
  grantInstallmentExtension,
  logCollectionCall,
  dismissCollectionAlert,
  getCallHistory,
} from '../services/collections';
import { getDayActivity, listCompletedSales } from '../services/activity';
```

and add these handlers inside `registerIpcHandlers`:

```ts
  handle('collections:list', schemas.listCollectionsSchema, ({ dueSoonDays }) =>
    listCollections(db, today(), dueSoonDays),
  );

  handle('collections:grantExtension', schemas.grantExtensionSchema, (input) =>
    grantInstallmentExtension(db, input, today()),
  );

  handle('collections:logCall', schemas.logCallSchema, (input) =>
    logCollectionCall(db, input, today()),
  );

  handle('collections:dismiss', schemas.dismissSchema, (input) =>
    dismissCollectionAlert(db, input, today()),
  );

  handle('collections:callHistory', schemas.saleIdSchema, ({ saleId }) =>
    getCallHistory(db, saleId),
  );

  handle('activity:day', schemas.daySchema, ({ date }) => getDayActivity(db, date));

  handle('sales:completed', schemas.listCollectionsSchema, () =>
    listCompletedSales(db, today()),
  );
```

- [ ] **Step 5: Extend the preload bridge**

In `src/main/preload.ts`, add to the `api` object:

```ts
  listCollections: (payload: unknown) => ipcRenderer.invoke('collections:list', payload ?? {}),
  grantExtension: (payload: unknown) => ipcRenderer.invoke('collections:grantExtension', payload),
  logCall: (payload: unknown) => ipcRenderer.invoke('collections:logCall', payload),
  dismissAlert: (payload: unknown) => ipcRenderer.invoke('collections:dismiss', payload),
  callHistory: (payload: unknown) => ipcRenderer.invoke('collections:callHistory', payload),
  dayActivity: (payload: unknown) => ipcRenderer.invoke('activity:day', payload),
  completedSales: () => ipcRenderer.invoke('sales:completed', {}),
```

- [ ] **Step 6: Extend the typed client**

In `src/renderer/ipc.ts`, add the imports:

```ts
import type { CollectionRow } from '../main/domain/collections';
import type { CallOutcome, CallRow } from '../main/repositories/collectionCalls';
import type { DayActivity, CompletedSale } from '../main/services/activity';
```

and add to the `ShowroomApi` interface:

```ts
  listCollections(payload?: { dueSoonDays?: number }): Promise<CollectionRow[]>;
  grantExtension(payload: {
    installmentId: number; newDueDate: string; reason?: string | null;
  }): Promise<void>;
  logCall(payload: { saleId: number; outcome: CallOutcome; notes?: string | null }): Promise<number>;
  dismissAlert(payload: { saleId: number; until: string; reason?: string | null }): Promise<number>;
  callHistory(payload: { saleId: number }): Promise<CallRow[]>;
  dayActivity(payload: { date: string }): Promise<DayActivity>;
  completedSales(): Promise<CompletedSale[]>;
```

- [ ] **Step 7: Extend the test double**

In `src/renderer/testing/mockApi.ts`, add to the default `api` object, before the spread of `overrides`:

```ts
    listCollections: vi.fn().mockResolvedValue([]),
    grantExtension: vi.fn().mockResolvedValue(undefined),
    logCall: vi.fn().mockResolvedValue(1),
    dismissAlert: vi.fn().mockResolvedValue(1),
    callHistory: vi.fn().mockResolvedValue([]),
    dayActivity: vi.fn().mockResolvedValue({
      date: '2026-09-05', payments: [], total: 0, advanceTotal: 0, installmentTotal: 0,
    }),
    completedSales: vi.fn().mockResolvedValue([]),
```

- [ ] **Step 8: Run the whole suite**

Run: `npx vitest run`
Expected: PASS — every earlier test still green, plus 10 new schema tests.

- [ ] **Step 9: Commit**

```bash
git add src/main/ipc src/main/preload.ts src/renderer/ipc.ts src/renderer/testing/mockApi.ts
git commit -m "feat: IPC channels for collections, daily activity and completed sales"
```

---

## Task 8: Collections screen

**Files:**
- Create: `src/renderer/screens/Collections.tsx`
- Modify: `src/renderer/App.tsx`, `src/renderer/styles.css`
- Test: `src/renderer/screens/Collections.test.tsx`

**Interfaces:**
- Consumes: `api`, `Money`, `Field`; `CollectionRow` from `main/domain/collections`.
- Produces: `<Collections onOpenAccount={(saleId: number) => void} />`; `Screen` gains `'collections'`.

The call list, grouped by bucket. Each row offers logging a call, granting an extension on the next unpaid installment, and dismissing the alert. Dismissed rows are hidden behind a toggle rather than removed.

- [ ] **Step 1: Write the failing test**

Create `src/renderer/screens/Collections.test.tsx`:

```tsx
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { Collections } from './Collections';

function row(overrides: Record<string, unknown> = {}) {
  return {
    saleId: 1,
    khataNumber: '1042',
    customerName: 'Behind Sahib',
    customerPhone: '0300-1111111',
    bucket: 'defaulter',
    amountDueNow: 25000,
    nextDueDate: '2026-09-05',
    hasExtension: false,
    isDismissed: false,
    dismissedUntil: null,
    lastCalledOn: null,
    account: {
      missedCount: 3,
      outstanding: 25000,
      isDefaulter: true,
      isComplete: false,
      installments: [
        {
          id: 101, number: 1, dueDate: '2026-09-05', effectiveDueDate: '2026-09-05',
          amount: 8500, allocated: 0, shortfall: 8500, status: 'overdue', isExtended: false,
        },
      ],
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Collections screen', () => {
  it('lists an account needing chasing', async () => {
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]) });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Behind Sahib')).toBeInTheDocument();
    expect(screen.getByText('1042')).toBeInTheDocument();
    expect(screen.getByText('0300-1111111')).toBeInTheDocument();
  });

  it('shows what is owed now and how many payments were missed', async () => {
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]) });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Rs 25,000')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('groups rows under their bucket heading', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([
        row(),
        row({ saleId: 2, khataNumber: '1043', customerName: 'One Behind', bucket: 'overdue' }),
        row({ saleId: 3, khataNumber: '1044', customerName: 'Coming Up', bucket: 'dueSoon' }),
      ]),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Defaulters')).toBeInTheDocument();
    expect(screen.getByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('Due Soon')).toBeInTheDocument();
  });

  it('marks an account that carries an extension', async () => {
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row({ hasExtension: true })]) });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Extended')).toBeInTheDocument();
  });

  it('hides dismissed rows until the toggle is turned on', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([
        row({ saleId: 2, customerName: 'Dismissed Sahib', isDismissed: true, dismissedUntil: '2026-12-31' }),
      ]),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    await waitFor(() => {
      expect(screen.queryByText('Dismissed Sahib')).not.toBeInTheDocument();
    });

    await userEvent.click(screen.getByLabelText('Show dismissed'));
    expect(await screen.findByText('Dismissed Sahib')).toBeInTheDocument();
  });

  it('says so when nobody needs chasing', async () => {
    installMockApi({ listCollections: vi.fn().mockResolvedValue([]) });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText(/Nobody needs chasing/)).toBeInTheDocument();
  });

  it('shows when the customer was last contacted', async () => {
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row({ lastCalledOn: '2026-11-18' })]) });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('2026-11-18')).toBeInTheDocument();
  });

  it('logs a call', async () => {
    const logCall = vi.fn().mockResolvedValue(1);
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]), logCall });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Log Call' }));
    await userEvent.selectOptions(screen.getByLabelText('Outcome'), 'promised');
    await userEvent.type(screen.getByLabelText('Call Notes'), 'will pay Friday');
    await userEvent.click(screen.getByRole('button', { name: 'Save Call' }));

    await waitFor(() => {
      expect(logCall).toHaveBeenCalledWith({
        saleId: 1, outcome: 'promised', notes: 'will pay Friday',
      });
    });
  });

  it('grants an extension on the next unpaid installment', async () => {
    const grantExtension = vi.fn().mockResolvedValue(undefined);
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]), grantExtension });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Extend' }));
    await userEvent.type(screen.getByLabelText('New Due Date'), '2026-12-20');
    await userEvent.type(screen.getByLabelText('Extension Reason'), 'crop money');
    await userEvent.click(screen.getByRole('button', { name: 'Save Extension' }));

    await waitFor(() => {
      expect(grantExtension).toHaveBeenCalledWith({
        installmentId: 101, newDueDate: '2026-12-20', reason: 'crop money',
      });
    });
  });

  it('dismisses an alert', async () => {
    const dismissAlert = vi.fn().mockResolvedValue(1);
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]), dismissAlert });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    await userEvent.type(screen.getByLabelText('Hide Until'), '2026-12-31');
    await userEvent.type(screen.getByLabelText('Dismiss Reason'), 'owner said wait');
    await userEvent.click(screen.getByRole('button', { name: 'Save Dismissal' }));

    await waitFor(() => {
      expect(dismissAlert).toHaveBeenCalledWith({
        saleId: 1, until: '2026-12-31', reason: 'owner said wait',
      });
    });
  });

  it('says plainly that dismissing does not clear the debt', async () => {
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]) });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(screen.getByText(/does not change what is owed/)).toBeInTheDocument();
  });

  it('reloads after an action so the panel reflects it', async () => {
    const listCollections = vi.fn().mockResolvedValue([row()]);
    installMockApi({ listCollections, logCall: vi.fn().mockResolvedValue(1) });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Log Call' }));
    await userEvent.selectOptions(screen.getByLabelText('Outcome'), 'no_answer');
    await userEvent.click(screen.getByRole('button', { name: 'Save Call' }));

    await waitFor(() => expect(listCollections).toHaveBeenCalledTimes(2));
  });

  it('opens the full account', async () => {
    const onOpenAccount = vi.fn();
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]) });
    render(<Collections onOpenAccount={onOpenAccount} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Open' }));
    expect(onOpenAccount).toHaveBeenCalledWith(1);
  });

  it('shows the error when an extension is rejected', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([row()]),
      grantExtension: vi.fn().mockRejectedValue(new Error('An extension must move the due date later')),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Extend' }));
    await userEvent.type(screen.getByLabelText('New Due Date'), '2026-08-01');
    await userEvent.click(screen.getByRole('button', { name: 'Save Extension' }));

    expect(await screen.findByText(/must move the due date later/)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/screens/Collections.test.tsx`
Expected: FAIL — cannot resolve `./Collections`.

- [ ] **Step 3: Write the screen**

Create `src/renderer/screens/Collections.tsx`:

```tsx
import { useCallback, useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { Field } from '../components/Field';
import type { CollectionRow, CollectionBucket } from '../../main/domain/collections';
import type { CallOutcome } from '../../main/repositories/collectionCalls';

const BUCKET_HEADINGS: { bucket: CollectionBucket; heading: string }[] = [
  { bucket: 'defaulter', heading: 'Defaulters' },
  { bucket: 'overdue', heading: 'Overdue' },
  { bucket: 'dueSoon', heading: 'Due Soon' },
];

type Dialog = 'call' | 'extend' | 'dismiss';

export function Collections({
  onOpenAccount,
}: {
  onOpenAccount: (saleId: number) => void;
}): JSX.Element {
  const [rows, setRows] = useState<CollectionRow[]>([]);
  const [showDismissed, setShowDismissed] = useState(false);
  const [open, setOpen] = useState<{ saleId: number; dialog: Dialog } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [outcome, setOutcome] = useState<CallOutcome>('promised');
  const [callNotes, setCallNotes] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [extensionReason, setExtensionReason] = useState('');
  const [hideUntil, setHideUntil] = useState('');
  const [dismissReason, setDismissReason] = useState('');

  const reload = useCallback(async () => {
    setRows(await api.listCollections());
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  function closeDialog(): void {
    setOpen(null);
    setError(null);
    setCallNotes('');
    setNewDueDate('');
    setExtensionReason('');
    setHideUntil('');
    setDismissReason('');
  }

  async function run(action: () => Promise<unknown>): Promise<void> {
    setError(null);
    try {
      await action();
      closeDialog();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const visible = rows.filter((row) => showDismissed || !row.isDismissed);

  return (
    <>
      <h2>Collections</h2>

      <div className="panel">
        <label className="inline">
          <input
            type="checkbox"
            aria-label="Show dismissed"
            checked={showDismissed}
            onChange={(e) => setShowDismissed(e.target.checked)}
          />
          <span>Show dismissed</span>
        </label>
      </div>

      {visible.length === 0 && (
        <div className="panel">
          <p className="empty">Nobody needs chasing today.</p>
        </div>
      )}

      {BUCKET_HEADINGS.map(({ bucket, heading }) => {
        const group = visible.filter((row) => row.bucket === bucket);
        if (group.length === 0) return null;

        return (
          <div className="panel" key={bucket}>
            <h3>{heading}</h3>
            <table>
              <thead>
                <tr>
                  <th>Khata</th><th>Customer</th><th>Phone</th>
                  <th className="num">Due Now</th><th className="num">Missed</th>
                  <th>Next Due</th><th>Last Called</th><th />
                </tr>
              </thead>
              <tbody>
                {group.map((row) => (
                  <tr key={row.saleId}>
                    <td>{row.khataNumber}</td>
                    <td>
                      {row.customerName}
                      {row.hasExtension && <span className="pill pill-due"> Extended</span>}
                      {row.isDismissed && <span className="field-hint"> dismissed</span>}
                    </td>
                    <td>{row.customerPhone}</td>
                    <td className="num"><Money amount={row.amountDueNow} /></td>
                    <td className="num">{row.account.missedCount}</td>
                    <td>{row.nextDueDate}</td>
                    <td>{row.lastCalledOn ?? '—'}</td>
                    <td>
                      <button onClick={() => onOpenAccount(row.saleId)}>Open</button>
                      <button onClick={() => setOpen({ saleId: row.saleId, dialog: 'call' })}>
                        Log Call
                      </button>
                      <button onClick={() => setOpen({ saleId: row.saleId, dialog: 'extend' })}>
                        Extend
                      </button>
                      <button onClick={() => setOpen({ saleId: row.saleId, dialog: 'dismiss' })}>
                        Dismiss
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}

      {open?.dialog === 'call' && (
        <div className="panel">
          <h3>Log Call</h3>
          <div className="row">
            <Field label="Outcome">
              <select
                aria-label="Outcome"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as CallOutcome)}
              >
                <option value="promised">Promised to pay</option>
                <option value="no_answer">No answer</option>
                <option value="refused">Refused</option>
                <option value="paid">Paid</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Call Notes">
              <input
                aria-label="Call Notes"
                value={callNotes}
                onChange={(e) => setCallNotes(e.target.value)}
              />
            </Field>
          </div>
          <button
            className="primary"
            onClick={() =>
              void run(() =>
                api.logCall({
                  saleId: open.saleId,
                  outcome,
                  notes: callNotes.trim() || null,
                }),
              )
            }
          >
            Save Call
          </button>
          <button onClick={closeDialog}>Cancel</button>
          {error && <p className="error">{error}</p>}
        </div>
      )}

      {open?.dialog === 'extend' && (
        <div className="panel">
          <h3>Extend Next Installment</h3>
          <div className="row">
            <Field label="New Due Date">
              <input
                aria-label="New Due Date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                placeholder="2026-12-20"
              />
            </Field>
            <Field label="Extension Reason">
              <input
                aria-label="Extension Reason"
                value={extensionReason}
                onChange={(e) => setExtensionReason(e.target.value)}
              />
            </Field>
          </div>
          <button
            className="primary"
            onClick={() => {
              const row = rows.find((r) => r.saleId === open.saleId)!;
              // Extensions are per installment, so this moves the oldest unpaid one.
              const target = row.account.installments.find((i) => i.status !== 'paid');
              if (!target) return;
              void run(() =>
                api.grantExtension({
                  installmentId: target.id,
                  newDueDate,
                  reason: extensionReason.trim() || null,
                }),
              );
            }}
          >
            Save Extension
          </button>
          <button onClick={closeDialog}>Cancel</button>
          {error && <p className="error">{error}</p>}
        </div>
      )}

      {open?.dialog === 'dismiss' && (
        <div className="panel">
          <h3>Dismiss Alert</h3>
          <p className="field-hint">
            This only hides the account from this panel. It does not change what is owed,
            and the account stays visible everywhere else.
          </p>
          <div className="row">
            <Field label="Hide Until">
              <input
                aria-label="Hide Until"
                value={hideUntil}
                onChange={(e) => setHideUntil(e.target.value)}
                placeholder="2026-12-31"
              />
            </Field>
            <Field label="Dismiss Reason">
              <input
                aria-label="Dismiss Reason"
                value={dismissReason}
                onChange={(e) => setDismissReason(e.target.value)}
              />
            </Field>
          </div>
          <button
            className="primary"
            onClick={() =>
              void run(() =>
                api.dismissAlert({
                  saleId: open.saleId,
                  until: hideUntil,
                  reason: dismissReason.trim() || null,
                }),
              )
            }
          >
            Save Dismissal
          </button>
          <button onClick={closeDialog}>Cancel</button>
          {error && <p className="error">{error}</p>}
        </div>
      )}
    </>
  );
}
```

- [ ] **Step 4: Add the inline-label style**

Append to `src/renderer/styles.css`:

```css
.inline { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.inline input[type="checkbox"] { width: auto; }
td button { margin-right: 5px; }
```

- [ ] **Step 5: Add it to the shell**

In `src/renderer/App.tsx`, extend the `Screen` union and the nav:

```tsx
export type Screen =
  | 'stock'
  | 'newSale'
  | 'account'
  | 'recordPayment'
  | 'collections'
  | 'dailyActivity'
  | 'completedSales'
  | 'search'
  | 'settings';

const NAV: { screen: Screen; label: string }[] = [
  { screen: 'search', label: 'Search' },
  { screen: 'collections', label: 'Collections' },
  { screen: 'stock', label: 'Stock' },
  { screen: 'newSale', label: 'New Sale' },
  { screen: 'recordPayment', label: 'Record Payment' },
  { screen: 'dailyActivity', label: 'Daily Activity' },
  { screen: 'completedSales', label: 'Completed Sales' },
  { screen: 'settings', label: 'Settings' },
];
```

Add the import and the render branch:

```tsx
import { Collections } from './screens/Collections';
```

```tsx
        {screen === 'collections' && <Collections onOpenAccount={openAccount} />}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npx vitest run src/renderer/screens/Collections.test.tsx`
Expected: PASS — 14 tests.

- [ ] **Step 7: Commit**

```bash
git add src/renderer/screens/Collections.tsx src/renderer/screens/Collections.test.tsx src/renderer/App.tsx src/renderer/styles.css
git commit -m "feat: collections panel with calls, extensions and dismissals"
```

---

## Task 9: Daily Activity and Completed Sales screens

**Files:**
- Create: `src/renderer/screens/DailyActivity.tsx`, `src/renderer/screens/CompletedSales.tsx`
- Modify: `src/renderer/App.tsx`
- Test: `src/renderer/screens/DailyActivity.test.tsx`, `src/renderer/screens/CompletedSales.test.tsx`

**Interfaces:**
- Consumes: `api`, `Money`, `Field`; `DayActivity`, `CompletedSale` from `main/services/activity`.
- Produces: `<DailyActivity />`, `<CompletedSales onOpenAccount={(saleId: number) => void} />`.

- [ ] **Step 1: Write the failing tests**

Create `src/renderer/screens/DailyActivity.test.tsx`:

```tsx
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { DailyActivity } from './DailyActivity';

const day = {
  date: '2026-09-05',
  payments: [
    {
      paymentId: 1, paidAt: '2026-09-05T11:30:00.000Z', customerName: 'Ali Raza',
      khataNumber: '1042', receiptNo: 'R-0002', amount: 8500,
      kind: 'installment' as const, method: 'cash' as const,
    },
    {
      paymentId: 2, paidAt: '2026-09-05T16:45:00.000Z', customerName: 'New Buyer',
      khataNumber: '1050', receiptNo: 'R-0003', amount: 40000,
      kind: 'advance' as const, method: 'bank' as const,
    },
  ],
  total: 48500,
  advanceTotal: 40000,
  installmentTotal: 8500,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DailyActivity screen', () => {
  it('lists every payment taken that day', async () => {
    installMockApi({ dayActivity: vi.fn().mockResolvedValue(day) });
    render(<DailyActivity />);

    expect(await screen.findByText('R-0002')).toBeInTheDocument();
    expect(screen.getByText('R-0003')).toBeInTheDocument();
    expect(screen.getByText('Ali Raza')).toBeInTheDocument();
  });

  it('shows the day total and the split by kind', async () => {
    installMockApi({ dayActivity: vi.fn().mockResolvedValue(day) });
    render(<DailyActivity />);

    expect(await screen.findByText('Rs 48,500')).toBeInTheDocument();
    expect(screen.getByText('Rs 40,000')).toBeInTheDocument();
    expect(screen.getByText('Rs 8,500')).toBeInTheDocument();
  });

  it('shows the time each payment was taken', async () => {
    installMockApi({ dayActivity: vi.fn().mockResolvedValue(day) });
    render(<DailyActivity />);

    expect(await screen.findByText(/11:30/)).toBeInTheDocument();
  });

  it('reloads when a different day is chosen', async () => {
    const dayActivity = vi.fn().mockResolvedValue(day);
    installMockApi({ dayActivity });
    render(<DailyActivity />);
    await screen.findByText('R-0002');

    const picker = screen.getByLabelText('Date');
    await userEvent.clear(picker);
    await userEvent.type(picker, '2026-09-06');

    await waitFor(() => {
      expect(dayActivity).toHaveBeenLastCalledWith({ date: '2026-09-06' });
    });
  });

  it('says so on a day with no collections', async () => {
    installMockApi({
      dayActivity: vi.fn().mockResolvedValue({
        date: '2026-09-06', payments: [], total: 0, advanceTotal: 0, installmentTotal: 0,
      }),
    });
    render(<DailyActivity />);

    expect(await screen.findByText(/No payments were taken/)).toBeInTheDocument();
  });
});
```

Create `src/renderer/screens/CompletedSales.test.tsx`:

```tsx
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { CompletedSales } from './CompletedSales';

const completed = [
  {
    saleId: 1, khataNumber: '1042', type: 'installment' as const,
    customerName: 'Ali Raza', motorcycle: 'Honda CD70', engineNo: 'ENG-1',
    chitStatus: 'pending' as const, salePrice: 185000, settledOn: '2026-11-26',
  },
  {
    saleId: 2, khataNumber: '1099', type: 'cash' as const,
    customerName: 'Cash Buyer', motorcycle: 'Honda CD70', engineNo: 'ENG-2',
    chitStatus: 'received' as const, salePrice: 185000, settledOn: '2026-08-06',
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('CompletedSales screen', () => {
  it('lists finished contracts', async () => {
    installMockApi({ completedSales: vi.fn().mockResolvedValue(completed) });
    render(<CompletedSales onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('1042')).toBeInTheDocument();
    expect(screen.getByText('1099')).toBeInTheDocument();
  });

  it('names the sale type in the showroom vocabulary', async () => {
    installMockApi({
      completedSales: vi.fn().mockResolvedValue([
        { ...completed[0], type: 'muddat' as const },
      ]),
    });
    render(<CompletedSales onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Muddat Plan')).toBeInTheDocument();
  });

  it('carries the chit status through', async () => {
    installMockApi({ completedSales: vi.fn().mockResolvedValue(completed) });
    render(<CompletedSales onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Pending')).toBeInTheDocument();
    expect(screen.getByText('Received')).toBeInTheDocument();
  });

  it('shows when each account settled', async () => {
    installMockApi({ completedSales: vi.fn().mockResolvedValue(completed) });
    render(<CompletedSales onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('2026-11-26')).toBeInTheDocument();
  });

  it('opens a completed account', async () => {
    const onOpenAccount = vi.fn();
    installMockApi({ completedSales: vi.fn().mockResolvedValue(completed) });
    render(<CompletedSales onOpenAccount={onOpenAccount} />);

    await userEvent.click((await screen.findAllByRole('button', { name: 'Open' }))[0]);
    expect(onOpenAccount).toHaveBeenCalledWith(1);
  });

  it('says so when nothing has completed yet', async () => {
    installMockApi({ completedSales: vi.fn().mockResolvedValue([]) });
    render(<CompletedSales onOpenAccount={vi.fn()} />);

    expect(await screen.findByText(/No completed sales yet/)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/renderer/screens/DailyActivity.test.tsx src/renderer/screens/CompletedSales.test.tsx`
Expected: FAIL — cannot resolve `./DailyActivity`.

- [ ] **Step 3: Write the Daily Activity screen**

Create `src/renderer/screens/DailyActivity.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import { Field } from '../components/Field';
import type { DayActivity as DayActivityData } from '../../main/services/activity';

const KIND_LABELS: Record<string, string> = {
  advance: 'Advance',
  installment: 'Installment',
  opening_balance: 'Opening Balance',
};

function timeOf(paidAt: string): string {
  return new Date(paidAt).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function DailyActivity(): JSX.Element {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [day, setDay] = useState<DayActivityData | null>(null);

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    void api.dayActivity({ date }).then(setDay);
  }, [date]);

  return (
    <>
      <h2>Daily Activity</h2>

      <div className="panel">
        <Field label="Date">
          <input aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>

      {day && (
        <>
          <div className="panel">
            <div className="row">
              <div>
                <div className="field-label">Total Collected</div>
                <strong><Money amount={day.total} /></strong>
              </div>
              <div>
                <div className="field-label">Advances</div>
                <Money amount={day.advanceTotal} />
              </div>
              <div>
                <div className="field-label">Installments</div>
                <Money amount={day.installmentTotal} />
              </div>
            </div>
          </div>

          <div className="panel">
            <table>
              <thead>
                <tr>
                  <th>Time</th><th>Receipt No</th><th>Customer</th>
                  <th>Khata Number</th><th>Type</th><th>Method</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {day.payments.map((payment) => (
                  <tr key={payment.paymentId}>
                    <td>{timeOf(payment.paidAt)}</td>
                    <td>{payment.receiptNo}</td>
                    <td>{payment.customerName}</td>
                    <td>{payment.khataNumber}</td>
                    <td>{KIND_LABELS[payment.kind]}</td>
                    <td>{payment.method}</td>
                    <td className="num"><Money amount={payment.amount} /></td>
                  </tr>
                ))}
                {day.payments.length === 0 && (
                  <tr>
                    <td colSpan={7} className="empty">No payments were taken on this day.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
```

- [ ] **Step 4: Write the Completed Sales screen**

Create `src/renderer/screens/CompletedSales.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from '../components/Money';
import type { CompletedSale } from '../../main/services/activity';
import type { SaleType } from '../../main/domain/types';

const TYPE_LABELS: Record<SaleType, string> = {
  cash: 'Cash',
  installment: 'Installment',
  muddat: 'Muddat Plan',
};

export function CompletedSales({
  onOpenAccount,
}: {
  onOpenAccount: (saleId: number) => void;
}): JSX.Element {
  const [rows, setRows] = useState<CompletedSale[]>([]);

  useEffect(() => {
    void api.completedSales().then(setRows);
  }, []);

  return (
    <>
      <h2>Completed Sales</h2>

      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Khata Number</th><th>Customer</th><th>Motorcycle</th>
              <th>Engine No</th><th>Type</th>
              <th className="num">Sale Price</th>
              <th>Settled On</th><th>Chit</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.saleId}>
                <td>{row.khataNumber}</td>
                <td>{row.customerName}</td>
                <td>{row.motorcycle}</td>
                <td>{row.engineNo}</td>
                <td>{TYPE_LABELS[row.type]}</td>
                <td className="num"><Money amount={row.salePrice} /></td>
                <td>{row.settledOn ?? '—'}</td>
                <td>{row.chitStatus === 'received' ? 'Received' : 'Pending'}</td>
                <td><button onClick={() => onOpenAccount(row.saleId)}>Open</button></td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={9} className="empty">No completed sales yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
```

- [ ] **Step 5: Add both to the shell**

In `src/renderer/App.tsx`, add the imports and render branches:

```tsx
import { DailyActivity } from './screens/DailyActivity';
import { CompletedSales } from './screens/CompletedSales';
```

```tsx
        {screen === 'dailyActivity' && <DailyActivity />}
        {screen === 'completedSales' && <CompletedSales onOpenAccount={openAccount} />}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run src/renderer`
Expected: PASS — 11 new tests.

- [ ] **Step 7: Commit**

```bash
git add src/renderer/screens/DailyActivity.tsx src/renderer/screens/DailyActivity.test.tsx src/renderer/screens/CompletedSales.tsx src/renderer/screens/CompletedSales.test.tsx src/renderer/App.tsx
git commit -m "feat: daily activity reconciliation and completed sales history screens"
```

---

## Task 10: Extensions and call history on the Account screen

**Files:**
- Modify: `src/renderer/screens/Account.tsx`
- Test: `src/renderer/screens/Account.test.tsx` (extend)

**Interfaces:**
- Consumes: `api.grantExtension`, `api.callHistory`.
- Produces: an **Extend** button per unpaid installment, and a call history panel.

The collections panel extends the *oldest* unpaid installment. The account screen lets the owner pick any of them, which is what happens when a customer negotiates about a specific month.

- [ ] **Step 1: Write the failing test**

Append to `src/renderer/screens/Account.test.tsx`:

```tsx
describe('Account screen extensions and calls', () => {
  it('offers an extension on each unpaid installment', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    // Two installments, neither paid.
    expect(screen.getAllByRole('button', { name: 'Extend' })).toHaveLength(2);
  });

  it('offers no extension on a paid installment', async () => {
    const view = accountView();
    view.installments[0].status = 'paid';
    view.installments[0].allocated = 8500;
    view.installments[0].shortfall = 0;
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view) });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    expect(screen.getAllByRole('button', { name: 'Extend' })).toHaveLength(1);
  });

  it('grants an extension on the chosen installment', async () => {
    const grantExtension = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()), grantExtension });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getAllByRole('button', { name: 'Extend' })[1]);
    await userEvent.type(screen.getByLabelText('New Due Date'), '2027-01-05');
    await userEvent.click(screen.getByRole('button', { name: 'Save Extension' }));

    await waitFor(() => {
      expect(grantExtension).toHaveBeenCalledWith({
        installmentId: 102, newDueDate: '2027-01-05', reason: null,
      });
    });
  });

  it('marks an extended installment in the schedule', async () => {
    const view = accountView();
    view.installments[1].isExtended = true;
    view.installments[1].effectiveDueDate = '2026-11-20';
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view) });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/\(extended\)/)).toBeInTheDocument();
  });

  it('lists the call history', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      callHistory: vi.fn().mockResolvedValue([
        { id: 1, saleId: 1, calledOn: '2026-11-20', outcome: 'promised', notes: 'Friday' },
      ]),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Promised to pay')).toBeInTheDocument();
    expect(screen.getByText('Friday')).toBeInTheDocument();
  });

  it('says so when nobody has called yet', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      callHistory: vi.fn().mockResolvedValue([]),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/No collection calls logged/)).toBeInTheDocument();
  });

  it('shows the error when an extension is rejected', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      grantExtension: vi.fn().mockRejectedValue(new Error('An extension must move the due date later')),
    });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getAllByRole('button', { name: 'Extend' })[0]);
    await userEvent.type(screen.getByLabelText('New Due Date'), '2026-01-01');
    await userEvent.click(screen.getByRole('button', { name: 'Save Extension' }));

    expect(await screen.findByText(/must move the due date later/)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/screens/Account.test.tsx`
Expected: FAIL — no `Extend` button exists.

- [ ] **Step 3: Add extensions and call history to the screen**

In `src/renderer/screens/Account.tsx`, add the imports:

```ts
import { Field } from '../components/Field';
import type { CallRow } from '../../main/repositories/collectionCalls';
```

Add these to the component's state, beside the existing hooks:

```tsx
  const [calls, setCalls] = useState<CallRow[]>([]);
  const [extending, setExtending] = useState<number | null>(null);
  const [newDueDate, setNewDueDate] = useState('');
  const [extensionReason, setExtensionReason] = useState('');
  const [extensionError, setExtensionError] = useState<string | null>(null);
```

Extend `reload` to fetch the calls too:

```tsx
  const reload = useCallback(async () => {
    setView(await api.getAccount({ saleId }));
    setCalls(await api.callHistory({ saleId }));
  }, [saleId]);
```

Add the save handler beside `saveRow`:

```tsx
  async function saveExtension(installmentId: number): Promise<void> {
    setExtensionError(null);
    try {
      await api.grantExtension({
        installmentId,
        newDueDate,
        reason: extensionReason.trim() || null,
      });
      setExtending(null);
      setNewDueDate('');
      setExtensionReason('');
      await reload();
    } catch (err) {
      setExtensionError(err instanceof Error ? err.message : String(err));
    }
  }
```

In the schedule table, add a header cell after `Status`:

```tsx
                <th />
```

and a body cell after the `StatusPill` cell, before the Muddat edit cell:

```tsx
                  <td>
                    {row.status !== 'paid' && (
                      <button onClick={() => setExtending(row.id)}>Extend</button>
                    )}
                  </td>
```

Add the extension form and the call history panel just before the closing fragment:

```tsx
      {extending !== null && (
        <div className="panel">
          <h3>Extend Installment</h3>
          <div className="row">
            <Field label="New Due Date">
              <input
                aria-label="New Due Date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                placeholder="2027-01-05"
              />
            </Field>
            <Field label="Extension Reason">
              <input
                aria-label="Extension Reason"
                value={extensionReason}
                onChange={(e) => setExtensionReason(e.target.value)}
              />
            </Field>
          </div>
          <button className="primary" onClick={() => void saveExtension(extending)}>
            Save Extension
          </button>
          <button onClick={() => setExtending(null)}>Cancel</button>
          {extensionError && <p className="error">{extensionError}</p>}
        </div>
      )}

      <div className="panel">
        <h3>Collection Calls</h3>
        <table>
          <thead>
            <tr><th>Date</th><th>Outcome</th><th>Notes</th></tr>
          </thead>
          <tbody>
            {calls.map((call) => (
              <tr key={call.id}>
                <td>{call.calledOn}</td>
                <td>{CALL_LABELS[call.outcome]}</td>
                <td>{call.notes ?? '—'}</td>
              </tr>
            ))}
            {calls.length === 0 && (
              <tr><td colSpan={3} className="empty">No collection calls logged.</td></tr>
            )}
          </tbody>
        </table>
      </div>
```

Add the label map beside `KIND_LABELS` at the top of the file:

```ts
const CALL_LABELS: Record<string, string> = {
  promised: 'Promised to pay',
  no_answer: 'No answer',
  refused: 'Refused',
  paid: 'Paid',
  other: 'Other',
};
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/renderer/screens/Account.test.tsx`
Expected: PASS — 20 tests.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/screens/Account.tsx src/renderer/screens/Account.test.tsx
git commit -m "feat: per-installment extensions and call history on the account screen"
```

---

## Task 11: Phase 2 end-to-end walkthrough

**Files:**
- Create: `src/main/e2e/collections.e2e.test.ts`
- Test: `src/main/e2e/collections.e2e.test.ts`

**Interfaces:**
- Consumes: every service from Phase 1 and Phase 2.

Drives the real services against a real database. This is what catches disagreements between the collections panel, the account view and the completed-sales list.

- [ ] **Step 1: Write the walkthrough**

Create `src/main/e2e/collections.e2e.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { listInstallmentsBySale } from '../repositories/installments';
import { createPerson } from '../services/people';
import { addMotorcycleBatch } from '../services/stock';
import { createSale } from '../services/sales';
import { recordPayment, getAccount } from '../services/payments';
import {
  listCollections,
  grantInstallmentExtension,
  logCollectionCall,
  dismissCollectionAlert,
  getCallHistory,
} from '../services/collections';
import { getDayActivity, listCompletedSales } from '../services/activity';

let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);
});

describe('chasing a customer from arrears to settlement', () => {
  it('moves through the panel, the extension, the call and the payoff', () => {
    const [bikeId] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }],
      '2026-08-01T09:00:00.000Z',
    );
    const customerId = createPerson(
      db, { name: 'Behind Sahib', phone: '0300-1111111' }, '2026-08-05T10:00:00.000Z',
    );

    // Baqaya 25,000 => 8,500 + 8,500 + 8,000 due 5 Sep, 5 Oct, 5 Nov.
    const { saleId } = createSale(
      db,
      {
        khataNumber: '1042', type: 'installment', motorcycleId: bikeId, customerId,
        salePrice: 185000, advanceAmount: 160000, saleDate: '2026-08-05', method: 'cash',
        firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
      },
      '2026-08-05T10:00:00.000Z',
    );

    // 1. Nothing to chase the day after the sale.
    expect(listCollections(db, '2026-08-06')).toEqual([]);

    // 2. Due soon a few days before the first installment.
    let panel = listCollections(db, '2026-09-01');
    expect(panel).toHaveLength(1);
    expect(panel[0].bucket).toBe('dueSoon');
    expect(panel[0].amountDueNow).toBe(0);

    // 3. One missed installment reads as overdue, not yet a defaulter.
    panel = listCollections(db, '2026-09-20');
    expect(panel[0].bucket).toBe('overdue');
    expect(panel[0].amountDueNow).toBe(8500);

    // 4. Two missed and he is a defaulter.
    panel = listCollections(db, '2026-10-20');
    expect(panel[0].bucket).toBe('defaulter');
    expect(panel[0].account.missedCount).toBe(2);
    expect(panel[0].amountDueNow).toBe(17000);

    // 5. The showroom rings him and he promises to pay.
    logCollectionCall(db, { saleId, outcome: 'promised', notes: 'after harvest' }, '2026-10-21');
    expect(listCollections(db, '2026-10-22')[0].lastCalledOn).toBe('2026-10-21');
    expect(getCallHistory(db, saleId)).toHaveLength(1);

    // 6. The owner extends the oldest installment into December.
    const [first] = listInstallmentsBySale(db, saleId);
    grantInstallmentExtension(
      db, { installmentId: first.id, newDueDate: '2026-12-05', reason: 'after harvest' }, '2026-10-21',
    );

    panel = listCollections(db, '2026-10-22');
    expect(panel[0].bucket).toBe('overdue');
    expect(panel[0].account.missedCount).toBe(1);
    expect(panel[0].hasExtension).toBe(true);
    expect(panel[0].amountDueNow).toBe(8500);

    // 7. Still nothing paid, so the alert is dismissed for a fortnight.
    dismissCollectionAlert(
      db, { saleId, until: '2026-11-15', reason: 'owner said wait' }, '2026-11-01',
    );
    expect(listCollections(db, '2026-11-02')[0].isDismissed).toBe(true);
    // The debt is untouched.
    expect(getAccount(db, saleId, '2026-11-02').outstanding).toBe(25000);
    // And the dismissal lapses on its own.
    expect(listCollections(db, '2026-11-16')[0].isDismissed).toBe(false);

    // 8. He pays everything on 26 November.
    const payoff = recordPayment(
      db,
      { saleId, amount: 25000, method: 'cash', paidAt: '2026-11-26T15:20:00.000Z' },
      '2026-11-26',
    );
    expect(payoff.account.isComplete).toBe(true);

    // 9. He drops off the panel and appears in completed sales.
    expect(listCollections(db, '2026-11-27')).toEqual([]);
    const completed = listCompletedSales(db, '2026-11-27');
    expect(completed).toHaveLength(1);
    expect(completed[0].khataNumber).toBe('1042');
    expect(completed[0].settledOn).toBe('2026-11-26');
    expect(completed[0].chitStatus).toBe('pending');

    // 10. The day's takings reconcile.
    const day = getDayActivity(db, '2026-11-26');
    expect(day.total).toBe(25000);
    expect(day.installmentTotal).toBe(25000);
    expect(day.advanceTotal).toBe(0);
    expect(day.payments[0].receiptNo).toBe(payoff.receiptNo);
    expect(day.payments[0].customerName).toBe('Behind Sahib');
  });

  it('reconciles a day holding both an advance and an installment', () => {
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

    const existing = createPerson(db, { name: 'Existing' }, '2026-08-05T10:00:00.000Z');
    const { saleId } = createSale(
      db,
      {
        khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0],
        customerId: existing, salePrice: 185000, advanceAmount: 160000,
        saleDate: '2026-08-05', method: 'cash',
        firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
      },
      '2026-08-05T10:00:00.000Z',
    );

    recordPayment(
      db, { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:00:00.000Z' }, '2026-09-05',
    );

    const fresh = createPerson(db, { name: 'Fresh Buyer' }, '2026-09-05T14:00:00.000Z');
    createSale(
      db,
      {
        khataNumber: '1043', type: 'installment', motorcycleId: bikeIds[1],
        customerId: fresh, salePrice: 185000, advanceAmount: 50000,
        saleDate: '2026-09-05', method: 'bank',
        firstDueDate: '2026-10-05', dueDay: 5, installmentAmount: 8500,
      },
      '2026-09-05T14:00:00.000Z',
    );

    const day = getDayActivity(db, '2026-09-05');
    expect(day.installmentTotal).toBe(8500);
    expect(day.advanceTotal).toBe(50000);
    expect(day.total).toBe(58500);
    expect(day.payments).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run the walkthrough**

Run: `npx vitest run src/main/e2e`
Expected: PASS — 5 tests across both walkthroughs. If any step disagrees with another service, fix the disagreement — that is what this test is for.

- [ ] **Step 3: Run the whole suite**

Run: `npx vitest run`
Expected: PASS — every Phase 1 and Phase 2 test.

- [ ] **Step 4: Verify by hand in the running app**

Run `npm run dev`, then:

1. **Collections** — an account behind on payments appears under **Defaulters** with the amount due now and the missed count.
2. **Log Call** — record "Promised to pay". The Last Called column fills in.
3. **Extend** — push the oldest installment out a month. The missed count drops by one and the row shows **Extended**.
4. **Dismiss** — hide until a future date. The row disappears; tick **Show dismissed** and it returns marked dismissed. Open the account and confirm Baqaya Raqam is unchanged.
5. **Account** — the schedule shows *(extended)* on the moved row, and the call is in Collection Calls.
6. **Record Payment** — pay the account off in full.
7. **Collections** — the account is gone. **Completed Sales** — it is there with its chit status.
8. **Daily Activity** — today shows that payment, with the right total and the right split.

- [ ] **Step 5: Commit**

```bash
git add src/main/e2e/collections.e2e.test.ts
git commit -m "feat: end-to-end walkthrough for collections, extensions and settlement"
```

---

## Task 12: Customer lifetime history

**Files:**
- Create: `src/main/services/customerHistory.ts`
- Modify: `src/main/ipc/schemas.ts`, `src/main/ipc/index.ts`, `src/main/preload.ts`, `src/renderer/ipc.ts`, `src/renderer/testing/mockApi.ts`, `src/renderer/screens/Account.tsx`
- Test: `src/main/services/customerHistory.test.ts`, `src/renderer/screens/Account.test.tsx` (extend)

**Interfaces:**
- Consumes: `listPaymentsByPerson` from `repositories/payments` (built and tested in Phase 1 Task 8, not yet exposed anywhere); `listSales`; `getAccount`.
- Produces, from `src/main/services/customerHistory.ts`:

```ts
interface PriorContract { saleId: number; khataNumber: string; type: SaleType;
  motorcycle: string; saleDate: IsoDate; salePrice: number; outstanding: number;
  isComplete: boolean; latePaymentCount: number; extensionCount: number }
interface CustomerHistory { personId: number; name: string;
  contracts: PriorContract[]; totalPaid: number; totalOutstanding: number;
  everDefaulted: boolean }
getCustomerHistory(db: Db, personId: number, today: IsoDate): CustomerHistory
```

This is PRD section 9: history is keyed to the **person**, not the sale, so a returning customer's previous behaviour is visible when assessing them for another motorcycle. `latePaymentCount` counts installments that were overdue at some point — an installment carrying an extension was, by definition, chased.

- [ ] **Step 1: Write the failing service test**

Create `src/main/services/customerHistory.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { listInstallmentsBySale } from '../repositories/installments';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment } from './payments';
import { grantInstallmentExtension } from './collections';
import { getCustomerHistory } from './customerHistory';

const NOW = '2026-08-05T10:00:00.000Z';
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
    ],
    NOW,
  );
  customerId = createPerson(db, { name: 'Repeat Customer' }, NOW);
});

function firstSale(): number {
  return createSale(
    db,
    {
      khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0], customerId,
      salePrice: 185000, advanceAmount: 160000, saleDate: '2026-08-05', method: 'cash',
      firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
    },
    NOW,
  ).saleId;
}

describe('getCustomerHistory', () => {
  it('names the person', () => {
    firstSale();
    expect(getCustomerHistory(db, customerId, '2026-09-06').name).toBe('Repeat Customer');
  });

  it('lists one contract after one purchase', () => {
    firstSale();
    const history = getCustomerHistory(db, customerId, '2026-09-06');

    expect(history.contracts).toHaveLength(1);
    expect(history.contracts[0].khataNumber).toBe('1042');
    expect(history.contracts[0].motorcycle).toBe('Honda CD70');
  });

  it('follows the person onto a second purchase', () => {
    firstSale();
    createSale(
      db,
      {
        khataNumber: '1043', type: 'cash', motorcycleId: bikeIds[1], customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2027-01-10', method: 'cash',
      },
      '2027-01-10T10:00:00.000Z',
    );

    const history = getCustomerHistory(db, customerId, '2027-01-11');
    expect(history.contracts.map((c) => c.khataNumber).sort()).toEqual(['1042', '1043']);
  });

  it('totals what the person has ever paid across every contract', () => {
    const saleId = firstSale();
    recordPayment(
      db, { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' }, '2026-09-05',
    );

    // 160,000 advance plus 8,500 installment.
    expect(getCustomerHistory(db, customerId, '2026-09-06').totalPaid).toBe(168500);
  });

  it('totals what the person still owes across every contract', () => {
    firstSale();
    expect(getCustomerHistory(db, customerId, '2026-09-06').totalOutstanding).toBe(25000);
  });

  it('marks a contract complete once settled', () => {
    const saleId = firstSale();
    recordPayment(
      db, { saleId, amount: 25000, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' }, '2026-09-05',
    );

    expect(getCustomerHistory(db, customerId, '2026-09-06').contracts[0].isComplete).toBe(true);
  });

  it('counts installments that went overdue as late payments', () => {
    firstSale();
    // By 20 November all three installments have passed unpaid.
    expect(getCustomerHistory(db, customerId, '2026-11-20').contracts[0].latePaymentCount).toBe(3);
  });

  it('counts an extended installment as one that was chased', () => {
    const saleId = firstSale();
    const [first] = listInstallmentsBySale(db, saleId);
    grantInstallmentExtension(db, { installmentId: first.id, newDueDate: '2027-06-05' }, '2026-09-04');

    const contract = getCustomerHistory(db, customerId, '2026-11-20').contracts[0];
    expect(contract.extensionCount).toBe(1);
    // Extended, so no longer overdue, but the extension itself is the record.
    expect(contract.latePaymentCount).toBe(2);
  });

  it('flags a person who has ever been a defaulter', () => {
    firstSale();
    expect(getCustomerHistory(db, customerId, '2026-11-20').everDefaulted).toBe(true);
  });

  it('does not flag a person who has always paid on time', () => {
    const saleId = firstSale();
    recordPayment(
      db, { saleId, amount: 25000, method: 'cash', paidAt: '2026-09-01T10:00:00.000Z' }, '2026-09-01',
    );

    expect(getCustomerHistory(db, customerId, '2026-11-20').everDefaulted).toBe(false);
  });

  it('returns an empty history for someone who has never bought', () => {
    const guarantorOnly = createPerson(db, { name: 'Guarantor Only' }, NOW);
    const history = getCustomerHistory(db, guarantorOnly, '2026-09-06');

    expect(history.contracts).toEqual([]);
    expect(history.totalPaid).toBe(0);
    expect(history.everDefaulted).toBe(false);
  });

  it('throws for an unknown person', () => {
    expect(() => getCustomerHistory(db, 999, '2026-09-06')).toThrow('Person 999 not found');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/services/customerHistory.test.ts`
Expected: FAIL — cannot resolve `./customerHistory`.

- [ ] **Step 3: Write the service**

Create `src/main/services/customerHistory.ts`:

```ts
import type { Db } from '../db/connection';
import type { IsoDate, SaleType } from '../domain/types';
import { sumRupees } from '../domain/money';
import { listSales } from '../repositories/sales';
import { listPaymentsByPerson } from '../repositories/payments';
import { findPersonById } from '../repositories/people';
import { listExtensionsBySale } from '../repositories/extensions';
import { getAccount } from './payments';

export interface PriorContract {
  saleId: number;
  khataNumber: string;
  type: SaleType;
  motorcycle: string;
  saleDate: IsoDate;
  salePrice: number;
  outstanding: number;
  isComplete: boolean;
  latePaymentCount: number;
  extensionCount: number;
}

export interface CustomerHistory {
  personId: number;
  name: string;
  contracts: PriorContract[];
  totalPaid: number;
  totalOutstanding: number;
  everDefaulted: boolean;
}

/**
 * PRD section 9: history belongs to the person, not the sale, so a returning
 * customer's previous behaviour is visible when assessing them for another
 * motorcycle. This is why customers and guarantors share one `people` table.
 */
export function getCustomerHistory(
  db: Db,
  personId: number,
  today: IsoDate,
): CustomerHistory {
  const person = findPersonById(db, personId);
  if (!person) {
    throw new Error(`Person ${personId} not found`);
  }

  const contracts: PriorContract[] = [];
  let everDefaulted = false;

  for (const sale of listSales(db)) {
    if (sale.customerId !== personId) continue;

    const account = getAccount(db, sale.id, today);
    if (account.isDefaulter) {
      everDefaulted = true;
    }

    contracts.push({
      saleId: sale.id,
      khataNumber: sale.khataNumber,
      type: sale.type,
      motorcycle: `${account.motorcycle.company} ${account.motorcycle.model}`,
      saleDate: sale.saleDate,
      salePrice: sale.salePrice,
      outstanding: account.outstanding,
      isComplete: account.isComplete,
      latePaymentCount: account.installments.filter((i) => i.status === 'overdue').length,
      extensionCount: listExtensionsBySale(db, sale.id).length,
    });
  }

  return {
    personId,
    name: person.name,
    contracts,
    totalPaid: sumRupees(
      listPaymentsByPerson(db, personId)
        .filter((p) => p.kind !== 'opening_balance')
        .map((p) => p.amount),
    ),
    totalOutstanding: sumRupees(contracts.map((c) => c.outstanding)),
    everDefaulted,
  };
}
```

- [ ] **Step 4: Register the channel**

In `src/main/ipc/index.ts`, add the import and handler:

```ts
import { getCustomerHistory } from '../services/customerHistory';
```

```ts
  handle('people:history', schemas.personIdSchema, ({ personId }) =>
    getCustomerHistory(db, personId, today()),
  );
```

In `src/main/preload.ts`:

```ts
  customerHistory: (payload: unknown) => ipcRenderer.invoke('people:history', payload),
```

In `src/renderer/ipc.ts`:

```ts
import type { CustomerHistory } from '../main/services/customerHistory';
```

```ts
  customerHistory(payload: { personId: number }): Promise<CustomerHistory>;
```

In `src/renderer/testing/mockApi.ts`:

```ts
    customerHistory: vi.fn().mockResolvedValue({
      personId: 11, name: 'Ali Raza', contracts: [],
      totalPaid: 0, totalOutstanding: 0, everDefaulted: false,
    }),
```

- [ ] **Step 5: Write the failing screen test**

Append to `src/renderer/screens/Account.test.tsx`:

```tsx
describe('Account screen customer history', () => {
  const history = {
    personId: 11,
    name: 'Ali Raza',
    totalPaid: 168500,
    totalOutstanding: 14000,
    everDefaulted: true,
    contracts: [
      {
        saleId: 1, khataNumber: '1042', type: 'installment' as const,
        motorcycle: 'Honda CD70', saleDate: '2026-08-05', salePrice: 185000,
        outstanding: 14000, isComplete: false, latePaymentCount: 2, extensionCount: 1,
      },
      {
        saleId: 9, khataNumber: '0988', type: 'cash' as const,
        motorcycle: 'Honda CD70', saleDate: '2024-03-11', salePrice: 160000,
        outstanding: 0, isComplete: true, latePaymentCount: 0, extensionCount: 0,
      },
    ],
  };

  it("lists the customer's previous contracts", async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText('0988')).toBeInTheDocument();
    expect(screen.getByText('2024-03-11')).toBeInTheDocument();
  });

  it('shows lifetime totals', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Rs 168,500')).toBeInTheDocument();
  });

  it('warns that this customer has defaulted before', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/has been a defaulter before/)).toBeInTheDocument();
  });

  it('shows late payments and extensions per contract', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} />);
    await screen.findByText('0988');

    // Two late, one extension on the current contract.
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getAllByText('1').length).toBeGreaterThan(0);
  });

  it('says so for a first-time customer', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue({
        ...history, contracts: [], totalPaid: 0, totalOutstanding: 0, everDefaulted: false,
      }),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/first purchase/)).toBeInTheDocument();
  });
});
```

- [ ] **Step 6: Add the panel to the Account screen**

In `src/renderer/screens/Account.tsx`, add the import and state:

```tsx
import type { CustomerHistory } from '../../main/services/customerHistory';
```

```tsx
  const [history, setHistory] = useState<CustomerHistory | null>(null);
```

Extend `reload`:

```tsx
  const reload = useCallback(async () => {
    const account = await api.getAccount({ saleId });
    setView(account);
    setCalls(await api.callHistory({ saleId }));
    setHistory(await api.customerHistory({ personId: account.customer.id }));
  }, [saleId]);
```

Add the panel before the closing fragment:

```tsx
      {history && (
        <div className="panel">
          <h3>Customer History</h3>

          {history.everDefaulted && (
            <p className="error">This customer has been a defaulter before.</p>
          )}

          <div className="row">
            <div>
              <div className="field-label">Paid With Us, All Time</div>
              <strong><Money amount={history.totalPaid} /></strong>
            </div>
            <div>
              <div className="field-label">Still Owed, All Contracts</div>
              <strong><Money amount={history.totalOutstanding} /></strong>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th>Khata</th><th>Date</th><th>Motorcycle</th>
                <th className="num">Price</th><th className="num">Late</th>
                <th className="num">Extensions</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              {history.contracts.map((contract) => (
                <tr key={contract.saleId}>
                  <td>{contract.khataNumber}</td>
                  <td>{contract.saleDate}</td>
                  <td>{contract.motorcycle}</td>
                  <td className="num"><Money amount={contract.salePrice} /></td>
                  <td className="num">{contract.latePaymentCount}</td>
                  <td className="num">{contract.extensionCount}</td>
                  <td>{contract.isComplete ? 'Settled' : 'Active'}</td>
                </tr>
              ))}
              {history.contracts.length === 0 && (
                <tr>
                  <td colSpan={7} className="empty">
                    This is the customer's first purchase.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
```

- [ ] **Step 7: Run the tests to verify they pass**

Run: `npx vitest run`
Expected: PASS — 12 service tests and 5 screen tests added.

- [ ] **Step 8: Commit**

```bash
git add src/main/services/customerHistory.ts src/main/services/customerHistory.test.ts src/main/ipc src/main/preload.ts src/renderer/ipc.ts src/renderer/testing/mockApi.ts src/renderer/screens/Account.tsx src/renderer/screens/Account.test.tsx
git commit -m "feat: customer lifetime history across contracts (PRD section 9)"
```

---

## Phase 2 done

The showroom can now see who owes money, chase them, record what was said, grant extensions, quiet an alert without losing the debt, reconcile a day's takings, keep a permanent record of finished contracts, and check a returning customer's payment behaviour before selling to them again.

Still missing: the financial dashboard and contract printing (Phase 3), and backup and import (Phase 4). **There is still no backup, so a Phase 2 build must not hold real showroom data.**
