/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';

// Initialize window.showroom before importing Stock to ensure api gets the mocked value
installMockApi();

import { Stock } from './Stock';

const bikes = [
  {
    id: 1, company: 'Honda', model: 'CD70', colour: 'Red',
    engineNo: 'ENG-1', chassisNo: 'CHS-1', costPrice: 150000, salePrice: 185000,
    stockStatus: 'available' as const, chitStatus: 'pending' as const,
    acquiredOn: '2026-08-01', createdAt: '2026-08-01T10:00:00.000Z',
  },
  {
    id: 2, company: 'Honda', model: 'CD70', colour: 'Black',
    engineNo: 'ENG-2', chassisNo: 'CHS-2', costPrice: 150000, salePrice: 185000,
    stockStatus: 'sold' as const, chitStatus: 'received' as const,
    acquiredOn: '2026-08-01', createdAt: '2026-08-01T10:00:00.000Z',
  },
];

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Stock screen', () => {
  it('lists motorcycles with engine and chassis numbers', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(bikes) });
    render(<Stock />);

    expect(await screen.findByText('ENG-1')).toBeInTheDocument();
    expect(screen.getByText('CHS-2')).toBeInTheDocument();
  });

  it('shows sale prices', async () => {
    installMockApi({ listStock: vi.fn().mockResolvedValue(bikes) });
    render(<Stock />);

    expect(await screen.findAllByText('Rs 185,000')).toHaveLength(2);
  });

  it('filters to chit-pending bikes regardless of whether they are sold', async () => {
    const listStock = vi.fn().mockResolvedValue(bikes);
    installMockApi({ listStock });
    render(<Stock />);
    await screen.findByText('ENG-1');

    await userEvent.selectOptions(screen.getByLabelText('Chit Status'), 'pending');

    await waitFor(() => {
      expect(listStock).toHaveBeenLastCalledWith({ stockStatus: 'available', chitStatus: 'pending' });
    });
  });

  it('defaults the stock status filter to available', async () => {
    const listStock = vi.fn().mockResolvedValue(bikes);
    installMockApi({ listStock });
    render(<Stock />);

    await waitFor(() => {
      expect(listStock).toHaveBeenLastCalledWith({ stockStatus: 'available' });
    });
    expect(screen.getByLabelText('Stock Status')).toHaveValue('available');
  });

  it('filters to available stock', async () => {
    const listStock = vi.fn().mockResolvedValue(bikes);
    installMockApi({ listStock });
    render(<Stock />);
    await screen.findByText('ENG-1');

    await userEvent.selectOptions(screen.getByLabelText('Stock Status'), 'available');

    await waitFor(() => {
      expect(listStock).toHaveBeenLastCalledWith({ stockStatus: 'available' });
    });
  });

  it('marks a chit received', async () => {
    const receiveChit = vi.fn().mockResolvedValue(undefined);
    installMockApi({ listStock: vi.fn().mockResolvedValue(bikes), receiveChit });
    render(<Stock />);
    await screen.findByText('ENG-1');

    await userEvent.click(screen.getByRole('button', { name: 'Mark chit received' }));

    expect(receiveChit).toHaveBeenCalledWith({ motorcycleId: 1 });
  });

  it('adds a batch from shared details plus pasted engine and chassis lines', async () => {
    const addStockBatch = vi.fn().mockResolvedValue([3, 4]);
    installMockApi({ listStock: vi.fn().mockResolvedValue([]), addStockBatch });
    render(<Stock />);

    await userEvent.click(screen.getByRole('button', { name: 'Add Stock' }));
    await userEvent.type(screen.getByLabelText('Company'), 'Honda');
    await userEvent.type(screen.getByLabelText('Model'), 'CD70');
    await userEvent.type(screen.getByLabelText('Colour'), 'Red');
    await userEvent.type(screen.getByLabelText('Cost Price'), '150000');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Acquired On'), '2026-08-01');
    await userEvent.type(
      screen.getByLabelText('Engine and Chassis Numbers'),
      'ENG-9,CHS-9{enter}ENG-10,CHS-10',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save Batch' }));

    await waitFor(() => {
      expect(addStockBatch).toHaveBeenCalledWith({
        shared: {
          company: 'Honda', model: 'CD70', colour: 'Red',
          costPrice: 150000, salePrice: 185000, acquiredOn: '2026-08-01',
        },
        units: [
          { engineNo: 'ENG-9', chassisNo: 'CHS-9' },
          { engineNo: 'ENG-10', chassisNo: 'CHS-10' },
        ],
      });
    });
  });

  it('reports a rejected batch without clearing what was typed', async () => {
    installMockApi({
      listStock: vi.fn().mockResolvedValue([]),
      addStockBatch: vi.fn().mockRejectedValue(new Error('Engine number "ENG-1" is already in stock.')),
    });
    render(<Stock />);

    await userEvent.click(screen.getByRole('button', { name: 'Add Stock' }));
    await userEvent.type(screen.getByLabelText('Company'), 'Honda');
    await userEvent.type(screen.getByLabelText('Model'), 'CD70');
    await userEvent.type(screen.getByLabelText('Cost Price'), '150000');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Acquired On'), '2026-08-01');
    await userEvent.type(screen.getByLabelText('Engine and Chassis Numbers'), 'ENG-1,CHS-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save Batch' }));

    expect(await screen.findByText('Engine number "ENG-1" is already in stock.')).toBeInTheDocument();
    expect(screen.getByLabelText('Company')).toHaveValue('Honda');
  });

  it('ignores blank lines in the pasted list', async () => {
    const addStockBatch = vi.fn().mockResolvedValue([3]);
    installMockApi({ listStock: vi.fn().mockResolvedValue([]), addStockBatch });
    render(<Stock />);

    await userEvent.click(screen.getByRole('button', { name: 'Add Stock' }));
    await userEvent.type(screen.getByLabelText('Company'), 'Honda');
    await userEvent.type(screen.getByLabelText('Model'), 'CD70');
    await userEvent.type(screen.getByLabelText('Cost Price'), '150000');
    await userEvent.type(screen.getByLabelText('Sale Price'), '185000');
    await userEvent.type(screen.getByLabelText('Acquired On'), '2026-08-01');
    await userEvent.type(
      screen.getByLabelText('Engine and Chassis Numbers'),
      'ENG-9,CHS-9{enter}{enter}   {enter}',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save Batch' }));

    await waitFor(() => {
      expect(addStockBatch.mock.calls[0]![0].units).toHaveLength(1);
    });
  });
});
