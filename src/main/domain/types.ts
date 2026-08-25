/** A calendar date, always `YYYY-MM-DD`. */
export type IsoDate = string;

/** A point in time, always ISO 8601, e.g. `2026-08-22T18:40:12.000Z`. */
export type IsoTimestamp = string;

export type SaleType = 'cash' | 'installment' | 'muddat';
export type PaymentKind = 'advance' | 'installment' | 'opening_balance';
export type PaymentMethod = 'cash' | 'bank' | 'other';
export type InstallmentStatus = 'paid' | 'partial' | 'due' | 'overdue';
export type PaymentTiming = 'on_time' | 'late';
export type StockStatus = 'available' | 'sold';
export type ChitStatus = 'pending' | 'received';

/** Which paper ledger is being imported; also the CSV import IPC schema's `kind`. */
export const IMPORT_KINDS = ['motorcycles', 'people', 'sales'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

/** The Dashboard's single Collections chart: Week (7 days), Month (all days of a month), or Year (12 months). */
export type ChartMode = 'week' | 'month' | 'year';
