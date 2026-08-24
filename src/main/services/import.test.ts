import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { listMotorcycles } from '../repositories/motorcycles';
import { searchIndex } from '../repositories/searchIndex';
import { importMotorcyclesCsv, importPeopleCsv } from './import';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);
});

describe('importMotorcyclesCsv', () => {
  const header =
    'company,model,colour,engine_no,chassis_no,cost_price,sale_price,acquired_on,chit_status';

  it('imports each row as a motorcycle', () => {
    const report = importMotorcyclesCsv(
      db,
      `${header}
Honda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,pending
Honda,CD70,Black,ENG-2,CHS-2,150000,185000,2026-08-01,received`,
      NOW,
    );

    expect(report.imported).toBe(2);
    expect(listMotorcycles(db)).toHaveLength(2);
  });

  it('reads prices as whole rupees', () => {
    importMotorcyclesCsv(
      db,
      `${header}\nHonda,CD70,Red,ENG-1,CHS-1,"150,000","185,000",2026-08-01,pending`,
      NOW,
    );

    const [bike] = listMotorcycles(db);
    expect(bike.costPrice).toBe(150000);
    expect(bike.salePrice).toBe(185000);
  });

  it('honours the chit status column', () => {
    importMotorcyclesCsv(
      db,
      `${header}\nHonda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,received`,
      NOW,
    );

    expect(listMotorcycles(db)[0].chitStatus).toBe('received');
  });

  it('makes imported bikes findable', () => {
    importMotorcyclesCsv(
      db,
      `${header}\nHonda,CD70,Red,ENG-9981,CHS-4471,150000,185000,2026-08-01,pending`,
      NOW,
    );

    expect(searchIndex(db, 'ENG-9981')).toHaveLength(1);
    expect(searchIndex(db, 'CHS-4471')).toHaveLength(1);
  });

  it('rejects the whole file when one engine number is duplicated inside it', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}
Honda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,pending
Honda,CD70,Red,ENG-1,CHS-2,150000,185000,2026-08-01,pending`,
        NOW,
      ),
    ).toThrow(/UNIQUE constraint failed/);

    expect(listMotorcycles(db)).toHaveLength(0);
  });

  it('rejects the whole file when a price is not a number', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}
Honda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,pending
Honda,CD70,Red,ENG-2,CHS-2,abc,185000,2026-08-01,pending`,
        NOW,
      ),
    ).toThrow('Row 3: cost_price "abc" is not a number');

    expect(listMotorcycles(db)).toHaveLength(0);
  });

  it('rejects a malformed acquired date', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}\nHonda,CD70,Red,ENG-1,CHS-1,150000,185000,01/08/2026,pending`,
        NOW,
      ),
    ).toThrow('Row 2: acquired_on "01/08/2026" is not a YYYY-MM-DD date');
  });

  it('rejects a chit status outside the two allowed values', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}\nHonda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,maybe`,
        NOW,
      ),
    ).toThrow('Row 2: chit_status must be pending or received');
  });

  it('rejects a file missing a required column', () => {
    expect(() =>
      importMotorcyclesCsv(db, 'company,model\nHonda,CD70', NOW),
    ).toThrow(/Missing columns/);
  });

  it('rejects a blank engine number', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}\nHonda,CD70,Red,,CHS-1,150000,185000,2026-08-01,pending`,
        NOW,
      ),
    ).toThrow('Row 2: engine_no is required');
  });

  // A blank line anywhere above a bad row must not shift the reported row
  // number: parseCsv drops blank records before rows are built, so a naive
  // "array index + 2" scheme would misreport this as Row 3 instead of the
  // spreadsheet's true Row 4.
  it('reports the true physical line for a bad row that follows a blank line', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}
Honda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,pending

Honda,CD70,Red,ENG-2,CHS-2,abc,185000,2026-08-01,pending`,
        NOW,
      ),
    ).toThrow('Row 4: cost_price "abc" is not a number');
  });
});

describe('importPeopleCsv', () => {
  const header = 'name,cnic,phone,address,notes';

  it('imports each row as a person', () => {
    const report = importPeopleCsv(
      db,
      `${header}
Ali Raza,61101-1234567-1,0300-1234567,Charsadda Road,
Guarantor Sahib,61101-7654321-1,,,old customer`,
      NOW,
    );

    expect(report.imported).toBe(2);
    expect(searchIndex(db, 'Ali Raza')).toHaveLength(1);
  });

  it('makes people findable by CNIC without dashes', () => {
    importPeopleCsv(db, `${header}\nAli Raza,61101-1234567-1,,,`, NOW);
    expect(searchIndex(db, '6110112345671')).toHaveLength(1);
  });

  it('accepts a person with only a name', () => {
    expect(importPeopleCsv(db, `${header}\nJust A Name,,,,`, NOW).imported).toBe(1);
  });

  it('rejects a blank name', () => {
    expect(() => importPeopleCsv(db, `${header}\n,61101-1234567-1,,,`, NOW)).toThrow(
      'Row 2: name is required',
    );
  });

  it('rejects the whole file when one row is bad', () => {
    expect(() =>
      importPeopleCsv(db, `${header}\nAli Raza,61101,,,\n,61101,,,`, NOW),
    ).toThrow('Row 3: name is required');

    expect(searchIndex(db, 'Ali Raza')).toEqual([]);
  });
});
