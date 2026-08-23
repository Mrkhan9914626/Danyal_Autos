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
        row({ saleId: 3, khataNumber: '1044', customerName: 'Coming Up', bucket: 'dueSoon' }),
      ]),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Defaulters')).toBeInTheDocument();
    expect(screen.getByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('Due Soon')).toBeInTheDocument();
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

  it('grants an extension on the next unpaid installment', async () => {
    const grantExtension = vi.fn().mockResolvedValue(undefined);
    installMockApi({ listCollections: vi.fn().mockResolvedValue([row()]), grantExtension });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Extend' }));
    await userEvent.type(screen.getByLabelText('New Due Date'), '2026-12-20');
    await userEvent.type(screen.getByLabelText('Extension Reason'), 'crop money');
    await userEvent.click(screen.getByRole('button', { name: 'Save Extension' }));

    await waitFor(() => {
      expect(grantExtension).toHaveBeenCalledWith({
        installmentId: 101, newDueDate: '2026-12-20', reason: 'crop money',
      });
    });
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
      grantExtension: vi.fn().mockRejectedValue(new Error('An extension must move the due date later')),
    });
    render(<Collections onOpenAccount={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Extend' }));
    await userEvent.type(screen.getByLabelText('New Due Date'), '2026-08-01');
    await userEvent.click(screen.getByRole('button', { name: 'Save Extension' }));

    expect(await screen.findByText(/must move the due date later/)).toBeInTheDocument();
  });
});
