/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { api } from './ipc';
import type { ShowroomApi } from './ipc';

beforeEach(() => {
  (window as unknown as { showroom: Partial<ShowroomApi> }).showroom = {};
});

async function messageOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  throw new Error('expected the promise to reject');
}

describe('api', () => {
  it('strips the Electron IPC wrapper off a rejected call, leaving only the handler message', async () => {
    (window as unknown as { showroom: Partial<ShowroomApi> }).showroom.addStockBatch = () =>
      Promise.reject(
        new Error(
          "Error invoking remote method 'stock:addBatch': Error: " +
            'Engine number "ENG-1" is already in stock.',
        ),
      );

    const message = await messageOf(api.addStockBatch({ shared: {} as never, units: [] }));

    expect(message).toBe('Engine number "ENG-1" is already in stock.');
    expect(message).not.toContain('invoking remote method');
  });

  it('leaves an error message alone when it is not Electron-wrapped', async () => {
    (window as unknown as { showroom: Partial<ShowroomApi> }).showroom.addStockBatch = () =>
      Promise.reject(new Error('Add at least one motorcycle'));

    const message = await messageOf(api.addStockBatch({ shared: {} as never, units: [] }));

    expect(message).toBe('Add at least one motorcycle');
  });

  it('passes through a resolved value untouched', async () => {
    (window as unknown as { showroom: Partial<ShowroomApi> }).showroom.addStockBatch = () =>
      Promise.resolve([1, 2]);

    await expect(api.addStockBatch({ shared: {} as never, units: [] })).resolves.toEqual([1, 2]);
  });
});
