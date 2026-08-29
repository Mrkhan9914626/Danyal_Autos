import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { insertPerson } from './people';
import { insertMotorcycle } from './motorcycles';
import { insertSale } from './sales';
import { insertInstallments, listInstallmentsBySale } from './installments';
import { grantExtension } from './extensions';
import {
  insertPayment,
  insertAllocations,
  listPaymentsBySale,
  listPaymentsByPerson,
  allocatedByInstallmentId,
  earliestDueDateByPaymentId,
  allocationEventsBySale,
  unappliedCredit,
} from './payments';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;
let saleId: number;
let customerId: number;
let installmentIds: number[];

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);

  customerId = insertPerson(db, { name: 'Ali Raza' }, NOW);
  const motorcycleId = insertMotorcycle(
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
  saleId = insertSale(
    db,
    {
      khataNumber: '1042',
      type: 'installment',
      motorcycleId,
      customerId,
      salePrice: 185000,
      advanceAmount: 40000,
      openingBaqaya: 25500,
      saleDate: '2026-08-05',
      dueDay: 5,
    },
    NOW,
  );
  insertInstallments(db, saleId, [
    { number: 1, dueDate: '2026-09-05', amount: 8500 },
    { number: 2, dueDate: '2026-10-05', amount: 8500 },
    { number: 3, dueDate: '2026-11-05', amount: 8500 },
  ]);
  installmentIds = listInstallmentsBySale(db, saleId).map((i) => i.id);
});

