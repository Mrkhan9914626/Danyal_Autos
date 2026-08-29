import { describe, it, expect } from 'vitest';
import { renderReceiptHtml, type ReceiptData } from './receiptTemplate';

function data(overrides: Partial<ReceiptData> = {}): ReceiptData {
  return {
    showroomName: 'Danyal Motors',
    showroomAddress: 'Main Bazaar, Peshawar',
    showroomPhone: '091-1234567',
    receiptNo: 'R-0042',
    paidAt: '2026-09-05T14:30:00.000Z',
    customerName: 'Ali Raza',
    saleType: 'installment',
    khataNumber: '1042',
    amount: 8500,
    remainingBaqaya: 92500,
    method: 'cash',
    ...overrides,
  };
}

describe('renderReceiptHtml', () => {
  it('calls the number a sale number on a cash sale, and drops the baqaya', () => {
    const html = renderReceiptHtml(data({ saleType: 'cash', khataNumber: 'C-0001', remainingBaqaya: 0 }));

    expect(html).toContain('Sale Number');
    expect(html).toContain('C-0001');
    expect(html).not.toContain('Khata Number');
    expect(html).not.toContain('Baqaya Raqam');
  });

  it('shows the showroom details', () => {
    const html = renderReceiptHtml(data());
    expect(html).toContain('Danyal Motors');
    expect(html).toContain('Main Bazaar, Peshawar');
    expect(html).toContain('091-1234567');
  });

  it('shows the receipt number and khata number', () => {
    const html = renderReceiptHtml(data());
    expect(html).toContain('R-0042');
    expect(html).toContain('1042');
  });

  it('uses the Urdu domain terms the showroom knows', () => {
    const html = renderReceiptHtml(data());
    expect(html).toContain('Khata Number');
    expect(html).toContain('Baqaya Raqam');
  });

  it('formats money with thousands separators', () => {
    const html = renderReceiptHtml(data());
    expect(html).toContain('8,500');
    expect(html).toContain('92,500');
  });

  it('shows the payment date and time', () => {
    expect(renderReceiptHtml(data())).toMatch(/2026/);
  });

  it('names the payment method', () => {
    expect(renderReceiptHtml(data({ method: 'bank' }))).toContain('Bank');
  });

  it('escapes a customer name containing HTML', () => {
    const html = renderReceiptHtml(data({ customerName: '<script>alert(1)</script>' }));
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('shows a settled account as zero rather than blank', () => {
    expect(renderReceiptHtml(data({ remainingBaqaya: 0 }))).toContain('0');
  });

  it('produces a complete HTML document', () => {
    const html = renderReceiptHtml(data());
    expect(html.trimStart().startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('</html>');
  });
});
