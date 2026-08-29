/**
 * The showroom's own calendar day, not UTC's. Mirrors `todayLocal` in
 * `main/domain/dates.ts` — duplicated rather than imported because the
 * renderer never imports runtime code from `main` (see the comment in
 * `components/CollectionsChart.tsx`).
 */
export function todayLocal(): string {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
