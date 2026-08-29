import type { Db } from '../db/connection';
import type { IsoTimestamp } from '../domain/types';

export interface PersonRow {
  id: number;
  name: string;
  fatherName: string | null;
  phone: string | null;
  address: string | null;
  cnic: string | null;
  cnicFrontPath: string | null;
  notes: string | null;
  createdAt: IsoTimestamp;
}

export interface NewPerson {
  name: string;
  fatherName?: string | null;
  phone?: string | null;
  address?: string | null;
  cnic?: string | null;
  notes?: string | null;
}

interface RawPerson {
  id: number;
  name: string;
  father_name: string | null;
  phone: string | null;
  address: string | null;
  cnic: string | null;
  cnic_front_path: string | null;
  notes: string | null;
  created_at: string;
}

function toPerson(raw: RawPerson): PersonRow {
  return {
    id: raw.id,
    name: raw.name,
    fatherName: raw.father_name,
    phone: raw.phone,
    address: raw.address,
    cnic: raw.cnic,
    cnicFrontPath: raw.cnic_front_path,
    notes: raw.notes,
    createdAt: raw.created_at,
  };
}

export function insertPerson(db: Db, person: NewPerson, now: IsoTimestamp): number {
  const result = db
    .prepare(
      `INSERT INTO people (name, father_name, phone, address, cnic, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      person.name,
      person.fatherName ?? null,
      person.phone ?? null,
      person.address ?? null,
      person.cnic ?? null,
      person.notes ?? null,
      now,
    );
  return Number(result.lastInsertRowid);
}

export function findPersonById(db: Db, id: number): PersonRow | null {
  const raw = db.prepare('SELECT * FROM people WHERE id = ?').get(id) as RawPerson | undefined;
  return raw ? toPerson(raw) : null;
}

export function findPersonByCnic(db: Db, cnic: string): PersonRow | null {
  const raw = db.prepare('SELECT * FROM people WHERE cnic = ?').get(cnic) as RawPerson | undefined;
  return raw ? toPerson(raw) : null;
}

/** The details the owner may correct after the fact. The CNIC image is not among them. */
export interface PersonEdit {
  name: string;
  fatherName: string | null;
  phone: string | null;
  address: string | null;
  cnic: string | null;
  notes: string | null;
}

export function updatePerson(db: Db, id: number, edit: PersonEdit): void {
  db.prepare(
    `UPDATE people
     SET name = ?, father_name = ?, phone = ?, address = ?, cnic = ?, notes = ?
     WHERE id = ?`,
  ).run(edit.name, edit.fatherName, edit.phone, edit.address, edit.cnic, edit.notes, id);
}

/**
 * Safe only once nothing references the person any more — `foreign_keys = ON`
 * makes the database throw otherwise, which is the backstop behind the order
 * the service deletes in.
 */
export function deletePerson(db: Db, id: number): void {
  db.prepare('DELETE FROM people WHERE id = ?').run(id);
}

export function updatePersonImagePath(db: Db, id: number, relativePath: string): void {
  db.prepare('UPDATE people SET cnic_front_path = ? WHERE id = ?').run(relativePath, id);
}

/**
 * People who have bought something themselves. Excludes pure guarantors, and
 * excludes rows left behind when a sale is created for a person and the sale
 * itself then fails validation — the person was inserted, but never attached.
 */
export function listPeople(db: Db): PersonRow[] {
  const rows = db
    .prepare(
      `SELECT * FROM people
       WHERE id IN (SELECT customer_id FROM sales)
       ORDER BY name`,
    )
    .all() as RawPerson[];
  return rows.map(toPerson);
}

/** Every person in the database, customers and pure guarantors alike — for callers building several accounts at once. */
export function listAllPeople(db: Db): PersonRow[] {
  const rows = db.prepare('SELECT * FROM people').all() as RawPerson[];
  return rows.map(toPerson);
}

export function listPeopleMissingCnicImage(db: Db): PersonRow[] {
  const rows = db
    .prepare('SELECT * FROM people WHERE cnic_front_path IS NULL ORDER BY name')
    .all() as RawPerson[];
  return rows.map(toPerson);
}
