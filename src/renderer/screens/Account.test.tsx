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
      saleDate: '2026-08-05', dueDay: 5, chitReceived: false, notes: null, createdAt: '2026-08-05T10:00:00.000Z',
    },
    motorcycle: {
      id: 7, company: 'Honda', model: 'CD70', colour: 'Red',
      engineNo: 'ENG-1', chassisNo: 'CHS-1', costPrice: 150000, salePrice: 185000,
      stockStatus: 'sold', chitStatus: 'pending',
      acquiredOn: '2026-08-01', createdAt: '2026-08-01T10:00:00.000Z',
    },
    customer: {
      id: 11, name: 'Ali Raza', fatherName: 'Rehmat Khan', phone: '0300-1234567', address: null,
      cnic: '61101-1234567-1', cnicFrontPath: 'images/person-11.jpg',
      notes: null, createdAt: '2026-08-05T10:00:00.000Z',
    },
    guarantor: {
      id: 12, name: 'Guarantor Sahib', fatherName: null, phone: null, address: null,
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
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Khata 1042')).toBeInTheDocument();
    expect(screen.getByText('Ali Raza')).toBeInTheDocument();
  });

  it("shows each party's father name, and omits the line when there is none", async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Father Name: Rehmat Khan')).toBeInTheDocument();
    // The guarantor fixture has none, so the customer's is the only such line.
    expect(screen.queryAllByText(/^Father Name:/)).toHaveLength(1);
  });

  it('shows both company and customer chit status', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Company Chit: pending')).toBeInTheDocument();
    expect(screen.getByText('Customer Chit: Not Received')).toBeInTheDocument();
  });

  it('shows a received customer chit when flagged on the sale', async () => {
    const base = accountView();
    installMockApi({
      getAccount: vi
        .fn()
        .mockResolvedValue(accountView({ sale: { ...base.sale, chitReceived: true } })),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Customer Chit: Received')).toBeInTheDocument();
  });

  it('marks the customer chit received once the company chit is in hand', async () => {
    const base = accountView();
    const inHand = { ...base.motorcycle, chitStatus: 'received' };
    const receiveCustomerChit = vi.fn().mockResolvedValue(undefined);
    const getAccount = vi
      .fn()
      .mockResolvedValueOnce(accountView({ motorcycle: inHand }))
      .mockResolvedValue(
        accountView({ motorcycle: inHand, sale: { ...base.sale, chitReceived: true } }),
      );
    installMockApi({ getAccount, receiveCustomerChit });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Mark Chit Received' }));

    await waitFor(() => expect(receiveCustomerChit).toHaveBeenCalledWith({ saleId: 1 }));
    expect(await screen.findByText('Customer Chit: Received')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark Chit Received' })).not.toBeInTheDocument();
  });

  it('refuses to hand over a chit the company has not sent yet', async () => {
    const receiveCustomerChit = vi.fn();
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()), receiveCustomerChit });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Company Chit: pending');

    expect(await screen.findByRole('button', { name: 'Mark Chit Received' })).toBeDisabled();
    expect(screen.getByText('Waiting on the company chit for this motorcycle.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Mark Chit Received' }));
    expect(receiveCustomerChit).not.toHaveBeenCalled();
  });

  it('offers no chit button once the customer already has it', async () => {
    const base = accountView();
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(
        accountView({
          motorcycle: { ...base.motorcycle, chitStatus: 'received' },
          sale: { ...base.sale, chitReceived: true },
        }),
      ),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Customer Chit: Received');

    expect(screen.queryByRole('button', { name: 'Mark Chit Received' })).not.toBeInTheDocument();
    expect(
      screen.queryByText('Waiting on the company chit for this motorcycle.'),
    ).not.toBeInTheDocument();
  });

  it('shows the error when marking the chit is rejected', async () => {
    const base = accountView();
    installMockApi({
      getAccount: vi
        .fn()
        .mockResolvedValue(
          accountView({ motorcycle: { ...base.motorcycle, chitStatus: 'received' } }),
        ),
      receiveCustomerChit: vi.fn().mockRejectedValue(new Error('Sale 1 not found')),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Mark Chit Received' }));

    expect(await screen.findByText('Sale 1 not found')).toBeInTheDocument();
    expect(screen.getByText('Customer Chit: Not Received')).toBeInTheDocument();
  });

  it('shows the motorcycle and its guarantor', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText(/Honda CD70/)).toBeInTheDocument();
    expect(screen.getByText(/Engine No: ENG-1/)).toBeInTheDocument();
    expect(screen.getByText('Guarantor Sahib')).toBeInTheDocument();
  });

  it('labels the outstanding balance Baqaya Raqam', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Baqaya Raqam')).toBeInTheDocument();
    expect(screen.getByText('Rs 14,000')).toBeInTheDocument();
  });

  it('shows each installment with its derived status', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('Due')).toBeInTheDocument();
  });

  it('shows the shortfall on a partly paid installment', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Rs 5,500')).toBeInTheDocument();
  });

  it('lists the payment ledger including the advance', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('R-0001')).toBeInTheDocument();
    expect(screen.getByText('R-0002')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Advance' })).toBeInTheDocument();
  });

  it('flags a defaulter account', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView({ isDefaulter: true, missedCount: 2 })),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText(/Defaulter/)).toBeInTheDocument();
    expect(screen.getByText(/2 missed/)).toBeInTheDocument();
  });

  it('shows a completed account as settled', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(
        accountView({ isComplete: true, outstanding: 0, missedCount: 0 }),
      ),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Settled')).toBeInTheDocument();
  });

  it('shows unapplied credit when the customer has paid ahead', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView({ unappliedCredit: 7500 })),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText(/Credit in hand/)).toBeInTheDocument();
    expect(screen.getByText('Rs 7,500')).toBeInTheDocument();
  });

  it('never offers schedule editing, even on a Muddat sale', async () => {
    const view = accountView();
    view.sale.type = 'muddat';
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Khata 1042');

    // Scoped to the schedule panel: the screen heading has its own Edit, which
    // opens the customer's details and never touches the instalments.
    const schedule = screen.getByRole('heading', { name: 'Payment Schedule' }).closest('div')!;
    expect(within(schedule).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('shows a placeholder when a CNIC image is missing', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('No CNIC image')).toBeInTheDocument();
  });
});

