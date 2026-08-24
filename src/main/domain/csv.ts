export interface CsvTable {
  headers: string[];
  rows: Record<string, string>[];
}

/**
 * A character-by-character scan rather than a split, because a showroom's
 * spreadsheet export will contain quoted addresses with commas in them.
 */
function splitFields(text: string): string[][] {
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let inQuotes = false;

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
      records.push(record);
      record = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }

  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  return records;
}

export function parseCsv(text: string): CsvTable {
  const withoutBom = text.replace(/^﻿/, '');
  if (withoutBom.trim() === '') {
    throw new Error('The file is empty');
  }

  const records = splitFields(withoutBom).filter(
    (record) => !(record.length === 1 && (record[0] ?? '').trim() === ''),
  );

  if (!records[0]) {
    throw new Error('The file is empty');
  }
  const headers = records[0].map((header) => header.trim());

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

  const rows = records.slice(1).map((values, index) => {
    if (values.length > headers.length) {
      throw new Error(
        `Row ${index + 2} has ${values.length} values but there are ${headers.length} columns`,
      );
    }

    const row: Record<string, string> = {};
    headers.forEach((header, column) => {
      row[header] = (values[column] ?? '').trim();
    });
    return row;
  });

  return { headers, rows };
}

export function requireColumns(table: CsvTable, required: string[]): void {
  const missing = required.filter((column) => !table.headers.includes(column));
  if (missing.length > 0) {
    throw new Error(`Missing columns: ${missing.join(', ')}`);
  }
}
