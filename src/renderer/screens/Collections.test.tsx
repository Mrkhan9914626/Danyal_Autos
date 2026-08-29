/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { Collections } from './Collections';

function row(overrides: Record<string, unknown> = {}) {
  return {
    saleId: 1,
    khataNumber: '1042',
    saleType: 'installment',
    customerName: 'Behind Sahib',
    customerPhone: '0300-1111111',
    bucket: 'defaulter',
    amountDueNow: 25000,
    nextDueDate: '2026-09-05',
    hasExtension: false,
    isDismissed: false,
    dismissedUntil: null,
    lastCalledOn: null,
    account: {
      missedCount: 3,
      outstanding: 25000,
      isDefaulter: true,
      isComplete: false,
      installments: [
        {
          id: 101, number: 1, dueDate: '2026-09-05', effectiveDueDate: '2026-09-05',
          amount: 8500, allocated: 0, shortfall: 8500, status: 'overdue', isExtended: false,
        },
      ],
    },
    ...overrides,
  };
}

function todayIso(): string {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Collections screen', () => {
  it('lists an account needing chasing', async () => {
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]) });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Behind Sahib')).toBeInTheDocument();
    expect(screen.getByText('1042')).toBeInTheDocument();
    expect(screen.getByText('0300-1111111')).toBeInTheDocument();
  });

  it('shows the plan type, so installment and muddat accounts can be told apart', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([
        row(),
        row({ saleId: 2, khataNumber: '1043', customerName: 'Muddat Sahib', saleType: 'muddat' }),
      ]),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Installment')).toBeInTheDocument();
    expect(screen.getByText('Muddat')).toBeInTheDocument();
  });

  it('shows what is owed now and how many payments were missed', async () => {
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]) });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Rs 25,000')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('groups rows under their bucket heading', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([
        row(),
        row({ saleId: 2, khataNumber: '1043', customerName: 'One Behind', bucket: 'overdue' }),
      ]),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByRole('heading', { name: 'Defaulters' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Overdue' })).toBeInTheDocument();
  });

  it('does not show accounts that are only due soon, not overdue', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([
        row({ saleId: 3, khataNumber: '1044', customerName: 'Coming Up', bucket: 'dueSoon' }),
      ]),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Nobody needs chasing today.')).toBeInTheDocument();
    expect(screen.queryByText('Due Soon')).not.toBeInTheDocument();
    expect(screen.queryByText('Coming Up')).not.toBeInTheDocument();
  });

  it('marks an account that carries an extension', async () => {
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row({ hasExtension: true })]) });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Extended')).toBeInTheDocument();
  });

  it('hides dismissed rows until the toggle is turned on', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([
        row({ saleId: 2, customerName: 'Dismissed Sahib', isDismissed: true, dismissedUntil: '2026-12-31' }),
      ]),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    await waitFor(() => {
      expect(screen.queryByText('Dismissed Sahib')).not.toBeInTheDocument();
    });

    await userEvent.click(screen.getByLabelText('Show dismissed'));
    expect(await screen.findByText('Dismissed Sahib')).toBeInTheDocument();
  });

  it('says so when nobody needs chasing', async () => {
    installMockApi({ listCollections: vi.fn().mockResolvedValue([]) });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText(/Nobody needs chasing/)).toBeInTheDocument();
  });

  it('shows when the customer was last contacted', async () => {
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row({ lastCalledOn: '2026-11-18' })]) });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('2026-11-18')).toBeInTheDocument();
  });

  it('records a payment, prefilled with the amount due now and today\'s date', async () => {
    const recordPayment = vi.fn().mockResolvedValue({ paymentId: 1, receiptNo: 'R-0001', account: null });
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]), recordPayment });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Record Payment' }));
    expect(screen.getByLabelText('Payment Amount')).toHaveValue('25000');
    expect(screen.getByLabelText('Payment Date')).toHaveValue(todayIso());

    await userEvent.selectOptions(screen.getByLabelText('Payment Method'), 'bank');
    await userEvent.type(screen.getByLabelText('Payment Notes'), 'paid at shop');
    await userEvent.click(screen.getByRole('button', { name: 'Save Payment' }));

    await waitFor(() => {
      expect(recordPayment).toHaveBeenCalledWith({
        saleId: 1, amount: 25000, method: 'bank', notes: 'paid at shop', paidOn: todayIso(),
      });
    });
  });

  it('lets a payment be backdated, and flags it late against the next due date', async () => {
    const recordPayment = vi.fn().mockResolvedValue({ paymentId: 1, receiptNo: 'R-0001', account: null });
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([row({ nextDueDate: '2026-09-05' })]),
      recordPayment,
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Record Payment' }));

    const dateField = screen.getByLabelText('Payment Date');
    await userEvent.clear(dateField);
    await userEvent.type(dateField, '2026-09-10');
    expect(await screen.findByText(/this payment is late/)).toBeInTheDocument();

    await userEvent.clear(dateField);
    await userEvent.type(dateField, '2026-09-01');
    expect(await screen.findByText(/this payment is on time/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Save Payment' }));

    await waitFor(() => {
      expect(recordPayment).toHaveBeenCalledWith(
        expect.objectContaining({ paidOn: '2026-09-01' }),
      );
    });
  });

  it('shows the error when a payment is rejected, without closing the dialog', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([row()]),
      recordPayment: vi.fn().mockRejectedValue(new Error('Amount must be positive')),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Record Payment' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save Payment' }));

    expect(await screen.findByText(/Amount must be positive/)).toBeInTheDocument();
    expect(screen.getByLabelText('Payment Amount')).toBeInTheDocument();
  });

  it('logs a call', async () => {
    const logCall = vi.fn().mockResolvedValue(1);
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]), logCall });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Log Call' }));
    await userEvent.selectOptions(screen.getByLabelText('Outcome'), 'promised');
    await userEvent.type(screen.getByLabelText('Call Notes'), 'will pay Friday');
    await userEvent.click(screen.getByRole('button', { name: 'Save Call' }));

    await waitFor(() => {
      expect(logCall).toHaveBeenCalledWith({
        saleId: 1, outcome: 'promised', notes: 'will pay Friday',
      });
    });
  });

  it('extends the whole account, not just the first unpaid installment', async () => {
    const extendOverdue = vi.fn().mockResolvedValue(2);
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]), extendOverdue });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Extend' }));
    await userEvent.type(screen.getByLabelText('New Due Date'), '2026-12-20');
    await userEvent.type(screen.getByLabelText('Extension Reason'), 'crop money');
    await userEvent.click(screen.getByRole('button', { name: 'Save Extension' }));

    await waitFor(() => {
      expect(extendOverdue).toHaveBeenCalledWith({
        saleId: 1, newDueDate: '2026-12-20', reason: 'crop money',
      });
    });
  });

  it('tells the owner how many payments the extension will move', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([
        row({
          account: {
            missedCount: 2, outstanding: 25500, isDefaulter: true, isComplete: false,
            installments: [
              {
                id: 101, number: 1, dueDate: '2026-09-05', effectiveDueDate: '2026-09-05',
                amount: 8500, allocated: 0, shortfall: 8500, status: 'overdue', isExtended: false,
              },
              {
                id: 102, number: 2, dueDate: '2026-10-05', effectiveDueDate: '2026-10-05',
                amount: 8500, allocated: 0, shortfall: 8500, status: 'overdue', isExtended: false,
              },
              {
                id: 103, number: 3, dueDate: '2026-12-05', effectiveDueDate: '2026-12-05',
                amount: 8500, allocated: 0, shortfall: 8500, status: 'due', isExtended: false,
              },
            ],
          },
        }),
      ]),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Extend' }));
    expect(
      screen.getByText(/2 overdue payments will move to the new date/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Payments due later keep their own dates/)).toBeInTheDocument();
  });

  it('says the next payment will move when nothing is overdue', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([
        row({
          bucket: 'extended',
          hasExtension: true,
          account: {
            missedCount: 0, outstanding: 8500, isDefaulter: false, isComplete: false,
            installments: [
              {
                id: 101, number: 1, dueDate: '2026-09-05', effectiveDueDate: '2027-01-20',
                amount: 8500, allocated: 0, shortfall: 8500, status: 'due', isExtended: true,
              },
            ],
          },
        }),
      ]),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByLabelText('Show extended'));
    await userEvent.click(await screen.findByRole('button', { name: 'Extend' }));
    expect(screen.getByText(/Nothing is overdue/)).toBeInTheDocument();
  });

  it('dismisses an alert', async () => {
    const dismissAlert = vi.fn().mockResolvedValue(1);
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]), dismissAlert });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    await userEvent.type(screen.getByLabelText('Hide Until'), '2026-12-31');
    await userEvent.type(screen.getByLabelText('Dismiss Reason'), 'owner said wait');
    await userEvent.click(screen.getByRole('button', { name: 'Save Dismissal' }));

    await waitFor(() => {
      expect(dismissAlert).toHaveBeenCalledWith({
        saleId: 1, until: '2026-12-31', reason: 'owner said wait',
      });
    });
  });

  it('says plainly that dismissing does not clear the debt', async () => {
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]) });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(screen.getByText(/does not change what is owed/)).toBeInTheDocument();
  });

  it('reloads after an action so the panel reflects it', async () => {
    const listCollections = vi.fn().mockResolvedValue([row()]);
    installMockApi({ listCollections, logCall: vi.fn().mockResolvedValue(1) });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Log Call' }));
    await userEvent.selectOptions(screen.getByLabelText('Outcome'), 'no_answer');
    await userEvent.click(screen.getByRole('button', { name: 'Save Call' }));

    await waitFor(() => expect(listCollections).toHaveBeenCalledTimes(2));
  });

  it('opens the full account', async () => {
    const onOpenAccount = vi.fn();
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]) });
    render(<Collections onOpenAccount={onOpenAccount} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Open' }));
    expect(onOpenAccount).toHaveBeenCalledWith(1);
  });

  it('shows the error when an extension is rejected', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([row()]),
      extendOverdue: vi.fn().mockRejectedValue(new Error('An extension must move the due date later')),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Extend' }));
    await userEvent.type(screen.getByLabelText('New Due Date'), '2026-08-01');
    await userEvent.click(screen.getByRole('button', { name: 'Save Extension' }));

    expect(await screen.findByText(/must move the due date later/)).toBeInTheDocument();
  });

  it('hides extended rows until the toggle is turned on', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([
        row({
          saleId: 2, customerName: 'Extended Sahib', bucket: 'extended',
          hasExtension: true, amountDueNow: 0, nextDueDate: '2026-12-15',
        }),
      ]),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    await waitFor(() => {
      expect(screen.queryByText('Extended Sahib')).not.toBeInTheDocument();
    });

    await userEvent.click(screen.getByLabelText('Show extended'));
    expect(await screen.findByText('Extended Sahib')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Extended' })).toBeInTheDocument();
  });

  it('shows the new due date on an extended account', async () => {
    installMockApi({
      listCollections: vi.fn().mockResolvedValue([
        row({ bucket: 'extended', hasExtension: true, amountDueNow: 0, nextDueDate: '2026-12-15' }),
      ]),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByLabelText('Show extended'));
    expect(await screen.findByText('2026-12-15')).toBeInTheDocument();
  });
});
