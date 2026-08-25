/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { CollectionsChart } from './CollectionsChart';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function monthKey(): string {
  return todayIso().slice(0, 7);
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('CollectionsChart', () => {
  it('defaults to Month mode, fetching with today as the anchor', async () => {
    const getCollectionsChart = vi.fn().mockResolvedValue({ bars: [] });
    installMockApi({ getCollectionsChart });
    render(<CollectionsChart />);

    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenCalledWith({ mode: 'month', anchor: todayIso() }),
    );
  });

  it('draws one column per returned bar', async () => {
    const bars = [
      { key: `${monthKey()}-01`, value: 0 },
      { key: `${monthKey()}-02`, value: 500 },
      { key: todayIso(), value: 7800 },
    ];
    installMockApi({ getCollectionsChart: vi.fn().mockResolvedValue({ bars }) });
    const { container } = render(<CollectionsChart />);

    await waitFor(() => expect(container.querySelectorAll('.chart-col')).toHaveLength(3));
  });

  it("highlights today's bar", async () => {
    const bars = [
      { key: `${monthKey()}-01`, value: 0 },
      { key: todayIso(), value: 7800 },
    ];
    installMockApi({ getCollectionsChart: vi.fn().mockResolvedValue({ bars }) });
    const { container } = render(<CollectionsChart />);

    await waitFor(() => expect(container.querySelectorAll('.chart-col-highlight')).toHaveLength(1));
  });

  it('switches to Week mode and refetches', async () => {
    const getCollectionsChart = vi.fn().mockResolvedValue({ bars: [] });
    installMockApi({ getCollectionsChart });
    render(<CollectionsChart />);
    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenCalledWith({ mode: 'month', anchor: todayIso() }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Week' }));

    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenLastCalledWith({ mode: 'week', anchor: todayIso() }),
    );
  });

  it('switches to Year mode and refetches', async () => {
    const getCollectionsChart = vi.fn().mockResolvedValue({ bars: [] });
    installMockApi({ getCollectionsChart });
    render(<CollectionsChart />);
    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenCalledWith({ mode: 'month', anchor: todayIso() }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Year' }));

    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenLastCalledWith({ mode: 'year', anchor: todayIso() }),
    );
  });

  it('disables Next and hides Today on the current period', async () => {
    installMockApi({ getCollectionsChart: vi.fn().mockResolvedValue({ bars: [] }) });
    render(<CollectionsChart />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Next period' })).toBeDisabled());
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();
  });

  it('stepping back with Previous enables Next and shows Today', async () => {
    const getCollectionsChart = vi.fn().mockResolvedValue({ bars: [] });
    installMockApi({ getCollectionsChart });
    render(<CollectionsChart />);
    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenCalledWith({ mode: 'month', anchor: todayIso() }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Previous period' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Next period' })).not.toBeDisabled());
    expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument();
  });

  it('clicking Today jumps back to the current period', async () => {
    const getCollectionsChart = vi.fn().mockResolvedValue({ bars: [] });
    installMockApi({ getCollectionsChart });
    render(<CollectionsChart />);
    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenCalledWith({ mode: 'month', anchor: todayIso() }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Previous period' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Today' }));

    await waitFor(() =>
      expect(getCollectionsChart).toHaveBeenLastCalledWith({ mode: 'month', anchor: todayIso() }),
    );
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();
  });

  it('totals the visible bars in the header', async () => {
    const bars = [
      { key: `${monthKey()}-01`, value: 3000 },
      { key: `${monthKey()}-02`, value: 4500 },
    ];
    installMockApi({ getCollectionsChart: vi.fn().mockResolvedValue({ bars }) });
    render(<CollectionsChart />);

    expect(await screen.findByText('Rs 7,500')).toBeInTheDocument();
  });

  it('copes with an all-zero period without dividing by zero', async () => {
    const bars = [
      { key: `${monthKey()}-01`, value: 0 },
      { key: `${monthKey()}-02`, value: 0 },
    ];
    installMockApi({ getCollectionsChart: vi.fn().mockResolvedValue({ bars }) });
    const { container } = render(<CollectionsChart />);

    await waitFor(() => expect(container.querySelectorAll('.chart-col')).toHaveLength(2));
    const chartBars = Array.from(container.querySelectorAll('.chart-bar')) as HTMLElement[];
    expect(chartBars.every((el) => el.style.height === '0%')).toBe(true);
  });
});
