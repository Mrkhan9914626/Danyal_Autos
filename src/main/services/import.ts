import type { Db } from '../db/connection';
import type { ChitStatus, IsoDate, IsoTimestamp, SaleType } from '../domain/types';
import { parseCsv, requireColumns, type CsvTable } from '../domain/csv';
import { allocatePayment, type AllocationTarget } from '../domain/allocation';
import { generateScheduleByAmount } from '../domain/schedule';
import {
  insertMotorcycle,
  setChitStatus,
  markMotorcycleSold,
  findMotorcycleByEngineNo,
} from '../repositories/motorcycles';
import { indexEntity } from '../repositories/searchIndex';
import { insertPerson, findPersonById, findPersonByCnic } from '../repositories/people';
import { insertSale } from '../repositories/sales';
import { insertInstallments, listInstallmentsBySale } from '../repositories/installments';
import { insertPayment, insertAllocations } from '../repositories/payments';

export interface ImportReport {
  imported: number;
  skipped: number;
}

/**
 * `Record<string, string>` indexing yields `string | undefined` under
 * noUncheckedIndexedAccess, but every column named by `requireColumns` is
 * always present on every row — parseCsv fills each header for each row,
 * blank or not. This just gives the compiler that guarantee back.
 */
function field(row: Record<string, string>, column: string): string {
  return row[column] ?? '';
}

/**
 * `rowLines` is built alongside `rows` in parseCsv, so it always has one
 * entry per row. The guard exists only to satisfy noUncheckedIndexedAccess.
 */
function lineFor(parsed: CsvTable, index: number): number {
  const line = parsed.rowLines[index];
  if (line === undefined) {
    throw new Error('Internal error: row has no recorded line number');
  }
  return line;
}

function requiredText(row: Record<string, string>, column: string, line: number): string {
  const value = field(row, column);
  if (!value) {
    throw new Error(`Row ${line}: ${column} is required`);
  }
  return value;
}

function rupees(row: Record<string, string>, column: string, line: number): number {
  const raw = field(row, column).replace(/,/g, '');

  // A dot or exponent marker lets Number() silently reinterpret the figure —
  // "150.000" (a dotted thousands separator) becomes 150, "1e3" becomes 1000
  // — so both are rejected here rather than trusted once parsed.
  if (/[.eE]/.test(raw)) {
    throw new Error(`Row ${line}: ${column} "${field(row, column)}" is not a number`);
  }

  const value = Number(raw);

  if (raw === '' || Number.isNaN(value)) {
    throw new Error(`Row ${line}: ${column} "${field(row, column)}" is not a number`);
  }
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(
      `Row ${line}: ${column} must be a whole number of rupees, not "${field(row, column)}"`,
    );
  }
  return value;
}

function isoDate(row: Record<string, string>, column: string, line: number): IsoDate {
  const value = field(row, column);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`Row ${line}: ${column} "${value}" is not a YYYY-MM-DD date`);
  }
  return value;
}

function chitStatus(row: Record<string, string>, line: number): ChitStatus {
  const value = field(row, 'chit_status') || 'pending';
  if (value !== 'pending' && value !== 'received') {
    throw new Error(`Row ${line}: chit_status must be pending or received`);
  }
  return value;
}

function table(text: string, required: string[]): CsvTable {
  const parsed = parseCsv(text);
  requireColumns(parsed, required);
  return parsed;
}

/**
 * One transaction for the whole file. A paper ledger applied halfway is worse
 * than one not applied at all, so any bad row rejects everything.
 */
export function importMotorcyclesCsv(
  db: Db,
  text: string,
  now: IsoTimestamp,
): ImportReport {
  const parsed = table(text, [
    'company', 'model', 'engine_no', 'chassis_no',
    'cost_price', 'sale_price', 'acquired_on',
  ]);

  return db.transaction(() => {
    let imported = 0;

    parsed.rows.forEach((row, index) => {
      const line = lineFor(parsed, index);

      const engineNo = requiredText(row, 'engine_no', line);
      const chassisNo = requiredText(row, 'chassis_no', line);
      const company = requiredText(row, 'company', line);
      const model = requiredText(row, 'model', line);

      const id = insertMotorcycle(
        db,
        {
          company,
          model,
          colour: field(row, 'colour') || null,
          engineNo,
          chassisNo,
          costPrice: rupees(row, 'cost_price', line),
          salePrice: rupees(row, 'sale_price', line),
          acquiredOn: isoDate(row, 'acquired_on', line),
        },
        now,
      );

      const chit = chitStatus(row, line);
      if (chit === 'received') {
        setChitStatus(db, id, chit);
      }

      indexEntity(db, {
        entity: 'motorcycle',
        entityId: id,
        saleId: null,
        label: `${company} ${model} — ${engineNo}`,
        terms: [engineNo, chassisNo, `${company} ${model}`],
      });

      imported += 1;
    });

    return { imported, skipped: 0 };
  })();
}

export function importPeopleCsv(db: Db, text: string, now: IsoTimestamp): ImportReport {
  const parsed = table(text, ['name']);

  return db.transaction(() => {
    let imported = 0;

    parsed.rows.forEach((row, index) => {
      const line = lineFor(parsed, index);
      const name = requiredText(row, 'name', line);

      const id = insertPerson(
        db,
        {
          name,
          cnic: field(row, 'cnic') || null,
          phone: field(row, 'phone') || null,
          address: field(row, 'address') || null,
          notes: field(row, 'notes') || null,
        },
        now,
      );

      indexEntity(db, {
        entity: 'person',
        entityId: id,
        saleId: null,
        label: name,
        terms: [name, row.cnic, row.phone],
      });

      imported += 1;
    });

    return { imported, skipped: 0 };
  })();
}

