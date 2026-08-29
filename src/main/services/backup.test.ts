import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, existsSync, writeFileSync } from 'node:fs';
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
    expect(status.snapshots[0]!.takenAt).toBe('2026-08-23T10:00:00.000Z');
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
    const names = (restored
      .prepare('SELECT name FROM people ORDER BY id')
      .all() as { name: string }[])
      .map((r) => r.name);
    restored.close();

    expect(names).toEqual(['Was Here']);
  });

  it('leaves the database open and usable when the chosen file is not a usable backup', () => {
    const bogus = join(destination, 'not-a-backup.zip');
    mkdirSync(destination, { recursive: true });
    writeFileSync(bogus, 'not a zip at all');

    expect(() => performRestore(paths, db, bogus)).toThrow('is not a usable backup');

    // The bug this guards against: db.close() ran before the file was
    // checked, so a bad choice here left the app holding a closed handle
    // with no way back short of a full restart.
    expect(db.open).toBe(true);
    expect(db.prepare('SELECT 1').get()).toEqual({ 1: 1 });
  });

  it('leaves the database open when the chosen file does not exist', () => {
    expect(() =>
      performRestore(paths, db, join(destination, 'nope.zip')),
    ).toThrow('Backup file not found');

    expect(db.open).toBe(true);
  });
});
