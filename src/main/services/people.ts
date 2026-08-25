import type { Db } from '../db/connection';
import type { IsoTimestamp } from '../domain/types';
import {
  insertPerson,
  findPersonById,
  updatePersonImagePath,
  listPeople,
  listPeopleMissingCnicImage,
  type NewPerson,
  type PersonRow,
} from '../repositories/people';
import { indexEntity } from '../repositories/searchIndex';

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
