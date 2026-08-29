import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { searchIndex } from '../repositories/searchIndex';
import { findPersonById, updatePersonImagePath } from '../repositories/people';
import { findMotorcycleById } from '../repositories/motorcycles';
import { findSaleById, listSales } from '../repositories/sales';
import { listPaymentsBySale } from '../repositories/payments';
import { listInstallmentsBySale } from '../repositories/installments';
import { seedDefaultSettings } from '../repositories/settings';
import { addMotorcycleBatch } from './stock';
import { createSale } from './sales';
import { recordPayment } from './payments';
import { grantInstallmentExtension, logCollectionCall, dismissCollectionAlert } from './collections';
import { createPerson, updatePersonDetails, removePerson } from './people';

const NOW = '2026-08-22T10:00:00.000Z';
const TODAY = '2026-08-22';
let db: Db;
let bikeIds: number[];
let nextKhata = 0;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);
  nextKhata = 0;

  bikeIds = addMotorcycleBatch(
    db,
    {
      company: 'Honda', model: 'CD70',
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    [
      { engineNo: 'ENG-1', chassisNo: 'CHS-1' },
      { engineNo: 'ENG-2', chassisNo: 'CHS-2' },
    ],
    NOW,
  );
});

/** An installment sale with an advance, so there is a real khata to erase. */
function installmentSale(customerId: number, guarantorId: number | null = null, bike = 0): number {
  nextKhata += 1;
  return createSale(
    db,
    {
      khataNumber: `K-${nextKhata}`,
      type: 'installment',
      motorcycleId: bikeIds[bike]!,
      customerId,
      guarantorId,
      salePrice: 185000,
      advanceAmount: 50000,
      saleDate: '2026-08-05',
      method: 'cash',
      firstDueDate: '2026-09-05',
      installmentCount: 5,
    },
    NOW,
  ).saleId;
}

describe('updatePersonDetails', () => {
  it('saves the corrected details', () => {
    const id = createPerson(db, { name: 'Ali Rza', phone: '0300-1111111' }, NOW);
    updatePersonDetails(db, id, {
      name: 'Ali Raza', fatherName: 'Rehmat Khan', phone: '0301-2222222',
      address: 'Model Town, Lahore', cnic: '61101-1234567-1', notes: null,
    });

    const person = findPersonById(db, id)!;
    expect(person.name).toBe('Ali Raza');
    expect(person.phone).toBe('0301-2222222');
  });

  it('makes the person findable by their corrected name, CNIC and phone', () => {
    const id = createPerson(db, { name: 'Ali Rza' }, NOW);
    updatePersonDetails(db, id, {
      name: 'Ali Raza', fatherName: null, phone: '0301-2222222',
      address: null, cnic: '61101-1234567-1', notes: null,
    });

    expect(searchIndex(db, 'Ali Raza').map((hit) => hit.entityId)).toContain(id);
    expect(searchIndex(db, '611011234567').map((hit) => hit.entityId)).toContain(id);
    expect(searchIndex(db, '0301-2222222').map((hit) => hit.entityId)).toContain(id);
  });

  it('stops finding the person by the typo that was corrected', () => {
    const id = createPerson(db, { name: 'Ali Rza' }, NOW);
    updatePersonDetails(db, id, {
      name: 'Ali Raza', fatherName: null, phone: null, address: null, cnic: null, notes: null,
    });

    expect(searchIndex(db, 'Ali Rza')).toEqual([]);
  });

  it('shows the corrected name as the search label', () => {
    const id = createPerson(db, { name: 'Ali Rza' }, NOW);
    updatePersonDetails(db, id, {
      name: 'Ali Raza', fatherName: null, phone: null, address: null, cnic: null, notes: null,
    });

    expect(searchIndex(db, 'Ali Raza')[0]!.label).toBe('Ali Raza');
  });

  it('rejects an edit for a person who does not exist', () => {
    expect(() =>
      updatePersonDetails(db, 999, {
        name: 'Ghost', fatherName: null, phone: null, address: null, cnic: null, notes: null,
      }),
    ).toThrow(/not found/i);
  });
});

