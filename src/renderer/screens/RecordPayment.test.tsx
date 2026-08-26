/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { RecordPayment } from './RecordPayment';

const hits = [
  { entity: 'sale' as const, entityId: 1, saleId: 1, label: 'Khata 1042 — Ali Raza' },
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

const afterPayment = {
  paymentId: 9,
  receiptNo: 'R-0007',
  account: {
    sale: { khataNumber: '1042' },
    customer: { name: 'Ali Raza' },
    outstanding: 92500,
    isComplete: false,
  },
};

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('RecordPayment screen', () => {
  it('searches for the account to pay against', async () => {
    const search = vi.fn().mockResolvedValue(hits);
    installMockApi({ search });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');

    await waitFor(() => expect(search).toHaveBeenCalledWith({ query: '1042' }));
    expect(await screen.findByText('Khata 1042 — Ali Raza')).toBeInTheDocument();
  });

  it('records a payment against the chosen account', async () => {
    const recordPayment = vi.fn().mockResolvedValue(afterPayment);
    installMockApi({ search: vi.fn().mockResolvedValue(hits), recordPayment });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    await waitFor(() => {
      expect(recordPayment).toHaveBeenCalledWith({
        saleId: 1, amount: 8500, method: 'cash', notes: null, paidOn: todayIso(),
      });
    });
  });

  it('lets the payment date be backdated', async () => {
    const recordPayment = vi.fn().mockResolvedValue(afterPayment);
    installMockApi({ search: vi.fn().mockResolvedValue(hits), recordPayment });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');

    const dateField = screen.getByLabelText('Date Received');
    await userEvent.clear(dateField);
    await userEvent.type(dateField, '2026-08-20');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    await waitFor(() => {
      expect(recordPayment).toHaveBeenCalledWith(
        expect.objectContaining({ paidOn: '2026-08-20' }),
      );
    });
  });

  it('shows the receipt number and new balance after saving', async () => {
    installMockApi({
      search: vi.fn().mockResolvedValue(hits),
      recordPayment: vi.fn().mockResolvedValue(afterPayment),
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    expect(await screen.findByText(/R-0007/)).toBeInTheDocument();
    expect(screen.getByText('Rs 92,500')).toBeInTheDocument();
  });

  it('does not print automatically after recording', async () => {
    const printReceipt = vi.fn().mockResolvedValue(undefined);
    installMockApi({
      search: vi.fn().mockResolvedValue(hits),
      recordPayment: vi.fn().mockResolvedValue(afterPayment),
      printReceipt,
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    expect(await screen.findByText(/R-0007/)).toBeInTheDocument();
    expect(printReceipt).not.toHaveBeenCalled();
  });

  it('prints the receipt when the owner asks for it', async () => {
    const printReceipt = vi.fn().mockResolvedValue(undefined);
    installMockApi({
      search: vi.fn().mockResolvedValue(hits),
      recordPayment: vi.fn().mockResolvedValue(afterPayment),
      printReceipt,
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Print Receipt' }));

    await waitFor(() => expect(printReceipt).toHaveBeenCalledWith({ paymentId: 9 }));
  });

  it('reports an error when printing fails', async () => {
    installMockApi({
      search: vi.fn().mockResolvedValue(hits),
      recordPayment: vi.fn().mockResolvedValue(afterPayment),
      printReceipt: vi.fn().mockRejectedValue(new Error('No printer found')),
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Print Receipt' }));

    expect(await screen.findByText(/No printer found/)).toBeInTheDocument();
  });

  it('lets the user choose a payment method', async () => {
    const recordPayment = vi.fn().mockResolvedValue(afterPayment);
    installMockApi({ search: vi.fn().mockResolvedValue(hits), recordPayment });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.selectOptions(screen.getByLabelText('Method'), 'bank');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    await waitFor(() => {
      expect(recordPayment).toHaveBeenCalledWith(expect.objectContaining({ method: 'bank' }));
    });
  });

  it('will not record without an account selected', async () => {
    installMockApi({});
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Record Payment' })).toBeDisabled();
  });

  it('shows the error and keeps the amount when recording fails', async () => {
    installMockApi({
      search: vi.fn().mockResolvedValue(hits),
      recordPayment: vi.fn().mockRejectedValue(new Error('Payment must be at least 1 rupee')),
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    expect(await screen.findByText(/at least 1 rupee/)).toBeInTheDocument();
    expect(screen.getByLabelText('Amount')).toHaveValue('8500');
  });

  it('opens the full account from the confirmation', async () => {
    const onOpenAccount = vi.fn();
    installMockApi({
      search: vi.fn().mockResolvedValue(hits),
      recordPayment: vi.fn().mockResolvedValue(afterPayment),
    });
    render(<RecordPayment onOpenAccount={onOpenAccount} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Open Account' }));

    expect(onOpenAccount).toHaveBeenCalledWith(1);
  });
});
