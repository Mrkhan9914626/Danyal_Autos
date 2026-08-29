import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings, setSetting } from '../repositories/settings';
import { listInstallmentsBySale } from '../repositories/installments';
import { listExtensionsBySale } from '../repositories/extensions';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment, getAccount } from './payments';
import {
  listCollections,
  grantInstallmentExtension,
  extendOverdueInstallments,
  logCollectionCall,
  dismissCollectionAlert,
  getCallHistory,
} from './collections';

const NOW = '2026-08-05T10:00:00.000Z';
const TODAY = '2026-11-20';
let db: Db;
let behindSaleId: number;
let currentSaleId: number;

/** Two accounts: one badly behind, one paid up to date. */
beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);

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
    NOW,
  );

  const behindCustomer = createPerson(db, { name: 'Behind Sahib', phone: '0300-1111111' }, NOW);
  ({ saleId: behindSaleId } = createSale(
    db,
    {
      khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0]!,
      customerId: behindCustomer, salePrice: 185000, advanceAmount: 160000,
      saleDate: '2026-08-05', method: 'cash',
      firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
    },
    NOW,
  ));

  const goodCustomer = createPerson(db, { name: 'Paid Up', phone: '0300-2222222' }, NOW);
  ({ saleId: currentSaleId } = createSale(
    db,
    {
      khataNumber: '1043', type: 'installment', motorcycleId: bikeIds[1]!,
      customerId: goodCustomer, salePrice: 185000, advanceAmount: 176500,
      saleDate: '2026-08-05', method: 'cash',
      firstDueDate: '2026-12-05', dueDay: 5, installmentAmount: 8500,
    },
    NOW,
  ));
});

