import type { Db } from '../db/connection';
import type {
  ChitStatus,
  IsoDate,
  IsoTimestamp,
  PaymentKind,
  PaymentMethod,
  SaleType,
} from '../domain/types';
import { sumRupees } from '../domain/money';
import { listSales } from '../repositories/sales';
import { getAccountsBySale } from './payments';

export interface DayPayment {
  paymentId: number;
  paidAt: IsoTimestamp;
  customerName: string;
  khataNumber: string;
  receiptNo: string;
  amount: number;
  kind: PaymentKind;
  method: PaymentMethod;
}

export interface DayActivity {
  date: IsoDate;
  payments: DayPayment[];
  total: number;
  advanceTotal: number;
  installmentTotal: number;
}

/**
 * Opening-balance payments are money collected before this system existed
 * (spec section 4.6). They belong in a customer's ledger but never in income.
 */
export function getDayActivity(db: Db, date: IsoDate): DayActivity {
  const payments = db
    .prepare(
      `SELECT p.id AS paymentId, p.paid_at AS paidAt, p.receipt_no AS receiptNo,
              p.amount AS amount, p.kind AS kind, p.method AS method,
              s.khata_number AS khataNumber, c.name AS customerName
       FROM payments p
       JOIN sales  s ON s.id = p.sale_id
       JOIN people c ON c.id = s.customer_id
       WHERE substr(p.paid_at, 1, 10) = ?
         AND p.kind != 'opening_balance'
       ORDER BY p.paid_at, p.id`,
    )
    .all(date) as DayPayment[];

  return {
    date,
    payments,
    total: sumRupees(payments.map((p) => p.amount)),
    advanceTotal: sumRupees(
      payments.filter((p) => p.kind === 'advance').map((p) => p.amount),
    ),
    installmentTotal: sumRupees(
      payments.filter((p) => p.kind === 'installment').map((p) => p.amount),
    ),
  };
}

export interface CompletedSale {
  saleId: number;
  khataNumber: string;
  type: SaleType;
  customerName: string;
  motorcycle: string;
  engineNo: string;
  chitStatus: ChitStatus;
  salePrice: number;
  settledOn: IsoDate | null;
}

/**
 * A sale is complete when its outstanding balance reaches zero (spec 4.5).
 * Completion is derived, so this list is always in step with the ledger.
 */
export function listCompletedSales(db: Db, today: IsoDate): CompletedSale[] {
  const sales = listSales(db);
  const accounts = getAccountsBySale(db, today, sales);
  const completed: CompletedSale[] = [];

  for (const sale of sales) {
    const account = accounts.get(sale.id)!;
    if (!account.isComplete) continue;

    const last = account.payments.at(-1) ?? null;

    completed.push({
      saleId: sale.id,
      khataNumber: sale.khataNumber,
      type: sale.type,
      customerName: account.customer.name,
      motorcycle: `${account.motorcycle.company} ${account.motorcycle.model}`,
      engineNo: account.motorcycle.engineNo,
      chitStatus: account.motorcycle.chitStatus,
      salePrice: sale.salePrice,
      settledOn: last ? last.paidAt.slice(0, 10) : null,
    });
  }

  return completed;
}
