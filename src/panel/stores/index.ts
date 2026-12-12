/**
 * The panel's stores, on Chrome's real APIs, and the actions that change what they hold. An action shows
 * the worker's reply at once; the storage event that follows shows the same value.
 */

import type { RuleChange } from '@/background/changes';
import type { Rule } from '@/shared/types';
import { answer, enabledSource, matchedSource, rulesSource, tabSource } from './sources';
import { createStore } from './store';

export const rulesStore = createStore(rulesSource(chrome.runtime, chrome.storage.onChanged));
export const enabledStore = createStore(enabledSource(chrome.runtime, chrome.storage.onChanged));
export const tabStore = createStore(tabSource(chrome.tabs));
/** "This page". Refresh it with `matchedStore.reload()`, from the click. */
export const matchedStore = createStore(matchedSource(chrome.tabs, chrome.runtime));

/** Sends one rule change to the worker and shows every rule as it now has them. Throws its refusal. */
export async function sendRuleChange(change: RuleChange): Promise<void> {
  rulesStore.set(answer<Rule[]>(await chrome.runtime.sendMessage(change)));
}

/** Turns Auth HI! on or off. Throws if the worker couldn't. */
export async function sendEnabled(enabled: boolean): Promise<void> {
  answer(await chrome.runtime.sendMessage({ type: 'SET_ENABLED', data: enabled }));
  enabledStore.set(enabled);
}
