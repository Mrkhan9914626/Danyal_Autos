# Dashboard Collections Chart — Design

**Date:** 2026-08-25
**Status:** Approved

---

## 1. Context and shape

The Dashboard currently has two separate panels below the four stat cards:

- **"Collections Day by Day"** — one horizontal bar per day of the *current* calendar month
  only, fed by `dailyBreakdown` on `DashboardView`.
- **"Monthly History"** — one horizontal bar per month, for the last 6/12/24 months (a rolling
  window picked from a dropdown), fed by `history` on `DashboardView`.

Both are drawn by the same `BarRow` component (label + horizontal track + fill + value), only
used on this screen.

The owner asked for these two panels to look better, then — mid-brainstorm — proposed something
better than a cosmetic pass: **one chart that switches between Week, Month, and Year**, rather
than two fixed panels. This spec replaces both panels with a single "Collections" panel built
around that idea, confirmed against interactive mockups during design:

- **Week** — 7 bars, one per day, Monday–Sunday.
- **Month** — one bar per day of the shown month (this is what "Collections Day by Day"
  already does today, just no longer locked to the current month).
- **Year** — 12 bars, one per month of the shown calendar year (replaces the rolling 6/12/24
  window with a fixed, one-year-at-a-time view).

All three share the same chart rendering — only the data bucket (day vs. month), the bar count,
and the label/tooltip formatting change.

Decisions taken during design:

