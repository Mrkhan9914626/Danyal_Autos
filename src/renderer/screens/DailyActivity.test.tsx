/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { DailyActivity } from './DailyActivity';

const day = {
  date: '2026-09-05',
  payments: [
    {
      paymentId: 1, paidAt: '2026-09-05T11:30:00.000Z', customerName: 'Ali Raza',
      khataNumber: '1042', receiptNo: 'R-0002', amount: 8500,
      kind: 'installment' as const, method: 'cash' as const,
    },
    {
      paymentId: 2, paidAt: '2026-09-05T16:45:00.000Z', customerName: 'New Buyer',
      khataNumber: '1050', receiptNo: 'R-0003', amount: 40000,
      kind: 'advance' as const, method: 'bank' as const,
    },
  ],
  total: 48500,
  advanceTotal: 40000,
  installmentTotal: 8500,
};

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('DailyActivity screen', () => {
  it('lists every payment taken that day', async () => {
    installMockApi({ dayActivity: vi.fn().mockResolvedValue(day) });
    render(<DailyActivity />);

    expect(await screen.findByText('R-0002')).toBeInTheDocument();
    expect(screen.getByText('R-0003')).toBeInTheDocument();
    expect(screen.getByText('Ali Raza')).toBeInTheDocument();
  });

  it('shows the day total and the split by kind', async () => {
    installMockApi({ dayActivity: vi.fn().mockResolvedValue(day) });
    render(<DailyActivity />);

    // The fixture has exactly one advance and one installment payment that
    // day, so each total legitimately equals its lone matching row's amount
    // too (summary figure + row figure both read "Rs 40,000" / "Rs 8,500").
    expect(await screen.findByText('Rs 48,500')).toBeInTheDocument();
    expect(screen.getAllByText('Rs 40,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Rs 8,500').length).toBeGreaterThan(0);
  });

  it('shows the time each payment was taken', async () => {
    installMockApi({ dayActivity: vi.fn().mockResolvedValue(day) });
    render(<DailyActivity />);

    // paidAt is a UTC instant; the screen renders it in the host's local
    // time (same convention as receiptTemplate.ts's formatWhen), so derive
    // the expected string the same way rather than assuming a UTC host.
    const expectedTime = new Date(day.payments[0]!.paidAt).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    });
    expect(await screen.findByText(expectedTime)).toBeInTheDocument();
  });

  it('reloads when a different day is chosen', async () => {
    const dayActivity = vi.fn().mockResolvedValue(day);
    installMockApi({ dayActivity });
    render(<DailyActivity />);
    await screen.findByText('R-0002');

    const picker = screen.getByLabelText('Date');
    await userEvent.clear(picker);
    await userEvent.type(picker, '2026-09-06');

    await waitFor(() => {
      expect(dayActivity).toHaveBeenLastCalledWith({ date: '2026-09-06' });
    });
  });

  it('says so on a day with no collections', async () => {
    installMockApi({
      dayActivity: vi.fn().mockResolvedValue({
        date: '2026-09-06', payments: [], total: 0, advanceTotal: 0, installmentTotal: 0,
      }),
    });
    render(<DailyActivity />);

    expect(await screen.findByText(/No payments were taken/)).toBeInTheDocument();
  });
});
