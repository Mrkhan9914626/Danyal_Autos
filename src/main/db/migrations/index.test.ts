import { describe, it, expect } from 'vitest';
import { openInMemoryDatabase } from '../connection';
import { runMigrations, CURRENT_VERSION } from './index';
import { up as migration001 } from './001_initial';
import { up as migration002 } from './002_collections';

function migrated() {
  const db = openInMemoryDatabase();
  runMigrations(db);
  return db;
}

function tableNames(db: ReturnType<typeof openInMemoryDatabase>): string[] {
  return (db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all() as { name: string }[])
    .map((r) => r.name);
}

describe('runMigrations', () => {
  it('creates every table the system needs', () => {
    expect(tableNames(migrated())).toEqual([
      'allocations',
      'collection_calls',
      'dismissals',
      'extensions',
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
    const [{ user_version: version }] = db.pragma('user_version', { simple: false }) as [
      { user_version: number },
    ];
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

describe('migration 002', () => {
  it('creates the collections tables', () => {
    const names = tableNames(migrated());
    expect(names).toContain('extensions');
    expect(names).toContain('collection_calls');
    expect(names).toContain('dismissals');
  });

  it('reports schema version 3', () => {
    expect(CURRENT_VERSION).toBe(3);
    const db = migrated();
    expect(db.pragma('user_version', { simple: true })).toBe(3);
  });

  it('allows only one extension per installment', () => {
    const db = migrated();
    db.prepare(
      `INSERT INTO people (name, created_at) VALUES ('Ali','2026-08-01T10:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO motorcycles (company, model, engine_no, chassis_no,
        cost_price, sale_price, acquired_on, created_at)
       VALUES ('Honda','CD70','ENG-1','CHS-1',150000,185000,'2026-08-01','2026-08-01T10:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO sales (khata_number, type, motorcycle_id, customer_id,
        sale_price, advance_amount, opening_baqaya, sale_date, created_at)
       VALUES ('1042','installment',1,1,185000,40000,145000,'2026-08-05','2026-08-05T10:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO installments (sale_id, number, due_date, amount)
       VALUES (1, 1, '2026-09-05', 8500)`,
    ).run();

    const insert = db.prepare(
      `INSERT INTO extensions (installment_id, new_due_date, reason, granted_on)
       VALUES (1, ?, 'customer travelling', '2026-09-04')`,
    );
    insert.run('2026-09-20');
    expect(() => insert.run('2026-09-25')).toThrow(/UNIQUE constraint failed/);
  });

  it('leaves an existing version 1 database intact when upgrading', () => {
    const db = openInMemoryDatabase();
    // Simulate a database created before Phase 2 existed.
    db.exec(migration001);
    db.pragma('user_version = 1');
    db.prepare(
      `INSERT INTO people (name, created_at) VALUES ('Existing','2026-08-01T10:00:00.000Z')`,
    ).run();

    runMigrations(db);

    expect(db.pragma('user_version', { simple: true })).toBe(CURRENT_VERSION);
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM people').get(),
    ).toEqual({ n: 1 });
    expect(tableNames(db)).toContain('extensions');
  });
});

describe('migration 003', () => {
  it('defaults chit_received to not received', () => {
    const db = migrated();
    db.prepare(
      `INSERT INTO people (name, created_at) VALUES ('Ali','2026-08-01T10:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO motorcycles (company, model, engine_no, chassis_no,
        cost_price, sale_price, acquired_on, created_at)
       VALUES ('Honda','CD70','ENG-1','CHS-1',150000,185000,'2026-08-01','2026-08-01T10:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO sales (khata_number, type, motorcycle_id, customer_id,
        sale_price, advance_amount, opening_baqaya, sale_date, created_at)
       VALUES ('1042','cash',1,1,185000,185000,0,'2026-08-05','2026-08-05T10:00:00.000Z')`,
    ).run();

    const row = db
      .prepare('SELECT chit_received FROM sales WHERE khata_number = ?')
      .get('1042') as { chit_received: number };
    expect(row.chit_received).toBe(0);
  });

  it('upgrades a version 2 database and keeps existing sales at default', () => {
    const db = openInMemoryDatabase();
    db.exec(migration001);
    db.exec(migration002);
    db.pragma('user_version = 2');

    runMigrations(db);

    expect(db.pragma('user_version', { simple: true })).toBe(CURRENT_VERSION);
    expect(
      (db.prepare("SELECT sql FROM sqlite_master WHERE name = 'sales'").get() as { sql: string }).sql,
    ).toContain('chit_received');
  });
});
