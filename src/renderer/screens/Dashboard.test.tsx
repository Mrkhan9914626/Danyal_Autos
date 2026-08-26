/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

describe('Dashboard password protection', () => {
  it('shows a lock screen instead of the figures when a password is set', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue({ dashboard_password: 'secret' }),
      getDashboard: vi.fn().mockResolvedValue(view),
    });
    render(<Dashboard />);

    expect(await screen.findByText('Dashboard Locked')).toBeInTheDocument();
    expect(screen.queryByText('Expected Profit')).not.toBeInTheDocument();
  });

  it('unlocks with the correct password', async () => {
    const user = userEvent.setup();
    installMockApi({
      getSettings: vi.fn().mockResolvedValue({ dashboard_password: 'secret' }),
      getDashboard: vi.fn().mockResolvedValue(view),
    });
    render(<Dashboard />);

    await user.type(await screen.findByLabelText('Password'), 'secret');
    await user.click(screen.getByRole('button', { name: 'Unlock' }));

    expect(await screen.findByText('Expected Profit')).toBeInTheDocument();
  });

  it('rejects the wrong password and keeps the figures hidden', async () => {
    const user = userEvent.setup();
    installMockApi({
      getSettings: vi.fn().mockResolvedValue({ dashboard_password: 'secret' }),
      getDashboard: vi.fn().mockResolvedValue(view),
    });
    render(<Dashboard />);

    await user.type(await screen.findByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Unlock' }));

    expect(await screen.findByText('Incorrect password.')).toBeInTheDocument();
    expect(screen.queryByText('Expected Profit')).not.toBeInTheDocument();
  });

  it('lets the owner set a password from the dashboard itself', async () => {
    const user = userEvent.setup();
    const setSetting = vi.fn().mockResolvedValue(undefined);
    installMockApi({
      getSettings: vi.fn().mockResolvedValue({}),
      getDashboard: vi.fn().mockResolvedValue(view),
      setSetting,
    });
    render(<Dashboard />);

    await user.click(await screen.findByRole('button', { name: 'Set Password' }));
    await user.type(screen.getByLabelText('New Password'), 'owner1');
    await user.type(screen.getByLabelText('Confirm Password'), 'owner1');
    await user.click(screen.getByRole('button', { name: 'Save Password' }));

    expect(setSetting).toHaveBeenCalledWith({ key: 'dashboard_password', value: 'owner1' });
    expect(await screen.findByText('Expected Profit')).toBeInTheDocument();
  });

  it('rejects a password change when the confirmation does not match', async () => {
    const user = userEvent.setup();
    installMockApi({
      getSettings: vi.fn().mockResolvedValue({}),
      getDashboard: vi.fn().mockResolvedValue(view),
    });
    render(<Dashboard />);

    await user.click(await screen.findByRole('button', { name: 'Set Password' }));
    await user.type(screen.getByLabelText('New Password'), 'owner1');
    await user.type(screen.getByLabelText('Confirm Password'), 'owner2');
    await user.click(screen.getByRole('button', { name: 'Save Password' }));

    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
  });

  it('locks again when Lock is clicked', async () => {
    const user = userEvent.setup();
    installMockApi({
      getSettings: vi.fn().mockResolvedValue({ dashboard_password: 'secret' }),
      getDashboard: vi.fn().mockResolvedValue(view),
    });
    render(<Dashboard />);

    await user.type(await screen.findByLabelText('Password'), 'secret');
    await user.click(screen.getByRole('button', { name: 'Unlock' }));
    await screen.findByText('Expected Profit');

    await user.click(screen.getByRole('button', { name: 'Lock' }));

    expect(await screen.findByText('Dashboard Locked')).toBeInTheDocument();
  });
});
