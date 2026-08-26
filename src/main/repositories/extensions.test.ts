import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { insertPerson } from './people';
import { insertMotorcycle } from './motorcycles';
import { insertSale } from './sales';
import { insertInstallments, listInstallmentsBySale } from './installments';
import {
  grantExtension,
  listExtensionsBySale,
  extensionsByInstallmentId,
} from './extensions';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;
let saleId: number;
let installmentIds: number[];

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);

  const customerId = insertPerson(db, { name: 'Ali Raza' }, NOW);
  const motorcycleId = insertMotorcycle(
    db,
    {
      company: 'Honda', model: 'CD70', engineNo: 'ENG-1', chassisNo: 'CHS-1',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    NOW,
  );
  saleId = insertSale(
    db,
    {
      khataNumber: '1042', type: 'installment', motorcycleId, customerId,
      salePrice: 185000, advanceAmount: 160000, openingBaqaya: 25000,
      saleDate: '2026-08-05', dueDay: 5,
    },
    NOW,
  );
  insertInstallments(db, saleId, [
    { number: 1, dueDate: '2026-09-05', amount: 8500 },
    { number: 2, dueDate: '2026-10-05', amount: 8500 },
    { number: 3, dueDate: '2026-11-05', amount: 8000 },
  ]);
  installmentIds = listInstallmentsBySale(db, saleId).map((i) => i.id);
});

describe('extensions repository', () => {
  it('grants an extension on one installment', () => {
    grantExtension(db, {
      installmentId: installmentIds[0]!,
      newDueDate: '2026-09-25',
      reason: 'customer travelling',
      grantedOn: '2026-09-04',
    });

    const rows = listExtensionsBySale(db, saleId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.newDueDate).toBe('2026-09-25');
    expect(rows[0]!.reason).toBe('customer travelling');
  });

  it('maps extensions by installment id for the account view', () => {
    grantExtension(db, {
      installmentId: installmentIds[1]!, newDueDate: '2026-10-20', grantedOn: '2026-10-04',
    });

    expect(extensionsByInstallmentId(db, saleId)).toEqual({
      [installmentIds[1]!]: '2026-10-20',
    });
  });

  it('moves the date rather than stacking when re-extended', () => {
    grantExtension(db, {
      installmentId: installmentIds[0]!, newDueDate: '2026-09-20', grantedOn: '2026-09-04',
    });
    grantExtension(db, {
      installmentId: installmentIds[0]!, newDueDate: '2026-09-30', grantedOn: '2026-09-19',
    });

    const rows = listExtensionsBySale(db, saleId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.newDueDate).toBe('2026-09-30');
  });

  it('returns an empty map for a sale with no extensions', () => {
    expect(extensionsByInstallmentId(db, saleId)).toEqual({});
  });

  it('does not leak extensions from another sale', () => {
    const otherBike = insertMotorcycle(
      db,
      {
        company: 'Honda', model: 'CD70', engineNo: 'ENG-2', chassisNo: 'CHS-2',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      NOW,
    );
    const otherSale = insertSale(
      db,
      {
        khataNumber: '1043', type: 'installment', motorcycleId: otherBike,
        customerId: 1, salePrice: 185000, advanceAmount: 0, openingBaqaya: 8500,
        saleDate: '2026-08-05', dueDay: 5,
      },
      NOW,
    );
    insertInstallments(db, otherSale, [{ number: 1, dueDate: '2026-09-05', amount: 8500 }]);

    grantExtension(db, {
      installmentId: installmentIds[0]!, newDueDate: '2026-09-25', grantedOn: '2026-09-04',
    });

    expect(extensionsByInstallmentId(db, otherSale)).toEqual({});
  });
});
