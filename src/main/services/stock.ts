import type { Db } from '../db/connection';
import type { ChitStatus, IsoDate, IsoTimestamp, StockStatus } from '../domain/types';
import {
  insertMotorcycle,
  listMotorcycles,
  setChitStatus,
  type MotorcycleRow,
} from '../repositories/motorcycles';
import { indexEntity } from '../repositories/searchIndex';

/**
 * better-sqlite3 reports duplicates as `UNIQUE constraint failed:
 * motorcycles.<column>` — accurate for a developer, meaningless to the
 * showroom staff typing the batch in. Translate it to which number collided.
 */
function friendlyDuplicateError(err: unknown, unit: StockUnit): Error {
  if (err instanceof Error && (err as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') {
    if (err.message.includes('engine_no')) {
      return new Error(`Engine number "${unit.engineNo}" is already in stock.`);
    }
    if (err.message.includes('chassis_no')) {
      return new Error(`Chassis number "${unit.chassisNo}" is already in stock.`);
    }
  }
  return err instanceof Error ? err : new Error(String(err));
}

/**
 * Two pasted lines sharing a number never reach the database as separate
 * conflicting rows — the second insert would collide with the first one
 * still mid-transaction, which `friendlyDuplicateError` would then report as
 * "already in stock". That's true but misleading: nothing was in stock
 * before this paste, the operator just typed the same number twice. Catching
 * it up front lets the message say what actually happened.
 */
function findRepeatWithinBatch(units: StockUnit[]): Error | null {
  const engineNos = new Set<string>();
  const chassisNos = new Set<string>();

  for (const unit of units) {
    if (engineNos.has(unit.engineNo)) {
      return new Error(`Engine number "${unit.engineNo}" is repeated in this batch.`);
    }
    if (chassisNos.has(unit.chassisNo)) {
      return new Error(`Chassis number "${unit.chassisNo}" is repeated in this batch.`);
    }
    engineNos.add(unit.engineNo);
    chassisNos.add(unit.chassisNo);
  }
  return null;
}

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

  const repeat = findRepeatWithinBatch(units);
  if (repeat) {
    throw repeat;
  }

  return db.transaction(() => {
    const ids: number[] = [];

    for (const unit of units) {
      let id: number;
      try {
        id = insertMotorcycle(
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
      } catch (err) {
        throw friendlyDuplicateError(err, unit);
      }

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
