import type { Db } from '../connection';
import { up as migration001 } from './001_initial';
import { up as migration002 } from './002_collections';
import { up as migration003 } from './003_sale_chit_received';
import { up as migration004 } from './004_person_father_name';
import { up as migration005 } from './005_search_index_fts';

/** Index 0 is version 1. Append new migrations; never edit an old one. */
const MIGRATIONS: string[] = [
  migration001,
  migration002,
  migration003,
  migration004,
  migration005,
];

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
