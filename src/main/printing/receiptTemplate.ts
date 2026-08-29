import type { IsoTimestamp, PaymentMethod, SaleType } from '../domain/types';
import { formatRupees } from '../domain/money';

export interface ReceiptData {
  showroomName: string;
  showroomAddress: string;
  showroomPhone: string;
  receiptNo: string;
  paidAt: IsoTimestamp;
  customerName: string;
  saleType: SaleType;
  khataNumber: string;
  amount: number;
  remainingBaqaya: number;
  method: PaymentMethod;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  bank: 'Bank',
  other: 'Other',
};

function formatWhen(paidAt: IsoTimestamp): string {
  const when = new Date(paidAt);
  return `${when.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })} at ${when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

/**
 * A pure function, so the layout is testable without Electron. Chromium turns
 * this into the printed page, which is why an Urdu version later needs no new
 * machinery — only a different template.
 */
export function renderReceiptHtml(data: ReceiptData): string {
  // A cash sale leaves nothing owed and keeps no khata, so the receipt says
  // neither.
  const isCash = data.saleType === 'cash';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Receipt ${escapeHtml(data.receiptNo)}</title>
<style>
  @page { size: A5; margin: 12mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #111; font-size: 12pt; }
  header { text-align: center; border-bottom: 2px solid #111; padding-bottom: 8px; }
  h1 { font-size: 18pt; margin: 0 0 4px; }
  .sub { font-size: 10pt; color: #444; }
  .title { text-align: center; font-size: 14pt; font-weight: 600; margin: 14px 0; letter-spacing: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; }
  td { padding: 6px 0; vertical-align: top; }
  td.label { color: #444; width: 45%; }
  td.value { text-align: right; font-weight: 600; }
  .amount td { border-top: 1px solid #999; border-bottom: 2px solid #111; font-size: 15pt; padding: 10px 0; }
  footer { margin-top: 34px; display: flex; justify-content: space-between; font-size: 10pt; color: #444; }
  .sign { border-top: 1px solid #666; padding-top: 4px; width: 40%; text-align: center; }
</style>
</head>
<body>
  <header>
    <h1>${escapeHtml(data.showroomName)}</h1>
    <div class="sub">${escapeHtml(data.showroomAddress)}</div>
    <div class="sub">${escapeHtml(data.showroomPhone)}</div>
  </header>

  <div class="title">PAYMENT RECEIPT</div>

  <table>
    <tr><td class="label">Receipt Number</td><td class="value">${escapeHtml(data.receiptNo)}</td></tr>
    <tr><td class="label">Date</td><td class="value">${escapeHtml(formatWhen(data.paidAt))}</td></tr>
    <tr><td class="label">Customer</td><td class="value">${escapeHtml(data.customerName)}</td></tr>
    <tr><td class="label">${isCash ? 'Sale Number' : 'Khata Number'}</td><td class="value">${escapeHtml(data.khataNumber)}</td></tr>
    <tr><td class="label">Payment Method</td><td class="value">${METHOD_LABELS[data.method]}</td></tr>
    <tr class="amount">
      <td class="label">Amount Received</td>
      <td class="value">Rs ${formatRupees(data.amount)}</td>
    </tr>
    ${isCash ? '' : `<tr><td class="label">Baqaya Raqam</td><td class="value">Rs ${formatRupees(data.remainingBaqaya)}</td></tr>`}
  </table>

  <footer>
    <div class="sign">Received By</div>
    <div class="sign">Customer</div>
  </footer>
</body>
</html>`;
}
