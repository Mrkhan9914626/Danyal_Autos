import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings, setSetting } from '../repositories/settings';
import { findMotorcycleById } from '../repositories/motorcycles';
import { findSaleById, findSaleByKhata } from '../repositories/sales';
import { listInstallmentsBySale } from '../repositories/installments';
import { listPaymentsBySale } from '../repositories/payments';
import { searchIndex } from '../repositories/searchIndex';
import { findPersonById } from '../repositories/people';
import { createPerson } from './people';
import { addMotorcycleBatch, receiveChit } from './stock';
import { createSale, receiveCustomerChit, type CreateSaleInput } from './sales';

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
    ).toThrow('Khata number "1042" is already in use.');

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
  function cashSale(overrides: Partial<CreateSaleInput> = {}): CreateSaleInput {
    return {
      type: 'cash',
      motorcycleId,
      customerId,
      salePrice: 185000,
      advanceAmount: 185000,
      saleDate: '2026-08-05',
      method: 'cash',
      ...overrides,
    };
  }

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

  it('numbers a cash sale itself when the form sends none', () => {
    const { khataNumber, saleId } = createSale(db, cashSale(), NOW);

    expect(khataNumber).toBe('C-0001');
    expect(findSaleById(db, saleId)!.khataNumber).toBe('C-0001');
  });

  it('counts on from the last cash sale', () => {
    createSale(db, cashSale(), NOW);
    const [secondBike] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70', colour: 'Red',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-2', chassisNo: 'CHS-2' }],
      NOW,
    ) as [number];

    const { khataNumber } = createSale(db, cashSale({ motorcycleId: secondBike }), NOW);

    expect(khataNumber).toBe('C-0002');
  });

  it('steps past a number the owner already typed into a credit sale', () => {
    createSale(db, installmentSale({ khataNumber: 'C-0001' }), NOW);
    const [secondBike] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70', colour: 'Red',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-2', chassisNo: 'CHS-2' }],
      NOW,
    ) as [number];

    const { khataNumber } = createSale(db, cashSale({ motorcycleId: secondBike }), NOW);

    expect(khataNumber).toBe('C-0002');
  });

  it('keeps a khata number the owner did supply', () => {
    const { khataNumber } = createSale(db, cashSale({ khataNumber: '1050' }), NOW);

    expect(khataNumber).toBe('1050');
    expect(findSaleByKhata(db, '1050')).not.toBeNull();
  });

  it('burns no cash number when the sale fails to save', () => {
    expect(() => createSale(db, cashSale({ motorcycleId: 9999 }), NOW)).toThrow();

    const { khataNumber } = createSale(db, cashSale(), NOW);
    expect(khataNumber).toBe('C-0001');
  });

  it('finds a cash sale by its generated number in search', () => {
    createSale(db, cashSale(), NOW);

    expect(searchIndex(db, 'C-0001').some((hit) => hit.entity === 'sale')).toBe(true);
  });

  it('rejects a credit sale with no khata number', () => {
    expect(() =>
      createSale(db, { ...installmentSale(), khataNumber: '  ' }, NOW),
    ).toThrow('A credit sale needs a khata number');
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

describe('receiveCustomerChit', () => {
  const NOT_ARRIVED =
    'The company chit for this motorcycle has not arrived yet, so it cannot be handed over.';

  it('marks the chit received on a sale made without one', () => {
    const { saleId } = createSale(db, installmentSale({ chitReceived: false }), NOW);
    receiveChit(db, motorcycleId);

    receiveCustomerChit(db, saleId);

    expect(findSaleById(db, saleId)!.chitReceived).toBe(true);
  });

  it('stays received when marked a second time', () => {
    const { saleId } = createSale(db, installmentSale(), NOW);
    receiveChit(db, motorcycleId);

    receiveCustomerChit(db, saleId);
    receiveCustomerChit(db, saleId);

    expect(findSaleById(db, saleId)!.chitReceived).toBe(true);
  });

  it("leaves the motorcycle's own chit from the company alone", () => {
    const { saleId } = createSale(db, installmentSale(), NOW);
    receiveChit(db, motorcycleId);

    receiveCustomerChit(db, saleId);

    expect(findMotorcycleById(db, motorcycleId)!.chitStatus).toBe('received');
    expect(findSaleById(db, saleId)!.chitReceived).toBe(true);
  });

  it('refuses to hand over a chit the company has not sent yet', () => {
    const { saleId } = createSale(db, installmentSale(), NOW);

    expect(findMotorcycleById(db, motorcycleId)!.chitStatus).toBe('pending');
    expect(() => receiveCustomerChit(db, saleId)).toThrow(NOT_ARRIVED);
  });

  it('leaves the sale untouched when the company chit is still pending', () => {
    const { saleId } = createSale(db, installmentSale(), NOW);

    expect(() => receiveCustomerChit(db, saleId)).toThrow();

    expect(findSaleById(db, saleId)!.chitReceived).toBe(false);
  });

  it('refuses a sale that is not on file', () => {
    expect(() => receiveCustomerChit(db, 9999)).toThrow('Sale 9999 not found');
  });
});

describe('createSale chit validation', () => {
  const NOT_ARRIVED =
    'The company chit for this motorcycle has not arrived yet, so it cannot be handed over.';

  it('refuses a sale claiming a chit the company has not sent yet', () => {
    expect(() => createSale(db, installmentSale({ chitReceived: true }), NOW)).toThrow(NOT_ARRIVED);
  });

  it('leaves the motorcycle unsold when the chit claim is refused', () => {
    expect(() => createSale(db, installmentSale({ chitReceived: true }), NOW)).toThrow();

    expect(findMotorcycleById(db, motorcycleId)!.stockStatus).toBe('available');
    expect(findSaleByKhata(db, '1042')).toBeNull();
  });

  it('accepts the chit once the company one is in hand', () => {
    receiveChit(db, motorcycleId);

    const { saleId } = createSale(db, installmentSale({ chitReceived: true }), NOW);

    expect(findSaleById(db, saleId)!.chitReceived).toBe(true);
  });

  it('still allows a sale that claims no chit while the company one is pending', () => {
    const { saleId } = createSale(db, installmentSale(), NOW);

    expect(findSaleById(db, saleId)!.chitReceived).toBe(false);
  });
});


/**
 * New Sale used to save the customer, then the guarantor, then the sale, as
 * three calls that each committed on their own. A sale rejected after the
 * first two — a taken khata number, a schedule the builder refuses — left both
 * people on file, and the corrected retry wrote a second copy of them.
 */
describe('createSale — the people it carries', () => {
  const NEW_CUSTOMER = { name: 'Nadia Bibi', cnic: '61101-9999999-9', phone: '0300-1111111' };

  function countPeople(): number {
    return (db.prepare('SELECT COUNT(*) AS n FROM people').get() as { n: number }).n;
  }

  /** The same installment sale, with the people as details instead of ids. */
  function saleWithNewPeople(overrides: Partial<CreateSaleInput> = {}): CreateSaleInput {
    const input = installmentSale();
    delete input.customerId;
    delete input.guarantorId;
    return { ...input, customer: NEW_CUSTOMER, ...overrides };
  }

  /** A second bike, so a retry after a rejection has something to sell. */
  function anotherBike(): number {
    const [id] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-2', chassisNo: 'CHS-2' }],
      NOW,
    );
    return id!;
  }

  it('inserts a customer given as details and reports the id it gave them', () => {
    const before = countPeople();

    const { saleId, customerId: newId } = createSale(db, saleWithNewPeople(), NOW);

    expect(countPeople()).toBe(before + 1);
    expect(findPersonById(db, newId)!.name).toBe('Nadia Bibi');
    expect(findSaleById(db, saleId)!.customerId).toBe(newId);
  });

  it('inserts a guarantor given as details and reports their id too', () => {
    const { saleId, guarantorId: newId } = createSale(
      db,
      saleWithNewPeople({ guarantor: { name: 'Zameen Sahib' } }),
      NOW,
    );

    expect(newId).not.toBeNull();
    expect(findPersonById(db, newId!)!.name).toBe('Zameen Sahib');
    expect(findSaleById(db, saleId)!.guarantorId).toBe(newId);
  });

  it('reports a null guarantor when the sale has none', () => {
    expect(createSale(db, saleWithNewPeople(), NOW).guarantorId).toBeNull();
  });

  it('makes a customer inserted this way findable by name', () => {
    createSale(db, saleWithNewPeople(), NOW);

    expect(searchIndex(db, 'Nadia').some((hit) => hit.entity === 'person')).toBe(true);
  });

  it('leaves nobody on file when the sale is rejected', () => {
    createSale(db, installmentSale(), NOW); // takes khata 1042
    const before = countPeople();

    expect(() =>
      createSale(db, saleWithNewPeople({ guarantor: { name: 'Zameen Sahib' } }), NOW),
    ).toThrow('Khata number "1042" is already in use.');

    expect(countPeople()).toBe(before);
    expect(searchIndex(db, 'Nadia')).toHaveLength(0);
  });

  it('leaves nobody on file when a later step inside the transaction fails', () => {
    // The duplicate khata above trips on the first statement written after the
    // people. This one fails at the last, so only a real rollback explains the
    // customer being gone.
    createSale(db, installmentSale(), NOW); // issues receipt R-0001
    const before = countPeople();
    const secondBike = anotherBike();
    setSetting(db, 'receipt_counter', '0'); // the next advance collides on receipt_no

    expect(() =>
      createSale(
        db,
        saleWithNewPeople({ khataNumber: '1099', motorcycleId: secondBike }),
        NOW,
      ),
    ).toThrow(/UNIQUE constraint failed/);

    expect(countPeople()).toBe(before);
  });

  it('writes one customer, not two, when a rejected sale is corrected and retried', () => {
    createSale(db, installmentSale(), NOW); // takes khata 1042
    const before = countPeople();

    expect(() => createSale(db, saleWithNewPeople(), NOW)).toThrow(
      'Khata number "1042" is already in use.',
    );

    createSale(db, saleWithNewPeople({ khataNumber: '1099', motorcycleId: anotherBike() }), NOW);

    expect(countPeople()).toBe(before + 1);
  });

  it('still accepts someone already on file, so a repeat customer is not copied', () => {
    const before = countPeople();

    const { customerId: first } = createSale(db, installmentSale(), NOW);
    const { customerId: second } = createSale(
      db,
      installmentSale({ khataNumber: '1099', motorcycleId: anotherBike() }),
      NOW,
    );

    expect(second).toBe(first);
    expect(countPeople()).toBe(before);
  });

  it('refuses a customer given both ways at once', () => {
    expect(() => createSale(db, saleWithNewPeople({ customerId }), NOW)).toThrow(/not both/);
  });

  it('refuses a sale with no customer at all', () => {
    const input = saleWithNewPeople();
    delete input.customer;

    expect(() => createSale(db, input, NOW)).toThrow('A sale needs a customer');
  });

  it('refuses a guarantor given both ways at once', () => {
    expect(() =>
      createSale(db, saleWithNewPeople({ guarantorId, guarantor: { name: 'Zameen Sahib' } }), NOW),
    ).toThrow(/not both/);
  });

  it('writes nobody when the people contradict each other', () => {
    const before = countPeople();

    expect(() =>
      createSale(db, saleWithNewPeople({ guarantorId, guarantor: { name: 'Zameen Sahib' } }), NOW),
    ).toThrow(/not both/);

    expect(countPeople()).toBe(before);
  });
});
