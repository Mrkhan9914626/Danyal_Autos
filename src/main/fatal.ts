/**
 * What to do when something throws with nobody to catch it.
 *
 * The behaviour this replaced showed a message box and then let the app carry
 * on. The main process is the only thing that writes to the ledger, so carrying
 * on in a state nothing can vouch for is how a wrong record gets written on top
 * of a wrong one. It stops instead.
 *
 * Committed records survive either way — SQLite's WAL is crash-safe. Closing
 * the handle first is about leaving the `-wal` and `-shm` sidecars tidy for the
 * next start, and for a restore, which cannot survive a stale one.
 *
 * Typed against just the members it uses, so the test can hand it fakes rather
 * than booting Electron — the same shape as `singleInstance.ts`.
 */

export interface FatalDeps {
  /** False until `whenReady`; `showErrorBox` throws rather than drawing before then. */
  isReady(): boolean;
  showErrorBox(title: string, content: string): void;
  exit(code: number): void;
  log(message: string, err: unknown): void;
  /** `undefined` when the crash beat the logger being built. */
  logFile(): string | undefined;
  closeDatabase(): void;
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function createFatalHandler(deps: FatalDeps): (kind: string, err: unknown) => void {
  let reported = false;

  return (kind, err) => {
    // Every fault is logged, including the ones after the first: a fault that
    // repeats often reads clearer on its second turn than its first.
    deps.log(kind, err);

    // Only the first one draws. A fault inside a loop would otherwise stack a
    // modal dialog per turn, and the owner could never reach the one beneath.
    if (reported) return;
    reported = true;

    if (deps.isReady()) {
      deps.showErrorBox(
        'Showroom has to close',
        `${describe(err)}\n\n` +
          'Your records are safe. Open Showroom again to carry on.\n\n' +
          `Details were written to:\n${deps.logFile() ?? 'the application data folder'}`,
      );
    }

    try {
      deps.closeDatabase();
    } catch {
      // Already closed, or never opened. Either way the app is going; a throw
      // here must not be what stops it.
    }

    deps.exit(1);
  };
}
