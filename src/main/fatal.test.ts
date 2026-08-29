import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFatalHandler, type FatalDeps } from './fatal';

let deps: {
  [K in keyof FatalDeps]: ReturnType<typeof vi.fn>;
};

function handler(overrides: Partial<FatalDeps> = {}): (kind: string, err: unknown) => void {
  return createFatalHandler({ ...(deps as unknown as FatalDeps), ...overrides });
}

beforeEach(() => {
  deps = {
    isReady: vi.fn().mockReturnValue(true),
    showErrorBox: vi.fn(),
    exit: vi.fn(),
    log: vi.fn(),
    logFile: vi.fn().mockReturnValue('C:/Users/Owner/AppData/Showroom/showroom.log'),
    closeDatabase: vi.fn(),
  };
});

describe('createFatalHandler', () => {
  it('writes the fault to the log', () => {
    handler()('uncaught exception', new Error('boom'));
    expect(deps.log).toHaveBeenCalledWith('uncaught exception', expect.any(Error));
  });

  it('shows the owner what happened', () => {
    handler()('uncaught exception', new Error('Cannot read property of null'));
    expect(deps.showErrorBox).toHaveBeenCalledWith(
      'Showroom has to close',
      expect.stringContaining('Cannot read property of null'),
    );
  });

  it('says the records are safe, because they are', () => {
    handler()('uncaught exception', new Error('boom'));
    expect(deps.showErrorBox.mock.calls[0]![1]).toContain('Your records are safe');
  });

  it('says what to do next', () => {
    handler()('uncaught exception', new Error('boom'));
    expect(deps.showErrorBox.mock.calls[0]![1]).toContain('Open Showroom again');
  });

  it('points at the log file for anyone who needs the detail', () => {
    handler()('uncaught exception', new Error('boom'));
    expect(deps.showErrorBox.mock.calls[0]![1]).toContain('showroom.log');
  });

  it('names the data folder instead when the crash beat the logger', () => {
    handler({ logFile: () => undefined })('uncaught exception', new Error('boom'));
    expect(deps.showErrorBox.mock.calls[0]![1]).toContain('application data folder');
  });

  it('describes a thrown non-Error too', () => {
    handler()('unhandled rejection', 'a bare string');
    expect(deps.showErrorBox.mock.calls[0]![1]).toContain('a bare string');
  });

  /**
   * The behaviour this replaced: show a box and carry on. The main process is
   * the only thing that writes to the ledger, so carrying on in a state nothing
   * can vouch for is how a bad record gets written on top of a bad one.
   */
  it('stops the app rather than carrying on in an unknown state', () => {
    handler()('uncaught exception', new Error('boom'));
    expect(deps.exit).toHaveBeenCalledWith(1);
  });

  it('closes the database before it goes', () => {
    const order: string[] = [];
    handler({
      closeDatabase: () => void order.push('close'),
      exit: () => void order.push('exit'),
    })('uncaught exception', new Error('boom'));

    expect(order).toEqual(['close', 'exit']);
  });

  it('still exits when closing the database throws', () => {
    handler({
      closeDatabase: () => {
        throw new Error('The database connection is not open');
      },
    })('uncaught exception', new Error('boom'));

    expect(deps.exit).toHaveBeenCalledWith(1);
  });

  describe('a fault that repeats', () => {
    it('shows one dialog, not one per turn', () => {
      const fatal = handler();
      fatal('uncaught exception', new Error('first'));
      fatal('uncaught exception', new Error('second'));
      fatal('uncaught exception', new Error('third'));

      expect(deps.showErrorBox).toHaveBeenCalledTimes(1);
      expect(deps.showErrorBox.mock.calls[0]![1]).toContain('first');
    });

    it('logs every one, because the later fault is often the clearer one', () => {
      const fatal = handler();
      fatal('uncaught exception', new Error('first'));
      fatal('unhandled rejection', new Error('second'));

      expect(deps.log).toHaveBeenCalledTimes(2);
    });

    it('does not close the database twice', () => {
      const fatal = handler();
      fatal('uncaught exception', new Error('first'));
      fatal('uncaught exception', new Error('second'));

      expect(deps.closeDatabase).toHaveBeenCalledTimes(1);
    });
  });

  describe('a crash during startup', () => {
    it('skips the dialog, which throws on its own before the app is ready', () => {
      handler({ isReady: () => false })('uncaught exception', new Error('boom'));
      expect(deps.showErrorBox).not.toHaveBeenCalled();
    });

    it('but still stops, so a half-started app does not linger', () => {
      handler({ isReady: () => false })('uncaught exception', new Error('boom'));
      expect(deps.exit).toHaveBeenCalledWith(1);
    });
  });
});
