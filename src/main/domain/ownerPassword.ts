export const NO_PASSWORD_SET =
  'Set an owner password on the Dashboard before editing or deleting a customer.';

export const WRONG_PASSWORD = 'Incorrect password.';

/**
 * Judges an attempt against the owner's stored password. Pure, so the renderer
 * can share the wording without reaching into the main process.
 *
 * An unset password locks these operations rather than opening them. The
 * Dashboard can afford to stay unlocked until a password exists — it only
 * shows figures. Editing and deleting change records, so with no password set
 * there is nothing to show the owner is the one doing it.
 */
export function checkOwnerPassword(expected: string, supplied: string): void {
  if (expected === '') {
    throw new Error(NO_PASSWORD_SET);
  }
  if (supplied !== expected) {
    throw new Error(WRONG_PASSWORD);
  }
}
