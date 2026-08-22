export interface AllocationTarget {
  installmentId: number;
  amount: number;
  alreadyAllocated: number;
}

export interface AllocationDraft {
  /** `null` means unapplied credit on the sale. */
  installmentId: number | null;
  amount: number;
}

/**
 * Oldest unpaid installment first, spilling forward. `targets` must arrive
 * sorted by installment number. Anything left after the final installment
 * becomes unapplied credit.
 */
export function allocatePayment(
  paymentAmount: number,
  targets: AllocationTarget[],
): AllocationDraft[] {
  if (!Number.isInteger(paymentAmount) || paymentAmount < 1) {
    throw new Error('Payment must be at least 1 rupee');
  }

  const drafts: AllocationDraft[] = [];
  let remaining = paymentAmount;

  for (const target of targets) {
    if (remaining === 0) break;

    const shortfall = target.amount - target.alreadyAllocated;
    if (shortfall <= 0) continue;

    const applied = Math.min(shortfall, remaining);
    drafts.push({ installmentId: target.installmentId, amount: applied });
    remaining -= applied;
  }

  if (remaining > 0) {
    drafts.push({ installmentId: null, amount: remaining });
  }
  return drafts;
}
