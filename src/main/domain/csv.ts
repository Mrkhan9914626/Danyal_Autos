export interface CsvTable {
  headers: string[];
  rows: Record<string, string>[];
  /**
   * The physical 1-based line each row started on, parallel to `rows` (same
   * length, same order). Blank lines are dropped before rows are built, so a
   * row's position in the array is not its line — this is what lets error
   * messages point at the true line in the operator's spreadsheet.
   */
  rowLines: number[];
}

interface RecordWithLine {
  fields: string[];
  lineNumber: number;
}

/**
 * A character-by-character scan rather than a split, because a showroom's
 * spreadsheet export will contain quoted addresses with commas in them.
 * Returns records paired with the 1-based physical line number each started on.
 */
function splitFields(text: string): RecordWithLine[] {
  const records: RecordWithLine[] = [];
  let field = '';
  let record: string[] = [];
  let inQuotes = false;
  let lineNumber = 1;
  let recordStartLine = 1;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (char === '\n') {
          lineNumber += 1;
        }
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      record.push(field);
      field = '';
    } else if (char === '\n') {
      record.push(field);
      records.push({ fields: record, lineNumber: recordStartLine });
      record = [];
      field = '';
      lineNumber += 1;
      recordStartLine = lineNumber;
    } else if (char !== '\r') {
      field += char;
    }
  }

  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push({ fields: record, lineNumber: recordStartLine });
  }

  return records;
}

export function parseCsv(text: string): CsvTable {
  const withoutBom = text.replace(/^﻿/, '');
  if (withoutBom.trim() === '') {
    throw new Error('The file is empty');
  }

  const records = splitFields(withoutBom).filter(
    (record) => !(record.fields.length === 1 && (record.fields[0] ?? '').trim() === ''),
  );

  if (!records[0]) {
    // Input consisted only of quotes or was otherwise not recognized as records.
    throw new Error('The file is empty');
  }
  const headers = records[0].fields.map((header) => header.trim());

  const seen = new Set<string>();
  for (const header of headers) {
    if (seen.has(header)) {
      throw new Error(`Duplicate column "${header}"`);
    }
    seen.add(header);
  }

  if (records.length < 2) {
    throw new Error('The file has no rows');
  }

  const rows: Record<string, string>[] = [];
  const rowLines: number[] = [];

  for (const record of records.slice(1)) {
    const values = record.fields;
    if (values.length > headers.length) {
      throw new Error(
        `Row ${record.lineNumber} has ${values.length} values but there are ${headers.length} columns`,
      );
    }

    const row: Record<string, string> = {};
    headers.forEach((header, column) => {
      row[header] = (values[column] ?? '').trim();
    });
    rows.push(row);
    rowLines.push(record.lineNumber);
  }

  return { headers, rows, rowLines };
}

export function requireColumns(table: CsvTable, required: string[]): void {
  const missing = required.filter((column) => !table.headers.includes(column));
  if (missing.length > 0) {
    throw new Error(`Missing columns: ${missing.join(', ')}`);
  }
}
