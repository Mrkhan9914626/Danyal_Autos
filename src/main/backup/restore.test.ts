import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { openDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { insertPerson } from '../repositories/people';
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
    const names = (restored
      .prepare('SELECT name FROM people ORDER BY id')
      .all() as { name: string }[])
      .map((r) => r.name);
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

  it('refuses a valid archive that has no showroom.db entry', () => {
    // A garbage file fails inside the AdmZip constructor and never reaches
    // the entry check below it — this covers that second guard on its own,
    // so a wrong entry name or an inverted condition there would be caught.
    db.close();
    mkdirSync(join(destination, 'db'), { recursive: true });
    const wrongContents = join(destination, 'db', 'showroom-2026-01-01T00-00-00.zip');

    const zip = new AdmZip();
    zip.addFile('notes.txt', Buffer.from('not a database'));
    zip.writeZip(wrongContents);

    expect(() => restoreSnapshot(paths, destination, wrongContents)).toThrow(
      'is not a usable backup',
    );
  });
});
