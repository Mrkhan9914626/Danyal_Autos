/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { Dashboard } from './Dashboard';

const view = {
  expectedProfit: 70000,
  capitalTiedUp: 132500,
  activeSaleCount: 2,
  today: { total: 65000, advance: 60000, installment: 5000 },
  month: { total: 82000, advance: 60000, installment: 22000 },
  dailyBreakdown: [
    { date: '2026-09-01', total: 0 },
    { date: '2026-09-05', total: 8500 },
    { date: '2026-09-15', total: 65000 },
  ],
  history: [
    { month: '2026-07', total: 0, advance: 0, installment: 0 },
    { month: '2026-08', total: 40000, advance: 40000, installment: 0 },
    { month: '2026-09', total: 82000, advance: 60000, installment: 22000 },
  ],
};

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Dashboard screen', () => {
  it('shows expected profit and capital tied up', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect(await screen.findByText('Rs 70,000')).toBeInTheDocument();
    expect(screen.getByText('Rs 132,500')).toBeInTheDocument();
  });

  it('names capital tied up in the terms the owner uses', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect(await screen.findByText('Capital Tied Up')).toBeInTheDocument();
    expect(screen.getByText('Expected Profit')).toBeInTheDocument();
  });

  it('counts the active sales behind those figures', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect(await screen.findByText(/across 2 active sales/)).toBeInTheDocument();
  });

  it("shows today's total split by kind", async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect((await screen.findAllByText('Rs 65,000')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Rs 60,000').length).toBeGreaterThan(0);
    expect(screen.getByText('Rs 5,000')).toBeInTheDocument();
  });

  it('shows the month total', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect((await screen.findAllByText('Rs 82,000')).length).toBeGreaterThan(0);
  });

  it('draws a bar for each day of the month', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    const { container } = render(<Dashboard />);
    await screen.findByText('Rs 70,000');

    expect(container.querySelectorAll('.bar-row')).toHaveLength(
      view.dailyBreakdown.length + view.history.length,
    );
  });

  it('sizes the biggest day at full width', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    const { container } = render(<Dashboard />);
    await screen.findByText('Rs 70,000');

    const fills = Array.from(container.querySelectorAll('.bar-fill')) as HTMLElement[];
    expect(fills.some((el) => el.style.width === '100%')).toBe(true);
  });

  it('draws a zero-width bar for an empty day rather than omitting it', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    const { container } = render(<Dashboard />);
    await screen.findByText('Rs 70,000');

    const fills = Array.from(container.querySelectorAll('.bar-fill')) as HTMLElement[];
    expect(fills.some((el) => el.style.width === '0%')).toBe(true);
  });

  it('lists monthly history', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect(await screen.findByText('2026-08')).toBeInTheDocument();
    expect(screen.getByText('2026-09')).toBeInTheDocument();
  });

  it('lets the owner change the history length', async () => {
    const getDashboard = vi.fn().mockResolvedValue(view);
    installMockApi({ getDashboard });
    render(<Dashboard />);
    await screen.findByText('Rs 70,000');

    await userEvent.selectOptions(screen.getByLabelText('History'), '24');

    await waitFor(() => {
      expect(getDashboard).toHaveBeenLastCalledWith({ historyMonths: 24 });
    });
  });

  it('copes with an all-zero month without dividing by zero', async () => {
    installMockApi({
      getDashboard: vi.fn().mockResolvedValue({
        ...view,
        dailyBreakdown: [{ date: '2026-09-01', total: 0 }],
        history: [{ month: '2026-09', total: 0, advance: 0, installment: 0 }],
      }),
    });
    const { container } = render(<Dashboard />);
    await screen.findByText('Rs 70,000');

    const fills = Array.from(container.querySelectorAll('.bar-fill')) as HTMLElement[];
    expect(fills.every((el) => el.style.width === '0%')).toBe(true);
  });
});
