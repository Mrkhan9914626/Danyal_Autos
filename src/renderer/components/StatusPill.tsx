import type { JSX } from 'react';
import type { InstallmentStatus } from '../../main/domain/types';

const LABELS: Record<InstallmentStatus, string> = {
  paid: 'Paid',
  partial: 'Partial',
  due: 'Due',
  overdue: 'Overdue',
};

export function StatusPill({ status }: { status: InstallmentStatus }): JSX.Element {
  return <span className={`pill pill-${status}`}>{LABELS[status]}</span>;
}
