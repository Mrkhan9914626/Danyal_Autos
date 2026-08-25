import type { JSX, ReactNode } from 'react';

/** One column of a CollectionsChart. No charting library — the app stays dependency-free. */
export function ChartBar({
  label,
  tooltip,
  value,
  max,
  highlight = false,
}: {
  label: string;
  tooltip: ReactNode;
  value: number;
  max: number;
  highlight?: boolean;
}): JSX.Element {
  // Guard the empty period: every value zero must not divide by zero.
  const height = max > 0 ? Math.round((value / max) * 100) : 0;

  return (
    <div className={highlight ? 'chart-col chart-col-highlight' : 'chart-col'}>
      <div className="chart-bar" style={{ height: `${height}%` }}>
        <span className="chart-tooltip">{tooltip}</span>
      </div>
      <span className="chart-col-label">{label}</span>
    </div>
  );
}
