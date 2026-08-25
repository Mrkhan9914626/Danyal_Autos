/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { CustomerProfile } from './CustomerProfile';

const person = {
  id: 11, name: 'Ali Raza', phone: '0300-1234567', address: 'Model Town, Lahore',
  cnic: '61101-1234567-1', cnicFrontPath: 'images/person-11.jpg', notes: null,
  createdAt: '2026-08-05T10:00:00.000Z',
};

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

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('CustomerProfile screen', () => {
  it("shows the person's name, CNIC, phone and address", async () => {
    installMockApi({
      getPerson: vi.fn().mockResolvedValue(person),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<CustomerProfile personId={11} onOpenAccount={vi.fn()} />);

    expect(await screen.findByRole('heading', { name: 'Ali Raza' })).toBeInTheDocument();
    expect(screen.getByText('61101-1234567-1')).toBeInTheDocument();
    expect(screen.getByText('0300-1234567')).toBeInTheDocument();
    expect(screen.getByText('Model Town, Lahore')).toBeInTheDocument();
  });

  it('flags a missing CNIC image', async () => {
    installMockApi({
      getPerson: vi.fn().mockResolvedValue({ ...person, cnicFrontPath: null }),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<CustomerProfile personId={11} onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('No CNIC image on file.')).toBeInTheDocument();
  });

  it("lists the customer's contracts with lifetime totals", async () => {
    installMockApi({
      getPerson: vi.fn().mockResolvedValue(person),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<CustomerProfile personId={11} onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('1042')).toBeInTheDocument();
    expect(screen.getByText('Rs 168,500')).toBeInTheDocument();
    expect(screen.getByText('Rs 14,000')).toBeInTheDocument();
  });

  it('opens the account for a contract when its row is opened', async () => {
    const onOpenAccount = vi.fn();
    installMockApi({
      getPerson: vi.fn().mockResolvedValue(person),
      customerHistory: vi.fn().mockResolvedValue(history),
    });
    render(<CustomerProfile personId={11} onOpenAccount={onOpenAccount} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Open' }));

    expect(onOpenAccount).toHaveBeenCalledWith(1);
  });

  it('says so when this person has no purchases of their own', async () => {
    installMockApi({
      getPerson: vi.fn().mockResolvedValue(person),
      customerHistory: vi.fn().mockResolvedValue({ ...history, contracts: [] }),
    });
    render(<CustomerProfile personId={11} onOpenAccount={vi.fn()} />);

    expect(await screen.findByText(/no purchases of their own yet/)).toBeInTheDocument();
  });

  it('warns when the customer has defaulted before', async () => {
    installMockApi({
      getPerson: vi.fn().mockResolvedValue(person),
      customerHistory: vi.fn().mockResolvedValue({ ...history, everDefaulted: true }),
    });
    render(<CustomerProfile personId={11} onOpenAccount={vi.fn()} />);

    expect(await screen.findByText(/has been a defaulter before/)).toBeInTheDocument();
  });

  it('reloads when switching to a different customer', async () => {
    const getPerson = vi.fn()
      .mockResolvedValueOnce(person)
      .mockResolvedValueOnce({ ...person, id: 12, name: 'Bilal Khan' });
    installMockApi({ getPerson, customerHistory: vi.fn().mockResolvedValue(history) });

    const { rerender } = render(<CustomerProfile personId={11} onOpenAccount={vi.fn()} />);
    expect(await screen.findByRole('heading', { name: 'Ali Raza' })).toBeInTheDocument();

    rerender(<CustomerProfile personId={12} onOpenAccount={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bilal Khan' })).toBeInTheDocument();
    });
  });
});
