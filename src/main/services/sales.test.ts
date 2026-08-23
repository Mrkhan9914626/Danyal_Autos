import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings, setSetting } from '../repositories/settings';
import { findMotorcycleById } from '../repositories/motorcycles';
import { findSaleById, findSaleByKhata } from '../repositories/sales';
import { listInstallmentsBySale } from '../repositories/installments';
import { listPaymentsBySale } from '../repositories/payments';
import { searchIndex } from '../repositories/searchIndex';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { recordPayment } from './payments';
import { createSale, editMuddatInstallment, type CreateSaleInput } from './sales';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;
let customerId: number;
let guarantorId: number;
let motorcycleId: number;

function installmentSale(overrides: Partial<CreateSaleInput> = {}): CreateSaleInput {
  return {
    khataNumber: '1042',
    type: 'installment',
    motorcycleId,
    customerId,
    guarantorId,
    salePrice: 185000,
    advanceAmount: 40000,
    saleDate: '2026-08-05',
    method: 'cash',
    firstDueDate: '2026-09-05',
    dueDay: 5,
    installmentAmount: 8500,
    ...overrides,
  };
}

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);

  customerId = createPerson(db, { name: 'Ali Raza', cnic: '61101-1234567-1' }, NOW);
  guarantorId = createPerson(db, { name: 'Guarantor Sahib' }, NOW);
  [motorcycleId] = addMotorcycleBatch(
    db,
    {
      company: 'Honda', model: 'CD70', colour: 'Red',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }],
    NOW,
  );
});

describe('createSale — installment', () => {
  it('computes the opening baqaya from sale price minus advance', () => {
    const { saleId } = createSale(db, installmentSale(), NOW);
    expect(findSaleById(db, saleId)!.openingBaqaya).toBe(145000);
  });

  it('honours a manually entered opening baqaya', () => {
    const { saleId } = createSale(db, installmentSale({ openingBaqaya: 150000 }), NOW);
    expect(findSaleById(db, saleId)!.openingBaqaya).toBe(150000);
  });

  it('generates the schedule from the installment amount', () => {
    const { saleId } = createSale(db, installmentSale(), NOW);
    const rows = listInstallmentsBySale(db, saleId);

    expect(rows).toHaveLength(18);
    expect(rows[0].amount).toBe(8500);
    expect(rows[0].dueDate).toBe('2026-09-05');
    // 145,000 baqaya: 17 x 8,500 = 144,500, remainder 500.
    expect(rows[17].amount).toBe(500);
  });

  it('generates the schedule from an installment count instead', () => {
    const { saleId } = createSale(
      db,
      installmentSale({ installmentAmount: undefined, installmentCount: 18 }),
      NOW,
    );
    const rows = listInstallmentsBySale(db, saleId);

    expect(rows).toHaveLength(18);
    expect(rows[0].amount).toBe(8055);
    expect(rows[17].amount).toBe(8065);
  });

  it('records the advance as a payment with its own receipt number', () => {
    const { saleId, advanceReceiptNo } = createSale(db, installmentSale(), NOW);
    const payments = listPaymentsBySale(db, saleId);

    expect(advanceReceiptNo).toBe('R-0001');
    expect(payments).toHaveLength(1);
    expect(payments[0].kind).toBe('advance');
    expect(payments[0].amount).toBe(40000);
    expect(payments[0].receiptNo).toBe('R-0001');
  });

  it('creates no advance payment when the advance is zero', () => {
    const { saleId, advanceReceiptNo } = createSale(
      db,
      installmentSale({ advanceAmount: 0 }),
      NOW,
    );

    expect(advanceReceiptNo).toBeNull();
    expect(listPaymentsBySale(db, saleId)).toHaveLength(0);
  });

  it('marks the motorcycle sold without touching its chit status', () => {
    createSale(db, installmentSale(), NOW);
    const bike = findMotorcycleById(db, motorcycleId)!;

    expect(bike.stockStatus).toBe('sold');
    expect(bike.chitStatus).toBe('pending');
  });

  it('makes the sale findable by khata number', () => {
    createSale(db, installmentSale(), NOW);
    const hits = searchIndex(db, '1042');

    expect(hits).toHaveLength(1);
    expect(hits[0].entity).toBe('sale');
  });

  it('requires either an installment amount or a count', () => {
    expect(() =>
      createSale(
        db,
        installmentSale({ installmentAmount: undefined, installmentCount: undefined }),
        NOW,
      ),
    ).toThrow('Supply either an installment amount or an installment count');
  });

  it('rejects supplying both an amount and a count', () => {
    expect(() =>
      createSale(db, installmentSale({ installmentCount: 18 }), NOW),
    ).toThrow('Supply either an installment amount or an installment count, not both');
  });

  it('requires a first due date', () => {
    expect(() =>
      createSale(db, installmentSale({ firstDueDate: undefined }), NOW),
    ).toThrow('An installment sale needs a first due date');
  });

  it('leaves nothing behind when the khata number is already taken', () => {
    createSale(db, installmentSale(), NOW);

    const [secondBike] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-2', chassisNo: 'CHS-2' }],
      NOW,
    );

    expect(() =>
      createSale(db, installmentSale({ motorcycleId: secondBike }), NOW),
    ).toThrow(/UNIQUE constraint failed/);

    // The second bike must still be available and no orphan payment created.
    expect(findMotorcycleById(db, secondBike)!.stockStatus).toBe('available');
    expect(listPaymentsBySale(db, 2)).toHaveLength(0);
  });

  it('rolls back the schedule and the stock change when a later step fails', () => {
    // The duplicate-khata test above fails on the transaction's *first*
    // statement, so control flow alone explains the clean state — it proves
    // nothing about rollback. This one forces a failure at the *last* step,
    // after the sale, its schedule and the stock change have all been written.
    createSale(db, installmentSale(), NOW); // issues receipt R-0001

    const [secondBike] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-2', chassisNo: 'CHS-2' }],
      NOW,
    );

    // Rewind the counter so the next advance re-requests R-0001 and collides
    // with the receipt already issued, tripping receipt_no's UNIQUE constraint
    // inside insertPayment.
    setSetting(db, 'receipt_counter', '0');

    expect(() =>
      createSale(db, installmentSale({ khataNumber: '1099', motorcycleId: secondBike }), NOW),
    ).toThrow(/UNIQUE constraint failed/);

    // Writes that had already succeeded inside the transaction must be undone.
    expect(findSaleByKhata(db, '1099')).toBeNull();
    expect(findMotorcycleById(db, secondBike)!.stockStatus).toBe('available');
  });
});

