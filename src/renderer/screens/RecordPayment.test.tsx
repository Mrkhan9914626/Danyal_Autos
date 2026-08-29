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
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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

const selectedAccount = { outstanding: 13500 };

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('RecordPayment screen', () => {
  it('searches for the account to pay against', async () => {
    const searchPayableAccounts = vi.fn().mockResolvedValue(hits);
    installMockApi({ searchPayableAccounts });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');

    await waitFor(() => expect(searchPayableAccounts).toHaveBeenCalledWith({ query: '1042' }));
    expect(await screen.findByText('Khata 1042 — Ali Raza')).toBeInTheDocument();
  });

  it('debounces the search instead of firing on every keystroke', async () => {
    const searchPayableAccounts = vi.fn().mockResolvedValue(hits);
    installMockApi({ searchPayableAccounts });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');

    await waitFor(() => expect(searchPayableAccounts).toHaveBeenCalledWith({ query: '1042' }));
    expect(searchPayableAccounts).toHaveBeenCalledTimes(1);
  });

  it('ignores a stale search response that resolves after a newer one', async () => {
    const firstHits = [
      { entity: 'sale' as const, entityId: 1, saleId: 1, label: 'Ali Raza — Khata 1042' },
    ];
    const secondHits = [
      { entity: 'sale' as const, entityId: 2, saleId: 2, label: 'Kamran Khan — Khata 1099' },
    ];
    let resolveFirst!: (results: typeof firstHits) => void;
    let resolveSecond!: (results: typeof secondHits) => void;

    const searchPayableAccounts = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));
    installMockApi({ searchPayableAccounts });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    const input = screen.getByLabelText('Find Account');
    await userEvent.type(input, 'ali');
    await waitFor(() => expect(searchPayableAccounts).toHaveBeenCalledTimes(1));

    await userEvent.clear(input);
    await userEvent.type(input, 'khan');
    await waitFor(() => expect(searchPayableAccounts).toHaveBeenCalledTimes(2));

    // The newer search answers first; the older, slower one answers after.
    resolveSecond(secondHits);
    expect(await screen.findByText('Kamran Khan — Khata 1099')).toBeInTheDocument();

    resolveFirst(firstHits);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.queryByText('Ali Raza — Khata 1042')).not.toBeInTheDocument();
    expect(screen.getByText('Kamran Khan — Khata 1099')).toBeInTheDocument();
  });

  it('records a payment against the chosen account', async () => {
    const recordPayment = vi.fn().mockResolvedValue(afterPayment);
    installMockApi({ searchPayableAccounts: vi.fn().mockResolvedValue(hits), recordPayment });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    await waitFor(() => {
      expect(recordPayment).toHaveBeenCalledWith({
        saleId: 1, amount: 8500, method: 'cash', notes: null, paidOn: todayIso(), confirmOverpayment: false,
      });
    });
  });

  it('parses a comma-formatted amount before sending it', async () => {
    const recordPayment = vi.fn().mockResolvedValue(afterPayment);
    installMockApi({ searchPayableAccounts: vi.fn().mockResolvedValue(hits), recordPayment });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), '8,500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    await waitFor(() => {
      expect(recordPayment).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 8500 }),
      );
    });
  });

  it('rejects a non-numeric amount without calling the API', async () => {
    const recordPayment = vi.fn();
    installMockApi({ searchPayableAccounts: vi.fn().mockResolvedValue(hits), recordPayment });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await userEvent.type(screen.getByLabelText('Amount'), 'abc');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    expect(await screen.findByText(/Amount — .*not a number/)).toBeInTheDocument();
    expect(recordPayment).not.toHaveBeenCalled();
  });

  it('lets the payment date be backdated', async () => {
    const recordPayment = vi.fn().mockResolvedValue(afterPayment);
    installMockApi({ searchPayableAccounts: vi.fn().mockResolvedValue(hits), recordPayment });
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
      searchPayableAccounts: vi.fn().mockResolvedValue(hits),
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
      searchPayableAccounts: vi.fn().mockResolvedValue(hits),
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
      searchPayableAccounts: vi.fn().mockResolvedValue(hits),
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
      searchPayableAccounts: vi.fn().mockResolvedValue(hits),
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
    installMockApi({ searchPayableAccounts: vi.fn().mockResolvedValue(hits), recordPayment });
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
      searchPayableAccounts: vi.fn().mockResolvedValue(hits),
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
      searchPayableAccounts: vi.fn().mockResolvedValue(hits),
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

  it('asks for confirmation before recording a payment that exceeds the baqaya', async () => {
    const recordPayment = vi.fn().mockResolvedValue(afterPayment);
    installMockApi({
      searchPayableAccounts: vi.fn().mockResolvedValue(hits),
      getAccount: vi.fn().mockResolvedValue(selectedAccount),
      recordPayment,
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await waitFor(() => expect(screen.getByText('Rs 13,500')).toBeInTheDocument());
    await userEvent.type(screen.getByLabelText('Amount'), '15000');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    expect(await screen.findByText(/Rs 15,000/)).toBeInTheDocument();
    expect(screen.getByText(/more than.*Rs 13,500/)).toBeInTheDocument();
    expect(recordPayment).not.toHaveBeenCalled();
  });

  it('records the payment as an overpayment once confirmed', async () => {
    const recordPayment = vi.fn().mockResolvedValue(afterPayment);
    installMockApi({
      searchPayableAccounts: vi.fn().mockResolvedValue(hits),
      getAccount: vi.fn().mockResolvedValue(selectedAccount),
      recordPayment,
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await waitFor(() => expect(screen.getByText('Rs 13,500')).toBeInTheDocument());
    await userEvent.type(screen.getByLabelText('Amount'), '15000');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Record Anyway' }));

    await waitFor(() => {
      expect(recordPayment).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 15000, confirmOverpayment: true }),
      );
    });
  });

  it('lets the user back out of an overpayment instead of confirming it', async () => {
    const recordPayment = vi.fn().mockResolvedValue(afterPayment);
    installMockApi({
      searchPayableAccounts: vi.fn().mockResolvedValue(hits),
      getAccount: vi.fn().mockResolvedValue(selectedAccount),
      recordPayment,
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await waitFor(() => expect(screen.getByText('Rs 13,500')).toBeInTheDocument());
    await userEvent.type(screen.getByLabelText('Amount'), '15000');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(screen.queryByText(/more than.*Rs 13,500/)).not.toBeInTheDocument();
    expect(recordPayment).not.toHaveBeenCalled();
  });

  it('does not ask for confirmation when the payment exactly clears the baqaya', async () => {
    const recordPayment = vi.fn().mockResolvedValue(afterPayment);
    installMockApi({
      searchPayableAccounts: vi.fn().mockResolvedValue(hits),
      getAccount: vi.fn().mockResolvedValue(selectedAccount),
      recordPayment,
    });
    render(<RecordPayment onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Find Account'), '1042');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));
    await waitFor(() => expect(screen.getByText('Rs 13,500')).toBeInTheDocument());
    await userEvent.type(screen.getByLabelText('Amount'), '13500');
    await userEvent.click(screen.getByRole('button', { name: 'Record Payment' }));

    await waitFor(() => {
      expect(recordPayment).toHaveBeenCalledWith(expect.objectContaining({ amount: 13500 }));
    });
    expect(screen.queryByRole('button', { name: 'Record Anyway' })).not.toBeInTheDocument();
  });
});
