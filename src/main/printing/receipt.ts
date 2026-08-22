import { BrowserWindow } from 'electron';
import type { Db } from '../db/connection';
import { listPaymentsBySale } from '../repositories/payments';
import { getAllSettings } from '../repositories/settings';
import { getAccount } from '../services/payments';
import { renderReceiptHtml } from './receiptTemplate';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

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

  const account = getAccount(db, row.saleId, today());
  const payment = listPaymentsBySale(db, row.saleId).find((p) => p.id === paymentId)!;
  const settings = getAllSettings(db);

  const html = renderReceiptHtml({
    showroomName: settings.showroom_name || 'Showroom',
    showroomAddress: settings.showroom_address || '',
    showroomPhone: settings.showroom_phone || '',
    receiptNo: payment.receiptNo,
    paidAt: payment.paidAt,
    customerName: account.customer.name,
    khataNumber: account.sale.khataNumber,
    amount: payment.amount,
    remainingBaqaya: account.outstanding,
    method: payment.method,
  });

  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });

  try {
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

    await new Promise<void>((resolve, reject) => {
      window.webContents.print({ silent: false, printBackground: true }, (success, reason) => {
        if (!success && reason !== 'cancelled') {
          reject(new Error(`Printing failed: ${reason}`));
          return;
        }
        resolve();
      });
    });
  } finally {
    window.destroy();
  }
}
