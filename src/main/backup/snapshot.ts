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

/**
 * Reads only the leading `YYYY-MM-DDTHH-MM-SS` (19 chars) and ignores
 * anything after it. A later task drops safety snapshots into this same
 * folder named e.g. `showroom-2026-08-24T07-43-00-before-restore.zip`; taking
 * the whole middle of the filename would turn that suffix into garbage
 * instead of a valid ISO timestamp.
 */
function timestampFrom(name: string): IsoTimestamp {
  const stamp = name.slice(PREFIX.length, PREFIX.length + 19);
  const date = stamp.slice(0, 10);
  const time = stamp.slice(11, 19).replace(/-/g, ':');
  return `${date}T${time}.000Z`;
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
 *
 * A malformed `keep` (NaN, negative, fractional) must not reach `.slice()`:
 * `Array.prototype.slice(NaN)` coerces to `slice(0)`, which returns the
 * *whole* array — so a bad retention setting would delete every backup,
 * including the one this same call just wrote. Failing safe here means
 * pruning nothing, which is always recoverable; throwing would instead abort
 * a backup that already succeeded, and on app close that error is only ever
 * logged where nobody is looking.
 */
export function pruneSnapshots(destination: string, keep: number): string[] {
  if (!Number.isInteger(keep) || keep < 0) {
    return [];
  }

  const removed: string[] = [];

  for (const snapshot of listSnapshots(destination).slice(keep)) {
    unlinkSync(snapshot.file);
    removed.push(snapshot.file);
  }
  return removed;
}
