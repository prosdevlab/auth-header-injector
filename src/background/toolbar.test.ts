import { describe, expect, it, vi } from 'vitest';
import { keepTileInStep, TILES } from './toolbar';

type Listener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;

function setup(stored: Record<string, unknown>) {
  const action = { setIcon: vi.fn(async (_details: { path: Record<string, string> }) => {}) };
  let read = Promise.resolve();
  const local = {
    get: vi.fn(async (key: string | string[]) => {
      await read;
      const k = [key].flat()[0] as string;
      return k in stored ? { [k]: stored[k] } : {};
    }),
    set: vi.fn(async () => {}),
  };
  const shown = () =>
    action.setIcon.mock.calls.map(([d]) => (d.path[16] === TILES.on[16] ? 'on' : 'off'));
  /** Holds the start read until the returned function is called. */
  const holdRead = () => {
    let release = () => {};
    read = new Promise((done) => {
      release = done;
    });
    return release;
  };
  return { action, local, shown, holdRead };
}

describe('keepTileInStep', () => {
  it.each([
    ['on', { enabled_v2: true }, 'on'],
    ['never set', {}, 'on'],
    ['off', { enabled_v2: false }, 'off'],
  ])('shows the matching tile at start when the switch is %s', async (_label, stored, tile) => {
    const t = setup(stored);
    await keepTileInStep(t.action, t.local, { addListener: () => {} });
    expect(t.shown()).toEqual([tile]);
  });

  it('shows the matching tile on each change to the switch, and on nothing else', async () => {
    const t = setup({ enabled_v2: true });
    const onChanged = { addListener: vi.fn() };
    await keepTileInStep(t.action, t.local, onChanged);
    const listener = onChanged.addListener.mock.calls[0]?.[0] as Listener;

    listener({ enabled_v2: { newValue: false } }, 'local');
    listener({ enabled_v2: { newValue: true } }, 'local');
    listener({ rules_v2: { newValue: [] } }, 'local');
    listener({ extension_enabled: { newValue: false } }, 'sync');
    await Promise.resolve();

    expect(t.shown()).toEqual(['on', 'off', 'on']);
  });

  it('lets a change during the start read win over the read', async () => {
    const t = setup({ enabled_v2: true });
    const release = t.holdRead();
    const started = keepTileInStep(t.action, t.local, {
      addListener: (l) => {
        queueMicrotask(() => l({ enabled_v2: { newValue: false } }, 'local'));
      },
    });
    await new Promise((done) => setTimeout(done, 0));
    release();
    await started;

    expect(t.shown()).toEqual(['off']);
  });

  it('logs a failure to set the icon instead of throwing', async () => {
    const t = setup({});
    t.action.setIcon.mockRejectedValueOnce(new Error('No such icon'));
    await expect(
      keepTileInStep(t.action, t.local, { addListener: () => {} }),
    ).resolves.toBeUndefined();
  });
});