function saleType(row: Record<string, string>, line: number): SaleType {
  const value = field(row, 'type');
  if (value !== 'cash' && value !== 'installment' && value !== 'muddat') {
    throw new Error(`Row ${line}: type must be cash, installment or muddat`);
  }
  return value;
}

function motorcycleByEngine(db: Db, engineNo: string, line: number): number {
  const found = findMotorcycleByEngineNo(db, engineNo);
  if (!found) {
    throw new Error(`Row ${line}: no motorcycle with engine number "${engineNo}"`);
  }
  return found.id;
}

function personByCnic(db: Db, cnic: string, line: number): number {
  const found = findPersonByCnic(db, cnic);
  if (!found) {
    throw new Error(`Row ${line}: no person with CNIC "${cnic}"`);
  }
  return found.id;
}

/**
 * Blank means no fixed due day. Unvalidated, a garbage value would reach
 * better-sqlite3 as NaN and surface as a raw driver error instead of a row
 * number the operator can act on.
 */
function dueDay(row: Record<string, string>, line: number): number | null {
  const value = field(row, 'due_day');
  if (!value) return null;

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 31) {
    throw new Error(`Row ${line}: due_day "${value}" must be a day of the month from 1 to 31`);
  }
  return parsed;
}

/**
 * The hard case from spec section 6.2: a customer already part way through a
 * contract. The schedule is generated from the original terms, then a single
 * `opening_balance` payment reproduces what has already been collected.
 *
 * This deliberately does not call `createSale`: that path unconditionally
 * records an `advance`-kind payment whenever advanceAmount > 0, which every
 * mid-contract row would trigger and would invent exactly the income spec
 * 4.6 forbids. `createSale` transacts a sale happening today; this
 * reproduces one that already happened on paper — the two only look alike
 * mechanically. Do not fold them back together.
 */
export function importSalesCsv(db: Db, text: string, now: IsoTimestamp): ImportReport {
  const parsed = table(text, [
    'khata_number', 'type', 'engine_no', 'customer_cnic',
    'sale_price', 'advance_amount', 'sale_date',
  ]);

  return db.transaction(() => {
    let imported = 0;

    parsed.rows.forEach((row, index) => {
      const line = lineFor(parsed, index);

      const type = saleType(row, line);
      const khataNumber = requiredText(row, 'khata_number', line);
      const engineNo = requiredText(row, 'engine_no', line);
      const motorcycleId = motorcycleByEngine(db, engineNo, line);
      const customerId = personByCnic(db, requiredText(row, 'customer_cnic', line), line);

      const guarantorCnic = field(row, 'guarantor_cnic');
      const guarantorId = guarantorCnic ? personByCnic(db, guarantorCnic, line) : null;

      const salePrice = rupees(row, 'sale_price', line);
      const advanceAmount = rupees(row, 'advance_amount', line);
      const saleDate = isoDate(row, 'sale_date', line);

      const openingBaqayaText = field(row, 'opening_baqaya');
      const baqaya =
        type === 'cash'
          ? 0
          : openingBaqayaText
            ? rupees(row, 'opening_baqaya', line)
            : salePrice - advanceAmount;

      const saleId = insertSale(
        db,
        {
          khataNumber,
          type,
          motorcycleId,
          customerId,
          guarantorId,
          salePrice,
          advanceAmount,
          openingBaqaya: baqaya,
          saleDate,
          dueDay: dueDay(row, line),
        },
        now,
      );

      if (type !== 'cash' && baqaya > 0) {
        const schedule = generateScheduleByAmount(
          baqaya,
          rupees(row, 'installment_amount', line),
          isoDate(row, 'first_due_date', line),
        );
        insertInstallments(db, saleId, schedule);
      }

      markMotorcycleSold(db, motorcycleId);

      // No advance payment row: that money predates the system and is already
      // netted out of the Baqaya Raqam. Recording it would invent income.
      const alreadyPaidText = field(row, 'already_paid');
      const alreadyPaid = alreadyPaidText ? rupees(row, 'already_paid', line) : 0;

      if (alreadyPaid > baqaya) {
        throw new Error(
          `Row ${line}: already_paid ${alreadyPaid} is more than the Baqaya Raqam ${baqaya}`,
        );
      }

      if (alreadyPaid > 0) {
        const targets: AllocationTarget[] = listInstallmentsBySale(db, saleId).map((r) => ({
          installmentId: r.id,
          amount: r.amount,
          alreadyAllocated: 0,
        }));

        const paymentId = insertPayment(db, {
          saleId,
          receiptNo: `IMPORT-${khataNumber}`,
          amount: alreadyPaid,
          paidAt: `${saleDate}T00:00:00.000Z`,
          kind: 'opening_balance',
          method: 'other',
          notes: 'Imported from paper records',
        });

        insertAllocations(db, paymentId, allocatePayment(alreadyPaid, targets));
      }

      const customer = findPersonById(db, customerId);
      indexEntity(db, {
        entity: 'sale',
        entityId: saleId,
        saleId,
        label: `Khata ${khataNumber} — ${customer?.name ?? 'Unknown'}`,
        terms: [khataNumber, customer?.name, engineNo],
      });

      imported += 1;
    });

    return { imported, skipped: 0 };
  })();
}
