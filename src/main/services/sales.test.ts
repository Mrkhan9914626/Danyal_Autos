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
import { createSale, type CreateSaleInput } from './sales';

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
  ) as [number];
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
    expect(rows[0]!.amount).toBe(8500);
    expect(rows[0]!.dueDate).toBe('2026-09-05');
    // 145,000 baqaya: 17 x 8,500 = 144,500, remainder 500.
    expect(rows[17]!.amount).toBe(500);
  });

  it('generates the schedule from an installment count instead', () => {
    const { installmentAmount, ...withCount } = installmentSale({ installmentCount: 18 });
    const { saleId } = createSale(db, withCount, NOW);
    const rows = listInstallmentsBySale(db, saleId);

    expect(rows).toHaveLength(18);
    expect(rows[0]!.amount).toBe(8055);
    expect(rows[17]!.amount).toBe(8065);
  });

  it('records the advance as a payment with its own receipt number', () => {
    const { saleId, advanceReceiptNo } = createSale(db, installmentSale(), NOW);
    const payments = listPaymentsBySale(db, saleId);

    expect(advanceReceiptNo).toBe('R-0001');
    expect(payments).toHaveLength(1);
    expect(payments[0]!.kind).toBe('advance');
    expect(payments[0]!.amount).toBe(40000);
    expect(payments[0]!.receiptNo).toBe('R-0001');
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
    expect(hits[0]!.entity).toBe('sale');
  });

  it('requires either an installment amount or a count', () => {
    const { installmentAmount, installmentCount, ...withNeither } = installmentSale();
    expect(() => createSale(db, withNeither, NOW)).toThrow(
      'Supply either an installment amount or an installment count',
    );
  });

  it('rejects supplying both an amount and a count', () => {
    expect(() =>
      createSale(db, installmentSale({ installmentCount: 18 }), NOW),
    ).toThrow('Supply either an installment amount or an installment count, not both');
  });

  it('requires a first due date', () => {
    const { firstDueDate, ...withoutDueDate } = installmentSale();
    expect(() => createSale(db, withoutDueDate, NOW)).toThrow(
      'An installment sale needs a first due date',
    );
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
      createSale(db, installmentSale({ motorcycleId: secondBike! }), NOW),
    ).toThrow(/UNIQUE constraint failed/);

    // The second bike must still be available and no orphan payment created.
    expect(findMotorcycleById(db, secondBike!)!.stockStatus).toBe('available');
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
      createSale(db, installmentSale({ khataNumber: '1099', motorcycleId: secondBike! }), NOW),
    ).toThrow(/UNIQUE constraint failed/);

    // Writes that had already succeeded inside the transaction must be undone.
    expect(findSaleByKhata(db, '1099')).toBeNull();
    expect(findMotorcycleById(db, secondBike!)!.stockStatus).toBe('available');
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
    expect(payments[0]!.amount).toBe(185000);
    expect(payments[0]!.kind).toBe('advance');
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
  function muddatSale(overrides: Partial<CreateSaleInput> = {}): CreateSaleInput {
    return {
      khataNumber: '1188',
      type: 'muddat',
      motorcycleId,
      customerId,
      salePrice: 185000,
      advanceAmount: 55000,
      saleDate: '2026-08-10',
      method: 'cash',
      installments: [
        { dueDate: '2026-09-10', amount: 50000 },
        { dueDate: '2026-11-10', amount: 40000 },
        { dueDate: '2026-10-10', amount: 40000 },
      ],
      ...overrides,
    };
  }

  it('stores the schedule sorted by due date, not entry order', () => {
    const { saleId } = createSale(db, muddatSale(), NOW);
    const rows = listInstallmentsBySale(db, saleId);

    expect(rows.map((r) => r.dueDate)).toEqual(['2026-09-10', '2026-10-10', '2026-11-10']);
    expect(rows.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.amount)).toEqual([50000, 40000, 40000]);
  });

  it('rejects a schedule that does not sum to the baqaya', () => {
    expect(() =>
      createSale(
        db,
        muddatSale({ installments: [{ dueDate: '2026-09-10', amount: 50000 }] }),
        NOW,
      ),
    ).toThrow('Schedule totals Rs 50,000 but the baqaya is Rs 130,000');
  });

  it('rejects a Muddat sale with no installments', () => {
    expect(() => createSale(db, muddatSale({ installments: [] }), NOW)).toThrow(
      'A Muddat sale needs at least one scheduled installment',
    );
  });

  it('rejects installmentAmount, installmentCount or firstDueDate on a Muddat sale', () => {
    expect(() =>
      createSale(db, muddatSale({ installmentCount: 4 }), NOW),
    ).toThrow(
      'A Muddat sale takes an explicit installment schedule, not an amount, count or first due date',
    );
  });
});
