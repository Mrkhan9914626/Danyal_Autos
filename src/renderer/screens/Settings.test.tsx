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
  backup_folder: 'C:\\Users\\Showroom\\My Drive\\ShowroomBackup',
  backup_retention: '60',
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
    const setManySettings = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings), setManySettings });
    render(<Settings />);

    const name = await screen.findByLabelText('Showroom Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Danyal Motors & Sons');
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    await waitFor(() => {
      expect(setManySettings).toHaveBeenCalledWith({
        entries: expect.arrayContaining([
          { key: 'showroom_name', value: 'Danyal Motors & Sons' },
        ]),
      });
    });
  });

  it('saves every editable field in one call', async () => {
    const setManySettings = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings), setManySettings });
    render(<Settings />);

    await screen.findByLabelText('Showroom Name');
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    await waitFor(() => expect(setManySettings).toHaveBeenCalledTimes(1));
    expect(setManySettings).toHaveBeenCalledWith({
      entries: [
        { key: 'showroom_name', value: settings.showroom_name },
        { key: 'showroom_address', value: settings.showroom_address },
        { key: 'showroom_phone', value: settings.showroom_phone },
        { key: 'receipt_prefix', value: settings.receipt_prefix },
        { key: 'defaulter_threshold', value: settings.defaulter_threshold },
        { key: 'backup_folder', value: settings.backup_folder },
        { key: 'backup_retention', value: settings.backup_retention },
      ],
    });
  });

  it('saves a changed defaulter threshold', async () => {
    const setManySettings = vi.fn().mockResolvedValue(undefined);
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings), setManySettings });
    render(<Settings />);

    const threshold = await screen.findByLabelText('Defaulter Threshold');
    await userEvent.clear(threshold);
    await userEvent.type(threshold, '3');
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    await waitFor(() => {
      expect(setManySettings).toHaveBeenCalledWith({
        entries: expect.arrayContaining([{ key: 'defaulter_threshold', value: '3' }]),
      });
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
    const setManySettings = vi.fn().mockRejectedValue(
      new Error('Defaulter threshold must be a whole number of at least 1.'),
    );
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings), setManySettings });
    render(<Settings />);

    await screen.findByLabelText('Showroom Name');
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    expect(
      await screen.findByText('Defaulter threshold must be a whole number of at least 1.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument();
  });

  it('fills the backup folder from the picker', async () => {
    const pickBackupFolder = vi.fn().mockResolvedValue({ path: 'D:\\Backups\\Showroom' });
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings), pickBackupFolder });
    render(<Settings />);

    await userEvent.click(await screen.findByRole('button', { name: 'Choose Folder…' }));

    expect(await screen.findByLabelText('Backup Folder')).toHaveValue('D:\\Backups\\Showroom');
  });

  it('leaves the backup folder alone when the picker is cancelled', async () => {
    const pickBackupFolder = vi.fn().mockResolvedValue({ path: null });
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings), pickBackupFolder });
    render(<Settings />);

    const folder = await screen.findByLabelText('Backup Folder');
    await userEvent.click(screen.getByRole('button', { name: 'Choose Folder…' }));

    await waitFor(() => expect(pickBackupFolder).toHaveBeenCalled());
    expect(folder).toHaveValue(settings.backup_folder);
  });
});

const backedUp = {
  folder: 'C:\\Users\\Showroom\\My Drive\\ShowroomBackup',
  lastBackupAt: '2026-08-22T18:40:12.000Z',
  daysSinceLastBackup: 0,
  isStale: false,
  retention: 60,
  snapshots: [
    {
      file: 'C:\\Drive\\db\\showroom-2026-08-22T18-40-12.zip',
      name: 'showroom-2026-08-22T18-40-12.zip',
      takenAt: '2026-08-22T18:40:12.000Z',
      bytes: 3_100_000,
    },
  ],
};

describe('Settings backup panel', () => {
  it('shows the configured backup folder', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
    });
    render(<Settings />);

    expect(await screen.findByLabelText('Backup Folder')).toHaveValue(backedUp.folder);
  });

  it('shows when the last backup ran', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
    });
    render(<Settings />);

    expect(await screen.findByText(/Last backup/)).toBeInTheDocument();
  });

  it('warns when no backup has ever run', async () => {
    installMockApi({ getSettings: vi.fn().mockResolvedValue(settings) });
    render(<Settings />);

    expect(await screen.findByText(/No backup has been taken/)).toBeInTheDocument();
  });

  it('warns when the last backup is stale', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue({
        ...backedUp, daysSinceLastBackup: 12, isStale: true,
      }),
    });
    render(<Settings />);

    expect(await screen.findByText(/12 days ago/)).toBeInTheDocument();
  });

  it('runs a backup on demand and reports what it wrote', async () => {
    const runBackup = vi.fn().mockResolvedValue({
      file: 'C:\\Drive\\db\\showroom-2026-08-23T10-00-00.zip',
      name: 'showroom-2026-08-23T10-00-00.zip',
      takenAt: '2026-08-23T10:00:00.000Z',
      bytes: 3_100_000,
      imagesCopied: 2,
    });
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
      runBackup,
    });
    render(<Settings />);

    await userEvent.click(await screen.findByRole('button', { name: 'Back Up Now' }));

    await waitFor(() => expect(runBackup).toHaveBeenCalled());
    expect(await screen.findByText(/showroom-2026-08-23T10-00-00.zip/)).toBeInTheDocument();
    expect(screen.getByText(/2 new images/)).toBeInTheDocument();
  });

  it('reports a backup failure plainly', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      runBackup: vi.fn().mockRejectedValue(new Error('Choose a backup folder in Settings first')),
    });
    render(<Settings />);

    await userEvent.click(await screen.findByRole('button', { name: 'Back Up Now' }));

    expect(await screen.findByText(/Choose a backup folder/)).toBeInTheDocument();
  });

  it('lists snapshots available to restore', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
    });
    render(<Settings />);

    expect(await screen.findByText('showroom-2026-08-22T18-40-12.zip')).toBeInTheDocument();
  });

  it('warns before restoring', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
    });
    render(<Settings />);

    await userEvent.click(await screen.findByRole('button', { name: 'Restore' }));

    expect(screen.getByText(/replace all current data/)).toBeInTheDocument();
  });

  it('restores only after the warning is confirmed', async () => {
    const restoreBackup = vi.fn().mockResolvedValue({ restoredFrom: 'x' });
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
      restoreBackup,
    });
    render(<Settings />);

    await userEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    expect(restoreBackup).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Yes, Restore and Restart' }));

    await waitFor(() => {
      expect(restoreBackup).toHaveBeenCalledWith({
        snapshotFile: backedUp.snapshots[0]!.file,
      });
    });
  });

  it('reports a restore failure plainly', async () => {
    installMockApi({
      getSettings: vi.fn().mockResolvedValue(settings),
      backupStatus: vi.fn().mockResolvedValue(backedUp),
      restoreBackup: vi.fn().mockRejectedValue(
        new Error('showroom-2026-08-22T18-40-12.zip is not a usable backup'),
      ),
    });
    render(<Settings />);

    await userEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, Restore and Restart' }));

    expect(await screen.findByText(/is not a usable backup/)).toBeInTheDocument();
  });
});
