import type { Db } from '../db/connection';
import type { IsoTimestamp } from '../domain/types';
import {
  insertPerson,
  findPersonById,
  updatePerson,
  deletePerson,
  updatePersonImagePath,
  listPeople,
  listPeopleMissingCnicImage,
  type NewPerson,
  type PersonEdit,
  type PersonRow,
} from '../repositories/people';
import { indexEntity, removeEntityFromIndex } from '../repositories/searchIndex';
import {
  listSaleIdsByCustomer,
  listPaymentIdsBySale,
  deleteSaleWithHistory,
  clearGuarantorLinks,
  isPersonUnreferenced,
} from '../repositories/saleDeletion';
import { markMotorcycleAvailable } from '../repositories/motorcycles';
import { findSaleById } from '../repositories/sales';

export function createPerson(db: Db, input: NewPerson, now: IsoTimestamp): number {
  return db.transaction(() => {
    const id = insertPerson(db, input, now);
    indexEntity(db, {
      entity: 'person',
      entityId: id,
      saleId: null,
      label: input.name,
      terms: [input.name, input.cnic, input.phone],
    });
    return id;
  })();
}

function requirePerson(db: Db, id: number): PersonRow {
  const person = findPersonById(db, id);
  if (!person) {
    throw new Error(`Person ${id} not found`);
  }
  return person;
}

/**
 * Correcting the details of someone already on file. The search index is rebuilt
 * in the same transaction, so a corrected name or CNIC is findable immediately
 * and the old typo stops matching.
 */
export function updatePersonDetails(db: Db, id: number, edit: PersonEdit): void {
  requirePerson(db, id);
  db.transaction(() => {
    updatePerson(db, id, edit);
    indexEntity(db, {
      entity: 'person',
      entityId: id,
      saleId: null,
      label: edit.name,
      terms: [edit.name, edit.cnic, edit.phone],
    });
  })();
}

export interface RemovedPerson {
  /** The photo the caller should delete from disk, if there was one. */
  cnicFrontPath: string | null;
  contractsDeleted: number;
  paymentsDeleted: number;
  /** Photos of guarantors erased alongside this person; see below. */
  strandedGuarantorPhotos: string[];
}

/**
 * Deleting a person takes every contract they bought on with them — the
 * installments, the payments and everything hanging off those. The whole
 * cascade runs in one transaction, so the khata is either wholly gone or
 * wholly intact.
 *
 * Two things deliberately survive. A contract where this person was only the
 * guarantor belongs to someone else, so it stays and merely loses the link.
 * And each motorcycle goes back to available stock, because a bike left marked
 * sold with no sale behind it could never be sold again.
 *
 * A guarantor on one of the erased contracts is different: once that contract
 * is gone, they survive only if some other contract still names them as
 * customer or guarantor. Otherwise they are a person with no way to reach
 * them from the app any more, so they are erased too, and their photo goes
 * out with this person's.
 */
export function removePerson(db: Db, id: number): RemovedPerson {
  const person = requirePerson(db, id);

  return db.transaction(() => {
    const saleIds = listSaleIdsByCustomer(db, id);
    let paymentsDeleted = 0;
    const guarantorIds = new Set<number>();

    for (const saleId of saleIds) {
      const sale = findSaleById(db, saleId)!;
      if (sale.guarantorId !== null) {
        guarantorIds.add(sale.guarantorId);
      }

      for (const paymentId of listPaymentIdsBySale(db, saleId)) {
        removeEntityFromIndex(db, 'payment', paymentId);
        paymentsDeleted += 1;
      }

      deleteSaleWithHistory(db, saleId);
      removeEntityFromIndex(db, 'sale', saleId);
      markMotorcycleAvailable(db, sale.motorcycleId);
    }

    clearGuarantorLinks(db, id);
    removeEntityFromIndex(db, 'person', id);
    deletePerson(db, id);

    const strandedGuarantorPhotos: string[] = [];
    for (const guarantorId of guarantorIds) {
      if (!isPersonUnreferenced(db, guarantorId)) continue;
      const guarantor = requirePerson(db, guarantorId);
      if (guarantor.cnicFrontPath) {
        strandedGuarantorPhotos.push(guarantor.cnicFrontPath);
      }
      removeEntityFromIndex(db, 'person', guarantorId);
      deletePerson(db, guarantorId);
    }

    return {
      cnicFrontPath: person.cnicFrontPath,
      contractsDeleted: saleIds.length,
      paymentsDeleted,
      strandedGuarantorPhotos,
    };
  })();
}

export function attachCnicImage(db: Db, personId: number, relativePath: string): void {
  updatePersonImagePath(db, personId, relativePath);
}

export function getPerson(db: Db, id: number): PersonRow | null {
  return findPersonById(db, id);
}

export function listAllPeople(db: Db): PersonRow[] {
  return listPeople(db);
}

export function listPeopleNeedingCnicImage(db: Db): PersonRow[] {
  return listPeopleMissingCnicImage(db);
}
