import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import {
  seedDefaultSettings,
  getSetting,
  setSetting,
  setManySettings,
  getAllSettings,
  nextReceiptNumber,
} from './settings';

let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);
});

describe('settings repository', () => {
  it('seeds the defaulter threshold at 2', () => {
    expect(getSetting(db, 'defaulter_threshold')).toBe('2');
  });

  it('seeds the receipt prefix and counter', () => {
    expect(getSetting(db, 'receipt_prefix')).toBe('R-');
    expect(getSetting(db, 'receipt_counter')).toBe('0');
  });

  it('seeds backup retention at 60', () => {
    expect(getSetting(db, 'backup_retention')).toBe('60');
  });

  it('overwrites a value', () => {
    setSetting(db, 'defaulter_threshold', '3');
    expect(getSetting(db, 'defaulter_threshold')).toBe('3');
  });

  it('does not clobber existing values when seeded again', () => {
    setSetting(db, 'receipt_prefix', 'RCP-');
    seedDefaultSettings(db);
    expect(getSetting(db, 'receipt_prefix')).toBe('RCP-');
  });

  it('throws for an unknown key rather than returning undefined', () => {
    expect(() => getSetting(db, 'nonsense')).toThrow('Unknown setting "nonsense"');
  });

  it('returns every setting as a map', () => {
    const all = getAllSettings(db);
    expect(all.receipt_prefix).toBe('R-');
    expect(all.defaulter_threshold).toBe('2');
  });
});

describe('setManySettings', () => {
  it('writes every entry', () => {
    setManySettings(db, [
      { key: 'showroom_name', value: 'Danyal Motors' },
      { key: 'defaulter_threshold', value: '3' },
    ]);

    expect(getSetting(db, 'showroom_name')).toBe('Danyal Motors');
    expect(getSetting(db, 'defaulter_threshold')).toBe('3');
  });

  it('rolls back every entry if one in the batch fails', () => {
    expect(() =>
      setManySettings(db, [
        { key: 'showroom_name', value: 'Danyal Motors' },
        // `value` is NOT NULL at the schema level, so this throws mid-batch.
        { key: 'defaulter_threshold', value: null as unknown as string },
      ]),
    ).toThrow();

    // Nothing from the batch took effect, including the entry before the bad one.
    expect(getSetting(db, 'showroom_name')).toBe('');
    expect(getSetting(db, 'defaulter_threshold')).toBe('2');
  });
});

describe('nextReceiptNumber', () => {
  it('starts at one and pads to four digits', () => {
    expect(nextReceiptNumber(db)).toBe('R-0001');
  });

  it('increments on each call', () => {
    expect(nextReceiptNumber(db)).toBe('R-0001');
    expect(nextReceiptNumber(db)).toBe('R-0002');
    expect(nextReceiptNumber(db)).toBe('R-0003');
  });

  it('honours a changed prefix', () => {
    setSetting(db, 'receipt_prefix', 'RCP-');
    expect(nextReceiptNumber(db)).toBe('RCP-0001');
  });

  it('keeps counting past four digits', () => {
    setSetting(db, 'receipt_counter', '9999');
    expect(nextReceiptNumber(db)).toBe('R-10000');
  });

  it('consumes no number when the surrounding transaction rolls back', () => {
    expect(nextReceiptNumber(db)).toBe('R-0001');

    expect(() =>
      db.transaction(() => {
        nextReceiptNumber(db);
        throw new Error('payment failed');
      })(),
    ).toThrow('payment failed');

    // R-0002 was rolled back, so the next real payment gets it.
    expect(nextReceiptNumber(db)).toBe('R-0002');
  });
});
