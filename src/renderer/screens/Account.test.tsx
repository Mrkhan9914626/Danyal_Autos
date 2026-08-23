/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';

import { Account } from './Account';

function accountView(overrides: Record<string, unknown> = {}) {
  return {
    sale: {
      id: 1, khataNumber: '1042', type: 'installment', motorcycleId: 7, customerId: 11,
      guarantorId: 12, salePrice: 185000, advanceAmount: 40000, openingBaqaya: 145000,
      saleDate: '2026-08-05', dueDay: 5, notes: null, createdAt: '2026-08-05T10:00:00.000Z',
    },
    motorcycle: {
      id: 7, company: 'Honda', model: 'CD70', colour: 'Red',
      engineNo: 'ENG-1', chassisNo: 'CHS-1', costPrice: 150000, salePrice: 185000,
      stockStatus: 'sold', chitStatus: 'pending',
      acquiredOn: '2026-08-01', createdAt: '2026-08-01T10:00:00.000Z',
    },
    customer: {
      id: 11, name: 'Ali Raza', phone: '0300-1234567', address: null,
      cnic: '61101-1234567-1', cnicFrontPath: 'images/person-11.jpg',
      notes: null, createdAt: '2026-08-05T10:00:00.000Z',
    },
    guarantor: {
      id: 12, name: 'Guarantor Sahib', phone: null, address: null,
      cnic: null, cnicFrontPath: null, notes: null, createdAt: '2026-08-05T10:00:00.000Z',
    },
    payments: [
      {
        id: 1, saleId: 1, receiptNo: 'R-0001', amount: 40000,
        paidAt: '2026-08-05T10:00:00.000Z', kind: 'advance', method: 'cash', notes: null,
      },
      {
        id: 2, saleId: 1, receiptNo: 'R-0002', amount: 3000,
        paidAt: '2026-09-12T10:00:00.000Z', kind: 'installment', method: 'cash', notes: null,
      },
    ],
    installments: [
      {
        id: 101, number: 1, dueDate: '2026-09-05', effectiveDueDate: '2026-09-05',
        amount: 8500, allocated: 3000, shortfall: 5500, status: 'overdue', isExtended: false,
      },
      {
        id: 102, number: 2, dueDate: '2026-10-05', effectiveDueDate: '2026-10-05',
        amount: 8500, allocated: 0, shortfall: 8500, status: 'due', isExtended: false,
      },
    ],
    scheduleTotal: 17000,
    totalAllocated: 3000,
    outstanding: 14000,
    unappliedCredit: 0,
    missedCount: 1,
    isDefaulter: false,
    isComplete: false,
    nextDue: null,
    ...overrides,
  };
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Account screen', () => {
  it('shows the khata number and customer', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Khata 1042')).toBeInTheDocument();
    expect(screen.getByText('Ali Raza')).toBeInTheDocument();
  });

  it('shows the motorcycle and its guarantor', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/Honda CD70/)).toBeInTheDocument();
    expect(screen.getByText('ENG-1')).toBeInTheDocument();
    expect(screen.getByText('Guarantor Sahib')).toBeInTheDocument();
  });

  it('labels the outstanding balance Baqaya Raqam', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Baqaya Raqam')).toBeInTheDocument();
    expect(screen.getByText('Rs 14,000')).toBeInTheDocument();
  });

  it('shows each installment with its derived status', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('Due')).toBeInTheDocument();
  });

  it('shows the shortfall on a partly paid installment', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Rs 5,500')).toBeInTheDocument();
  });

  it('lists the payment ledger including the advance', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText('R-0001')).toBeInTheDocument();
    expect(screen.getByText('R-0002')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Advance' })).toBeInTheDocument();
  });

  it('flags a defaulter account', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView({ isDefaulter: true, missedCount: 2 })),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/Defaulter/)).toBeInTheDocument();
    expect(screen.getByText(/2 missed/)).toBeInTheDocument();
  });

  it('shows a completed account as settled', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(
        accountView({ isComplete: true, outstanding: 0, missedCount: 0 }),
      ),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Settled')).toBeInTheDocument();
  });

  it('shows unapplied credit when the customer has paid ahead', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView({ unappliedCredit: 7500 })),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/Credit in hand/)).toBeInTheDocument();
    expect(screen.getByText('Rs 7,500')).toBeInTheDocument();
  });

  it('offers no schedule editing on an installment sale', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('edits one row of a Muddat schedule', async () => {
    const view = accountView();
    view.sale.type = 'muddat';
    const editInstallment = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view), editInstallment });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    const amount = screen.getByLabelText('Amount for installment 1');
    await userEvent.clear(amount);
    await userEvent.type(amount, '15000');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(editInstallment).toHaveBeenCalledWith({
        installmentId: 101, dueDate: '2026-09-05', amount: 15000,
      });
    });
  });

  it('shows an error and keeps the row in edit mode when a Muddat edit is rejected', async () => {
    const view = accountView();
    view.sale.type = 'muddat';
    const editInstallment = vi.fn().mockRejectedValue(
      new Error('This installment already has Rs 3,000 allocated — the new amount can\'t be less than that.'),
    );
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view), editInstallment });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    const amount = screen.getByLabelText('Amount for installment 1');
    await userEvent.clear(amount);
    await userEvent.type(amount, '1000');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText("This installment already has Rs 3,000 allocated — the new amount can't be less than that."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Amount for installment 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('warns when a Muddat schedule no longer sums to the baqaya', async () => {
    const view = accountView({ scheduleTotal: 20000 });
    view.sale.type = 'muddat';
    view.sale.openingBaqaya = 17000;
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view) });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/Schedule total .* differs from Baqaya Raqam/)).toBeInTheDocument();
  });

  it('shows a placeholder when a CNIC image is missing', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);

    expect(await screen.findByText('No CNIC image')).toBeInTheDocument();
  });
});

