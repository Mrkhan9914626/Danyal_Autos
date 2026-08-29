/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { CollectionsChart } from './CollectionsChart';

function todayIso(): string {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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

/**
 * Switching modes refetches, but the bars already on screen belong to the old
 * mode until the new ones arrive. Labelling a `YYYY-MM-DD` bar as a year bar
 * (or the reverse) used to throw mid-render and blank the whole window.
 */
describe('CollectionsChart mode switching with bars on screen', () => {
  function barsFor(mode: string): Array<{ key: string; value: number }> {
    if (mode === 'year') {
      return Array.from({ length: 12 }, (_, i) => ({
        key: `${todayIso().slice(0, 4)}-${String(i + 1).padStart(2, '0')}`,
        value: (i + 1) * 100,
      }));
    }
    return [
      { key: `${monthKey()}-01`, value: 1000 },
      { key: `${monthKey()}-02`, value: 2000 },
    ];
  }

  function mockByMode() {
    return vi.fn(({ mode }: { mode: string }) => Promise.resolve({ bars: barsFor(mode) }));
  }

  it('switches Month → Year without crashing', async () => {
    installMockApi({ getCollectionsChart: mockByMode() });
    const { container } = render(<CollectionsChart />);
    await waitFor(() => expect(container.querySelectorAll('.chart-col')).toHaveLength(2));

    await userEvent.click(screen.getByRole('button', { name: 'Year' }));

    await waitFor(() => expect(container.querySelectorAll('.chart-col')).toHaveLength(12));
    expect(screen.getByText('Jan')).toBeInTheDocument();
  });

  it('switches Year → Month without crashing', async () => {
    installMockApi({ getCollectionsChart: mockByMode() });
    const { container } = render(<CollectionsChart />);
    await waitFor(() => expect(container.querySelectorAll('.chart-col')).toHaveLength(2));
    await userEvent.click(screen.getByRole('button', { name: 'Year' }));
    await waitFor(() => expect(container.querySelectorAll('.chart-col')).toHaveLength(12));

    await userEvent.click(screen.getByRole('button', { name: 'Month' }));

    await waitFor(() => expect(container.querySelectorAll('.chart-col')).toHaveLength(2));
  });

  it('keeps the old bars labelled by their own mode while the new ones load', async () => {
    let release = (): void => {};
    const getCollectionsChart = vi.fn(({ mode }: { mode: string }) => {
      if (mode !== 'year') return Promise.resolve({ bars: barsFor(mode) });
      return new Promise<{ bars: Array<{ key: string; value: number }> }>((resolve) => {
        release = () => resolve({ bars: barsFor('year') });
      });
    });
    installMockApi({ getCollectionsChart });
    const { container } = render(<CollectionsChart />);
    await waitFor(() => expect(container.querySelectorAll('.chart-col')).toHaveLength(2));

    await userEvent.click(screen.getByRole('button', { name: 'Year' }));

    // Still the two month columns, still day-of-month labels — not "Jan"/"Feb".
    expect(container.querySelectorAll('.chart-col')).toHaveLength(2);
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.queryByText('Jan')).not.toBeInTheDocument();

    release();
    await waitFor(() => expect(container.querySelectorAll('.chart-col')).toHaveLength(12));
  });
});
