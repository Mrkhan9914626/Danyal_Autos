import { describe, it, expect } from 'vitest';
import { filterStock, matchesStockQuery, normalizeNumber } from './stockSearch';

function bike(overrides: Partial<Parameters<typeof matchesStockQuery>[0]> = {}) {
  return {
    company: 'Honda',
    model: 'CD70',
    colour: 'Red',
    engineNo: 'ENG-1234',
    chassisNo: 'CHS-5678',
    ...overrides,
  };
}

describe('normalizeNumber', () => {
  it('drops the dashes and spaces a number gets written with', () => {
    expect(normalizeNumber('ENG-12 34')).toBe('eng1234');
  });
});

describe('matchesStockQuery', () => {
  it('matches on company, model and colour', () => {
    expect(matchesStockQuery(bike(), 'honda')).toBe(true);
    expect(matchesStockQuery(bike(), 'cd70')).toBe(true);
    expect(matchesStockQuery(bike(), 'red')).toBe(true);
  });

  it('matches part of an engine or chassis number', () => {
    expect(matchesStockQuery(bike(), '1234')).toBe(true);
    expect(matchesStockQuery(bike(), '5678')).toBe(true);
  });

  it('ignores the dashes and spaces on either side of the comparison', () => {
    expect(matchesStockQuery(bike(), 'eng1234')).toBe(true);
    expect(matchesStockQuery(bike({ engineNo: 'ENG1234' }), 'eng-1234')).toBe(true);
  });

  it('ignores case', () => {
    expect(matchesStockQuery(bike(), 'HONDA')).toBe(true);
  });

  it('needs every word to land, though not all in one field', () => {
    expect(matchesStockQuery(bike(), 'honda red')).toBe(true);
    expect(matchesStockQuery(bike(), 'honda blue')).toBe(false);
  });

  it('matches a bike with no colour on its other fields', () => {
    expect(matchesStockQuery(bike({ colour: null }), 'honda')).toBe(true);
    expect(matchesStockQuery(bike({ colour: null }), 'red')).toBe(false);
  });

  it('matches everything on an empty or blank query', () => {
    expect(matchesStockQuery(bike(), '')).toBe(true);
    expect(matchesStockQuery(bike(), '   ')).toBe(true);
  });

  it('matches nothing the bike does not carry', () => {
    expect(matchesStockQuery(bike(), 'suzuki')).toBe(false);
  });
});

describe('filterStock', () => {
  const bikes = [
    bike({ engineNo: 'ENG-1' }),
    bike({ company: 'Suzuki', model: 'GD110', colour: 'Blue', engineNo: 'ENG-2' }),
  ];

  it('keeps only the matching bikes', () => {
    expect(filterStock(bikes, 'suzuki').map((b) => b.engineNo)).toEqual(['ENG-2']);
  });

  it('returns the list untouched on a blank query', () => {
    expect(filterStock(bikes, '  ')).toBe(bikes);
  });

  it('returns nothing when no bike matches', () => {
    expect(filterStock(bikes, 'yamaha')).toEqual([]);
  });
});
