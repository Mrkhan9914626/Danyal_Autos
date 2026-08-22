# Motorcycle Showroom Management System — Phase 4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the system safe to hold real showroom data — backup, restore, then importing the existing paper records. This is the go-live phase.

**Architecture:** A snapshot is a timestamped zip of the SQLite database alone, written to a folder the owner picks in Settings — expected to be the Google Drive for Desktop sync folder, so Google handles the upload and the offline queue and the app holds no credentials. CNIC images are copied to that folder **once each** and never re-copied or pruned, because a saved scan never changes. Import is CSV, runs inside one transaction, and rejects a file entirely rather than applying it partially.

**Tech Stack:** Unchanged, plus `adm-zip` for snapshot archives.

**Spec:** `docs/superpowers/specs/2026-08-22-motorcycle-showroom-management-design.md`

**Depends on:** Phases 1, 2 and 3, all complete with tests passing.

## Global Constraints

Every task's requirements implicitly include this section.

- **Money is integer rupees.** No decimals or floats anywhere, including in imported values.
- **Dates are `YYYY-MM-DD` text. Timestamps are ISO 8601.**
- **`domain/` is pure.** No database, no files, no clock — `today` is always an argument. CSV parsing belongs in `domain/`; reading the file does not.
- **`repositories/` are the only callers of `db/`. `db/` is the only module containing SQL.**
- **Every write is one all-or-nothing SQLite transaction.** An import with one bad row applies none of it.
- **Imported money already collected is `kind = 'opening_balance'`** and is excluded from every income figure (spec section 4.6).
- **Backup order matters.** Backup and restore ship before import, because import is the first moment real data enters the system.
- **Images are copied once and never pruned.** Only database snapshots are pruned.
- **UI is English, left-to-right,** with **Khata Number**, **Baqaya Raqam** and **Muddat Plan** verbatim.
- **Vitest is the test runner.** Tests co-located as `*.test.ts` beside the file they cover.

---

## File Structure

```
src/main/
  backup/snapshot.ts               NEW  create, list, prune, copy images once
  backup/restore.ts                NEW  restore a chosen snapshot
  domain/csv.ts                    NEW  pure CSV parsing
  services/backup.ts               NEW  orchestration + settings
  services/import.ts               NEW  motorcycles, people, mid-contract sales
  index.ts                         EDIT snapshot on app close
  ipc/schemas.ts                   EDIT backup and import payloads
  ipc/index.ts                     EDIT new channels

src/renderer/
  ipc.ts                           EDIT new methods
  screens/Settings.tsx             EDIT backup panel and import panel
```

---

## Task 1: Snapshot creation, listing and pruning

**Files:**
- Create: `src/main/backup/snapshot.ts`
- Test: `src/main/backup/snapshot.test.ts`

**Interfaces:**
- Consumes: `Db` from `db/connection`; `AppPaths` from `paths`.
- Produces, from `src/main/backup/snapshot.ts`:

```ts
interface SnapshotInfo { file: string; name: string; takenAt: IsoTimestamp; bytes: number }
interface SnapshotResult extends SnapshotInfo { imagesCopied: number }
createSnapshot(db: Db, paths: AppPaths, destination: string, now: IsoTimestamp): Promise<SnapshotResult>
listSnapshots(destination: string): SnapshotInfo[]
pruneSnapshots(destination: string, keep: number): string[]
copyNewImages(imagesDir: string, destination: string): number
```

Layout inside the destination folder:

```
<destination>/
  db/       showroom-2026-08-22T18-40-12.zip   ← pruned to `keep`
  images/   person-11.jpg                      ← copied once, never pruned
```

- [ ] **Step 1: Install the zip library**

```bash
npm install adm-zip
npm install --save-dev @types/adm-zip
```

- [ ] **Step 2: Write the failing test**

Create `src/main/backup/snapshot.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { openDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { insertPerson } from '../repositories/people';
import { appPaths, type AppPaths } from '../paths';
import {
  createSnapshot,
  listSnapshots,
  pruneSnapshots,
  copyNewImages,
} from './snapshot';

let root: string;
let paths: AppPaths;
let destination: string;
let db: Db;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'showroom-backup-'));
  paths = appPaths(root);
  destination = join(root, 'drive');

  mkdirSync(paths.dataDir, { recursive: true });
  mkdirSync(destination, { recursive: true });

  db = openDatabase(paths.dbFile);
  runMigrations(db);
  seedDefaultSettings(db);
  insertPerson(db, { name: 'Ali Raza' }, '2026-08-22T10:00:00.000Z');
});

afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('createSnapshot', () => {
  it('writes a timestamped zip into the db folder', async () => {
    const result = await createSnapshot(db, paths, destination, '2026-08-22T18:40:12.000Z');

    expect(result.name).toBe('showroom-2026-08-22T18-40-12.zip');
    expect(existsSync(result.file)).toBe(true);
    expect(result.file).toContain(join(destination, 'db'));
  });

  it('reports the size of what it wrote', async () => {
    const result = await createSnapshot(db, paths, destination, '2026-08-22T18:40:12.000Z');
    expect(result.bytes).toBeGreaterThan(0);
  });

  it('puts a readable database inside the zip', async () => {
    const result = await createSnapshot(db, paths, destination, '2026-08-22T18:40:12.000Z');

    const extracted = join(root, 'extracted');
    new AdmZip(result.file).extractAllTo(extracted, true);

    const restored = openDatabase(join(extracted, 'showroom.db'));
    const row = restored.prepare('SELECT name FROM people WHERE id = 1').get();
    restored.close();

    expect(row).toEqual({ name: 'Ali Raza' });
  });

  it('captures writes made right up to the snapshot', async () => {
    insertPerson(db, { name: 'Last Minute' }, '2026-08-22T18:39:00.000Z');
    const result = await createSnapshot(db, paths, destination, '2026-08-22T18:40:12.000Z');

    const extracted = join(root, 'extracted');
    new AdmZip(result.file).extractAllTo(extracted, true);
    const restored = openDatabase(join(extracted, 'showroom.db'));
    const count = restored.prepare('SELECT COUNT(*) AS n FROM people').get();
    restored.close();

    expect(count).toEqual({ n: 2 });
  });

  it('creates the destination folders if they do not exist', async () => {
    const fresh = join(root, 'brand-new');
    await createSnapshot(db, paths, fresh, '2026-08-22T18:40:12.000Z');

    expect(existsSync(join(fresh, 'db'))).toBe(true);
    expect(existsSync(join(fresh, 'images'))).toBe(true);
  });

  it('copies images across on the first run', async () => {
    mkdirSync(paths.imagesDir, { recursive: true });
    writeFileSync(join(paths.imagesDir, 'person-1.jpg'), 'fake image bytes');

    const result = await createSnapshot(db, paths, destination, '2026-08-22T18:40:12.000Z');

    expect(result.imagesCopied).toBe(1);
    expect(existsSync(join(destination, 'images', 'person-1.jpg'))).toBe(true);
  });

  it('does not re-copy an image that is already there', async () => {
    mkdirSync(paths.imagesDir, { recursive: true });
    writeFileSync(join(paths.imagesDir, 'person-1.jpg'), 'fake image bytes');

    await createSnapshot(db, paths, destination, '2026-08-22T18:40:12.000Z');
    const second = await createSnapshot(db, paths, destination, '2026-08-23T18:40:12.000Z');

    // A CNIC scan never changes, so copying it again would be pure waste.
    expect(second.imagesCopied).toBe(0);
  });

  it('copies only images added since the last run', async () => {
    mkdirSync(paths.imagesDir, { recursive: true });
    writeFileSync(join(paths.imagesDir, 'person-1.jpg'), 'first');
    await createSnapshot(db, paths, destination, '2026-08-22T18:40:12.000Z');

    writeFileSync(join(paths.imagesDir, 'person-2.jpg'), 'second');
    const second = await createSnapshot(db, paths, destination, '2026-08-23T18:40:12.000Z');

    expect(second.imagesCopied).toBe(1);
    expect(existsSync(join(destination, 'images', 'person-2.jpg'))).toBe(true);
  });

  it('copes with no images at all', async () => {
    const result = await createSnapshot(db, paths, destination, '2026-08-22T18:40:12.000Z');
    expect(result.imagesCopied).toBe(0);
  });
});

describe('listSnapshots', () => {
  it('lists newest first', async () => {
    await createSnapshot(db, paths, destination, '2026-08-22T10:00:00.000Z');
    await createSnapshot(db, paths, destination, '2026-08-23T10:00:00.000Z');
    await createSnapshot(db, paths, destination, '2026-08-21T10:00:00.000Z');

    expect(listSnapshots(destination).map((s) => s.takenAt)).toEqual([
      '2026-08-23T10:00:00.000Z',
      '2026-08-22T10:00:00.000Z',
      '2026-08-21T10:00:00.000Z',
    ]);
  });

  it('returns nothing for a folder with no backups', () => {
    expect(listSnapshots(join(root, 'nowhere'))).toEqual([]);
  });

  it('ignores files that are not snapshots', async () => {
    await createSnapshot(db, paths, destination, '2026-08-22T10:00:00.000Z');
    writeFileSync(join(destination, 'db', 'notes.txt'), 'not a backup');

    expect(listSnapshots(destination)).toHaveLength(1);
  });
});

describe('pruneSnapshots', () => {
  it('keeps the newest and deletes the rest', async () => {
    for (const day of ['21', '22', '23', '24']) {
      await createSnapshot(db, paths, destination, `2026-08-${day}T10:00:00.000Z`);
    }

    const removed = pruneSnapshots(destination, 2);

    expect(removed).toHaveLength(2);
    expect(listSnapshots(destination).map((s) => s.takenAt)).toEqual([
      '2026-08-24T10:00:00.000Z',
      '2026-08-23T10:00:00.000Z',
    ]);
  });

  it('deletes nothing when there are fewer than the limit', async () => {
    await createSnapshot(db, paths, destination, '2026-08-22T10:00:00.000Z');
    expect(pruneSnapshots(destination, 60)).toEqual([]);
  });

  it('never touches the images folder', async () => {
    mkdirSync(paths.imagesDir, { recursive: true });
    writeFileSync(join(paths.imagesDir, 'person-1.jpg'), 'fake image bytes');

    for (const day of ['21', '22', '23']) {
      await createSnapshot(db, paths, destination, `2026-08-${day}T10:00:00.000Z`);
    }
    pruneSnapshots(destination, 1);

    // Images are copied once and are the only copy — pruning must not reach them.
    expect(readdirSync(join(destination, 'images'))).toEqual(['person-1.jpg']);
  });
});

describe('copyNewImages', () => {
  it('reports how many it copied', () => {
    mkdirSync(paths.imagesDir, { recursive: true });
    writeFileSync(join(paths.imagesDir, 'person-1.jpg'), 'a');
    writeFileSync(join(paths.imagesDir, 'person-2.jpg'), 'b');

    expect(copyNewImages(paths.imagesDir, destination)).toBe(2);
    expect(copyNewImages(paths.imagesDir, destination)).toBe(0);
  });

  it('copes with a missing images directory', () => {
    expect(copyNewImages(join(root, 'no-images'), destination)).toBe(0);
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npx vitest run src/main/backup`
Expected: FAIL — cannot resolve `./snapshot`.

