import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { insertPayment } from '../repositories/payments';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment } from './payments';
import { getDashboard, getCollectionsChart } from './dashboard';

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
      khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0]!, customerId,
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
        khataNumber: '1099', type: 'cash', motorcycleId: bikeIds[1]!, customerId,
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
        khataNumber: '1099', type: 'cash', motorcycleId: bikeIds[1]!, customerId,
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
  });
});

describe('getCollectionsChart', () => {
  it('returns one bar per day in Month mode', () => {
    expect(getCollectionsChart(db, 'month', TODAY).bars).toHaveLength(30);
  });

  it('returns seven bars in Week mode', () => {
    expect(getCollectionsChart(db, 'week', TODAY).bars).toHaveLength(7);
  });

  it('returns twelve bars in Year mode', () => {
    expect(getCollectionsChart(db, 'year', TODAY).bars).toHaveLength(12);
  });

  it('totals a real payment into the right Month-mode bar', () => {
    recordPayment(
      db,
      { saleId: installmentSaleId, amount: 8500, method: 'cash', paidAt: '2026-09-15T10:00:00.000Z' },
      TODAY,
    );

    const bars = getCollectionsChart(db, 'month', TODAY).bars;
    expect(bars.find((b) => b.key === '2026-09-15')!.value).toBe(8500);
  });

  it("totals August's advance into the right Year-mode bar", () => {
    const bars = getCollectionsChart(db, 'year', TODAY).bars;
    expect(bars.find((b) => b.key === '2026-08')!.value).toBe(160000);
  });

  it('reports zero bars on an empty database', () => {
    const empty = openInMemoryDatabase();
    runMigrations(empty);
    seedDefaultSettings(empty);

    const bars = getCollectionsChart(empty, 'month', TODAY).bars;
    expect(bars.every((b) => b.value === 0)).toBe(true);
  });
});
