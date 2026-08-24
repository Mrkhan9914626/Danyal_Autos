# Dashboard Password Protection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gate the Dashboard and Settings screens behind a single owner password, with an owner-authored recovery question, while every other screen (including cost prices in Stock) stays exactly as accessible as it is today.

**Architecture:** Follows the existing layering — `ipc` → `services` → `domain` (pure) + `repositories` (the only callers of `db/`). No new database table: three new key/value rows are added to the existing `settings` table only once a password is first set, and are hidden from the generic `settings:getAll` response. The renderer shares one "unlocked" flag across Dashboard and Settings, resetting it whenever the owner navigates to any other screen.

**Tech Stack:** Electron, React 18, TypeScript, `better-sqlite3`, zod, Node's built-in `crypto` (scrypt) — no new dependency. Vitest, `@testing-library/react`.

**Spec:** `docs/superpowers/specs/2026-08-24-dashboard-password-protection-design.md`

## Global Constraints

Every task's requirements implicitly include this section.

- **No new migration.** Credentials live in the existing `settings` table under three new keys: `dashboard_password_hash`, `dashboard_recovery_question`, `dashboard_recovery_answer_hash`.
- **Never store or log a plaintext password or recovery answer.** Only `saltHex:hashHex` strings, produced by `crypto.scryptSync` with a random 16-byte salt.
- **`domain/` stays pure.** Hashing takes the salt as an argument; salt generation (`crypto.randomBytes`) happens in `services/auth.ts`, never in `domain/`.
- **The three auth keys must never appear in `settings:getAll` / `api.getSettings()`.** That channel already returns every `settings` row verbatim; it must exclude these three.
- **Validation at the IPC boundary**, matching the rest of the app: password and recovery answer are non-empty and at least 4 characters (a deterrent, not a vault — see spec §1).
- **No lockout or throttling** on wrong password/answer attempts.
- **Dashboard and Settings share one unlock.** Navigating between them does not re-prompt; navigating to any other screen (including `account`) resets the unlock.
- **The gate is inactive until a password is first set.** No forced setup wizard.
- **Vitest is the test runner.** Tests are co-located as `*.test.ts` / `*.test.tsx` beside the file they cover, and renderer tests use `@vitest-environment jsdom` plus `installMockApi` from `src/renderer/testing/mockApi.ts`.

---

## File Structure

```
src/main/
  domain/auth.ts                 hashSecret / verifySecret — pure, salted scrypt
  repositories/auth.ts            reads/writes/clears the three settings keys
  repositories/settings.ts        MODIFIED — getAllSettings excludes the auth keys
  services/auth.ts                status / verify / set / clear orchestration
  ipc/schemas.ts                  MODIFIED — new auth payload schemas
  ipc/index.ts                    MODIFIED — new auth:* channel registrations
  preload.ts                      MODIFIED — new auth:* bridge methods

src/renderer/
  ipc.ts                          MODIFIED — typed auth methods on ShowroomApi
  testing/mockApi.ts              MODIFIED — mock defaults for the new methods
  components/PasswordGate.tsx     password + forgot-password UI, used by App
  App.tsx                         MODIFIED — shared unlock state, gates Dashboard/Settings
  screens/Settings.tsx            MODIFIED — "Dashboard Password" panel
```

Each new backend file holds one responsibility, mirroring the existing `domain/` → `repositories/` → `services/` → `ipc/` layering. `PasswordGate` is a shared component (like `Field`), not a screen — it has no nav entry.

---

## Task 1: Domain — salted hash primitives

**Files:**
- Create: `src/main/domain/auth.ts`
- Test: `src/main/domain/auth.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `hashSecret(secret: string, saltHex: string): string` (returns `"saltHex:hashHex"`), `verifySecret(secret: string, stored: string): boolean` from `src/main/domain/auth.ts`.

- [ ] **Step 1: Write the failing test**

Create `src/main/domain/auth.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { hashSecret, verifySecret } from './auth';

describe('hashSecret', () => {
  it('produces a value in "salt:hash" form', () => {
    const stored = hashSecret('correct horse', 'aabbcc');
    expect(stored.startsWith('aabbcc:')).toBe(true);
    expect(stored.split(':')[1]).toMatch(/^[0-9a-f]+$/);
  });

  it('is deterministic for the same secret and salt', () => {
    expect(hashSecret('correct horse', 'aabbcc')).toBe(hashSecret('correct horse', 'aabbcc'));
  });

  it('differs for the same secret with a different salt', () => {
    expect(hashSecret('correct horse', 'aabbcc')).not.toBe(hashSecret('correct horse', 'ddeeff'));
  });

  it('differs for a different secret with the same salt', () => {
    expect(hashSecret('correct horse', 'aabbcc')).not.toBe(hashSecret('battery staple', 'aabbcc'));
  });
});

