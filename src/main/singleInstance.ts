/**
 * Electron will start a second, complete copy of the app if the icon is
 * double-clicked while one is already running — a real hazard here, because
 * the window stays hidden until `ready-to-show` and an impatient click looks
 * like nothing happened. Two copies do not corrupt the database (SQLite's WAL
 * mode locks across processes), but they show staff two different sets of
 * figures, and a restore — which swaps the database file wholesale, assuming
 * the app closed its handle first — fails or strands the other copy writing
 * into a file that is no longer there.
 *
 * Typed against just the members it uses, so the test can hand it a fake
 * instead of booting Electron.
 */

export interface InstanceApp {
  requestSingleInstanceLock(): boolean;
  quit(): void;
  on(event: 'second-instance', listener: () => void): unknown;
}

export interface FocusableWindow {
  isMinimized(): boolean;
  restore(): void;
  focus(): void;
}

/**
 * Returns whether this process is the one that should carry on booting.
 *
 * `false` means another copy already holds the lock: this one has been told to
 * quit and its caller must not open the database. `true` means it is the
 * original, and a later copy's launch will surface this one's window instead.
 */
export function claimSingleInstance(
  app: InstanceApp,
  windows: () => FocusableWindow[],
): boolean {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return false;
  }

  app.on('second-instance', () => {
    // Electron fires this on the original instance. `getAllWindows()` can still
    // be empty if the second click lands before `whenReady` has built the
    // window; there is nothing to focus yet, and the window shows itself.
    const window = windows()[0];
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  return true;
}