describe('Account screen extensions and calls', () => {
  it('offers an extension on each unpaid installment', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Khata 1042');

    // Two installments, neither paid.
    expect(screen.getAllByRole('button', { name: 'Extend' })).toHaveLength(2);
  });

  it('offers no extension on a paid installment', async () => {
    const view = accountView();
    view.installments[0]!.status = 'paid';
    view.installments[0]!.allocated = 8500;
    view.installments[0]!.shortfall = 0;
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Khata 1042');

    expect(screen.getAllByRole('button', { name: 'Extend' })).toHaveLength(1);
  });

  it('grants an extension on the chosen installment', async () => {
    const grantExtension = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()), grantExtension });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getAllByRole('button', { name: 'Extend' })[1]!);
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
    view.installments[1]!.isExtended = true;
    view.installments[1]!.effectiveDueDate = '2026-11-20';
    installMockApi({ getAccount: vi.fn().mockResolvedValue(view) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText(/\(extended\)/)).toBeInTheDocument();
  });

  it('lists the call history', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      callHistory: vi.fn().mockResolvedValue([
        { id: 1, saleId: 1, calledOn: '2026-11-20', outcome: 'promised', notes: 'Friday' },
      ]),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Promised to pay')).toBeInTheDocument();
    expect(screen.getByText('Friday')).toBeInTheDocument();
  });

  it('says so when nobody has called yet', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      callHistory: vi.fn().mockResolvedValue([]),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText(/No collection calls logged/)).toBeInTheDocument();
  });

  it('shows the error when an extension is rejected', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      grantExtension: vi.fn().mockRejectedValue(new Error('An extension must move the due date later')),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getAllByRole('button', { name: 'Extend' })[0]!);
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
        saleId: 9, khataNumber: '0988', type: 'installment' as const,
        motorcycle: 'Honda CD70', saleDate: '2024-03-11', salePrice: 160000,
        // Settled but was chronically late before payoff -- latePaymentCount
        // stays nonzero so the "keeps showing it" test below is meaningful.
        outstanding: 0, isComplete: true, latePaymentCount: 5, extensionCount: 0,
      },
      {
        saleId: 12, khataNumber: 'C-0031', type: 'cash' as const,
        motorcycle: 'Suzuki GD110', saleDate: '2025-06-02', salePrice: 210000,
        outstanding: 0, isComplete: true, latePaymentCount: 0, extensionCount: 0,
      },
    ],
  };

  it("lists the customer's previous contracts", async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('0988')).toBeInTheDocument();
    expect(screen.getByText('2024-03-11')).toBeInTheDocument();
  });

  it('shows lifetime totals', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Rs 168,500')).toBeInTheDocument();
  });

  it('warns that this customer has defaulted before', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText(/has been a defaulter before/)).toBeInTheDocument();
  });

  it('shows late payments and extensions per contract', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('0988');

    // Two late, one extension on the current contract (khata 1042's history row).
    // Scoped to that row because the Payment Schedule table's own "#" column
    // coincidentally also renders a bare "2" for its second installment.
    const row = screen.getByText('1042').closest('tr')!;
    expect(within(row).getByText('2')).toBeInTheDocument();
    expect(within(row).getByText('1')).toBeInTheDocument();
  });

  it('keeps showing the late-payment count for a settled contract, not a reassuring dash', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('0988');

    // Khata 0988 is settled (isComplete: true) but had latePaymentCount: 5
    // while it was active -- the owner should still see that on record.
    const row = screen.getByText('0988').closest('tr')!;
    expect(within(row).getByText('5')).toBeInTheDocument();
  });

  it('leaves late and extensions blank on a cash sale, which can have neither', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('C-0031');

    const row = screen.getByText('C-0031').closest('tr')!;
    expect(within(row).getAllByText('—')).toHaveLength(2);
  });

  it('says so for a first-time customer', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      customerHistory: vi.fn().mockResolvedValue({
        ...history, contracts: [], totalPaid: 0, totalOutstanding: 0, everDefaulted: false,
      }),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText(/first purchase/)).toBeInTheDocument();
  });
});

