import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings } from '../repositories/settings';
import { listMotorcycles } from '../repositories/motorcycles';
import { searchIndex } from '../repositories/searchIndex';
import { importMotorcyclesCsv, importPeopleCsv } from './import';
import { getAccount } from './payments';
import { getDayActivity } from './activity';
import { findSaleByKhata } from '../repositories/sales';
import { importSalesCsv } from './import';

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

  it('defaults to chit pending when the chit_status column is omitted entirely', () => {
    importMotorcyclesCsv(
      db,
      'company,model,colour,engine_no,chassis_no,cost_price,sale_price,acquired_on\n' +
        'Honda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01',
      NOW,
    );

    expect(listMotorcycles(db)[0].chitStatus).toBe('pending');
  });

  // A dot used as a thousands separator ("150.000") or scientific notation
  // ("1e3") both parse cleanly through Number(), so a naive parse would
  // silently store the wrong rupee figure instead of failing loudly.
  it('rejects a price using a dot as a thousands separator', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}\nHonda,CD70,Red,ENG-1,CHS-1,150.000,185000,2026-08-01,pending`,
        NOW,
      ),
    ).toThrow('Row 2: cost_price "150.000" is not a number');
  });

  it('rejects a price written in scientific notation', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}\nHonda,CD70,Red,ENG-1,CHS-1,1e3,185000,2026-08-01,pending`,
        NOW,
      ),
    ).toThrow('Row 2: cost_price "1e3" is not a number');
  });

  it('rejects a price with a bare trailing dot', () => {
    expect(() =>
      importMotorcyclesCsv(
        db,
        `${header}\nHonda,CD70,Red,ENG-1,CHS-1,150.,185000,2026-08-01,pending`,
        NOW,
      ),
    ).toThrow('Row 2: cost_price "150." is not a number');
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

describe('importSalesCsv', () => {
  const salesHeader =
    'khata_number,type,engine_no,customer_cnic,guarantor_cnic,sale_price,advance_amount,' +
    'opening_baqaya,sale_date,due_day,first_due_date,installment_amount,already_paid';

  beforeEach(() => {
    importMotorcyclesCsv(
      db,
      `company,model,colour,engine_no,chassis_no,cost_price,sale_price,acquired_on,chit_status
Honda,CD70,Red,ENG-1,CHS-1,150000,185000,2026-08-01,pending
Honda,CD70,Red,ENG-2,CHS-2,150000,185000,2026-08-01,pending`,
      NOW,
    );
    importPeopleCsv(
      db,
      `name,cnic,phone,address,notes
Ali Raza,61101-1234567-1,0300-1234567,,
Guarantor Sahib,61101-7654321-1,,,`,
      NOW,
    );
  });

  it('imports an untouched installment sale', () => {
    const report = importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,61101-7654321-1,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
      NOW,
    );

    expect(report.imported).toBe(1);

    const sale = findSaleByKhata(db, '1042')!;
    const account = getAccount(db, sale.id, '2026-08-06');
    expect(account.installments).toHaveLength(3);
    expect(account.outstanding).toBe(25000);
  });

  it('links the customer and guarantor by CNIC', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,61101-7654321-1,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
      NOW,
    );

    const sale = findSaleByKhata(db, '1042')!;
    const account = getAccount(db, sale.id, '2026-08-06');

    expect(account.customer.name).toBe('Ali Raza');
    expect(account.guarantor!.name).toBe('Guarantor Sahib');
  });

  it('takes the motorcycle out of stock', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
      NOW,
    );

    expect(listMotorcycles(db, { stockStatus: 'available' })).toHaveLength(1);
  });

  it('reproduces a mid-contract position from a running total', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,12000`,
      NOW,
    );

    const sale = findSaleByKhata(db, '1042')!;
    const account = getAccount(db, sale.id, '2026-10-06');

    // 12,000 clears installment 1 and part of 2.
    expect(account.installments[0].status).toBe('paid');
    expect(account.installments[1].allocated).toBe(3500);
    expect(account.outstanding).toBe(13000);
  });

  it('marks the imported money as an opening balance, not income', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,12000`,
      NOW,
    );

    const sale = findSaleByKhata(db, '1042')!;
    const account = getAccount(db, sale.id, '2026-10-06');
    const opening = account.payments.find((p) => p.kind === 'opening_balance')!;

    expect(opening.amount).toBe(12000);
    // It shows in the ledger but must never inflate the day's takings.
    expect(getDayActivity(db, '2026-08-05').total).toBe(0);
  });

  it('creates no opening-balance payment when nothing was paid', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
      NOW,
    );

    const sale = findSaleByKhata(db, '1042')!;
    const account = getAccount(db, sale.id, '2026-08-06');
    expect(account.payments.filter((p) => p.kind === 'opening_balance')).toHaveLength(0);
  });

  it('creates no advance payment either, since that money predates the system', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
      NOW,
    );

    expect(getDayActivity(db, '2026-08-05').advanceTotal).toBe(0);
  });

  it('imports a fully settled sale', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,25000`,
      NOW,
    );

    const sale = findSaleByKhata(db, '1042')!;
    expect(getAccount(db, sale.id, '2026-12-01').isComplete).toBe(true);
  });

  it('imports a cash sale with no schedule', () => {
    importSalesCsv(
      db,
      `${salesHeader}
1099,cash,ENG-2,61101-1234567-1,,185000,185000,0,2026-08-06,,,,0`,
      NOW,
    );

    const sale = findSaleByKhata(db, '1099')!;
    const account = getAccount(db, sale.id, '2026-08-07');

    expect(account.installments).toHaveLength(0);
    expect(account.isComplete).toBe(true);
  });

  it('rejects an unknown engine number', () => {
    expect(() =>
      importSalesCsv(
        db,
        `${salesHeader}
1042,installment,ENG-99,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
        NOW,
      ),
    ).toThrow('Row 2: no motorcycle with engine number "ENG-99"');
  });

  it('rejects an unknown customer CNIC', () => {
    expect(() =>
      importSalesCsv(
        db,
        `${salesHeader}
1042,installment,ENG-1,99999-9999999-9,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
        NOW,
      ),
    ).toThrow('Row 2: no person with CNIC "99999-9999999-9"');
  });

  it('rejects an already_paid larger than the baqaya', () => {
    expect(() =>
      importSalesCsv(
        db,
        `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,30000`,
        NOW,
      ),
    ).toThrow('Row 2: already_paid 30000 is more than the Baqaya Raqam 25000');

    // This guard fires after insertSale, insertInstallments and
    // markMotorcycleSold have already run for the row — the one case in this
    // file where rollback has to undo real writes, not just skip them.
    expect(findSaleByKhata(db, '1042')).toBeNull();
    expect(listMotorcycles(db, { stockStatus: 'available' })).toHaveLength(2);
  });

  it('rejects an unknown sale type', () => {
    expect(() =>
      importSalesCsv(
        db,
        `${salesHeader}
1042,lease,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
        NOW,
      ),
    ).toThrow('Row 2: type must be cash, installment or muddat');
  });

  it('rejects a due_day that is not a number', () => {
    expect(() =>
      importSalesCsv(
        db,
        `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,abc,2026-09-05,8500,0`,
        NOW,
      ),
    ).toThrow('Row 2: due_day "abc" must be a day of the month from 1 to 31');
  });

  it('rejects the whole file when the second row is bad', () => {
    expect(() =>
      importSalesCsv(
        db,
        `${salesHeader}
1042,installment,ENG-1,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0
1043,installment,ENG-99,61101-1234567-1,,185000,160000,25000,2026-08-05,5,2026-09-05,8500,0`,
        NOW,
      ),
    ).toThrow('Row 3: no motorcycle with engine number "ENG-99"');

    expect(findSaleByKhata(db, '1042')).toBeNull();
    expect(listMotorcycles(db, { stockStatus: 'available' })).toHaveLength(2);
  });
});
