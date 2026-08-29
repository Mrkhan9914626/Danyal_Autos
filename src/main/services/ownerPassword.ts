import type { Db } from '../db/connection';
import { getSetting } from '../repositories/settings';
import { checkOwnerPassword } from '../domain/ownerPassword';

/**
 * Editing or deleting a customer record is gated on the same password that
 * locks the Dashboard. It is checked here in the main process, not the
 * renderer, so the guard on an irreversible change cannot be bypassed by the
 * window.
 */
export function verifyOwnerPassword(db: Db, supplied: string): void {
  checkOwnerPassword(getSetting(db, 'dashboard_password'), supplied);
}