describe('Account screen on a cash sale', () => {
  function cashAccountView() {
    return accountView({
      sale: {
        id: 1, khataNumber: 'C-0007', type: 'cash', motorcycleId: 7, customerId: 11,
        guarantorId: null, salePrice: 185000, advanceAmount: 185000, openingBaqaya: 0,
        saleDate: '2026-08-05', dueDay: null, chitReceived: true, notes: null,
        createdAt: '2026-08-05T10:00:00.000Z',
      },
      guarantor: null,
      payments: [
        {
          id: 1, saleId: 1, receiptNo: 'R-0001', amount: 185000,
          paidAt: '2026-08-05T10:00:00.000Z', kind: 'advance', method: 'cash', notes: null,
        },
      ],
      installments: [],
      totalAllocated: 185000,
      outstanding: 0,
      missedCount: 0,
      isComplete: true,
    });
  }

  it('heads the screen with the generated sale number, not a khata', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(cashAccountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Cash Sale C-0007')).toBeInTheDocument();
  });

  it('leaves out the guarantor, which a cash sale never has', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(cashAccountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Cash Sale C-0007');

    expect(screen.queryByText('Guarantor')).not.toBeInTheDocument();
    expect(screen.queryByText('None')).not.toBeInTheDocument();
  });

  it('leaves out the advance and the baqaya, which are always the whole price and nil', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(cashAccountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Cash Sale C-0007');

    expect(screen.queryByText('Advance')).not.toBeInTheDocument();
    expect(screen.queryByText('Baqaya Raqam')).not.toBeInTheDocument();
    expect(screen.getByText('Sale Price')).toBeInTheDocument();
  });

  it('reads as paid in full rather than settled', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(cashAccountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Paid in Full')).toBeInTheDocument();
  });

  it('calls the one payment a full payment, not an advance', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(cashAccountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Cash Sale C-0007');

    expect(screen.getByRole('cell', { name: 'Full Payment' })).toBeInTheDocument();
    expect(screen.queryByRole('cell', { name: 'Advance' })).not.toBeInTheDocument();
  });

  it('leaves the timing out of the payment history, with no due date to be late against', async () => {
    installMockApi({ getAccount: vi.fn().mockResolvedValue(cashAccountView()) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Cash Sale C-0007');

    expect(screen.queryByRole('columnheader', { name: 'Timing' })).not.toBeInTheDocument();
    expect(screen.queryByText('On Time')).not.toBeInTheDocument();
  });

  it('leaves out the collection calls, which a cash sale never has', async () => {
    const callHistory = vi.fn().mockResolvedValue([]);
    installMockApi({ getAccount: vi.fn().mockResolvedValue(cashAccountView()), callHistory });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Cash Sale C-0007');

    expect(screen.queryByText('Collection Calls')).not.toBeInTheDocument();
    expect(callHistory).not.toHaveBeenCalled();
  });

  it('leaves out the customer history, which weighs credit this sale never took', async () => {
    const customerHistory = vi.fn().mockResolvedValue({
      personId: 11, name: 'Ali Raza', contracts: [],
      totalPaid: 0, totalOutstanding: 0, everDefaulted: false,
    });
    installMockApi({ getAccount: vi.fn().mockResolvedValue(cashAccountView()), customerHistory });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Cash Sale C-0007');

    expect(screen.queryByText('Customer History')).not.toBeInTheDocument();
    expect(customerHistory).not.toHaveBeenCalled();
  });

  it('still shows a guarantor recorded against an older cash sale', async () => {
    const legacy = cashAccountView();
    legacy.guarantor = {
      id: 12, name: 'Guarantor Sahib', fatherName: null, phone: null, address: null,
      cnic: null, cnicFrontPath: null, notes: null, createdAt: '2026-08-05T10:00:00.000Z',
    };
    installMockApi({ getAccount: vi.fn().mockResolvedValue(legacy) });
    render(<Account saleId={1} onDeleted={vi.fn()} />);

    expect(await screen.findByText('Guarantor Sahib')).toBeInTheDocument();
  });
});

describe('Account screen contract printing', () => {
  it('prints the contract for this sale', async () => {
    const printContract = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getAccount: vi.fn().mockResolvedValue(accountView()), printContract });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getByRole('button', { name: 'Print Contract' }));

    await waitFor(() => expect(printContract).toHaveBeenCalledWith({ saleId: 1 }));
  });

  it('reports a printing failure without breaking the screen', async () => {
    installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      printContract: vi.fn().mockRejectedValue(new Error('No printer found')),
    });
    render(<Account saleId={1} onDeleted={vi.fn()} />);
    await screen.findByText('Khata 1042');

    await userEvent.click(screen.getByRole('button', { name: 'Print Contract' }));

    expect(await screen.findByText(/No printer found/)).toBeInTheDocument();
    expect(screen.getByText('Khata 1042')).toBeInTheDocument();
  });
});

