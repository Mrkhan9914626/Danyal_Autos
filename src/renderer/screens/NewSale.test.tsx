/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';

import { NewSale } from './NewSale';

const availableBikes = [
  {
    id: 7, company: 'Honda', model: 'CD70', colour: 'Red',
    engineNo: 'ENG-1', chassisNo: 'CHS-1', costPrice: 150000, salePrice: 185000,
    stockStatus: 'available' as const, chitStatus: 'pending' as const,
    acquiredOn: '2026-08-01', createdAt: '2026-08-01T10:00:00.000Z',
  },
];

/** The same bike, after its chit has come in from the company. */
const chitInHandBikes = [{ ...availableBikes[0]!, chitStatus: 'received' as const }];

async function fillCustomerAndBike(): Promise<void> {
  await userEvent.type(screen.getByLabelText('Customer Name'), 'Ali Raza');
  await userEvent.type(screen.getByLabelText('Customer CNIC'), '61101-1234567-1');
  await userEvent.selectOptions(screen.getByLabelText('Motorcycle'), '7');
  await userEvent.type(screen.getByLabelText('Khata Number'), '1042');
  await userEvent.type(screen.getByLabelText('Sale Date'), '2026-08-05');
}

/** The least an installment sale needs beyond the customer and the bike. */
async function fillInstallmentTerms(): Promise<void> {
  await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
  await userEvent.type(screen.getByLabelText('First Due Date'), '2026-09-05');
  await userEvent.type(screen.getByLabelText('Number of Installments'), '20');
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('NewSale screen', () => {
  it('offers only available motorcycles', async () => {
    const listStock = vi.fn().mockResolvedValue(availableBikes);
    installMockApi({ listStock });
    render(<NewSale onCreated={vi.fn()} />);

    await waitFor(() => {
      expect(listStock).toHaveBeenCalledWith({ stockStatus: 'available' });
    });
    expect(await screen.findByText(/Honda CD70 — ENG-1/)).toBeInTheDocument();
  });

  it('shows the selected motorcycle\'s chassis number once chosen', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    expect(screen.queryByText(/Chassis: CHS-1/)).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Motorcycle'), '7');

    expect(screen.getByText('Chassis: CHS-1')).toBeInTheDocument();
  });

  it('uses the Urdu term Baqaya Raqam for the remaining balance', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    expect(screen.getByLabelText('Baqaya Raqam')).toBeInTheDocument();
  });

  it('computes the baqaya from sale price minus advance', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '40000');

    expect(screen.getByLabelText('Baqaya Raqam')).toHaveValue('145000');
  });

  it('computes the baqaya correctly when the price is typed with commas', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await userEvent.type(screen.getByLabelText('Sale Price'), '185,000');
    await userEvent.type(screen.getByLabelText('Advance'), '40,000');

    expect(screen.getByLabelText('Baqaya Raqam')).toHaveValue('145000');
  });

  it('sends the parsed rupee amount when the sale price has commas', async () => {
    const createPerson = vi.fn().mockResolvedValue(11);
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001',
    });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Sale Price'), '185,000');
    await userEvent.type(screen.getByLabelText('Advance'), '40,000');
    await userEvent.type(screen.getByLabelText('First Due Date'), '2026-09-05');
    await userEvent.type(screen.getByLabelText('Installment Amount'), '8,500');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          salePrice: 185000, advanceAmount: 40000, openingBaqaya: 145000, installmentAmount: 8500,
        }),
      );
    });
    expect(createPerson).not.toHaveBeenCalled();
  });

  it('rejects a non-numeric sale price before creating the customer', async () => {
    const createPerson = vi.fn();
    const createSale = vi.fn();
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185k');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    expect(await screen.findByText(/Sale Price — .*not a number/)).toBeInTheDocument();
    expect(createPerson).not.toHaveBeenCalled();
    expect(createSale).not.toHaveBeenCalled();
  });

  it('lets the showroom override the computed baqaya', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '40000');
    await userEvent.clear(screen.getByLabelText('Baqaya Raqam'));
    await userEvent.type(screen.getByLabelText('Baqaya Raqam'), '150000');

    expect(screen.getByLabelText('Baqaya Raqam')).toHaveValue('150000');
  });

  it('hides schedule fields for a cash sale', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');

    expect(screen.queryByLabelText('First Due Date')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Installment Amount')).not.toBeInTheDocument();
  });

  it('shows Muddat Plan as a sale type', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    expect(screen.getByRole('option', { name: 'Muddat Plan' })).toBeInTheDocument();
  });

  it('sends the customer inside the sale rather than saving them first', async () => {
    const createPerson = vi.fn().mockResolvedValue(11);
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001', customerId: 11, guarantorId: null,
    });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '40000');
    await userEvent.type(screen.getByLabelText('First Due Date'), '2026-09-05');
    await userEvent.type(screen.getByLabelText('Installment Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          khataNumber: '1042', type: 'installment', motorcycleId: 7,
          customer: expect.objectContaining({ name: 'Ali Raza', cnic: '61101-1234567-1' }),
          salePrice: 185000, advanceAmount: 40000, openingBaqaya: 145000,
          firstDueDate: '2026-09-05', installmentAmount: 8500, chitReceived: false,
        }),
      );
    });
    // The point of the change: no separate save, so a rejected sale strands nobody.
    expect(createPerson).not.toHaveBeenCalled();
    expect(createSale.mock.calls[0]![0]).not.toHaveProperty('customerId');
  });

  it('sends the customer and guarantor address along with the rest of their details', async () => {
    const createPerson = vi.fn()
      .mockResolvedValueOnce(11) // customer
      .mockResolvedValueOnce(12); // guarantor
    const createSale = vi.fn().mockResolvedValue({ saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001' });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Customer Address'), 'House 12, Model Town, Lahore');
    await userEvent.type(screen.getByLabelText('Guarantor Name'), 'Guarantor Sahib');
    await userEvent.type(screen.getByLabelText('Guarantor Address'), 'Street 4, Gulberg, Lahore');
    await fillInstallmentTerms();
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          customer: expect.objectContaining({ address: 'House 12, Model Town, Lahore' }),
          guarantor: expect.objectContaining({ address: 'Street 4, Gulberg, Lahore' }),
        }),
      );
    });
    expect(createPerson).not.toHaveBeenCalled();
  });

  it('sends a null address for customer and guarantor when left blank', async () => {
    const createPerson = vi.fn()
      .mockResolvedValueOnce(11)
      .mockResolvedValueOnce(12);
    const createSale = vi.fn().mockResolvedValue({ saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001' });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Guarantor Name'), 'Guarantor Sahib');
    await fillInstallmentTerms();
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          customer: expect.objectContaining({ address: null }),
          guarantor: expect.objectContaining({ address: null }),
        }),
      );
    });
  });

  it('sends the customer and guarantor father name along with the rest of their details', async () => {
    const createPerson = vi.fn()
      .mockResolvedValueOnce(11) // customer
      .mockResolvedValueOnce(12); // guarantor
    const createSale = vi.fn().mockResolvedValue({ saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001' });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Customer Father Name'), 'Rehmat Khan');
    await userEvent.type(screen.getByLabelText('Guarantor Name'), 'Guarantor Sahib');
    await userEvent.type(screen.getByLabelText('Guarantor Father Name'), 'Sultan Khan');
    await fillInstallmentTerms();
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          customer: expect.objectContaining({ fatherName: 'Rehmat Khan' }),
          guarantor: expect.objectContaining({ fatherName: 'Sultan Khan' }),
        }),
      );
    });
  }, 15000);

  it('sends a null father name for customer and guarantor when left blank', async () => {
    const createPerson = vi.fn()
      .mockResolvedValueOnce(11)
      .mockResolvedValueOnce(12);
    const createSale = vi.fn().mockResolvedValue({ saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001' });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Guarantor Name'), 'Guarantor Sahib');
    await fillInstallmentTerms();
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          customer: expect.objectContaining({ fatherName: null }),
          guarantor: expect.objectContaining({ fatherName: null }),
        }),
      );
    });
  });

  it('sends chitReceived: true when the box is ticked', async () => {
    const createPerson = vi.fn().mockResolvedValue(11);
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001',
    });
    installMockApi({ listStock: vi.fn().mockResolvedValue(chitInHandBikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.selectOptions(screen.getByLabelText('Chit Received'), 'yes');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({ chitReceived: true }),
      );
    });
  });

  it('offers no customer chit while the company chit is still pending', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();

    expect(screen.getByLabelText('Chit Received')).toBeDisabled();
    expect(
      screen.getByText('The company chit for this motorcycle has not arrived yet.'),
    ).toBeInTheDocument();
  });

  it('asks for a motorcycle before the chit question means anything', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    expect(screen.getByLabelText('Chit Received')).toBeDisabled();
    expect(screen.getByText('Choose a motorcycle first.')).toBeInTheDocument();
  });

  it('takes the chit question back when the bike is swapped for one still waiting', async () => {
    const createPerson = vi.fn().mockResolvedValue(11);
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001',
    });
    const bikes = [
      chitInHandBikes[0]!,
      { ...availableBikes[0]!, id: 8, engineNo: 'ENG-2', chassisNo: 'CHS-2' },
    ];
    installMockApi({ listStock: vi.fn().mockResolvedValue(bikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/ENG-2/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.selectOptions(screen.getByLabelText('Chit Received'), 'yes');

    // Swapping to the bike whose chit has not arrived must not carry the yes over.
    await userEvent.selectOptions(screen.getByLabelText('Motorcycle'), '8');
    expect(screen.getByLabelText('Chit Received')).toHaveValue('no');

    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({ motorcycleId: 8, chitReceived: false }),
      );
    });
  });

  it('sends a guarantor only when one is named', async () => {
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001', customerId: 11, guarantorId: null,
    });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '40000');
    await userEvent.type(screen.getByLabelText('First Due Date'), '2026-09-05');
    await userEvent.type(screen.getByLabelText('Installment Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => expect(createSale).toHaveBeenCalledTimes(1));
    expect(createSale.mock.calls[0]![0]).not.toHaveProperty('guarantor');
  });

  it('sends a named guarantor with their own name, CNIC and phone', async () => {
    const attachCnicImage = vi.fn().mockResolvedValue({ relativePath: 'images/person-12.jpg', bytes: 1024 });
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001', customerId: 11, guarantorId: 12,
    });
    installMockApi({
      listStock: vi.fn().mockResolvedValue(availableBikes),
      attachCnicImage, createSale,
    });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Guarantor Name'), 'Guarantor Sahib');
    await userEvent.type(screen.getByLabelText('Guarantor CNIC'), '42101-7654321-0');
    await userEvent.type(screen.getByLabelText('Guarantor Phone'), '0300-1234567');
    await fillInstallmentTerms();
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          guarantor: expect.objectContaining({
            name: 'Guarantor Sahib', cnic: '42101-7654321-0', phone: '0300-1234567',
          }),
        }),
      );
    });
  });

  it('opens the new account when the sale is created', async () => {
    const onCreated = vi.fn();
    installMockApi({
      listStock: vi.fn().mockResolvedValue(availableBikes),
      createSale: vi.fn().mockResolvedValue({ saleId: 5, khataNumber: '1042', advanceReceiptNo: null }),
    });
    render(<NewSale onCreated={onCreated} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(5));
  });

  it('sets the advance to the full price for a cash sale', async () => {
    const createSale = vi.fn().mockResolvedValue({ saleId: 5, khataNumber: '1050', advanceReceiptNo: 'R-1' });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'cash', advanceAmount: 185000 }),
      );
    });
  });

  it('shows the error and creates nothing further when the khata number is taken', async () => {
    installMockApi({
      listStock: vi.fn().mockResolvedValue(availableBikes),
      createSale: vi.fn().mockRejectedValue(new Error('UNIQUE constraint failed: sales.khata_number')),
    });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    expect(await screen.findByText(/khata_number/)).toBeInTheDocument();
  });

  it('records a sale without a CNIC image', async () => {
    const attachCnicImage = vi.fn();
    const createSale = vi.fn().mockResolvedValue({ saleId: 5, khataNumber: '1042', advanceReceiptNo: null });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), attachCnicImage, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => expect(createSale).toHaveBeenCalled());
    expect(attachCnicImage).not.toHaveBeenCalled();
  });

  it('shows a validation error and calls nothing when no motorcycle is selected', async () => {
    const createSale = vi.fn();
    const createPerson = vi.fn();
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await userEvent.type(screen.getByLabelText('Customer Name'), 'Ali Raza');
    await userEvent.type(screen.getByLabelText('Khata Number'), '1042');
    await userEvent.type(screen.getByLabelText('Sale Date'), '2026-08-05');
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    expect(await screen.findByText('Choose a motorcycle.')).toBeInTheDocument();
    expect(createPerson).not.toHaveBeenCalled();
    expect(createSale).not.toHaveBeenCalled();
  });

  it('builds a Muddat schedule row by row and submits it', async () => {
    const createPerson = vi.fn().mockResolvedValue(11);
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1188', advanceReceiptNo: 'R-0001',
    });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson, createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'muddat');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '55000');

    await userEvent.type(screen.getByLabelText('Installment 1 Due Date'), '2026-09-10');
    await userEvent.type(screen.getByLabelText('Installment 1 Amount'), '50000');
    await userEvent.click(screen.getByRole('button', { name: 'Add Installment' }));
    await userEvent.type(screen.getByLabelText('Installment 2 Due Date'), '2026-11-10');
    await userEvent.type(screen.getByLabelText('Installment 2 Amount'), '80000');

    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'muddat',
          openingBaqaya: 130000,
          installments: [
            { dueDate: '2026-09-10', amount: 50000 },
            { dueDate: '2026-11-10', amount: 80000 },
          ],
        }),
      );
    });
    const payload = createSale.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload.firstDueDate).toBeUndefined();
    expect(payload.installmentAmount).toBeUndefined();
    expect(payload.installmentCount).toBeUndefined();
  });

  it('blocks submission when the Muddat schedule does not sum to the baqaya', async () => {
    const createSale = vi.fn();
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'muddat');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '55000');
    await userEvent.type(screen.getByLabelText('Installment 1 Due Date'), '2026-09-10');
    await userEvent.type(screen.getByLabelText('Installment 1 Amount'), '50000');

    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    expect(
      await screen.findByText('Schedule total (Rs 50,000) must equal the Baqaya Raqam (Rs 130,000).'),
    ).toBeInTheDocument();
    expect(createSale).not.toHaveBeenCalled();
  });

  it('adds and removes Muddat installment rows, never letting the last row be removed', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'muddat');

    expect(screen.getByLabelText('Installment 1 Due Date')).toBeInTheDocument();
    expect(screen.queryByLabelText('Installment 2 Due Date')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Remove' })[0]).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Add Installment' }));
    expect(screen.getByLabelText('Installment 2 Due Date')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Remove' })[0]).toBeEnabled();

    await userEvent.click(screen.getAllByRole('button', { name: 'Remove' })[1]!);
    expect(screen.queryByLabelText('Installment 2 Due Date')).not.toBeInTheDocument();
  });
});

