import type { Db } from '../db/connection';
import type { IsoDate, SaleType } from '../domain/types';
import { sumRupees } from '../domain/money';
import { listSales } from '../repositories/sales';
import { listPaymentsByPerson, allocationEventsBySale } from '../repositories/payments';
import { findPersonById } from '../repositories/people';
import { listExtensionsBySale } from '../repositories/extensions';
import { getSetting } from '../repositories/settings';
import { clearedOnByInstallment, wasEverDefaulter, lateInstallmentCount } from '../domain/defaulterHistory';
import { getAccount } from './payments';

export interface PriorContract {
  saleId: number;
  khataNumber: string;
  type: SaleType;
  motorcycle: string;
  saleDate: IsoDate;
  salePrice: number;
  outstanding: number;
  isComplete: boolean;
  /**
   * Count of installments that were ever overdue -- unpaid past their due
   * date as of today, or eventually paid after it. Reconstructed from the
   * allocation timeline, so it stays put once a contract settles instead of
   * dropping to 0 the moment nothing is left overdue.
   */
  latePaymentCount: number;
  extensionCount: number;
}

export interface CustomerHistory {
  personId: number;
  name: string;
  contracts: PriorContract[];
  totalPaid: number;
  totalOutstanding: number;
  everDefaulted: boolean;
}

/**
 * PRD section 9: history belongs to the person, not the sale, so a returning
 * customer's previous behaviour is visible when assessing them for another
 * motorcycle. This is why customers and guarantors share one `people` table.
 */
export function getCustomerHistory(
  db: Db,
  personId: number,
  today: IsoDate,
): CustomerHistory {
  const person = findPersonById(db, personId);
  if (!person) {
    throw new Error(`Person ${personId} not found`);
  }

  const defaulterThreshold = Number(getSetting(db, 'defaulter_threshold'));
  const contracts: PriorContract[] = [];
  let everDefaulted = false;

  for (const sale of listSales(db)) {
    if (sale.customerId !== personId) continue;

    const account = getAccount(db, sale.id, today);

    // Reconstructed from the actual allocation timeline rather than read off
    // today's status, so a contract that later settles stays flagged if it
    // was ever behind by `defaulterThreshold` installments at once.
    const installmentAmounts: Record<number, number> = {};
    for (const installment of account.installments) {
      installmentAmounts[installment.id] = installment.amount;
    }
    const clearedOn = clearedOnByInstallment(
      allocationEventsBySale(db, sale.id),
      installmentAmounts,
    );
    if (wasEverDefaulter(account.installments, clearedOn, today, defaulterThreshold)) {
      everDefaulted = true;
    }

    contracts.push({
      saleId: sale.id,
      khataNumber: sale.khataNumber,
      type: sale.type,
      motorcycle: `${account.motorcycle.company} ${account.motorcycle.model}`,
      saleDate: sale.saleDate,
      salePrice: sale.salePrice,
      outstanding: account.outstanding,
      isComplete: account.isComplete,
      latePaymentCount: lateInstallmentCount(account.installments, clearedOn, today),
      extensionCount: listExtensionsBySale(db, sale.id).length,
    });
  }

  return {
    personId,
    name: person.name,
    contracts,
    totalPaid: sumRupees(
      listPaymentsByPerson(db, personId)
        .filter((p) => p.kind !== 'opening_balance')
        .map((p) => p.amount),
    ),
    totalOutstanding: sumRupees(contracts.map((c) => c.outstanding)),
    everDefaulted,
  };
}
