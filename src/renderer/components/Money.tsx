import type { JSX } from 'react';
import { formatRupees } from '../../main/domain/money';

export function Money({ amount }: { amount: number }): JSX.Element {
  return <span className="money">Rs {formatRupees(amount)}</span>;
}
