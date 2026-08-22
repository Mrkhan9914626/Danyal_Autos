import { describe, it, expect } from 'vitest';
import { openInMemoryDatabase } from '../connection';
import { runMigrations, CURRENT_VERSION } from './index';

function migrated() {
  const db = openInMemoryDatabase();
  runMigrations(db);
  return db;
}

function tableNames(db: ReturnType<typeof openInMemoryDatabase>): string[] {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((r: { name: string }) => r.name);
}

describe('runMigrations', () => {
  it('creates every table the system needs', () => {
    expect(tableNames(migrated())).toEqual([
      'allocations',
      'installments',
      'motorcycles',
      'payments',
      'people',
      'sales',
      'search_index',
      'settings',
      'sqlite_sequence',
    ]);
  });

  it('records the schema version', () => {
    const db = migrated();
    const { user_version: version } = db.pragma('user_version', { simple: false })[0];
    expect(version).toBe(CURRENT_VERSION);
  });

  it('is safe to run twice', () => {
    const db = openInMemoryDatabase();
    expect(runMigrations(db)).toBe(CURRENT_VERSION);
    expect(runMigrations(db)).toBe(CURRENT_VERSION);
    expect(tableNames(db)).toContain('sales');
  });

  it('enforces unique engine numbers', () => {
    const db = migrated();
    const insert = db.prepare(
      `INSERT INTO motorcycles (company, model, colour, engine_no, chassis_no,
        cost_price, sale_price, acquired_on, created_at)
       VALUES ('Honda','CD70','Red',?,?,150000,185000,'2026-08-01','2026-08-01T10:00:00.000Z')`,
    );
    insert.run('ENG-1', 'CHS-1');
    expect(() => insert.run('ENG-1', 'CHS-2')).toThrow(/UNIQUE constraint failed/);
  });

  it('enforces unique khata numbers', () => {
    const db = migrated();
    db.prepare(
      `INSERT INTO people (name, created_at) VALUES ('Ali Raza','2026-08-01T10:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO motorcycles (company, model, colour, engine_no, chassis_no,
        cost_price, sale_price, acquired_on, created_at)
       VALUES ('Honda','CD70','Red','ENG-1','CHS-1',150000,185000,'2026-08-01','2026-08-01T10:00:00.000Z')`,
    ).run();

    const insert = db.prepare(
      `INSERT INTO sales (khata_number, type, motorcycle_id, customer_id,
        sale_price, advance_amount, opening_baqaya, sale_date, created_at)
       VALUES (?, 'cash', 1, 1, 185000, 185000, 0, '2026-08-01','2026-08-01T10:00:00.000Z')`,
    );
    insert.run('1042');
    expect(() => insert.run('1042')).toThrow(/UNIQUE constraint failed/);
  });

  it('rejects a payment kind outside the three allowed values', () => {
    const db = migrated();
    expect(() =>
      db
        .prepare(
          `INSERT INTO payments (sale_id, receipt_no, amount, paid_at, kind, method)
           VALUES (1, 'R-1', 8500, '2026-08-01T10:00:00.000Z', 'refund', 'cash')`,
        )
        .run(),
    ).toThrow(/CHECK constraint failed/);
  });

  it('turns on foreign key enforcement', () => {
    const db = migrated();
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });
});