describe('NewSale screen on a cash sale', () => {
  it('hides the khata number, which the app assigns itself', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    expect(screen.getByLabelText('Khata Number')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');

    expect(screen.queryByLabelText('Khata Number')).not.toBeInTheDocument();
  });

  it('creates the sale without a khata number and without complaint', async () => {
    const createSale = vi.fn().mockResolvedValue({ saleId: 5, khataNumber: 'C-0001', advanceReceiptNo: 'R-0001' });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await userEvent.type(screen.getByLabelText('Customer Name'), 'Ali Raza');
    await userEvent.selectOptions(screen.getByLabelText('Motorcycle'), '7');
    await userEvent.type(screen.getByLabelText('Sale Date'), '2026-08-05');
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => expect(createSale).toHaveBeenCalledTimes(1));
    expect(createSale.mock.calls[0]![0]).not.toHaveProperty('khataNumber');
    expect(screen.queryByText('Enter the khata number.')).not.toBeInTheDocument();
  });

  it('hides the guarantor section, which a cash sale has no use for', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    expect(screen.getByLabelText('Guarantor Name')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');

    expect(screen.queryByLabelText('Guarantor Name')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Guarantor CNIC')).not.toBeInTheDocument();
  });

  it('records no guarantor even if one was typed before the type was switched', async () => {
    const createPerson = vi.fn().mockResolvedValue(11);
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001', customerId: 11, guarantorId: null,
    });
    installMockApi({
      listStock: vi.fn().mockResolvedValue(availableBikes),
      createPerson, createSale,
    });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Guarantor Name'), 'Guarantor Sahib');
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => expect(createSale).toHaveBeenCalledTimes(1));
    expect(createSale.mock.calls[0]![0]).not.toHaveProperty('guarantor');
    expect(createPerson).not.toHaveBeenCalled();
  });
});

