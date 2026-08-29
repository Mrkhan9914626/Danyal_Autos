import type { JSX, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { api } from '../ipc';
import { Money } from './Money';
import { ChartBar } from './ChartBar';
import type { ChartMode } from '../../main/domain/types';
import type { ChartBar as ChartBarData } from '../../main/domain/dashboard';
import { todayLocal } from '../today';

const MODES: ChartMode[] = ['week', 'month', 'year'];
const MODE_LABELS: Record<ChartMode, string> = { week: 'Week', month: 'Month', year: 'Year' };
const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Indexed by `Date.getUTCDay()`: 0 = Sunday .. 6 = Saturday. */
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const FULL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY = /^(\d{4})-(\d{2})$/;

function today(): string {
  return todayLocal();
}

/**
 * The renderer never imports runtime code from `main/domain` — only types —
 * since main-process code isn't meant to ship in the renderer bundle. These
 * mirror `addDays` / `addMonthsClamped` / `mondayOnOrBefore` in
 * `main/domain/dates.ts`. Regex capture groups (not `split('-').map(Number)`)
 * so every field is a plain `number`, not `number | undefined`, under this
 * project's `noUncheckedIndexedAccess`.
 */
function parseDate(date: string): { y: number; m: number; d: number } {
  const match = FULL_DATE.exec(date)!;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

/** For a `"YYYY-MM"` year-mode bar key. */
function parseMonthKey(key: string): { y: number; m: number } {
  const match = MONTH_KEY.exec(key)!;
  return { y: Number(match[1]), m: Number(match[2]) };
}

function addDaysLocal(date: string, days: number): string {
  const { y, m, d } = parseDate(date);
  const shifted = new Date(Date.UTC(y, m - 1, d) + days * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

function addMonthsLocal(date: string, months: number): string {
  const { y, m, d } = parseDate(date);
  const zeroBased = m - 1 + months;
  const targetYear = y + Math.floor(zeroBased / 12);
  const targetMonth = ((zeroBased % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDay);
  return new Date(Date.UTC(targetYear, targetMonth, clampedDay)).toISOString().slice(0, 10);
}

function mondayOnOrBeforeLocal(date: string): string {
  const { y, m, d } = parseDate(date);
  const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDaysLocal(date, -((dayOfWeek + 6) % 7));
}

function stepAnchor(anchor: string, mode: ChartMode, direction: 1 | -1): string {
  if (mode === 'week') return addDaysLocal(anchor, 7 * direction);
  if (mode === 'month') return addMonthsLocal(anchor, direction);
  return addMonthsLocal(anchor, 12 * direction);
}

function isCurrentPeriod(anchor: string, mode: ChartMode, todayIso: string): boolean {
  if (mode === 'week') return mondayOnOrBeforeLocal(anchor) === mondayOnOrBeforeLocal(todayIso);
  if (mode === 'month') return anchor.slice(0, 7) === todayIso.slice(0, 7);
  return anchor.slice(0, 4) === todayIso.slice(0, 4);
}

function isHighlighted(mode: ChartMode, key: string, todayIso: string): boolean {
  if (mode === 'year') return key === todayIso.slice(0, 7);
  return key === todayIso;
}

/** "Mar 9, 2026" — used for the Week-mode period label, where both ends need the year. */
function periodDateLabel(date: string): string {
  const { y, m, d } = parseDate(date);
  return `${MONTH_LABELS[m - 1]!} ${d}, ${y}`;
}

/** "Mon, Mar 9" — used in bar tooltips, where the weekday matters more than the year. */
function tooltipDateLabel(date: string): string {
  const { y, m, d } = parseDate(date);
  const weekday = WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
  return `${weekday}, ${MONTH_LABELS[m - 1]!} ${d}`;
}

function periodLabel(mode: ChartMode, bars: ChartBarData[], anchor: string): string {
  if (mode === 'week' && bars.length === 7) {
    return `${periodDateLabel(bars[0]!.key)} – ${periodDateLabel(bars[6]!.key)}`;
  }
  if (mode === 'month') {
    const { y, m } = parseDate(anchor);
    return `${MONTH_NAMES[m - 1]!} ${y}`;
  }
  return anchor.slice(0, 4);
}

function barLabel(mode: ChartMode, key: string, index: number): string {
  if (mode === 'week') return WEEKDAY_LABELS[index]!;
  if (mode === 'month') return String(Number(key.slice(8)));
  return MONTH_LABELS[Number(key.slice(5, 7)) - 1]!;
}

function barTooltip(mode: ChartMode, bar: ChartBarData, highlighted: boolean): ReactNode {
  const suffix = highlighted ? (mode === 'year' ? ' · current' : ' · today') : '';
  if (mode === 'year') {
    const { y, m } = parseMonthKey(bar.key);
    return (
      <>
        <Money amount={bar.value} /> · {MONTH_NAMES[m - 1]!} {y}
        {suffix}
      </>
    );
  }
  return (
    <>
      <Money amount={bar.value} /> · {tooltipDateLabel(bar.key)}
      {suffix}
    </>
  );
}

/**
 * Bars are kept together with the mode and anchor they were fetched for.
 * Clicking a mode button changes `mode` immediately, but the matching bars
 * only arrive a tick later — and a year-mode label on a `YYYY-MM-DD` key (or
 * a day label on a `YYYY-MM` one) throws mid-render and blanks the window.
 * Rendering only ever from this triple keeps keys and formatters in step.
 */
interface LoadedChart {
  mode: ChartMode;
  anchor: string;
  bars: ChartBarData[];
}

export function CollectionsChart(): JSX.Element {
  const [mode, setMode] = useState<ChartMode>('month');
  const [anchor, setAnchor] = useState(today);
  const [loaded, setLoaded] = useState<LoadedChart | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    async function load(): Promise<void> {
      try {
        const result = await api.getCollectionsChart({ mode, anchor });
        if (!cancelled) {
          setLoaded({ mode, anchor, bars: result.bars });
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();

    return () => {
      cancelled = true;
    };
  }, [mode, anchor]);

  const todayIso = today();
  // Navigation reflects where the user has moved to, not what has loaded yet,
  // so the arrows stay responsive while a period is in flight.
  const current = isCurrentPeriod(anchor, mode, todayIso);
  const bars = loaded?.bars ?? [];
  const max = Math.max(...bars.map((b) => b.value), 0);
  const total = bars.reduce((sum, b) => sum + b.value, 0);

  return (
    <div className="dash-panel collections-panel">
      <div className="collections-header">
        <h3>Collections</h3>
        <div className="mode-toggle" role="group" aria-label="Chart period">
          {MODES.map((m) => (
            <button
              key={m}
              type="button"
              className={m === mode ? 'mode-toggle-btn mode-toggle-btn-active' : 'mode-toggle-btn'}
              onClick={() => setMode(m)}
            >
              {MODE_LABELS[m]}
            </button>
          ))}
        </div>
      </div>

      <div className="chart-nav">
        <div className="chart-nav-left">
          <button
            type="button"
            className="chart-nav-btn"
            aria-label="Previous period"
            onClick={() => setAnchor((a) => stepAnchor(a, mode, -1))}
          >
            ‹
          </button>
          <span className="chart-period-label">
            {loaded ? periodLabel(loaded.mode, loaded.bars, loaded.anchor) : '…'}
          </span>
          <button
            type="button"
            className="chart-nav-btn"
            aria-label="Next period"
            disabled={current}
            onClick={() => setAnchor((a) => stepAnchor(a, mode, 1))}
          >
            ›
          </button>
          {!current && (
            <button type="button" className="chart-today-link" onClick={() => setAnchor(todayIso)}>
              Today
            </button>
          )}
        </div>
        <div className="chart-total">
          Total <strong><Money amount={total} /></strong>
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      {loaded && (
        <div className={loading ? 'column-chart column-chart-loading' : 'column-chart'}>
          {loaded.bars.map((bar, index) => (
            <ChartBar
              key={bar.key}
              label={barLabel(loaded.mode, bar.key, index)}
              tooltip={barTooltip(loaded.mode, bar, isHighlighted(loaded.mode, bar.key, todayIso))}
              value={bar.value}
              max={max}
              highlight={isHighlighted(loaded.mode, bar.key, todayIso)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
