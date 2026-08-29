import { describe, it, expect, vi, type Mock } from 'vitest';
import { claimSingleInstance, type FocusableWindow, type InstanceApp } from './singleInstance';

function fakeApp(lockGranted: boolean): InstanceApp & {
  quit: Mock<() => void>;
  fireSecondInstance(): void;
} {
  const listeners: Array<() => void> = [];

  return {
    requestSingleInstanceLock: () => lockGranted,
    quit: vi.fn(() => {}),
    on(_event: 'second-instance', listener: () => void) {
      listeners.push(listener);
      return this;
    },
    fireSecondInstance() {
      for (const listener of listeners) listener();
    },
  };
}

function fakeWindow(minimized = false): FocusableWindow & {
  restore: Mock<() => void>;
  focus: Mock<() => void>;
} {
  let isMin = minimized;
  const restore = vi.fn(() => {
    isMin = false;
  });
  return { isMinimized: () => isMin, restore, focus: vi.fn(() => {}) };
}

describe('claimSingleInstance', () => {
  it('lets the first copy carry on booting', () => {
    const app = fakeApp(true);

    expect(claimSingleInstance(app, () => [])).toBe(true);
    expect(app.quit).not.toHaveBeenCalled();
  });

  it('quits a second copy and tells it not to boot', () => {
    const app = fakeApp(false);

    expect(claimSingleInstance(app, () => [])).toBe(false);
    expect(app.quit).toHaveBeenCalledTimes(1);
  });

  it('never registers a handler in the copy that is quitting', () => {
    const app = fakeApp(false);
    const on = vi.spyOn(app, 'on');

    claimSingleInstance(app, () => []);

    expect(on).not.toHaveBeenCalled();
  });

  it('focuses the existing window when a second copy is launched', () => {
    const app = fakeApp(true);
    const window = fakeWindow();
    claimSingleInstance(app, () => [window]);

    app.fireSecondInstance();

    expect(window.focus).toHaveBeenCalledTimes(1);
    expect(window.restore).not.toHaveBeenCalled();
  });

  it('restores the existing window first if it was minimised', () => {
    const app = fakeApp(true);
    const window = fakeWindow(true);
    claimSingleInstance(app, () => [window]);

    app.fireSecondInstance();

    expect(window.restore).toHaveBeenCalledTimes(1);
    expect(window.focus).toHaveBeenCalledTimes(1);
  });

  it('copes with a second copy launched before the window exists', () => {
    const app = fakeApp(true);
    claimSingleInstance(app, () => []);

    expect(() => app.fireSecondInstance()).not.toThrow();
  });
});