describe('Account screen extensions and calls', () => {
  it('offers an extension on each unpaid installment', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    // Two installments, neither paid.
    expect(screen.getAllByRole('button', { name: 'Extend' })).toHaveLength(2);
  });

  it('offers no extension on a paid installment', async () => {
    const view = accountView();
    view.installments[0].status = 'paid';
    view.installments[0].allocated = 8500;
    view.installments[0].shortfall = 0;
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view) });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    expect(screen.getAllByRole('button', { name: 'Extend' })).toHaveLength(1);
  });

  it('grants an extension on the chosen installment', async () => {
    const grantExtension = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()), grantExtension });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getAllByRole('button', { name: 'Extend' })[1]);
    await userEvent.type(screen.getByLabelText('New Due Date'), '2027-01-05');
    await userEvent.click(screen.getByRole('button', { name: 'Save Extension' }));

    await waitFor(() => {
      expect(grantExtension).toHaveBeenCalledWith({
        installmentId: 102, newDueDate: '2027-01-05', reason: null,
      });
    });
  });

  it('marks an extended installment in the schedule', async () => {
    const view = accountView();
    view.installments[1].isExtended = true;
    view.installments[1].effectiveDueDate = '2026-11-20';
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view) });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/\(extended\)/)).toBeInTheDocument();
  });

  it('lists the call history', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      callHistory: vi.fn().mockResolvedValue([
        { id: 1, saleId: 1, calledOn: '2026-11-20', outcome: 'promised', notes: 'Friday' },
      ]),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Promised to pay')).toBeInTheDocument();
    expect(screen.getByText('Friday')).toBeInTheDocument();
  });

  it('says so when nobody has called yet', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      callHistory: vi.fn().mockResolvedValue([]),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/No collection calls logged/)).toBeInTheDocument();
  });

  it('shows the error when an extension is rejected', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      grantExtension: vi.fn().mockRejectedValue(new Error('An extension must move the due date later')),
    });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getAllByRole('button', { name: 'Extend' })[0]);
    await userEvent.type(screen.getByLabelText('New Due Date'), '2026-01-01');
    await userEvent.click(screen.getByRole('button', { name: 'Save Extension' }));

    expect(await screen.findByText(/must move the due date later/)).toBeInTheDocument();
  });
});

describe('Account screen customer history', () => {
  const history = {
    personId: 11,
    name: 'Ali Raza',
    totalPaid: 168500,
    totalOutstanding: 14000,
    everDefaulted: true,
    contracts: [
      {
        saleId: 1, khataNumber: '1042', type: 'installment' as const,
        motorcycle: 'Honda CD70', saleDate: '2026-08-05', salePrice: 185000,
        outstanding: 14000, isComplete: false, latePaymentCount: 2, extensionCount: 1,
      },
      {
        saleId: 9, khataNumber: '0988', type: 'cash' as const,
        motorcycle: 'Honda CD70', saleDate: '2024-03-11', salePrice: 160000,
        // Settled but was chronically late before payoff -- latePaymentCount is
        // nonzero here specifically so the "hide it once settled" test below
        // is meaningful (a settled 0 wouldn't prove the display logic works).
        outstanding: 0, isComplete: true, latePaymentCount: 5, extensionCount: 0,
      },
    ],
  };

  it("lists the customer's previous contracts", async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText('0988')).toBeInTheDocument();
    expect(screen.getByText('2024-03-11')).toBeInTheDocument();
  });

  it('shows lifetime totals', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText('Rs 168,500')).toBeInTheDocument();
  });

  it('warns that this customer has defaulted before', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/has been a defaulter before/)).toBeInTheDocument();
  });

  it('shows late payments and extensions per contract', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} />);
    await screen.findByText('0988');

    // Two late, one extension on the current contract (khata 1042's history row).
    // Scoped to that row because the Payment Schedule table's own "#" column
    // coincidentally also renders a bare "2" for its second installment.
    const row = screen.getByText('1042').closest('tr')!;
    expect(within(row).getByText('2')).toBeInTheDocument();
    expect(within(row).getByText('1')).toBeInTheDocument();
  });

  it('hides the late-payment count for a settled contract instead of showing a reassuring zero', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} />);
    await screen.findByText('0988');

    // Khata 0988 is settled (isComplete: true) but had latePaymentCount: 5
    // while it was active -- that figure is no longer meaningful once paid
    // off, so the row should show a dash, not the stale "5".
    const row = screen.getByText('0988').closest('tr')!;
    expect(within(row).getByText('—')).toBeInTheDocument();
    expect(within(row).queryByText('5')).not.toBeInTheDocument();
  });

  it('says so for a first-time customer', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue({
        ...history, contracts: [], totalPaid: 0, totalOutstanding: 0, everDefaulted: false,
      }),
    });
    render(<Account saleId={1} />);

    expect(await screen.findByText(/first purchase/)).toBeInTheDocument();
  });
});

describe('Account screen contract printing', () => {
  it('prints the contract for this sale', async () => {
    const printContract = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()), printContract });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getByRole('button', { name: 'Print Contract' }));

    await waitFor(() => expect(printContract).toHaveBeenCalledWith({ saleId: 1 }));
  });

  it('reports a printing failure without breaking the screen', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      printContract: vi.fn().mockRejectedValue(new Error('No printer found')),
    });
    render(<Account saleId={1} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getByRole('button', { name: 'Print Contract' }));

    expect(await screen.findByText(/No printer found/)).toBeInTheDocument();
    expect(screen.getByText('Khata 1042')).toBeInTheDocument();
  });
});
