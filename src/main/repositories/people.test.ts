import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import {
  insertPerson,
  findPersonById,
  findPersonByCnic,
  updatePersonImagePath,
  updatePerson,
  deletePerson,
  listPeople,
  listPeopleMissingCnicImage,
} from './people';
import { insertMotorcycle } from './motorcycles';
import { insertSale } from './sales';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;
let nextEngine = 0;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  nextEngine = 0;
});

/** Attaches a person to a fresh sale, as customer and optionally guarantor. */
function sale(customerId: number, guarantorId: number | null = null): number {
  nextEngine += 1;
  const motorcycleId = insertMotorcycle(
    db,
    {
      company: 'Honda', model: 'CD70', engineNo: `ENG-${nextEngine}`, chassisNo: `CHS-${nextEngine}`,
      costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
    },
    NOW,
  );
  return insertSale(
    db,
    {
      khataNumber: `K-${nextEngine}`, type: 'cash', motorcycleId, customerId, guarantorId,
      salePrice: 185000, advanceAmount: 185000, openingBaqaya: 0, saleDate: '2026-08-05',
    },
    NOW,
  );
}

describe('people repository', () => {
  it('inserts and reads back a person', () => {
    const id = insertPerson(
      db,
      { name: 'Ali Raza', fatherName: 'Rehmat Khan', phone: '0300-1234567', cnic: '61101-1234567-1' },
      NOW,
    );
    const person = findPersonById(db, id)!;

    expect(person.name).toBe('Ali Raza');
    expect(person.fatherName).toBe('Rehmat Khan');
    expect(person.phone).toBe('0300-1234567');
    expect(person.cnic).toBe('61101-1234567-1');
    expect(person.cnicFrontPath).toBeNull();
    expect(person.createdAt).toBe(NOW);
  });

  it('stores optional fields as null when omitted', () => {
    const id = insertPerson(db, { name: 'Guarantor Sahib' }, NOW);
    const person = findPersonById(db, id)!;

    expect(person.fatherName).toBeNull();
    expect(person.phone).toBeNull();
    expect(person.address).toBeNull();
    expect(person.cnic).toBeNull();
  });

  it('returns null for an unknown id', () => {
    expect(findPersonById(db, 999)).toBeNull();
  });

  it('finds a person by CNIC', () => {
    insertPerson(db, { name: 'Ali Raza', cnic: '61101-1234567-1' }, NOW);
    expect(findPersonByCnic(db, '61101-1234567-1')!.name).toBe('Ali Raza');
  });

  it('returns null for an unknown CNIC', () => {
    expect(findPersonByCnic(db, '00000-0000000-0')).toBeNull();
  });

  it('attaches a CNIC image path', () => {
    const id = insertPerson(db, { name: 'Ali Raza' }, NOW);
    updatePersonImagePath(db, id, 'images/person-1.jpg');

    expect(findPersonById(db, id)!.cnicFrontPath).toBe('images/person-1.jpg');
  });

  it('lists people who are on a sale, alphabetically by name', () => {
    const zara = insertPerson(db, { name: 'Zara Sahib' }, NOW);
    const ali = insertPerson(db, { name: 'Ali Raza' }, NOW);
    const bilal = insertPerson(db, { name: 'Bilal Khan' }, NOW);
    sale(zara);
    sale(ali);
    sale(bilal);

    expect(listPeople(db).map((p) => p.name)).toEqual(['Ali Raza', 'Bilal Khan', 'Zara Sahib']);
  });

  it('returns an empty list when nobody has a sale yet', () => {
    insertPerson(db, { name: 'Nobody Sahib' }, NOW);
    expect(listPeople(db)).toEqual([]);
  });

  it('excludes a person created for a sale that was never actually completed', () => {
    // Mirrors what happens when createPerson succeeds but createSale then fails.
    insertPerson(db, { name: 'Orphaned Attempt' }, NOW);
    const real = insertPerson(db, { name: 'Real Customer' }, NOW);
    sale(real);

    expect(listPeople(db).map((p) => p.name)).toEqual(['Real Customer']);
  });

  it('excludes a guarantor who has never been a customer themselves', () => {
    const customer = insertPerson(db, { name: 'Ali Raza' }, NOW);
    const guarantor = insertPerson(db, { name: 'Guarantor Sahib' }, NOW);
    sale(customer, guarantor);

    expect(listPeople(db).map((p) => p.name)).toEqual(['Ali Raza']);
  });

  it('lists only people with no CNIC image', () => {
    const withImage = insertPerson(db, { name: 'Has Image' }, NOW);
    insertPerson(db, { name: 'No Image' }, NOW);
    updatePersonImagePath(db, withImage, 'images/person-1.jpg');

    const missing = listPeopleMissingCnicImage(db);
    expect(missing).toHaveLength(1);
    expect(missing[0]!.name).toBe('No Image');
  });

  it('updates every editable field', () => {
    const id = insertPerson(db, { name: 'Ali Raza', phone: '0300-1111111' }, NOW);
    updatePerson(db, id, {
      name: 'Ali Raza Khan',
      fatherName: 'Rehmat Khan',
      phone: '0301-2222222',
      address: 'Model Town, Lahore',
      cnic: '61101-1234567-1',
      notes: 'Pays early',
    });

    const person = findPersonById(db, id)!;
    expect(person.name).toBe('Ali Raza Khan');
    expect(person.fatherName).toBe('Rehmat Khan');
    expect(person.phone).toBe('0301-2222222');
    expect(person.address).toBe('Model Town, Lahore');
    expect(person.cnic).toBe('61101-1234567-1');
    expect(person.notes).toBe('Pays early');
  });

  it('clears a field that is edited to null', () => {
    const id = insertPerson(db, { name: 'Ali Raza', phone: '0300-1111111' }, NOW);
    updatePerson(db, id, {
      name: 'Ali Raza', fatherName: null, phone: null, address: null, cnic: null, notes: null,
    });

    expect(findPersonById(db, id)!.phone).toBeNull();
  });

  it('leaves the CNIC image and created date untouched when editing details', () => {
    const id = insertPerson(db, { name: 'Ali Raza' }, NOW);
    updatePersonImagePath(db, id, 'images/person-1.jpg');
    updatePerson(db, id, {
      name: 'Ali Raza Khan', fatherName: null, phone: null, address: null, cnic: null, notes: null,
    });

    const person = findPersonById(db, id)!;
    expect(person.cnicFrontPath).toBe('images/person-1.jpg');
    expect(person.createdAt).toBe(NOW);
  });

  it('deletes a person who is on no sale', () => {
    const id = insertPerson(db, { name: 'Duplicate Entry' }, NOW);
    deletePerson(db, id);

    expect(findPersonById(db, id)).toBeNull();
  });

  it('refuses at the database level to delete a person attached to a sale', () => {
    const id = insertPerson(db, { name: 'Ali Raza' }, NOW);
    sale(id);

    expect(() => deletePerson(db, id)).toThrow();
    expect(findPersonById(db, id)).not.toBeNull();
  });
});
