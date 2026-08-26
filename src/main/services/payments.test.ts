import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings, getSetting } from '../repositories/settings';
import { searchIndex } from '../repositories/searchIndex';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment, getAccount } from './payments';
import { grantExtension } from '../repositories/extensions';
import { listInstallmentsBySale } from '../repositories/installments';

const NOW = '2026-08-22T10:00:00.000Z';
const TODAY = '2026-11-20';
let db: Db;
let saleId: number;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);

  const customerId = createPerson(db, { name: 'Ali Raza' }, NOW);
  const [motorcycleId] = addMotorcycleBatch(
    db,
    {
      company: 'Honda', model: 'CD70',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }],
    NOW,
  );

  // Baqaya 25,500 => three installments of 8,500 due 5 Sep, 5 Oct, 5 Nov.
  ({ saleId } = createSale(
    db,
    {
      khataNumber: '1042',
      type: 'installment',
      motorcycleId: motorcycleId!,
      customerId,
      salePrice: 185000,
      advanceAmount: 159500,
      saleDate: '2026-08-05',
      method: 'cash',
      firstDueDate: '2026-09-05',
      dueDay: 5,
      installmentAmount: 8500,
    },
    NOW,
  ));
});

describe('recordPayment', () => {
  it('assigns the next receipt number', () => {
    // R-0001 went to the advance.
    const result = recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T14:30:00.000Z' },
      TODAY,
    );
    expect(result.receiptNo).toBe('R-0002');
  });

  it('clears the oldest installment first', () => {
    recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T14:30:00.000Z' },
      TODAY,
    );

    const account = getAccount(db, saleId, TODAY);
    expect(account.installments[0]!.status).toBe('paid');
    expect(account.installments[1]!.status).toBe('overdue');
    expect(account.outstanding).toBe(17000);
  });

  it('spills a large payment across several installments', () => {
    const { account } = recordPayment(
      db,
      { saleId, amount: 20000, method: 'cash', paidAt: '2026-11-01T10:00:00.000Z' },
      TODAY,
    );

    expect(account.installments[0]!.status).toBe('paid');
    expect(account.installments[1]!.status).toBe('paid');
    expect(account.installments[2]!.allocated).toBe(3000);
    expect(account.outstanding).toBe(5500);
  });

  it('leaves a partial payment attached to the installment it fell short on', () => {
    const { account } = recordPayment(
      db,
      { saleId, amount: 3000, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );

    expect(account.installments[0]!.allocated).toBe(3000);
    expect(account.installments[0]!.shortfall).toBe(5500);
    expect(account.installments[0]!.status).toBe('overdue');
  });

  it('records a surplus as unapplied credit', () => {
    const { account } = recordPayment(
      db,
      { saleId, amount: 30000, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );

    expect(account.outstanding).toBe(0);
    expect(account.unappliedCredit).toBe(4500);
    expect(account.isComplete).toBe(true);
  });

  it('stops the account being a defaulter once arrears are cleared', () => {
    expect(getAccount(db, saleId, TODAY).isDefaulter).toBe(true);

    recordPayment(
      db,
      { saleId, amount: 25500, method: 'cash', paidAt: '2026-11-20T10:00:00.000Z' },
      TODAY,
    );

    expect(getAccount(db, saleId, TODAY).isDefaulter).toBe(false);
  });

  it('makes the receipt findable by number', () => {
    const { receiptNo } = recordPayment(
      db,
      { saleId, amount: 8500, method: 'bank', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );

    const hits = searchIndex(db, receiptNo);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.saleId).toBe(saleId);
  });

  it('rejects a payment on an unknown sale and burns no receipt number', () => {
    const before = getSetting(db, 'receipt_counter');

    expect(() =>
      recordPayment(
        db,
        { saleId: 999, amount: 8500, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
        TODAY,
      ),
    ).toThrow('Sale 999 not found');

    expect(getSetting(db, 'receipt_counter')).toBe(before);
  });

  it('rejects a zero payment', () => {
    expect(() =>
      recordPayment(
        db,
        { saleId, amount: 0, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
        TODAY,
      ),
    ).toThrow('Payment must be at least 1 rupee');
  });

  it('rejects a negative payment and burns no receipt number', () => {
    const before = getSetting(db, 'receipt_counter');

    expect(() =>
      recordPayment(
        db,
        { saleId, amount: -100, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
        TODAY,
      ),
    ).toThrow('Payment must be at least 1 rupee');

    expect(getSetting(db, 'receipt_counter')).toBe(before);
  });
});

describe('getAccount', () => {
  it('returns the sale with its motorcycle and people attached', () => {
    const account = getAccount(db, saleId, TODAY);

    expect(account.sale.khataNumber).toBe('1042');
    expect(account.motorcycle.engineNo).toBe('ENG-1');
    expect(account.customer.name).toBe('Ali Raza');
    expect(account.guarantor).toBeNull();
  });

  it('includes the advance in the payment ledger', () => {
    const account = getAccount(db, saleId, TODAY);

    expect(account.payments).toHaveLength(1);
    expect(account.payments[0]!.kind).toBe('advance');
    expect(account.payments[0]!.amount).toBe(159500);
  });

  it('counts every overdue installment as a missed payment', () => {
    const account = getAccount(db, saleId, TODAY);

    expect(account.missedCount).toBe(3);
    expect(account.outstanding).toBe(25500);
  });

  it('throws for an unknown sale', () => {
    expect(() => getAccount(db, 999, TODAY)).toThrow('Sale 999 not found');
  });
});

describe('getAccount payment timing', () => {
  it('marks the advance as having no due date to judge, since it clears no installment', () => {
    const account = getAccount(db, saleId, TODAY);

    expect(account.payments[0]!.kind).toBe('advance');
    expect(account.payments[0]!.dueDate).toBeNull();
    expect(account.payments[0]!.timing).toBeNull();
  });

  it('marks a payment made on the due date as on time', () => {
    recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T14:30:00.000Z' },
      TODAY,
    );

    const account = getAccount(db, saleId, TODAY);
    const payment = account.payments.find((p) => p.kind === 'installment')!;

    expect(payment.dueDate).toBe('2026-09-05');
    expect(payment.timing).toBe('on_time');
  });

  it('marks a payment made after the due date as late', () => {
    recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-10T14:30:00.000Z' },
      TODAY,
    );

    const account = getAccount(db, saleId, TODAY);
    const payment = account.payments.find((p) => p.kind === 'installment')!;

    expect(payment.dueDate).toBe('2026-09-05');
    expect(payment.timing).toBe('late');
  });

  it('judges a payment spanning several installments against the oldest one', () => {
    // Clears installment 1 (due 5 Sep) and part of installment 2 (due 5 Oct); paid 20 Sep.
    recordPayment(
      db,
      { saleId, amount: 12000, method: 'cash', paidAt: '2026-09-20T10:00:00.000Z' },
      TODAY,
    );

    const account = getAccount(db, saleId, TODAY);
    const payment = account.payments.find((p) => p.kind === 'installment')!;

    expect(payment.dueDate).toBe('2026-09-05');
    expect(payment.timing).toBe('late');
  });
});

describe('getAccount with extensions', () => {
  it('uses the extended date as the effective due date', () => {
    const [first] = listInstallmentsBySale(db, saleId);
    grantExtension(db, {
      installmentId: first!.id, newDueDate: '2026-12-20', grantedOn: '2026-09-04',
    });

    const account = getAccount(db, saleId, TODAY);
    const row = account.installments[0]!;

    expect(row.effectiveDueDate).toBe('2026-12-20');
    expect(row.isExtended).toBe(true);
    expect(row.status).toBe('due');
  });

  it('drops the missed count when an overdue installment is extended', () => {
    expect(getAccount(db, saleId, TODAY).missedCount).toBe(3);

    const [first] = listInstallmentsBySale(db, saleId);
    grantExtension(db, {
      installmentId: first!.id, newDueDate: '2026-12-20', grantedOn: '2026-09-04',
    });

    expect(getAccount(db, saleId, TODAY).missedCount).toBe(2);
  });

  it('counts an extension whose new date has also passed', () => {
    const [first] = listInstallmentsBySale(db, saleId);
    grantExtension(db, {
      installmentId: first!.id, newDueDate: '2026-10-01', grantedOn: '2026-09-04',
    });

    expect(getAccount(db, saleId, TODAY).installments[0]!.status).toBe('overdue');
    expect(getAccount(db, saleId, TODAY).missedCount).toBe(3);
  });
});
