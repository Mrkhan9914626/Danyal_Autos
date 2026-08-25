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

const customers = [
  { id: 11, name: 'Ali Raza', phone: '0300-1234567', address: null, cnic: '61101-1234567-1', cnicFrontPath: null, notes: null, createdAt: '2026-08-05T10:00:00.000Z' },
  { id: 12, name: 'Bilal Khan', phone: null, address: null, cnic: null, cnicFrontPath: null, notes: null, createdAt: '2026-08-05T10:00:00.000Z' },
];

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Search screen', () => {
  it('searches as the user types', async () => {
    const search = vi.fn().mockResolvedValue(results);
    installMockApi({ search });
    render(<Search onOpenAccount={vi.fn()} onOpenCustomer={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');

    await waitFor(() => expect(search).toHaveBeenCalledWith({ query: 'Ali' }));
  });

  it('shows people, sales and motorcycles together', async () => {
    installMockApi({ search: vi.fn().mockResolvedValue(results) });
    render(<Search onOpenAccount={vi.fn()} onOpenCustomer={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');

    expect(await screen.findByText('Ali Raza')).toBeInTheDocument();
    expect(screen.getByText('Khata 1042 — Ali Raza')).toBeInTheDocument();
    expect(screen.getByText('Honda CD70 — ENG-1')).toBeInTheDocument();
  });

  it('labels what kind of record each hit is', async () => {
    installMockApi({ search: vi.fn().mockResolvedValue(results) });
    render(<Search onOpenAccount={vi.fn()} onOpenCustomer={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');

    expect(await screen.findByText('Customer')).toBeInTheDocument();
    expect(screen.getByText('Sale')).toBeInTheDocument();
    expect(screen.getByText('Motorcycle')).toBeInTheDocument();
  });

  it('opens the account for a hit that has one', async () => {
    const onOpenAccount = vi.fn();
    installMockApi({ search: vi.fn().mockResolvedValue(results) });
    render(<Search onOpenAccount={onOpenAccount} onOpenCustomer={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');
    await userEvent.click(await screen.findByText('Khata 1042 — Ali Raza'));

    expect(onOpenAccount).toHaveBeenCalledWith(1);
  });

  it('searches nothing for a blank box', async () => {
    const search = vi.fn().mockResolvedValue([]);
    installMockApi({ search });
    render(<Search onOpenAccount={vi.fn()} onOpenCustomer={vi.fn()} />);

    expect(search).not.toHaveBeenCalled();
  });

  it('says so when nothing matches', async () => {
    installMockApi({ search: vi.fn().mockResolvedValue([]) });
    render(<Search onOpenAccount={vi.fn()} onOpenCustomer={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Search'), 'zzzz');

    expect(await screen.findByText(/Nothing found/)).toBeInTheDocument();
  });
});

describe('Search screen customer directory', () => {
  it('lists every customer below the search bar', async () => {
    installMockApi({ listPeople: vi.fn().mockResolvedValue(customers) });
    render(<Search onOpenAccount={vi.fn()} onOpenCustomer={vi.fn()} />);

    expect(await screen.findByText('Ali Raza')).toBeInTheDocument();
    expect(screen.getByText('Bilal Khan')).toBeInTheDocument();
  });

  it('shows a customer\'s CNIC and phone as a hint', async () => {
    installMockApi({ listPeople: vi.fn().mockResolvedValue(customers) });
    render(<Search onOpenAccount={vi.fn()} onOpenCustomer={vi.fn()} />);

    expect(await screen.findByText('61101-1234567-1 — 0300-1234567')).toBeInTheDocument();
  });

  it('opens a customer\'s record when clicked', async () => {
    const onOpenCustomer = vi.fn();
    installMockApi({ listPeople: vi.fn().mockResolvedValue(customers) });
    render(<Search onOpenAccount={vi.fn()} onOpenCustomer={onOpenCustomer} />);

    await userEvent.click(await screen.findByText('Bilal Khan'));

    expect(onOpenCustomer).toHaveBeenCalledWith(12);
  });

  it('says so when there are no customers yet', async () => {
    installMockApi({ listPeople: vi.fn().mockResolvedValue([]) });
    render(<Search onOpenAccount={vi.fn()} onOpenCustomer={vi.fn()} />);

    expect(await screen.findByText('No customers yet.')).toBeInTheDocument();
  });

  it('leaves the search bar and its results untouched by the directory', async () => {
    installMockApi({
      search: vi.fn().mockResolvedValue(results),
      listPeople: vi.fn().mockResolvedValue(customers),
    });
    render(<Search onOpenAccount={vi.fn()} onOpenCustomer={vi.fn()} />);

    expect(await screen.findByText('Bilal Khan')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search'), 'Ali');
    expect(await screen.findByText('Khata 1042 — Ali Raza')).toBeInTheDocument();
    // The directory is still there, unaffected by the search query.
    expect(screen.getByText('Bilal Khan')).toBeInTheDocument();
  });
});
