import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings, getSetting } from '../repositories/settings';
import { searchIndex } from '../repositories/searchIndex';
import { createPerson } from './people';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment, getAccount, searchPayableAccounts } from './payments';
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

  it('records a surplus as unapplied credit once the overpayment is confirmed', () => {
    const { account } = recordPayment(
      db,
      { saleId, amount: 30000, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z', confirmOverpayment: true },
      TODAY,
    );

    expect(account.outstanding).toBe(0);
    expect(account.unappliedCredit).toBe(4500);
    expect(account.isComplete).toBe(true);
  });

  it('refuses a payment that exceeds the baqaya without confirmation, naming both figures', () => {
    const before = getSetting(db, 'receipt_counter');

    expect(() =>
      recordPayment(
        db,
        { saleId, amount: 2_500_000, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
        TODAY,
      ),
    ).toThrow('Rs 2,500,000 is more than the Rs 25,500 owed on this khata. Rs 2,474,500 would be left as unapplied credit');

    // No receipt burned and no credit parked — the whole attempt rolled back.
    expect(getSetting(db, 'receipt_counter')).toBe(before);
    expect(getAccount(db, saleId, TODAY).unappliedCredit).toBe(0);
  });

  it('still refuses a modest overpayment of the whole baqaya without confirmation', () => {
    expect(() =>
      recordPayment(
        db,
        { saleId, amount: 25_600, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
        TODAY,
      ),
    ).toThrow('Rs 25,600 is more than the Rs 25,500 owed');
  });

  it('allows exactly clearing the baqaya without needing confirmation', () => {
    const { account } = recordPayment(
      db,
      { saleId, amount: 25_500, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );

    expect(account.outstanding).toBe(0);
    expect(account.unappliedCredit).toBe(0);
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

describe('searchPayableAccounts', () => {
  function makeCashSale(): number {
    const customerId = createPerson(db, { name: 'Zafar Iqbal' }, NOW);
    const [motorcycleId] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CG125',
        costPrice: 200000, salePrice: 240000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-CASH', chassisNo: 'CHS-CASH' }],
      NOW,
    );
    return createSale(
      db,
      {
        type: 'cash',
        motorcycleId: motorcycleId!,
        customerId,
        salePrice: 240000,
        advanceAmount: 240000,
        saleDate: '2026-08-05',
        method: 'cash',
      },
      NOW,
    ).saleId;
  }

  it('offers an installment account that still owes money', () => {
    const hits = searchPayableAccounts(db, 'Ali Raza');

    expect(hits.map((h) => h.saleId)).toContain(saleId);
  });

  it('leaves out a cash sale, which was paid in full at the counter', () => {
    const cashSaleId = makeCashSale();

    expect(searchIndex(db, 'Zafar').some((h) => h.saleId === cashSaleId)).toBe(true);
    expect(searchPayableAccounts(db, 'Zafar')).toEqual([]);
  });

  it('leaves out an account once it is settled', () => {
    expect(searchPayableAccounts(db, 'Ali Raza').length).toBeGreaterThan(0);

    recordPayment(
      db,
      { saleId, amount: 25500, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );

    expect(searchPayableAccounts(db, 'Ali Raza')).toEqual([]);
  });

  it('returns one row per account when several receipts on it match', () => {
    // Two installments of the same size: both payments index the term "8500".
    recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );
    recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-10-05T10:00:00.000Z' },
      TODAY,
    );
    expect(searchIndex(db, '8500').length).toBe(2);

    const hits = searchPayableAccounts(db, '8500');

    expect(hits).toHaveLength(1);
    expect(hits[0]!.saleId).toBe(saleId);
  });

  it('labels a row with the account, not whichever receipt matched', () => {
    recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );

    const [hit] = searchPayableAccounts(db, 'R-0002');

    expect(hit!.label).toBe('Khata 1042 — Ali Raza');
    expect(hit!.entity).toBe('sale');
    expect(hit!.entityId).toBe(saleId);
  });

  it('collapses a sale and a payment that both match the same term', () => {
    // A payment of Rs 1,042 on khata 1042: the term matches both index rows.
    recordPayment(
      db,
      { saleId, amount: 1042, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );
    expect(searchIndex(db, '1042').length).toBe(2);

    const hits = searchPayableAccounts(db, '1042');

    expect(hits).toHaveLength(1);
    expect(hits[0]!.label).toBe('Khata 1042 — Ali Raza');
  });

  it('keeps separate accounts separate', () => {
    const customerId = createPerson(db, { name: 'Bilal Raza' }, NOW);
    const [motorcycleId] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-2', chassisNo: 'CHS-2' }],
      NOW,
    );
    const second = createSale(
      db,
      {
        khataNumber: '1043',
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
    );

    const hits = searchPayableAccounts(db, 'Raza');

    expect(hits.map((h) => h.saleId).sort()).toEqual([saleId, second.saleId].sort());
  });

  it('leaves out people, who are not accounts', () => {
    createPerson(db, { name: 'Nadia Bibi' }, NOW);

    expect(searchIndex(db, 'Nadia').length).toBeGreaterThan(0);
    expect(searchPayableAccounts(db, 'Nadia')).toEqual([]);
  });

  it('finds a payable account by the customer\'s CNIC or phone', () => {
    const customerId = createPerson(
      db,
      { name: 'Kamran Ali', cnic: '61101-1234567-1', phone: '0300-1234567' },
      NOW,
    );
    const [motorcycleId] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CD70',
        costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-3', chassisNo: 'CHS-3' }],
      NOW,
    );
    const sale = createSale(
      db,
      {
        khataNumber: '1044',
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
    );

    expect(searchPayableAccounts(db, '61101-1234567-1').map((h) => h.saleId)).toEqual([sale.saleId]);
    expect(searchPayableAccounts(db, '03001234567').map((h) => h.saleId)).toEqual([sale.saleId]);
  });

  it('leaves out a person with no sale even when their CNIC matches', () => {
    createPerson(db, { name: 'Nadia Bibi', cnic: '61101-9999999-9' }, NOW);

    expect(searchPayableAccounts(db, '61101-9999999-9')).toEqual([]);
  });
});

describe('recordPayment refuses accounts with nothing to collect', () => {
  it('rejects a payment against a cash sale', () => {
    const customerId = createPerson(db, { name: 'Zafar Iqbal' }, NOW);
    const [motorcycleId] = addMotorcycleBatch(
      db,
      {
        company: 'Honda', model: 'CG125',
        costPrice: 200000, salePrice: 240000, acquiredOn: '2026-08-01',
      },
      [{ engineNo: 'ENG-CASH', chassisNo: 'CHS-CASH' }],
      NOW,
    );
    const { saleId: cashSaleId } = createSale(
      db,
      {
        type: 'cash',
        motorcycleId: motorcycleId!,
        customerId,
        salePrice: 240000,
        advanceAmount: 240000,
        saleDate: '2026-08-05',
        method: 'cash',
      },
      NOW,
    );

    expect(() =>
      recordPayment(
        db,
        { saleId: cashSaleId, amount: 5000, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
        TODAY,
      ),
    ).toThrow('paid in full');
  });

  it('rejects a payment against a settled installment account', () => {
    recordPayment(
      db,
      { saleId, amount: 25500, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );
    expect(getAccount(db, saleId, TODAY).isComplete).toBe(true);

    expect(() =>
      recordPayment(
        db,
        { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-06T10:00:00.000Z' },
        TODAY,
      ),
    ).toThrow('already settled');
  });

  it('consumes no receipt number when it refuses', () => {
    recordPayment(
      db,
      { saleId, amount: 25500, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );
    const before = getSetting(db, 'receipt_counter');

    expect(() =>
      recordPayment(
        db,
        { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-06T10:00:00.000Z' },
        TODAY,
      ),
    ).toThrow();

    expect(getSetting(db, 'receipt_counter')).toBe(before);
  });

  it('still accepts a payment that only partly clears the account', () => {
    recordPayment(
      db,
      { saleId, amount: 25000, method: 'cash', paidAt: '2026-09-05T10:00:00.000Z' },
      TODAY,
    );

    expect(() =>
      recordPayment(
        db,
        { saleId, amount: 500, method: 'cash', paidAt: '2026-09-06T10:00:00.000Z' },
        TODAY,
      ),
    ).not.toThrow();
    expect(getAccount(db, saleId, TODAY).isComplete).toBe(true);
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

  it('judges a payment against the extended date, so an extension granted in time is honoured', () => {
    const [first] = listInstallmentsBySale(db, saleId);
    grantExtension(db, {
      installmentId: first!.id, newDueDate: '2026-09-20', grantedOn: '2026-09-04',
    });
    recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-18T14:30:00.000Z' },
      TODAY,
    );

    const account = getAccount(db, saleId, TODAY);
    const payment = account.payments.find((p) => p.kind === 'installment')!;

    expect(payment.dueDate).toBe('2026-09-20');
    expect(payment.timing).toBe('on_time');
  });

  it('still marks a payment late when it misses even the extended date', () => {
    const [first] = listInstallmentsBySale(db, saleId);
    grantExtension(db, {
      installmentId: first!.id, newDueDate: '2026-09-20', grantedOn: '2026-09-04',
    });
    recordPayment(
      db,
      { saleId, amount: 8500, method: 'cash', paidAt: '2026-09-25T14:30:00.000Z' },
      TODAY,
    );

    const account = getAccount(db, saleId, TODAY);
    const payment = account.payments.find((p) => p.kind === 'installment')!;

    expect(payment.dueDate).toBe('2026-09-20');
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

/**
 * Foreign keys keep these rows in place in normal use. Restoring a backup taken
 * before a record existed can still leave a sale pointing at nothing, and the
 * screen must be told why rather than handed a null to draw.
 */
describe('getAccount when a referenced record is missing', () => {
  /** The only way to reach the state: a restore, or a hand-edited file. */
  function deleteIgnoringForeignKeys(table: string, id: number): void {
    db.pragma('foreign_keys = OFF');
    db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
    db.pragma('foreign_keys = ON');
  }

  it('names the motorcycle rather than throwing a null reference', () => {
    const sale = getAccount(db, saleId, TODAY).sale;
    deleteIgnoringForeignKeys('motorcycles', sale.motorcycleId);

    expect(() => getAccount(db, saleId, TODAY)).toThrow(
      `Motorcycle ${sale.motorcycleId} is not on file`,
    );
  });

  it('names the customer rather than throwing a null reference', () => {
    const sale = getAccount(db, saleId, TODAY).sale;
    deleteIgnoringForeignKeys('people', sale.customerId);

    expect(() => getAccount(db, saleId, TODAY)).toThrow(
      `Customer ${sale.customerId} is not on file`,
    );
  });

  it('says what to do about it', () => {
    const sale = getAccount(db, saleId, TODAY).sale;
    deleteIgnoringForeignKeys('people', sale.customerId);

    expect(() => getAccount(db, saleId, TODAY)).toThrow(/Restore a backup to repair it/);
  });

  it('treats a sale with no guarantor as ordinary, not as a missing record', () => {
    expect(getAccount(db, saleId, TODAY).guarantor).toBeNull();
  });
});
