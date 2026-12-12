import { describe, expect, it, vi } from 'vitest';
import type { Rule } from '@/shared/types';
import { answer, enabledSource, Refused, rulesSource, statsSource, tabSource } from './sources';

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
    const stop = rulesSource(runtime(undefined), events).watch(set, () => {});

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
    enabledSource(runtime(undefined), events).watch(set, () => {});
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
    const stop = tabSource(fake as never).watch(() => {}, reload);

    fake.onActivated.fire();
    fake.onUpdated.fire(1, { status: 'loading' });
    fake.onUpdated.fire(1, { url: 'https://b.com' });
    fake.onUpdated.fire(1, { status: 'complete' });
    stop();

    expect(reload).toHaveBeenCalledTimes(3);
    expect(fake.onActivated.count() + fake.onUpdated.count()).toBe(0);
  });
});

describe('statsSource', () => {
  it('reads the stats, none when unset or unreadable', async () => {
    const events = fakeEvent<StorageListener>();
    const stats = { 'a.com': { count: 1, lastSeen: 2, ruleIds: ['a'] } };
    const read = (result: () => Promise<unknown>) =>
      statsSource({ get: vi.fn(result) } as never, events).load();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await read(async () => ({ request_stats: stats }))).toEqual(stats);
    expect(await read(async () => ({}))).toEqual({});
    expect(await read(async () => Promise.reject(new Error('x')))).toEqual({});
  });
});
