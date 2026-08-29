import { describe, it, expect } from 'vitest';
import { buildCollections, type CollectionCandidate } from './collections';
import type { AccountSummary } from './account';
import type { InstallmentStatus } from './types';

const TODAY = '2026-11-20';

function installment(
  number: number,
  dueDate: string,
  amount: number,
  allocated: number,
  status: InstallmentStatus,
  effectiveDueDate = dueDate,
) {
  return {
    id: number * 10,
    number,
    dueDate,
    effectiveDueDate,
    amount,
    allocated,
    shortfall: Math.max(0, amount - allocated),
    status,
    isExtended: effectiveDueDate !== dueDate,
  };
}

function account(overrides: Partial<AccountSummary> = {}): AccountSummary {
  return {
    installments: [],
    totalAllocated: 0,
    outstanding: 0,
    unappliedCredit: 0,
    missedCount: 0,
    isDefaulter: false,
    isComplete: false,
    nextDue: null,
    ...overrides,
  };
}

function candidate(
  saleId: number,
  name: string,
  acc: AccountSummary,
  extras: Partial<CollectionCandidate> = {},
): CollectionCandidate {
  return {
    saleId,
    khataNumber: String(1000 + saleId),
    saleType: 'installment',
    customerName: name,
    customerPhone: '0300-1234567',
    account: acc,
    dismissedUntil: null,
    lastCalledOn: null,
    ...extras,
  };
}

