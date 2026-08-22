import type { Db } from '../db/connection';
import type { ChitStatus, IsoDate, IsoTimestamp, StockStatus } from '../domain/types';
import {
  insertMotorcycle,
  listMotorcycles,
  setChitStatus,
  type MotorcycleRow,
} from '../repositories/motorcycles';
import { indexEntity } from '../repositories/searchIndex';

export interface SharedDetails {
  company: string;
  model: string;
  colour?: string | null;
  costPrice: number;
  salePrice: number;
  acquiredOn: IsoDate;
}

export interface StockUnit {
  engineNo: string;
  chassisNo: string;
}

/**
 * PRD section 2's efficient entry: shared details typed once, then a list of
 * engine/chassis pairs. One transaction, so a duplicate part-way through a
 * pasted list rejects the batch rather than half-adding it.
 */
export function addMotorcycleBatch(
  db: Db,
  shared: SharedDetails,
  units: StockUnit[],
  now: IsoTimestamp,
): number[] {
  if (units.length === 0) {
    throw new Error('Add at least one motorcycle');
  }

  return db.transaction(() => {
    const ids: number[] = [];

    for (const unit of units) {
      const id = insertMotorcycle(
        db,
        {
          company: shared.company,
          model: shared.model,
          colour: shared.colour ?? null,
          engineNo: unit.engineNo,
          chassisNo: unit.chassisNo,
          costPrice: shared.costPrice,
          salePrice: shared.salePrice,
          acquiredOn: shared.acquiredOn,
        },
        now,
      );

      indexEntity(db, {
        entity: 'motorcycle',
        entityId: id,
        saleId: null,
        label: `${shared.company} ${shared.model} — ${unit.engineNo}`,
        terms: [unit.engineNo, unit.chassisNo, `${shared.company} ${shared.model}`],
      });

      ids.push(id);
    }

    return ids;
  })();
}

export function listStock(
  db: Db,
  filter: { stockStatus?: StockStatus; chitStatus?: ChitStatus } = {},
): MotorcycleRow[] {
  return listMotorcycles(db, filter);
}

export function receiveChit(db: Db, motorcycleId: number): void {
  setChitStatus(db, motorcycleId, 'received');
}
