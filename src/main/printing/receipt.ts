import { BrowserWindow } from 'electron';
import type { Db } from '../db/connection';
import { listPaymentsBySale } from '../repositories/payments';
import { getAllSettings } from '../repositories/settings';
import { getAccount } from '../services/payments';
import { renderReceiptHtml } from './receiptTemplate';
import { printHtml } from './printWindow';
import { todayLocal } from '../domain/dates';

/**
 * Prints through a hidden Chromium window — the same engine that draws the
 * app, so the template is authored as an ordinary web page.
 */
export async function printReceipt(db: Db, paymentId: number): Promise<void> {
  const row = db
    .prepare('SELECT sale_id AS saleId FROM payments WHERE id = ?')
    .get(paymentId) as { saleId: number } | undefined;

  if (!row) {
    throw new Error(`Payment ${paymentId} not found`);
  }

  const account = getAccount(db, row.saleId, todayLocal());
  const payment = listPaymentsBySale(db, row.saleId).find((p) => p.id === paymentId)!;
  const settings = getAllSettings(db);

  const html = renderReceiptHtml({
    showroomName: settings.showroom_name || 'Showroom',
    showroomAddress: settings.showroom_address || '',
    showroomPhone: settings.showroom_phone || '',
    receiptNo: payment.receiptNo,
    paidAt: payment.paidAt,
    customerName: account.customer.name,
    saleType: account.sale.type,
    khataNumber: account.sale.khataNumber,
    amount: payment.amount,
    remainingBaqaya: account.outstanding,
    method: payment.method,
  });

  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await printHtml(window, html);
}
