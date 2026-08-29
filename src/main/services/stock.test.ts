import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { searchIndex } from '../repositories/searchIndex';
import { findMotorcycleById, listMotorcycles } from '../repositories/motorcycles';
import { findSaleById } from '../repositories/sales';
import { listInstallmentsBySale } from '../repositories/installments';
import { listPaymentsBySale } from '../repositories/payments';
import { seedDefaultSettings } from '../repositories/settings';
import {
  addMotorcycleBatch,
  listStock,
  receiveChit,
  removeMotorcycle,
  type SharedDetails,
} from './stock';
import { createSale } from './sales';
import { recordPayment } from './payments';
import { createPerson, attachCnicImage, listPeopleNeedingCnicImage } from './people';

const NOW = '2026-08-22T10:00:00.000Z';
const TODAY = '2026-08-22';
let db: Db;

const shared: SharedDetails = {
  company: 'Honda',
  model: 'CD70',
  colour: 'Red',
  costPrice: 150000,
  salePrice: 185000,
  acquiredOn: '2026-08-01',
};

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);
});

describe('addMotorcycleBatch', () => {
  it('creates one motorcycle per engine/chassis pair from shared details', () => {
    const ids = addMotorcycleBatch(
      db,
      shared,
      [
        { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
        { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
        { engineNo: 'ENG-3', chassisNo: 'CHS-3' },
      ],
      NOW,
    );

    expect(ids).toHaveLength(3);
    const stock = listMotorcycles(db);
    expect(stock).toHaveLength(3);
    expect(stock.every((m) => m.company === 'Honda' && m.costPrice === 150000)).toBe(true);
    expect(stock.map((m) => m.engineNo).sort()).toEqual(['ENG-1', 'ENG-2', 'ENG-3']);
  });

  it('rejects the whole batch when one engine number is a duplicate', () => {
    addMotorcycleBatch(db, shared, [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }], NOW);

    expect(() =>
      addMotorcycleBatch(
        db,
        shared,
        [
          { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
          { engineNo: 'ENG-1', chassisNo: 'CHS-9' },
          { engineNo: 'ENG-3', chassisNo: 'CHS-3' },
        ],
        NOW,
      ),
    ).toThrow('Engine number "ENG-1" is already in stock.');

    // ENG-2 must not have survived the failed batch.
    expect(listMotorcycles(db)).toHaveLength(1);
  });

  it('rejects the whole batch when one chassis number is a duplicate', () => {
    addMotorcycleBatch(db, shared, [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }], NOW);

    expect(() =>
      addMotorcycleBatch(
        db,
        shared,
        [
          { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
          { engineNo: 'ENG-9', chassisNo: 'CHS-1' },
          { engineNo: 'ENG-3', chassisNo: 'CHS-3' },
        ],
        NOW,
      ),
    ).toThrow('Chassis number "CHS-1" is already in stock.');

    // ENG-2 must not have survived the failed batch.
    expect(listMotorcycles(db)).toHaveLength(1);
  });

  it('rejects a batch where two pasted lines repeat the same engine number', () => {
    expect(() =>
      addMotorcycleBatch(
        db,
        shared,
        [
          { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
          { engineNo: 'ENG-1', chassisNo: 'CHS-2' },
        ],
        NOW,
      ),
    ).toThrow('Engine number "ENG-1" is repeated in this batch.');

    expect(listMotorcycles(db)).toHaveLength(0);
  });

  it('rejects a batch where two pasted lines repeat the same chassis number', () => {
    expect(() =>
      addMotorcycleBatch(
        db,
        shared,
        [
          { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
          { engineNo: 'ENG-2', chassisNo: 'CHS-1' },
        ],
        NOW,
      ),
    ).toThrow('Chassis number "CHS-1" is repeated in this batch.');

    expect(listMotorcycles(db)).toHaveLength(0);
  });

  it('rejects an empty batch', () => {
    expect(() => addMotorcycleBatch(db, shared, [], NOW)).toThrow(
      'Add at least one motorcycle',
    );
  });

  it('makes each motorcycle findable by engine and chassis number', () => {
    addMotorcycleBatch(db, shared, [{ engineNo: 'ENG-9981', chassisNo: 'CHS-4471' }], NOW);

    expect(searchIndex(db, 'ENG-9981')).toHaveLength(1);
    expect(searchIndex(db, 'CHS-4471')).toHaveLength(1);
    expect(searchIndex(db, 'ENG-9981')[0]!.entity).toBe('motorcycle');
  });
});

describe('listStock', () => {
  beforeEach(() => {
    addMotorcycleBatch(
      db,
      shared,
      [
        { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
        { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
      ],
      NOW,
    );
  });

  it('lists everything by default', () => {
    expect(listStock(db)).toHaveLength(2);
  });

  it('lists chit-pending bikes', () => {
    expect(listStock(db, { chitStatus: 'pending' })).toHaveLength(2);
  });

  it('drops a bike from the pending list once its chit arrives', () => {
    const [first] = listStock(db);
    receiveChit(db, first!.id);

    expect(listStock(db, { chitStatus: 'pending' })).toHaveLength(1);
    expect(listStock(db, { chitStatus: 'received' })).toHaveLength(1);
  });
});

describe('people service', () => {
  it('makes a person findable by name, CNIC and phone', () => {
    createPerson(db, { name: 'Ali Raza', cnic: '61101-1234567-1', phone: '0300-1234567' }, NOW);

    expect(searchIndex(db, 'Ali Raza')).toHaveLength(1);
    expect(searchIndex(db, '6110112345671')).toHaveLength(1);
    expect(searchIndex(db, '0300-1234567')).toHaveLength(1);
  });

  it('lists people with no CNIC image and drops them once one is attached', () => {
    const id = createPerson(db, { name: 'Ali Raza' }, NOW);
    expect(listPeopleNeedingCnicImage(db)).toHaveLength(1);

    attachCnicImage(db, id, 'images/person-1.jpg');
    expect(listPeopleNeedingCnicImage(db)).toHaveLength(0);
  });
});

describe('removeMotorcycle', () => {
  function sellFirstBike(): { motorcycleId: number; saleId: number } {
    const customerId = createPerson(db, { name: 'Ali Raza' }, NOW);
    const [motorcycleId] = addMotorcycleBatch(
      db,
      shared,
      [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }],
      NOW,
    ) as [number];

    const { saleId } = createSale(
      db,
      {
        khataNumber: 'K-1',
        type: 'installment',
        motorcycleId,
        customerId,
        guarantorId: null,
        salePrice: 185000,
        advanceAmount: 50000,
        saleDate: '2026-08-05',
        method: 'cash',
        firstDueDate: '2026-09-05',
        installmentCount: 5,
      },
      NOW,
    );

    return { motorcycleId, saleId };
  }

  it('erases an unsold motorcycle from stock', () => {
    const [id] = addMotorcycleBatch(
      db,
      shared,
      [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }],
      NOW,
    ) as [number];

    removeMotorcycle(db, id);

    expect(findMotorcycleById(db, id)).toBeNull();
    expect(listStock(db)).toHaveLength(0);
  });

  it('stops the erased motorcycle matching a search for its engine number', () => {
    const [id] = addMotorcycleBatch(
      db,
      shared,
      [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }],
      NOW,
    ) as [number];
    expect(searchIndex(db, 'ENG-1')).toHaveLength(1);

    removeMotorcycle(db, id);

    expect(searchIndex(db, 'ENG-1')).toHaveLength(0);
  });

  it('reports nothing erased alongside an unsold motorcycle', () => {
    const [id] = addMotorcycleBatch(
      db,
      shared,
      [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }],
      NOW,
    ) as [number];

    expect(removeMotorcycle(db, id)).toEqual({ contractsDeleted: 0, paymentsDeleted: 0 });
  });

  it('takes the contract with it when the motorcycle was sold', () => {
    const { motorcycleId, saleId } = sellFirstBike();

    removeMotorcycle(db, motorcycleId);

    expect(findSaleById(db, saleId)).toBeNull();
    expect(listInstallmentsBySale(db, saleId)).toHaveLength(0);
  });

  /** Three payments, not two — the advance is banked as a payment of its own. */
  it('takes every payment recorded against the contract', () => {
    const { motorcycleId, saleId } = sellFirstBike();
    recordPayment(db, { saleId, amount: 8500, method: 'cash', paidAt: NOW }, TODAY);
    recordPayment(db, { saleId, amount: 8500, method: 'cash', paidAt: NOW }, TODAY);

    const removed = removeMotorcycle(db, motorcycleId);

    expect(removed).toEqual({ contractsDeleted: 1, paymentsDeleted: 3 });
    expect(listPaymentsBySale(db, saleId)).toHaveLength(0);
  });

  it('stops the erased contract matching a search for its khata number', () => {
    const { motorcycleId } = sellFirstBike();
    expect(searchIndex(db, 'K-1')).toHaveLength(1);

    removeMotorcycle(db, motorcycleId);

    expect(searchIndex(db, 'K-1')).toHaveLength(0);
  });

  it('leaves the customer on file when their motorcycle is erased', () => {
    const { motorcycleId } = sellFirstBike();

    removeMotorcycle(db, motorcycleId);

    expect(searchIndex(db, 'Ali Raza')).toHaveLength(1);
  });

  it('refuses a motorcycle that is not in stock', () => {
    expect(() => removeMotorcycle(db, 999)).toThrow('Motorcycle 999 not found');
  });
});
