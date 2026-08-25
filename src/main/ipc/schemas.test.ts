import { describe, it, expect } from 'vitest';
import {
  addBatchSchema,
  createPersonSchema,
  createSaleSchema,
  recordPaymentSchema,
  searchSchema,
  grantExtensionSchema,
  logCallSchema,
  dismissSchema,
  daySchema,
  setSettingSchema,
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
