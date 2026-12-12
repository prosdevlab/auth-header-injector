/**
 * The panel's rule changes, one per message, applied to the stored rules. The panel sends rules in v2's
 * shape; the worker gives each new rule its `chromeId` and its dates, and keeps a rule's `order`.
 */

import type { AuthScheme, Rule } from '../shared/types';
import { overLimit, urlFilterOf } from './rules';
import { getNextChromeId, getRules, type StorageArea, setRules } from './storage';
import { checkFilter } from './utils/filters';

/** A rule as the panel sends it. A Basic rule's `token` is its password. */
export type RuleInput = Omit<Rule, 'chromeId' | 'order' | 'createdAt' | 'updatedAt'>;

/** A person's answer to a tie: `winner` wins over `loser` where both match. */
export interface TieAnswer {
  winner: string;
  loser: string;
}

/** One change from the panel: the worker's rule messages. */
export type RuleChange =
  | { type: 'ADD_RULE'; data: RuleInput; tie?: TieAnswer }
  | { type: 'UPDATE_RULE'; data: RuleInput; tie?: TieAnswer }
  | { type: 'DELETE_RULE'; data: { id: string } }
  | { type: 'REORDER'; data: { ids: string[] } };

type Changed = { rules: Rule[]; nextChromeId: number } | { error: string };

const SCHEMES: AuthScheme[] = ['Bearer', 'Basic', 'Raw'];
const GONE = 'This rule no longer exists. Reopen the panel to see the current rules.';
const MOVED = 'The rules changed meanwhile. Reopen the panel to see the current rules.';

/**
 * The stored rules after one change, at time `now`. A new rule gets the next `chromeId`; an edited rule
 * keeps its own, its `order` and its creation date. Only a rule's known fields are kept. A rule Chrome
 * would refuse is refused, since one refused rule stops them all; so is a change that would leave more
 * than 300 enabled rules. Deleting a rule that is already gone changes nothing.
 */
export function changeRules(
  stored: Rule[],
  change: RuleChange,
  next: number,
  now: number,
): Changed {
  const changed = apply(stored, change, next, now);
  if ('error' in changed) return changed;
  if (change.type === 'ADD_RULE' || change.type === 'UPDATE_RULE') {
    const tied = change.tie ? decide(changed.rules, change.tie) : changed.rules;
    if (!tied) return { error: MOVED };
    changed.rules = tied;
  }
  const reason = overLimit(stored, changed.rules);
  return reason ? { error: reason } : changed;
}

function apply(stored: Rule[], change: RuleChange, next: number, now: number): Changed {
  switch (change.type) {
    case 'ADD_RULE': {
      if (stored.some((rule) => rule.id === change.data.id)) {
        return { error: 'A rule with this id already exists.' };
      }
      const rule = toStored(change.data, { chromeId: next, createdAt: now }, now);
      return 'error' in rule ? rule : { rules: [...stored, rule], nextChromeId: next + 1 };
    }
    case 'UPDATE_RULE': {
      const before = stored.find((rule) => rule.id === change.data.id);
      if (!before) return { error: GONE };
      const rule = toStored(change.data, before, now);
      if ('error' in rule) return rule;
      return { rules: stored.map((r) => (r === before ? rule : r)), nextChromeId: next };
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
        return { error: MOVED };
      }
      return { rules: ids.map((id) => byId.get(id) as Rule), nextChromeId: next };
    }
  }
}

/** The rule to store from what the panel sent, or why it can't be saved. */
function toStored(
  input: RuleInput,
  kept: Pick<Rule, 'chromeId' | 'createdAt' | 'order'>,
  now: number,
): Rule | { error: string } {
  if (typeof input.id !== 'string' || input.id === '') return { error: 'A rule needs an id.' };
  if (!SCHEMES.includes(input.scheme)) return { error: 'Choose a kind of token.' };
  if (typeof input.token !== 'string') return { error: 'Enter a token.' };
  const basic = input.scheme === 'Basic';
  if (basic && !input.username) return { error: 'Enter a username.' };
  const rule: Rule = {
    id: input.id,
    chromeId: kept.chromeId,
    ...(input.label ? { label: input.label } : {}),
    ...(input.filter !== undefined
      ? { site: '', filter: input.filter }
      : { site: input.site ?? '', ...(input.path ? { path: input.path } : {}) }),
    scheme: input.scheme,
    token: input.token,
    ...(basic ? { username: input.username } : {}),
    enabled: input.enabled !== false,
    ...(kept.order === undefined ? {} : { order: kept.order }),
    createdAt: kept.createdAt,
    updatedAt: now,
  };
  if (rule.filter === undefined && rule.site === '') return { error: 'Enter a site.' };
  const refused = checkFilter(urlFilterOf(rule));
  return refused ? { error: refused } : rule;
}

/** The rules with a tie decided: the winner's `order` one above the loser's. Undefined if either is gone. */
function decide(rules: Rule[], tie: TieAnswer): Rule[] | undefined {
  const loser = rules.find((rule) => rule.id === tie.loser);
  if (!loser || !rules.some((rule) => rule.id === tie.winner)) return undefined;
  const order = (loser.order ?? 0) + 1;
  return rules.map((rule) => (rule.id === tie.winner ? { ...rule, order } : rule));
}

/**
 * Saves one change from the panel and returns every rule, or the reason it was refused, with nothing
 * written. Run it inside the worker's queue.
 */
export async function saveChange(
  local: StorageArea,
  change: RuleChange,
  now = Date.now(),
): Promise<{ saved: true; rules: Rule[] } | { saved: false; reason: string }> {
  const changed = changeRules(await getRules(local), change, await getNextChromeId(local), now);
  if ('error' in changed) return { saved: false, reason: changed.error };
  await setRules(local, changed.rules, changed.nextChromeId);
  return { saved: true, rules: changed.rules };
}
