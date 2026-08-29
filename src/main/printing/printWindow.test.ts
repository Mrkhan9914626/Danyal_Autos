import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { printHtml, type PrintableWindow } from './printWindow';

type PrintCallback = (success: boolean, reason: string) => void;

function fakeWindow(print: (options: unknown, callback: PrintCallback) => void): {
  window: PrintableWindow;
  loadURL: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
} {
  const loadURL = vi.fn().mockResolvedValue(undefined);
  const destroy = vi.fn();

  return {
    window: { loadURL, webContents: { print }, destroy },
    loadURL,
    destroy,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('printHtml', () => {
  it('resolves once the dialog reports success', async () => {
    const { window, destroy } = fakeWindow((_options, callback) => callback(true, ''));

    await expect(printHtml(window, '<html></html>')).resolves.toBeUndefined();
    expect(destroy).toHaveBeenCalled();
  });

  it('resolves when the owner cancels the dialog', async () => {
    const { window } = fakeWindow((_options, callback) => callback(false, 'cancelled'));

    await expect(printHtml(window, '<html></html>')).resolves.toBeUndefined();
  });

  it('rejects and still destroys the window when printing fails', async () => {
    const { window, destroy } = fakeWindow((_options, callback) => callback(false, 'no printer'));

    await expect(printHtml(window, '<html></html>')).rejects.toThrow(/no printer/);
    expect(destroy).toHaveBeenCalled();
  });

  it('gives up and destroys the window if the dialog is never answered', async () => {
    const { window, destroy } = fakeWindow(() => {
      // Never calls back — simulates a stuck or unanswered print dialog.
    });

    const result = printHtml(window, '<html></html>', 1000);
    const assertion = expect(result).rejects.toThrow(/not answered in time/);

    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(destroy).toHaveBeenCalled();
  });

  it('ignores a late callback that arrives after the timeout already gave up', async () => {
    let fire: PrintCallback = () => {};
    const { window } = fakeWindow((_options, callback) => {
      fire = callback;
    });

    const result = printHtml(window, '<html></html>', 1000);
    const assertion = expect(result).rejects.toThrow(/not answered in time/);
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;

    // Should not throw an unhandled rejection or double-settle the promise.
    expect(() => fire(true, '')).not.toThrow();
  });
});
