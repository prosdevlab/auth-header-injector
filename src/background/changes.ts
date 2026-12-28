/**
 * The panel's rule changes, one per message, applied to the stored rules. The panel sends rules in v2's
 * shape; the worker gives each new rule its `chromeId` and its dates, and keeps a rule's `order`.
 */

import type { AuthScheme, Rule } from '../shared/types';
import { type FileEntry, readFile } from './file';
import { AUTHORIZATION, headerProblem, sameHeader } from './headers';
import {
  badValue,
  chromeIdsOf,
  conditionOf,
  headerValue,
  isExact,
  MAX_RULES,
  noToken,
  overLimit,
  readable,
  savedNeedsOf,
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
  /**
   * A row's switch: only whether the rule is on, applied to the rule as stored, so a window that hasn't yet
   * seen another's edit can't write its old copy back.
   */
  | { type: 'SWITCH_RULE'; data: { id: string; enabled: boolean } }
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
const NO_TOKEN = 'Enter a token.';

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
    case 'SWITCH_RULE': {
      const before = stored.find((rule) => rule.id === change.data.id);
      if (!before) return { error: GONE };
      if (!readable(before)) return { error: NEWER };
      const rule = toStored({ ...before, enabled: change.data.enabled }, before, now);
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
  imported = false,
): Rule | { error: string } {
  if (typeof input.id !== 'string' || input.id === '') return { error: 'A rule needs an id.' };
  if (!SCHEMES.includes(input.scheme)) return { error: 'Choose a kind of token.' };
  if (typeof input.token !== 'string') return { error: 'Enter a token.' };
  const basic = input.scheme === 'Basic';
  // Only a rule that's on sends its username: an imported Basic rule has none yet (the file never holds
  // one, and the sheet asks for it with the token), and Undo for its delete must put it back as it was.
  if (basic && !input.username && input.enabled !== false) return { error: 'Enter a username.' };
  const rule: Rule = {
    id: input.id,
    chromeId: kept.chromeId,
    ...(input.label ? { label: input.label } : {}),
    ...(input.filter !== undefined
      ? { site: '', filter: input.filter }
      : { site: input.site ?? '', ...(input.path ? { path: input.path } : {}) }),
    scheme: input.scheme,
    token: input.token,
    ...(basic && input.username ? { username: input.username } : {}),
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
  const needs = savedNeedsOf(rule);
  if (needs !== undefined) rule.needs = needs;
  if (rule.filter === undefined && rule.site === '') return { error: 'Enter a site.' };
  // An imported rule arrives off, but is checked as if on: turning it on later shouldn't be refused.
  if (imported) {
    const refused = checkRule(rule);
    return refused ? { error: refused } : rule;
  }
  // Only a rule that's on goes to Chrome: one Chrome refuses can still be turned off, and kept to fix.
  if (!rule.enabled) return rule;
  // A rule on with no token would replace the site's own header with an empty one. Refused only as a step
  // into that state, so a rule already stored that way can still be edited and turned off. A Basic rule is
  // checked by its username: its password may be empty.
  const wasOnEmpty = kept.enabled === true && (kept.token ?? '').trim() === '';
  if (!basic && rule.token.trim() === '' && !wasOnEmpty) return { error: NO_TOKEN };
  // Only a new or changed value: an edit that keeps a stored one saves, and the rule stays left out.
  const same =
    kept.scheme !== undefined &&
    kept.token !== undefined &&
    headerValue(kept as Rule) === headerValue(rule);
  if (badValue(rule) && !same) return { error: LINE_BREAK };
  const refused = checkRule(rule);
  return refused ? { error: refused } : rule;
}

/**
 * Why Chrome would refuse the rule, apart from its token: its header's name, or its filter. One refused
 * rule stops them all, so a save checks a rule that's on, and an import checks every rule.
 */
function checkRule(rule: Rule): string | undefined {
  const nameRefused = rule.header === undefined ? undefined : headerProblem(rule.header);
  return nameRefused ?? checkFilter(urlFilterOf(rule));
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
    change.type === 'ADD_RULE' || change.type === 'UPDATE_RULE' || change.type === 'SWITCH_RULE'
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

/** What an import did: the rules it added, and the ones it left out, named by where they go. */
export interface ImportResult {
  added: string[];
  /** Each by where it goes and the header it sets, as a person tells two rules apart. */
  duplicates: { where: string; header: string }[];
  skipped: { where: string; reason: string }[];
}

/**
 * Where a rule goes and the header it sets: two rules alike in these are duplicates. A host is compared
 * without case (RFC 9110 4.2.3), a path with it; an exact site differs from one that covers subdomains,
 * as `samePlace` has it for ties; a header name without case, none being `Authorization`. Page loads
 * aren't compared: a rule that differs only in them is the same rule with a setting changed.
 */
function placeOf(rule: Pick<Rule, 'site' | 'path' | 'filter' | 'header' | 'exact'>): string {
  return JSON.stringify([
    rule.site.toLowerCase(),
    rule.path ?? null,
    rule.filter ?? null,
    isExact(rule),
    (rule.header ?? AUTHORIZATION).toLowerCase(),
  ]);
}

/**
 * Why an import can't be saved: it would leave more than 300 rules, on or off, so repeated imports of rules
 * that arrive off can't grow storage without end. Counted on the rules that would be added. Its first line
 * is the heading the panel shows, the second what to do.
 */
export function overImportLimit(stored: number, added: number): string | undefined {
  if (stored + added <= MAX_RULES) return undefined;
  const room = MAX_RULES - stored;
  const fit =
    room <= 0
      ? 'No more rules fit.'
      : room === 1
        ? 'Only 1 more rule fits.'
        : `Only ${room} more rules fit.`;
  const rules = added === 1 ? 'rule' : 'rules';
  return `${fit}\nThis file has ${added} new ${rules}, and Auth HI! keeps ${MAX_RULES} at most, on or off. Delete some first.`;
}

/**
 * The stored rules with a file's rules added after them, at time `now`. Each rule is checked as a save
 * checks it, without the token and username, on or off; one that fails is skipped with its reason, and one
 * already here is a duplicate, each stored rule matching one file rule. Added rules are off, with no token,
 * and each gets an id from `newId` and the next chromeIds. The 300-rule limit is
 * `overImportLimit`'s, checked once Chrome has answered for each exact site.
 */
export function importRules(
  stored: Rule[],
  entries: FileEntry[],
  next: number,
  now: number,
  newId: () => string,
): ImportResult & { rules: Rule[]; nextChromeId: number } {
  // Each stored rule meets at most one file rule at its place, so a second rule there on purpose (a tie a
  // person ordered) comes back from its export, and importing the same file again adds nothing.
  const here = new Map<string, number>();
  for (const rule of stored) here.set(placeOf(rule), (here.get(placeOf(rule)) ?? 0) + 1);
  const added: Rule[] = [];
  const duplicates: ImportResult['duplicates'] = [];
  const skipped: ImportResult['skipped'] = [];
  let counter = next;
  for (const entry of entries) {
    if ('skip' in entry) {
      skipped.push({ where: entry.where, reason: entry.skip });
      continue;
    }
    const input: RuleInput = { ...entry.rule, id: newId(), token: '', enabled: false };
    const rule = toStored(input, { chromeId: counter, createdAt: now }, now, true);
    if ('error' in rule) {
      skipped.push({ where: entry.where, reason: rule.error });
      continue;
    }
    const left = here.get(placeOf(rule)) ?? 0;
    if (left > 0) {
      here.set(placeOf(rule), left - 1);
      duplicates.push({ where: entry.where, header: rule.header ?? AUTHORIZATION });
      continue;
    }
    const [given, after] = withPageIds(rule, counter + 1);
    added.push(given);
    counter = after;
  }
  return {
    rules: [...stored, ...added],
    nextChromeId: counter,
    added: added.map((rule) => rule.id),
    duplicates,
    skipped,
  };
}

/**
 * Imports a rules file's text: reads it, adds its rules, asks Chrome about each new exact site's regex,
 * and writes the rules and the counter in one call. A rule Chrome refuses is skipped; a file refused whole,
 * or one that would leave more than 300 rules, writes nothing. Run it inside the worker's queue, so it meets the rules as they are when it runs.
 */
export async function saveImport(
  local: StorageArea,
  text: string,
  checkRegex: RegexCheck,
  now = Date.now(),
  newId: () => string = () => crypto.randomUUID(),
): Promise<({ saved: true; rules: Rule[] } & ImportResult) | { saved: false; reason: string }> {
  const file = readFile(text);
  if ('error' in file) return { saved: false, reason: file.error };
  const stored = await getRules(local);
  const imported = importRules(stored, file.entries, await getNextChromeId(local), now, newId);

  const refused = new Set<string>();
  const skipped = [...imported.skipped];
  for (const id of imported.added) {
    const rule = imported.rules.find((r) => r.id === id) as Rule;
    const condition = conditionOf(rule);
    if (!('regexFilter' in condition) || condition.regexFilter === undefined) continue;
    const { isSupported, reason } = await checkRegex(condition.regexFilter);
    if (isSupported) continue;
    refused.add(id);
    skipped.push({
      where: rule.filter ?? `${rule.site}${rule.path ?? ''}`,
      reason: regexRefusal(reason),
    });
  }
  const added = imported.added.filter((id) => !refused.has(id));
  const tooMany = overImportLimit(stored.length, added.length);
  if (tooMany) return { saved: false, reason: tooMany };
  const rules = imported.rules.filter((rule) => !refused.has(rule.id));
  if (added.length > 0) await setRules(local, rules, imported.nextChromeId);
  return { saved: true, rules, added, duplicates: imported.duplicates, skipped };
}

/**
 * Undo for an import: removes the given rules that still have no token (`noToken`: a Basic rule, no
 * username), in one write. A rule given one since, here or in another window, is kept; one already gone is
 * neither. Run it inside the
 * worker's queue, so it sees every token saved before it.
 */
export async function undoImport(
  local: StorageArea,
  ids: string[],
): Promise<{ rules: Rule[]; removed: string[]; kept: string[] }> {
  const given = new Set(ids);
  const stored = await getRules(local);
  const ours = stored.filter((rule) => given.has(rule.id));
  const removed = ours.filter(noToken).map((rule) => rule.id);
  const kept = ours.filter((rule) => !noToken(rule)).map((rule) => rule.id);
  const gone = new Set(removed);
  const rules = stored.filter((rule) => !gone.has(rule.id));
  if (removed.length > 0) await setRules(local, rules);
  return { rules, removed, kept };
}