- [ ] **Step 4: Write the snapshot module**

Create `src/main/backup/snapshot.ts`:

```ts
import {
  mkdirSync,
  readdirSync,
  copyFileSync,
  existsSync,
  statSync,
  unlinkSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync } from 'node:fs';
import AdmZip from 'adm-zip';
import type { Db } from '../db/connection';
import type { AppPaths } from '../paths';
import type { IsoTimestamp } from '../domain/types';

const PREFIX = 'showroom-';
const SUFFIX = '.zip';

export interface SnapshotInfo {
  file: string;
  name: string;
  takenAt: IsoTimestamp;
  bytes: number;
}

export interface SnapshotResult extends SnapshotInfo {
  imagesCopied: number;
}

function dbFolder(destination: string): string {
  return join(destination, 'db');
}

function imagesFolder(destination: string): string {
  return join(destination, 'images');
}

/** `2026-08-22T18:40:12.000Z` becomes `2026-08-22T18-40-12`, safe on Windows. */
function stampOf(now: IsoTimestamp): string {
  return now.slice(0, 19).replace(/:/g, '-');
}

function timestampFrom(name: string): IsoTimestamp {
  const stamp = name.slice(PREFIX.length, name.length - SUFFIX.length);
  const [date, time] = stamp.split('T');
  return `${date}T${time.replace(/-/g, ':')}.000Z`;
}

/**
 * CNIC scans never change once saved, so each is copied exactly once. That
 * keeps every later backup to a few megabytes instead of re-uploading the
 * whole image library nightly.
 */
export function copyNewImages(imagesDir: string, destination: string): number {
  const target = imagesFolder(destination);
  mkdirSync(target, { recursive: true });

  if (!existsSync(imagesDir)) return 0;

  let copied = 0;
  for (const name of readdirSync(imagesDir)) {
    const to = join(target, name);
    if (existsSync(to)) continue;
    copyFileSync(join(imagesDir, name), to);
    copied += 1;
  }
  return copied;
}

/**
 * Uses SQLite's own backup mechanism via a staging copy, so the archived
 * database is never captured mid-write.
 */
export async function createSnapshot(
  db: Db,
  paths: AppPaths,
  destination: string,
  now: IsoTimestamp,
): Promise<SnapshotResult> {
  mkdirSync(dbFolder(destination), { recursive: true });

  const staging = mkdtempSync(join(tmpdir(), 'showroom-snap-'));
  const stagedDb = join(staging, 'showroom.db');

  try {
    await db.backup(stagedDb);

    const zip = new AdmZip();
    zip.addLocalFile(stagedDb);

    const name = `${PREFIX}${stampOf(now)}${SUFFIX}`;
    const file = join(dbFolder(destination), name);
    zip.writeZip(file);

    return {
      file,
      name,
      takenAt: now,
      bytes: statSync(file).size,
      imagesCopied: copyNewImages(paths.imagesDir, destination),
    };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

export function listSnapshots(destination: string): SnapshotInfo[] {
  const folder = dbFolder(destination);
  if (!existsSync(folder)) return [];

  return readdirSync(folder)
    .filter((name) => name.startsWith(PREFIX) && name.endsWith(SUFFIX))
    .map((name) => {
      const file = join(folder, name);
      return { file, name, takenAt: timestampFrom(name), bytes: statSync(file).size };
    })
    .sort((a, b) => b.takenAt.localeCompare(a.takenAt));
}

/**
 * Prunes database snapshots only. Images are the single copy of a customer's
 * document and are never removed here.
 */
export function pruneSnapshots(destination: string, keep: number): string[] {
  const removed: string[] = [];

  for (const snapshot of listSnapshots(destination).slice(keep)) {
    unlinkSync(snapshot.file);
    removed.push(snapshot.file);
  }
  return removed;
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx vitest run src/main/backup`
Expected: PASS — 18 tests.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/main/backup/snapshot.ts src/main/backup/snapshot.test.ts
git commit -m "feat: database snapshots with copy-once image mirroring"
```

---

## Task 2: Restore

**Files:**
- Create: `src/main/backup/restore.ts`
- Test: `src/main/backup/restore.test.ts`

**Interfaces:**
- Consumes: `createSnapshot`, `listSnapshots` from `backup/snapshot`; `AppPaths`.
- Produces, from `src/main/backup/restore.ts`:

```ts
interface RestoreResult { restoredFrom: string; safetySnapshot: string; imagesRestored: number }
restoreSnapshot(paths: AppPaths, destination: string, snapshotFile: string): RestoreResult
```

The caller closes the database first and restarts the app afterwards. `restoreSnapshot` itself touches only files, which is what makes it testable without Electron.

- [ ] **Step 1: Write the failing test**

Create `src/main/backup/restore.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { insertPerson, findPersonById } from '../repositories/people';
import { appPaths, type AppPaths } from '../paths';
import { createSnapshot, listSnapshots } from './snapshot';
import { restoreSnapshot } from './restore';

