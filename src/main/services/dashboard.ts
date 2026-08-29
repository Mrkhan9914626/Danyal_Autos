import type { Db } from '../db/connection';
import type { ChartMode, IsoDate } from '../domain/types';
import {
  computeCollectionsChart,
  computeDashboard,
  type ActiveSaleInput,
  type ChartBar,
  type DashboardFigures,
  type PaymentInput,
} from '../domain/dashboard';
import { listSales } from '../repositories/sales';
import { listAllPayments } from '../repositories/payments';
import { getAccountsBySale } from './payments';

export interface DashboardView extends DashboardFigures {
  activeSaleCount: number;
}

export interface CollectionsChartView {
  bars: ChartBar[];
}

/**
 * Reads every payment once. Cash sales tie up no capital and carry no
 * outstanding balance, so they are excluded from profit and capital — but
 * their advance is still income, because the money genuinely arrived.
 */
export function getDashboard(db: Db, today: IsoDate): DashboardView {
  const sales = listSales(db);
  const accounts = getAccountsBySale(db, today, sales);
  const activeSales: ActiveSaleInput[] = [];

  for (const sale of sales) {
    if (sale.type === 'cash') continue;

    const account = accounts.get(sale.id)!;
    if (account.isComplete) continue;

    activeSales.push({
      salePrice: sale.salePrice,
      costPrice: account.motorcycle.costPrice,
      outstanding: account.outstanding,
    });
  }

  const paymentInputs: PaymentInput[] = listAllPayments(db);

  return {
    ...computeDashboard(activeSales, paymentInputs, today),
    activeSaleCount: activeSales.length,
  };
}

/** Backs the Dashboard's single Collections chart panel — Week / Month / Year, one anchor date. */
export function getCollectionsChart(db: Db, mode: ChartMode, anchor: IsoDate): CollectionsChartView {
  return { bars: computeCollectionsChart(listAllPayments(db), mode, anchor) };
}
