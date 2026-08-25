/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { installMockApi } from '../testing/mockApi';
import { Dashboard } from './Dashboard';

const view = {
  expectedProfit: 70000,
  capitalTiedUp: 132500,
  activeSaleCount: 2,
  today: { total: 65000, advance: 60000, installment: 5000 },
  month: { total: 82000, advance: 60000, installment: 22000 },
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

  it('renders the Collections chart panel', async () => {
    installMockApi({ getDashboard: vi.fn().mockResolvedValue(view) });
    render(<Dashboard />);

    expect(await screen.findByText('Collections')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Month' })).toBeInTheDocument();
  });
});