let root: string;
let paths: AppPaths;
let destination: string;
let db: Db;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'showroom-restore-'));
  paths = appPaths(root);
  destination = join(root, 'drive');

  mkdirSync(paths.dataDir, { recursive: true });
  mkdirSync(destination, { recursive: true });

  db = openDatabase(paths.dbFile);
  runMigrations(db);
  seedDefaultSettings(db);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('restoreSnapshot', () => {
  it('brings back the database as it was', async () => {
    insertPerson(db, { name: 'Was Here' }, '2026-08-22T10:00:00.000Z');
    const snapshot = await createSnapshot(db, paths, destination, '2026-08-22T10:00:00.000Z');

    insertPerson(db, { name: 'Added Later' }, '2026-08-23T10:00:00.000Z');
    db.close();

    restoreSnapshot(paths, destination, snapshot.file);

    const restored = openDatabase(paths.dbFile);
    const names = restored
      .prepare('SELECT name FROM people ORDER BY id')
      .all()
      .map((r: { name: string }) => r.name);
    restored.close();

    expect(names).toEqual(['Was Here']);
  });

  it('takes a safety snapshot of the current database first', async () => {
    insertPerson(db, { name: 'Original' }, '2026-08-22T10:00:00.000Z');
    const snapshot = await createSnapshot(db, paths, destination, '2026-08-22T10:00:00.000Z');

    insertPerson(db, { name: 'About To Be Lost' }, '2026-08-23T10:00:00.000Z');
    db.close();

    const result = restoreSnapshot(paths, destination, snapshot.file);

    // The state being replaced is itself recoverable.
    expect(existsSync(result.safetySnapshot)).toBe(true);
    expect(listSnapshots(destination).length).toBeGreaterThan(1);
  });

  it('reports which snapshot it restored from', async () => {
    const snapshot = await createSnapshot(db, paths, destination, '2026-08-22T10:00:00.000Z');
    db.close();

    expect(restoreSnapshot(paths, destination, snapshot.file).restoredFrom).toBe(snapshot.file);
  });

  it('copies back images the machine is missing', async () => {
    mkdirSync(paths.imagesDir, { recursive: true });
    writeFileSync(join(paths.imagesDir, 'person-1.jpg'), 'scan bytes');

    const snapshot = await createSnapshot(db, paths, destination, '2026-08-22T10:00:00.000Z');
    db.close();

    rmSync(join(paths.imagesDir, 'person-1.jpg'));
    const result = restoreSnapshot(paths, destination, snapshot.file);

    expect(result.imagesRestored).toBe(1);
    expect(readFileSync(join(paths.imagesDir, 'person-1.jpg'), 'utf8')).toBe('scan bytes');
  });

  it('leaves images already present alone', async () => {
    mkdirSync(paths.imagesDir, { recursive: true });
    writeFileSync(join(paths.imagesDir, 'person-1.jpg'), 'scan bytes');

    const snapshot = await createSnapshot(db, paths, destination, '2026-08-22T10:00:00.000Z');
    db.close();

    expect(restoreSnapshot(paths, destination, snapshot.file).imagesRestored).toBe(0);
  });

  it('refuses a snapshot file that does not exist', () => {
    db.close();
    expect(() =>
      restoreSnapshot(paths, destination, join(destination, 'db', 'nope.zip')),
    ).toThrow('Backup file not found');
  });

  it('refuses an archive with no database inside', () => {
    db.close();
    const bogus = join(destination, 'db', 'showroom-2026-01-01T00-00-00.zip');
    mkdirSync(join(destination, 'db'), { recursive: true });
    writeFileSync(bogus, 'not a zip at all');

    expect(() => restoreSnapshot(paths, destination, bogus)).toThrow(
      'is not a usable backup',
    );
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/backup/restore.test.ts`
Expected: FAIL — cannot resolve `./restore`.

- [ ] **Step 3: Write the restore module**

Create `src/main/backup/restore.ts`:

```ts
import { existsSync, mkdirSync, copyFileSync, readdirSync, renameSync } from 'node:fs';
import { join, basename } from 'node:path';
import AdmZip from 'adm-zip';
import type { AppPaths } from '../paths';

export interface RestoreResult {
  restoredFrom: string;
  safetySnapshot: string;
  imagesRestored: number;
}

/**
 * Files only — no database handle, no Electron. The caller closes the database
 * before calling and restarts the app afterwards, which keeps this testable.
 */
export function restoreSnapshot(
  paths: AppPaths,
  destination: string,
  snapshotFile: string,
): RestoreResult {
  if (!existsSync(snapshotFile)) {
    throw new Error(`Backup file not found: ${snapshotFile}`);
  }

  let zip: AdmZip;
  try {
    zip = new AdmZip(snapshotFile);
  } catch {
    throw new Error(`${basename(snapshotFile)} is not a usable backup`);
  }

  // Left un-annotated deliberately: adm-zip's entry type is awkward to name,
  // and inference gives the right one.
  const entry = zip.getEntry('showroom.db');
  if (!entry) {
    throw new Error(`${basename(snapshotFile)} is not a usable backup`);
  }

  // Keep what is about to be replaced, so a restore chosen by mistake is
  // itself reversible.
  const safetySnapshot = join(
    destination,
    'db',
    `showroom-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}-before-restore.zip`,
  );
  mkdirSync(join(destination, 'db'), { recursive: true });

  if (existsSync(paths.dbFile)) {
    const safety = new AdmZip();
    safety.addLocalFile(paths.dbFile);
    safety.writeZip(safetySnapshot);
  }

  mkdirSync(paths.dataDir, { recursive: true });
  const staged = `${paths.dbFile}.restoring`;
  zip.extractEntryTo(entry, paths.dataDir, false, true, false, basename(staged));
  renameSync(join(paths.dataDir, basename(staged)), paths.dbFile);

  // A restored database may reference images this machine has never held.
  mkdirSync(paths.imagesDir, { recursive: true });
  const backedUpImages = join(destination, 'images');
  let imagesRestored = 0;

  if (existsSync(backedUpImages)) {
    for (const name of readdirSync(backedUpImages)) {
      const to = join(paths.imagesDir, name);
      if (existsSync(to)) continue;
      copyFileSync(join(backedUpImages, name), to);
      imagesRestored += 1;
    }
  }

  return { restoredFrom: snapshotFile, safetySnapshot, imagesRestored };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/backup`
Expected: PASS — 25 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/backup/restore.ts src/main/backup/restore.test.ts
git commit -m "feat: restore a snapshot, keeping the replaced database recoverable"
```

---

## Task 3: Backup service, automatic backup on close, and the Settings panel

**Files:**
- Create: `src/main/services/backup.ts`
- Modify: `src/main/index.ts`, `src/main/ipc/schemas.ts`, `src/main/ipc/index.ts`, `src/main/preload.ts`, `src/renderer/ipc.ts`, `src/renderer/testing/mockApi.ts`, `src/renderer/screens/Settings.tsx`
- Test: `src/main/services/backup.test.ts`, `src/renderer/screens/Settings.test.tsx` (extend)

**Interfaces:**
- Consumes: `backup/snapshot`, `backup/restore`; `getSetting`, `setSetting` from `repositories/settings`.
- Produces, from `src/main/services/backup.ts`:

```ts
interface BackupStatus { folder: string; lastBackupAt: IsoTimestamp | null;
  daysSinceLastBackup: number | null; isStale: boolean; retention: number;
  snapshots: SnapshotInfo[] }
runBackup(db: Db, paths: AppPaths, now: IsoTimestamp): Promise<SnapshotResult>
getBackupStatus(db: Db, now: IsoTimestamp): BackupStatus
performRestore(paths: AppPaths, db: Db, snapshotFile: string): RestoreResult
```

New settings keys: `backup_folder` and `backup_retention` already exist from Phase 1's defaults; this task adds `last_backup_at`.

`isStale` is true when the last backup is more than seven days old, or when none has ever run. It is the only signal available — the app can confirm it wrote the file, never that Google uploaded it.

- [ ] **Step 1: Write the failing service test**

Create `src/main/services/backup.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings, setSetting, getSetting } from '../repositories/settings';
import { insertPerson } from '../repositories/people';
import { appPaths, type AppPaths } from '../paths';
import { runBackup, getBackupStatus, performRestore } from './backup';

let root: string;
let paths: AppPaths;
let destination: string;
let db: Db;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'showroom-backupsvc-'));
  paths = appPaths(root);
  destination = join(root, 'drive');

  mkdirSync(paths.dataDir, { recursive: true });
  mkdirSync(destination, { recursive: true });

  db = openDatabase(paths.dbFile);
  runMigrations(db);
  seedDefaultSettings(db);
  setSetting(db, 'backup_folder', destination);
});

afterEach(() => {
  try {
    db.close();
  } catch {
    // already closed by a restore test
  }
  rmSync(root, { recursive: true, force: true });
});

describe('runBackup', () => {
  it('writes a snapshot into the configured folder', async () => {
    const result = await runBackup(db, paths, '2026-08-22T18:40:12.000Z');
    expect(existsSync(result.file)).toBe(true);
  });

  it('records when it last ran', async () => {
    await runBackup(db, paths, '2026-08-22T18:40:12.000Z');
    expect(getSetting(db, 'last_backup_at')).toBe('2026-08-22T18:40:12.000Z');
  });

  it('refuses when no folder has been chosen', async () => {
    setSetting(db, 'backup_folder', '');
    await expect(runBackup(db, paths, '2026-08-22T18:40:12.000Z')).rejects.toThrow(
      'Choose a backup folder in Settings first',
    );
  });

  it('prunes down to the retention limit', async () => {
    setSetting(db, 'backup_retention', '2');

    for (const day of ['21', '22', '23', '24']) {
      await runBackup(db, paths, `2026-08-${day}T10:00:00.000Z`);
    }

    expect(getBackupStatus(db, '2026-08-24T10:00:00.000Z').snapshots).toHaveLength(2);
  });
});

describe('getBackupStatus', () => {
  it('reports never backed up on a fresh install', () => {
    const status = getBackupStatus(db, '2026-08-22T18:40:12.000Z');

    expect(status.lastBackupAt).toBeNull();
    expect(status.daysSinceLastBackup).toBeNull();
    expect(status.isStale).toBe(true);
  });

  it('reports a fresh backup as not stale', async () => {
    await runBackup(db, paths, '2026-08-22T18:40:12.000Z');
    const status = getBackupStatus(db, '2026-08-23T09:00:00.000Z');

    expect(status.daysSinceLastBackup).toBe(0);
    expect(status.isStale).toBe(false);
  });

  it('reports a backup older than a week as stale', async () => {
    await runBackup(db, paths, '2026-08-22T18:40:12.000Z');
    const status = getBackupStatus(db, '2026-08-30T18:40:12.000Z');

    expect(status.daysSinceLastBackup).toBe(8);
    expect(status.isStale).toBe(true);
  });

  it('is not stale on exactly the seventh day', async () => {
    await runBackup(db, paths, '2026-08-22T18:40:12.000Z');
    expect(getBackupStatus(db, '2026-08-29T18:40:12.000Z').isStale).toBe(false);
  });

  it('lists the snapshots available to restore from', async () => {
    await runBackup(db, paths, '2026-08-22T10:00:00.000Z');
    await runBackup(db, paths, '2026-08-23T10:00:00.000Z');

    const status = getBackupStatus(db, '2026-08-23T10:00:00.000Z');
    expect(status.snapshots).toHaveLength(2);
    expect(status.snapshots[0].takenAt).toBe('2026-08-23T10:00:00.000Z');
  });

  it('carries the folder and retention through', () => {
    const status = getBackupStatus(db, '2026-08-22T18:40:12.000Z');
    expect(status.folder).toBe(destination);
    expect(status.retention).toBe(60);
  });
});

describe('performRestore', () => {
  it('closes the database, restores, and reports what happened', async () => {
    insertPerson(db, { name: 'Was Here' }, '2026-08-22T10:00:00.000Z');
    const snapshot = await runBackup(db, paths, '2026-08-22T10:00:00.000Z');
    insertPerson(db, { name: 'Added Later' }, '2026-08-23T10:00:00.000Z');

    const result = performRestore(paths, db, snapshot.file);
    expect(result.restoredFrom).toBe(snapshot.file);

    const restored = openDatabase(paths.dbFile);
    const names = restored
      .prepare('SELECT name FROM people ORDER BY id')
      .all()
      .map((r: { name: string }) => r.name);
    restored.close();

    expect(names).toEqual(['Was Here']);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/services/backup.test.ts`
Expected: FAIL — cannot resolve `./backup`.

- [ ] **Step 3: Write the service**

Create `src/main/services/backup.ts`:

```ts
import type { Db } from '../db/connection';
import type { AppPaths } from '../paths';
import type { IsoTimestamp } from '../domain/types';
import { getSetting, setSetting } from '../repositories/settings';
import {
  createSnapshot,
  listSnapshots,
  pruneSnapshots,
  type SnapshotInfo,
  type SnapshotResult,
} from '../backup/snapshot';
import { restoreSnapshot, type RestoreResult } from '../backup/restore';

const STALE_AFTER_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface BackupStatus {
  folder: string;
  lastBackupAt: IsoTimestamp | null;
  daysSinceLastBackup: number | null;
  isStale: boolean;
  retention: number;
  snapshots: SnapshotInfo[];
}

function requireFolder(db: Db): string {
  const folder = getSetting(db, 'backup_folder');
  if (!folder) {
    throw new Error('Choose a backup folder in Settings first');
  }
  return folder;
}

function lastBackupAt(db: Db): IsoTimestamp | null {
  try {
    return getSetting(db, 'last_backup_at') || null;
  } catch {
    // The key is only written after the first backup.
    return null;
  }
}

export async function runBackup(
  db: Db,
  paths: AppPaths,
  now: IsoTimestamp,
): Promise<SnapshotResult> {
  const folder = requireFolder(db);
  const result = await createSnapshot(db, paths, folder, now);

  pruneSnapshots(folder, Number(getSetting(db, 'backup_retention')));
  setSetting(db, 'last_backup_at', now);

  return result;
}

/**
 * The app can confirm it wrote the file. It cannot confirm Google uploaded it,
 * so the staleness warning is the only signal available.
 */
export function getBackupStatus(db: Db, now: IsoTimestamp): BackupStatus {
  const folder = getSetting(db, 'backup_folder');
  const last = lastBackupAt(db);

  const days =
    last === null
      ? null
      : Math.floor((Date.parse(now) - Date.parse(last)) / MS_PER_DAY);

  return {
    folder,
    lastBackupAt: last,
    daysSinceLastBackup: days,
    isStale: days === null || days > STALE_AFTER_DAYS,
    retention: Number(getSetting(db, 'backup_retention')),
    snapshots: folder ? listSnapshots(folder) : [],
  };
}

/** Closes the database before swapping the file. The caller then restarts. */
export function performRestore(
  paths: AppPaths,
  db: Db,
  snapshotFile: string,
): RestoreResult {
  const folder = requireFolder(db);
  db.close();
  return restoreSnapshot(paths, folder, snapshotFile);
}
```

- [ ] **Step 4: Back up automatically when the app closes**

In `src/main/index.ts`, replace the `window-all-closed` handler:

```ts
app.on('window-all-closed', () => {
  db?.close();
  app.quit();
});
```

with:

```ts
app.on('window-all-closed', async () => {
  // A safety net for the days nobody presses the Backup button.
  try {
    if (db && getSetting(db, 'backup_folder')) {
      await runBackup(db, appPaths(app.getPath('userData')), new Date().toISOString());
    }
  } catch (err) {
    logger?.error('backup on close failed', err);
  }

  db?.close();
  app.quit();
});
```

and add the imports:

```ts
import { getSetting } from './repositories/settings';
import { runBackup } from './services/backup';
```

- [ ] **Step 5: Register the channels**

In `src/main/ipc/schemas.ts`, append:

```ts
export const restoreSchema = z.object({ snapshotFile: z.string().min(1) });
export const emptySchema = z.object({}).passthrough();
```

In `src/main/ipc/index.ts`, add the imports:

```ts
import { runBackup, getBackupStatus, performRestore } from '../services/backup';
import { app } from 'electron';
```

and the handlers:

```ts
  handle('backup:run', schemas.emptySchema, () =>
    runBackup(db, paths, new Date().toISOString()),
  );

  handle('backup:status', schemas.emptySchema, () =>
    getBackupStatus(db, new Date().toISOString()),
  );

  handle('backup:restore', schemas.restoreSchema, ({ snapshotFile }) => {
    const result = performRestore(paths, db, snapshotFile);
    // The database handle is gone; the app must come back up on the new file.
    app.relaunch();
    app.exit(0);
    return result;
  });
```

In `src/main/preload.ts`, add to the `api` object:

```ts
  runBackup: () => ipcRenderer.invoke('backup:run', {}),
  backupStatus: () => ipcRenderer.invoke('backup:status', {}),
  restoreBackup: (payload: unknown) => ipcRenderer.invoke('backup:restore', payload),
```

In `src/renderer/ipc.ts`, add the import and methods:

```ts
import type { BackupStatus } from '../main/services/backup';
import type { SnapshotResult } from '../main/backup/snapshot';
```

```ts
  runBackup(): Promise<SnapshotResult>;
  backupStatus(): Promise<BackupStatus>;
  restoreBackup(payload: { snapshotFile: string }): Promise<{ restoredFrom: string }>;
```

In `src/renderer/testing/mockApi.ts`, add to the defaults:

```ts
    runBackup: vi.fn().mockResolvedValue({
      file: 'C:/Drive/db/showroom-2026-08-22T18-40-12.zip',
      name: 'showroom-2026-08-22T18-40-12.zip',
      takenAt: '2026-08-22T18:40:12.000Z',
      bytes: 3_100_000,
      imagesCopied: 0,
    }),
    backupStatus: vi.fn().mockResolvedValue({
      folder: '', lastBackupAt: null, daysSinceLastBackup: null,
      isStale: true, retention: 60, snapshots: [],
    }),
    restoreBackup: vi.fn().mockResolvedValue({ restoredFrom: '' }),
```

- [ ] **Step 6: Write the failing Settings test**

Append to `src/renderer/screens/Settings.test.tsx`:

```tsx
const backedUp = {
  folder: 'C:\\Users\\Showroom\\My Drive\\ShowroomBackup',
  lastBackupAt: '2026-08-22T18:40:12.000Z',
  daysSinceLastBackup: 0,
  isStale: false,
  retention: 60,
  snapshots: [
    {
      file: 'C:\\Drive\\db\\showroom-2026-08-22T18-40-12.zip',
      name: 'showroom-2026-08-22T18-40-12.zip',
      takenAt: '2026-08-22T18:40:12.000Z',
      bytes: 3_100_000,
    },
  ],
};

describe('Settings backup panel', () => {
  it('shows the configured backup folder', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
    });
    render(<Settings />);

    expect(await screen.findByLabelText('Backup Folder')).toHaveValue(backedUp.folder);
  });

  it('shows when the last backup ran', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
    });
    render(<Settings />);

    expect(await screen.findByText(/Last backup/)).toBeInTheDocument();
  });

  it('warns when no backup has ever run', async () => {
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings) });
    render(<Settings />);

    expect(await screen.findByText(/No backup has been taken/)).toBeInTheDocument();
  });

  it('warns when the last backup is stale', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue({
        ...backedUp, daysSinceLastBackup: 12, isStale: true,
      }),
    });
    render(<Settings />);

    expect(await screen.findByText(/12 days ago/)).toBeInTheDocument();
  });

  it('runs a backup on demand and reports what it wrote', async () => {
    const runBackup = vi.fn().mockResolvedValue({
      file: 'C:\\Drive\\db\\showroom-2026-08-23T10-00-00.zip',
      name: 'showroom-2026-08-23T10-00-00.zip',
      takenAt: '2026-08-23T10:00:00.000Z',
      bytes: 3_100_000,
      imagesCopied: 2,
    });
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
      runBackup,
    });
    render(<Settings />);

    await userEvent.click(await screen.findByRole('button', { name: 'Back Up Now' }));

    await waitFor(() => expect(runBackup).toHaveBeenCalled());
    expect(await screen.findByText(/showroom-2026-08-23T10-00-00.zip/)).toBeInTheDocument();
    expect(screen.getByText(/2 new images/)).toBeInTheDocument();
  });

  it('reports a backup failure plainly', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      runBackup: vi.fn().mockRejectedValue(new Error('Choose a backup folder in Settings first')),
    });
    render(<Settings />);

    await userEvent.click(await screen.findByRole('button', { name: 'Back Up Now' }));

    expect(await screen.findByText(/Choose a backup folder/)).toBeInTheDocument();
  });

  it('lists snapshots available to restore', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
    });
    render(<Settings />);

    expect(await screen.findByText('showroom-2026-08-22T18-40-12.zip')).toBeInTheDocument();
  });

  it('warns before restoring', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
    });
    render(<Settings />);

    await userEvent.click(await screen.findByRole('button', { name: 'Restore' }));

    expect(screen.getByText(/replace all current data/)).toBeInTheDocument();
  });

  it('restores only after the warning is confirmed', async () => {
    const restoreBackup = vi.fn().mockResolvedValue({ restoredFrom: 'x' });
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
      restoreBackup,
    });
    render(<Settings />);

    await userEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    expect(restoreBackup).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Yes, Restore and Restart' }));

    await waitFor(() => {
      expect(restoreBackup).toHaveBeenCalledWith({
        snapshotFile: backedUp.snapshots[0].file,
      });
    });
  });
});
```

- [ ] **Step 7: Add the backup panel to Settings**

In `src/renderer/screens/Settings.tsx`, add the imports and state:

```tsx
import { Money } from '../components/Money';
import type { BackupStatus } from '../../main/services/backup';
```

```tsx
  const [backup, setBackup] = useState<BackupStatus | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);
```

Extend the load effect:

```tsx
  useEffect(() => {
    void api.getSettings().then(setValues);
    void api.backupStatus().then(setBackup);
  }, []);
```

Add `backup_folder` and `backup_retention` to the `EDITABLE` list:

```tsx
const EDITABLE = [
  { key: 'showroom_name', label: 'Showroom Name' },
  { key: 'showroom_address', label: 'Showroom Address' },
  { key: 'showroom_phone', label: 'Showroom Phone' },
  { key: 'receipt_prefix', label: 'Receipt Prefix' },
  { key: 'defaulter_threshold', label: 'Defaulter Threshold' },
  { key: 'backup_folder', label: 'Backup Folder' },
  { key: 'backup_retention', label: 'Backups To Keep' },
] as const;
```

Add the handlers:

```tsx
  async function backUpNow(): Promise<void> {
    setBackupError(null);
    setBackupMessage(null);
    try {
      const result = await api.runBackup();
      setBackupMessage(
        `Wrote ${result.name} (${Math.round(result.bytes / 1024)} KB)` +
          (result.imagesCopied > 0 ? ` and ${result.imagesCopied} new images.` : '.'),
      );
      setBackup(await api.backupStatus());
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : String(err));
    }
  }
```

Add the panel after the settings panel:

```tsx
      <div className="panel">
        <h3>Backup</h3>

        {backup?.lastBackupAt ? (
          <p className={backup.isStale ? 'error' : 'field-hint'}>
            Last backup {backup.lastBackupAt.slice(0, 10)}
            {backup.daysSinceLastBackup !== null &&
              backup.daysSinceLastBackup > 0 &&
              ` — ${backup.daysSinceLastBackup} days ago`}
          </p>
        ) : (
          <p className="error">
            No backup has been taken yet. Do not enter real showroom records until one has.
          </p>
        )}

        <p className="field-hint">
          Point the backup folder at your Google Drive for Desktop folder. This app writes the
          file; Google uploads it. The app can confirm it wrote the backup, but not that Google
          uploaded it.
        </p>

        <button className="primary" onClick={() => void backUpNow()}>Back Up Now</button>
        {backupMessage && <p className="field-hint">{backupMessage}</p>}
        {backupError && <p className="error">{backupError}</p>}
      </div>

      <div className="panel">
        <h3>Restore</h3>
        <table>
          <thead>
            <tr><th>Backup</th><th className="num">Size</th><th /></tr>
          </thead>
          <tbody>
            {(backup?.snapshots ?? []).map((snapshot) => (
              <tr key={snapshot.file}>
                <td>{snapshot.name}</td>
                <td className="num">{Math.round(snapshot.bytes / 1024)} KB</td>
                <td>
                  <button onClick={() => setConfirmRestore(snapshot.file)}>Restore</button>
                </td>
              </tr>
            ))}
            {(backup?.snapshots ?? []).length === 0 && (
              <tr><td colSpan={3} className="empty">No backups available.</td></tr>
            )}
          </tbody>
        </table>

        {confirmRestore && (
          <>
            <p className="error">
              This will replace all current data with the contents of that backup and restart the
              app. The data being replaced is saved to a new backup first, so this can be undone.
            </p>
            <button
              className="primary"
              onClick={() => void api.restoreBackup({ snapshotFile: confirmRestore })}
            >
              Yes, Restore and Restart
            </button>
            <button onClick={() => setConfirmRestore(null)}>Cancel</button>
          </>
        )}
      </div>
```

- [ ] **Step 8: Run the tests to verify they pass**

Run: `npx vitest run`
Expected: PASS — every earlier test plus 12 backup service tests and 9 Settings tests.

- [ ] **Step 9: Commit**

```bash
git add src/main/services/backup.ts src/main/services/backup.test.ts src/main/index.ts src/main/ipc src/main/preload.ts src/renderer/ipc.ts src/renderer/testing/mockApi.ts src/renderer/screens/Settings.tsx src/renderer/screens/Settings.test.tsx
git commit -m "feat: backup service, automatic backup on close, restore from Settings"
```

---

## Task 4: CSV parsing

**Files:**
- Create: `src/main/domain/csv.ts`
- Test: `src/main/domain/csv.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces, from `src/main/domain/csv.ts`:

```ts
interface CsvTable { headers: string[]; rows: Record<string, string>[] }
parseCsv(text: string): CsvTable
requireColumns(table: CsvTable, required: string[]): void
```

A showroom's spreadsheet export will have a byte-order mark, Windows line endings, quoted fields containing commas, and trailing blank lines. All four are handled.

- [ ] **Step 1: Write the failing test**

Create `src/main/domain/csv.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { parseCsv, requireColumns } from './csv';

describe('parseCsv', () => {
  it('reads headers and rows', () => {
    const table = parseCsv('name,cnic\nAli Raza,61101-1234567-1');

    expect(table.headers).toEqual(['name', 'cnic']);
    expect(table.rows).toEqual([{ name: 'Ali Raza', cnic: '61101-1234567-1' }]);
  });

  it('handles Windows line endings', () => {
    expect(parseCsv('name\r\nAli Raza\r\n').rows).toEqual([{ name: 'Ali Raza' }]);
  });

  it('strips a byte-order mark left by Excel', () => {
    expect(parseCsv('\uFEFFname\nAli Raza').headers).toEqual(['name']);
  });

  it('trims whitespace around headers and values', () => {
    const table = parseCsv(' name , cnic \n Ali Raza , 61101 ');
    expect(table.rows).toEqual([{ name: 'Ali Raza', cnic: '61101' }]);
  });

  it('keeps commas inside quoted fields', () => {
    const table = parseCsv('name,address\nAli Raza,"Charsadda Road, Peshawar"');
    expect(table.rows[0].address).toBe('Charsadda Road, Peshawar');
  });

  it('handles an escaped quote inside a quoted field', () => {
    const table = parseCsv('name\n"Ali ""Raza"" Khan"');
    expect(table.rows[0].name).toBe('Ali "Raza" Khan');
  });

  it('keeps a newline inside a quoted field', () => {
    const table = parseCsv('name,address\nAli,"Line one\nLine two"');
    expect(table.rows[0].address).toBe('Line one\nLine two');
  });

  it('ignores trailing blank lines', () => {
    expect(parseCsv('name\nAli Raza\n\n\n').rows).toHaveLength(1);
  });

  it('fills missing trailing columns with empty strings', () => {
    const table = parseCsv('name,cnic,phone\nAli Raza,61101');
    expect(table.rows[0]).toEqual({ name: 'Ali Raza', cnic: '61101', phone: '' });
  });

  it('rejects a row with more columns than headers', () => {
    expect(() => parseCsv('name\nAli,Extra')).toThrow('Row 2 has 2 values but there are 1 columns');
  });

  it('rejects an empty file', () => {
    expect(() => parseCsv('')).toThrow('The file is empty');
  });

  it('rejects a file with headers but no rows', () => {
    expect(() => parseCsv('name,cnic\n')).toThrow('The file has no rows');
  });

  it('rejects a duplicate header', () => {
    expect(() => parseCsv('name,name\nAli,Raza')).toThrow('Duplicate column "name"');
  });
});

describe('requireColumns', () => {
  it('accepts a table with every required column', () => {
    const table = parseCsv('name,cnic\nAli,61101');
    expect(() => requireColumns(table, ['name', 'cnic'])).not.toThrow();
  });

  it('names every missing column at once', () => {
    const table = parseCsv('name\nAli');
    expect(() => requireColumns(table, ['name', 'cnic', 'phone'])).toThrow(
      'Missing columns: cnic, phone',
    );
  });

  it('does not mind extra columns', () => {
    const table = parseCsv('name,cnic,notes\nAli,61101,vip');
    expect(() => requireColumns(table, ['name'])).not.toThrow();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/domain/csv.test.ts`
Expected: FAIL — cannot resolve `./csv`.

- [ ] **Step 3: Write the parser**

Create `src/main/domain/csv.ts`:

```ts
export interface CsvTable {
  headers: string[];
  rows: Record<string, string>[];
}

/**
 * A character-by-character scan rather than a split, because a showroom's
 * spreadsheet export will contain quoted addresses with commas in them.
 */
function splitFields(text: string): string[][] {
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      record.push(field);
      field = '';
    } else if (char === '\n') {
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }

  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  return records;
}

export function parseCsv(text: string): CsvTable {
  const withoutBom = text.replace(/^\uFEFF/, '');
  if (withoutBom.trim() === '') {
    throw new Error('The file is empty');
  }

  const records = splitFields(withoutBom).filter(
    (record) => !(record.length === 1 && record[0].trim() === ''),
  );

  const headers = records[0].map((header) => header.trim());

  const seen = new Set<string>();
  for (const header of headers) {
    if (seen.has(header)) {
      throw new Error(`Duplicate column "${header}"`);
    }
    seen.add(header);
  }

  if (records.length < 2) {
    throw new Error('The file has no rows');
  }

  const rows = records.slice(1).map((values, index) => {
    if (values.length > headers.length) {
      throw new Error(
        `Row ${index + 2} has ${values.length} values but there are ${headers.length} columns`,
      );
    }

    const row: Record<string, string> = {};
    headers.forEach((header, column) => {
      row[header] = (values[column] ?? '').trim();
    });
    return row;
  });

  return { headers, rows };
}

export function requireColumns(table: CsvTable, required: string[]): void {
  const missing = required.filter((column) => !table.headers.includes(column));
  if (missing.length > 0) {
    throw new Error(`Missing columns: ${missing.join(', ')}`);
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/domain/csv.test.ts`
Expected: PASS — 16 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/domain/csv.ts src/main/domain/csv.test.ts
git commit -m "feat: CSV parser handling BOM, CRLF, quoted fields and blank lines"
```

---

## Task 5: Importing motorcycles and people

**Files:**
- Create: `src/main/services/import.ts`
- Test: `src/main/services/import.test.ts`

**Interfaces:**
- Consumes: `parseCsv`, `requireColumns` from `domain/csv`; `addMotorcycleBatch`, `createPerson`.
- Produces, from `src/main/services/import.ts`:

```ts
interface ImportReport { imported: number; skipped: number }
importMotorcyclesCsv(db: Db, text: string, now: IsoTimestamp): ImportReport
importPeopleCsv(db: Db, text: string, now: IsoTimestamp): ImportReport
```

Motorcycle columns: `company, model, colour, engine_no, chassis_no, cost_price, sale_price, acquired_on, chit_status`.
People columns: `name, cnic, phone, address, notes`.

Both run inside one transaction. A file with any invalid row is rejected in full (spec section 6.2) — a half-applied import of a paper ledger is worse than none.

- [ ] **Step 1: Write the failing test**

Create `src/main/services/import.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { listMotorcycles } from '../repositories/motorcycles';
import { searchIndex } from '../repositories/searchIndex';
import { importMotorcyclesCsv, importPeopleCsv } from './import';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);
});

describe('importMotorcyclesCsv', () => {
  const header =
    'company,model,colour,engine_no,chassis_no,cost_price,sale_price,acquired_on,chit_status';

  it('imports each row as a motorcycle', () => {
    const report = importMotorcyclesCsv(
      db,
      `${header}
Honda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,pending
Honda,CD70,Black,ENG-2,CHS-2,150000,185000,2026-08-01,received`,
      NOW,
    );

    expect(report.imported).toBe(2);
    expect(listMotorcycles(db)).toHaveLength(2);
  });

  it('reads prices as whole rupees', () => {
    importMotorcyclesCsv(
      db,
      `${header}\nHonda,CD70,Red,ENG-1,CHS-1,"150,000","185,000",2026-08-01,pending`,
      NOW,
    );

    const [bike] = listMotorcycles(db);
    expect(bike.costPrice).toBe(150000);
    expect(bike.salePrice).toBe(185000);
  });

  it('honours the chit status column', () => {
    importMotorcyclesCsv(
      db,
      `${header}\nHonda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,received`,
      NOW,
    );

    expect(listMotorcycles(db)[0].chitStatus).toBe('received');
  });

  it('makes imported bikes findable', () => {
    importMotorcyclesCsv(
      db,
      `${header}\nHonda,CD70,Red,ENG-9981,CHS-4471,150000,185000,2026-08-01,pending`,
      NOW,
    );

    expect(searchIndex(db, 'ENG-9981')).toHaveLength(1);
    expect(searchIndex(db, 'CHS-4471')).toHaveLength(1);
  });

  it('rejects the whole file when one engine number is duplicated inside it', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}
Honda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,pending
Honda,CD70,Red,ENG-1,CHS-2,150000,185000,2026-08-01,pending`,
        NOW,
      ),
    ).toThrow(/UNIQUE constraint failed/);

    expect(listMotorcycles(db)).toHaveLength(0);
  });

  it('rejects the whole file when a price is not a number', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}
Honda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,pending
Honda,CD70,Red,ENG-2,CHS-2,abc,185000,2026-08-01,pending`,
        NOW,
      ),
    ).toThrow('Row 3: cost_price "abc" is not a number');

    expect(listMotorcycles(db)).toHaveLength(0);
  });

  it('rejects a malformed acquired date', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}\nHonda,CD70,Red,ENG-1,CHS-1,150000,185000,01/08/2026,pending`,
        NOW,
      ),
    ).toThrow('Row 2: acquired_on "01/08/2026" is not a YYYY-MM-DD date');
  });

  it('rejects a chit status outside the two allowed values', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}\nHonda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,maybe`,
        NOW,
      ),
    ).toThrow('Row 2: chit_status must be pending or received');
  });

  it('rejects a file missing a required column', () => {
    expect(() =>
      importMotorcyclesCsv(db, 'company,model\nHonda,CD70', NOW),
    ).toThrow(/Missing columns/);
  });

  it('rejects a blank engine number', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}\nHonda,CD70,Red,,CHS-1,150000,185000,2026-08-01,pending`,
        NOW,
      ),
    ).toThrow('Row 2: engine_no is required');
  });
});

