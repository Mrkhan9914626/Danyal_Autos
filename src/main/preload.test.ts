/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';

/** Hoisted with the mock, so the bridge is recorded when preload runs on import. */
const { exposeInMainWorld } = vi.hoisted(() => ({ exposeInMainWorld: vi.fn() }));

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld },
  ipcRenderer: { invoke: vi.fn() },
}));

import './preload';
import { installMockApi } from '../renderer/testing/mockApi';

/** What the preload actually handed the window. */
function exposedApi(): Record<string, unknown> {
  const call = exposeInMainWorld.mock.calls.find(([channel]) => channel === 'showroom');
  return call![1] as Record<string, unknown>;
}

/**
 * `ShowroomApi` is declared twice — by hand in `renderer/ipc.ts`, and as
 * `typeof api` in `preload.ts` — and TypeScript never compares the two. A
 * method declared in the renderer but never bridged in the preload compiles
 * cleanly and passes every screen test, because those install a fake
 * `window.showroom` and so never touch the bridge. It fails only in the running
 * app, as `api.<method> is not a function`.
 *
 * `installMockApi` builds an object annotated `ShowroomApi`, so a missing key
 * there is a compile error — its key list is the declared surface, checked here
 * against what the preload really exposes.
 */
describe('preload bridge', () => {
  it('bridges every method the renderer declares', () => {
    const exposed = exposedApi();
    const missing = Object.keys(installMockApi()).filter(
      (method) => typeof exposed[method] !== 'function',
    );

    expect(missing).toEqual([]);
  });

  it('exposes nothing the renderer does not declare', () => {
    const declared = new Set(Object.keys(installMockApi()));
    const extra = Object.keys(exposedApi()).filter((method) => !declared.has(method));

    expect(extra).toEqual([]);
  });
});
