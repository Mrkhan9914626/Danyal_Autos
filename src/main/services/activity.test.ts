import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { insertPayment } from '../repositories/payments';
import { setChitStatus } from '../repositories/motorcycles';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment } from './payments';
import { getDayActivity, listCompletedSales } from './activity';

const NOW = '2026-08-05T10:00:00.000Z';
let db: Db;
let bikeIds: number[];
let installmentSaleId: number;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);

  bikeIds = addMotorcycleBatch(
    db,
    {
      company: 'Honda', model: 'CD70',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    [
      { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
      { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
    ],
    NOW,
  );

  const customerId = createPerson(db, { name: 'Ali Raza' }, NOW);

  // Installment sale, advance 160,000, baqaya 25,000 in three rows.
  ({ saleId: installmentSaleId } = createSale(
    db,
    {
      khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0]!,
      customerId, salePrice: 185000, advanceAmount: 160000,
      saleDate: '2026-08-05', method: 'cash',
      firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
    },
    '2026-08-05T09:15:00.000Z',
  ));
});

describe('getDayActivity', () => {
  it('lists every payment taken on the chosen day', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:30:00.000Z' },
      '2026-09-05',
    );
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 3000, method: 'bank', paidAt: '2026-09-05T16:45:00.000Z' },
      '2026-09-05',
    );

    const day = getDayActivity(db, '2026-09-05');
    expect(day.payments).toHaveLength(2);
    expect(day.total).toBe(11500);
  });

  it('shows customer, khata number, receipt number and time for each', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:30:00.000Z' },
      '2026-09-05',
    );

    const [row] = getDayActivity(db, '2026-09-05').payments;
    expect(row!.customerName).toBe('Ali Raza');
    expect(row!.khataNumber).toBe('1042');
    expect(row!.receiptNo).toBe('R-0002');
    expect(row!.paidAt).toBe('2026-09-05T11:30:00.000Z');
  });

  it('separates advance money from installment money', () => {
    const day = getDayActivity(db, '2026-08-05');

    expect(day.advanceTotal).toBe(160000);
    expect(day.installmentTotal).toBe(0);
    expect(day.total).toBe(160000);
  });

  it('ignores payments from other days', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:30:00.000Z' },
      '2026-09-05',
    );

    expect(getDayActivity(db, '2026-09-06').payments).toEqual([]);
    expect(getDayActivity(db, '2026-09-06').total).toBe(0);
  });

  it('orders payments by the time they were taken', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 3000, method: 'cash', paidAt: '2026-09-05T16:45:00.000Z' },
      '2026-09-05',
    );
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 5000, method: 'cash', paidAt: '2026-09-05T09:15:00.000Z' },
      '2026-09-05',
    );

    expect(getDayActivity(db, '2026-09-05').payments.map((p) => p.amount)).toEqual([5000, 3000]);
  });

  it('excludes opening-balance payments from the totals', () => {
    insertPayment(db, {
      saleId: installmentSaleId,
      receiptNo: 'IMPORT-1',
      amount: 99999,
      paidAt: '2026-09-05T08:00:00.000Z',
      kind: 'opening_balance',
      method: 'other',
    });
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:30:00.000Z' },
      '2026-09-05',
    );

    const day = getDayActivity(db, '2026-09-05');
    expect(day.total).toBe(8500);
    expect(day.payments).toHaveLength(1);
  });

  it('reports an empty day rather than throwing', () => {
    const day = getDayActivity(db, '2027-01-01');
    expect(day).toEqual({
      date: '2027-01-01', payments: [], total: 0, advanceTotal: 0, installmentTotal: 0,
    });
  });
});

describe('listCompletedSales', () => {
  it('lists a cash sale immediately', () => {
    const customerId = createPerson(db, { name: 'Cash Buyer' }, NOW);
    createSale(
      db,
      {
        khataNumber: '1099', type: 'cash', motorcycleId: bikeIds[1]!, customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2026-08-06', method: 'cash',
      },
      '2026-08-06T10:00:00.000Z',
    );

    const completed = listCompletedSales(db, '2026-08-06');
    expect(completed).toHaveLength(1);
    expect(completed[0]!.khataNumber).toBe('1099');
    expect(completed[0]!.type).toBe('cash');
  });

  it('leaves out an installment sale still carrying a balance', () => {
    expect(listCompletedSales(db, '2026-09-05').map((s) => s.khataNumber)).not.toContain('1042');
  });

  it('adds an installment sale once its balance reaches zero', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 25000, method: 'cash', paidAt: '2026-11-26T10:00:00.000Z' },
      '2026-11-26',
    );

    const completed = listCompletedSales(db, '2026-11-26');
    expect(completed.map((s) => s.khataNumber)).toContain('1042');
  });

  it('carries the motorcycle and its chit status', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 25000, method: 'cash', paidAt: '2026-11-26T10:00:00.000Z' },
      '2026-11-26',
    );

    const row = listCompletedSales(db, '2026-11-26').find((s) => s.khataNumber === '1042')!;
    expect(row.engineNo).toBe('ENG-1');
    expect(row.motorcycle).toBe('Honda CD70');
    expect(row.chitStatus).toBe('pending');
  });

  it('reflects a chit that has since arrived', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 25000, method: 'cash', paidAt: '2026-11-26T10:00:00.000Z' },
      '2026-11-26',
    );
    setChitStatus(db, bikeIds[0]!, 'received');

    const row = listCompletedSales(db, '2026-11-26').find((s) => s.khataNumber === '1042')!;
    expect(row.chitStatus).toBe('received');
  });

  it('reports the date of the payment that settled the account', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 25000, method: 'cash', paidAt: '2026-11-26T10:00:00.000Z' },
      '2026-11-26',
    );

    const row = listCompletedSales(db, '2026-11-26').find((s) => s.khataNumber === '1042')!;
    expect(row.settledOn).toBe('2026-11-26');
  });
});