const mixedStock = [
  {
    id: 7, company: 'Honda', model: 'CD70', colour: 'Red',
    engineNo: 'ENG-4821', chassisNo: 'CHS-1', costPrice: 150000, salePrice: 185000,
    stockStatus: 'available' as const, chitStatus: 'pending' as const,
    acquiredOn: '2026-08-01', createdAt: '2026-08-01T10:00:00.000Z',
  },
  {
    id: 8, company: 'Honda', model: 'CG125', colour: 'Black',
    engineNo: 'ENG-14821', chassisNo: 'CHS-2', costPrice: 250000, salePrice: 295000,
    stockStatus: 'available' as const, chitStatus: 'pending' as const,
    acquiredOn: '2026-08-02', createdAt: '2026-08-02T10:00:00.000Z',
  },
  {
    id: 9, company: 'Hispeed', model: 'SR70', colour: 'Blue',
    engineNo: 'HS 9001', chassisNo: 'CHS-3', costPrice: 120000, salePrice: 145000,
    stockStatus: 'available' as const, chitStatus: 'pending' as const,
    acquiredOn: '2026-08-03', createdAt: '2026-08-03T10:00:00.000Z',
  },
];

/** The motorcycle dropdown's real choices, with the placeholder dropped. */
function motorcycleChoices(): string[] {
  const select = screen.getByLabelText('Motorcycle') as HTMLSelectElement;
  return Array.from(select.options)
    .filter((option) => option.value !== '')
    .map((option) => option.textContent ?? '');
}

