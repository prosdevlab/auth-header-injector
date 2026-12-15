/**
 * The panel's rule changes, one per message, applied to the stored rules. The panel sends rules in v2's
 * shape; the worker gives each new rule its `chromeId` and its dates, and keeps a rule's `order`.
 */

import type { AuthScheme, Rule } from '../shared/types';
import { headerProblem, sameHeader } from './headers';
import {
  badValue,
  chromeIdsOf,
  conditionOf,
  headerValue,
  overLimit,
  readable,
  urlFilterOf,
} from './rules';
import { getNextChromeId, getRules, type StorageArea, setRules } from './storage';
import { checkFilter } from './utils/filters';

/** A rule as the panel sends it. A Basic rule's `token` is its password. */
export type RuleInput = Omit<
  Rule,
  'chromeId' | 'order' | 'createdAt' | 'updatedAt' | 'needs' | 'pageChromeIds'
>;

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
  /** Undo for a delete: the rule as it was stored, back at its place in the list. */
  | { type: 'RESTORE_RULE'; data: { rule: Rule; index: number } }
  | { type: 'REORDER'; data: { ids: string[] } };

type Changed = { rules: Rule[]; nextChromeId: number } | { error: string };

const SCHEMES: AuthScheme[] = ['Bearer', 'Basic', 'Raw'];
const GONE = 'This rule no longer exists. Reopen the panel to see the current rules.';
const MOVED = 'The rules changed meanwhile. Reopen the panel to see the current rules.';
const NEWER = 'Made by a newer Auth HI!: this version can delete it, not change it.';
const LINE_BREAK = 'This token has a line break in it. Paste it again on one line.';

/** The fields this release knows. Any other field of a stored rule is a later release's, and kept. */
const KNOWN = new Set<string>([
  'id',
  'chromeId',
  'label',
  'site',
  'path',
  'filter',
  'scheme',
  'token',
  'username',
  'exact',
  'enabled',
  'order',
  'createdAt',
  'updatedAt',
  'needs',
  'header',
  'pageLoads',
  'pageChromeIds',
]);

/**
 * The stored rules after one change, at time `now`. A new rule gets the next `chromeId`; an edited rule
 * keeps its own, its `order` and its creation date, and the fields a later release stored. A rule Chrome
 * would refuse is refused, since one refused rule stops them all; so is a change that would leave more
 * than 300 enabled rules. A rule from a later release can be deleted and restored, never changed.
 * Deleting a rule that is already gone changes nothing.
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
    if (tied === NEWER) return { error: NEWER };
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
      if ('error' in rule) return rule;
      const [given, after] = withPageIds(rule, next + 1);
      return { rules: [...stored, given], nextChromeId: after };
    }
    case 'UPDATE_RULE': {
      const before = stored.find((rule) => rule.id === change.data.id);
      if (!before) return { error: GONE };
      if (!readable(before)) return { error: NEWER };
      const rule = toStored(change.data, before, now);
      if ('error' in rule) return rule;
      const [given, after] = withPageIds(rule, next);
      return { rules: stored.map((r) => (r === before ? given : r)), nextChromeId: after };
    }
    case 'DELETE_RULE':
      return { rules: stored.filter((rule) => rule.id !== change.data.id), nextChromeId: next };
    case 'RESTORE_RULE': {
      // Exactly as it was: its chromeId (never reused), creation date and tie order keep its precedence.
      const { rule: was, index } = change.data;
      const taken = new Set(stored.flatMap(chromeIdsOf));
      if (
        stored.some((rule) => rule.id === was.id) ||
        chromeIdsOf(was).some((id) => taken.has(id))
      ) {
        return { error: MOVED };
      }
      // A later release's rule goes back untouched: this release can't check what it doesn't know.
      const restored = readable(was) ? toStored(was, was, was.updatedAt) : was;
      if ('error' in restored) return restored;
      const [rule, after] = readable(was) ? withPageIds(restored, next) : [restored, next];
      const at = Math.min(Math.max(index, 0), stored.length);
      return { rules: [...stored.slice(0, at), rule, ...stored.slice(at)], nextChromeId: after };
    }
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

/**
 * The rule to store from what the panel sent, or why it can't be saved. `kept` is the stored rule, for an
 * edit or a restore: its fields this release doesn't know go after the known ones, so a later release's
 * header name survives an edit here. A known field the edit clears stays cleared.
 */
