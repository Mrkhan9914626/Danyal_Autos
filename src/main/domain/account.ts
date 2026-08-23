import type { IsoDate, InstallmentStatus } from './types';
import { isOnOrBefore } from './dates';
import { sumRupees } from './money';

export interface InstallmentInput {
  id: number;
  number: number;
  dueDate: IsoDate;
  amount: number;
}

export interface DeriveAccountInput {
  installments: InstallmentInput[];
  allocatedByInstallmentId: Record<number, number>;
  unappliedCredit: number;
  extensionsByInstallmentId: Record<number, IsoDate>;
  today: IsoDate;
  defaulterThreshold: number;
}

export interface InstallmentView {
  id: number;
  number: number;
  dueDate: IsoDate;
  effectiveDueDate: IsoDate;
  amount: number;
  allocated: number;
  shortfall: number;
  status: InstallmentStatus;
  isExtended: boolean;
}

export interface AccountSummary {
  installments: InstallmentView[];
  scheduleTotal: number;
  totalAllocated: number;
  outstanding: number;
  unappliedCredit: number;
  missedCount: number;
  isDefaulter: boolean;
  isComplete: boolean;
  nextDue: InstallmentView | null;
}

function statusOf(
  amount: number,
  allocated: number,
  effectiveDueDate: IsoDate,
  today: IsoDate,
): InstallmentStatus {
  if (allocated >= amount) return 'paid';

  const datePassed = !isOnOrBefore(today, effectiveDueDate);
  if (datePassed) return 'overdue';

  return allocated > 0 ? 'partial' : 'due';
}

/**
 * Nothing here is stored. Status, missed count and outstanding balance are
 * recomputed from schedule rows, allocations and today's date on every read,
 * so they can never go stale while the app sits closed.
 */
export function deriveAccount(input: DeriveAccountInput): AccountSummary {
  const {
    installments,
    allocatedByInstallmentId,
    unappliedCredit,
    extensionsByInstallmentId,
    today,
    defaulterThreshold,
  } = input;

  const views: InstallmentView[] = installments.map((row) => {
    const allocated = allocatedByInstallmentId[row.id] ?? 0;
    const extension = extensionsByInstallmentId[row.id];
    const effectiveDueDate =
      extension !== undefined && extension > row.dueDate ? extension : row.dueDate;

    return {
      id: row.id,
      number: row.number,
      dueDate: row.dueDate,
      effectiveDueDate,
      amount: row.amount,
      allocated,
      shortfall: Math.max(0, row.amount - allocated),
      status: statusOf(row.amount, allocated, effectiveDueDate, today),
      isExtended: extension !== undefined && extension > row.dueDate,
    };
  });

  const scheduleTotal = sumRupees(views.map((v) => v.amount));
  const totalAllocated = sumRupees(views.map((v) => Math.min(v.allocated, v.amount)));
  const outstanding = sumRupees(views.map((v) => v.shortfall));
  const missedCount = views.filter((v) => v.status === 'overdue').length;

  return {
    installments: views,
    scheduleTotal,
    totalAllocated,
    outstanding,
    unappliedCredit,
    missedCount,
    isDefaulter: missedCount >= defaulterThreshold,
    isComplete: outstanding === 0,
    nextDue: views.find((v) => v.status !== 'paid') ?? null,
  };
}