async function renderWithMixedStock(): Promise<void> {
  installMockApi({ listStock: vi.fn().mockResolvedValue(mixedStock) });
  render(<NewSale onCreated={vi.fn()} />);
  await screen.findByText(/Honda CD70/);
}

describe('NewSale motorcycle finder', () => {
  it('offers each company in available stock once', async () => {
    await renderWithMixedStock();

    const companies = Array.from((screen.getByLabelText('Company') as HTMLSelectElement).options)
      .map((option) => option.textContent ?? '');

    expect(companies).toEqual(['All companies', 'Hispeed', 'Honda']);
  });

  it('narrows the motorcycle dropdown to the chosen company', async () => {
    await renderWithMixedStock();
    expect(motorcycleChoices()).toHaveLength(3);

    await userEvent.selectOptions(screen.getByLabelText('Company'), 'Honda');

    expect(motorcycleChoices()).toEqual(['Honda CD70 — ENG-4821', 'Honda CG125 — ENG-14821']);
  });

  it('narrows the motorcycle dropdown by part of an engine number', async () => {
    await renderWithMixedStock();

    await userEvent.type(screen.getByLabelText('Engine No'), '1482');

    expect(motorcycleChoices()).toEqual(['Honda CG125 — ENG-14821']);
  });

  it('matches engine numbers regardless of case, spaces, or dashes', async () => {
    await renderWithMixedStock();

    await userEvent.type(screen.getByLabelText('Engine No'), 'hs-9001');

    expect(motorcycleChoices()).toEqual(['Hispeed SR70 — HS 9001']);
  });

  it('combines the company and the engine number search', async () => {
    await renderWithMixedStock();

    await userEvent.selectOptions(screen.getByLabelText('Company'), 'Honda');
    await userEvent.type(screen.getByLabelText('Engine No'), '4821');

    expect(motorcycleChoices()).toEqual(['Honda CD70 — ENG-4821', 'Honda CG125 — ENG-14821']);
  });

  it('reports how many motorcycles the filters left', async () => {
    await renderWithMixedStock();
    expect(screen.queryByText(/of 3 available/)).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Company'), 'Honda');

    expect(screen.getByText('2 of 3 available')).toBeInTheDocument();
  });

  it('clears a selected motorcycle the filters no longer show', async () => {
    await renderWithMixedStock();
    await userEvent.selectOptions(screen.getByLabelText('Motorcycle'), '7');
    expect(screen.getByText('Chassis: CHS-1')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Company'), 'Hispeed');

    expect(screen.queryByText('Chassis: CHS-1')).not.toBeInTheDocument();
    expect((screen.getByLabelText('Motorcycle') as HTMLSelectElement).value).toBe('');
  });

  it('keeps a selected motorcycle the filters still show', async () => {
    await renderWithMixedStock();
    await userEvent.selectOptions(screen.getByLabelText('Motorcycle'), '7');

    await userEvent.selectOptions(screen.getByLabelText('Company'), 'Honda');

    expect((screen.getByLabelText('Motorcycle') as HTMLSelectElement).value).toBe('7');
  });

  it('picks the motorcycle itself when the search leaves exactly one', async () => {
    await renderWithMixedStock();

    await userEvent.type(screen.getByLabelText('Engine No'), '9001');

    expect((screen.getByLabelText('Motorcycle') as HTMLSelectElement).value).toBe('9');
    expect(screen.getByText('Chassis: CHS-3')).toBeInTheDocument();
  });

  it('leaves the motorcycle unpicked when only the company narrows to one', async () => {
    await renderWithMixedStock();

    await userEvent.selectOptions(screen.getByLabelText('Company'), 'Hispeed');

    expect((screen.getByLabelText('Motorcycle') as HTMLSelectElement).value).toBe('');
  });
});

/**
 * Row count is the baqaya divided by the installment, so a slipped digit here
 * used to produce one schedule row per rupee. The screen refuses it before any
 * of it reaches the server — which matters twice over, because the customer is
 * already saved by the time the server answers.
 */
describe('the floor under the installment amount', () => {
  async function fillThrough(amount: string): Promise<void> {
    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('First Due Date'), '2026-09-05');
    await userEvent.type(screen.getByLabelText('Installment Amount'), amount);
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));
  }

  it('refuses the slipped digit and says why', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(chitInHandBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillThrough('1');
    expect(await screen.findByText(/An installment must be at least Rs 2,000/)).toBeInTheDocument();
  });

  it('saves nobody when it refuses, so no half-made customer is left behind', async () => {
    const createPerson = vi.fn().mockResolvedValue(1);
    const createSale = vi.fn();
    installMockApi({
      listStock: vi.fn().mockResolvedValue(chitInHandBikes),
      createPerson,
      createSale,
    });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillThrough('1');
    expect(createPerson).not.toHaveBeenCalled();
    expect(createSale).not.toHaveBeenCalled();
  });

  it('lets a real monthly figure straight through', async () => {
    const createSale = vi
      .fn()
      .mockResolvedValue({ saleId: 1, khataNumber: '1042', advanceReceiptNo: null });
    installMockApi({ listStock: vi.fn().mockResolvedValue(chitInHandBikes), createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillThrough('8500');
    await waitFor(() => expect(createSale).toHaveBeenCalled());
    expect(createSale.mock.calls[0]![0].installmentAmount).toBe(8500);
  });

  it('tells the staff the floor up front, before they type', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    expect(screen.getByText(/At least Rs 2,000/)).toBeInTheDocument();
  });
});

