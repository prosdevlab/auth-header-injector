/**
 * Today's panel shows and sends rules in v1's shape, with one `pattern`. Until the panel is rebuilt on v2's
 * shape, the worker converts at its message boundary, and nothing else outside this file sees the old shape.
 *
 * Temporary: it goes when the panel sends its changes in v2's shape.
 */

import type { AuthRule, Rule } from '../shared/types';
import { overLimit, patternOf } from './rules';
import { fromV1, getNextChromeId, getRules, type StorageArea, setRules } from './storage';

/** A v2 rule as the panel shows it: its `site` and `path`, or its `filter`, joined back into `pattern`. */
export function toPanelRule(rule: Rule): AuthRule {
  return {
    id: rule.id,
    pattern: patternOf(rule),
    token: rule.token,
    ...(rule.label === undefined ? {} : { label: rule.label }),
    scheme: rule.scheme,
    enabled: rule.enabled,
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt,
  };
}

/** One change from the panel, in its shape: the worker's rule messages. */
export type PanelChange =
  | { type: 'ADD_RULE'; data: AuthRule }
  | { type: 'UPDATE_RULE'; data: AuthRule }
  | { type: 'DELETE_RULE'; data: { id: string } }
  | { type: 'REORDER'; data: { ids: string[] } };

type Changed = { rules: Rule[]; nextChromeId: number } | { error: string };

/**
 * The stored rules after one change. A new rule gets the next `chromeId`; an edited rule keeps its own,
 * and any field the panel can't show. Deleting a rule that is already gone changes nothing. A change that
 * would leave more than 300 enabled rules is refused.
 */
export function changeRules(stored: Rule[], change: PanelChange, nextChromeId: number): Changed {
  const changed = apply(stored, change, nextChromeId);
  if ('error' in changed) return changed;
  const reason = overLimit(stored, changed.rules);
  return reason ? { error: reason } : changed;
}

function apply(stored: Rule[], change: PanelChange, next: number): Changed {
  switch (change.type) {
    case 'ADD_RULE': {
      if (stored.some((rule) => rule.id === change.data.id)) {
        return { error: 'A rule with this id already exists.' };
      }
      return { rules: [...stored, fromV1(change.data, next)], nextChromeId: next + 1 };
    }
    case 'UPDATE_RULE': {
      const before = stored.find((rule) => rule.id === change.data.id);
      if (!before)
        return { error: 'This rule no longer exists. Reopen the panel to see the current rules.' };
      const updated = fromV1(change.data, before.chromeId);
      const kept =
        before.username === undefined ? updated : { ...updated, username: before.username };
      return { rules: stored.map((rule) => (rule === before ? kept : rule)), nextChromeId: next };
    }
    case 'DELETE_RULE':
      return { rules: stored.filter((rule) => rule.id !== change.data.id), nextChromeId: next };
    case 'REORDER': {
      const byId = new Map(stored.map((rule) => [rule.id, rule]));
      const { ids } = change.data;
      if (
        ids.length !== stored.length ||
        new Set(ids).size !== ids.length ||
        !ids.every((id) => byId.has(id))
      ) {
        return { error: 'The rules changed meanwhile. Reopen the panel to see the current rules.' };
      }
      return { rules: ids.map((id) => byId.get(id) as Rule), nextChromeId: next };
    }
  }
}

/**
 * Saves one change from the panel and returns every rule as the panel shows them, or the reason it was
 * refused, with nothing written. Run it inside the worker's queue.
 */
export async function savePanelChange(
  local: StorageArea,
  change: PanelChange,
): Promise<{ saved: true; rules: AuthRule[] } | { saved: false; reason: string }> {
  const changed = changeRules(await getRules(local), change, await getNextChromeId(local));
  if ('error' in changed) return { saved: false, reason: changed.error };
  await setRules(local, changed.rules, changed.nextChromeId);
  return { saved: true, rules: changed.rules.map(toPanelRule) };
}