describe('verifySecret', () => {
  it('accepts the correct secret', () => {
    const stored = hashSecret('correct horse', 'aabbcc');
    expect(verifySecret('correct horse', stored)).toBe(true);
  });

  it('rejects the wrong secret', () => {
    const stored = hashSecret('correct horse', 'aabbcc');
    expect(verifySecret('wrong guess', stored)).toBe(false);
  });

  it('rejects a malformed stored value with no separator', () => {
    expect(verifySecret('anything', 'not-a-valid-stored-value')).toBe(false);
  });

  it('rejects an empty stored value', () => {
    expect(verifySecret('anything', '')).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/domain/auth.test.ts`
Expected: FAIL — cannot resolve `./auth`.

- [ ] **Step 3: Write the minimal implementation**

Create `src/main/domain/auth.ts`:

```ts
import { scryptSync, timingSafeEqual } from 'crypto';

const KEY_LENGTH = 64;

/**
 * Hashes a secret (password or recovery answer) with a caller-supplied salt.
 * Salt generation is randomness, so it happens in services/auth.ts, keeping
 * this function pure and deterministic like the rest of domain/.
 */
export function hashSecret(secret: string, saltHex: string): string {
  const hash = scryptSync(secret, saltHex, KEY_LENGTH).toString('hex');
  return `${saltHex}:${hash}`;
}

export function verifySecret(secret: string, stored: string): boolean {
  const separator = stored.indexOf(':');
  if (separator < 1 || separator === stored.length - 1) {
    return false;
  }
  const saltHex = stored.slice(0, separator);
  const expectedHex = stored.slice(separator + 1);

  const expected = Buffer.from(expectedHex, 'hex');
  const candidate = scryptSync(secret, saltHex, KEY_LENGTH);
  if (candidate.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(candidate, expected);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/domain/auth.test.ts`
Expected: PASS — 8 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/domain/auth.ts src/main/domain/auth.test.ts
git commit -m "feat: add salted-hash primitives for dashboard password protection"
```

---

## Task 2: Storage — auth repository, and hiding the keys from `getAllSettings`

**Files:**
- Create: `src/main/repositories/auth.ts`
- Test: `src/main/repositories/auth.test.ts`
- Modify: `src/main/repositories/settings.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks (this task only touches storage; hashing happens one layer up in Task 3).
- Produces from `src/main/repositories/auth.ts`: constants `DASHBOARD_PASSWORD_HASH_KEY`, `DASHBOARD_RECOVERY_QUESTION_KEY`, `DASHBOARD_RECOVERY_ANSWER_HASH_KEY`, `DASHBOARD_AUTH_KEYS: ReadonlySet<string>`; functions `getPasswordHash(db): string | null`, `getRecoveryQuestion(db): string | null`, `getRecoveryAnswerHash(db): string | null`, `saveCredentials(db, { passwordHash, recoveryQuestion, recoveryAnswerHash }): void`, `clearCredentials(db): void`.

- [ ] **Step 1: Write the failing test**

Create `src/main/repositories/auth.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { getAllSettings } from './settings';
import {
  getPasswordHash,
  getRecoveryQuestion,
  getRecoveryAnswerHash,
  saveCredentials,
  clearCredentials,
  DASHBOARD_PASSWORD_HASH_KEY,
} from './auth';

let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
});

describe('auth repository', () => {
  it('has no credentials before any are saved', () => {
    expect(getPasswordHash(db)).toBeNull();
    expect(getRecoveryQuestion(db)).toBeNull();
    expect(getRecoveryAnswerHash(db)).toBeNull();
  });

  it('saves and reads back all three fields together', () => {
    saveCredentials(db, {
      passwordHash: 'saltA:hashA',
      recoveryQuestion: 'First motorcycle model sold?',
      recoveryAnswerHash: 'saltB:hashB',
    });

    expect(getPasswordHash(db)).toBe('saltA:hashA');
    expect(getRecoveryQuestion(db)).toBe('First motorcycle model sold?');
    expect(getRecoveryAnswerHash(db)).toBe('saltB:hashB');
  });

  it('overwrites previous credentials on a second save', () => {
    saveCredentials(db, {
      passwordHash: 'saltA:hashA', recoveryQuestion: 'Q1', recoveryAnswerHash: 'saltB:hashB',
    });
    saveCredentials(db, {
      passwordHash: 'saltC:hashC', recoveryQuestion: 'Q2', recoveryAnswerHash: 'saltD:hashD',
    });

    expect(getPasswordHash(db)).toBe('saltC:hashC');
    expect(getRecoveryQuestion(db)).toBe('Q2');
  });

  it('clears all three fields', () => {
    saveCredentials(db, {
      passwordHash: 'saltA:hashA', recoveryQuestion: 'Q1', recoveryAnswerHash: 'saltB:hashB',
    });

    clearCredentials(db);

    expect(getPasswordHash(db)).toBeNull();
    expect(getRecoveryQuestion(db)).toBeNull();
    expect(getRecoveryAnswerHash(db)).toBeNull();
  });

  it('does not appear in getAllSettings', () => {
    saveCredentials(db, {
      passwordHash: 'saltA:hashA', recoveryQuestion: 'Q1', recoveryAnswerHash: 'saltB:hashB',
    });

    const all = getAllSettings(db);

    expect(all[DASHBOARD_PASSWORD_HASH_KEY]).toBeUndefined();
    expect(Object.keys(all)).not.toContain('dashboard_recovery_question');
    expect(Object.keys(all)).not.toContain('dashboard_recovery_answer_hash');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/repositories/auth.test.ts`
Expected: FAIL — cannot resolve `./auth`.

- [ ] **Step 3: Write the minimal implementation**

Create `src/main/repositories/auth.ts`:

```ts
import type { Db } from '../db/connection';

export const DASHBOARD_PASSWORD_HASH_KEY = 'dashboard_password_hash';
export const DASHBOARD_RECOVERY_QUESTION_KEY = 'dashboard_recovery_question';
export const DASHBOARD_RECOVERY_ANSWER_HASH_KEY = 'dashboard_recovery_answer_hash';

/** Kept out of `settings:getAll` — see the filter in repositories/settings.ts. */
export const DASHBOARD_AUTH_KEYS: ReadonlySet<string> = new Set([
  DASHBOARD_PASSWORD_HASH_KEY,
  DASHBOARD_RECOVERY_QUESTION_KEY,
  DASHBOARD_RECOVERY_ANSWER_HASH_KEY,
]);

function readOptional(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

export function getPasswordHash(db: Db): string | null {
  return readOptional(db, DASHBOARD_PASSWORD_HASH_KEY);
}

export function getRecoveryQuestion(db: Db): string | null {
  return readOptional(db, DASHBOARD_RECOVERY_QUESTION_KEY);
}

export function getRecoveryAnswerHash(db: Db): string | null {
  return readOptional(db, DASHBOARD_RECOVERY_ANSWER_HASH_KEY);
}

export interface DashboardCredentials {
  passwordHash: string;
  recoveryQuestion: string;
  recoveryAnswerHash: string;
}

/** Writes all three keys in one transaction so credentials are never left partially updated. */
export function saveCredentials(db: Db, credentials: DashboardCredentials): void {
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  const run = db.transaction(() => {
    upsert.run(DASHBOARD_PASSWORD_HASH_KEY, credentials.passwordHash);
    upsert.run(DASHBOARD_RECOVERY_QUESTION_KEY, credentials.recoveryQuestion);
    upsert.run(DASHBOARD_RECOVERY_ANSWER_HASH_KEY, credentials.recoveryAnswerHash);
  });
  run();
}

export function clearCredentials(db: Db): void {
  const del = db.prepare('DELETE FROM settings WHERE key = ?');
  const run = db.transaction(() => {
    for (const key of DASHBOARD_AUTH_KEYS) {
      del.run(key);
    }
  });
  run();
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/repositories/auth.test.ts`
Expected: PASS — 5 tests.

- [ ] **Step 5: Write the failing test for the `getAllSettings` filter**

`src/main/repositories/settings.test.ts` already imports both `setSetting` and `getAllSettings` — no new import is needed. Add this single test inside the existing `describe('settings repository', ...)` block:

```ts
  it('excludes a dashboard-auth-prefixed key even if one is ever written through setSetting', () => {
    setSetting(db, 'dashboard_password_hash', 'salt:hash');
    expect(getAllSettings(db).dashboard_password_hash).toBeUndefined();
  });
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `npx vitest run src/main/repositories/settings.test.ts`
Expected: FAIL — `getAllSettings(db).dashboard_password_hash` is `'salt:hash'`, not `undefined`.

- [ ] **Step 7: Update `getAllSettings` to exclude the auth keys**

In `src/main/repositories/settings.ts`, change the top import:

```ts
import type { Db } from '../db/connection';
```

to:

```ts
import type { Db } from '../db/connection';
import { DASHBOARD_AUTH_KEYS } from './auth';
```

Then change the body of `getAllSettings`:

```ts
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
```

to:

```ts
export function getAllSettings(db: Db): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM settings').all() as {
    key: string;
    value: string;
  }[];
  const all: Record<string, string> = {};
  for (const row of rows) {
    if (DASHBOARD_AUTH_KEYS.has(row.key)) continue;
    all[row.key] = row.value;
  }
  return all;
}
```

- [ ] **Step 8: Run both test files to verify they pass**

Run: `npx vitest run src/main/repositories/settings.test.ts src/main/repositories/auth.test.ts`
Expected: PASS — all tests in both files, including the new ones.

- [ ] **Step 9: Commit**

```bash
git add src/main/repositories/auth.ts src/main/repositories/auth.test.ts src/main/repositories/settings.ts src/main/repositories/settings.test.ts
git commit -m "feat: store dashboard credentials in settings, hidden from settings:getAll"
```

---

## Task 3: Service — status, verify, set, clear orchestration

**Files:**
- Create: `src/main/services/auth.ts`
- Test: `src/main/services/auth.test.ts`

**Interfaces:**
- Consumes: `hashSecret`, `verifySecret` from `src/main/domain/auth.ts` (Task 1); `getPasswordHash`, `getRecoveryQuestion`, `getRecoveryAnswerHash`, `saveCredentials`, `clearCredentials` from `src/main/repositories/auth.ts` (Task 2).
- Produces: `interface AuthStatus { hasPassword: boolean; recoveryQuestion: string | null }`, `getAuthStatus(db): AuthStatus`, `verifyDashboardPassword(db, password: string): boolean`, `verifyRecoveryAnswer(db, answer: string): boolean`, `interface SetDashboardCredentialsInput { password: string; recoveryQuestion: string; recoveryAnswer: string }`, `setDashboardCredentials(db, input: SetDashboardCredentialsInput): void`, `clearDashboardCredentials(db): void` from `src/main/services/auth.ts`.

- [ ] **Step 1: Write the failing test**

Create `src/main/services/auth.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import {
  getAuthStatus,
  verifyDashboardPassword,
  verifyRecoveryAnswer,
  setDashboardCredentials,
  clearDashboardCredentials,
} from './auth';

let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
});

describe('getAuthStatus', () => {
  it('reports no password before one is set', () => {
    expect(getAuthStatus(db)).toEqual({ hasPassword: false, recoveryQuestion: null });
  });

  it('reports the password is set and returns the recovery question', () => {
    setDashboardCredentials(db, {
      password: 'ownerpass', recoveryQuestion: 'First bike sold?', recoveryAnswer: 'CD70',
    });

    expect(getAuthStatus(db)).toEqual({
      hasPassword: true, recoveryQuestion: 'First bike sold?',
    });
  });
});

describe('verifyDashboardPassword', () => {
  beforeEach(() => {
    setDashboardCredentials(db, {
      password: 'ownerpass', recoveryQuestion: 'First bike sold?', recoveryAnswer: 'CD70',
    });
  });

  it('accepts the correct password', () => {
    expect(verifyDashboardPassword(db, 'ownerpass')).toBe(true);
  });

  it('rejects the wrong password', () => {
    expect(verifyDashboardPassword(db, 'wrongpass')).toBe(false);
  });

  it('rejects when no password has ever been set', () => {
    const fresh = openInMemoryDatabase();
    runMigrations(fresh);
    expect(verifyDashboardPassword(fresh, 'anything')).toBe(false);
  });
});

describe('verifyRecoveryAnswer', () => {
  beforeEach(() => {
    setDashboardCredentials(db, {
      password: 'ownerpass', recoveryQuestion: 'First bike sold?', recoveryAnswer: 'CD70',
    });
  });

  it('accepts the correct answer', () => {
    expect(verifyRecoveryAnswer(db, 'CD70')).toBe(true);
  });

  it('rejects the wrong answer', () => {
    expect(verifyRecoveryAnswer(db, 'CG125')).toBe(false);
  });
});

describe('setDashboardCredentials', () => {
  it('stores a hash the owner password verifies against', () => {
    setDashboardCredentials(db, {
      password: 'ownerpass', recoveryQuestion: 'Q', recoveryAnswer: 'A',
    });

    expect(getAuthStatus(db).hasPassword).toBe(true);
    expect(verifyDashboardPassword(db, 'ownerpass')).toBe(true);
  });

  it('lets a later call change the password and recovery question', () => {
    setDashboardCredentials(db, {
      password: 'first', recoveryQuestion: 'Q1', recoveryAnswer: 'A1',
    });
    setDashboardCredentials(db, {
      password: 'second', recoveryQuestion: 'Q2', recoveryAnswer: 'A2',
    });

    expect(verifyDashboardPassword(db, 'first')).toBe(false);
    expect(verifyDashboardPassword(db, 'second')).toBe(true);
    expect(getAuthStatus(db).recoveryQuestion).toBe('Q2');
  });
});

describe('clearDashboardCredentials', () => {
  it('turns the gate off', () => {
    setDashboardCredentials(db, {
      password: 'ownerpass', recoveryQuestion: 'Q', recoveryAnswer: 'A',
    });

    clearDashboardCredentials(db);

    expect(getAuthStatus(db)).toEqual({ hasPassword: false, recoveryQuestion: null });
    expect(verifyDashboardPassword(db, 'ownerpass')).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/services/auth.test.ts`
Expected: FAIL — cannot resolve `./auth`.

- [ ] **Step 3: Write the minimal implementation**

Create `src/main/services/auth.ts`:

```ts
import { randomBytes } from 'crypto';
import type { Db } from '../db/connection';
import { hashSecret, verifySecret } from '../domain/auth';
import {
  getPasswordHash,
  getRecoveryQuestion,
  getRecoveryAnswerHash,
  saveCredentials,
  clearCredentials,
} from '../repositories/auth';

const SALT_BYTES = 16;

export interface AuthStatus {
  hasPassword: boolean;
  recoveryQuestion: string | null;
}

function newSalt(): string {
  return randomBytes(SALT_BYTES).toString('hex');
}

export function getAuthStatus(db: Db): AuthStatus {
  return {
    hasPassword: getPasswordHash(db) !== null,
    recoveryQuestion: getRecoveryQuestion(db),
  };
}

export function verifyDashboardPassword(db: Db, password: string): boolean {
  const stored = getPasswordHash(db);
  return stored !== null && verifySecret(password, stored);
}

export function verifyRecoveryAnswer(db: Db, answer: string): boolean {
  const stored = getRecoveryAnswerHash(db);
  return stored !== null && verifySecret(answer, stored);
}

export interface SetDashboardCredentialsInput {
  password: string;
  recoveryQuestion: string;
  recoveryAnswer: string;
}

export function setDashboardCredentials(db: Db, input: SetDashboardCredentialsInput): void {
  saveCredentials(db, {
    passwordHash: hashSecret(input.password, newSalt()),
    recoveryQuestion: input.recoveryQuestion,
    recoveryAnswerHash: hashSecret(input.recoveryAnswer, newSalt()),
  });
}

export function clearDashboardCredentials(db: Db): void {
  clearCredentials(db);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/services/auth.test.ts`
Expected: PASS — 10 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/auth.ts src/main/services/auth.test.ts
git commit -m "feat: add dashboard password service (status, verify, set, clear)"
```

---

## Task 4: Main-process IPC wiring

**Files:**
- Modify: `src/main/ipc/schemas.ts`
- Modify: `src/main/ipc/schemas.test.ts`
- Modify: `src/main/ipc/index.ts`
- Modify: `src/main/preload.ts`

**Interfaces:**
- Consumes: `getAuthStatus`, `verifyDashboardPassword`, `verifyRecoveryAnswer`, `setDashboardCredentials`, `clearDashboardCredentials` from `src/main/services/auth.ts` (Task 3).
- Produces: zod schemas `verifyDashboardPasswordSchema`, `verifyRecoveryAnswerSchema`, `setDashboardCredentialsSchema` from `src/main/ipc/schemas.ts`; IPC channels `auth:status`, `auth:verifyPassword`, `auth:verifyRecoveryAnswer`, `auth:setCredentials`, `auth:clear`; bridge methods `authStatus`, `verifyDashboardPassword`, `verifyRecoveryAnswer`, `setDashboardCredentials`, `clearDashboardCredentials` on `window.showroom` (consumed by Task 5's typed renderer client).

- [ ] **Step 1: Write the failing test**

Add these imports to the top of `src/main/ipc/schemas.test.ts`, alongside the existing ones from `'./schemas'`:

```ts
  verifyDashboardPasswordSchema,
  verifyRecoveryAnswerSchema,
  setDashboardCredentialsSchema,
```

Add these `describe` blocks anywhere in `src/main/ipc/schemas.test.ts` (e.g. at the end of the file):

```ts
describe('verifyDashboardPasswordSchema', () => {
  it('accepts a password of at least 4 characters', () => {
    expect(verifyDashboardPasswordSchema.parse({ password: 'ownr' }).password).toBe('ownr');
  });

  it('rejects a password shorter than 4 characters', () => {
    expect(() => verifyDashboardPasswordSchema.parse({ password: 'abc' })).toThrow();
  });

  it('trims surrounding whitespace', () => {
    expect(
      verifyDashboardPasswordSchema.parse({ password: '  ownerpass  ' }).password,
    ).toBe('ownerpass');
  });
});

describe('verifyRecoveryAnswerSchema', () => {
  it('accepts an answer of at least 4 characters', () => {
    expect(verifyRecoveryAnswerSchema.parse({ answer: 'CD70' }).answer).toBe('CD70');
  });

  it('rejects a short answer', () => {
    expect(() => verifyRecoveryAnswerSchema.parse({ answer: 'ab' })).toThrow();
  });
});

describe('setDashboardCredentialsSchema', () => {
  const valid = {
    password: 'ownerpass', recoveryQuestion: 'First bike sold?', recoveryAnswer: 'CD70',
  };

  it('accepts a valid payload', () => {
    expect(setDashboardCredentialsSchema.parse(valid)).toEqual(valid);
  });

  it('rejects a blank recovery question', () => {
    expect(() =>
      setDashboardCredentialsSchema.parse({ ...valid, recoveryQuestion: '   ' }),
    ).toThrow();
  });

  it('rejects a short recovery answer', () => {
    expect(() =>
      setDashboardCredentialsSchema.parse({ ...valid, recoveryAnswer: 'ab' }),
    ).toThrow();
  });

  it('rejects a short password', () => {
    expect(() => setDashboardCredentialsSchema.parse({ ...valid, password: 'ab' })).toThrow();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/ipc/schemas.test.ts`
Expected: FAIL — cannot resolve the new schema exports.

- [ ] **Step 3: Add the schemas**

At the end of `src/main/ipc/schemas.ts`, after the existing `importCsvSchema` export, add:

```ts
const secretText = z.string().trim().min(4, 'Must be at least 4 characters.');

export const verifyDashboardPasswordSchema = z.object({ password: secretText });
export const verifyRecoveryAnswerSchema = z.object({ answer: secretText });
export const setDashboardCredentialsSchema = z.object({
  password: secretText,
  recoveryQuestion: nonEmpty,
  recoveryAnswer: secretText,
});
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/ipc/schemas.test.ts`
Expected: PASS — all tests including the new ones.

- [ ] **Step 5: Register the IPC handlers**

In `src/main/ipc/index.ts`, add to the import block:

```ts
import { importMotorcyclesCsv, importPeopleCsv, importSalesCsv } from '../services/import';
```

becomes:

```ts
import { importMotorcyclesCsv, importPeopleCsv, importSalesCsv } from '../services/import';
import {
  getAuthStatus,
  verifyDashboardPassword,
  verifyRecoveryAnswer,
  setDashboardCredentials,
  clearDashboardCredentials,
} from '../services/auth';
```

Then, right after the existing `handle('import:csv', ...)` block and before the closing `}` of `registerIpcHandlers`, add:

```ts
  handle('auth:status', schemas.noPayloadSchema, () => getAuthStatus(db));

  handle('auth:verifyPassword', schemas.verifyDashboardPasswordSchema, ({ password }) =>
    verifyDashboardPassword(db, password),
  );

  handle('auth:verifyRecoveryAnswer', schemas.verifyRecoveryAnswerSchema, ({ answer }) =>
    verifyRecoveryAnswer(db, answer),
  );

  handle('auth:setCredentials', schemas.setDashboardCredentialsSchema, (input) =>
    setDashboardCredentials(db, input),
  );

  handle('auth:clear', schemas.noPayloadSchema, () => clearDashboardCredentials(db));
```

- [ ] **Step 6: Expose the channels on the preload bridge**

Replace the full contents of `src/main/preload.ts` with:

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
  customerHistory: (payload: unknown) => ipcRenderer.invoke('people:history', payload),

  createSale: (payload: unknown) => ipcRenderer.invoke('sales:create', payload),
  editInstallment: (payload: unknown) => ipcRenderer.invoke('sales:editInstallment', payload),

  recordPayment: (payload: unknown) => ipcRenderer.invoke('payments:record', payload),
  getAccount: (payload: unknown) => ipcRenderer.invoke('payments:account', payload),

  search: (payload: unknown) => ipcRenderer.invoke('search:query', payload),

  getSettings: () => ipcRenderer.invoke('settings:getAll', {}),
  setSetting: (payload: unknown) => ipcRenderer.invoke('settings:set', payload),

  printReceipt: (payload: unknown) => ipcRenderer.invoke('print:receipt', payload),

  listCollections: (payload: unknown) => ipcRenderer.invoke('collections:list', payload ?? {}),
  grantExtension: (payload: unknown) => ipcRenderer.invoke('collections:grantExtension', payload),
  logCall: (payload: unknown) => ipcRenderer.invoke('collections:logCall', payload),
  dismissAlert: (payload: unknown) => ipcRenderer.invoke('collections:dismiss', payload),
  callHistory: (payload: unknown) => ipcRenderer.invoke('collections:callHistory', payload),
  dayActivity: (payload: unknown) => ipcRenderer.invoke('activity:day', payload),
  completedSales: () => ipcRenderer.invoke('sales:completed', {}),

  printContract: (payload: unknown) => ipcRenderer.invoke('print:contract', payload),
  getDashboard: (payload: unknown) => ipcRenderer.invoke('dashboard:get', payload ?? {}),

  runBackup: () => ipcRenderer.invoke('backup:run', {}),
  backupStatus: () => ipcRenderer.invoke('backup:status', {}),
  restoreBackup: (payload: unknown) => ipcRenderer.invoke('backup:restore', payload),

  importCsv: (payload: unknown) => ipcRenderer.invoke('import:csv', payload),

  authStatus: () => ipcRenderer.invoke('auth:status', {}),
  verifyDashboardPassword: (payload: unknown) => ipcRenderer.invoke('auth:verifyPassword', payload),
  verifyRecoveryAnswer: (payload: unknown) =>
    ipcRenderer.invoke('auth:verifyRecoveryAnswer', payload),
  setDashboardCredentials: (payload: unknown) => ipcRenderer.invoke('auth:setCredentials', payload),
  clearDashboardCredentials: () => ipcRenderer.invoke('auth:clear', {}),
};

contextBridge.exposeInMainWorld('showroom', api);

export type ShowroomApi = typeof api;
```

- [ ] **Step 7: Run the full main-process test suite**

Run: `npx vitest run src/main`
Expected: PASS — no regressions in any existing `src/main` test file.

- [ ] **Step 8: Commit**

```bash
git add src/main/ipc/schemas.ts src/main/ipc/schemas.test.ts src/main/ipc/index.ts src/main/preload.ts
git commit -m "feat: wire dashboard password IPC channels"
```

---

## Task 5: Renderer typed client, mock, and the PasswordGate component

**Files:**
- Modify: `src/renderer/ipc.ts`
- Modify: `src/renderer/testing/mockApi.ts`
- Create: `src/renderer/components/PasswordGate.tsx`
- Test: `src/renderer/components/PasswordGate.test.tsx`

**Interfaces:**
- Consumes: `AuthStatus` type from `src/main/services/auth.ts` (Task 3); the `auth:*` channels from Task 4, reached through `window.showroom` (declared here as `api.authStatus`, `api.verifyDashboardPassword`, `api.verifyRecoveryAnswer`, `api.setDashboardCredentials`, `api.clearDashboardCredentials`); `Field` from `src/renderer/components/Field.tsx`.
- Produces: `PasswordGate({ recoveryQuestion: string | null; onUnlockedByPassword: () => void; onUnlockedByRecovery: () => void }): JSX.Element` from `src/renderer/components/PasswordGate.tsx`, consumed by `App.tsx` in Task 6.

- [ ] **Step 1: Add the typed API methods**

Replace the full contents of `src/renderer/ipc.ts` with:

```ts
import type { MotorcycleRow } from '../main/repositories/motorcycles';
import type { PersonRow } from '../main/repositories/people';
import type { SearchHit } from '../main/repositories/searchIndex';
import type { AccountView, RecordPaymentResult } from '../main/services/payments';
import type { CreateSaleInput, CreateSaleResult } from '../main/services/sales';
import type { SharedDetails, StockUnit } from '../main/services/stock';
import type { ChitStatus, ImportKind, PaymentMethod, StockStatus } from '../main/domain/types';
import type { ImportReport } from '../main/services/import';
import type { CollectionRow } from '../main/domain/collections';
import type { CallOutcome, CallRow } from '../main/repositories/collectionCalls';
import type { DayActivity, CompletedSale } from '../main/services/activity';
import type { CustomerHistory } from '../main/services/customerHistory';
import type { DashboardView } from '../main/services/dashboard';
import type { BackupStatus } from '../main/services/backup';
import type { SnapshotResult } from '../main/backup/snapshot';
import type { AuthStatus } from '../main/services/auth';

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
  customerHistory(payload: { personId: number }): Promise<CustomerHistory>;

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

  listCollections(payload?: { dueSoonDays?: number }): Promise<CollectionRow[]>;
  grantExtension(payload: {
    installmentId: number; newDueDate: string; reason?: string | null;
  }): Promise<void>;
  logCall(payload: { saleId: number; outcome: CallOutcome; notes?: string | null }): Promise<number>;
  dismissAlert(payload: { saleId: number; until: string; reason?: string | null }): Promise<number>;
  callHistory(payload: { saleId: number }): Promise<CallRow[]>;
  dayActivity(payload: { date: string }): Promise<DayActivity>;
  completedSales(): Promise<CompletedSale[]>;

  printContract(payload: { saleId: number }): Promise<void>;
  getDashboard(payload?: { historyMonths?: number }): Promise<DashboardView>;

  runBackup(): Promise<SnapshotResult>;
  backupStatus(): Promise<BackupStatus>;
  restoreBackup(payload: { snapshotFile: string }): Promise<{ restoredFrom: string }>;

  importCsv(payload: { kind: ImportKind; text: string }): Promise<ImportReport>;

  authStatus(): Promise<AuthStatus>;
  verifyDashboardPassword(payload: { password: string }): Promise<boolean>;
  verifyRecoveryAnswer(payload: { answer: string }): Promise<boolean>;
  setDashboardCredentials(payload: {
    password: string; recoveryQuestion: string; recoveryAnswer: string;
  }): Promise<void>;
  clearDashboardCredentials(): Promise<void>;
}

declare global {
  interface Window {
    showroom: ShowroomApi;
  }
}

export const api: ShowroomApi = new Proxy({} as ShowroomApi, {
  get(target, prop) {
    return (window.showroom as any)[prop];
  },
});
```

- [ ] **Step 2: Add mock defaults**

In `src/renderer/testing/mockApi.ts`, change:

```ts
    importCsv: vi.fn().mockResolvedValue({ imported: 0, skipped: 0 }),
    ...overrides,
```

to:

```ts
    importCsv: vi.fn().mockResolvedValue({ imported: 0, skipped: 0 }),
    authStatus: vi.fn().mockResolvedValue({ hasPassword: false, recoveryQuestion: null }),
    verifyDashboardPassword: vi.fn().mockResolvedValue(false),
    verifyRecoveryAnswer: vi.fn().mockResolvedValue(false),
    setDashboardCredentials: vi.fn().mockResolvedValue(undefined),
    clearDashboardCredentials: vi.fn().mockResolvedValue(undefined),
    ...overrides,
```

- [ ] **Step 3: Write the failing test for PasswordGate**

Create `src/renderer/components/PasswordGate.test.tsx`:

```tsx
/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { PasswordGate } from './PasswordGate';

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('PasswordGate', () => {
  it('unlocks with the correct password', async () => {
    const onUnlockedByPassword = vi.fn();
    installMockApi({ verifyDashboardPassword: vi.fn().mockResolvedValue(true) });
    render(
      <PasswordGate
        recoveryQuestion="First bike sold?"
        onUnlockedByPassword={onUnlockedByPassword}
        onUnlockedByRecovery={vi.fn()}
      />,
    );

    await userEvent.type(screen.getByLabelText('Password'), 'ownerpass');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));

    await waitFor(() => expect(onUnlockedByPassword).toHaveBeenCalled());
  });

  it('shows an error for the wrong password and does not unlock', async () => {
    const onUnlockedByPassword = vi.fn();
    installMockApi({ verifyDashboardPassword: vi.fn().mockResolvedValue(false) });
    render(
      <PasswordGate
        recoveryQuestion="First bike sold?"
        onUnlockedByPassword={onUnlockedByPassword}
        onUnlockedByRecovery={vi.fn()}
      />,
    );

    await userEvent.type(screen.getByLabelText('Password'), 'wrongpass');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));

    expect(await screen.findByText('Wrong password.')).toBeInTheDocument();
    expect(onUnlockedByPassword).not.toHaveBeenCalled();
  });

  it('reveals the recovery question when "Forgot password?" is clicked', async () => {
    installMockApi();
    render(
      <PasswordGate
        recoveryQuestion="First bike sold?"
        onUnlockedByPassword={vi.fn()}
        onUnlockedByRecovery={vi.fn()}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));

    expect(screen.getByText('First bike sold?')).toBeInTheDocument();
  });

  it('does not offer recovery when no recovery question is set', () => {
    installMockApi();
    render(
      <PasswordGate
        recoveryQuestion={null}
        onUnlockedByPassword={vi.fn()}
        onUnlockedByRecovery={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Forgot password?' })).not.toBeInTheDocument();
  });

  it('unlocks via a correct recovery answer', async () => {
    const onUnlockedByRecovery = vi.fn();
    installMockApi({ verifyRecoveryAnswer: vi.fn().mockResolvedValue(true) });
    render(
      <PasswordGate
        recoveryQuestion="First bike sold?"
        onUnlockedByPassword={vi.fn()}
        onUnlockedByRecovery={onUnlockedByRecovery}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    await userEvent.type(screen.getByLabelText('Answer'), 'CD70');
    await userEvent.click(screen.getByRole('button', { name: 'Submit Answer' }));

    await waitFor(() => expect(onUnlockedByRecovery).toHaveBeenCalled());
  });

  it('shows an error for the wrong recovery answer', async () => {
    installMockApi({ verifyRecoveryAnswer: vi.fn().mockResolvedValue(false) });
    render(
      <PasswordGate
        recoveryQuestion="First bike sold?"
        onUnlockedByPassword={vi.fn()}
        onUnlockedByRecovery={vi.fn()}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    await userEvent.type(screen.getByLabelText('Answer'), 'wronganswer');
    await userEvent.click(screen.getByRole('button', { name: 'Submit Answer' }));

    expect(await screen.findByText('That answer is not correct.')).toBeInTheDocument();
  });

  it('returns to the password form from recovery via Back', async () => {
    installMockApi();
    render(
      <PasswordGate
        recoveryQuestion="First bike sold?"
        onUnlockedByPassword={vi.fn()}
        onUnlockedByRecovery={vi.fn()}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });
});
```

- [ ] **Step 4: Run the test to verify it fails**

Run: `npx vitest run src/renderer/components/PasswordGate.test.tsx`
Expected: FAIL — cannot resolve `./PasswordGate`.

- [ ] **Step 5: Write the minimal implementation**

Create `src/renderer/components/PasswordGate.tsx`:

```tsx
import type { JSX } from 'react';
import { useState } from 'react';
import { api } from '../ipc';
import { Field } from './Field';

export function PasswordGate({
  recoveryQuestion,
  onUnlockedByPassword,
  onUnlockedByRecovery,
}: {
  recoveryQuestion: string | null;
  onUnlockedByPassword: () => void;
  onUnlockedByRecovery: () => void;
}): JSX.Element {
  const [mode, setMode] = useState<'password' | 'recovery'>('password');
  const [password, setPassword] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submitPassword(): Promise<void> {
    setSubmitting(true);
    setError(null);
    try {
      const ok = await api.verifyDashboardPassword({ password });
      if (ok) {
        onUnlockedByPassword();
      } else {
        setError('Wrong password.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function submitAnswer(): Promise<void> {
    setSubmitting(true);
    setError(null);
    try {
      const ok = await api.verifyRecoveryAnswer({ answer });
      if (ok) {
        onUnlockedByRecovery();
      } else {
        setError('That answer is not correct.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (mode === 'recovery') {
    return (
      <div className="panel">
        <h3>Forgot Password</h3>
        <p className="field-hint">{recoveryQuestion}</p>
        <Field label="Answer">
          <input
            aria-label="Answer"
            type="password"
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
          />
        </Field>
        <button
          className="primary"
          disabled={!answer || submitting}
          onClick={() => void submitAnswer()}
        >
          Submit Answer
        </button>
        <button
          onClick={() => {
            setMode('password');
            setAnswer('');
            setError(null);
          }}
        >
          Back
        </button>
        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  return (
    <div className="panel">
      <h3>Locked</h3>
      <p className="field-hint">Enter the owner password to continue.</p>
      <Field label="Password">
        <input
          aria-label="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      <button
        className="primary"
        disabled={!password || submitting}
        onClick={() => void submitPassword()}
      >
        Unlock
      </button>
      {recoveryQuestion && (
        <button
          onClick={() => {
            setMode('recovery');
            setError(null);
          }}
        >
          Forgot password?
        </button>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npx vitest run src/renderer/components/PasswordGate.test.tsx`
Expected: PASS — 7 tests.

- [ ] **Step 7: Commit**

```bash
git add src/renderer/ipc.ts src/renderer/testing/mockApi.ts src/renderer/components/PasswordGate.tsx src/renderer/components/PasswordGate.test.tsx
git commit -m "feat: add typed auth client and the PasswordGate component"
```

---

## Task 6: App — shared unlock, gating Dashboard and Settings

**Files:**
- Modify: `src/renderer/App.tsx`
- Test: `src/renderer/App.test.tsx`

**Interfaces:**
- Consumes: `PasswordGate` from `src/renderer/components/PasswordGate.tsx` (Task 5); `AuthStatus` type and `api.authStatus` from Task 5's client; `Settings` from `src/renderer/screens/Settings.tsx` (its new `onAuthChanged` prop is added in Task 7 — this task passes the prop, Task 7 makes `Settings` accept it).
- Produces: `App.tsx` now resets its shared "unlocked" state on navigation to any screen outside `{'dashboard', 'settings'}`, consumed by nothing further (this is the top-level component).

- [ ] **Step 1: Write the failing test**

Create `src/renderer/App.test.tsx`:

```tsx
/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from './testing/mockApi';
import { App } from './App';

const dashboardView = {
  expectedProfit: 500000,
  activeSaleCount: 12,
  capitalTiedUp: 900000,
  today: { total: 15000, advance: 5000, installment: 10000 },
  month: { total: 200000, advance: 50000, installment: 150000 },
  dailyBreakdown: [],
  history: [],
};

const settingsValues = {
  showroom_name: 'Danyal Motors',
  showroom_address: 'Main Bazaar, Peshawar',
  showroom_phone: '091-1234567',
  receipt_prefix: 'R-',
  receipt_counter: '42',
  defaulter_threshold: '2',
  backup_folder: '',
  backup_retention: '60',
};

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('App password gate', () => {
  it('shows Dashboard directly when no password has been set', async () => {
    installMockApi({
      authStatus: vi.fn().mockResolvedValue({ hasPassword: false, recoveryQuestion: null }),
      getDashboard: vi.fn().mockResolvedValue(dashboardView),
    });
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
  });

  it('locks Dashboard when a password is set', async () => {
    installMockApi({
      authStatus: vi.fn().mockResolvedValue({
        hasPassword: true, recoveryQuestion: 'First bike sold?',
      }),
      getDashboard: vi.fn().mockResolvedValue(dashboardView),
    });
    render(<App />);

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Dashboard' })).not.toBeInTheDocument();
  });

  it('unlocking Dashboard also unlocks Settings without a second prompt', async () => {
    installMockApi({
      authStatus: vi.fn().mockResolvedValue({
        hasPassword: true, recoveryQuestion: 'First bike sold?',
      }),
      getDashboard: vi.fn().mockResolvedValue(dashboardView),
      getSettings: vi.fn().mockResolvedValue(settingsValues),
      verifyDashboardPassword: vi.fn().mockResolvedValue(true),
    });
    render(<App />);

    await userEvent.type(await screen.findByLabelText('Password'), 'ownerpass');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument(),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));

    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
  });

  it('re-locks after visiting an unprotected screen', async () => {
    installMockApi({
      authStatus: vi.fn().mockResolvedValue({
        hasPassword: true, recoveryQuestion: 'First bike sold?',
      }),
      getDashboard: vi.fn().mockResolvedValue(dashboardView),
      verifyDashboardPassword: vi.fn().mockResolvedValue(true),
    });
    render(<App />);

    await userEvent.type(await screen.findByLabelText('Password'), 'ownerpass');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument(),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Stock' }));
    await userEvent.click(screen.getByRole('button', { name: 'Dashboard' }));

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
  });

  it('routes to Settings after a correct recovery answer', async () => {
    installMockApi({
      authStatus: vi.fn().mockResolvedValue({
        hasPassword: true, recoveryQuestion: 'First bike sold?',
      }),
      getDashboard: vi.fn().mockResolvedValue(dashboardView),
      getSettings: vi.fn().mockResolvedValue(settingsValues),
      verifyRecoveryAnswer: vi.fn().mockResolvedValue(true),
    });
    render(<App />);

    await screen.findByLabelText('Password');
    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    await userEvent.type(screen.getByLabelText('Answer'), 'CD70');
    await userEvent.click(screen.getByRole('button', { name: 'Submit Answer' }));

    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/App.test.tsx`
Expected: FAIL — `App` does not yet call `api.authStatus` or render `PasswordGate`, so Dashboard/Settings render unconditionally and none of the lock assertions hold.

- [ ] **Step 3: Write the minimal implementation**

Replace the full contents of `src/renderer/App.tsx` with:

```tsx
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from './ipc';
import type { AuthStatus } from '../main/services/auth';
import { Dashboard } from './screens/Dashboard';
import { Stock } from './screens/Stock';
import { NewSale } from './screens/NewSale';
import { Account } from './screens/Account';
import { RecordPayment } from './screens/RecordPayment';
import { Search } from './screens/Search';
import { Settings } from './screens/Settings';
import { Collections } from './screens/Collections';
import { DailyActivity } from './screens/DailyActivity';
import { CompletedSales } from './screens/CompletedSales';
import { PasswordGate } from './components/PasswordGate';

export type Screen =
  | 'dashboard'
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
  { screen: 'dashboard', label: 'Dashboard' },
  { screen: 'search', label: 'Search' },
  { screen: 'collections', label: 'Collections' },
  { screen: 'stock', label: 'Stock' },
  { screen: 'newSale', label: 'New Sale' },
  { screen: 'recordPayment', label: 'Record Payment' },
  { screen: 'dailyActivity', label: 'Daily Activity' },
  { screen: 'completedSales', label: 'Completed Sales' },
  { screen: 'settings', label: 'Settings' },
];

/** Dashboard and Settings share one unlock; navigating to any other screen re-locks both. */
const PROTECTED_SCREENS: Screen[] = ['dashboard', 'settings'];

export function App(): JSX.Element {
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [saleId, setSaleId] = useState<number | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [unlocked, setUnlocked] = useState(false);

  useEffect(() => {
    void refreshAuthStatus();
  }, []);

  function refreshAuthStatus(): Promise<void> {
    return api.authStatus().then(setAuthStatus);
  }

  function goTo(next: Screen): void {
    if (!PROTECTED_SCREENS.includes(next)) {
      setUnlocked(false);
    }
    setScreen(next);
  }

  function openAccount(id: number): void {
    setSaleId(id);
    goTo('account');
  }

  function handleUnlockedByRecovery(): void {
    setUnlocked(true);
    setScreen('settings');
  }

  function guard(content: JSX.Element): JSX.Element {
    if (authStatus === null) {
      return <p className="empty">Loading…</p>;
    }
    if (authStatus.hasPassword && !unlocked) {
      return (
        <PasswordGate
          recoveryQuestion={authStatus.recoveryQuestion}
          onUnlockedByPassword={() => setUnlocked(true)}
          onUnlockedByRecovery={handleUnlockedByRecovery}
        />
      );
    }
    return content;
  }

  return (
    <div className="app">
      <nav className="nav">
        <div className="brand">Showroom</div>
        {NAV.map((item) => (
          <button
            key={item.screen}
            className={screen === item.screen ? 'nav-item nav-item-active' : 'nav-item'}
            onClick={() => goTo(item.screen)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <main className="main">
        {screen === 'dashboard' && guard(<Dashboard />)}
        {screen === 'search' && <Search onOpenAccount={openAccount} />}
        {screen === 'stock' && <Stock />}
        {screen === 'newSale' && <NewSale onCreated={openAccount} />}
        {screen === 'recordPayment' && <RecordPayment onOpenAccount={openAccount} />}
        {screen === 'collections' && <Collections onOpenAccount={openAccount} />}
        {screen === 'dailyActivity' && <DailyActivity />}
        {screen === 'completedSales' && <CompletedSales onOpenAccount={openAccount} />}
        {screen === 'account' && saleId !== null && <Account saleId={saleId} />}
        {screen === 'account' && saleId === null && (
          <p className="empty">Pick a sale from Search to see its account.</p>
        )}
        {screen === 'settings' &&
          guard(<Settings onAuthChanged={() => void refreshAuthStatus()} />)}
      </main>
    </div>
  );
}
```

This references `Settings`'s new `onAuthChanged` prop, added in Task 7. Until Task 7 lands, `npx tsc --noEmit` will report `Settings` as not accepting that prop — that is expected and resolved by the next task; the Vitest run below only exercises rendering behavior, not the type checker, so it passes now regardless.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/renderer/App.test.tsx`
Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/App.tsx src/renderer/App.test.tsx
git commit -m "feat: gate Dashboard and Settings behind a shared owner-password unlock"
```

---

## Task 7: Settings — the "Dashboard Password" panel

**Files:**
- Modify: `src/renderer/screens/Settings.tsx`
- Modify: `src/renderer/screens/Settings.test.tsx`

**Interfaces:**
- Consumes: `api.authStatus`, `api.setDashboardCredentials`, `api.clearDashboardCredentials` from Task 5's client; `AuthStatus` type from `src/main/services/auth.ts` (Task 3); the `onAuthChanged: () => void` prop passed in by `App.tsx` (Task 6).
- Produces: `Settings` now requires a prop `{ onAuthChanged: () => void }`, matching the call site already added in `App.tsx` in Task 6.

- [ ] **Step 1: Write the failing test**

Add this fixture and `describe` block to `src/renderer/screens/Settings.test.tsx` (place it after the existing `describe('Settings import panel', ...)` block, at the end of the file). Every existing `render(<Settings />)` call in this file must also be changed to `render(<Settings onAuthChanged={vi.fn()} />)`, since `Settings` will require that prop once Step 3 lands — do a project-wide find/replace of `<Settings />` to `<Settings onAuthChanged={vi.fn()} />` within this file only.

```ts
describe('Settings dashboard password panel', () => {
  it('offers to set a password when none exists yet', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      authStatus: vi.fn().mockResolvedValue({ hasPassword: false, recoveryQuestion: null }),
    });
    render(<Settings onAuthChanged={vi.fn()} />);

    expect(await screen.findByRole('button', { name: 'Set Password' })).toBeInTheDocument();
  });

  it('offers to change the password when one already exists', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      authStatus: vi.fn().mockResolvedValue({
        hasPassword: true, recoveryQuestion: 'First bike sold?',
      }),
    });
    render(<Settings onAuthChanged={vi.fn()} />);

    expect(await screen.findByRole('button', { name: 'Change Password' })).toBeInTheDocument();
  });

  it('sets a password with matching confirmation fields', async () => {
    const setDashboardCredentials = vi.fn().mockResolvedValue(undefined);
    const onAuthChanged = vi.fn();
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      authStatus: vi.fn().mockResolvedValue({ hasPassword: false, recoveryQuestion: null }),
      setDashboardCredentials,
    });
    render(<Settings onAuthChanged={onAuthChanged} />);

    await userEvent.type(await screen.findByLabelText('Password'), 'ownerpass');
    await userEvent.type(screen.getByLabelText('Confirm Password'), 'ownerpass');
    await userEvent.type(screen.getByLabelText('Recovery Question'), 'First bike sold?');
    await userEvent.type(screen.getByLabelText('Recovery Answer'), 'CD70');
    await userEvent.type(screen.getByLabelText('Confirm Recovery Answer'), 'CD70');
    await userEvent.click(screen.getByRole('button', { name: 'Set Password' }));

    await waitFor(() => {
      expect(setDashboardCredentials).toHaveBeenCalledWith({
        password: 'ownerpass', recoveryQuestion: 'First bike sold?', recoveryAnswer: 'CD70',
      });
    });
    expect(onAuthChanged).toHaveBeenCalled();
  });

  it('rejects mismatched password confirmation without calling the API', async () => {
    const setDashboardCredentials = vi.fn().mockResolvedValue(undefined);
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      authStatus: vi.fn().mockResolvedValue({ hasPassword: false, recoveryQuestion: null }),
      setDashboardCredentials,
    });
    render(<Settings onAuthChanged={vi.fn()} />);

    await userEvent.type(await screen.findByLabelText('Password'), 'ownerpass');
    await userEvent.type(screen.getByLabelText('Confirm Password'), 'different');
    await userEvent.type(screen.getByLabelText('Recovery Question'), 'First bike sold?');
    await userEvent.type(screen.getByLabelText('Recovery Answer'), 'CD70');
    await userEvent.type(screen.getByLabelText('Confirm Recovery Answer'), 'CD70');
    await userEvent.click(screen.getByRole('button', { name: 'Set Password' }));

    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
    expect(setDashboardCredentials).not.toHaveBeenCalled();
  });

  it('rejects mismatched recovery answer confirmation without calling the API', async () => {
    const setDashboardCredentials = vi.fn().mockResolvedValue(undefined);
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      authStatus: vi.fn().mockResolvedValue({ hasPassword: false, recoveryQuestion: null }),
      setDashboardCredentials,
    });
    render(<Settings onAuthChanged={vi.fn()} />);

    await userEvent.type(await screen.findByLabelText('Password'), 'ownerpass');
    await userEvent.type(screen.getByLabelText('Confirm Password'), 'ownerpass');
    await userEvent.type(screen.getByLabelText('Recovery Question'), 'First bike sold?');
    await userEvent.type(screen.getByLabelText('Recovery Answer'), 'CD70');
    await userEvent.type(screen.getByLabelText('Confirm Recovery Answer'), 'different');
    await userEvent.click(screen.getByRole('button', { name: 'Set Password' }));

    expect(await screen.findByText('Recovery answers do not match.')).toBeInTheDocument();
    expect(setDashboardCredentials).not.toHaveBeenCalled();
  });

  it('removes password protection after confirming', async () => {
    const clearDashboardCredentials = vi.fn().mockResolvedValue(undefined);
    const onAuthChanged = vi.fn();
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      authStatus: vi.fn().mockResolvedValue({
        hasPassword: true, recoveryQuestion: 'First bike sold?',
      }),
      clearDashboardCredentials,
    });
    render(<Settings onAuthChanged={onAuthChanged} />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Remove Password Protection' }),
    );
    expect(clearDashboardCredentials).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Yes, Remove Protection' }));

    await waitFor(() => expect(clearDashboardCredentials).toHaveBeenCalled());
    expect(onAuthChanged).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/screens/Settings.test.tsx`
Expected: FAIL — `Settings` does not yet accept `onAuthChanged`, and none of the new fields/buttons exist.

- [ ] **Step 3: Add the panel**

In `src/renderer/screens/Settings.tsx`, change the imports at the top from:

```tsx
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Field } from '../components/Field';
import type { BackupStatus } from '../../main/services/backup';
import type { ImportKind } from '../../main/domain/types';
```

to:

```tsx
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Field } from '../components/Field';
import type { BackupStatus } from '../../main/services/backup';
import type { AuthStatus } from '../../main/services/auth';
import type { ImportKind } from '../../main/domain/types';
```

Change the function signature from:

```tsx
export function Settings(): JSX.Element {
```

to:

```tsx
export function Settings({ onAuthChanged }: { onAuthChanged: () => void }): JSX.Element {
```

Add new state, alongside the existing `useState` calls (after the `importError` line):

```tsx
  const [importError, setImportError] = useState<string | null>(null);
  const [authStatus, setAuthStatusState] = useState<AuthStatus | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryQuestion, setRecoveryQuestion] = useState('');
  const [recoveryAnswer, setRecoveryAnswer] = useState('');
  const [confirmRecoveryAnswer, setConfirmRecoveryAnswer] = useState('');
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
```

Add to the existing `useEffect` — change:

```tsx
  useEffect(() => {
    api.getSettings().then(setValues).catch((err) => {
      setError(err instanceof Error ? err.message : String(err));
    });
    api.backupStatus().then(setBackup).catch((err) => {
      setBackupError(err instanceof Error ? err.message : String(err));
    });
  }, []);
```

to:

```tsx
  useEffect(() => {
    api.getSettings().then(setValues).catch((err) => {
      setError(err instanceof Error ? err.message : String(err));
    });
    api.backupStatus().then(setBackup).catch((err) => {
      setBackupError(err instanceof Error ? err.message : String(err));
    });
    api.authStatus().then(setAuthStatusState).catch((err) => {
      setAuthError(err instanceof Error ? err.message : String(err));
    });
  }, []);
```

Add the new handler functions, after the existing `runImport` function and before the `return (`:

```tsx
  async function saveCredentials(): Promise<void> {
    setAuthError(null);
    setAuthMessage(null);
    if (newPassword !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    if (recoveryAnswer !== confirmRecoveryAnswer) {
      setAuthError('Recovery answers do not match.');
      return;
    }
    try {
      await api.setDashboardCredentials({
        password: newPassword, recoveryQuestion, recoveryAnswer,
      });
      setAuthStatusState(await api.authStatus());
      setNewPassword('');
      setConfirmPassword('');
      setRecoveryQuestion('');
      setRecoveryAnswer('');
      setConfirmRecoveryAnswer('');
      setAuthMessage(authStatus?.hasPassword ? 'Password changed.' : 'Password set.');
      onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    }
  }

  async function removeProtection(): Promise<void> {
    setAuthError(null);
    try {
      await api.clearDashboardCredentials();
      setAuthStatusState(await api.authStatus());
      setConfirmRemove(false);
      setAuthMessage('Password protection removed.');
      onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    }
  }
```

Add the panel's JSX, right after the closing `</div>` of the first `panel` block (the one containing `EDITABLE` fields and the "Save Settings" button) and before the `<div className="panel"><h3>Backup</h3>` block:

```tsx
      <div className="panel">
        <h3>Dashboard Password</h3>
        {authStatus?.hasPassword ? (
          <p className="field-hint">
            A password currently protects the Dashboard and Settings screens.
          </p>
        ) : (
          <p className="field-hint">
            No password is set. Anyone using this PC can view the Dashboard and Settings.
          </p>
        )}

        <Field label={authStatus?.hasPassword ? 'New Password' : 'Password'}>
          <input
            aria-label={authStatus?.hasPassword ? 'New Password' : 'Password'}
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </Field>
        <Field label="Confirm Password">
          <input
            aria-label="Confirm Password"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </Field>
        <Field label="Recovery Question" hint="Shown if the password is forgotten.">
          <input
            aria-label="Recovery Question"
            value={recoveryQuestion}
            onChange={(e) => setRecoveryQuestion(e.target.value)}
          />
        </Field>
        <Field label="Recovery Answer">
          <input
            aria-label="Recovery Answer"
            type="password"
            value={recoveryAnswer}
            onChange={(e) => setRecoveryAnswer(e.target.value)}
          />
        </Field>
        <Field label="Confirm Recovery Answer">
          <input
            aria-label="Confirm Recovery Answer"
            type="password"
            value={confirmRecoveryAnswer}
            onChange={(e) => setConfirmRecoveryAnswer(e.target.value)}
          />
        </Field>

        <button className="primary" onClick={() => void saveCredentials()}>
          {authStatus?.hasPassword ? 'Change Password' : 'Set Password'}
        </button>
        {authMessage && <p className="field-hint">{authMessage}</p>}
        {authError && <p className="error">{authError}</p>}

        {authStatus?.hasPassword && (
          <>
            {!confirmRemove ? (
              <button onClick={() => setConfirmRemove(true)}>Remove Password Protection</button>
            ) : (
              <>
                <p className="error">
                  This removes the password from Dashboard and Settings. Anyone using this PC
                  will be able to view them.
                </p>
                <button className="primary" onClick={() => void removeProtection()}>
                  Yes, Remove Protection
                </button>
                <button onClick={() => setConfirmRemove(false)}>Cancel</button>
              </>
            )}
          </>
        )}
      </div>
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/renderer/screens/Settings.test.tsx`
Expected: PASS — all existing tests plus the new "Settings dashboard password panel" tests.

- [ ] **Step 5: Run the full test suite and the type checker**

Run: `npx vitest run`
Expected: PASS — every test in the project, including `App.test.tsx` from Task 6 (its `Settings` prop-shape concern from that task is now resolved).

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: no errors. `tsconfig.json` has no `include`/`exclude` of its own, so this one command type-checks the whole `src/` tree — both `main` and `renderer` — including the `Settings` prop shape that Task 6 introduced a call site for.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/screens/Settings.tsx src/renderer/screens/Settings.test.tsx
git commit -m "feat: add the Dashboard Password panel to Settings"
```

---

## Manual verification (after Task 7)

- [ ] Launch the app, go to Settings, set a password and a recovery question/answer. Confirm Dashboard now shows a password prompt.
- [ ] Enter the wrong password once (see "Wrong password."), then the correct one — Dashboard opens. Switch to Settings without being re-prompted.
- [ ] Go to Stock, then back to Dashboard — confirm it re-locks.
- [ ] From the lock screen, click "Forgot password?", answer correctly — confirm it lands on Settings with the password panel visible.
- [ ] Remove password protection from Settings, confirm the step, and confirm Dashboard is open again with no prompt.
- [ ] Confirm Stock's cost prices are visible without ever entering a password, at every point above.
