import { describe, expect, it, vi } from 'vitest';
import type { Rule } from '@/shared/types';
import { answer, enabledSource, matchedSource, Refused, rulesSource, tabSource } from './sources';
import type { Loadable } from './store';

type Listener = (...args: never[]) => void;

/** A Chrome event the test can fire. */
function fakeEvent<L extends Listener>() {
  const listeners = new Set<L>();
  return {
    addListener: (listener: L) => void listeners.add(listener),
    removeListener: (listener: L) => void listeners.delete(listener),
    fire: (...args: Parameters<L>) => {
      for (const listener of listeners) listener(...args);
    },
    count: () => listeners.size,
  };
}

type StorageListener = (
  changes: Record<string, chrome.storage.StorageChange>,
  area: string,
) => void;

/** A store with nothing loaded yet. */
const nothing = (): Loadable<never> => ({ status: 'loading' });

const runtime = (reply: unknown) => ({ sendMessage: vi.fn(async () => reply) }) as never;

describe('answer', () => {
  it('gives the data of a reply, and throws the error of a refusal or of no reply', () => {
    expect(answer({ success: true, data: 3 })).toBe(3);
    expect(() => answer({ success: false, error: 'Full' })).toThrow(Refused);
    expect(() => answer({ success: false, error: 'Full' })).toThrow('Full');
    expect(() => answer(undefined)).toThrow('Auth HI! didn’t respond.');
    expect(() => answer(undefined)).not.toThrow(Refused);
  });
});

describe('rulesSource', () => {
  const rules = [{ id: 'a' }] as Rule[];

  it('reads the rules from the worker', async () => {
    const send = runtime({ success: true, data: rules });
    expect(await rulesSource(send, fakeEvent<StorageListener>()).load()).toEqual(rules);
  });

  it('follows rules_v2 in local storage only, and stops when asked', () => {
    const events = fakeEvent<StorageListener>();
    const set = vi.fn();
    const stop = rulesSource(runtime(undefined), events).watch(set, () => {}, nothing);

    events.fire({ rules_v2: { newValue: rules } }, 'sync');
    events.fire({ enabled_v2: { newValue: false } }, 'local');
    events.fire({ rules_v2: { newValue: rules } }, 'local');
    events.fire({ rules_v2: {} }, 'local'); // cleared
    stop();

    expect(set.mock.calls).toEqual([[rules], [[]]]);
    expect(events.count()).toBe(0);
  });
});

describe('enabledSource', () => {
  it('is on unless set to false', async () => {
    const events = fakeEvent<StorageListener>();
    expect(await enabledSource(runtime({ success: true }), events).load()).toBe(true);
    expect(await enabledSource(runtime({ success: true, data: false }), events).load()).toBe(false);

    const set = vi.fn();
    enabledSource(runtime(undefined), events).watch(set, () => {}, nothing);
    events.fire({ enabled_v2: { newValue: false } }, 'local');
    events.fire({ enabled_v2: {} }, 'local');
    expect(set.mock.calls).toEqual([[false], [true]]);
  });
});

describe('tabSource', () => {
  const tabs = (tab: Partial<chrome.tabs.Tab> | undefined) => ({
    query: vi.fn(async () => (tab ? [tab] : [])),
    onActivated: fakeEvent<() => void>(),
    onUpdated: fakeEvent<(id: number, change: chrome.tabs.OnUpdatedInfo) => void>(),
  });

  it.each([
    [
      { url: 'https://a.com/x', title: 'A' },
      { url: 'https://a.com/x', title: 'A', isRestricted: false },
    ],
    [{ url: 'chrome://settings' }, { url: 'chrome://settings', title: null, isRestricted: true }],
    [undefined, { url: null, title: null, isRestricted: true }],
  ])('reads the active tab %j', async (tab, expected) => {
    expect(await tabSource(tabs(tab) as never).load()).toEqual(expected);
  });

  it('reads again when another tab is chosen, or this one changes address or loads', () => {
    const fake = tabs(undefined);
    const reload = vi.fn();
    const stop = tabSource(fake as never).watch(() => {}, reload, nothing);

    fake.onActivated.fire();
    fake.onUpdated.fire(1, { status: 'loading' });
    fake.onUpdated.fire(1, { url: 'https://b.com' });
    fake.onUpdated.fire(1, { status: 'complete' });
    stop();

    expect(reload).toHaveBeenCalledTimes(3);
    expect(fake.onActivated.count() + fake.onUpdated.count()).toBe(0);
  });
});

describe('matchedSource', () => {
  const tabs = (...queue: Array<Partial<chrome.tabs.Tab> | undefined>) => ({
    query: vi.fn(async () => {
      const tab = queue.length > 1 ? queue.shift() : queue[0];
      return tab ? [tab] : [];
    }),
    onActivated: fakeEvent<() => void>(),
    onUpdated: fakeEvent<(id: number, change: chrome.tabs.OnUpdatedInfo) => void>(),
  });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const ok = { status: 'ok', matches: [] };

  it('asks the worker once about the active tab', async () => {
    const send = runtime({ success: true, data: ok });
    const check = await matchedSource(
      tabs({ id: 7, url: 'https://a.com/x' }) as never,
      send,
    ).load();
    expect(check).toEqual({ kind: 'checked', tab: { id: 7, url: 'https://a.com/x' }, result: ok });
    expect(
      (send as { sendMessage: ReturnType<typeof vi.fn> }).sendMessage,
    ).toHaveBeenCalledExactlyOnceWith({
      type: 'GET_MATCHED',
      data: { tabId: 7 },
    });
  });

  it('asks nothing on a Chrome page, or with no tab', async () => {
    const send = runtime(undefined);
    expect(
      await matchedSource(tabs({ id: 1, url: 'chrome://settings' }) as never, send).load(),
    ).toEqual({
      kind: 'chrome',
      tab: { id: 1, url: 'chrome://settings' },
    });
    expect(await matchedSource(tabs(undefined) as never, send).load()).toEqual({ kind: 'no-tab' });
    expect((send as { sendMessage: ReturnType<typeof vi.fn> }).sendMessage).not.toHaveBeenCalled();
  });

  it('shows a switched-to tab as not asked about, spending no call; the same tab keeps its record', async () => {
    const fake = tabs({ id: 2, url: 'https://b.com/' });
    const send = runtime(undefined);
    const set = vi.fn();
    const shown: Loadable<unknown> = {
      status: 'ready',
      value: { kind: 'checked', tab: { id: 2, url: 'https://b.com/' }, result: ok },
    };
    const stop = matchedSource(fake as never, send).watch(
      set,
      () => {},
      () => shown as never,
    );

    fake.onActivated.fire(); // still tab 2 at the same address
    await tick();
    expect(set).not.toHaveBeenCalled();

    fake.query.mockResolvedValue([{ id: 3, url: 'https://c.com/' }] as never);
    fake.onActivated.fire();
    await tick();
    fake.onUpdated.fire(3, { status: 'complete' }); // no new address: ignored
    await tick();
    stop();

    expect(set.mock.calls).toEqual([
      [{ kind: 'unchecked', tab: { id: 3, url: 'https://c.com/' } }],
    ]);
    expect((send as { sendMessage: ReturnType<typeof vi.fn> }).sendMessage).not.toHaveBeenCalled();
    expect(fake.onActivated.count() + fake.onUpdated.count()).toBe(0);
  });
});