describe('the ceiling on the installment count', () => {
  async function fillWithCount(count: string): Promise<void> {
    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('First Due Date'), '2026-09-05');
    await userEvent.type(screen.getByLabelText('Number of Installments'), count);
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));
  }

  it('refuses a count past the ceiling and saves nobody', async () => {
    const createPerson = vi.fn().mockResolvedValue(1);
    const createSale = vi.fn();
    installMockApi({
      listStock: vi.fn().mockResolvedValue(chitInHandBikes),
      createPerson,
      createSale,
    });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillWithCount('1000');
    expect(
      await screen.findByText(/A schedule cannot run past 100 installments/),
    ).toBeInTheDocument();
    expect(createPerson).not.toHaveBeenCalled();
    expect(createSale).not.toHaveBeenCalled();
  });

  it('lets an ordinary plan straight through', async () => {
    const createSale = vi
      .fn()
      .mockResolvedValue({ saleId: 1, khataNumber: '1042', advanceReceiptNo: null });
    installMockApi({ listStock: vi.fn().mockResolvedValue(chitInHandBikes), createSale });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillWithCount('20');
    await waitFor(() => expect(createSale).toHaveBeenCalled());
    expect(createSale.mock.calls[0]![0].installmentCount).toBe(20);
  });

  it('tells the staff the ceiling up front', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes) });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    expect(screen.getByText('Up to 100.')).toBeInTheDocument();
  });
});