describe('removePerson, with no contracts', () => {
  it('deletes the person', () => {
    const id = createPerson(db, { name: 'Duplicate Entry' }, NOW);
    removePerson(db, id);

    expect(findPersonById(db, id)).toBeNull();
  });

  it('stops the deleted person appearing in search', () => {
    const id = createPerson(db, { name: 'Duplicate Entry' }, NOW);
    removePerson(db, id);

    expect(searchIndex(db, 'Duplicate Entry')).toEqual([]);
  });

  it('returns the CNIC image path so the caller can remove the file', () => {
    const id = createPerson(db, { name: 'Duplicate Entry' }, NOW);
    updatePersonImagePath(db, id, 'images/person-1.jpg');

    expect(removePerson(db, id).cnicFrontPath).toBe('images/person-1.jpg');
  });

  it('reports nothing erased', () => {
    const id = createPerson(db, { name: 'Duplicate Entry' }, NOW);

    expect(removePerson(db, id)).toEqual({
      cnicFrontPath: null, contractsDeleted: 0, paymentsDeleted: 0, strandedGuarantorPhotos: [],
    });
  });

  it('rejects a delete for a person who does not exist', () => {
    expect(() => removePerson(db, 999)).toThrow(/not found/i);
  });
});

describe('removePerson, with contracts', () => {
  it('deletes a customer who still owes money on an active contract', () => {
    const id = createPerson(db, { name: 'Ali Raza' }, NOW);
    installmentSale(id);

    removePerson(db, id);

    expect(findPersonById(db, id)).toBeNull();
  });

  it('erases the contract itself', () => {
    const id = createPerson(db, { name: 'Ali Raza' }, NOW);
    const saleId = installmentSale(id);

    removePerson(db, id);

    expect(findSaleById(db, saleId)).toBeNull();
  });

  it('erases the installments and payments of that contract', () => {
    const id = createPerson(db, { name: 'Ali Raza' }, NOW);
    const saleId = installmentSale(id);
    recordPayment(db, { saleId, amount: 27000, method: 'cash', paidAt: NOW }, TODAY);

    removePerson(db, id);

    expect(listPaymentsBySale(db, saleId)).toEqual([]);
    expect(listInstallmentsBySale(db, saleId)).toEqual([]);
  });

  it('erases extensions, calls and dismissals hanging off the contract', () => {
    const id = createPerson(db, { name: 'Ali Raza' }, NOW);
    const saleId = installmentSale(id);
    const firstInstallment = listInstallmentsBySale(db, saleId)[0]!;
    grantInstallmentExtension(
      db,
      { installmentId: firstInstallment.id, newDueDate: '2026-09-20', reason: 'Crop money late' },
      TODAY,
    );
    logCollectionCall(db, { saleId, outcome: 'promised', notes: null }, TODAY);
    dismissCollectionAlert(db, { saleId, until: '2026-09-30', reason: null }, TODAY);

    expect(() => removePerson(db, id)).not.toThrow();
    expect(findSaleById(db, saleId)).toBeNull();
  });

  it('returns the motorcycle to available stock', () => {
    const id = createPerson(db, { name: 'Ali Raza' }, NOW);
    installmentSale(id);
    expect(findMotorcycleById(db, bikeIds[0]!)!.stockStatus).toBe('sold');

    removePerson(db, id);

    expect(findMotorcycleById(db, bikeIds[0]!)!.stockStatus).toBe('available');
  });

  it('erases every contract when the customer has more than one', () => {
    const id = createPerson(db, { name: 'Ali Raza' }, NOW);
    installmentSale(id, null, 0);
    installmentSale(id, null, 1);

    removePerson(db, id);

    expect(listSales(db)).toEqual([]);
    expect(findMotorcycleById(db, bikeIds[1]!)!.stockStatus).toBe('available');
  });

  it('reports how many contracts and payments were erased', () => {
    const id = createPerson(db, { name: 'Ali Raza' }, NOW);
    const saleId = installmentSale(id);
    recordPayment(db, { saleId, amount: 27000, method: 'cash', paidAt: NOW }, TODAY);

    // The advance counts as a payment too, so this contract carries two.
    expect(removePerson(db, id)).toEqual({
      cnicFrontPath: null, contractsDeleted: 1, paymentsDeleted: 2, strandedGuarantorPhotos: [],
    });
  });

  it('stops the erased contract and its payments appearing in search', () => {
    const id = createPerson(db, { name: 'Ali Raza' }, NOW);
    const saleId = installmentSale(id);
    const khata = findSaleById(db, saleId)!.khataNumber;
    const receipt = listPaymentsBySale(db, saleId)[0]!.receiptNo;

    removePerson(db, id);

    expect(searchIndex(db, khata)).toEqual([]);
    expect(searchIndex(db, receipt)).toEqual([]);
  });
});

