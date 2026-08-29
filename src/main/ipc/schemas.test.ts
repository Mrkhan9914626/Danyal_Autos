import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import {
  addBatchSchema,
  createPersonSchema,
  updatePersonSchema,
  deletePersonSchema,
  deleteMotorcycleSchema,
  createSaleSchema,
  receiveCustomerChitSchema,
  recordPaymentSchema,
  searchSchema,
  grantExtensionSchema,
  logCallSchema,
  dismissSchema,
  daySchema,
  setSettingSchema,
  setManySettingsSchema,
  collectionsChartSchema,
} from './schemas';

describe('addBatchSchema', () => {
  const valid = {
    shared: {
      company: 'Honda', model: 'CD70', colour: 'Red',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    units: [{ engineNo: 'ENG-1', chassisNo: 'CHS-1' }],
  };

  it('accepts a valid batch', () => {
    expect(addBatchSchema.parse(valid).units).toHaveLength(1);
  });

  it('rejects an empty unit list', () => {
    expect(() => addBatchSchema.parse({ ...valid, units: [] })).toThrow();
  });

  it('rejects a fractional price', () => {
    expect(() =>
      addBatchSchema.parse({ ...valid, shared: { ...valid.shared, costPrice: 150000.5 } }),
    ).toThrow();
  });

  it('rejects a malformed acquired date', () => {
    expect(() =>
      addBatchSchema.parse({ ...valid, shared: { ...valid.shared, acquiredOn: '01/08/2026' } }),
    ).toThrow();
  });

  // SHR-07: the shape regex alone let '2026-02-31' and '2026-13-45' through —
  // dates that fit \d{4}-\d{2}-\d{2} but do not exist on any calendar.
  it('rejects a calendar date that does not exist', () => {
    expect(() =>
      addBatchSchema.parse({ ...valid, shared: { ...valid.shared, acquiredOn: '2026-02-31' } }),
    ).toThrow();
  });

  it('rejects a month past 12', () => {
    expect(() =>
      addBatchSchema.parse({ ...valid, shared: { ...valid.shared, acquiredOn: '2026-13-45' } }),
    ).toThrow();
  });

  it('rejects a blank engine number', () => {
    expect(() =>
      addBatchSchema.parse({ ...valid, units: [{ engineNo: '  ', chassisNo: 'CHS-1' }] }),
    ).toThrow();
  });
});

describe('createPersonSchema', () => {
  it('parses an omitted optional field as null, not undefined', () => {
    const parsed = createPersonSchema.parse({ name: 'Ali Raza' });
    expect(parsed.phone).toBeNull();
  });
});

describe('createSaleSchema', () => {
  const base = {
    khataNumber: '1042',
    type: 'installment',
    motorcycleId: 1,
    customerId: 1,
    salePrice: 185000,
    advanceAmount: 40000,
    saleDate: '2026-08-05',
    method: 'cash',
    firstDueDate: '2026-09-05',
    installmentAmount: 8500,
  };

  it('accepts a valid installment sale', () => {
    expect(createSaleSchema.parse(base).khataNumber).toBe('1042');
  });

  it('rejects an unknown sale type', () => {
    expect(() => createSaleSchema.parse({ ...base, type: 'lease' })).toThrow();
  });

  it('rejects an unknown payment method', () => {
    expect(() => createSaleSchema.parse({ ...base, method: 'crypto' })).toThrow();
  });

  it('rejects a blank khata number', () => {
    expect(() => createSaleSchema.parse({ ...base, khataNumber: '' })).toThrow();
  });

  it('accepts the chit received flag', () => {
    expect(createSaleSchema.parse({ ...base, chitReceived: true }).chitReceived).toBe(true);
    expect(createSaleSchema.parse(base).chitReceived).toBeUndefined();
  });

  it('rejects a non-boolean chit received flag', () => {
    expect(() => createSaleSchema.parse({ ...base, chitReceived: 'yes' })).toThrow();
  });

  it('accepts a cash sale with no schedule fields', () => {
    const cash = {
      khataNumber: '1050', type: 'cash', motorcycleId: 1, customerId: 1,
      salePrice: 185000, advanceAmount: 185000, saleDate: '2026-08-05', method: 'cash',
    };
    expect(createSaleSchema.parse(cash).type).toBe('cash');
  });

  // New Sale sends the people as details rather than saving them first, so a
  // rejected sale leaves nobody on file to be duplicated by the retry.
  describe('the people it carries', () => {
    const { customerId, ...withoutCustomer } = base;

    it('accepts the details of a new customer in place of an id', () => {
      const parsed = createSaleSchema.parse({
        ...withoutCustomer,
        customer: { name: 'Nadia Bibi', cnic: '61101-9999999-9' },
      });

      expect(parsed.customer!.name).toBe('Nadia Bibi');
      expect(parsed.customer!.phone).toBeNull();
      expect(parsed.customerId).toBeUndefined();
    });

    it('accepts the details of a new guarantor alongside them', () => {
      const parsed = createSaleSchema.parse({
        ...withoutCustomer,
        customer: { name: 'Nadia Bibi' },
        guarantor: { name: 'Zameen Sahib' },
      });

      expect(parsed.guarantor!.name).toBe('Zameen Sahib');
      expect(parsed.guarantorId).toBeNull();
    });

    it('still accepts a customer already on file', () => {
      expect(createSaleSchema.parse(base).customerId).toBe(1);
    });

    it('refuses a customer given both ways at once', () => {
      expect(() =>
        createSaleSchema.parse({ ...base, customer: { name: 'Nadia Bibi' } }),
      ).toThrow(/either a customer already on file or the details of a new one/);
    });

    it('refuses a sale with no customer at all', () => {
      expect(() => createSaleSchema.parse(withoutCustomer)).toThrow(
        /either a customer already on file or the details of a new one/,
      );
    });

    it('refuses a guarantor given both ways at once', () => {
      expect(() =>
        createSaleSchema.parse({ ...base, guarantorId: 2, guarantor: { name: 'Zameen Sahib' } }),
      ).toThrow(/not both/);
    });

    // SHR-13: a person could stand guarantor for their own sale, which
    // defeats the entire point of having one.
    it('refuses a guarantor who is the same person as the customer', () => {
      expect(() =>
        createSaleSchema.parse({ ...base, customerId: 1, guarantorId: 1 }),
      ).toThrow(/guarantor cannot be the same person as the customer/);
    });

    it('accepts a different person as guarantor', () => {
      expect(createSaleSchema.parse({ ...base, customerId: 1, guarantorId: 2 }).guarantorId).toBe(2);
    });

    it('accepts an inline guarantor even though it has no id to collide with', () => {
      const parsed = createSaleSchema.parse({
        ...base,
        customerId: 1,
        guarantor: { name: 'Zameen Sahib' },
      });
      expect(parsed.guarantor!.name).toBe('Zameen Sahib');
    });

    it('names the trouble in a sentence, which is what the handler passes on', () => {
      // Only `custom` issues reach the screen word for word; anything else
      // arrives as "Please check these fields and try again: ...".
      const result = createSaleSchema.safeParse(withoutCustomer);

      expect(result.success).toBe(false);
      expect(result.error!.issues[0]!.code).toBe('custom');
    });
  });

  // SHR-12: Baqaya Raqam is a free-typed field with no cross-check against
  // the other two money fields, so a sale could save with figures that do
  // not add up — an advance bigger than the price, or a baqaya bigger than
  // what is actually left owing.
  describe('the numbers it carries', () => {
    it('refuses an advance bigger than the sale price', () => {
      expect(() =>
        createSaleSchema.parse({ ...base, salePrice: 100000, advanceAmount: 500000, openingBaqaya: 999999 }),
      ).toThrow(/advance/i);
    });

    it('refuses a baqaya bigger than the price minus the advance', () => {
      expect(() =>
        createSaleSchema.parse({ ...base, salePrice: 185000, advanceAmount: 40000, openingBaqaya: 999999 }),
      ).toThrow(/baqaya/i);
    });

    it('accepts a baqaya that matches price minus advance', () => {
      const parsed = createSaleSchema.parse({
        ...base, salePrice: 185000, advanceAmount: 40000, openingBaqaya: 145000,
      });
      expect(parsed.openingBaqaya).toBe(145000);
    });

    it('accepts a sale with no opening baqaya sent at all', () => {
      expect(createSaleSchema.parse(base).openingBaqaya).toBeUndefined();
    });

    it('accepts a cash sale where advance equals the price', () => {
      const cash = {
        khataNumber: '1050', type: 'cash', motorcycleId: 1, customerId: 1,
        salePrice: 185000, advanceAmount: 185000, saleDate: '2026-08-05', method: 'cash',
      };
      expect(createSaleSchema.parse(cash).advanceAmount).toBe(185000);
    });
  });

  // SHR-07: only the shape of the date was checked, so a sale dated Feb 31st
  // saved without complaint and sorted wrong forever.
  describe('the dates it carries', () => {
    it('rejects a sale date that does not exist', () => {
      expect(() => createSaleSchema.parse({ ...base, saleDate: '2026-02-31' })).toThrow();
    });

    it('rejects a muddat installment due date that does not exist', () => {
      const muddat = {
        khataNumber: '1042', type: 'muddat', motorcycleId: 1, customerId: 1,
        salePrice: 145000, advanceAmount: 0, saleDate: '2026-08-05', method: 'cash',
        openingBaqaya: 145000,
        installments: [{ dueDate: '2026-13-45', amount: 145000 }],
      };
      expect(() => createSaleSchema.parse(muddat)).toThrow();
    });
  });
});

describe('recordPaymentSchema', () => {
  const valid = { saleId: 1, amount: 8500, method: 'cash', notes: null };

  it('accepts a valid payment', () => {
    expect(recordPaymentSchema.parse(valid).amount).toBe(8500);
  });

  it('rejects a zero amount', () => {
    expect(() => recordPaymentSchema.parse({ ...valid, amount: 0 })).toThrow();
  });

  it('rejects a negative amount', () => {
    expect(() => recordPaymentSchema.parse({ ...valid, amount: -100 })).toThrow();
  });

  it('rejects a fractional amount', () => {
    expect(() => recordPaymentSchema.parse({ ...valid, amount: 8500.75 })).toThrow();
  });

  it('accepts an explicit payment date', () => {
    expect(recordPaymentSchema.parse({ ...valid, paidOn: '2026-08-20' }).paidOn).toBe('2026-08-20');
  });

  it('leaves the payment date undefined when omitted', () => {
    expect(recordPaymentSchema.parse(valid).paidOn).toBeUndefined();
  });

  it('rejects a malformed payment date', () => {
    expect(() => recordPaymentSchema.parse({ ...valid, paidOn: '20-08-2026' })).toThrow();
  });

  it('rejects a payment date that does not exist', () => {
    expect(() => recordPaymentSchema.parse({ ...valid, paidOn: '2026-02-31' })).toThrow();
  });
});

describe('searchSchema', () => {
  it('accepts a query', () => {
    expect(searchSchema.parse({ query: 'Ali' }).query).toBe('Ali');
  });

  it('rejects a missing query', () => {
    expect(() => searchSchema.parse({})).toThrow();
  });
});

describe('grantExtensionSchema', () => {
  const valid = { installmentId: 1, newDueDate: '2026-12-20', reason: 'crop money' };

  it('accepts a valid extension', () => {
    expect(grantExtensionSchema.parse(valid).newDueDate).toBe('2026-12-20');
  });

  it('accepts an extension with no reason', () => {
    expect(grantExtensionSchema.parse({ installmentId: 1, newDueDate: '2026-12-20' })).toBeTruthy();
  });

  it('rejects a malformed date', () => {
    expect(() => grantExtensionSchema.parse({ ...valid, newDueDate: '20/12/2026' })).toThrow();
  });
});

describe('logCallSchema', () => {
  it('accepts each allowed outcome', () => {
    for (const outcome of ['promised', 'no_answer', 'refused', 'paid', 'other']) {
      expect(logCallSchema.parse({ saleId: 1, outcome }).outcome).toBe(outcome);
    }
  });

  it('rejects an outcome outside the set', () => {
    expect(() => logCallSchema.parse({ saleId: 1, outcome: 'shouted' })).toThrow();
  });
});

describe('dismissSchema', () => {
  it('accepts a dismissal with an end date', () => {
    expect(dismissSchema.parse({ saleId: 1, until: '2026-12-31' }).until).toBe('2026-12-31');
  });

  it('requires an end date', () => {
    expect(() => dismissSchema.parse({ saleId: 1 })).toThrow();
  });
});

describe('daySchema', () => {
  it('accepts an ISO date', () => {
    expect(daySchema.parse({ date: '2026-09-05' }).date).toBe('2026-09-05');
  });

  it('rejects a non-ISO date', () => {
    expect(() => daySchema.parse({ date: '05-09-2026' })).toThrow();
  });
});

describe('setSettingSchema', () => {
  it('accepts a whole-number backup retention', () => {
    const parsed = setSettingSchema.parse({ key: 'backup_retention', value: '60' });
    expect(parsed.value).toBe('60');
  });

  // Number('') is 0 and Number('6O') is NaN — either would reach pruneSnapshots
  // as a bad "keep" count if this refine did not stop it here first.
  it('rejects a blank backup retention', () => {
    expect(() => setSettingSchema.parse({ key: 'backup_retention', value: '' })).toThrow(
      'Backups to keep must be a whole number of at least 1.',
    );
  });

  it('rejects a non-numeric backup retention', () => {
    expect(() => setSettingSchema.parse({ key: 'backup_retention', value: '6O' })).toThrow(
      'Backups to keep must be a whole number of at least 1.',
    );
  });

  it('rejects a zero backup retention', () => {
    expect(() => setSettingSchema.parse({ key: 'backup_retention', value: '0' })).toThrow(
      'Backups to keep must be a whole number of at least 1.',
    );
  });

  it('leaves other settings alone', () => {
    const parsed = setSettingSchema.parse({ key: 'showroom_name', value: '' });
    expect(parsed.value).toBe('');
  });

  it('accepts an empty backup folder as "not configured yet"', () => {
    const parsed = setSettingSchema.parse({ key: 'backup_folder', value: '' });
    expect(parsed.value).toBe('');
  });

  it('accepts a backup folder that exists', () => {
    const parsed = setSettingSchema.parse({ key: 'backup_folder', value: process.cwd() });
    expect(parsed.value).toBe(process.cwd());
  });

  it('rejects a backup folder that does not exist', () => {
    expect(() =>
      setSettingSchema.parse({ key: 'backup_folder', value: 'Z:\\does\\not\\exist\\at\\all' }),
    ).toThrow('That folder does not exist.');
  });

  it('rejects a backup folder that is a file, not a directory', () => {
    expect(() =>
      setSettingSchema.parse({
        key: 'backup_folder',
        value: join(process.cwd(), 'package.json'),
      }),
    ).toThrow('That folder does not exist.');
  });
});

describe('setManySettingsSchema', () => {
  const valid = {
    entries: [
      { key: 'showroom_name', value: 'Danyal Motors' },
      { key: 'defaulter_threshold', value: '3' },
    ],
  };

  it('accepts a batch of valid entries', () => {
    expect(setManySettingsSchema.parse(valid).entries).toHaveLength(2);
  });

  it('rejects the whole batch if one entry is invalid', () => {
    expect(() =>
      setManySettingsSchema.parse({
        entries: [...valid.entries, { key: 'backup_retention', value: '0' }],
      }),
    ).toThrow('Backups to keep must be a whole number of at least 1.');
  });

  it('rejects an empty batch', () => {
    expect(() => setManySettingsSchema.parse({ entries: [] })).toThrow();
  });
});

describe('collectionsChartSchema', () => {
  const valid = { mode: 'month', anchor: '2026-09-15' };

  it('accepts each of the three valid modes', () => {
    expect(collectionsChartSchema.parse(valid).mode).toBe('month');
    expect(collectionsChartSchema.parse({ ...valid, mode: 'week' }).mode).toBe('week');
    expect(collectionsChartSchema.parse({ ...valid, mode: 'year' }).mode).toBe('year');
  });

  it('rejects an unknown mode', () => {
    expect(() => collectionsChartSchema.parse({ ...valid, mode: 'day' })).toThrow();
  });

  it('rejects a malformed anchor date', () => {
    expect(() => collectionsChartSchema.parse({ ...valid, anchor: '15/09/2026' })).toThrow();
  });
});

describe('updatePersonSchema', () => {
  const valid = { personId: 11, password: 'owner1', name: 'Ali Raza' };

  it('fills every omitted detail with null', () => {
    const parsed = updatePersonSchema.parse(valid);

    expect(parsed.fatherName).toBeNull();
    expect(parsed.phone).toBeNull();
    expect(parsed.address).toBeNull();
    expect(parsed.cnic).toBeNull();
    expect(parsed.notes).toBeNull();
  });

  it('keeps the details that were supplied', () => {
    const parsed = updatePersonSchema.parse({
      ...valid, fatherName: 'Rehmat Khan', phone: '0300-1234567',
      address: 'Model Town', cnic: '61101-1234567-1', notes: 'Pays early',
    });

    expect(parsed.name).toBe('Ali Raza');
    expect(parsed.cnic).toBe('61101-1234567-1');
  });

  it('trims a padded name', () => {
    expect(updatePersonSchema.parse({ ...valid, name: '  Ali Raza  ' }).name).toBe('Ali Raza');
  });

  it('rejects a blank name', () => {
    expect(() => updatePersonSchema.parse({ ...valid, name: '   ' })).toThrow();
  });

  it('rejects a missing password', () => {
    expect(() => updatePersonSchema.parse({ personId: 11, name: 'Ali Raza' })).toThrow();
  });

  it('accepts an empty password, which the handler judges', () => {
    expect(updatePersonSchema.parse({ ...valid, password: '' }).password).toBe('');
  });

  it('rejects a non-positive person id', () => {
    expect(() => updatePersonSchema.parse({ ...valid, personId: 0 })).toThrow();
  });
});

describe('deleteMotorcycleSchema', () => {
  it('accepts a motorcycle id and password', () => {
    expect(deleteMotorcycleSchema.parse({ motorcycleId: 7, password: 'owner1' })).toEqual({
      motorcycleId: 7, password: 'owner1',
    });
  });

  it('rejects a missing password', () => {
    expect(() => deleteMotorcycleSchema.parse({ motorcycleId: 7 })).toThrow();
  });

  it('rejects a non-positive motorcycle id', () => {
    expect(() => deleteMotorcycleSchema.parse({ motorcycleId: 0, password: 'owner1' })).toThrow();
  });
});

describe('deletePersonSchema', () => {
  it('accepts a person id and password', () => {
    expect(deletePersonSchema.parse({ personId: 11, password: 'owner1' })).toEqual({
      personId: 11, password: 'owner1',
    });
  });

  it('rejects a missing password', () => {
    expect(() => deletePersonSchema.parse({ personId: 11 })).toThrow();
  });

  it('rejects a non-positive person id', () => {
    expect(() => deletePersonSchema.parse({ personId: -1, password: 'owner1' })).toThrow();
  });
});

describe('receiveCustomerChitSchema', () => {
  it('accepts a sale id', () => {
    expect(receiveCustomerChitSchema.parse({ saleId: 1 })).toEqual({ saleId: 1 });
  });

  it('rejects a non-positive sale id', () => {
    expect(() => receiveCustomerChitSchema.parse({ saleId: 0 })).toThrow();
  });

  it('rejects a missing sale id', () => {
    expect(() => receiveCustomerChitSchema.parse({})).toThrow();
  });
});