/**
 * The customer and the guarantor used to be saved by calls of their own before
 * the sale was even attempted, so a sale the server refused left them on file
 * and every corrected retry wrote another copy of them.
 */
describe('a sale that the server refuses', () => {
  it('leaves nobody saved, because nobody was saved separately', async () => {
    const createPerson = vi.fn();
    const attachCnicImage = vi.fn();
    const createSale = vi.fn().mockRejectedValue(
      new Error('UNIQUE constraint failed: sales.khata_number'),
    );
    installMockApi({
      listStock: vi.fn().mockResolvedValue(availableBikes),
      createPerson, attachCnicImage, createSale,
    });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Guarantor Name'), 'Guarantor Sahib');
    await fillInstallmentTerms();
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    expect(await screen.findByText(/khata_number/)).toBeInTheDocument();
    expect(createPerson).not.toHaveBeenCalled();
    expect(attachCnicImage).not.toHaveBeenCalled();
  });

  it('can be corrected and retried without writing a second customer', async () => {
    const createPerson = vi.fn();
    const createSale = vi
      .fn()
      .mockRejectedValueOnce(new Error('UNIQUE constraint failed: sales.khata_number'))
      .mockResolvedValue({
        saleId: 5, khataNumber: '1099', advanceReceiptNo: 'R-0001', customerId: 11, guarantorId: null,
      });
    installMockApi({
      listStock: vi.fn().mockResolvedValue(availableBikes),
      createPerson, createSale,
    });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await fillInstallmentTerms();
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));
    await screen.findByText(/khata_number/);

    await userEvent.clear(screen.getByLabelText('Khata Number'));
    await userEvent.type(screen.getByLabelText('Khata Number'), '1099');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => expect(createSale).toHaveBeenCalledTimes(2));
    // Both attempts carried the customer with them; neither wrote one on its own.
    expect(createPerson).not.toHaveBeenCalled();
    expect(createSale.mock.calls[1]![0].customer).toEqual(
      expect.objectContaining({ name: 'Ali Raza' }),
    );
  });
});

