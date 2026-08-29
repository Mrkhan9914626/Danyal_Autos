import { describe, it, expect, beforeEach } from 'vitest';
import { openInMemoryDatabase, type Db } from '../db/connection';
import { runMigrations } from '../db/migrations';
import { seedDefaultSettings, setSetting } from '../repositories/settings';
import { verifyOwnerPassword } from './ownerPassword';

let db: Db;

beforeEach(() => {
  db = openInMemoryDatabase();
  runMigrations(db);
  seedDefaultSettings(db);
});

describe('verifyOwnerPassword', () => {
  it('judges the attempt against the stored Dashboard password', () => {
    setSetting(db, 'dashboard_password', 'owner1');

    expect(() => verifyOwnerPassword(db, 'owner1')).not.toThrow();
    expect(() => verifyOwnerPassword(db, 'owner2')).toThrow('Incorrect password.');
  });

  it('follows the password after the owner changes it', () => {
    setSetting(db, 'dashboard_password', 'owner1');
    setSetting(db, 'dashboard_password', 'owner2');

    expect(() => verifyOwnerPassword(db, 'owner1')).toThrow('Incorrect password.');
    expect(() => verifyOwnerPassword(db, 'owner2')).not.toThrow();
  });

  it('refuses while the showroom has set no password at all', () => {
    expect(() => verifyOwnerPassword(db, 'whatever')).toThrow(/Set an owner password/);
  });
});