describe('buildCollections', () => {
  it('leaves out settled accounts', () => {
    const settled = account({ isComplete: true, outstanding: 0 });
    expect(buildCollections([candidate(1, 'Settled', settled)], TODAY)).toEqual([]);
  });

  it('leaves out accounts whose next payment is far off', () => {
    const acc = account({
      installments: [installment(1, '2027-03-05', 8500, 0, 'due')],
      outstanding: 8500,
    });
    expect(buildCollections([candidate(1, 'Far Off', acc)], TODAY)).toEqual([]);
  });

  it('includes an account due within the next week', () => {
    const acc = account({
      installments: [installment(1, '2026-11-25', 8500, 0, 'due')],
      outstanding: 8500,
    });
    const rows = buildCollections([candidate(1, 'Due Soon', acc)], TODAY);

    expect(rows).toHaveLength(1);
    expect(rows[0]!.bucket).toBe('dueSoon');
    expect(rows[0]!.nextDueDate).toBe('2026-11-25');
  });

  it('counts nothing as due now when the date has not arrived', () => {
    const acc = account({
      installments: [installment(1, '2026-11-25', 8500, 0, 'due')],
      outstanding: 8500,
    });
    expect(buildCollections([candidate(1, 'Due Soon', acc)], TODAY)[0]!.amountDueNow).toBe(0);
  });

  it('buckets an overdue account below the defaulter threshold as overdue', () => {
    const acc = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'overdue')],
      outstanding: 8500,
      missedCount: 1,
    });
    const rows = buildCollections([candidate(1, 'One Behind', acc)], TODAY);

    expect(rows[0]!.bucket).toBe('overdue');
    expect(rows[0]!.amountDueNow).toBe(8500);
  });

  it('buckets a flagged account as a defaulter', () => {
    const acc = account({
      installments: [
        installment(1, '2026-10-05', 8500, 0, 'overdue'),
        installment(2, '2026-11-05', 8500, 3000, 'overdue'),
      ],
      outstanding: 14000,
      missedCount: 2,
      isDefaulter: true,
    });
    const rows = buildCollections([candidate(1, 'Defaulter', acc)], TODAY);

    expect(rows[0]!.bucket).toBe('defaulter');
    expect(rows[0]!.amountDueNow).toBe(14000);
  });

  it('counts only what is due now, not the whole remaining balance', () => {
    const acc = account({
      installments: [
        installment(1, '2026-11-05', 8500, 0, 'overdue'),
        installment(2, '2026-12-05', 8500, 0, 'due'),
        installment(3, '2027-01-05', 8500, 0, 'due'),
      ],
      outstanding: 25500,
      missedCount: 1,
    });
    expect(buildCollections([candidate(1, 'Partly Behind', acc)], TODAY)[0]!.amountDueNow).toBe(8500);
  });

  it('keeps an extended account on the list, in its own bucket, with nothing due yet', () => {
    const acc = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'due', '2026-12-15')],
      outstanding: 8500,
      missedCount: 0,
    });
    const rows = buildCollections([candidate(1, 'Extended', acc)], TODAY);

    expect(rows).toHaveLength(1);
    expect(rows[0]!.bucket).toBe('extended');
    expect(rows[0]!.amountDueNow).toBe(0);
    expect(rows[0]!.nextDueDate).toBe('2026-12-15');
  });

  it('still counts an extended account as overdue when an earlier installment is unpaid', () => {
    const acc = account({
      installments: [
        installment(1, '2026-10-05', 8500, 0, 'overdue'),
        installment(2, '2026-11-05', 8500, 0, 'due', '2026-12-15'),
      ],
      outstanding: 17000,
      missedCount: 1,
    });
    const rows = buildCollections([candidate(1, 'Extended But Behind', acc)], TODAY);

    expect(rows[0]!.bucket).toBe('overdue');
    expect(rows[0]!.amountDueNow).toBe(8500);
  });

  it('returns an account to overdue once the extended date has passed', () => {
    const acc = account({
      installments: [installment(1, '2026-10-05', 8500, 0, 'overdue', '2026-11-10')],
      outstanding: 8500,
      missedCount: 1,
    });
    const rows = buildCollections([candidate(1, 'Extension Lapsed', acc)], TODAY);

    expect(rows[0]!.bucket).toBe('overdue');
    expect(rows[0]!.amountDueNow).toBe(8500);
  });

  it('does not park an account in extended over an installment that is already paid', () => {
    const acc = account({
      installments: [
        installment(1, '2026-11-05', 8500, 8500, 'paid', '2026-12-15'),
        installment(2, '2027-03-05', 8500, 0, 'due'),
      ],
      outstanding: 8500,
    });

    expect(buildCollections([candidate(1, 'Paid Extension', acc)], TODAY)).toEqual([]);
  });

  it('sorts extended accounts below the ones that still need chasing', () => {
    const extended = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'due', '2026-12-15')],
      outstanding: 8500,
    });
    const overdue = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'overdue')],
      outstanding: 8500,
      missedCount: 1,
    });

    const rows = buildCollections(
      [candidate(1, 'Extended', extended), candidate(2, 'Overdue', overdue)],
      TODAY,
    );

    expect(rows.map((r) => r.customerName)).toEqual(['Overdue', 'Extended']);
  });

  it('flags an account that carries an extension', () => {
    const acc = account({
      installments: [
        installment(1, '2026-10-05', 8500, 0, 'overdue'),
        installment(2, '2026-11-05', 8500, 0, 'due', '2026-11-24'),
      ],
      outstanding: 17000,
      missedCount: 1,
    });
    expect(buildCollections([candidate(1, 'Mixed', acc)], TODAY)[0]!.hasExtension).toBe(true);
  });

  it('marks a dismissed account without removing it', () => {
    const acc = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'overdue')],
      outstanding: 8500,
      missedCount: 1,
    });
    const rows = buildCollections(
      [candidate(1, 'Dismissed', acc, { dismissedUntil: '2026-12-31' })],
      TODAY,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]!.isDismissed).toBe(true);
  });

  it('carries the sale type through, so the panel can tell installment from muddat', () => {
    const acc = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'overdue')],
      outstanding: 8500,
      missedCount: 1,
    });
    const rows = buildCollections(
      [candidate(1, 'Muddat Sahib', acc, { saleType: 'muddat' })],
      TODAY,
    );

    expect(rows[0]!.saleType).toBe('muddat');
  });

  it('carries the last contact date through', () => {
    const acc = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'overdue')],
      outstanding: 8500,
      missedCount: 1,
    });
    const rows = buildCollections(
      [candidate(1, 'Called', acc, { lastCalledOn: '2026-11-18' })],
      TODAY,
    );

    expect(rows[0]!.lastCalledOn).toBe('2026-11-18');
  });

  it('sorts defaulters first, then overdue, then due soon', () => {
    const dueSoon = account({
      installments: [installment(1, '2026-11-22', 8500, 0, 'due')],
      outstanding: 8500,
    });
    const overdue = account({
      installments: [installment(1, '2026-11-05', 8500, 0, 'overdue')],
      outstanding: 8500,
      missedCount: 1,
    });
    const defaulter = account({
      installments: [
        installment(1, '2026-10-05', 8500, 0, 'overdue'),
        installment(2, '2026-11-05', 8500, 0, 'overdue'),
      ],
      outstanding: 17000,
      missedCount: 2,
      isDefaulter: true,
    });

    const rows = buildCollections(
      [
        candidate(1, 'Due Soon', dueSoon),
        candidate(2, 'Overdue', overdue),
        candidate(3, 'Defaulter', defaulter),
      ],
      TODAY,
    );

    expect(rows.map((r) => r.customerName)).toEqual(['Defaulter', 'Overdue', 'Due Soon']);
  });

  it('puts the biggest debt at the top within a bucket', () => {
    const small = account({
      installments: [installment(1, '2026-11-05', 3000, 0, 'overdue')],
      outstanding: 3000,
      missedCount: 1,
    });
    const large = account({
      installments: [installment(1, '2026-11-05', 12000, 0, 'overdue')],
      outstanding: 12000,
      missedCount: 1,
    });

    const rows = buildCollections(
      [candidate(1, 'Small', small), candidate(2, 'Large', large)],
      TODAY,
    );

    expect(rows.map((r) => r.customerName)).toEqual(['Large', 'Small']);
  });

  it('honours a custom due-soon window', () => {
    const acc = account({
      installments: [installment(1, '2026-12-10', 8500, 0, 'due')],
      outstanding: 8500,
    });

    expect(buildCollections([candidate(1, 'Later', acc)], TODAY)).toEqual([]);
    expect(buildCollections([candidate(1, 'Later', acc)], TODAY, 30)).toHaveLength(1);
  });
});
