import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { insertPerson } from './people';
import { insertMotorcycle } from './motorcycles';
import {
  insertSale,
  findSaleById,
  findSaleByKhata,
  listSales,
  setChitReceived,
  type NewSale,
} from './sales';
import { insertInstallments, listInstallmentsBySale } from './installments';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;
let customerId: number;
let motorcycleId: number;

function sale(overrides: Partial<NewSale> = {}): NewSale {
  return {
    khataNumber: '1042',
    type: 'installment',
    motorcycleId,
    customerId,
    salePrice: 185000,
    advanceAmount: 40000,
    openingBaqaya: 145000,
    saleDate: '2026-08-05',
    dueDay: 5,
    ...overrides,
  };
}

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  customerId = insertPerson(db, { name: 'Ali Raza' }, NOW);
  motorcycleId = insertMotorcycle(
    db,
    {
      company: 'Honda',
      model: 'CD70',
      engineNo: 'ENG-1',
      chassisNo: 'CHS-1',
      costPrice: 150000,
      salePrice: 185000,
      acquiredOn: '2026-08-01',
    },
    NOW,
  );
});

describe('sales repository', () => {
  it('inserts and reads back a sale', () => {
    const id = insertSale(db, sale(), NOW);
    const row = findSaleById(db, id)!;

    expect(row.khataNumber).toBe('1042');
    expect(row.type).toBe('installment');
    expect(row.openingBaqaya).toBe(145000);
    expect(row.dueDay).toBe(5);
    expect(row.chitReceived).toBe(false);
    expect(row.guarantorId).toBeNull();
  });

  it('stores whether the customer received their chit', () => {
    const id = insertSale(db, sale({ chitReceived: true }), NOW);
    expect(findSaleById(db, id)!.chitReceived).toBe(true);
  });

  it('marks the chit received on a sale that was made without it', () => {
    const id = insertSale(db, sale(), NOW);

    setChitReceived(db, id, true);

    expect(findSaleById(db, id)!.chitReceived).toBe(true);
  });

  it('leaves every other sale alone when one is marked', () => {
    const first = insertSale(db, sale(), NOW);
    const secondBike = insertMotorcycle(
      db,
      {
        company: 'Honda',
        model: 'CD70',
        engineNo: 'ENG-9',
        chassisNo: 'CHS-9',
        costPrice: 150000,
        salePrice: 185000,
        acquiredOn: '2026-08-01',
      },
      NOW,
    );
    const second = insertSale(db, sale({ khataNumber: '1099', motorcycleId: secondBike }), NOW);

    setChitReceived(db, first, true);

    expect(findSaleById(db, second)!.chitReceived).toBe(false);
  });

  it('stores a guarantor when given one', () => {
    const guarantorId = insertPerson(db, { name: 'Guarantor Sahib' }, NOW);
    const id = insertSale(db, sale({ guarantorId }), NOW);

    expect(findSaleById(db, id)!.guarantorId).toBe(guarantorId);
  });

  it('finds a sale by its khata number', () => {
    insertSale(db, sale(), NOW);
    expect(findSaleByKhata(db, '1042')!.khataNumber).toBe('1042');
  });

  it('returns null for an unknown khata number', () => {
    expect(findSaleByKhata(db, '9999')).toBeNull();
  });

  it('refuses a duplicate khata number', () => {
    insertSale(db, sale(), NOW);
    expect(() => insertSale(db, sale(), NOW)).toThrow(/UNIQUE constraint failed/);
  });

  it('lists sales newest first', () => {
    insertSale(db, sale(), NOW);
    const second = insertMotorcycle(
      db,
      {
        company: 'Honda',
        model: 'CD70',
        engineNo: 'ENG-2',
        chassisNo: 'CHS-2',
        costPrice: 150000,
        salePrice: 185000,
        acquiredOn: '2026-08-01',
      },
      NOW,
    );
    insertSale(db, sale({ khataNumber: '1043', motorcycleId: second }), NOW);

    expect(listSales(db).map((s) => s.khataNumber)).toEqual(['1043', '1042']);
  });
});

describe('installments repository', () => {
  it('inserts a generated schedule and reads it back in order', () => {
    const saleId = insertSale(db, sale(), NOW);
    insertInstallments(db, saleId, [
      { number: 3, dueDate: '2026-11-05', amount: 5500 },
      { number: 1, dueDate: '2026-09-05', amount: 8500 },
      { number: 2, dueDate: '2026-10-05', amount: 8500 },
    ]);

    const rows = listInstallmentsBySale(db, saleId);
    expect(rows.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(rows[2]!.amount).toBe(5500);
    expect(rows[0]!.saleId).toBe(saleId);
  });

  it('refuses two installments with the same number on one sale', () => {
    const saleId = insertSale(db, sale(), NOW);
    insertInstallments(db, saleId, [{ number: 1, dueDate: '2026-09-05', amount: 8500 }]);

    expect(() =>
      insertInstallments(db, saleId, [{ number: 1, dueDate: '2026-10-05', amount: 8500 }]),
    ).toThrow(/UNIQUE constraint failed/);
  });
});