describe('the CNIC photos, which are attached after the sale', () => {
  async function attachPhoto(personLabel: string): Promise<void> {
    await userEvent.upload(
      screen.getByLabelText(`${personLabel} CNIC Front`),
      new File(['fake-image-bytes'], `${personLabel}.png`, { type: 'image/png' }),
    );
  }

  it('files them against the ids the sale handed back', async () => {
    const attachCnicImage = vi.fn().mockResolvedValue({ relativePath: 'images/person-11.jpg', bytes: 1024 });
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001', customerId: 11, guarantorId: 12,
    });
    const onCreated = vi.fn();
    installMockApi({
      listStock: vi.fn().mockResolvedValue(availableBikes),
      attachCnicImage, createSale,
    });
    render(<NewSale onCreated={onCreated} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Guarantor Name'), 'Guarantor Sahib');
    await attachPhoto('Customer');
    await attachPhoto('Guarantor');
    await fillInstallmentTerms();
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => expect(attachCnicImage).toHaveBeenCalledTimes(2));
    expect(attachCnicImage).toHaveBeenNthCalledWith(1, expect.objectContaining({ personId: 11 }));
    expect(attachCnicImage).toHaveBeenNthCalledWith(2, expect.objectContaining({ personId: 12 }));
    expect(onCreated).toHaveBeenCalledWith(5);
  });

  it('keeps the khata when a photo cannot be saved, and says so', async () => {
    const attachCnicImage = vi.fn().mockRejectedValue(new Error('ENOSPC: no space left on device'));
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001', customerId: 11, guarantorId: null,
    });
    const onCreated = vi.fn();
    installMockApi({
      listStock: vi.fn().mockResolvedValue(availableBikes),
      attachCnicImage, createSale,
    });
    render(<NewSale onCreated={onCreated} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await attachPhoto('Customer');
    await fillInstallmentTerms();
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    expect(await screen.findByText(/Khata 1042 was created, but a CNIC photo/)).toBeInTheDocument();
    expect(await screen.findByText(/ENOSPC/)).toBeInTheDocument();
    // The sale exists, so a second press could only collide with its own khata.
    expect(screen.getByRole('button', { name: 'Create Sale' })).toBeDisabled();
    expect(onCreated).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Open Khata 1042' }));
    expect(onCreated).toHaveBeenCalledWith(5);
  });
});
