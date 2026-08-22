import { describe, it, expect } from 'vitest';
import { allocatePayment, type AllocationTarget } from './allocation';

/** #7 is 5,500 short; #8 and #9 untouched. */
const targets: AllocationTarget[] = [
  { installmentId: 7, amount: 8500, alreadyAllocated: 3000 },
  { installmentId: 8, amount: 8500, alreadyAllocated: 0 },
  { installmentId: 9, amount: 8500, alreadyAllocated: 0 },
];

describe('allocatePayment', () => {
  it('fills the oldest unpaid installment first, then spills forward', () => {
    expect(allocatePayment(20000, targets)).toEqual([
      { installmentId: 7, amount: 5500 },
      { installmentId: 8, amount: 8500 },
      { installmentId: 9, amount: 6000 },
    ]);
  });

  it('allocates the whole payment', () => {
    const drafts = allocatePayment(20000, targets);
    const total = drafts.reduce((sum, d) => sum + d.amount, 0);
    expect(total).toBe(20000);
  });

  it('stops when the payment runs out mid-installment', () => {
    expect(allocatePayment(2000, targets)).toEqual([
      { installmentId: 7, amount: 2000 },
    ]);
  });

  it('exactly clears one installment without touching the next', () => {
    expect(allocatePayment(5500, targets)).toEqual([
      { installmentId: 7, amount: 5500 },
    ]);
  });

  it('skips installments that are already fully paid', () => {
    const withPaid: AllocationTarget[] = [
      { installmentId: 5, amount: 8500, alreadyAllocated: 8500 },
      { installmentId: 6, amount: 8500, alreadyAllocated: 0 },
    ];
    expect(allocatePayment(3000, withPaid)).toEqual([
      { installmentId: 6, amount: 3000 },
    ]);
  });

  it('records the surplus as unapplied credit once every installment is covered', () => {
    const drafts = allocatePayment(30000, targets);
    expect(drafts).toEqual([
      { installmentId: 7, amount: 5500 },
      { installmentId: 8, amount: 8500 },
      { installmentId: 9, amount: 8500 },
      { installmentId: null, amount: 7500 },
    ]);
  });

  it('treats a payment on a fully settled schedule as pure credit', () => {
    const settled: AllocationTarget[] = [
      { installmentId: 1, amount: 8500, alreadyAllocated: 8500 },
    ];
    expect(allocatePayment(1000, settled)).toEqual([
      { installmentId: null, amount: 1000 },
    ]);
  });

  it('treats a cash sale with no schedule as pure credit', () => {
    expect(allocatePayment(1000, [])).toEqual([
      { installmentId: null, amount: 1000 },
    ]);
  });

  it('rejects a zero payment', () => {
    expect(() => allocatePayment(0, targets)).toThrow(
      'Payment must be at least 1 rupee',
    );
  });

  it('rejects a fractional payment', () => {
    expect(() => allocatePayment(100.5, targets)).toThrow(
      'Payment must be at least 1 rupee',
    );
  });
});
