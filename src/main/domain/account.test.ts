import { describe, it, expect } from 'vitest';
import { deriveAccount, type DeriveAccountInput } from './account';

const schedule = [
  { id: 5, number: 5, dueDate: '2026-04-05', amount: 8500 },
  { id: 6, number: 6, dueDate: '2026-05-05', amount: 8500 },
  { id: 7, number: 7, dueDate: '2026-06-05', amount: 8500 },
  { id: 8, number: 8, dueDate: '2026-07-05', amount: 8500 },
  { id: 9, number: 9, dueDate: '2026-09-05', amount: 8500 },
];

function input(overrides: Partial<DeriveAccountInput> = {}): DeriveAccountInput {
  return {
    installments: schedule,
    allocatedByInstallmentId: { 5: 8500, 6: 8500, 7: 3000 },
    unappliedCredit: 0,
    extensionsByInstallmentId: {},
    today: '2026-08-22',
    defaulterThreshold: 2,
    ...overrides,
  };
}

describe('deriveAccount statuses', () => {
  it('marks a fully allocated installment Paid', () => {
    const account = deriveAccount(input());
    expect(account.installments[0].status).toBe('paid');
  });

  it('marks a partly paid installment past its date Overdue, not Partial', () => {
    const account = deriveAccount(input());
    const seven = account.installments.find((i) => i.number === 7)!;
    expect(seven.status).toBe('overdue');
    expect(seven.shortfall).toBe(5500);
  });

  it('marks an untouched installment past its date Overdue', () => {
    const account = deriveAccount(input());
    expect(account.installments.find((i) => i.number === 8)!.status).toBe('overdue');
  });

  it('marks an untouched future installment Due', () => {
    const account = deriveAccount(input());
    expect(account.installments.find((i) => i.number === 9)!.status).toBe('due');
  });

  it('marks a partly paid future installment Partial', () => {
    const account = deriveAccount(
      input({ allocatedByInstallmentId: { 5: 8500, 6: 8500, 7: 8500, 8: 8500, 9: 2000 } }),
    );
    expect(account.installments.find((i) => i.number === 9)!.status).toBe('partial');
  });

  it('treats an installment due exactly today as not yet overdue', () => {
    const account = deriveAccount(
      input({ today: '2026-09-05', allocatedByInstallmentId: { 5: 8500, 6: 8500, 7: 8500, 8: 8500 } }),
    );
    expect(account.installments.find((i) => i.number === 9)!.status).toBe('due');
  });
});

describe('deriveAccount defaulters', () => {
  it('counts overdue installments, not overdue months', () => {
    expect(deriveAccount(input()).missedCount).toBe(2);
  });

  it('flags a defaulter at the threshold', () => {
    expect(deriveAccount(input()).isDefaulter).toBe(true);
  });

  it('does not flag a defaulter below the threshold', () => {
    expect(deriveAccount(input({ defaulterThreshold: 3 })).isDefaulter).toBe(false);
  });

  it('respects an extension that moves an installment into the future', () => {
    const account = deriveAccount(
      input({ extensionsByInstallmentId: { 8: '2026-09-20' } }),
    );
    const eight = account.installments.find((i) => i.number === 8)!;
    expect(eight.effectiveDueDate).toBe('2026-09-20');
    expect(eight.status).toBe('due');
    expect(eight.isExtended).toBe(true);
    expect(account.missedCount).toBe(1);
  });

  it('still counts an extension whose new date has also passed', () => {
    const account = deriveAccount(
      input({ extensionsByInstallmentId: { 8: '2026-08-01' } }),
    );
    expect(account.installments.find((i) => i.number === 8)!.status).toBe('overdue');
    expect(account.missedCount).toBe(2);
  });

  it('prefers a Muddat-edited due date over a stale extension that no longer leads', () => {
    // Installment 8 was extended from 2026-07-05 to 2026-08-10, then later a
    // Muddat edit renegotiated its due date straight to 2026-08-25 without
    // touching the extensions table. The edited date is later than the
    // extension, so it must win and the extension must no longer count.
    const editedSchedule = schedule.map((row) =>
      row.id === 8 ? { ...row, dueDate: '2026-08-25' } : row,
    );
    const account = deriveAccount(
      input({
        installments: editedSchedule,
        extensionsByInstallmentId: { 8: '2026-08-10' },
      }),
    );
    const eight = account.installments.find((i) => i.number === 8)!;
    expect(eight.effectiveDueDate).toBe('2026-08-25');
    expect(eight.isExtended).toBe(false);
  });
});

describe('deriveAccount balances', () => {
  it('sums the schedule', () => {
    expect(deriveAccount(input()).scheduleTotal).toBe(42500);
  });

  it('reports what is still outstanding', () => {
    expect(deriveAccount(input()).outstanding).toBe(22500);
  });

  it('reports the next installment awaiting money', () => {
    expect(deriveAccount(input()).nextDue!.number).toBe(7);
  });

  it('is not complete while money is outstanding', () => {
    expect(deriveAccount(input()).isComplete).toBe(false);
  });

  it('is complete when every installment is covered', () => {
    const account = deriveAccount(
      input({
        allocatedByInstallmentId: { 5: 8500, 6: 8500, 7: 8500, 8: 8500, 9: 8500 },
      }),
    );
    expect(account.isComplete).toBe(true);
    expect(account.outstanding).toBe(0);
    expect(account.missedCount).toBe(0);
    expect(account.nextDue).toBeNull();
  });

  it('treats a cash sale with no schedule as complete', () => {
    const account = deriveAccount(
      input({ installments: [], allocatedByInstallmentId: {} }),
    );
    expect(account.isComplete).toBe(true);
    expect(account.outstanding).toBe(0);
  });

  it('carries unapplied credit through untouched', () => {
    expect(deriveAccount(input({ unappliedCredit: 7500 })).unappliedCredit).toBe(7500);
  });
});
