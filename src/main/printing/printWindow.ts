/**
 * `webContents.print`'s callback only fires once the print dialog is
 * answered. If it never is — the window loses focus, the dialog gets stuck —
 * the promise waited forever and the Print button stayed disabled for good.
 *
 * Typed against just the members used, so a test can hand it a fake window
 * without booting Electron — the same shape as `fatal.ts`.
 */
export interface PrintableWindow {
  loadURL(url: string): Promise<void>;
  webContents: {
    print(
      options: { silent: boolean; printBackground: boolean },
      callback: (success: boolean, reason: string) => void,
    ): void;
  };
  destroy(): void;
}

export const PRINT_TIMEOUT_MS = 120_000;

export async function printHtml(
  window: PrintableWindow,
  html: string,
  timeoutMs = PRINT_TIMEOUT_MS,
): Promise<void> {
  try {
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

    await new Promise<void>((resolve, reject) => {
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('The print dialog was not answered in time. Please try again.'));
      }, timeoutMs);

      window.webContents.print({ silent: false, printBackground: true }, (success, reason) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);

        if (!success && reason !== 'cancelled') {
          reject(new Error(`Printing failed: ${reason}`));
          return;
        }
        resolve();
      });
    });
  } finally {
    window.destroy();
  }
}
