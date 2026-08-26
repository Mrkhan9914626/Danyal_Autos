import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import {
  insertMotorcycle,
  findMotorcycleById,
  findMotorcycleByEngineNo,
  listMotorcycles,
  markMotorcycleSold,
  setChitStatus,
  type NewMotorcycle,
} from './motorcycles';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;

function bike(overrides: Partial<NewMotorcycle> = {}): NewMotorcycle {
  return {
    company: 'Honda',
    model: 'CD70',
    colour: 'Red',
    engineNo: 'ENG-1',
    chassisNo: 'CHS-1',
    costPrice: 150000,
    salePrice: 185000,
    acquiredOn: '2026-08-01',
    ...overrides,
  };
}

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
});

describe('motorcycles repository', () => {
  it('inserts a motorcycle as available and chit pending', () => {
    const id = insertMotorcycle(db, bike(), NOW);
    const row = findMotorcycleById(db, id)!;

    expect(row.company).toBe('Honda');
    expect(row.engineNo).toBe('ENG-1');
    expect(row.costPrice).toBe(150000);
    expect(row.stockStatus).toBe('available');
    expect(row.chitStatus).toBe('pending');
  });

  it('refuses a duplicate chassis number', () => {
    insertMotorcycle(db, bike(), NOW);
    expect(() =>
      insertMotorcycle(db, bike({ engineNo: 'ENG-2' }), NOW),
    ).toThrow(/UNIQUE constraint failed/);
  });

  it('marks a motorcycle sold without touching its chit status', () => {
    const id = insertMotorcycle(db, bike(), NOW);
    markMotorcycleSold(db, id);
    const row = findMotorcycleById(db, id)!;

    expect(row.stockStatus).toBe('sold');
    expect(row.chitStatus).toBe('pending');
  });

  it('refuses to sell a motorcycle that is already sold', () => {
    const id = insertMotorcycle(db, bike(), NOW);
    markMotorcycleSold(db, id);

    expect(() => markMotorcycleSold(db, id)).toThrow('That motorcycle has already been sold.');
  });

  it('receives a chit independently of sale state', () => {
    const id = insertMotorcycle(db, bike(), NOW);
    setChitStatus(db, id, 'received');

    expect(findMotorcycleById(db, id)!.chitStatus).toBe('received');
    expect(findMotorcycleById(db, id)!.stockStatus).toBe('available');
  });

  it('filters by stock status', () => {
    const sold = insertMotorcycle(db, bike(), NOW);
    insertMotorcycle(db, bike({ engineNo: 'ENG-2', chassisNo: 'CHS-2' }), NOW);
    markMotorcycleSold(db, sold);

    expect(listMotorcycles(db, { stockStatus: 'available' })).toHaveLength(1);
    expect(listMotorcycles(db, { stockStatus: 'sold' })).toHaveLength(1);
  });

  it('filters chit-pending across both sold and available bikes', () => {
    const sold = insertMotorcycle(db, bike(), NOW);
    const spare = insertMotorcycle(db, bike({ engineNo: 'ENG-2', chassisNo: 'CHS-2' }), NOW);
    markMotorcycleSold(db, sold);
    setChitStatus(db, spare, 'received');

    const pending = listMotorcycles(db, { chitStatus: 'pending' });
    expect(pending).toHaveLength(1);
    expect(pending[0]!.engineNo).toBe('ENG-1');
  });

  it('lists everything when no filter is given', () => {
    insertMotorcycle(db, bike(), NOW);
    insertMotorcycle(db, bike({ engineNo: 'ENG-2', chassisNo: 'CHS-2' }), NOW);

    expect(listMotorcycles(db)).toHaveLength(2);
  });

  it('finds a motorcycle by engine number', () => {
    insertMotorcycle(db, bike(), NOW);
    expect(findMotorcycleByEngineNo(db, 'ENG-1')!.company).toBe('Honda');
  });

  it('returns null for an unknown engine number', () => {
    expect(findMotorcycleByEngineNo(db, 'ENG-404')).toBeNull();
  });
});