function toStored(
  input: RuleInput,
  kept: Pick<Rule, 'chromeId' | 'createdAt' | 'order'> & Partial<Rule>,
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
    ...(input.exact === true && input.filter === undefined && !input.site?.startsWith('*')
      ? { exact: true as const }
      : {}),
    enabled: input.enabled !== false,
    ...(kept.order === undefined ? {} : { order: kept.order }),
    createdAt: kept.createdAt,
    updatedAt: now,
    ...(named(input) ? { header: input.header } : {}),
    ...(input.pageLoads === true ? { pageLoads: true as const } : {}),
    // Kept once given, page loads on or off, so they're never given to another rule.
    ...(kept.pageChromeIds === undefined ? {} : { pageChromeIds: kept.pageChromeIds }),
    ...unknownOf(kept),
  };
  // Only a rule that sets a header 2.0 can't name, or applies when a page opens, needs 2.1 to read it.
  const needs = rule.header !== undefined || rule.pageLoads === true ? 2 : undefined;
  if (needs !== undefined) rule.needs = needs;
  if (rule.filter === undefined && rule.site === '') return { error: 'Enter a site.' };
  // Only a rule that's on goes to Chrome: one Chrome refuses can still be turned off, and kept to fix.
  if (!rule.enabled) return rule;
  // Only a new or changed value: an edit that keeps a stored one saves, and the rule stays left out.
  const same =
    kept.scheme !== undefined &&
    kept.token !== undefined &&
    headerValue(kept as Rule) === headerValue(rule);
  if (badValue(rule) && !same) return { error: LINE_BREAK };
  const nameRefused = rule.header === undefined ? undefined : headerProblem(rule.header);
  if (nameRefused) return { error: nameRefused };
  const refused = checkFilter(urlFilterOf(rule));
  return refused ? { error: refused } : rule;
}

/**
 * The rule with its page-load ids, given from the counter at `next` the first time it has page loads, and
 * the counter after.
 */
function withPageIds(rule: Rule, next: number): [Rule, number] {
  if (!rule.pageLoads || rule.pageChromeIds) return [rule, next];
  return [{ ...rule, pageChromeIds: [next, next + 1] }, next + 2];
}

/**
 * Whether the input names its own header: only a Custom (Raw) rule can, and naming `Authorization`, in any
 * case, or nothing, is the default.
 */
function named(input: RuleInput): input is RuleInput & { header: string } {
  return (
    input.scheme === 'Raw' &&
    typeof input.header === 'string' &&
    input.header !== '' &&
    !sameHeader(input.header, undefined)
  );
}

/** A stored rule's fields this release doesn't know. */
function unknownOf(rule: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(rule).filter(([key]) => !KNOWN.has(key)));
}

/**
 * The rules with a tie decided: the winner's `order` one above the loser's. Undefined if either is gone;
 * NEWER if either is a later release's, which this release never changes.
 */
function decide(rules: Rule[], tie: TieAnswer): Rule[] | undefined | typeof NEWER {
  const loser = rules.find((rule) => rule.id === tie.loser);
  const winner = rules.find((rule) => rule.id === tie.winner);
  if (!loser || !winner) return undefined;
  if (!readable(loser) || !readable(winner)) return NEWER;
  const order = (loser.order ?? 0) + 1;
  return rules.map((rule) => (rule.id === tie.winner ? { ...rule, order } : rule));
}

/** Chrome's answer to whether it can use a regex: `declarativeNetRequest.isRegexSupported`. */
export type RegexCheck = (
  regex: string,
) => Promise<{ isSupported: boolean; reason?: string | undefined }>;

/** Why Chrome can't use a regex, in the sheet's words, from `isRegexSupported`'s reason. */
export function regexRefusal(reason: string | undefined): string {
  return reason === 'memoryLimitExceeded'
    ? "Chrome can't use this rule: its address is too long for one host only. Shorten the path."
    : "Chrome can't use this rule's address.";
}

/**
 * The regex of the rule a change adds or edits, if it has one: only an exact site does. Chrome caps a
 * regex's size, which only Chrome can measure, so the worker asks it before saving.
 */
function regexOf(change: RuleChange, rules: Rule[]): string | undefined {
  const id =
    change.type === 'ADD_RULE' || change.type === 'UPDATE_RULE'
      ? change.data.id
      : change.type === 'RESTORE_RULE'
        ? change.data.rule.id
        : undefined;
  const rule = id === undefined ? undefined : rules.find((r) => r.id === id && r.enabled);
  const condition = rule && conditionOf(rule);
  return condition && 'regexFilter' in condition ? condition.regexFilter : undefined;
}

/**
 * Saves one change from the panel and returns every rule, or the reason it was refused, with nothing
 * written. Run it inside the worker's queue. `checkRegex` asks Chrome about an exact site's regex.
 */
export async function saveChange(
  local: StorageArea,
  change: RuleChange,
  checkRegex: RegexCheck,
  now = Date.now(),
): Promise<{ saved: true; rules: Rule[] } | { saved: false; reason: string }> {
  const changed = changeRules(await getRules(local), change, await getNextChromeId(local), now);
  if ('error' in changed) return { saved: false, reason: changed.error };
  const regex = regexOf(change, changed.rules);
  if (regex !== undefined) {
    const { isSupported, reason } = await checkRegex(regex);
    if (!isSupported) return { saved: false, reason: regexRefusal(reason) };
  }
  await setRules(local, changed.rules, changed.nextChromeId);
  return { saved: true, rules: changed.rules };
}
