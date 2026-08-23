import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { insertPayment } from '../repositories/payments';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment } from './payments';
import { getDashboard } from './dashboard';

const TODAY = '2026-09-15';
let db: Db;
let bikeIds: number[];
let customerId: number;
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
      { engineNo: 'ENG-3', chassisNo: 'CHS-3' },
    ],
    '2026-08-01T09:00:00.000Z',
  );
  customerId = createPerson(db, { name: 'Ali Raza' }, '2026-08-05T10:00:00.000Z');

  // Installment: advance 160,000 on 5 Aug, baqaya 25,000.
  ({ saleId: installmentSaleId } = createSale(
    db,
    {
      khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0], customerId,
      salePrice: 185000, advanceAmount: 160000, saleDate: '2026-08-05', method: 'cash',
      firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
    },
    '2026-08-05T10:00:00.000Z',
  ));
});

describe('getDashboard', () => {
  it('counts profit on an active installment sale', () => {
    expect(getDashboard(db, TODAY).expectedProfit).toBe(35000);
  });

  it('counts the outstanding balance as capital tied up', () => {
    expect(getDashboard(db, TODAY).capitalTiedUp).toBe(25000);
  });

  it('counts one active sale', () => {
    expect(getDashboard(db, TODAY).activeSaleCount).toBe(1);
  });

  it('leaves a cash sale out of profit and capital', () => {
    createSale(
      db,
      {
        khataNumber: '1099', type: 'cash', motorcycleId: bikeIds[1], customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2026-09-15', method: 'cash',
      },
      '2026-09-15T12:00:00.000Z',
    );

    const view = getDashboard(db, TODAY);
    expect(view.expectedProfit).toBe(35000);
    expect(view.capitalTiedUp).toBe(25000);
    expect(view.activeSaleCount).toBe(1);
  });

  it('still counts a cash sale advance as income', () => {
    createSale(
      db,
      {
        khataNumber: '1099', type: 'cash', motorcycleId: bikeIds[1], customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2026-09-15', method: 'cash',
      },
      '2026-09-15T12:00:00.000Z',
    );

    expect(getDashboard(db, TODAY).today.advance).toBe(185000);
  });

  it('drops a settled installment sale out of profit and capital', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 25000, method: 'cash', paidAt: '2026-09-15T10:00:00.000Z' },
      TODAY,
    );

    const view = getDashboard(db, TODAY);
    expect(view.capitalTiedUp).toBe(0);
    expect(view.expectedProfit).toBe(0);
    expect(view.activeSaleCount).toBe(0);
  });

  it("reports today's collections", () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-15T10:00:00.000Z' },
      TODAY,
    );

    const view = getDashboard(db, TODAY);
    expect(view.today.total).toBe(8500);
    expect(view.today.installment).toBe(8500);
    expect(view.today.advance).toBe(0);
  });

  it('reports the calendar month', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      '2026-09-05',
    );
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 5000, method: 'cash', paidAt: '2026-09-15T10:00:00.000Z' },
      TODAY,
    );

    expect(getDashboard(db, TODAY).month.total).toBe(13500);
  });

  it('gives a breakdown covering every day of the month', () => {
    expect(getDashboard(db, TODAY).dailyBreakdown).toHaveLength(30);
  });

  it('returns twelve months of history by default', () => {
    const history = getDashboard(db, TODAY).history;
    expect(history).toHaveLength(12);
    expect(history.at(-1)!.month).toBe('2026-09');
  });

  it('shows the advance in the month it was taken', () => {
    const august = getDashboard(db, TODAY).history.find((m) => m.month === '2026-08')!;
    expect(august.advance).toBe(160000);
    expect(august.total).toBe(160000);
  });

  it('honours a custom history length', () => {
    expect(getDashboard(db, TODAY, 3).history).toHaveLength(3);
  });

  it('excludes an imported opening balance from every income figure', () => {
    insertPayment(db, {
      saleId: installmentSaleId,
      receiptNo: 'IMPORT-1',
      amount: 500000,
      paidAt: '2026-09-15T08:00:00.000Z',
      kind: 'opening_balance',
      method: 'other',
    });

    const view = getDashboard(db, TODAY);
    expect(view.today.total).toBe(0);
    expect(view.month.total).toBe(0);
    expect(view.dailyBreakdown.find((d) => d.date === TODAY)!.total).toBe(0);
  });

  it('reports zeroes on an empty database', () => {
    const empty = openInMemoryDatabase();
    runMigrations(empty);
    seedDefaultSettings(empty);

    const view = getDashboard(empty, TODAY);
    expect(view.expectedProfit).toBe(0);
    expect(view.capitalTiedUp).toBe(0);
    expect(view.today.total).toBe(0);
    expect(view.activeSaleCount).toBe(0);
    expect(view.dailyBreakdown).toHaveLength(30);
  });
});
