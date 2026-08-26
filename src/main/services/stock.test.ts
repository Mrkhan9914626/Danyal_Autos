import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { searchIndex } from '../repositories/searchIndex';
import { listMotorcycles } from '../repositories/motorcycles';
import { addMotorcycleBatch, listStock, receiveChit, type SharedDetails } from './stock';
import { createPerson, attachCnicImage, listPeopleNeedingCnicImage } from './people';

const NOW = '2026-08-22T10:00:00.000Z';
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
