/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { Search } from './Search';

const results = [
  { entity: 'person' as const, entityId: 11, saleId: null, label: 'Ali Raza' },
  { entity: 'sale' as const, entityId: 1, saleId: 1, label: 'Khata 1042 — Ali Raza' },
  { entity: 'motorcycle' as const, entityId: 7, saleId: null, label: 'Honda CD70 — ENG-1' },
];

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Search screen', () => {
  it('searches as the user types', async () => {
    const search = vi.fn().mockResolvedValue(results);
    installMockApi({ search });
    render(<Search onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');

    await waitFor(() => expect(search).toHaveBeenCalledWith({ query: 'Ali' }));
  });

  it('shows people, sales and motorcycles together', async () => {
    installMockApi({ search: vi.fn().mockResolvedValue(results) });
    render(<Search onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');

    expect(await screen.findByText('Ali Raza')).toBeInTheDocument();
    expect(screen.getByText('Khata 1042 — Ali Raza')).toBeInTheDocument();
    expect(screen.getByText('Honda CD70 — ENG-1')).toBeInTheDocument();
  });

  it('labels what kind of record each hit is', async () => {
    installMockApi({ search: vi.fn().mockResolvedValue(results) });
    render(<Search onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');

    expect(await screen.findByText('Customer')).toBeInTheDocument();
    expect(screen.getByText('Sale')).toBeInTheDocument();
    expect(screen.getByText('Motorcycle')).toBeInTheDocument();
  });

  it('opens the account for a hit that has one', async () => {
    const onOpenAccount = vi.fn();
    installMockApi({ search: vi.fn().mockResolvedValue(results) });
    render(<Search onOpenAccount={onOpenAccount} />);

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));

    expect(onOpenAccount).toHaveBeenCalledWith(1);
  });

  it('searches nothing for a blank box', async () => {
    const search = vi.fn().mockResolvedValue([]);
    installMockApi({ search });
    render(<Search onOpenAccount={vi.fn()} />);

    expect(search).not.toHaveBeenCalled();
  });

  it('says so when nothing matches', async () => {
    installMockApi({ search: vi.fn().mockResolvedValue([]) });
    render(<Search onOpenAccount={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'zzzz');

    expect(await screen.findByText(/Nothing found/)).toBeInTheDocument();
  });
});
