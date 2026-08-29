import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { searchIndex } from '../repositories/searchIndex';
import { createPerson } from '../services/people';
import { addMotorcycleBatch, listStock, receiveChit } from '../services/stock';
import { createSale, receiveCustomerChit } from '../services/sales';
import { recordPayment, getAccount } from '../services/payments';

let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);
});

describe('a full showroom day', () => {
  it('takes a bike from delivery through sale, arrears and settlement', () => {
    // 1. Three bikes arrive on one delivery note.
    const bikeIds = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70', colour: 'Red',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [
        { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
        { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
        { engineNo: 'ENG-3', chassisNo: 'CHS-3' },
      ],
      '2026-08-01T09:00:00.000Z',
    );
    expect(listStock(db, { stockStatus: 'available' })).toHaveLength(3);
    expect(listStock(db, { chitStatus: 'pending' })).toHaveLength(3);

    // 2. Ali buys one on installments with a guarantor.
    const customerId = createPerson(
      db,
      { name: 'Ali Raza', cnic: '61101-1234567-1', phone: '0300-1234567' },
      '2026-08-05T10:00:00.000Z',
    );
    const guarantorId = createPerson(
      db, { name: 'Guarantor Sahib' }, '2026-08-05T10:00:00.000Z',
    );

    const { saleId, advanceReceiptNo } = createSale(
      db,
      {
        khataNumber: '1042',
        type: 'installment',
        motorcycleId: bikeIds[0]!,
        customerId,
        guarantorId,
        salePrice: 185000,
        advanceAmount: 160000,
        saleDate: '2026-08-05',
        method: 'cash',
        firstDueDate: '2026-09-05',
        dueDay: 5,
        installmentAmount: 8500,
      },
      '2026-08-05T10:00:00.000Z',
    );

    // Baqaya 25,000 => two rows of 8,500 plus a final row of 8,000.
    expect(advanceReceiptNo).toBe('R-0001');
    expect(listStock(db, { stockStatus: 'available' })).toHaveLength(2);

    let account = getAccount(db, saleId, '2026-08-06');
    expect(account.installments).toHaveLength(3);
    expect(account.outstanding).toBe(25000);
    expect(account.installments[2]!.amount).toBe(8000);

    // 3. He pays the first installment in full, on time.
    const first = recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T14:00:00.000Z' },
      '2026-09-05',
    );
    expect(first.receiptNo).toBe('R-0002');
    expect(first.account.installments[0]!.status).toBe('paid');
    expect(first.account.outstanding).toBe(16500);

    // 4. The second is only part paid, and then falls behind.
    recordPayment(
      db,
      { saleId, amount: 3000, method: 'cash', paidAt: '2026-10-05T11:00:00.000Z' },
      '2026-10-05',
    );

    account = getAccount(db, saleId, '2026-10-05');
    expect(account.installments[1]!.status).toBe('partial');
    expect(account.installments[1]!.shortfall).toBe(5500);
    expect(account.isDefaulter).toBe(false);

    // 5. By late November two installments are overdue — a defaulter.
    account = getAccount(db, saleId, '2026-11-25');
    expect(account.installments[1]!.status).toBe('overdue');
    expect(account.installments[2]!.status).toBe('overdue');
    expect(account.missedCount).toBe(2);
    expect(account.isDefaulter).toBe(true);

    // 6. He clears everything with one payment, plus extra — confirmed, since
    // it overshoots the baqaya and would otherwise be refused.
    const final = recordPayment(
      db,
      { saleId, amount: 15000, method: 'bank', paidAt: '2026-11-26T10:00:00.000Z', confirmOverpayment: true },
      '2026-11-26',
    );

    expect(final.account.outstanding).toBe(0);
    expect(final.account.unappliedCredit).toBe(1500);
    expect(final.account.isComplete).toBe(true);
    expect(final.account.isDefaulter).toBe(false);
    expect(final.account.installments.every((i) => i.status === 'paid')).toBe(true);

    // 7. The chit finally arrives for the sold bike, and Ali is handed his own.
    expect(final.account.sale.chitReceived).toBe(false);
    receiveChit(db, bikeIds[0]!);
    receiveCustomerChit(db, saleId);
    expect(listStock(db, { chitStatus: 'pending' })).toHaveLength(2);
    expect(getAccount(db, saleId, '2026-11-26').sale.chitReceived).toBe(true);

    // 8. Every record is findable, and the ledger holds four payments.
    expect(searchIndex(db, '1042')[0]!.saleId).toBe(saleId);
    expect(searchIndex(db, '6110112345671')).toHaveLength(1);
    expect(searchIndex(db, 'ENG-1').length).toBeGreaterThan(0);
    expect(searchIndex(db, 'R-0002')[0]!.saleId).toBe(saleId);
    expect(final.account.payments).toHaveLength(4);
  });

  it('settles a cash sale immediately and leaves no schedule', () => {
    const [motorcycleId] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-9', chassisNo: 'CHS-9' }],
      '2026-08-01T09:00:00.000Z',
    );
    const customerId = createPerson(db, { name: 'Cash Buyer' }, '2026-08-05T10:00:00.000Z');

    const { saleId } = createSale(
      db,
      {
        khataNumber: '1099', type: 'cash', motorcycleId: motorcycleId!, customerId,
        salePrice: 185000, advanceAmount: 185000,
        saleDate: '2026-08-05', method: 'cash',
      },
      '2026-08-05T10:00:00.000Z',
    );

    const account = getAccount(db, saleId, '2026-08-05');
    expect(account.installments).toHaveLength(0);
    expect(account.isComplete).toBe(true);
    expect(account.outstanding).toBe(0);
    expect(account.payments[0]!.amount).toBe(185000);
  });

  it('keeps a returning customer on one record across both purchases', () => {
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
    const customerId = createPerson(db, { name: 'Repeat Customer' }, '2026-08-05T10:00:00.000Z');

    const firstSale = createSale(
      db,
      {
        khataNumber: '2001', type: 'cash', motorcycleId: bikeIds[0]!, customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2026-08-05', method: 'cash',
      },
      '2026-08-05T10:00:00.000Z',
    );
    const secondSale = createSale(
      db,
      {
        khataNumber: '2002', type: 'cash', motorcycleId: bikeIds[1]!, customerId,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2027-01-10', method: 'cash',
      },
      '2027-01-10T10:00:00.000Z',
    );

    expect(getAccount(db, firstSale.saleId, '2027-01-10').customer.id).toBe(customerId);
    expect(getAccount(db, secondSale.saleId, '2027-01-10').customer.id).toBe(customerId);
  });
});