| Decision | Choice | Reason |
| --- | --- | --- |
| Panel structure | One "Collections" panel replaces both existing panels | The owner's own proposal — one chart, one toggle, instead of two fixed panels. |
| Toggle | Segmented control: Week / Month / Year | Matches the existing pill-active visual language already used for the sidebar nav (`.nav-item-active`). |
| Navigation | Prev/Next arrows step by one period (7 days / 1 month / 1 year); a "Today" link jumps back to the current period | The business already has multi-year imported history (CSV import); a fixed "current period only" view would make that unreachable from this chart. |
| Next / Today availability | Both disabled once the visible window already contains today | There's nothing to step forward into; avoids dead clicks. Prev is never disabled — history can always be paged back through. |
| Bar values | Hover tooltip only, on every bar in every mode | Confirmed during design (owner picked "hover to reveal" for what was then the monthly panel); kept consistent across all three modes rather than mixing always-visible and hover-only bars. |
| Day labels (Month mode) | Every day gets a number under its bar (dense, not sparse) | Confirmed during design over the sparse (every-5th-day) alternative. |
| Week start | Monday | No existing convention in the codebase; Monday matches the local work week (Fri/Sat or Sat/Sun weekend, Monday start). Flagging this default explicitly — easy to flip to Sunday if wrong. |
| Period total | Sum of the visible bars, shown in the panel header | Cheap (client-side reduce over what's already fetched), and gives Week/Year a total the way the stat cards already do for Today/Month. |
| Zero-value bars | Still drawn, with a small minimum-height sliver, hoverable | Matches existing behavior ("draws a zero-width bar for an empty day rather than omitting it") — nothing is silently hidden. |

---

## 2. Architecture

Follows the existing layering (`ipc` → `services` → `domain` + `repositories` → `db`).

### 2.1 Domain layer (`src/main/domain/dashboard.ts`)

`dailyBreakdown` comes out of `DashboardFigures` entirely — it fed only the old daily panel, and
nothing else on the dashboard (the `today`/`month` stat totals are computed from payments
directly, not from the daily breakdown). `history` comes out of `DashboardView` the same way.

```ts
export interface DashboardFigures {
  expectedProfit: number;
  capitalTiedUp: number;
  today: PeriodTotals;
  month: PeriodTotals;
}
// dailyBreakdown removed — moved to the chart-specific query below.

export interface DashboardView extends DashboardFigures {
  activeSaleCount: number;
}
// history removed — moved to the chart-specific query below.
```

`PeriodTotals`, `DayTotal`, and `MonthTotals` stay — they're still the return shapes used
internally by the functions below.

New/changed pure functions:

```ts
export function computeDailyBreakdown(payments: PaymentInput[], monthKey: string): DayTotal[]
// Existing `everyDayOf` + per-day totals logic, generalized: takes any "YYYY-MM",
// not just the current month. (Today's computeDashboard() called this inline with
// thisMonth only — that inline logic moves here.)

export function computeWeeklyBreakdown(payments: PaymentInput[], weekStart: IsoDate): DayTotal[]
// 7 entries, weekStart..weekStart+6.

export function computeYearlyBreakdown(payments: PaymentInput[], year: number): MonthTotals[]
// 12 entries, Jan..Dec of the given year. Same totalsFor() building block as
// the old computeMonthlyHistory, but a fixed calendar year instead of a rolling
// N-month window. computeMonthlyHistory is deleted — nothing else calls it.

export function computeCollectionsChart(
  payments: PaymentInput[],
  mode: ChartMode,
  anchor: IsoDate,
): ChartBar[]
// Dispatches to the three functions above based on mode:
//   week  -> weekStart = mondayOnOrBefore(anchor); computeWeeklyBreakdown
//   month -> monthKeyOf(anchor); computeDailyBreakdown
//   year  -> Number(anchor.slice(0, 4)); computeYearlyBreakdown
// then maps each result to { key, value } — key is the IsoDate for week/month
// bars, "YYYY-MM" for year bars. This is the one function the service layer calls.
```

`ChartMode` (`'week' | 'month' | 'year'`) and `ChartBar` (`{ key: string; value: number }`) are
new shared types, placed in `domain/types.ts` alongside `IsoDate`/`PaymentKind` since both the
IPC schema and the service layer need them.

### 2.2 Dates helper (`src/main/domain/dates.ts`)

```ts
export function addDays(from: IsoDate, days: number): IsoDate
export function mondayOnOrBefore(date: IsoDate): IsoDate
```

Both follow the existing `Date.UTC(...)`-based style already used by `daysInMonth`/
`addMonthsClamped` in this file, to stay consistent and avoid local-timezone drift.
`addMonthsClamped` (already exists) is reused as-is for month stepping; year stepping reuses it
too, called with `±12`.

### 2.3 Service layer (`src/main/services/dashboard.ts`)

`getDashboard` drops the `historyMonths` parameter — nothing it returns depends on it anymore:

```ts
export function getDashboard(db: Db, today: IsoDate): DashboardView
```

New function, same file:

```ts
export function getCollectionsChart(
  db: Db,
  mode: ChartMode,
  anchor: IsoDate,
): { bars: ChartBar[] } {
  return { bars: computeCollectionsChart(listAllPayments(db), mode, anchor) };
}
```

### 2.4 IPC layer

`schemas.ts`: `dashboardSchema` (currently just `{ historyMonths }`) is deleted — `dashboard:get`
takes no payload, so it uses the existing `noPayloadSchema`. New schema, reusing the existing
`isoDate` regex schema already used elsewhere in this file:

```ts
export const collectionsChartSchema = z.object({
  mode: z.enum(['week', 'month', 'year']),
  anchor: isoDate,
});
```

`ipc/index.ts`:

```ts
handle('dashboard:get', schemas.noPayloadSchema, () => getDashboard(db, today()));

handle('dashboard:getCollectionsChart', schemas.collectionsChartSchema, ({ mode, anchor }) =>
  getCollectionsChart(db, mode, anchor),
);
```

`preload.ts` / `renderer/ipc.ts`: add `getCollectionsChart`, drop the `historyMonths` payload
from `getDashboard`'s type, mirroring the pattern every other IPC method already follows.

### 2.5 Renderer

Two existing files disappear:

- **`components/BarRow.tsx`** — deleted. Nothing else imports it (verified — Dashboard.tsx is
  its only caller). The small `highlight` prop added to it earlier in this session goes with it.
- The two-panel JSX block in `Dashboard.tsx` — replaced by a single component.

New component, **`components/CollectionsChart.tsx`** — owns all state and behavior for the
panel: `mode` (`ChartMode`, default `'month'`), `anchor` (`IsoDate`, default today), fetches
`api.getCollectionsChart({ mode, anchor })` whenever either changes, and renders the segmented
control, nav row (prev/next/today/total), and the bars.

`Dashboard.tsx` simply renders `<CollectionsChart />` where the two old panels were; it no longer
holds `historyMonths` state or passes anything chart-related to `getDashboard`.

New small presentational component, **`components/ChartBar.tsx`** (successor to `BarRow`, but
vertical): takes `{ label, tooltip, value, max, highlight }` and renders one column — bar height
as a percentage of `max` (same divide-by-zero guard the old `BarRow` had), a hover-revealed
tooltip built with CSS only (`:hover` + `opacity`, no JS), and the static label underneath.
`tooltip` is a `ReactNode` so it can embed the existing `<Money>` component rather than
reimplementing Rupee formatting.

**Why date-stepping logic isn't reused from `main/domain`:** the renderer has never imported
*runtime* code from `src/main/domain` (only types, e.g. `DashboardView` today) — main-process
code isn't meant to ship in the renderer bundle. `CollectionsChart.tsx` therefore has its own
small local date helpers (step anchor by mode, format labels/period text), following the same
`new Date().toISOString().slice(...)` pattern already used for "today" in `Collections.tsx`,
`RecordPayment.tsx`, and `DailyActivity.tsx`.

---

## 3. Interaction details

**Bar labels** (always visible, under each bar):
- Week: fixed `['Mon','Tue','Wed','Thu','Fri','Sat','Sun']` (week mode always returns exactly 7
  bars in that order — no need to derive weekday names from the date).
- Month: day-of-month number, no leading zero (`1`…`31`).
- Year: fixed `['Jan',…,'Dec']` indexed from the `"YYYY-MM"` key.

**Tooltips** (on hover, every bar): the amount via `<Money>`, plus a short date — "Mon, Mar 9"
for week/month bars, "March 2026" for year bars — and "· today" / "· current" appended on the
highlighted bar.

**Highlight** ("today" glow, amber instead of the default blue-to-light-blue gradient):
- Week/Month: bar whose `key` equals today's `IsoDate`.
- Year: bar whose `key` equals this month's `"YYYY-MM"`.

**Period label** (header, between the nav arrows):
- Week: `"Mar 9, 2026 – Mar 15, 2026"` — both ends carry the full year, so a week that crosses a
  year boundary (Dec→Jan) isn't a special case.
- Month: `"March 2026"`.
- Year: `"2026"`.

**Next / Today availability**: computed by comparing the *current window* against today's
window in the same mode (same Monday-start week / same month / same year). When equal, the
`›` arrow is disabled and the "Today" link is hidden/dimmed. `‹` is never disabled.

**Total figure** (header, right-aligned): `bars.reduce((sum, b) => sum + b.value, 0)`, formatted
with `<Money>`.

**Loading during navigation**: since the panel now fetches independently of the rest of the
dashboard, switching mode or paging should not blank the panel — the previous bars stay visible
(e.g. dimmed) until the new data arrives, rather than reverting to a bare loading state.

**Fetch errors**: `CollectionsChart` follows the same try/catch-into-an-error-message pattern
`Dashboard.tsx` already uses for `getDashboard` — no new error-handling convention.

---

## 4. Testing plan

- **`domain/dashboard.test.ts`**: existing tests for `computeMonthlyHistory` and the
  `dailyBreakdown` field on `computeDashboard` are removed along with the code they cover;
  replaced with tests for `computeWeeklyBreakdown`, `computeYearlyBreakdown`,
  `computeDailyBreakdown` (now parameterized by month), and `computeCollectionsChart`'s
  dispatch for all three modes, including a zero-payment period (no divide-by-zero) and a
  week that crosses a month/year boundary.
- **`domain/dates.test.ts`**: `addDays` and `mondayOnOrBefore`, including the boundary case
  where `anchor` already is a Monday.
- **`services/dashboard.test.ts`**: `getDashboard` without `historyMonths`; new
  `getCollectionsChart` tests per mode.
- **`ipc/schemas.test.ts`**: `collectionsChartSchema` accepts the three valid modes and a valid
  `anchor`, rejects an invalid mode and a malformed date.
- **`renderer/screens/Dashboard.test.tsx`**: the bar-chart-specific tests (`.bar-row` /
  `.bar-fill` counts, the `historyMonths` dropdown test, the raw `"2026-08"` label text) are
  superseded and removed from this file — replaced by a new
  **`renderer/components/CollectionsChart.test.tsx`** covering: correct bar count per mode,
  today/current-month highlight, prev/next/today navigation calling the API with the right
  `{ mode, anchor }`, `›`/Today disabled on the current period, and the all-zero-period case.
  `Dashboard.test.tsx` keeps only what's still true — the four stat cards.
- **`testing/mockApi.ts`**: add a `getCollectionsChart` mock alongside the existing
  `getDashboard` one.

---

## 5. Out of scope

- No change to the four stat cards (Expected Profit, Capital Tied Up, Collected Today,
  Collected This Month) beyond removing the now-unused `historyMonths` plumbing around them.
- No lower bound on how far back Prev can page — an empty period just renders as all-zero bars,
  consistent with how the app already handles an empty month.
- No change to how payments are recorded, imported, or the `opening_balance` exclusion rule —
  `computeCollectionsChart` reuses the existing `earned()` filter via the same `totalsFor`
  building block the old code used.