describe('listCollections', () => {
  it('lists the account that is behind and not the one that is not yet due', () => {
    const rows = listCollections(db, TODAY);

    expect(rows).toHaveLength(1);
    expect(rows[0]!.customerName).toBe('Behind Sahib');
    expect(rows[0]!.khataNumber).toBe('1042');
  });

  it('flags the behind account as a defaulter with what is owed now', () => {
    const [row] = listCollections(db, TODAY);

    expect(row!.bucket).toBe('defaulter');
    expect(row!.account.missedCount).toBe(3);
    expect(row!.amountDueNow).toBe(25000);
  });

  it('carries the customer phone number for calling', () => {
    expect(listCollections(db, TODAY)[0]!.customerPhone).toBe('0300-1111111');
  });

  it('picks up the paid-up account once its due date is near', () => {
    const rows = listCollections(db, '2026-12-01');
    expect(rows.map((r) => r.khataNumber).sort()).toEqual(['1042', '1043']);
    expect(rows.find((r) => r.khataNumber === '1043')!.bucket).toBe('dueSoon');
  });

  it('drops an account once it settles', () => {
    recordPayment(
      db,
      { saleId: behindSaleId, amount: 25000, method: 'cash', paidAt: '2026-11-20T10:00:00.000Z' },
      TODAY,
    );
    expect(listCollections(db, TODAY)).toEqual([]);
  });

  it('honours a raised defaulter threshold', () => {
    setSetting(db, 'defaulter_threshold', '5');
    expect(listCollections(db, TODAY)[0]!.bucket).toBe('overdue');
  });

  it('reports the sale type, so a muddat account can be told apart from an installment one', () => {
    expect(listCollections(db, TODAY)[0]!.saleType).toBe('installment');

    const [bikeId] = addMotorcycleBatch(
      db,
      { company: 'Honda', model: 'CD70', costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01' },
      [{ engineNo: 'ENG-3', chassisNo: 'CHS-3' }],
      NOW,
    );
    const muddatCustomer = createPerson(db, { name: 'Muddat Sahib', phone: '0300-3333333' }, NOW);
    const { saleId: muddatSaleId } = createSale(
      db,
      {
        khataNumber: '1044', type: 'muddat', motorcycleId: bikeId!,
        customerId: muddatCustomer, salePrice: 185000, advanceAmount: 55000,
        saleDate: '2026-08-05', method: 'cash',
        installments: [
          { dueDate: '2026-09-05', amount: 32500 },
          { dueDate: '2026-10-05', amount: 32500 },
          { dueDate: '2026-11-05', amount: 32500 },
          { dueDate: '2026-12-05', amount: 32500 },
        ],
      },
      NOW,
    );

    const row = listCollections(db, TODAY).find((r) => r.saleId === muddatSaleId);
    expect(row?.saleType).toBe('muddat');
  });
});

describe('grantInstallmentExtension', () => {
  it('moves one installment and reduces the missed count', () => {
    const [first] = listInstallmentsBySale(db, behindSaleId);
    grantInstallmentExtension(
      db,
      { installmentId: first!.id, newDueDate: '2026-12-20', reason: 'crop money due' },
      TODAY,
    );

    const [row] = listCollections(db, TODAY);
    expect(row!.account.missedCount).toBe(2);
    expect(row!.hasExtension).toBe(true);
  });

  it('keeps the account visible while marking it extended', () => {
    const installments = listInstallmentsBySale(db, behindSaleId);
    for (const row of installments) {
      grantInstallmentExtension(db, { installmentId: row.id, newDueDate: '2027-03-05' }, TODAY);
    }

    // Settle the other account so this far-future check isolates the
    // extended one: left alone, its own 2026-12-05 installment would have
    // quietly gone overdue by 2027-03-01 too, and thereby also show up.
    recordPayment(
      db,
      { saleId: currentSaleId, amount: 8500, method: 'cash', paidAt: '2026-11-20T10:00:00.000Z' },
      TODAY,
    );

    // Every installment pushed out, so nothing is due now — but the account
    // is not gone, it parks in the extended bucket where the owner can find it.
    const parked = listCollections(db, TODAY);
    expect(parked).toHaveLength(1);
    expect(parked[0]!.bucket).toBe('extended');
    expect(parked[0]!.amountDueNow).toBe(0);
    expect(parked[0]!.hasExtension).toBe(true);

    // Once the new date passes unpaid it climbs back onto the chase list.
    const lapsed = listCollections(db, '2027-03-06');
    expect(lapsed).toHaveLength(1);
    expect(lapsed[0]!.bucket).not.toBe('extended');
    expect(lapsed[0]!.amountDueNow).toBeGreaterThan(0);
  });

  it('rejects an extension earlier than the original due date', () => {
    const [first] = listInstallmentsBySale(db, behindSaleId);
    expect(() =>
      grantInstallmentExtension(db, { installmentId: first!.id, newDueDate: '2026-08-01' }, TODAY),
    ).toThrow('An extension must move the due date later');
  });

  it('rejects an extension on an unknown installment', () => {
    expect(() =>
      grantInstallmentExtension(db, { installmentId: 999, newDueDate: '2027-01-01' }, TODAY),
    ).toThrow('Installment 999 not found');
  });
});

describe('logCollectionCall', () => {
  it('records a call dated today', () => {
    logCollectionCall(db, { saleId: behindSaleId, outcome: 'promised', notes: 'Friday' }, TODAY);

    const calls = getCallHistory(db, behindSaleId);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.calledOn).toBe(TODAY);
    expect(calls[0]!.outcome).toBe('promised');
  });

  it('shows the last contact date on the panel', () => {
    logCollectionCall(db, { saleId: behindSaleId, outcome: 'no_answer' }, '2026-11-18');
    logCollectionCall(db, { saleId: behindSaleId, outcome: 'promised' }, TODAY);

    expect(listCollections(db, TODAY)[0]!.lastCalledOn).toBe(TODAY);
  });

  it('shows no contact date before any call', () => {
    expect(listCollections(db, TODAY)[0]!.lastCalledOn).toBeNull();
  });
});

