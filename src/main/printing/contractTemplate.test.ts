import { describe, it, expect } from 'vitest';
import { renderContractHtml, type ContractData } from './contractTemplate';

function data(overrides: Partial<ContractData> = {}): ContractData {
  return {
    showroomName: 'Danyal Motors',
    showroomAddress: 'Main Bazaar, Peshawar',
    showroomPhone: '091-1234567',
    khataNumber: '1042',
    saleType: 'installment',
    saleDate: '2026-08-05',
    motorcycle: {
      company: 'Honda', model: 'CD70', colour: 'Red',
      engineNo: 'ENG-9981', chassisNo: 'CHS-4471',
    },
    customer: {
      role: 'Customer', name: 'Ali Raza', fatherName: 'Rehmat Khan', cnic: '61101-1234567-1',
      phone: '0300-1234567', address: 'Charsadda Road',
      cnicImageDataUri: 'data:image/jpeg;base64,AAAA',
    },
    guarantor: {
      role: 'Guarantor', name: 'Guarantor Sahib', fatherName: null, cnic: '61101-7654321-1',
      phone: null, address: null, cnicImageDataUri: null,
    },
    salePrice: 185000,
    advanceAmount: 40000,
    openingBaqaya: 145000,
    schedule: [
      { number: 1, dueDate: '2026-09-05', amount: 8500 },
      { number: 2, dueDate: '2026-10-05', amount: 8500 },
      { number: 3, dueDate: '2026-11-05', amount: 5500 },
    ],
    ...overrides,
  };
}

describe('renderContractHtml', () => {
  it('shows the showroom header', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('Danyal Motors');
    expect(html).toContain('091-1234567');
  });

  it('shows the khata number and sale date', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('1042');
    expect(html).toContain('2026-08-05');
  });

  it('names the sale type in the showroom vocabulary', () => {
    expect(renderContractHtml(data({ saleType: 'muddat' }))).toContain('Muddat Plan');
    expect(renderContractHtml(data({ saleType: 'cash' }))).toContain('Cash Sale');
  });

  it('shows the motorcycle with engine and chassis numbers', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('Honda');
    expect(html).toContain('ENG-9981');
    expect(html).toContain('CHS-4471');
  });

  it('shows both parties with their CNIC numbers', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('Ali Raza');
    expect(html).toContain('61101-1234567-1');
    expect(html).toContain('Guarantor Sahib');
    expect(html).toContain('61101-7654321-1');
  });

  it("shows each party's father name, and a dash when it is missing", () => {
    const html = renderContractHtml(data());
    expect(html).toContain('Father Name');
    expect(html).toContain('Rehmat Khan');
    expect(html).toContain('<td class="value">—</td>');
  });

  it('embeds a CNIC image as a data URI', () => {
    expect(renderContractHtml(data())).toContain('data:image/jpeg;base64,AAAA');
  });

  it('leaves the space blank when an image is missing', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('No CNIC image on file');
  });

  it('omits the guarantor block when there is none', () => {
    const html = renderContractHtml(data({ guarantor: null }));
    expect(html).not.toContain('Guarantor Sahib');
    expect(html).toContain('Ali Raza');
  });

  it('uses the Urdu domain terms', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('Khata Number');
    expect(html).toContain('Baqaya Raqam');
  });

  it('prints the full payment schedule', () => {
    const html = renderContractHtml(data());
    expect(html).toContain('2026-09-05');
    expect(html).toContain('2026-11-05');
    expect(html).toContain('5,500');
  });

  it('omits the schedule table on a cash sale', () => {
    const html = renderContractHtml(data({ saleType: 'cash', schedule: [] }));
    expect(html).not.toContain('Payment Schedule');
  });

  it('omits the advance and the baqaya on a cash sale', () => {
    const html = renderContractHtml(
      data({ saleType: 'cash', schedule: [], guarantor: null, advanceAmount: 185000, openingBaqaya: 0 }),
    );

    expect(html).not.toContain('Advance Paid');
    expect(html).not.toContain('Baqaya Raqam');
    expect(html).toContain('Sale Price');
    expect(html).toContain('Paid in full');
  });

  it('drops the credit undertaking and the guarantor signature on a cash sale', () => {
    const html = renderContractHtml(data({ saleType: 'cash', schedule: [], guarantor: null }));

    expect(html).not.toContain('joint responsibility');
    expect(html).not.toContain('<div class="sign">Guarantor</div>');
    expect(html).toContain('payment in full');
  });

  it('keeps the guarantor signature line when a guarantor stands behind the sale', () => {
    const html = renderContractHtml(data());

    expect(html).toContain('<div class="sign">Guarantor</div>');
  });

  it('escapes HTML in a name', () => {
    const evil = data();
    evil.customer.name = '<script>alert(1)</script>';
    const html = renderContractHtml(evil);

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('produces a complete HTML document', () => {
    const html = renderContractHtml(data());
    expect(html.trimStart().startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('</html>');
  });
});