describe('removePerson, when the person guaranteed someone else', () => {
  it('keeps the other customer’s contract', () => {
    const customer = createPerson(db, { name: 'Ali Raza' }, NOW);
    const guarantor = createPerson(db, { name: 'Guarantor Sahib' }, NOW);
    const saleId = installmentSale(customer, guarantor);

    removePerson(db, guarantor);

    expect(findSaleById(db, saleId)).not.toBeNull();
    expect(findPersonById(db, customer)).not.toBeNull();
  });

  it('clears the guarantor link so nothing points at the deleted person', () => {
    const customer = createPerson(db, { name: 'Ali Raza' }, NOW);
    const guarantor = createPerson(db, { name: 'Guarantor Sahib' }, NOW);
    const saleId = installmentSale(customer, guarantor);

    removePerson(db, guarantor);

    expect(findSaleById(db, saleId)!.guarantorId).toBeNull();
  });

  it('leaves the other customer’s motorcycle sold', () => {
    const customer = createPerson(db, { name: 'Ali Raza' }, NOW);
    const guarantor = createPerson(db, { name: 'Guarantor Sahib' }, NOW);
    installmentSale(customer, guarantor);

    removePerson(db, guarantor);

    expect(findMotorcycleById(db, bikeIds[0]!)!.stockStatus).toBe('sold');
  });

  it('reports no contracts erased, because guaranteeing is not owning', () => {
    const customer = createPerson(db, { name: 'Ali Raza' }, NOW);
    const guarantor = createPerson(db, { name: 'Guarantor Sahib' }, NOW);
    installmentSale(customer, guarantor);

    expect(removePerson(db, guarantor).contractsDeleted).toBe(0);
  });
});

describe('removePerson, when a guarantor is stranded', () => {
  it('deletes a guarantor who was only ever a guarantor on the deleted contract', () => {
    const customer = createPerson(db, { name: 'Ali Raza' }, NOW);
    const guarantor = createPerson(db, { name: 'Guarantor Sahib' }, NOW);
    installmentSale(customer, guarantor);

    removePerson(db, customer);

    expect(findPersonById(db, guarantor)).toBeNull();
  });

  it('stops the stranded guarantor appearing in search', () => {
    const customer = createPerson(db, { name: 'Ali Raza' }, NOW);
    const guarantor = createPerson(db, { name: 'Guarantor Sahib' }, NOW);
    installmentSale(customer, guarantor);

    removePerson(db, customer);

    expect(searchIndex(db, 'Guarantor Sahib')).toEqual([]);
  });

  it("returns the stranded guarantor's CNIC photo so the caller can remove the file", () => {
    const customer = createPerson(db, { name: 'Ali Raza' }, NOW);
    const guarantor = createPerson(db, { name: 'Guarantor Sahib' }, NOW);
    updatePersonImagePath(db, guarantor, 'images/person-guarantor.jpg');
    installmentSale(customer, guarantor);

    expect(removePerson(db, customer).strandedGuarantorPhotos).toEqual([
      'images/person-guarantor.jpg',
    ]);
  });

  it('keeps a guarantor who also guaranteed a contract that survives', () => {
    const customerA = createPerson(db, { name: 'Ali Raza' }, NOW);
    const customerB = createPerson(db, { name: 'Bilal Khan' }, NOW);
    const guarantor = createPerson(db, { name: 'Guarantor Sahib' }, NOW);
    installmentSale(customerA, guarantor, 0);
    const survivingSale = installmentSale(customerB, guarantor, 1);

    const result = removePerson(db, customerA);

    expect(findPersonById(db, guarantor)).not.toBeNull();
    expect(findSaleById(db, survivingSale)!.guarantorId).toBe(guarantor);
    expect(result.strandedGuarantorPhotos).toEqual([]);
  });

  it('keeps a guarantor who is also a customer in their own right', () => {
    const customer = createPerson(db, { name: 'Ali Raza' }, NOW);
    const guarantor = createPerson(db, { name: 'Guarantor Sahib' }, NOW);
    installmentSale(guarantor, null, 1);
    installmentSale(customer, guarantor, 0);

    removePerson(db, customer);

    expect(findPersonById(db, guarantor)).not.toBeNull();
  });
});
