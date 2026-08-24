import type { Db } from '../db/connection';
import type { ChitStatus, IsoDate, IsoTimestamp } from '../domain/types';
import { parseCsv, requireColumns, type CsvTable } from '../domain/csv';
import { insertMotorcycle, setChitStatus } from '../repositories/motorcycles';
import { indexEntity } from '../repositories/searchIndex';
import { insertPerson } from '../repositories/people';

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