describe('dismissCollectionAlert', () => {
  it('marks the account dismissed without changing its debt', () => {
    dismissCollectionAlert(
      db,
      { saleId: behindSaleId, until: '2026-12-31', reason: 'owner said wait' },
      TODAY,
    );

    const [row] = listCollections(db, TODAY);
    expect(row!.isDismissed).toBe(true);
    expect(row!.account.outstanding).toBe(25000);
    expect(row!.amountDueNow).toBe(25000);
  });

  it('stops marking it dismissed once the date passes', () => {
    dismissCollectionAlert(db, { saleId: behindSaleId, until: '2026-11-30' }, TODAY);

    expect(listCollections(db, '2026-12-01')[0]!.isDismissed).toBe(false);
  });

  it('rejects a dismissal date in the past', () => {
    expect(() =>
      dismissCollectionAlert(db, { saleId: behindSaleId, until: '2026-11-01' }, TODAY),
    ).toThrow('A dismissal must end in the future');
  });
});

describe('extendOverdueInstallments', () => {
  it('moves every overdue installment to the new date', () => {
    // Sep, Oct and Nov are all missed by 20 Nov.
    const moved = extendOverdueInstallments(
      db, { saleId: behindSaleId, newDueDate: '2027-01-20' }, TODAY,
    );

    expect(moved).toBe(3);
    const account = getAccount(db, behindSaleId, TODAY);
    expect(account.installments.map((i) => i.effectiveDueDate)).toEqual([
      '2027-01-20', '2027-01-20', '2027-01-20',
    ]);
    expect(account.installments.every((i) => i.isExtended)).toBe(true);
  });

  it('drops the customer off the chase list in one go', () => {
    extendOverdueInstallments(db, { saleId: behindSaleId, newDueDate: '2027-01-20' }, TODAY);

    const [row] = listCollections(db, TODAY);
    expect(row!.bucket).toBe('extended');
    expect(row!.account.missedCount).toBe(0);
    expect(row!.amountDueNow).toBe(0);
  });

  it('leaves installments that are not due yet on their own dates', () => {
    // On 20 Oct only Sep and Oct are missed; Nov is still to come.
    const moved = extendOverdueInstallments(
      db, { saleId: behindSaleId, newDueDate: '2026-12-20' }, '2026-10-20',
    );

    expect(moved).toBe(2);
    const account = getAccount(db, behindSaleId, '2026-10-20');
    expect(account.installments.map((i) => i.effectiveDueDate)).toEqual([
      '2026-12-20', '2026-12-20', '2026-11-05',
    ]);
  });

  it('moves the next unpaid installment when nothing is overdue yet', () => {
    // The paid-up account owes one installment, not due until 5 Dec.
    const moved = extendOverdueInstallments(
      db, { saleId: currentSaleId, newDueDate: '2027-02-05' }, TODAY,
    );

    expect(moved).toBe(1);
    expect(getAccount(db, currentSaleId, TODAY).installments[0]!.effectiveDueDate)
      .toBe('2027-02-05');
  });

  it('rejects a date that is not past the latest arrear, and writes nothing', () => {
    expect(() =>
      extendOverdueInstallments(db, { saleId: behindSaleId, newDueDate: '2026-10-01' }, TODAY),
    ).toThrow('An extension must move the due date later');

    // The earlier arrears are not quietly moved on the way to the failure.
    expect(listExtensionsBySale(db, behindSaleId)).toEqual([]);
  });

  it('overwrites an earlier extension instead of stacking a second one', () => {
    extendOverdueInstallments(db, { saleId: behindSaleId, newDueDate: '2026-12-20' }, TODAY);
    extendOverdueInstallments(db, { saleId: behindSaleId, newDueDate: '2027-01-20' }, '2026-12-21');

    const extensions = listExtensionsBySale(db, behindSaleId);
    expect(extensions).toHaveLength(3);
    expect(extensions.map((e) => e.newDueDate)).toEqual([
      '2027-01-20', '2027-01-20', '2027-01-20',
    ]);
  });

  it('refuses an account that has nothing left to pay', () => {
    recordPayment(
      db,
      { saleId: behindSaleId, amount: 25000, method: 'cash', paidAt: '2026-11-20T10:00:00.000Z' },
      TODAY,
    );

    expect(() =>
      extendOverdueInstallments(db, { saleId: behindSaleId, newDueDate: '2027-01-20' }, TODAY),
    ).toThrow('nothing left to extend');
  });
});
