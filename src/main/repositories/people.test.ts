import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import {
  insertPerson,
  findPersonById,
  findPersonByCnic,
  updatePersonImagePath,
  listPeopleMissingCnicImage,
} from './people';

const NOW = '2026-08-22T10:00:00.000Z';
let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
});

describe('people repository', () => {
  it('inserts and reads back a person', () => {
    const id = insertPerson(db, { name: 'Ali Raza', phone: '0300-1234567', cnic: '61101-1234567-1' }, NOW);
    const person = findPersonById(db, id)!;

    expect(person.name).toBe('Ali Raza');
    expect(person.phone).toBe('0300-1234567');
    expect(person.cnic).toBe('61101-1234567-1');
    expect(person.cnicFrontPath).toBeNull();
    expect(person.createdAt).toBe(NOW);
  });

  it('stores optional fields as null when omitted', () => {
    const id = insertPerson(db, { name: 'Guarantor Sahib' }, NOW);
    const person = findPersonById(db, id)!;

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

  it('lists only people with no CNIC image', () => {
    const withImage = insertPerson(db, { name: 'Has Image' }, NOW);
    insertPerson(db, { name: 'No Image' }, NOW);
    updatePersonImagePath(db, withImage, 'images/person-1.jpg');

    const missing = listPeopleMissingCnicImage(db);
    expect(missing).toHaveLength(1);
    expect(missing[0].name).toBe('No Image');
  });
});
