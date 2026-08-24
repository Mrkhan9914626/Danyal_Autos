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

  // Record success before pruning: if pruning throws, the snapshot just
  // written is already on disk and must not read back as "never backed up".
  setSetting(db, 'last_backup_at', now);
  pruneSnapshots(folder, Number(getSetting(db, 'backup_retention')));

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