describe('importPeopleCsv', () => {
  const header = 'name,cnic,phone,address,notes';

  it('imports each row as a person', () => {
    const report = importPeopleCsv(
      db,
      `${header}
Ali Raza,61101-1234567-1,0300-1234567,Charsadda Road,
Guarantor Sahib,61101-7654321-1,,,old customer`,
      NOW,
    );

    expect(report.imported).toBe(2);
    expect(searchIndex(db, 'Ali Raza')).toHaveLength(1);
  });

  it('makes people findable by CNIC without dashes', () => {
    importPeopleCsv(db, `${header}\nAli Raza,61101-1234567-1,,,`, NOW);
    expect(searchIndex(db, '6110112345671')).toHaveLength(1);
  });

  it('accepts a person with only a name', () => {
    expect(importPeopleCsv(db, `${header}\nJust A Name,,,,`, NOW).imported).toBe(1);
  });

  it('rejects a blank name', () => {
    expect(() => importPeopleCsv(db, `${header}\n,61101-1234567-1,,,`, NOW)).toThrow(
      'Row 2: name is required',
    );
  });

  it('rejects the whole file when one row is bad', () => {
    expect(() =>
      importPeopleCsv(db, `${header}\nAli Raza,61101,,,\n,61101,,,`, NOW),
    ).toThrow('Row 3: name is required');

    expect(searchIndex(db, 'Ali Raza')).toEqual([]);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/services/import.test.ts`
Expected: FAIL — cannot resolve `./import`.

- [ ] **Step 3: Write the import service**

Create `src/main/services/import.ts`:

```ts
import type { Db } from '../db/connection';
import type { ChitStatus, IsoDate, IsoTimestamp } from '../domain/types';
import { parseCsv, requireColumns, type CsvTable } from '../domain/csv';
import { insertMotorcycle, setChitStatus } from '../repositories/motorcycles';
import { indexEntity } from '../repositories/searchIndex';
import { insertPerson } from '../repositories/people';

export interface ImportReport {
  imported: number;
  skipped: number;
}

/** Row numbers are 1-based including the header, matching what a spreadsheet shows. */
function rowNumber(index: number): number {
  return index + 2;
}

function requiredText(row: Record<string, string>, column: string, index: number): string {
  const value = row[column];
  if (!value) {
    throw new Error(`Row ${rowNumber(index)}: ${column} is required`);
  }
  return value;
}

function rupees(row: Record<string, string>, column: string, index: number): number {
  const raw = (row[column] ?? '').replace(/,/g, '');
  const value = Number(raw);

  if (raw === '' || Number.isNaN(value)) {
    throw new Error(`Row ${rowNumber(index)}: ${column} "${row[column]}" is not a number`);
  }
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(
      `Row ${rowNumber(index)}: ${column} must be a whole number of rupees, not "${row[column]}"`,
    );
  }
  return value;
}

function isoDate(row: Record<string, string>, column: string, index: number): IsoDate {
  const value = row[column];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(
      `Row ${rowNumber(index)}: ${column} "${value}" is not a YYYY-MM-DD date`,
    );
  }
  return value;
}

function chitStatus(row: Record<string, string>, index: number): ChitStatus {
  const value = row.chit_status || 'pending';
  if (value !== 'pending' && value !== 'received') {
    throw new Error(`Row ${rowNumber(index)}: chit_status must be pending or received`);
  }
  return value;
}

function table(text: string, required: string[]): CsvTable {
  const parsed = parseCsv(text);
  requireColumns(parsed, required);
  return parsed;
}

/**
 * One transaction for the whole file. A paper ledger applied halfway is worse
 * than one not applied at all, so any bad row rejects everything.
 */
export function importMotorcyclesCsv(
  db: Db,
  text: string,
  now: IsoTimestamp,
): ImportReport {
  const parsed = table(text, [
    'company', 'model', 'engine_no', 'chassis_no',
    'cost_price', 'sale_price', 'acquired_on',
  ]);

  return db.transaction(() => {
    let imported = 0;

    parsed.rows.forEach((row, index) => {
      const engineNo = requiredText(row, 'engine_no', index);
      const chassisNo = requiredText(row, 'chassis_no', index);
      const company = requiredText(row, 'company', index);
      const model = requiredText(row, 'model', index);

      const id = insertMotorcycle(
        db,
        {
          company,
          model,
          colour: row.colour || null,
          engineNo,
          chassisNo,
          costPrice: rupees(row, 'cost_price', index),
          salePrice: rupees(row, 'sale_price', index),
          acquiredOn: isoDate(row, 'acquired_on', index),
        },
        now,
      );

      const chit = chitStatus(row, index);
      if (chit === 'received') {
        setChitStatus(db, id, chit);
      }

      indexEntity(db, {
        entity: 'motorcycle',
        entityId: id,
        saleId: null,
        label: `${company} ${model} — ${engineNo}`,
        terms: [engineNo, chassisNo, `${company} ${model}`],
      });

      imported += 1;
    });

    return { imported, skipped: 0 };
  })();
}

export function importPeopleCsv(db: Db, text: string, now: IsoTimestamp): ImportReport {
  const parsed = table(text, ['name']);

  return db.transaction(() => {
    let imported = 0;

    parsed.rows.forEach((row, index) => {
      const name = requiredText(row, 'name', index);

      const id = insertPerson(
        db,
        {
          name,
          cnic: row.cnic || null,
          phone: row.phone || null,
          address: row.address || null,
          notes: row.notes || null,
        },
        now,
      );

      indexEntity(db, {
        entity: 'person',
        entityId: id,
        saleId: null,
        label: name,
        terms: [name, row.cnic, row.phone],
      });

      imported += 1;
    });

    return { imported, skipped: 0 };
  })();
}

export { rowNumber, requiredText, rupees, isoDate, table };
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/services/import.test.ts`
Expected: PASS — 15 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/import.ts src/main/services/import.test.ts
git commit -m "feat: all-or-nothing CSV import for motorcycles and people"
```

---

## Task 6: Importing mid-contract sales

**Files:**
- Modify: `src/main/services/import.ts`
- Test: `src/main/services/import.test.ts` (extend)

**Interfaces:**
- Consumes: `createSale` from `services/sales`; `insertPayment`, `insertAllocations` from `repositories/payments`; `allocatePayment` from `domain/allocation`.
- Produces:

```ts
importSalesCsv(db: Db, text: string, now: IsoTimestamp): ImportReport
```

Columns: `khata_number, type, engine_no, customer_cnic, guarantor_cnic, sale_price, advance_amount, opening_baqaya, sale_date, due_day, first_due_date, installment_amount, already_paid`.

`already_paid` is the running total from the paper ledger. When present and non-zero, the importer creates one payment of `kind = 'opening_balance'` dated the sale date and allocates it oldest-first, reproducing the customer's real position. That payment is excluded from every income figure (spec section 4.6), so importing does not inflate the first day's takings.

- [ ] **Step 1: Write the failing test**

Append to `src/main/services/import.test.ts`:

```ts
import { getAccount } from './payments';
import { getDayActivity } from './activity';
import { findSaleByKhata } from '../repositories/sales';
import { importSalesCsv } from './import';

describe('importSalesCsv', () => {
  const salesHeader =
    'khata_number,type,engine_no,customer_cnic,guarantor_cnic,sale_price,advance_amount,' +
    'opening_baqaya,sale_date,due_day,first_due_date,installment_amount,already_paid';

  beforeEach(() => {
    importMotorcyclesCsv(
      db,
      `company,model,colour,engine_no,chassis_no,cost_price,sale_price,acquired_on,chit_status
Honda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,pending
Honda,CD70,Red,ENG-2,CHS-2,150000,185000,2026-08-01,pending`,
      NOW,
    );
    importPeopleCsv(
      db,
      `name,cnic,phone,address,notes
Ali Raza,61101-1234567-1,0300-1234567,,
Guarantor Sahib,61101-7654321-1,,,`,
      NOW,
    );
  });

  it('imports an untouched installment sale', () => {
    const report = importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,61101-7654321-1,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
      NOW,
    );

    expect(report.imported).toBe(1);

    const sale = findSaleByKhata(db, '1042')!;
    const account = getAccount(db, sale.id, '2026-08-06');
    expect(account.installments).toHaveLength(3);
    expect(account.outstanding).toBe(25000);
  });

  it('links the customer and guarantor by CNIC', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,61101-7654321-1,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
      NOW,
    );

    const sale = findSaleByKhata(db, '1042')!;
    const account = getAccount(db, sale.id, '2026-08-06');

    expect(account.customer.name).toBe('Ali Raza');
    expect(account.guarantor!.name).toBe('Guarantor Sahib');
  });

  it('takes the motorcycle out of stock', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
      NOW,
    );

    expect(listMotorcycles(db, { stockStatus: 'available' })).toHaveLength(1);
  });

  it('reproduces a mid-contract position from a running total', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,12000`,
      NOW,
    );

    const sale = findSaleByKhata(db, '1042')!;
    const account = getAccount(db, sale.id, '2026-10-06');

    // 12,000 clears installment 1 and part of 2.
    expect(account.installments[0].status).toBe('paid');
    expect(account.installments[1].allocated).toBe(3500);
    expect(account.outstanding).toBe(13000);
  });

  it('marks the imported money as an opening balance, not income', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,12000`,
      NOW,
    );

    const sale = findSaleByKhata(db, '1042')!;
    const account = getAccount(db, sale.id, '2026-10-06');
    const opening = account.payments.find((p) => p.kind === 'opening_balance')!;

    expect(opening.amount).toBe(12000);
    // It shows in the ledger but must never inflate the day's takings.
    expect(getDayActivity(db, '2026-08-05').total).toBe(0);
  });

  it('creates no opening-balance payment when nothing was paid', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
      NOW,
    );

    const sale = findSaleByKhata(db, '1042')!;
    const account = getAccount(db, sale.id, '2026-08-06');
    expect(account.payments.filter((p) => p.kind === 'opening_balance')).toHaveLength(0);
  });

  it('creates no advance payment either, since that money predates the system', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
      NOW,
    );

    expect(getDayActivity(db, '2026-08-05').advanceTotal).toBe(0);
  });

  it('imports a fully settled sale', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,25000`,
      NOW,
    );

    const sale = findSaleByKhata(db, '1042')!;
    expect(getAccount(db, sale.id, '2026-12-01').isComplete).toBe(true);
  });

  it('imports a cash sale with no schedule', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1099,cash,ENG-2,61101-1234567-1,,185000,185000,0,2026-08-06,,,,0`,
      NOW,
    );

    const sale = findSaleByKhata(db, '1099')!;
    const account = getAccount(db, sale.id, '2026-08-07');

    expect(account.installments).toHaveLength(0);
    expect(account.isComplete).toBe(true);
  });

  it('rejects an unknown engine number', () => {
    expect(() =>
      importSalesCsv(
        db,
        `${salesHeader}
1042,installment,ENG-99,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
        NOW,
      ),
    ).toThrow('Row 2: no motorcycle with engine number "ENG-99"');
  });

  it('rejects an unknown customer CNIC', () => {
    expect(() =>
      importSalesCsv(
        db,
        `${salesHeader}
1042,installment,ENG-1,99999-9999999-9,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
        NOW,
      ),
    ).toThrow('Row 2: no person with CNIC "99999-9999999-9"');
  });

  it('rejects an already_paid larger than the baqaya', () => {
    expect(() =>
      importSalesCsv(
        db,
        `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,30000`,
        NOW,
      ),
    ).toThrow('Row 2: already_paid 30000 is more than the Baqaya Raqam 25000');
  });

  it('rejects an unknown sale type', () => {
    expect(() =>
      importSalesCsv(
        db,
        `${salesHeader}
1042,lease,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
        NOW,
      ),
    ).toThrow('Row 2: type must be cash, installment or muddat');
  });

  it('rejects the whole file when the second row is bad', () => {
    expect(() =>
      importSalesCsv(
        db,
        `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0
1043,installment,ENG-99,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
        NOW,
      ),
    ).toThrow('Row 3: no motorcycle with engine number "ENG-99"');

    expect(findSaleByKhata(db, '1042')).toBeNull();
    expect(listMotorcycles(db, { stockStatus: 'available' })).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/main/services/import.test.ts`
Expected: FAIL — `importSalesCsv` is not exported.

- [ ] **Step 3: Add the sales importer**

Add these imports at the **top** of `src/main/services/import.ts`, beside the existing ones, then append the code below to the end of the file:

```ts
import type { SaleType } from '../domain/types';
import { allocatePayment, type AllocationTarget } from '../domain/allocation';
import { generateScheduleByAmount } from '../domain/schedule';
import { insertSale } from '../repositories/sales';
import { insertInstallments, listInstallmentsBySale } from '../repositories/installments';
import { insertPayment, insertAllocations } from '../repositories/payments';
import { markMotorcycleSold } from '../repositories/motorcycles';
import { findPersonById } from '../repositories/people';
```

Then append this to the end of the file:

```ts
function saleType(row: Record<string, string>, index: number): SaleType {
  const value = row.type;
  if (value !== 'cash' && value !== 'installment' && value !== 'muddat') {
    throw new Error(`Row ${rowNumber(index)}: type must be cash, installment or muddat`);
  }
  return value;
}

function motorcycleByEngine(db: Db, engineNo: string, index: number): number {
  const found = db
    .prepare('SELECT id FROM motorcycles WHERE engine_no = ?')
    .get(engineNo) as { id: number } | undefined;

  if (!found) {
    throw new Error(
      `Row ${rowNumber(index)}: no motorcycle with engine number "${engineNo}"`,
    );
  }
  return found.id;
}

function personByCnic(db: Db, cnic: string, index: number): number {
  const found = db.prepare('SELECT id FROM people WHERE cnic = ?').get(cnic) as
    | { id: number }
    | undefined;

  if (!found) {
    throw new Error(`Row ${rowNumber(index)}: no person with CNIC "${cnic}"`);
  }
  return found.id;
}

/**
 * The hard case from spec section 6.2: a customer already part way through a
 * contract. The schedule is generated from the original terms, then a single
 * `opening_balance` payment reproduces what has already been collected.
 */
export function importSalesCsv(db: Db, text: string, now: IsoTimestamp): ImportReport {
  const parsed = table(text, [
    'khata_number', 'type', 'engine_no', 'customer_cnic',
    'sale_price', 'advance_amount', 'sale_date',
  ]);

  return db.transaction(() => {
    let imported = 0;

    parsed.rows.forEach((row, index) => {
      const type = saleType(row, index);
      const khataNumber = requiredText(row, 'khata_number', index);
      const motorcycleId = motorcycleByEngine(db, requiredText(row, 'engine_no', index), index);
      const customerId = personByCnic(db, requiredText(row, 'customer_cnic', index), index);
      const guarantorId = row.guarantor_cnic
        ? personByCnic(db, row.guarantor_cnic, index)
        : null;

      const salePrice = rupees(row, 'sale_price', index);
      const advanceAmount = rupees(row, 'advance_amount', index);
      const saleDate = isoDate(row, 'sale_date', index);

      const baqaya =
        type === 'cash'
          ? 0
          : row.opening_baqaya
            ? rupees(row, 'opening_baqaya', index)
            : salePrice - advanceAmount;

      const saleId = insertSale(
        db,
        {
          khataNumber,
          type,
          motorcycleId,
          customerId,
          guarantorId,
          salePrice,
          advanceAmount,
          openingBaqaya: baqaya,
          saleDate,
          dueDay: row.due_day ? Number(row.due_day) : null,
        },
        now,
      );

      if (type !== 'cash' && baqaya > 0) {
        const schedule = generateScheduleByAmount(
          baqaya,
          rupees(row, 'installment_amount', index),
          isoDate(row, 'first_due_date', index),
        );
        insertInstallments(db, saleId, schedule);
      }

      markMotorcycleSold(db, motorcycleId);

      // No advance payment row: that money predates the system and is already
      // netted out of the Baqaya Raqam. Recording it would invent income.
      const alreadyPaid = row.already_paid ? rupees(row, 'already_paid', index) : 0;

      if (alreadyPaid > baqaya) {
        throw new Error(
          `Row ${rowNumber(index)}: already_paid ${alreadyPaid} is more than the Baqaya Raqam ${baqaya}`,
        );
      }

      if (alreadyPaid > 0) {
        const targets: AllocationTarget[] = listInstallmentsBySale(db, saleId).map((r) => ({
          installmentId: r.id,
          amount: r.amount,
          alreadyAllocated: 0,
        }));

        const paymentId = insertPayment(db, {
          saleId,
          receiptNo: `IMPORT-${khataNumber}`,
          amount: alreadyPaid,
          paidAt: `${saleDate}T00:00:00.000Z`,
          kind: 'opening_balance',
          method: 'other',
          notes: 'Imported from paper records',
        });

        insertAllocations(db, paymentId, allocatePayment(alreadyPaid, targets));
      }

      const customer = findPersonById(db, customerId);
      indexEntity(db, {
        entity: 'sale',
        entityId: saleId,
        saleId,
        label: `Khata ${khataNumber} — ${customer?.name ?? 'Unknown'}`,
        terms: [khataNumber, customer?.name, row.engine_no],
      });

      imported += 1;
    });

    return { imported, skipped: 0 };
  })();
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/main/services/import.test.ts`
Expected: PASS — 29 tests.

- [ ] **Step 5: Commit**

```bash
git add src/main/services/import.ts src/main/services/import.test.ts
git commit -m "feat: import mid-contract sales, reproducing position via opening balance"
```

---

## Task 7: Import panel in Settings

**Files:**
- Modify: `src/main/ipc/schemas.ts`, `src/main/ipc/index.ts`, `src/main/preload.ts`, `src/renderer/ipc.ts`, `src/renderer/testing/mockApi.ts`, `src/renderer/screens/Settings.tsx`
- Test: `src/renderer/screens/Settings.test.tsx` (extend)

**Interfaces:**
- Consumes: `importMotorcyclesCsv`, `importPeopleCsv`, `importSalesCsv`.
- Produces channel `import:csv` taking `{ kind: 'motorcycles' | 'people' | 'sales'; text: string }`.

The panel states the required order plainly — motorcycles, then people, then sales — because sales reference the other two by engine number and CNIC.

- [ ] **Step 1: Write the failing test**

Append to `src/renderer/screens/Settings.test.tsx`:

```tsx
describe('Settings import panel', () => {
  it('states the order the files must be imported in', async () => {
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings) });
    render(<Settings />);

    expect(await screen.findByText(/motorcycles first, then people, then sales/i)).toBeInTheDocument();
  });

  it('imports a pasted motorcycles file', async () => {
    const importCsv = vi.fn().mockResolvedValue({ imported: 3, skipped: 0 });
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings), importCsv });
    render(<Settings />);

    await userEvent.selectOptions(await screen.findByLabelText('Import Type'), 'motorcycles');
    await userEvent.type(screen.getByLabelText('CSV Contents'), 'company,model');
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));

    await waitFor(() => {
      expect(importCsv).toHaveBeenCalledWith({ kind: 'motorcycles', text: 'company,model' });
    });
  });

  it('reports how many rows were imported', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      importCsv: vi.fn().mockResolvedValue({ imported: 3, skipped: 0 }),
    });
    render(<Settings />);

    await userEvent.type(await screen.findByLabelText('CSV Contents'), 'company,model');
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText(/Imported 3 rows/)).toBeInTheDocument();
  });

  it('shows the failing row when the file is rejected', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      importCsv: vi.fn().mockRejectedValue(new Error('Row 3: no motorcycle with engine number "ENG-99"')),
    });
    render(<Settings />);

    await userEvent.type(await screen.findByLabelText('CSV Contents'), 'bad,data');
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText(/Row 3: no motorcycle/)).toBeInTheDocument();
  });

  it('says plainly that a rejected file changes nothing', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      importCsv: vi.fn().mockRejectedValue(new Error('Row 3: bad')),
    });
    render(<Settings />);

    await userEvent.type(await screen.findByLabelText('CSV Contents'), 'bad,data');
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText(/Nothing was imported/)).toBeInTheDocument();
  });

  it('will not import an empty box', async () => {
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings) });
    render(<Settings />);

    await screen.findByLabelText('CSV Contents');
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/renderer/screens/Settings.test.tsx`
Expected: FAIL — no `Import Type` control.

- [ ] **Step 3: Register the channel**

In `src/main/ipc/schemas.ts`, append:

```ts
export const importCsvSchema = z.object({
  kind: z.enum(['motorcycles', 'people', 'sales']),
  text: z.string().min(1),
});
```

In `src/main/ipc/index.ts`, add the import and handler:

```ts
import { importMotorcyclesCsv, importPeopleCsv, importSalesCsv } from '../services/import';
```

```ts
  handle('import:csv', schemas.importCsvSchema, ({ kind, text }) => {
    const now = nowTimestamp();
    if (kind === 'motorcycles') return importMotorcyclesCsv(db, text, now);
    if (kind === 'people') return importPeopleCsv(db, text, now);
    return importSalesCsv(db, text, now);
  });
```

In `src/main/preload.ts`:

```ts
  importCsv: (payload: unknown) => ipcRenderer.invoke('import:csv', payload),
```

In `src/renderer/ipc.ts`:

```ts
import type { ImportReport } from '../main/services/import';
```

```ts
  importCsv(payload: {
    kind: 'motorcycles' | 'people' | 'sales'; text: string;
  }): Promise<ImportReport>;
```

In `src/renderer/testing/mockApi.ts`:

```ts
    importCsv: vi.fn().mockResolvedValue({ imported: 0, skipped: 0 }),
```

- [ ] **Step 4: Add the panel**

In `src/renderer/screens/Settings.tsx`, add the state:

```tsx
  const [importKind, setImportKind] = useState<'motorcycles' | 'people' | 'sales'>('motorcycles');
  const [csvText, setCsvText] = useState('');
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
```

and the handler:

```tsx
  async function runImport(): Promise<void> {
    setImportError(null);
    setImportMessage(null);
    try {
      const report = await api.importCsv({ kind: importKind, text: csvText });
      setImportMessage(`Imported ${report.imported} rows.`);
      setCsvText('');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  }
```

and the panel after the restore panel:

```tsx
      <div className="panel">
        <h3>Import Existing Records</h3>
        <p className="field-hint">
          Import motorcycles first, then people, then sales — a sale is matched to its motorcycle
          by engine number and to its people by CNIC, so those must already exist.
        </p>
        <p className="field-hint">
          For a customer already part way through a contract, put the total already collected in an
          <code> already_paid </code> column. It is recorded against the account but never counted
          as income.
        </p>

        <div className="row">
          <Field label="Import Type">
            <select
              aria-label="Import Type"
              value={importKind}
              onChange={(e) => setImportKind(e.target.value as typeof importKind)}
            >
              <option value="motorcycles">Motorcycles</option>
              <option value="people">People</option>
              <option value="sales">Sales</option>
            </select>
          </Field>
        </div>

        <Field label="CSV Contents" hint="Paste the file contents, including the header row.">
          <textarea
            aria-label="CSV Contents"
            rows={8}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />
        </Field>

        <button className="primary" disabled={!csvText.trim()} onClick={() => void runImport()}>
          Import
        </button>

        {importMessage && <p className="field-hint">{importMessage}</p>}
        {importError && (
          <>
            <p className="error">{importError}</p>
            <p className="field-hint">Nothing was imported — fix that row and try the whole file again.</p>
          </>
        )}
      </div>
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx vitest run src/renderer/screens/Settings.test.tsx`
Expected: PASS — 20 tests.

- [ ] **Step 6: Commit**

```bash
git add src/main/ipc src/main/preload.ts src/renderer/ipc.ts src/renderer/testing/mockApi.ts src/renderer/screens/Settings.tsx src/renderer/screens/Settings.test.tsx
git commit -m "feat: CSV import panel with ordering guidance and all-or-nothing reporting"
```

---

## Task 8: Go-live walkthrough and final packaging

**Files:**
- Create: `src/main/e2e/golive.e2e.test.ts`
- Modify: `package.json` (version 1.0.0)

**Interfaces:**
- Consumes: everything.

- [ ] **Step 1: Write the walkthrough**

Create `src/main/e2e/golive.e2e.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings, setSetting } from '../repositories/settings';
import { findSaleByKhata } from '../repositories/sales';
import { appPaths, type AppPaths } from '../paths';
import { importMotorcyclesCsv, importPeopleCsv, importSalesCsv } from '../services/import';
import { getAccount, recordPayment } from '../services/payments';
import { listCollections } from '../services/collections';
import { getDayActivity } from '../services/activity';
import { getDashboard } from '../services/dashboard';
import { runBackup, getBackupStatus, performRestore } from '../services/backup';

let root: string;
let paths: AppPaths;
let destination: string;
let db: Db;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'showroom-golive-'));
  paths = appPaths(root);
  destination = join(root, 'drive');

  mkdirSync(paths.dataDir, { recursive: true });
  mkdirSync(destination, { recursive: true });

  db = openDatabase(paths.dbFile);
  runMigrations(db);
  seedDefaultSettings(db);
  setSetting(db, 'backup_folder', destination);
});

afterEach(() => {
  try {
    db.close();
  } catch {
    // closed by the restore step
  }
  rmSync(root, { recursive: true, force: true });
});

describe('going live on the showroom PC', () => {
  it('backs up, imports the paper ledger, and keeps every view in agreement', async () => {
    // 1. The safety net goes in before any real data.
    const firstBackup = await runBackup(db, paths, '2026-08-22T09:00:00.000Z');
    expect(firstBackup.bytes).toBeGreaterThan(0);
    expect(getBackupStatus(db, '2026-08-22T09:00:00.000Z').isStale).toBe(false);

    // 2. Stock, then people, then sales.
    expect(
      importMotorcyclesCsv(
        db,
        `company,model,colour,engine_no,chassis_no,cost_price,sale_price,acquired_on,chit_status
Honda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-01-10,received
Honda,CD70,Black,ENG-2,CHS-2,150000,185000,2026-03-15,pending
Honda,CD70,Blue,ENG-3,CHS-3,150000,185000,2026-08-01,pending`,
        '2026-08-22T10:00:00.000Z',
      ).imported,
    ).toBe(3);

    expect(
      importPeopleCsv(
        db,
        `name,cnic,phone,address,notes
Old Customer,61101-1111111-1,0300-1111111,Charsadda Road,
Behind Sahib,61101-2222222-2,0300-2222222,,
Guarantor Sahib,61101-3333333-3,,,`,
        '2026-08-22T10:00:00.000Z',
      ).imported,
    ).toBe(3);

    // One settled contract, one part paid, both from paper.
    expect(
      importSalesCsv(
        db,
        `khata_number,type,engine_no,customer_cnic,guarantor_cnic,sale_price,advance_amount,opening_baqaya,sale_date,due_day,first_due_date,installment_amount,already_paid
1001,installment,ENG-1,61101-1111111-1,61101-3333333-3,185000,160000,25000,2026-01-10,10,2026-02-10,8500,25000
1002,installment,ENG-2,61101-2222222-2,61101-3333333-3,185000,160000,25000,2026-03-15,15,2026-04-15,8500,8500`,
        '2026-08-22T10:00:00.000Z',
      ).imported,
    ).toBe(2);

    // 3. The settled contract reads as complete; the other is behind.
    const settled = findSaleByKhata(db, '1001')!;
    const behind = findSaleByKhata(db, '1002')!;

    expect(getAccount(db, settled.id, '2026-08-22').isComplete).toBe(true);
    const behindAccount = getAccount(db, behind.id, '2026-08-22');
    expect(behindAccount.outstanding).toBe(16500);
    expect(behindAccount.missedCount).toBe(2);

    // 4. Only the unsettled one appears on the collections panel.
    const panel = listCollections(db, '2026-08-22');
    expect(panel).toHaveLength(1);
    expect(panel[0].khataNumber).toBe('1002');
    expect(panel[0].bucket).toBe('defaulter');

    // 5. The import invented no income anywhere.
    expect(getDayActivity(db, '2026-01-10').total).toBe(0);
    expect(getDayActivity(db, '2026-03-15').total).toBe(0);
    expect(getDayActivity(db, '2026-08-22').total).toBe(0);

    const dashboard = getDashboard(db, '2026-08-22');
    expect(dashboard.month.total).toBe(0);
    expect(dashboard.history.every((m) => m.total === 0)).toBe(true);
    // But the outstanding balance is real capital.
    expect(dashboard.capitalTiedUp).toBe(16500);
    expect(dashboard.expectedProfit).toBe(35000);

    // 6. The first real payment on the system does count as income.
    const payment = recordPayment(
      db,
      { saleId: behind.id, amount: 8500, method: 'cash', paidAt: '2026-08-22T14:30:00.000Z' },
      '2026-08-22',
    );
    expect(payment.receiptNo).toBe('R-0001');

    const day = getDayActivity(db, '2026-08-22');
    expect(day.total).toBe(8500);
    expect(day.payments).toHaveLength(1);
    expect(getDashboard(db, '2026-08-22').today.total).toBe(8500);

    // 7. Back up the imported state, then prove a restore recovers it.
    const afterImport = await runBackup(db, paths, '2026-08-22T18:00:00.000Z');

    recordPayment(
      db,
      { saleId: behind.id, amount: 8000, method: 'cash', paidAt: '2026-08-23T10:00:00.000Z' },
      '2026-08-23',
    );
    expect(getAccount(db, behind.id, '2026-08-23').isComplete).toBe(true);

    performRestore(paths, db, afterImport.file);

    const restored = openDatabase(paths.dbFile);
    const restoredAccount = getAccount(restored, behind.id, '2026-08-23');
    expect(restoredAccount.isComplete).toBe(false);
    expect(restoredAccount.outstanding).toBe(8000);
    restored.close();
  });

  it('applies nothing when a sales file has one bad row', () => {
    importMotorcyclesCsv(
      db,
      `company,model,colour,engine_no,chassis_no,cost_price,sale_price,acquired_on,chit_status
Honda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-01-10,pending`,
      '2026-08-22T10:00:00.000Z',
    );
    importPeopleCsv(
      db,
      `name,cnic,phone,address,notes\nOnly Person,61101-1111111-1,,,`,
      '2026-08-22T10:00:00.000Z',
    );

    expect(() =>
      importSalesCsv(
        db,
        `khata_number,type,engine_no,customer_cnic,guarantor_cnic,sale_price,advance_amount,opening_baqaya,sale_date,due_day,first_due_date,installment_amount,already_paid
1001,installment,ENG-1,61101-1111111-1,,185000,160000,25000,2026-01-10,10,2026-02-10,8500,0
1002,installment,ENG-404,61101-1111111-1,,185000,160000,25000,2026-03-15,15,2026-04-15,8500,0`,
        '2026-08-22T10:00:00.000Z',
      ),
    ).toThrow('Row 3: no motorcycle with engine number "ENG-404"');

    // The good first row must not survive.
    expect(findSaleByKhata(db, '1001')).toBeNull();
  });
});
```

- [ ] **Step 2: Run the walkthrough**

Run: `npx vitest run src/main/e2e`
Expected: PASS — 10 tests across all four walkthroughs.

- [ ] **Step 3: Run the whole suite**

Run: `npx vitest run`
Expected: PASS — every test across all four phases.

- [ ] **Step 4: Build the installer**

Set `"version": "1.0.0"` in `package.json`, then run: `npm run dist`
Expected: `release/Showroom Setup 1.0.0.exe` exists.

- [ ] **Step 5: Go-live checklist on the showroom PC**

Do these in order on the actual machine:

1. Install **Google Drive for Desktop** and sign into the showroom's Google account. Note the folder path, typically `C:\Users\<user>\My Drive`.
2. Install `Showroom Setup 1.0.0.exe` and launch it.
3. **Settings** — enter the showroom name, address and phone. Set **Backup Folder** to a new `ShowroomBackup` folder inside the Drive folder. Save.
4. Press **Back Up Now**. Confirm the message names the file, then confirm the file appears in Google Drive online.
5. **Import** motorcycles, then people, then sales, in that order. Confirm the row count after each.
6. Check the imported data: **Stock** shows the bikes with the right chit statuses; **Collections** shows the customers who are genuinely behind; **Completed Sales** shows those already settled.
7. Check nothing was invented: **Dashboard** shows zero collected today and this month, but real figures for Capital Tied Up and Expected Profit.
8. Take one real payment. Confirm the receipt prints, and that Daily Activity and the Dashboard both show it.
9. Close the app. Reopen it and confirm a fresh backup was written on close.
10. Only now begin daily use.

- [ ] **Step 6: Commit**

```bash
git add src/main/e2e/golive.e2e.test.ts package.json
git commit -m "feat: go-live walkthrough covering backup, import, restore and reconciliation"
```

---

## Phase 4 done — the system is complete

Every requirement in `PRD.md` is now built, except the two recorded in spec section 11: profile photographs and CNIC back images (only the CNIC front is collected), and webcam capture.

The showroom has a single source of truth for stock, customers and guarantors, sales contracts, installment and Muddat plans, outstanding debts, collections, receipts, defaulter follow-up, customer payment history, daily and monthly finances, completed sales, motorcycle documentation, and historical records — running offline on one PC, backing itself up to Google Drive.
