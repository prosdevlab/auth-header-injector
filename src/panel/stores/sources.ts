/**
 * Where the panel's stores read from. Each takes the Chrome APIs it uses, so a test can pass fakes.
 */

import type { RequestStatsMap as RequestStats } from '@/background/utils/requestTracking';
import { type Rule, STORAGE_KEYS_V2 } from '@/shared/types';
import { isRestricted } from '../utils/tab';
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

/** The request stats the worker keeps in local storage. */
export function statsSource(
  local: Pick<chrome.storage.StorageArea, 'get'>,
  events: StorageEvents,
): Source<RequestStats> {
  return {
    load: async () => {
      try {
        const result = await local.get('request_stats');
        return (result.request_stats as RequestStats | undefined) ?? {};
      } catch (error) {
        console.error('[useRequestStats] Failed to load stats:', error);
        return {};
      }
    },
    watch: (set) =>
      watchKey(events, 'request_stats', (value) => set((value as RequestStats | undefined) ?? {})),
  };
}
