/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { CompletedSales } from './CompletedSales';

const completed = [
  {
    saleId: 1, khataNumber: '1042', type: 'installment' as const,
    customerName: 'Ali Raza', motorcycle: 'Honda CD70', engineNo: 'ENG-1',
    chitStatus: 'pending' as const, salePrice: 185000, settledOn: '2026-11-26',
  },
  {
    saleId: 2, khataNumber: '1099', type: 'cash' as const,
    customerName: 'Cash Buyer', motorcycle: 'Honda CD70', engineNo: 'ENG-2',
    chitStatus: 'received' as const, salePrice: 185000, settledOn: '2026-08-06',
  },
];

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('CompletedSales screen', () => {
  it('lists finished contracts', async () => {
    installMockApi({ completedSales: vi.fn().mockResolvedValue(completed) });
    render(<CompletedSales onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('1042')).toBeInTheDocument();
    expect(screen.getByText('1099')).toBeInTheDocument();
  });

  it('names the sale type in the showroom vocabulary', async () => {
    installMockApi({
      completedSales: vi.fn().mockResolvedValue([
        { ...completed[0], type: 'muddat' as const },
      ]),
    });
    render(<CompletedSales onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Muddat Plan')).toBeInTheDocument();
  });

  it('carries the chit status through', async () => {
    installMockApi({ completedSales: vi.fn().mockResolvedValue(completed) });
    render(<CompletedSales onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('Pending')).toBeInTheDocument();
    expect(screen.getByText('Received')).toBeInTheDocument();
  });

  it('shows when each account settled', async () => {
    installMockApi({ completedSales: vi.fn().mockResolvedValue(completed) });
    render(<CompletedSales onOpenAccount={vi.fn()} />);

    expect(await screen.findByText('2026-11-26')).toBeInTheDocument();
  });

  it('opens a completed account', async () => {
    const onOpenAccount = vi.fn();
    installMockApi({ completedSales: vi.fn().mockResolvedValue(completed) });
    render(<CompletedSales onOpenAccount={onOpenAccount} />);

    await userEvent.click((await screen.findAllByRole('button', { name: 'Open' }))[0]!);
    expect(onOpenAccount).toHaveBeenCalledWith(1);
  });

  it('says so when nothing has completed yet', async () => {
    installMockApi({ completedSales: vi.fn().mockResolvedValue([]) });
    render(<CompletedSales onOpenAccount={vi.fn()} />);

    expect(await screen.findByText(/No completed sales yet/)).toBeInTheDocument();
  });
});
