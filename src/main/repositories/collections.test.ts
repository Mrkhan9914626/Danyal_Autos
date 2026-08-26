import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { insertPerson } from './people';
import { insertMotorcycle } from './motorcycles';
import { insertSale } from './sales';
import { logCall, listCallsBySale, lastCallBySaleId } from './collectionCalls';
import { dismissAlert, activeDismissalBySaleId } from './dismissals';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;
let saleId: number;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);

  const customerId = insertPerson(db, { name: 'Ali Raza' }, NOW);
  const motorcycleId = insertMotorcycle(
    db,
    {
      company: 'Honda', model: 'CD70', engineNo: 'ENG-1', chassisNo: 'CHS-1',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    NOW,
  );
  saleId = insertSale(
    db,
    {
      khataNumber: '1042', type: 'installment', motorcycleId, customerId,
      salePrice: 185000, advanceAmount: 160000, openingBaqaya: 25000,
      saleDate: '2026-08-05', dueDay: 5,
    },
    NOW,
  );
});

describe('collection calls', () => {
  it('logs a call with its outcome', () => {
    logCall(db, {
      saleId, calledOn: '2026-11-20', outcome: 'promised', notes: 'will pay Friday',
    });

    const calls = listCallsBySale(db, saleId);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.outcome).toBe('promised');
    expect(calls[0]!.notes).toBe('will pay Friday');
  });

  it('lists calls newest first so the latest is on top', () => {
    logCall(db, { saleId, calledOn: '2026-11-10', outcome: 'no_answer' });
    logCall(db, { saleId, calledOn: '2026-11-20', outcome: 'promised' });

    expect(listCallsBySale(db, saleId).map((c) => c.calledOn)).toEqual([
      '2026-11-20',
      '2026-11-10',
    ]);
  });

  it('reports the most recent contact date per sale', () => {
    logCall(db, { saleId, calledOn: '2026-11-10', outcome: 'no_answer' });
    logCall(db, { saleId, calledOn: '2026-11-20', outcome: 'promised' });

    expect(lastCallBySaleId(db)).toEqual({ [saleId]: '2026-11-20' });
  });

  it('reports nothing for a sale never called', () => {
    expect(lastCallBySaleId(db)).toEqual({});
  });

  it('rejects an outcome outside the allowed set', () => {
    expect(() =>
      // @ts-expect-error deliberately invalid outcome
      logCall(db, { saleId, calledOn: '2026-11-20', outcome: 'shouted' }),
    ).toThrow(/CHECK constraint failed/);
  });
});

describe('dismissals', () => {
  it('hides an account until the chosen date', () => {
    dismissAlert(db, {
      saleId, until: '2026-12-01', reason: 'owner said leave him', madeOn: '2026-11-20',
    });

    expect(activeDismissalBySaleId(db, '2026-11-25')).toEqual({ [saleId]: '2026-12-01' });
  });

  it('stops hiding once the date passes', () => {
    dismissAlert(db, { saleId, until: '2026-12-01', madeOn: '2026-11-20' });

    expect(activeDismissalBySaleId(db, '2026-12-02')).toEqual({});
  });

  it('still counts on the final day', () => {
    dismissAlert(db, { saleId, until: '2026-12-01', madeOn: '2026-11-20' });

    expect(activeDismissalBySaleId(db, '2026-12-01')).toEqual({ [saleId]: '2026-12-01' });
  });

  it('uses the latest dismissal when several exist', () => {
    dismissAlert(db, { saleId, until: '2026-12-01', madeOn: '2026-11-20' });
    dismissAlert(db, { saleId, until: '2027-01-15', madeOn: '2026-11-25' });

    expect(activeDismissalBySaleId(db, '2026-12-10')).toEqual({ [saleId]: '2027-01-15' });
  });

  it('keeps the debt record untouched', () => {
    dismissAlert(db, { saleId, until: '2026-12-01', madeOn: '2026-11-20' });

    const sale = db.prepare('SELECT opening_baqaya AS b FROM sales WHERE id = ?').get(saleId);
    expect(sale).toEqual({ b: 25000 });
  });

  it('uses the most recently made dismissal even if it shortens the period', () => {
    dismissAlert(db, { saleId, until: '2027-01-15', madeOn: '2026-11-20' });
    dismissAlert(db, { saleId, until: '2026-12-01', madeOn: '2026-11-25' });

    expect(activeDismissalBySaleId(db, '2026-11-26')).toEqual({ [saleId]: '2026-12-01' });
  });

  it('does not resurrect an older, longer dismissal once the latest one lapses', () => {
    dismissAlert(db, { saleId, until: '2027-01-15', madeOn: '2026-11-20' });
    dismissAlert(db, { saleId, until: '2026-12-01', madeOn: '2026-11-25' });

    // The shorter, more recent dismissal has now lapsed. Even though the
    // older dismissal's "until" (2027-01-15) is still in the future, it must
    // not come back to life -- the account should stay visible in collections.
    expect(activeDismissalBySaleId(db, '2026-12-02')).toEqual({});
  });
});
