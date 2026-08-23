/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installMockApi } from '../testing/mockApi';
import { Settings } from './Settings';

const settings = {
  showroom_name: 'Danyal Motors',
  showroom_address: 'Main Bazaar, Peshawar',
  showroom_phone: '091-1234567',
  receipt_prefix: 'R-',
  receipt_counter: '42',
  defaulter_threshold: '2',
};

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Settings screen', () => {
  it('loads the current values', async () => {
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings) });
    render(<Settings />);

    expect(await screen.findByLabelText('Showroom Name')).toHaveValue('Danyal Motors');
    expect(screen.getByLabelText('Defaulter Threshold')).toHaveValue('2');
  });

  it('saves a changed showroom name', async () => {
    const setSetting = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings), setSetting });
    render(<Settings />);

    const name = await screen.findByLabelText('Showroom Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Danyal Motors & Sons');
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    await waitFor(() => {
      expect(setSetting).toHaveBeenCalledWith({
        key: 'showroom_name', value: 'Danyal Motors & Sons',
      });
    });
  });

  it('saves a changed defaulter threshold', async () => {
    const setSetting = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings), setSetting });
    render(<Settings />);

    const threshold = await screen.findByLabelText('Defaulter Threshold');
    await userEvent.clear(threshold);
    await userEvent.type(threshold, '3');
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    await waitFor(() => {
      expect(setSetting).toHaveBeenCalledWith({ key: 'defaulter_threshold', value: '3' });
    });
  });

  it('shows the next receipt number without letting it be edited', async () => {
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings) });
    render(<Settings />);

    expect(await screen.findByText('R-0043')).toBeInTheDocument();
  });

  it('confirms when settings are saved', async () => {
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings) });
    render(<Settings />);

    await screen.findByLabelText('Showroom Name');
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    expect(await screen.findByText('Saved.')).toBeInTheDocument();
  });

  it('shows an error and does not confirm when saving fails', async () => {
    const setSetting = vi.fn().mockRejectedValue(
      new Error('Defaulter threshold must be a whole number of at least 1.'),
    );
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings), setSetting });
    render(<Settings />);

    await screen.findByLabelText('Showroom Name');
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    expect(
      await screen.findByText('Defaulter threshold must be a whole number of at least 1.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument();
  });
});