describe('payments repository', () => {
  it('inserts a payment and reads it back', () => {
    const id = insertPayment(db, {
      saleId,
      receiptNo: 'R-0001',
      amount: 8500,
      paidAt: '2026-09-05T14:30:00.000Z',
      kind: 'installment',
      method: 'cash',
    });

    const payments = listPaymentsBySale(db, saleId);
    expect(payments).toHaveLength(1);
    expect(payments[0]!.id).toBe(id);
    expect(payments[0]!.receiptNo).toBe('R-0001');
    expect(payments[0]!.kind).toBe('installment');
    expect(payments[0]!.method).toBe('cash');
  });

  it('refuses a duplicate receipt number', () => {
    const payment = {
      saleId,
      receiptNo: 'R-0001',
      amount: 8500,
      paidAt: '2026-09-05T14:30:00.000Z',
      kind: 'installment' as const,
      method: 'cash' as const,
    };
    insertPayment(db, payment);
    expect(() => insertPayment(db, payment)).toThrow(/UNIQUE constraint failed/);
  });

  it('totals allocations per installment', () => {
    const paymentId = insertPayment(db, {
      saleId,
      receiptNo: 'R-0001',
      amount: 12000,
      paidAt: '2026-09-05T14:30:00.000Z',
      kind: 'installment',
      method: 'cash',
    });
    insertAllocations(db, paymentId, [
      { installmentId: installmentIds[0]!, amount: 8500 },
      { installmentId: installmentIds[1]!, amount: 3500 },
    ]);

    expect(allocatedByInstallmentId(db, saleId)).toEqual({
      [installmentIds[0]!]: 8500,
      [installmentIds[1]!]: 3500,
    });
  });

  it('adds up allocations from several payments to the same installment', () => {
    const first = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 3000,
      paidAt: '2026-09-05T14:30:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, first, [{ installmentId: installmentIds[0]!, amount: 3000 }]);

    const second = insertPayment(db, {
      saleId, receiptNo: 'R-0002', amount: 5500,
      paidAt: '2026-09-20T11:00:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, second, [{ installmentId: installmentIds[0]!, amount: 5500 }]);

    expect(allocatedByInstallmentId(db, saleId)[installmentIds[0]!]).toBe(8500);
  });

  it('reports unapplied credit separately from installment allocations', () => {
    const paymentId = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 30000,
      paidAt: '2026-09-05T14:30:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, paymentId, [
      { installmentId: installmentIds[0]!, amount: 8500 },
      { installmentId: installmentIds[1]!, amount: 8500 },
      { installmentId: installmentIds[2]!, amount: 8500 },
      { installmentId: null, amount: 4500 },
    ]);

    expect(unappliedCredit(db, saleId)).toBe(4500);
    expect(allocatedByInstallmentId(db, saleId)).toEqual({
      [installmentIds[0]!]: 8500,
      [installmentIds[1]!]: 8500,
      [installmentIds[2]!]: 8500,
    });
  });

  it('reports zero credit when everything is allocated', () => {
    const paymentId = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 8500,
      paidAt: '2026-09-05T14:30:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, paymentId, [{ installmentId: installmentIds[0]!, amount: 8500 }]);

    expect(unappliedCredit(db, saleId)).toBe(0);
  });

  it('lists payments oldest first so a ledger reads top to bottom', () => {
    insertPayment(db, {
      saleId, receiptNo: 'R-0002', amount: 8500,
      paidAt: '2026-10-05T10:00:00.000Z', kind: 'installment', method: 'cash',
    });
    insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 8500,
      paidAt: '2026-09-05T10:00:00.000Z', kind: 'installment', method: 'cash',
    });

    expect(listPaymentsBySale(db, saleId).map((p) => p.receiptNo)).toEqual([
      'R-0001',
      'R-0002',
    ]);
  });

  it('reports the due date of the installment a payment cleared', () => {
    const paymentId = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 8500,
      paidAt: '2026-09-05T14:30:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, paymentId, [{ installmentId: installmentIds[0]!, amount: 8500 }]);

    expect(earliestDueDateByPaymentId(db, saleId)).toEqual({ [paymentId]: '2026-09-05' });
  });

  it('uses the oldest due date when a payment spans several installments', () => {
    const paymentId = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 17000,
      paidAt: '2026-10-01T14:30:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, paymentId, [
      { installmentId: installmentIds[0]!, amount: 8500 },
      { installmentId: installmentIds[1]!, amount: 8500 },
    ]);

    expect(earliestDueDateByPaymentId(db, saleId)[paymentId]).toBe('2026-09-05');
  });

  it('uses the extended date when an installment has been given more time', () => {
    grantExtension(db, {
      installmentId: installmentIds[0]!, newDueDate: '2026-09-20', grantedOn: '2026-09-01',
    });
    const paymentId = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 8500,
      paidAt: '2026-09-18T14:30:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, paymentId, [{ installmentId: installmentIds[0]!, amount: 8500 }]);

    expect(earliestDueDateByPaymentId(db, saleId)).toEqual({ [paymentId]: '2026-09-20' });
  });

  it('ignores an extension that is not later than the original due date', () => {
    grantExtension(db, {
      installmentId: installmentIds[0]!, newDueDate: '2026-08-30', grantedOn: '2026-08-25',
    });
    const paymentId = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 8500,
      paidAt: '2026-09-05T14:30:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, paymentId, [{ installmentId: installmentIds[0]!, amount: 8500 }]);

    expect(earliestDueDateByPaymentId(db, saleId)).toEqual({ [paymentId]: '2026-09-05' });
  });

  it('compares effective dates, so an extended first installment can stop being the oldest', () => {
    // Installment 1 (5 Sep) is pushed past installment 2 (5 Oct).
    grantExtension(db, {
      installmentId: installmentIds[0]!, newDueDate: '2026-10-15', grantedOn: '2026-09-01',
    });
    const paymentId = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 17000,
      paidAt: '2026-10-20T14:30:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, paymentId, [
      { installmentId: installmentIds[0]!, amount: 8500 },
      { installmentId: installmentIds[1]!, amount: 8500 },
    ]);

    expect(earliestDueDateByPaymentId(db, saleId)[paymentId]).toBe('2026-10-05');
  });

  it('has no due date for a payment that only became unapplied credit', () => {
    const paymentId = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 5000,
      paidAt: '2026-09-05T14:30:00.000Z', kind: 'advance', method: 'cash',
    });
    insertAllocations(db, paymentId, [{ installmentId: null, amount: 5000 }]);

    expect(earliestDueDateByPaymentId(db, saleId)).toEqual({});
  });

  it('lists allocation events in payment order, for reconstructing when each installment cleared', () => {
    const first = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 3000,
      paidAt: '2026-09-05T10:00:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, first, [{ installmentId: installmentIds[0]!, amount: 3000 }]);

    const second = insertPayment(db, {
      saleId, receiptNo: 'R-0002', amount: 12000,
      paidAt: '2026-09-20T10:00:00.000Z', kind: 'installment', method: 'cash',
    });
    insertAllocations(db, second, [
      { installmentId: installmentIds[0]!, amount: 5500 },
      { installmentId: installmentIds[1]!, amount: 6500 },
    ]);

    expect(allocationEventsBySale(db, saleId)).toEqual([
      { installmentId: installmentIds[0], amount: 3000, paidAt: '2026-09-05T10:00:00.000Z' },
      { installmentId: installmentIds[0], amount: 5500, paidAt: '2026-09-20T10:00:00.000Z' },
      { installmentId: installmentIds[1], amount: 6500, paidAt: '2026-09-20T10:00:00.000Z' },
    ]);
  });

  it('leaves unapplied credit out of the allocation event list', () => {
    const paymentId = insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 5000,
      paidAt: '2026-09-05T10:00:00.000Z', kind: 'advance', method: 'cash',
    });
    insertAllocations(db, paymentId, [{ installmentId: null, amount: 5000 }]);

    expect(allocationEventsBySale(db, saleId)).toEqual([]);
  });

  it('follows a person across every sale they hold', () => {
    insertPayment(db, {
      saleId, receiptNo: 'R-0001', amount: 8500,
      paidAt: '2026-09-05T10:00:00.000Z', kind: 'installment', method: 'cash',
    });

    const secondBike = insertMotorcycle(
      db,
      {
        company: 'Honda', model: 'CD70', engineNo: 'ENG-2', chassisNo: 'CHS-2',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      NOW,
    );
    const secondSale = insertSale(
      db,
      {
        khataNumber: '1043', type: 'cash', motorcycleId: secondBike, customerId,
        salePrice: 185000, advanceAmount: 185000, openingBaqaya: 0,
        saleDate: '2026-09-10',
      },
      NOW,
    );
    insertPayment(db, {
      saleId: secondSale, receiptNo: 'R-0002', amount: 185000,
      paidAt: '2026-09-10T10:00:00.000Z', kind: 'advance', method: 'cash',
    });

    expect(listPaymentsByPerson(db, customerId)).toHaveLength(2);
  });
});
