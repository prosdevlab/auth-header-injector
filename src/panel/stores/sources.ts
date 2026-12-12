/**
 * Where the panel's stores read from. Each takes the Chrome APIs it uses, so a test can pass fakes.
 */

import type { MatchedResult } from '@/background/matched';
import { type Rule, STORAGE_KEYS_V2 } from '@/shared/types';
import { isRestricted } from '../utils/tab';
import { afterTabChange, type PageCheck, type PageTab, uncheckedFor } from '../utils/thisPage';
import type { Source } from './store';

type Runtime = Pick<typeof chrome.runtime, 'sendMessage'>;
type StorageEvents = Pick<typeof chrome.storage.onChanged, 'addListener' | 'removeListener'>;
type Tabs = Pick<typeof chrome.tabs, 'query' | 'onActivated' | 'onUpdated'>;

/** The worker answered, and refused: its reason is the message. */
export class Refused extends Error {}

/** The data of the worker's reply. Throws `Refused` with its reason, or an Error if it didn't answer. */
export function answer<T>(
  reply: { success?: boolean; data?: unknown; error?: string } | undefined,
): T {
  if (reply?.success) return reply.data as T;
  if (reply?.error) throw new Refused(reply.error);
  throw new Error('Auth HI! didn’t respond.');
}

/** Listens for changes to one key of local storage, and passes on its new value. */
function watchKey(events: StorageEvents, key: string, show: (value: unknown) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    const change = area === 'local' ? changes[key] : undefined;
    if (change) show(change.newValue);
  };
  events.addListener(listener);
  return () => events.removeListener(listener);
}

/** Every rule, from the worker, then from storage as it changes, whichever window changed it. */
export function rulesSource(runtime: Runtime, events: StorageEvents): Source<Rule[]> {
  return {
    load: async () =>
      answer<Rule[] | undefined>(await runtime.sendMessage({ type: 'GET_RULES' })) ?? [],
    watch: (set) =>
      watchKey(events, STORAGE_KEYS_V2.RULES, (value) => set((value as Rule[] | undefined) ?? [])),
  };
}

/**
 * One item of local storage, read directly and followed as it changes: `read` turns the stored value,
 * or undefined when there is none, into what the panel shows.
 */
export function storedSource<T>(
  local: Pick<chrome.storage.StorageArea, 'get'>,
  events: StorageEvents,
  key: string,
  read: (stored: unknown) => T,
): Source<T> {
  return {
    load: async () => read((await local.get(key))[key]),
    watch: (set) => watchKey(events, key, (value) => set(read(value))),
  };
}

/** Whether Auth HI! is on. Never set is on. */
export function enabledSource(runtime: Runtime, events: StorageEvents): Source<boolean> {
  return {
    load: async () =>
      answer<boolean | undefined>(await runtime.sendMessage({ type: 'GET_ENABLED' })) !== false,
    watch: (set) => watchKey(events, STORAGE_KEYS_V2.ENABLED, (value) => set(value !== false)),
  };
}

export interface CurrentTab {
  url: string | null;
  title: string | null;
  isRestricted: boolean;
}

const NO_TAB: CurrentTab = { url: null, title: null, isRestricted: true };

/** The active tab in this window, read again when another tab is chosen or this one loads. */
export function tabSource(tabs: Tabs): Source<CurrentTab> {
  return {
    load: async () => {
      try {
        const [tab] = await tabs.query({ active: true, currentWindow: true });
        if (!tab?.url) return NO_TAB;
        return { url: tab.url, title: tab.title ?? null, isRestricted: isRestricted(tab.url) };
      } catch (error) {
        console.error('[Panel] Failed to get current tab:', error);
        return NO_TAB;
      }
    },
    watch: (_set, reload) => {
      const activated = () => reload();
      const updated = (_id: number, change: chrome.tabs.OnUpdatedInfo) => {
        if (change.url || change.status === 'complete') reload();
      };
      tabs.onActivated.addListener(activated);
      tabs.onUpdated.addListener(updated);
      return () => {
        tabs.onActivated.removeListener(activated);
        tabs.onUpdated.removeListener(updated);
      };
    },
  };
}

/** The active tab in this window, with an id and an address, or null. */
async function activeTab(tabs: Pick<Tabs, 'query'>): Promise<PageTab | null> {
  const [tab] = await tabs.query({ active: true, currentWindow: true });
  return tab?.id !== undefined && tab.url ? { id: tab.id, url: tab.url } : null;
}

/**
 * "This page": Chrome's record of the active tab. Loading asks the worker once (GET_MATCHED); a tab
 * switch, or the tab moving to another address, shows the new tab as not asked about yet, spending none of
 * Chrome's limited reads. Refresh is the store's `reload`.
 */
export function matchedSource(tabs: Tabs, runtime: Runtime): Source<PageCheck> {
  return {
    load: async () => {
      const tab = await activeTab(tabs);
      const start = uncheckedFor(tab);
      if (start.kind !== 'unchecked') return start;
      const reply = await runtime.sendMessage({
        type: 'GET_MATCHED',
        data: { tabId: start.tab.id },
      });
      return { kind: 'checked', tab: start.tab, result: answer<MatchedResult>(reply) };
    },
    watch: (set, _reload, current) => {
      const changed = async () => {
        const shown = current();
        const next = afterTabChange(
          shown.status === 'ready' ? shown.value : undefined,
          await activeTab(tabs),
        );
        if (next) set(next);
      };
      const activated = () => void changed();
      const updated = (_id: number, change: chrome.tabs.OnUpdatedInfo) => {
        if (change.url) void changed();
      };
      tabs.onActivated.addListener(activated);
      tabs.onUpdated.addListener(updated);
      return () => {
        tabs.onActivated.removeListener(activated);
        tabs.onUpdated.removeListener(updated);
      };
    },
  };
}
