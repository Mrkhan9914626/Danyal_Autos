import { describe, it, expect } from 'vitest';
import {
  clearedOnByInstallment,
  wasEverDefaulter,
  lateInstallmentCount,
  type AllocationEvent,
} from './defaulterHistory';

describe('clearedOnByInstallment', () => {
  it('clears an installment the day a single payment covers it in full', () => {
    const events: AllocationEvent[] = [{ installmentId: 1, amount: 8500, paidAt: '2026-06-05T10:00:00.000Z' }];

    expect(clearedOnByInstallment(events, { 1: 8500 })).toEqual({ 1: '2026-06-05' });
  });

  it('clears on the payment whose running total first reaches the amount', () => {
    const events: AllocationEvent[] = [
      { installmentId: 1, amount: 3000, paidAt: '2026-06-01T10:00:00.000Z' },
      { installmentId: 1, amount: 5500, paidAt: '2026-06-10T10:00:00.000Z' },
    ];

    expect(clearedOnByInstallment(events, { 1: 8500 })).toEqual({ 1: '2026-06-10' });
  });

  it('leaves an installment out when it never reaches its full amount', () => {
    const events: AllocationEvent[] = [{ installmentId: 1, amount: 3000, paidAt: '2026-06-01T10:00:00.000Z' }];

    expect(clearedOnByInstallment(events, { 1: 8500 })).toEqual({});
  });

  it('tracks each installment independently', () => {
    const events: AllocationEvent[] = [
      { installmentId: 1, amount: 8500, paidAt: '2026-06-05T10:00:00.000Z' },
      { installmentId: 2, amount: 4000, paidAt: '2026-07-05T10:00:00.000Z' },
    ];

    expect(clearedOnByInstallment(events, { 1: 8500, 2: 8500 })).toEqual({ 1: '2026-06-05' });
  });
});

describe('wasEverDefaulter', () => {
  it('is false when nothing was ever overdue', () => {
    const installments = [{ id: 1, amount: 8500, effectiveDueDate: '2026-06-05' }];
    const clearedOn = { 1: '2026-06-01' };

    expect(wasEverDefaulter(installments, clearedOn, '2026-08-01', 2)).toBe(false);
  });

  it('is false when only one installment is ever overdue at a time', () => {
    const installments = [
      { id: 1, amount: 8500, effectiveDueDate: '2026-05-05' },
      { id: 2, amount: 8500, effectiveDueDate: '2026-07-05' },
    ];
    // First cleared well before the second even comes due -- never overlap.
    const clearedOn = { 1: '2026-05-20', 2: '2026-07-25' };

    expect(wasEverDefaulter(installments, clearedOn, '2026-08-01', 2)).toBe(false);
  });

  it('is true when two installments were overdue at the same time, even after both later cleared', () => {
    const installments = [
      { id: 1, amount: 8500, effectiveDueDate: '2026-05-05' },
      { id: 2, amount: 8500, effectiveDueDate: '2026-06-05' },
    ];
    // Both sat overdue together between 2026-06-06 and 2026-07-01.
    const clearedOn = { 1: '2026-07-01', 2: '2026-07-01' };

    // "Today" is long after everything settled -- the overlap still happened.
    expect(wasEverDefaulter(installments, clearedOn, '2026-12-01', 2)).toBe(true);
  });

  it('counts an installment still unpaid as overdue through today', () => {
    const installments = [
      { id: 1, amount: 8500, effectiveDueDate: '2026-05-05' },
      { id: 2, amount: 8500, effectiveDueDate: '2026-06-05' },
    ];
    const clearedOn = {}; // Neither ever paid.

    expect(wasEverDefaulter(installments, clearedOn, '2026-08-01', 2)).toBe(true);
  });

  it('does not count an installment on the day it is due', () => {
    const installments = [{ id: 1, amount: 8500, effectiveDueDate: '2026-06-05' }];
    const clearedOn = {};

    expect(wasEverDefaulter(installments, clearedOn, '2026-06-05', 1)).toBe(false);
  });

  it('respects an extended due date when judging overlap', () => {
    const installments = [
      { id: 1, amount: 8500, effectiveDueDate: '2026-05-05' },
      // Extended well past when installment 1 clears, so they never overlap.
      { id: 2, amount: 8500, effectiveDueDate: '2026-09-05' },
    ];
    const clearedOn = { 1: '2026-07-01' };

    expect(wasEverDefaulter(installments, clearedOn, '2026-08-01', 2)).toBe(false);
  });
});

describe('lateInstallmentCount', () => {
  it('counts installments still overdue and unpaid as of today', () => {
    const installments = [
      { id: 1, amount: 8500, effectiveDueDate: '2026-05-05' },
      { id: 2, amount: 8500, effectiveDueDate: '2026-06-05' },
      { id: 3, amount: 8500, effectiveDueDate: '2026-09-05' },
    ];

    expect(lateInstallmentCount(installments, {}, '2026-08-01')).toBe(2);
  });

  it('keeps counting an installment that cleared late, even long after it settled', () => {
    const installments = [{ id: 1, amount: 8500, effectiveDueDate: '2026-05-05' }];
    const clearedOn = { 1: '2026-07-01' };

    expect(lateInstallmentCount(installments, clearedOn, '2027-01-01')).toBe(1);
  });

  it('does not count an installment that was paid on or before its due date', () => {
    const installments = [{ id: 1, amount: 8500, effectiveDueDate: '2026-05-05' }];
    const clearedOn = { 1: '2026-05-01' };

    expect(lateInstallmentCount(installments, clearedOn, '2027-01-01')).toBe(0);
  });
});
