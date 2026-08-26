import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { insertPayment } from '../repositories/payments';
import { createPerson } from '../services/people';
import { addMotorcycleBatch } from '../services/stock';
import { createSale } from '../services/sales';
import { recordPayment } from '../services/payments';
import { getDashboard, getCollectionsChart } from '../services/dashboard';
import { getDayActivity } from '../services/activity';

let db: Db;
let bikeIds: number[];
let customerId: number;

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
});

describe('the money view over a trading month', () => {
  it('tracks profit and capital as sales are made and settled', () => {
    // An empty showroom shows zeroes, not errors.
    let view = getDashboard(db, '2026-08-01');
    expect(view.expectedProfit).toBe(0);
    expect(view.capitalTiedUp).toBe(0);
    expect(view.activeSaleCount).toBe(0);

    // One installment sale: profit 35,000, baqaya 25,000.
    const { saleId } = createSale(
      db,
      {
        khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0]!, customerId,
        salePrice: 185000, advanceAmount: 160000, saleDate: '2026-08-05', method: 'cash',
        firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
      },
      '2026-08-05T10:00:00.000Z',
    );

    view = getDashboard(db, '2026-08-05');
    expect(view.expectedProfit).toBe(35000);
    expect(view.capitalTiedUp).toBe(25000);
    expect(view.activeSaleCount).toBe(1);
    expect(view.today.advance).toBe(160000);
    expect(view.today.total).toBe(160000);

    // A cash sale the same month adds income but no capital.
    createSale(
      db,
      {
        khataNumber: '1099', type: 'cash', motorcycleId: bikeIds[1]!, customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2026-08-20', method: 'bank',
      },
      '2026-08-20T14:00:00.000Z',
    );

    view = getDashboard(db, '2026-08-20');
    expect(view.capitalTiedUp).toBe(25000);
    expect(view.expectedProfit).toBe(35000);
    expect(view.month.total).toBe(345000);
    expect(view.month.advance).toBe(345000);

    // September: two installments come in.
    recordPayment(
      db, { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:00:00.000Z' }, '2026-09-05',
    );
    recordPayment(
      db, { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-18T11:00:00.000Z' }, '2026-09-18',
    );

    view = getDashboard(db, '2026-09-18');
    expect(view.capitalTiedUp).toBe(8000);
    expect(view.month.total).toBe(17000);
    expect(view.month.installment).toBe(17000);
    expect(view.month.advance).toBe(0);
    expect(view.today.total).toBe(8500);

    // The day-by-day breakdown covers all of September and marks both days.
    const septemberDays = getCollectionsChart(db, 'month', '2026-09-18').bars;
    expect(septemberDays).toHaveLength(30);
    expect(septemberDays.find((d) => d.key === '2026-09-05')!.value).toBe(8500);
    expect(septemberDays.find((d) => d.key === '2026-09-18')!.value).toBe(8500);
    expect(septemberDays.find((d) => d.key === '2026-09-19')!.value).toBe(0);

    // The Year chart separates the two months.
    const year = getCollectionsChart(db, 'year', '2026-09-18').bars;
    const august = year.find((m) => m.key === '2026-08')!;
    const september = year.find((m) => m.key === '2026-09')!;
    expect(august.value).toBe(345000);
    expect(september.value).toBe(17000);

    // Settling the last installment clears profit and capital together.
    recordPayment(
      db, { saleId, amount: 8000, method: 'cash', paidAt: '2026-10-05T11:00:00.000Z' }, '2026-10-05',
    );

    view = getDashboard(db, '2026-10-05');
    expect(view.capitalTiedUp).toBe(0);
    expect(view.expectedProfit).toBe(0);
    expect(view.activeSaleCount).toBe(0);
    // The money still shows as income in the month it arrived.
    expect(view.month.total).toBe(8000);
  });

  it('agrees with the daily activity view to the rupee', () => {
    const { saleId } = createSale(
      db,
      {
        khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0]!, customerId,
        salePrice: 185000, advanceAmount: 160000, saleDate: '2026-08-05', method: 'cash',
        firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
      },
      '2026-08-05T10:00:00.000Z',
    );
    recordPayment(
      db, { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:00:00.000Z' }, '2026-09-05',
    );
    recordPayment(
      db, { saleId, amount: 3000, method: 'bank', paidAt: '2026-09-05T17:00:00.000Z' }, '2026-09-05',
    );

    const dashboard = getDashboard(db, '2026-09-05');
    const day = getDayActivity(db, '2026-09-05');

    expect(dashboard.today.total).toBe(day.total);
    expect(dashboard.today.advance).toBe(day.advanceTotal);
    expect(dashboard.today.installment).toBe(day.installmentTotal);
  });

  it('keeps an imported opening balance out of the dashboard entirely', () => {
    const { saleId } = createSale(
      db,
      {
        khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0]!, customerId,
        salePrice: 185000, advanceAmount: 160000, saleDate: '2026-08-05', method: 'cash',
        firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
      },
      '2026-08-05T10:00:00.000Z',
    );

    insertPayment(db, {
      saleId,
      receiptNo: 'IMPORT-1',
      amount: 900000,
      paidAt: '2026-09-05T08:00:00.000Z',
      kind: 'opening_balance',
      method: 'other',
    });

    const view = getDashboard(db, '2026-09-05');
    expect(view.today.total).toBe(0);
    expect(view.month.total).toBe(0);
    const year = getCollectionsChart(db, 'year', '2026-09-05').bars;
    expect(year.find((m) => m.key === '2026-09')!.value).toBe(0);
    // An unallocated opening-balance payment doesn't touch what's owed —
    // allocating it against the schedule is Phase 4's import job, not this one's.
    expect(view.capitalTiedUp).toBe(25000);
  });
});
