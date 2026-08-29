/**
 * One box over the stock table. The showroom looks a bike up by whatever is to
 * hand — the number on the delivery note, the company, the model, the colour —
 * so the query is matched against all of them rather than asking which field
 * it belongs to.
 */

/** Only what a stock search reads; any motorcycle row already satisfies it. */
export interface SearchableMotorcycle {
  company: string;
  model: string;
  colour: string | null;
  engineNo: string;
  chassisNo: string;
}

/**
 * Engine and chassis numbers get written with dashes or spaces in some places
 * and not others, so both sides lose theirs before they are compared.
 */
export function normalizeNumber(value: string): string {
  return value.toLowerCase().replace(/[\s-]/g, '');
}

/**
 * Every word has to land somewhere, though not all in the same field: "honda
 * red" finds the red CD70s, which no single-field match would.
 */
export function matchesStockQuery(bike: SearchableMotorcycle, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;

  const text = [bike.company, bike.model, bike.colour ?? ''].join(' ').toLowerCase();
  const numbers = normalizeNumber(`${bike.engineNo} ${bike.chassisNo}`);

  return words.every((word) => text.includes(word) || numbers.includes(normalizeNumber(word)));
}

export function filterStock<T extends SearchableMotorcycle>(bikes: T[], query: string): T[] {
  return query.trim() === '' ? bikes : bikes.filter((bike) => matchesStockQuery(bike, query));
}
