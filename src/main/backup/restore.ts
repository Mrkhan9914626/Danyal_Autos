import {
  existsSync,
  mkdirSync,
  copyFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
} from 'node:fs';
import { join, basename } from 'node:path';
import AdmZip from 'adm-zip';
import type { AppPaths } from '../paths';

export interface RestoreResult {
  restoredFrom: string;
  safetySnapshot: string;
  imagesRestored: number;
}

/** The two sidecar files SQLite's WAL mode may leave beside a database file. */
function walSidecarsOf(dbFile: string): string[] {
  return ['-wal', '-shm'].map((suffix) => `${dbFile}${suffix}`);
}

/**
 * WAL mode (see connection.ts) means committed writes can still be sitting in
 * `-wal`/`-shm` beside the old database file. Leaving them there would let
 * SQLite replay the outgoing database's tail onto the freshly restored one
 * the next time it opens, corrupting the very thing the restore just fixed.
 * Their bytes are captured into the safety zip before this runs (see below),
 * so removing them from the live directory here does not lose anything.
 */
function clearStaleWalFiles(dbFile: string): void {
  for (const sidecar of walSidecarsOf(dbFile)) {
    if (existsSync(sidecar)) unlinkSync(sidecar);
  }
}

/**
 * Opens the zip and confirms it actually holds a database, without touching
 * anything else. Callers use this to fail before giving up something they
 * cannot get back — see `performRestore` in `services/backup.ts`, which runs
 * this before closing the live database handle.
 */
export function openSnapshotZip(snapshotFile: string): { zip: AdmZip; entry: AdmZip.IZipEntry } {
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

  return { zip, entry };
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
  const { zip, entry } = openSnapshotZip(snapshotFile);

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

    // A `-wal` beside the outgoing database can hold transactions that are
    // already committed but not yet checkpointed into the main file — bytes
    // that exist nowhere else. clearStaleWalFiles deletes them from the live
    // directory further down, so they are kept here for manual recovery.
    // Restoring this zip through the app only extracts showroom.db; getting
    // these back is a by-hand step, but at least the bytes are not gone.
    for (const sidecar of walSidecarsOf(paths.dbFile)) {
      if (existsSync(sidecar)) safety.addLocalFile(sidecar);
    }

    safety.writeZip(safetySnapshot);
  }

  mkdirSync(paths.dataDir, { recursive: true });
  const staged = `${paths.dbFile}.restoring`;
  zip.extractEntryTo(entry, paths.dataDir, false, true, false, basename(staged));

  // The database being overwritten may leave its own WAL/SHM behind; a stale
  // one would otherwise get replayed onto the database we are about to put
  // in its place.
  clearStaleWalFiles(paths.dbFile);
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