describe('Account screen editing and deleting the people on it', () => {
  const settings = { dashboard_password: 'owner1' };

  const history = {
    personId: 11,
    name: 'Ali Raza',
    totalPaid: 168500,
    totalOutstanding: 14000,
    everDefaulted: false,
    contracts: [
      {
        saleId: 1, khataNumber: '1042', type: 'installment' as const,
        motorcycle: 'Honda CD70', saleDate: '2026-08-05', salePrice: 185000,
        outstanding: 14000, isComplete: false, latePaymentCount: 2, extensionCount: 1,
      },
    ],
  };

  function renderAccount(
    overrides: Parameters<typeof installMockApi>[0] = {},
    props: { onDeleted?: () => void } = {},
  ) {
    const api = installMockApi({
      getAccount: vi.fn().mockResolvedValue(accountView()),
      getSettings: vi.fn().mockResolvedValue(settings),
      ...overrides,
    });
    render(<Account saleId={1} onDeleted={vi.fn()} {...props} />);
    return api;
  }

  /** Click Edit or Delete, then get past the password panel with the right password. */
  async function unlock(user: ReturnType<typeof userEvent.setup>, button: string): Promise<void> {
    await user.click(await screen.findByRole('button', { name: button }));
    await user.type(await screen.findByLabelText('Password'), 'owner1');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
  }

  it('offers one Edit and one Delete, beside Print Contract', async () => {
    renderAccount();
    await screen.findByText('Khata 1042');

    const actions = screen.getByRole('button', { name: 'Print Contract' }).closest('div')!;
    expect(within(actions).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(within(actions).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('asks for the password before opening the edit form', async () => {
    const user = userEvent.setup();
    renderAccount();

    await user.click(await screen.findByRole('button', { name: 'Edit' }));

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(screen.queryByLabelText('Customer Name')).not.toBeInTheDocument();
  });

  it('rejects a wrong password and keeps the form shut', async () => {
    const user = userEvent.setup();
    renderAccount();

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.type(await screen.findByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('Incorrect password.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Customer Name')).not.toBeInTheDocument();
  });

  it('opens one form holding both the customer and the guarantor', async () => {
    const user = userEvent.setup();
    renderAccount();
    await unlock(user, 'Edit');

    expect(await screen.findByRole('heading', { name: 'Edit Details' })).toBeInTheDocument();
    expect(screen.getByLabelText('Customer Name')).toHaveValue('Ali Raza');
    expect(screen.getByLabelText('Customer Father Name')).toHaveValue('Rehmat Khan');
    expect(screen.getByLabelText('Customer Phone')).toHaveValue('0300-1234567');
    expect(screen.getByLabelText('Customer CNIC')).toHaveValue('61101-1234567-1');
    expect(screen.getByLabelText('Guarantor Name')).toHaveValue('Guarantor Sahib');
  });

  it('leaves the guarantor half out when the sale has none', async () => {
    const user = userEvent.setup();
    renderAccount({ getAccount: vi.fn().mockResolvedValue(accountView({ guarantor: null })) });
    await unlock(user, 'Edit');

    expect(await screen.findByLabelText('Customer Name')).toBeInTheDocument();
    expect(screen.queryByLabelText('Guarantor Name')).not.toBeInTheDocument();
  });

  it('does not offer to change the CNIC photo', async () => {
    const user = userEvent.setup();
    renderAccount();
    await unlock(user, 'Edit');

    await screen.findByLabelText('Customer Name');
    expect(screen.queryByText(/drag|paste|browse/i)).not.toBeInTheDocument();
  });

  it('saves the corrected customer together with the password', async () => {
    const user = userEvent.setup();
    const updatePerson = vi.fn().mockResolvedValue(undefined);
    renderAccount({ updatePerson });
    await unlock(user, 'Edit');

    const name = await screen.findByLabelText('Customer Name');
    await user.clear(name);
    await user.type(name, 'Ali Raza Khan');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(updatePerson).toHaveBeenCalledWith({
        personId: 11,
        password: 'owner1',
        name: 'Ali Raza Khan',
        fatherName: 'Rehmat Khan',
        phone: '0300-1234567',
        address: null,
        cnic: '61101-1234567-1',
        notes: null,
      });
    });
  });

  it('saves both people from the one Save when both were changed', async () => {
    const user = userEvent.setup();
    const updatePerson = vi.fn().mockResolvedValue(undefined);
    renderAccount({ updatePerson });
    await unlock(user, 'Edit');

    await user.type(await screen.findByLabelText('Customer Name'), ' Khan');
    await user.type(screen.getByLabelText('Guarantor Phone'), '0311-7654321');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(updatePerson).toHaveBeenCalledTimes(2));
    expect(updatePerson.mock.calls[0]![0]).toMatchObject({ personId: 11, name: 'Ali Raza Khan' });
    expect(updatePerson.mock.calls[1]![0]).toMatchObject({ personId: 12, phone: '0311-7654321' });
  });

  it('writes only the person actually edited', async () => {
    const user = userEvent.setup();
    const updatePerson = vi.fn().mockResolvedValue(undefined);
    renderAccount({ updatePerson });
    await unlock(user, 'Edit');

    await user.type(await screen.findByLabelText('Guarantor Phone'), '0311-7654321');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(updatePerson).toHaveBeenCalledTimes(1));
    expect(updatePerson.mock.calls[0]![0]!.personId).toBe(12);
  });

  it('writes nobody when Save is pressed with nothing changed', async () => {
    const user = userEvent.setup();
    const updatePerson = vi.fn().mockResolvedValue(undefined);
    renderAccount({ updatePerson });
    await unlock(user, 'Edit');

    await user.click(await screen.findByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(screen.queryByLabelText('Customer Name')).not.toBeInTheDocument());
    expect(updatePerson).not.toHaveBeenCalled();
  });

  it('sends a cleared field as null rather than an empty string', async () => {
    const user = userEvent.setup();
    const updatePerson = vi.fn().mockResolvedValue(undefined);
    renderAccount({ updatePerson });
    await unlock(user, 'Edit');

    await user.clear(await screen.findByLabelText('Customer Phone'));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(updatePerson.mock.calls[0]![0].phone).toBeNull();
    });
  });

  it('shows the corrected details on the account after saving', async () => {
    const user = userEvent.setup();
    const renamed = accountView();
    renamed.customer = { ...renamed.customer, name: 'Ali Raza Khan' };
    const getAccount = vi.fn()
      .mockResolvedValueOnce(accountView())
      .mockResolvedValue(renamed);
    renderAccount({ getAccount, updatePerson: vi.fn().mockResolvedValue(undefined) });
    await unlock(user, 'Edit');

    await user.type(await screen.findByLabelText('Customer Name'), ' Khan');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(await screen.findByText('Ali Raza Khan')).toBeInTheDocument();
  });

  it('refuses to save a blank customer name', async () => {
    const user = userEvent.setup();
    const updatePerson = vi.fn().mockResolvedValue(undefined);
    renderAccount({ updatePerson });
    await unlock(user, 'Edit');

    await user.clear(await screen.findByLabelText('Customer Name'));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(await screen.findByText('Customer name cannot be empty.')).toBeInTheDocument();
    expect(updatePerson).not.toHaveBeenCalled();
  });

  it('refuses to save a blank guarantor name, and saves neither', async () => {
    const user = userEvent.setup();
    const updatePerson = vi.fn().mockResolvedValue(undefined);
    renderAccount({ updatePerson });
    await unlock(user, 'Edit');

    await user.type(await screen.findByLabelText('Customer Name'), ' Khan');
    await user.clear(screen.getByLabelText('Guarantor Name'));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(await screen.findByText('Guarantor name cannot be empty.')).toBeInTheDocument();
    expect(updatePerson).not.toHaveBeenCalled();
  });

  it('shows the reason when the main process rejects the edit', async () => {
    const user = userEvent.setup();
    renderAccount({ updatePerson: vi.fn().mockRejectedValue(new Error('Incorrect password.')) });
    await unlock(user, 'Edit');

    await user.type(await screen.findByLabelText('Customer Name'), ' Khan');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(await screen.findByText('Incorrect password.')).toBeInTheDocument();
  });

  it('closes the edit form on Cancel without saving', async () => {
    const user = userEvent.setup();
    const updatePerson = vi.fn().mockResolvedValue(undefined);
    renderAccount({ updatePerson });
    await unlock(user, 'Edit');

    await user.type(await screen.findByLabelText('Customer Name'), ' Khan');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByLabelText('Customer Name')).not.toBeInTheDocument());
    expect(updatePerson).not.toHaveBeenCalled();
  });

  it('asks for the password and a confirmation before deleting', async () => {
    const user = userEvent.setup();
    const deletePerson = vi.fn().mockResolvedValue(undefined);
    renderAccount({ deletePerson });
    await unlock(user, 'Delete');

    expect(await screen.findByText(/permanently delete Ali Raza/i)).toBeInTheDocument();
    expect(deletePerson).not.toHaveBeenCalled();
  });

  it('deletes the customer, not the guarantor, once confirmed', async () => {
    const user = userEvent.setup();
    const deletePerson = vi.fn().mockResolvedValue(undefined);
    const onDeleted = vi.fn();
    renderAccount({ deletePerson }, { onDeleted });
    await unlock(user, 'Delete');

    await user.click(await screen.findByRole('button', { name: 'Delete Permanently' }));

    await waitFor(() => {
      expect(deletePerson).toHaveBeenCalledWith({ personId: 11, password: 'owner1' });
    });
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
  });

  it('spells out the contracts and money that go with the customer', async () => {
    const user = userEvent.setup();
    renderAccount({ customerHistory: vi.fn().mockResolvedValue(history) });
    await unlock(user, 'Delete');

    const warning = await screen.findByText(/Also erased/);
    expect(warning).toHaveTextContent('1 contract');
    expect(warning).toHaveTextContent('168,500');
    expect(warning).toHaveTextContent('goes back to available stock');
  });

  it('warns in the plural when several contracts go', async () => {
    const user = userEvent.setup();
    renderAccount({
      customerHistory: vi.fn().mockResolvedValue({
        ...history,
        contracts: [history.contracts[0]!, { ...history.contracts[0]!, saleId: 2 }],
      }),
    });
    await unlock(user, 'Delete');

    expect(await screen.findByText(/Also erased: 2 contracts/)).toBeInTheDocument();
  });

  it('leaves out the erasure warning when the customer has no contracts', async () => {
    const user = userEvent.setup();
    renderAccount();
    await unlock(user, 'Delete');

    await screen.findByText(/permanently delete Ali Raza/i);
    expect(screen.queryByText(/Also erased/)).not.toBeInTheDocument();
  });

  it('spells out the erasure on a cash sale too, which loads no history of its own', async () => {
    const user = userEvent.setup();
    const customerHistory = vi.fn().mockResolvedValue(history);
    const cash = accountView();
    cash.sale = { ...cash.sale, type: 'cash' };
    renderAccount({ getAccount: vi.fn().mockResolvedValue(cash), customerHistory });
    await unlock(user, 'Delete');

    expect(await screen.findByText(/Also erased: 1 contract/)).toBeInTheDocument();
  });

  it('will not delete while it still cannot say what would be erased', async () => {
    const user = userEvent.setup();
    const deletePerson = vi.fn().mockResolvedValue(undefined);
    renderAccount({
      deletePerson,
      customerHistory: vi.fn().mockRejectedValue(new Error('Database is locked.')),
    });
    await unlock(user, 'Delete');

    expect(await screen.findByText(/Could not check what this delete would take/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Permanently' })).not.toBeInTheDocument();
    expect(deletePerson).not.toHaveBeenCalled();
  });

  it('shows the reason when the main process refuses the delete', async () => {
    const user = userEvent.setup();
    const onDeleted = vi.fn();
    renderAccount(
      { deletePerson: vi.fn().mockRejectedValue(new Error('Incorrect password.')) },
      { onDeleted },
    );
    await unlock(user, 'Delete');

    await user.click(await screen.findByRole('button', { name: 'Delete Permanently' }));

    expect(await screen.findByText('Incorrect password.')).toBeInTheDocument();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('refuses to edit at all until an owner password exists', async () => {
    const user = userEvent.setup();
    const updatePerson = vi.fn().mockResolvedValue(undefined);
    renderAccount({
      updatePerson,
      getSettings: vi.fn().mockResolvedValue({ dashboard_password: '' }),
    });

    await user.click(await screen.findByRole('button', { name: 'Edit' }));

    expect(await screen.findByText(/Set an owner password on the Dashboard/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Customer Name')).not.toBeInTheDocument();
    expect(updatePerson).not.toHaveBeenCalled();
  });

  it('refuses to delete at all until an owner password exists', async () => {
    const user = userEvent.setup();
    const deletePerson = vi.fn().mockResolvedValue(undefined);
    renderAccount({
      deletePerson,
      getSettings: vi.fn().mockResolvedValue({ dashboard_password: '' }),
    });

    await user.click(await screen.findByRole('button', { name: 'Delete' }));

    expect(await screen.findByText(/Set an owner password on the Dashboard/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Permanently' })).not.toBeInTheDocument();
    expect(deletePerson).not.toHaveBeenCalled();
  });

  it('asks for the password before deleting, never opening straight up', async () => {
    const user = userEvent.setup();
    renderAccount();

    await user.click(await screen.findByRole('button', { name: 'Delete' }));

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Permanently' })).not.toBeInTheDocument();
  });
});
