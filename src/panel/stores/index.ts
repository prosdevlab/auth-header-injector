/**
 * The panel's stores, on Chrome's real APIs, and the actions that change what they hold. An action shows
 * the worker's reply at once; the storage event that follows shows the same value.
 */

import type { RuleChange } from '@/background/changes';
import { type ApplyError, type Rule, STORAGE_KEYS_V2, type WhatsNew } from '@/shared/types';
import {
  answer,
  enabledSource,
  matchedSource,
  rulesSource,
  storedSource,
  tabSource,
} from './sources';
import { createStore } from './store';

export const rulesStore = createStore(rulesSource(chrome.runtime, chrome.storage.onChanged));
export const enabledStore = createStore(enabledSource(chrome.runtime, chrome.storage.onChanged));
export const tabStore = createStore(tabSource(chrome.tabs));
/** "This page". Refresh it with `matchedStore.reload()`, from the click. */
export const matchedStore = createStore(matchedSource(chrome.tabs, chrome.runtime));

const stored = <T>(key: string, read: (value: unknown) => T) =>
  createStore(storedSource(chrome.storage.local, chrome.storage.onChanged, key, read));

/** Whether rules were ever copied from 0.1.x on this computer. */
export const migratedStore = stored(STORAGE_KEYS_V2.MIGRATED, (value) => value === true);
/** What the panel says once after an update, until it's dismissed. */
export const whatsNewStore = stored(
  STORAGE_KEYS_V2.WHATS_NEW,
  (value) => (value as WhatsNew | undefined) ?? null,
);
/** Why Chrome refused the rules, while it does: no rule applies then. */
export const applyErrorStore = stored(
  STORAGE_KEYS_V2.APPLY_ERROR,
  (value) => (value as ApplyError | null | undefined) ?? null,
);

/** Dismisses "What changed" for good. */
export async function dismissWhatsNew(): Promise<void> {
  answer(await chrome.runtime.sendMessage({ type: 'DISMISS_WHATS_NEW' }));
  whatsNewStore.set(null);
}

/** Sends one rule change to the worker and shows every rule as it now has them. Throws its refusal. */
export async function sendRuleChange(change: RuleChange): Promise<void> {
  rulesStore.set(answer<Rule[]>(await chrome.runtime.sendMessage(change)));
}

/** Turns Auth HI! on or off. Throws if the worker couldn't. */
export async function sendEnabled(enabled: boolean): Promise<void> {
  answer(await chrome.runtime.sendMessage({ type: 'SET_ENABLED', data: enabled }));
  enabledStore.set(enabled);
}
