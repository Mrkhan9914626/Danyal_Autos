import type { Db } from '../db/connection';
import type { IsoDate, SaleType } from '../domain/types';
import { sumRupees } from '../domain/money';
import { listSales } from '../repositories/sales';
import { listPaymentsByPerson } from '../repositories/payments';
import { findPersonById } from '../repositories/people';
import { listExtensionsBySale } from '../repositories/extensions';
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
   * Count of installments *currently* overdue, derived from live status. Once
   * a contract is fully paid every installment reaches 'paid' and this drops
   * to 0 regardless of how late the customer actually was along the way.
   * Reconstructing real historical lateness from payment timing is deferred
   * to a future phase.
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

  const contracts: PriorContract[] = [];
  let everDefaulted = false;

  for (const sale of listSales(db)) {
    if (sale.customerId !== personId) continue;

    // isDefaulter (and therefore everDefaulted) reflects *current* derived
    // status only -- a contract that is now fully settled will never trip
    // this, even if the customer was chronically late before paying it off.
    // Full historical reconstruction from payment timing is a future phase.
    const account = getAccount(db, sale.id, today);
    if (account.isDefaulter) {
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
      latePaymentCount: account.installments.filter((i) => i.status === 'overdue').length,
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
