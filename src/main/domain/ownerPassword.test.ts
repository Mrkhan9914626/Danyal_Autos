import { describe, it, expect } from 'vitest';
import { checkOwnerPassword, NO_PASSWORD_SET } from './ownerPassword';

describe('checkOwnerPassword', () => {
  it('accepts the password the owner set', () => {
    expect(() => checkOwnerPassword('owner1', 'owner1')).not.toThrow();
  });

  it('rejects a wrong password', () => {
    expect(() => checkOwnerPassword('owner1', 'owner2')).toThrow('Incorrect password.');
  });

  it('rejects an empty attempt when a password is set', () => {
    expect(() => checkOwnerPassword('owner1', '')).toThrow('Incorrect password.');
  });

  it('is case sensitive', () => {
    expect(() => checkOwnerPassword('Owner1', 'owner1')).toThrow('Incorrect password.');
  });

  it('does not trim, so a trailing space is a different password', () => {
    expect(() => checkOwnerPassword('owner1', 'owner1 ')).toThrow('Incorrect password.');
  });

  it('refuses outright when no password has been set', () => {
    expect(() => checkOwnerPassword('', '')).toThrow(NO_PASSWORD_SET);
  });

  it('refuses a guessed password when none has been set', () => {
    expect(() => checkOwnerPassword('', 'whatever')).toThrow(NO_PASSWORD_SET);
  });
});
