import type { Db } from '../db/connection';
import type { IsoDate } from '../domain/types';
import {
  computeDashboard,
  computeMonthlyHistory,
  type ActiveSaleInput,
  type DashboardFigures,
  type MonthTotals,
  type PaymentInput,
} from '../domain/dashboard';
import { listSales } from '../repositories/sales';
import { findMotorcycleById } from '../repositories/motorcycles';
import { listAllPayments } from '../repositories/payments';
import { getAccount } from './payments';

export interface DashboardView extends DashboardFigures {
  activeSaleCount: number;
  history: MonthTotals[];
}

/**
 * Reads every payment once. Cash sales tie up no capital and carry no
 * outstanding balance, so they are excluded from profit and capital — but
 * their advance is still income, because the money genuinely arrived.
 */
export function getDashboard(db: Db, today: IsoDate, historyMonths = 12): DashboardView {
  const activeSales: ActiveSaleInput[] = [];

  for (const sale of listSales(db)) {
    if (sale.type === 'cash') continue;

    const account = getAccount(db, sale.id, today);
    if (account.isComplete) continue;

    const motorcycle = findMotorcycleById(db, sale.motorcycleId);

    activeSales.push({
      salePrice: sale.salePrice,
      costPrice: motorcycle?.costPrice ?? 0,
      outstanding: account.outstanding,
    });
  }

  const paymentInputs: PaymentInput[] = listAllPayments(db);

  return {
    ...computeDashboard(activeSales, paymentInputs, today),
    activeSaleCount: activeSales.length,
    history: computeMonthlyHistory(paymentInputs, historyMonths, today),
  };
}
