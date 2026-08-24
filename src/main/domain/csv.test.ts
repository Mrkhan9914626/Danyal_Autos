import { describe, it, expect } from 'vitest';
import { parseCsv, requireColumns } from './csv';

describe('parseCsv', () => {
  it('reads headers and rows', () => {
    const table = parseCsv('name,cnic\nAli Raza,61101-1234567-1');

    expect(table.headers).toEqual(['name', 'cnic']);
    expect(table.rows).toEqual([{ name: 'Ali Raza', cnic: '61101-1234567-1' }]);
  });

  it('handles Windows line endings', () => {
    expect(parseCsv('name\r\nAli Raza\r\n').rows).toEqual([{ name: 'Ali Raza' }]);
  });

  it('strips a byte-order mark left by Excel', () => {
    expect(parseCsv('﻿name\nAli Raza').headers).toEqual(['name']);
  });

  it('trims whitespace around headers and values', () => {
    const table = parseCsv(' name , cnic \n Ali Raza , 61101 ');
    expect(table.rows).toEqual([{ name: 'Ali Raza', cnic: '61101' }]);
  });

  it('keeps commas inside quoted fields', () => {
    const table = parseCsv('name,address\nAli Raza,"Charsadda Road, Peshawar"');
    expect(table.rows[0].address).toBe('Charsadda Road, Peshawar');
  });

  it('handles an escaped quote inside a quoted field', () => {
    const table = parseCsv('name\n"Ali ""Raza"" Khan"');
    expect(table.rows[0].name).toBe('Ali "Raza" Khan');
  });

  it('keeps a newline inside a quoted field', () => {
    const table = parseCsv('name,address\nAli,"Line one\nLine two"');
    expect(table.rows[0].address).toBe('Line one\nLine two');
  });

  it('ignores trailing blank lines', () => {
    expect(parseCsv('name\nAli Raza\n\n\n').rows).toHaveLength(1);
  });

  it('fills missing trailing columns with empty strings', () => {
    const table = parseCsv('name,cnic,phone\nAli Raza,61101');
    expect(table.rows[0]).toEqual({ name: 'Ali Raza', cnic: '61101', phone: '' });
  });

  it('rejects a row with more columns than headers', () => {
    expect(() => parseCsv('name\nAli,Extra')).toThrow('Row 2 has 2 values but there are 1 columns');
  });

  it('rejects an empty file', () => {
    expect(() => parseCsv('')).toThrow('The file is empty');
  });

  it('rejects a file with headers but no rows', () => {
    expect(() => parseCsv('name,cnic\n')).toThrow('The file has no rows');
  });

  it('rejects a duplicate header', () => {
    expect(() => parseCsv('name,name\nAli,Raza')).toThrow('Duplicate column "name"');
  });

  it('reports the correct physical line for a bad row after a blank line', () => {
    expect(() => parseCsv('name\n\nAli,Extra')).toThrow('Row 3 has 2 values but there are 1 columns');
  });

  it('reports the correct physical line for a bad row after a quoted field with newline', () => {
    expect(() => parseCsv('name,address\nAli,"Line one\nLine two"\nRaza,111,222')).toThrow(
      'Row 4 has 3 values but there are 2 columns',
    );
  });

  it('rejects input that is only unmatched quotes', () => {
    expect(() => parseCsv('"')).toThrow('The file is empty');
  });

  it('rejects input that is only empty quotes', () => {
    expect(() => parseCsv('""')).toThrow('The file is empty');
  });

  it('exposes the true physical line each row started on, skipping blank lines', () => {
    const table = parseCsv('name\n\nAli Raza\nGuarantor Sahib');
    expect(table.rowLines).toEqual([3, 4]);
  });
});

describe('requireColumns', () => {
  it('accepts a table with every required column', () => {
    const table = parseCsv('name,cnic\nAli,61101');
    expect(() => requireColumns(table, ['name', 'cnic'])).not.toThrow();
  });

  it('names every missing column at once', () => {
    const table = parseCsv('name\nAli');
    expect(() => requireColumns(table, ['name', 'cnic', 'phone'])).toThrow(
      'Missing columns: cnic, phone',
    );
  });

  it('does not mind extra columns', () => {
    const table = parseCsv('name,cnic,notes\nAli,61101,vip');
    expect(() => requireColumns(table, ['name'])).not.toThrow();
  });
});
