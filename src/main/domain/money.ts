/**
 * Money is integer rupees everywhere in this system. No floats, no decimals.
 * Balances must reconcile exactly against a paper ledger.
 */

export function toRupees(value: unknown): number {
  const raw = typeof value === 'string' ? value.replace(/,/g, '').trim() : value;
  const n = Number(raw);

  if (raw === '' || raw === null || raw === undefined || Number.isNaN(n)) {
    throw new Error(`Amount "${String(value)}" is not a number`);
  }
  if (!Number.isInteger(n)) {
    throw new Error(`Amount ${n} must be a whole number of rupees`);
  }
  if (n < 0) {
    throw new Error(`Amount ${n} cannot be negative`);
  }
  return n;
}

export function formatRupees(n: number): string {
  return n.toLocaleString('en-PK');
}

export function sumRupees(ns: number[]): number {
  return ns.reduce((total, n) => total + n, 0);
}
