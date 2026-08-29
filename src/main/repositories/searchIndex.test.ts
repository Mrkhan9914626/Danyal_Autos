import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { indexEntity, searchIndex, saleLabel } from './searchIndex';

let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);

  indexEntity(db, {
    entity: 'person',
    entityId: 1,
    saleId: null,
    label: 'Ali Raza',
    terms: ['Ali Raza', '61101-1234567-1', '0300-1234567'],
  });
  indexEntity(db, {
    entity: 'motorcycle',
    entityId: 2,
    saleId: null,
    label: 'Honda CD70 — ENG-9981',
    terms: ['ENG-9981', 'CHS-4471'],
  });
  indexEntity(db, {
    entity: 'sale',
    entityId: 3,
    saleId: 3,
    label: 'Khata 1042 — Ali Raza',
    terms: ['1042'],
  });
});

describe('searchIndex', () => {
  it('finds a person by name', () => {
    const hits = searchIndex(db, 'Ali');
    expect(hits).toHaveLength(1);
    expect(hits[0]!.label).toBe('Ali Raza');
    expect(hits[0]!.entity).toBe('person');
  });

  it('is case insensitive', () => {
    expect(searchIndex(db, 'ali raza')).toHaveLength(1);
  });

  it('finds a CNIC typed with dashes', () => {
    expect(searchIndex(db, '61101-1234567-1')).toHaveLength(1);
  });

  it('finds a CNIC typed without dashes', () => {
    expect(searchIndex(db, '6110112345671')).toHaveLength(1);
  });

  it('finds a person by part of their CNIC', () => {
    expect(searchIndex(db, '1234567')).toHaveLength(1);
  });

  it('finds a motorcycle by engine number', () => {
    const hits = searchIndex(db, 'ENG-9981');
    expect(hits[0]!.entity).toBe('motorcycle');
    expect(hits[0]!.entityId).toBe(2);
  });

  it('finds a motorcycle by chassis number', () => {
    expect(searchIndex(db, 'CHS-4471')).toHaveLength(1);
  });

  it('finds a sale by khata number and carries the sale id for navigation', () => {
    const hits = searchIndex(db, '1042');
    expect(hits[0]!.entity).toBe('sale');
    expect(hits[0]!.saleId).toBe(3);
  });

  it('returns nothing for a query that matches nothing', () => {
    expect(searchIndex(db, 'zzzz')).toEqual([]);
  });

  it('returns nothing for a blank query', () => {
    expect(searchIndex(db, '   ')).toEqual([]);
  });

  it('replaces old terms when an entity is re-indexed', () => {
    indexEntity(db, {
      entity: 'person',
      entityId: 1,
      saleId: null,
      label: 'Ali Raza Khan',
      terms: ['Ali Raza Khan', '61101-1234567-1'],
    });

    expect(searchIndex(db, '0300-1234567')).toEqual([]);
    expect(searchIndex(db, 'Khan')[0]!.label).toBe('Ali Raza Khan');
  });

  it('returns one hit per entity even when several of its terms match', () => {
    indexEntity(db, {
      entity: 'person',
      entityId: 5,
      saleId: null,
      label: 'Amir Ali',
      // Both terms contain "ali" — without GROUP BY this yields two rows.
      terms: ['Amir Ali', 'ali-lane-house-7'],
    });

    const hits = searchIndex(db, 'ali');
    const personHits = hits.filter((h) => h.entity === 'person' && h.entityId === 5);
    expect(personHits).toHaveLength(1);
  });

  it('ignores null and undefined terms', () => {
    indexEntity(db, {
      entity: 'person',
      entityId: 4,
      saleId: null,
      label: 'No Phone',
      terms: ['No Phone', null, undefined],
    });
    expect(searchIndex(db, 'No Phone')).toHaveLength(1);
  });

  it('respects the result limit', () => {
    for (let i = 10; i < 40; i += 1) {
      indexEntity(db, {
        entity: 'person', entityId: i, saleId: null,
        label: `Customer ${i}`, terms: [`Customer ${i}`],
      });
    }
    expect(searchIndex(db, 'Customer', 5)).toHaveLength(5);
  });
});

describe('saleLabel', () => {
  it('returns the label a sale was indexed under', () => {
    expect(saleLabel(db, 3)).toBe('Khata 1042 — Ali Raza');
  });

  it('is null for a sale that was never indexed', () => {
    expect(saleLabel(db, 99)).toBeNull();
  });

  it('ignores non-sale rows that share the id', () => {
    indexEntity(db, {
      entity: 'payment',
      entityId: 3,
      saleId: 3,
      label: 'Receipt R-0002 — Khata 1042',
      terms: ['R-0002'],
    });

    expect(saleLabel(db, 3)).toBe('Khata 1042 — Ali Raza');
  });
});
