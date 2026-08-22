import Database from 'better-sqlite3';

export type Db = Database.Database;

function applyPragmas(db: Db): void {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
}

export function openDatabase(file: string): Db {
  const db = new Database(file);
  applyPragmas(db);
  return db;
}

/** Used by every repository and service test. */
export function openInMemoryDatabase(): Db {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  return db;
}
