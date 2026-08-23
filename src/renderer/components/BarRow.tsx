import type { JSX } from 'react';
import { Money } from './Money';

/** A CSS bar. No charting library — the app stays dependency-free. */
export function BarRow({
  label,
  value,
  max,
}: {
  label: string;
  value: number;
  max: number;
}): JSX.Element {
  // Guard the empty month: every value zero must not divide by zero.
  const width = max > 0 ? Math.round((value / max) * 100) : 0;

  return (
    <div className="bar-row">
      <span className="bar-label">{label}</span>
      <span className="bar-track">
        <span className="bar-fill" style={{ width: `${width}%` }} />
      </span>
      <span className="bar-value"><Money amount={value} /></span>
    </div>
  );
}
