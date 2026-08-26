import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { listInstallmentsBySale } from '../repositories/installments';
import { createPerson } from '../services/people';
import { addMotorcycleBatch } from '../services/stock';
import { createSale } from '../services/sales';
import { recordPayment, getAccount } from '../services/payments';
import {
  listCollections,
  grantInstallmentExtension,
  logCollectionCall,
  dismissCollectionAlert,
  getCallHistory,
} from '../services/collections';
import { getDayActivity, listCompletedSales } from '../services/activity';

let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);
});

describe('chasing a customer from arrears to settlement', () => {
  it('moves through the panel, the extension, the call and the payoff', () => {
    const [bikeId] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }],
      '2026-08-01T09:00:00.000Z',
    );
    const customerId = createPerson(
      db, { name: 'Behind Sahib', phone: '0300-1111111' }, '2026-08-05T10:00:00.000Z',
    );

    // Baqaya 25,000 => 8,500 + 8,500 + 8,000 due 5 Sep, 5 Oct, 5 Nov.
    const { saleId } = createSale(
      db,
      {
        khataNumber: '1042', type: 'installment', motorcycleId: bikeId!, customerId,
        salePrice: 185000, advanceAmount: 160000, saleDate: '2026-08-05', method: 'cash',
        firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
      },
      '2026-08-05T10:00:00.000Z',
    );

    // 1. Nothing to chase the day after the sale.
    expect(listCollections(db, '2026-08-06')).toEqual([]);

    // 2. Due soon a few days before the first installment.
    let panel = listCollections(db, '2026-09-01');
    expect(panel).toHaveLength(1);
    expect(panel[0]!.bucket).toBe('dueSoon');
    expect(panel[0]!.amountDueNow).toBe(0);

    // 3. One missed installment reads as overdue, not yet a defaulter.
    panel = listCollections(db, '2026-09-20');
    expect(panel[0]!.bucket).toBe('overdue');
    expect(panel[0]!.amountDueNow).toBe(8500);

    // 4. Two missed and he is a defaulter.
    panel = listCollections(db, '2026-10-20');
    expect(panel[0]!.bucket).toBe('defaulter');
    expect(panel[0]!.account.missedCount).toBe(2);
    expect(panel[0]!.amountDueNow).toBe(17000);

    // 5. The showroom rings him and he promises to pay.
    logCollectionCall(db, { saleId, outcome: 'promised', notes: 'after harvest' }, '2026-10-21');
    expect(listCollections(db, '2026-10-22')[0]!.lastCalledOn).toBe('2026-10-21');
    expect(getCallHistory(db, saleId)).toHaveLength(1);

    // 6. The owner extends the oldest installment into December.
    const [first] = listInstallmentsBySale(db, saleId);
    grantInstallmentExtension(
      db, { installmentId: first!.id, newDueDate: '2026-12-05', reason: 'after harvest' }, '2026-10-21',
    );

    panel = listCollections(db, '2026-10-22');
    expect(panel[0]!.bucket).toBe('overdue');
    expect(panel[0]!.account.missedCount).toBe(1);
    expect(panel[0]!.hasExtension).toBe(true);
    expect(panel[0]!.amountDueNow).toBe(8500);

    // 7. Still nothing paid, so the alert is dismissed for a fortnight.
    dismissCollectionAlert(
      db, { saleId, until: '2026-11-15', reason: 'owner said wait' }, '2026-11-01',
    );
    expect(listCollections(db, '2026-11-02')[0]!.isDismissed).toBe(true);
    // The debt is untouched.
    expect(getAccount(db, saleId, '2026-11-02').outstanding).toBe(25000);
    // And the dismissal lapses on its own.
    expect(listCollections(db, '2026-11-16')[0]!.isDismissed).toBe(false);

    // 8. He pays everything on 26 November.
    const payoff = recordPayment(
      db,
      { saleId, amount: 25000, method: 'cash', paidAt: '2026-11-26T15:20:00.000Z' },
      '2026-11-26',
    );
    expect(payoff.account.isComplete).toBe(true);

    // 9. He drops off the panel and appears in completed sales.
    expect(listCollections(db, '2026-11-27')).toEqual([]);
    const completed = listCompletedSales(db, '2026-11-27');
    expect(completed).toHaveLength(1);
    expect(completed[0]!.khataNumber).toBe('1042');
    expect(completed[0]!.settledOn).toBe('2026-11-26');
    expect(completed[0]!.chitStatus).toBe('pending');

    // 10. The day's takings reconcile.
    const day = getDayActivity(db, '2026-11-26');
    expect(day.total).toBe(25000);
    expect(day.installmentTotal).toBe(25000);
    expect(day.advanceTotal).toBe(0);
    expect(day.payments[0]!.receiptNo).toBe(payoff.receiptNo);
    expect(day.payments[0]!.customerName).toBe('Behind Sahib');
  });

  it('reconciles a day holding both an advance and an installment', () => {
    const bikeIds = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [
        { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
        { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
      ],
      '2026-08-01T09:00:00.000Z',
    );

    const existing = createPerson(db, { name: 'Existing' }, '2026-08-05T10:00:00.000Z');
    const { saleId } = createSale(
      db,
      {
        khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0]!,
        customerId: existing, salePrice: 185000, advanceAmount: 160000,
        saleDate: '2026-08-05', method: 'cash',
        firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
      },
      '2026-08-05T10:00:00.000Z',
    );

    recordPayment(
      db, { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T11:00:00.000Z' }, '2026-09-05',
    );

    const fresh = createPerson(db, { name: 'Fresh Buyer' }, '2026-09-05T14:00:00.000Z');
    createSale(
      db,
      {
        khataNumber: '1043', type: 'installment', motorcycleId: bikeIds[1]!,
        customerId: fresh, salePrice: 185000, advanceAmount: 50000,
        saleDate: '2026-09-05', method: 'bank',
        firstDueDate: '2026-10-05', dueDay: 5, installmentAmount: 8500,
      },
      '2026-09-05T14:00:00.000Z',
    );

    const day = getDayActivity(db, '2026-09-05');
    expect(day.installmentTotal).toBe(8500);
    expect(day.advanceTotal).toBe(50000);
    expect(day.total).toBe(58500);
    expect(day.payments).toHaveLength(2);
  });
});