describe('createSale — cash', () => {
  it('records the full price as one advance payment and generates no schedule', () => {
    const { saleId, advanceReceiptNo } = createSale(
      db,
      {
        khataNumber: '1050',
        type: 'cash',
        motorcycleId,
        customerId,
        salePrice: 185000,
        advanceAmount: 185000,
        saleDate: '2026-08-05',
        method: 'cash',
      },
      NOW,
    );

    expect(listInstallmentsBySale(db, saleId)).toHaveLength(0);
    expect(findSaleById(db, saleId)!.openingBaqaya).toBe(0);

    const payments = listPaymentsBySale(db, saleId);
    expect(payments).toHaveLength(1);
    expect(payments[0].amount).toBe(185000);
    expect(payments[0].kind).toBe('advance');
    expect(advanceReceiptNo).toBe('R-0001');
  });

  it('rejects a cash sale whose advance does not equal the sale price', () => {
    expect(() =>
      createSale(
        db,
        {
          khataNumber: '1050', type: 'cash', motorcycleId, customerId,
          salePrice: 185000, advanceAmount: 100000,
          saleDate: '2026-08-05', method: 'cash',
        },
        NOW,
      ),
    ).toThrow('A cash sale must be paid in full');
  });
});

describe('createSale — muddat', () => {
  it('generates a schedule that can then be edited row by row', () => {
    const { saleId } = createSale(
      db,
      {
        khataNumber: '1188',
        type: 'muddat',
        motorcycleId,
        customerId,
        salePrice: 185000,
        advanceAmount: 55000,
        saleDate: '2026-08-10',
        method: 'cash',
        firstDueDate: '2026-09-10',
        dueDay: 10,
        installmentCount: 4,
      },
      NOW,
    );

    const rows = listInstallmentsBySale(db, saleId);
    expect(rows).toHaveLength(4);

    editMuddatInstallment(db, rows[2].id, { dueDate: '2026-11-25', amount: 15000 });

    const updated = listInstallmentsBySale(db, saleId);
    expect(updated[2].dueDate).toBe('2026-11-25');
    expect(updated[2].amount).toBe(15000);
    expect(updated[0].amount).toBe(rows[0].amount);
  });
});

describe('editMuddatInstallment — allocated money', () => {
  function muddatSale(overrides: Partial<CreateSaleInput> = {}) {
    return createSale(
      db,
      {
        khataNumber: '1188',
        type: 'muddat',
        motorcycleId,
        customerId,
        salePrice: 185000,
        advanceAmount: 55000,
        saleDate: '2026-08-10',
        method: 'cash',
        firstDueDate: '2026-09-10',
        dueDay: 10,
        installmentCount: 4,
        ...overrides,
      },
      NOW,
    );
  }

  it('allows raising an installment amount to at least its already-allocated total', () => {
    const { saleId } = muddatSale();
    const rows = listInstallmentsBySale(db, saleId);

    recordPayment(
      db,
      { saleId, amount: rows[0].amount, method: 'cash', paidAt: NOW },
      '2026-09-10',
    );

    editMuddatInstallment(db, rows[0].id, {
      dueDate: rows[0].dueDate,
      amount: rows[0].amount + 5000,
    });

    const updated = listInstallmentsBySale(db, saleId);
    expect(updated[0].amount).toBe(rows[0].amount + 5000);
  });

  it('rejects reducing an installment below its already-allocated total, leaving it unchanged', () => {
    const { saleId } = muddatSale();
    const rows = listInstallmentsBySale(db, saleId);

    recordPayment(
      db,
      { saleId, amount: rows[0].amount, method: 'cash', paidAt: NOW },
      '2026-09-10',
    );

    expect(() =>
      editMuddatInstallment(db, rows[0].id, {
        dueDate: rows[0].dueDate,
        amount: rows[0].amount - 1000,
      }),
    ).toThrow(
      `This installment already has Rs ${rows[0].amount.toLocaleString('en-PK')} allocated — the new amount can't be less than that.`,
    );

    const unchanged = listInstallmentsBySale(db, saleId);
    expect(unchanged[0].amount).toBe(rows[0].amount);
  });
});
