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

async function fillCustomerAndBike(): Promise<void> {
  await userEvent.type(screen.getByLabelText('Customer Name'), 'Ali Raza');
  await userEvent.type(screen.getByLabelText('Customer CNIC'), '61101-1234567-1');
  await userEvent.selectOptions(screen.getByLabelText('Motorcycle'), '7');
  await userEvent.type(screen.getByLabelText('Khata Number'), '1042');
  await userEvent.type(screen.getByLabelText('Sale Date'), '2026-08-05');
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

  it('creates the customer then the sale', async () => {
    const createPerson = vi.fn().mockResolvedValue(11);
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001',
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
      expect(createPerson).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Ali Raza', cnic: '61101-1234567-1' }),
      );
    });
    expect(createSale).toHaveBeenCalledWith(
      expect.objectContaining({
        khataNumber: '1042', type: 'installment', motorcycleId: 7, customerId: 11,
        salePrice: 185000, advanceAmount: 40000, openingBaqaya: 145000,
        firstDueDate: '2026-09-05', installmentAmount: 8500, chitReceived: false,
      }),
    );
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
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createPerson).toHaveBeenNthCalledWith(1,
        expect.objectContaining({ address: 'House 12, Model Town, Lahore' }),
      );
    });
    expect(createPerson).toHaveBeenNthCalledWith(2,
      expect.objectContaining({ address: 'Street 4, Gulberg, Lahore' }),
    );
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
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createPerson).toHaveBeenNthCalledWith(1, expect.objectContaining({ address: null }));
    });
    expect(createPerson).toHaveBeenNthCalledWith(2, expect.objectContaining({ address: null }));
  });

  it('sends chitReceived: true when the box is ticked', async () => {
    const createPerson = vi.fn().mockResolvedValue(11);
    const createSale = vi.fn().mockResolvedValue({
      saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001',
    });
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson, createSale });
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

  it('creates a guarantor only when one is named', async () => {
    const createPerson = vi.fn().mockResolvedValue(11);
    installMockApi({ listStock: vi.fn().mockResolvedValue(availableBikes), createPerson });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Advance'), '40000');
    await userEvent.type(screen.getByLabelText('First Due Date'), '2026-09-05');
    await userEvent.type(screen.getByLabelText('Installment Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => expect(createPerson).toHaveBeenCalledTimes(1));
  });

  it('creates a guarantor with their own name, CNIC and image when one is named', async () => {
    const createPerson = vi.fn()
      .mockResolvedValueOnce(11) // customer
      .mockResolvedValueOnce(12); // guarantor
    const attachCnicImage = vi.fn().mockResolvedValue({ relativePath: 'images/person-12.jpg', bytes: 1024 });
    const createSale = vi.fn().mockResolvedValue({ saleId: 5, khataNumber: '1042', advanceReceiptNo: 'R-0001' });
    installMockApi({
      listStock: vi.fn().mockResolvedValue(availableBikes),
      createPerson, attachCnicImage, createSale,
    });
    render(<NewSale onCreated={vi.fn()} />);
    await screen.findByText(/Honda CD70/);

    await fillCustomerAndBike();
    await userEvent.type(screen.getByLabelText('Guarantor Name'), 'Guarantor Sahib');
    await userEvent.type(screen.getByLabelText('Guarantor CNIC'), '42101-7654321-0');
    await userEvent.type(screen.getByLabelText('Guarantor Phone'), '0300-1234567');
    await userEvent.selectOptions(screen.getByLabelText('Sale Type'), 'cash');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.click(screen.getByRole('button', { name: 'Create Sale' }));

    await waitFor(() => {
      expect(createPerson).toHaveBeenNthCalledWith(2,
        expect.objectContaining({ name: 'Guarantor Sahib', cnic: '42101-7654321-0', phone: '0300-1234567' }),
      );
    });
    expect(createSale).toHaveBeenCalledWith(
      expect.objectContaining({ guarantorId: 12 }),
    );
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
