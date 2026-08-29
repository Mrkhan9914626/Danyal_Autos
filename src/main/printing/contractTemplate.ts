import type { IsoDate, SaleType } from '../domain/types';
import { formatRupees } from '../domain/money';

export interface ContractPerson {
  role: string;
  name: string;
  fatherName: string | null;
  cnic: string | null;
  phone: string | null;
  address: string | null;
  cnicImageDataUri: string | null;
}

export interface ContractData {
  showroomName: string;
  showroomAddress: string;
  showroomPhone: string;
  khataNumber: string;
  saleType: SaleType;
  saleDate: IsoDate;
  motorcycle: {
    company: string;
    model: string;
    colour: string | null;
    engineNo: string;
    chassisNo: string;
  };
  customer: ContractPerson;
  guarantor: ContractPerson | null;
  salePrice: number;
  advanceAmount: number;
  openingBaqaya: number;
  schedule: { number: number; dueDate: IsoDate; amount: number }[];
}

const TYPE_LABELS: Record<SaleType, string> = {
  cash: 'Cash Sale',
  installment: 'Installment Sale',
  muddat: 'Muddat Plan',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function personBlock(person: ContractPerson): string {
  const image = person.cnicImageDataUri
    ? `<img class="cnic" src="${person.cnicImageDataUri}" alt="CNIC front" />`
    : `<div class="cnic cnic-missing">No CNIC image on file</div>`;

  return `
  <div class="party">
    <div class="party-role">${escapeHtml(person.role)}</div>
    <table>
      <tr><td class="label">Name</td><td class="value">${escapeHtml(person.name)}</td></tr>
      <tr><td class="label">Father Name</td><td class="value">${escapeHtml(person.fatherName ?? '—')}</td></tr>
      <tr><td class="label">CNIC</td><td class="value">${escapeHtml(person.cnic ?? '—')}</td></tr>
      <tr><td class="label">Phone</td><td class="value">${escapeHtml(person.phone ?? '—')}</td></tr>
      <tr><td class="label">Address</td><td class="value">${escapeHtml(person.address ?? '—')}</td></tr>
    </table>
    ${image}
  </div>`;
}

function scheduleBlock(schedule: ContractData['schedule']): string {
  if (schedule.length === 0) return '';

  const rows = schedule
    .map(
      (row) => `<tr>
        <td>${row.number}</td>
        <td>${escapeHtml(row.dueDate)}</td>
        <td class="num">Rs ${formatRupees(row.amount)}</td>
      </tr>`,
    )
    .join('');

  return `
  <h2>Payment Schedule</h2>
  <table class="schedule">
    <thead><tr><th>#</th><th>Due Date</th><th class="num">Amount</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

/**
 * Pure, so the layout is testable without Electron. Images arrive as data
 * URIs, meaning the printed page needs no filesystem access.
 */
export function renderContractHtml(data: ContractData): string {
  // Nothing is owed after a cash sale, so the advance, the baqaya and the
  // guarantor's undertaking have nothing to describe.
  const isCash = data.saleType === 'cash';

  const priceRow = `<tr><td class="label">Sale Price</td><td class="value num">Rs ${formatRupees(data.salePrice)}</td></tr>`;

  const terms = isCash
    ? `${priceRow}
    <tr><td class="label">Payment</td><td class="value num">Paid in full</td></tr>`
    : `${priceRow}
    <tr><td class="label">Advance Paid</td><td class="value num">Rs ${formatRupees(data.advanceAmount)}</td></tr>
    <tr><td class="label">Baqaya Raqam</td><td class="value num">Rs ${formatRupees(data.openingBaqaya)}</td></tr>`;

  const undertaking = isCash
    ? `The motorcycle is sold against payment in full on the date above, and nothing further
    is owed on this khata.`
    : `The purchaser agrees to pay the Baqaya Raqam according to the schedule above. The guarantor
    accepts joint responsibility for any amount left unpaid. The motorcycle documentation remains
    with the showroom until the account is settled in full.`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Contract ${escapeHtml(data.khataNumber)}</title>
<style>
  @page { size: A4; margin: 15mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #111; font-size: 11pt; }
  header { text-align: center; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 14px; }
  header h1 { font-size: 18pt; margin: 0 0 3px; }
  .sub { font-size: 9pt; color: #444; }
  .title { text-align: center; font-size: 13pt; font-weight: 600; letter-spacing: 2px; margin: 12px 0 18px;
           text-transform: uppercase; }
  h2 { font-size: 11pt; text-transform: uppercase; letter-spacing: 1px; color: #444;
       border-bottom: 1px solid #ccc; padding-bottom: 3px; margin: 18px 0 8px; }
  table { width: 100%; border-collapse: collapse; }
  td, th { padding: 4px 6px; font-size: 10pt; vertical-align: top; }
  td.label { color: #555; width: 34%; }
  td.value { font-weight: 600; }
  .num { text-align: right; }
  .parties { display: flex; gap: 16px; }
  .party { flex: 1; border: 1px solid #ccc; border-radius: 4px; padding: 8px; }
  .party-role { font-weight: 700; text-transform: uppercase; font-size: 9pt;
                letter-spacing: 1px; color: #444; margin-bottom: 4px; }
  .cnic { display: block; margin-top: 8px; max-width: 100%; max-height: 130px; border: 1px solid #ddd; }
  .cnic-missing { padding: 22px 8px; text-align: center; color: #888; font-size: 9pt;
                  border-style: dashed; }
  .schedule th { background: #f0f0f0; border-bottom: 1px solid #999; text-align: left; }
  .schedule td { border-bottom: 1px solid #eee; }
  .terms { font-size: 9pt; color: #444; margin-top: 14px; line-height: 1.5; }
  footer { margin-top: 34px; display: flex; justify-content: space-between; }
  .sign { border-top: 1px solid #666; padding-top: 4px; width: 28%; text-align: center; font-size: 9pt; }
</style>
</head>
<body>
  <header>
    <h1>${escapeHtml(data.showroomName)}</h1>
    <div class="sub">${escapeHtml(data.showroomAddress)}</div>
    <div class="sub">${escapeHtml(data.showroomPhone)}</div>
  </header>

  <div class="title">SALE CONTRACT — ${TYPE_LABELS[data.saleType]}</div>

  <table>
    <tr>
      <td class="label">${isCash ? 'Sale Number' : 'Khata Number'}</td><td class="value">${escapeHtml(data.khataNumber)}</td>
      <td class="label">Sale Date</td><td class="value">${escapeHtml(data.saleDate)}</td>
    </tr>
  </table>

  <h2>Motorcycle</h2>
  <table>
    <tr>
      <td class="label">Company</td><td class="value">${escapeHtml(data.motorcycle.company)}</td>
      <td class="label">Model</td><td class="value">${escapeHtml(data.motorcycle.model)}</td>
    </tr>
    <tr>
      <td class="label">Colour</td><td class="value">${escapeHtml(data.motorcycle.colour ?? '—')}</td>
      <td class="label">Engine No</td><td class="value">${escapeHtml(data.motorcycle.engineNo)}</td>
    </tr>
    <tr>
      <td class="label">Chassis No</td><td class="value">${escapeHtml(data.motorcycle.chassisNo)}</td>
      <td class="label"></td><td class="value"></td>
    </tr>
  </table>

  <h2>Parties</h2>
  <div class="parties">
    ${personBlock(data.customer)}
    ${data.guarantor ? personBlock(data.guarantor) : ''}
  </div>

  <h2>Terms</h2>
  <table>
    ${terms}
  </table>

  ${scheduleBlock(data.schedule)}

  <p class="terms">
    ${undertaking}
  </p>

  <footer>
    <div class="sign">Customer</div>
    ${data.guarantor ? '<div class="sign">Guarantor</div>' : ''}
    <div class="sign">For ${escapeHtml(data.showroomName)}</div>
  </footer>
</body>
</html>`;
}
