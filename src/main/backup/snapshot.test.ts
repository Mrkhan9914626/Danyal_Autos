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

  it('deletes nothing when the limit is nonsense rather than deleting everything', async () => {
    for (const day of ['21', '22', '23']) {
      await createSnapshot(db, paths, destination, `2026-08-${day}T10:00:00.000Z`);
    }

    // NaN, negative and fractional all coerce badly through Array.prototype.slice
    // (slice(NaN) reads as slice(0), i.e. "keep everything from index 0" — the
    // whole array). Every one of these must be a no-op, not a wipeout.
    for (const badLimit of [NaN, -1, 1.5]) {
      expect(pruneSnapshots(destination, badLimit)).toEqual([]);
    }

    expect(listSnapshots(destination)).toHaveLength(3);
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
