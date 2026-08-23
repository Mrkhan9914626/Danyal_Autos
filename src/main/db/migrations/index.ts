import type { Db } from '../connection';
import { up as migration001 } from './001_initial';

/** Index 0 is version 1. Append new migrations; never edit an old one. */
const MIGRATIONS: string[] = [migration001];

export const CURRENT_VERSION = MIGRATIONS.length;

/**
 * Runs every migration the database has not yet seen, inside one transaction.
 * A failure rolls the whole thing back rather than leaving a half-migrated file.
 */
export function runMigrations(db: Db): number {
  const current = db.pragma('user_version', { simple: true }) as number;

  if (current >= CURRENT_VERSION) {
    return current;
  }

  db.transaction(() => {
    for (let version = current; version < CURRENT_VERSION; version += 1) {
      db.exec(MIGRATIONS[version]!);
    }
    db.pragma(`user_version = ${CURRENT_VERSION}`);
  })();

  return CURRENT_VERSION;
}
