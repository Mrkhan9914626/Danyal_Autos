import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { listInstallmentsBySale } from '../repositories/installments';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment } from './payments';
import { grantInstallmentExtension } from './collections';
import { getCustomerHistory } from './customerHistory';

const NOW = '2026-08-05T10:00:00.000Z';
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
    ],
    NOW,
  );
  customerId = createPerson(db, { name: 'Repeat Customer' }, NOW);
});

function firstSale(): number {
  return createSale(
    db,
    {
      khataNumber: '1042', type: 'installment', motorcycleId: bikeIds[0]!, customerId,
      salePrice: 185000, advanceAmount: 160000, saleDate: '2026-08-05', method: 'cash',
      firstDueDate: '2026-09-05', dueDay: 5, installmentAmount: 8500,
    },
    NOW,
  ).saleId;
}

describe('getCustomerHistory', () => {
  it('names the person', () => {
    firstSale();
    expect(getCustomerHistory(db, customerId, '2026-09-06').name).toBe('Repeat Customer');
  });

  it('lists one contract after one purchase', () => {
    firstSale();
    const history = getCustomerHistory(db, customerId, '2026-09-06');

    expect(history.contracts).toHaveLength(1);
    expect(history.contracts[0]!.khataNumber).toBe('1042');
    expect(history.contracts[0]!.motorcycle).toBe('Honda CD70');
  });

  it('follows the person onto a second purchase', () => {
    firstSale();
    createSale(
      db,
      {
        khataNumber: '1043', type: 'cash', motorcycleId: bikeIds[1]!, customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2027-01-10', method: 'cash',
      },
      '2027-01-10T10:00:00.000Z',
    );

    const history = getCustomerHistory(db, customerId, '2027-01-11');
    expect(history.contracts.map((c) => c.khataNumber).sort()).toEqual(['1042', '1043']);
  });

  it('totals what the person has ever paid across every contract', () => {
    const saleId = firstSale();
    recordPayment(
      db, { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' }, '2026-09-05',
    );

    // 160,000 advance plus 8,500 installment.
    expect(getCustomerHistory(db, customerId, '2026-09-06').totalPaid).toBe(168500);
  });

  it('totals what the person still owes across every contract', () => {
    firstSale();
    expect(getCustomerHistory(db, customerId, '2026-09-06').totalOutstanding).toBe(25000);
  });

  it('marks a contract complete once settled', () => {
    const saleId = firstSale();
    recordPayment(
      db, { saleId, amount: 25000, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' }, '2026-09-05',
    );

    expect(getCustomerHistory(db, customerId, '2026-09-06').contracts[0]!.isComplete).toBe(true);
  });

  it('counts installments that went overdue as late payments', () => {
    firstSale();
    // By 20 November all three installments have passed unpaid.
    expect(getCustomerHistory(db, customerId, '2026-11-20').contracts[0]!.latePaymentCount).toBe(3);
  });

  it('counts an extended installment as one that was chased', () => {
    const saleId = firstSale();
    const [first] = listInstallmentsBySale(db, saleId);
    grantInstallmentExtension(db, { installmentId: first!.id, newDueDate: '2027-06-05' }, '2026-09-04');

    const contract = getCustomerHistory(db, customerId, '2026-11-20').contracts[0]!;
    expect(contract.extensionCount).toBe(1);
    // Extended, so no longer overdue, but the extension itself is the record.
    expect(contract.latePaymentCount).toBe(2);
  });

  it('keeps the late-payment count once the contract is settled, instead of dropping to 0', () => {
    const saleId = firstSale();
    // Nothing paid until well after every installment fell overdue, then the
    // whole balance clears in one go.
    recordPayment(
      db, { saleId, amount: 25000, method: 'cash', paidAt: '2026-11-20T10:00:00.000Z' }, '2026-11-20',
    );

    const contract = getCustomerHistory(db, customerId, '2026-11-21').contracts[0]!;
    expect(contract.isComplete).toBe(true);
    expect(contract.latePaymentCount).toBe(3);
  });

  it('flags a person currently behind on enough installments to count as a defaulter', () => {
    firstSale();
    expect(getCustomerHistory(db, customerId, '2026-11-20').everDefaulted).toBe(true);
  });

  it('does not flag a person who has always paid on time', () => {
    const saleId = firstSale();
    recordPayment(
      db, { saleId, amount: 25000, method: 'cash', paidAt: '2026-09-01T10:00:00.000Z' }, '2026-09-01',
    );

    expect(getCustomerHistory(db, customerId, '2026-11-20').everDefaulted).toBe(false);
  });

  it('keeps flagging a person as a defaulter after they finally settle up', () => {
    const saleId = firstSale();
    // Every installment sits overdue together for months before the customer
    // finally clears the whole balance in one payment.
    recordPayment(
      db, { saleId, amount: 25000, method: 'cash', paidAt: '2027-03-01T10:00:00.000Z' }, '2027-03-01',
    );

    const history = getCustomerHistory(db, customerId, '2027-03-02');
    expect(history.contracts[0]!.isComplete).toBe(true);
    expect(history.everDefaulted).toBe(true);
  });

  it('returns an empty history for someone who has never bought', () => {
    const guarantorOnly = createPerson(db, { name: 'Guarantor Only' }, NOW);
    const history = getCustomerHistory(db, guarantorOnly, '2026-09-06');

    expect(history.contracts).toEqual([]);
    expect(history.totalPaid).toBe(0);
    expect(history.everDefaulted).toBe(false);
  });

  it('throws for an unknown person', () => {
    expect(() => getCustomerHistory(db, 999, '2026-09-06')).toThrow('Person 999 not found');
  });
});
