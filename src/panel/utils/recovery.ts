/**
 * Recovering from a mistake, and the first launch: deleted rows, Chrome's refusal in plain words, and what
 * an update changed. Pure.
 */

import { readable } from '@/background/rules';
import type { ApplyError, Rule, WhatsNew } from '@/shared/types';
import { nameOf } from './sheet';

/** A rule deleted while the panel is open: kept to undo, with its place in the list. */
export interface Deleted {
  rule: Rule;
  index: number;
}

export type Row = { rule: Rule; deleted: false } | { rule: Rule; deleted: true };

/** The list as shown: every rule, and each deleted one back at its place, until the panel closes. */
export const withDeleted = (rules: Rule[], deleted: Deleted[]): Row[] => {
  const live = new Set(rules.map((rule) => rule.id));
  const rows: Row[] = rules.map((rule) => ({ rule, deleted: false }));
  for (const { rule, index } of [...deleted].sort((a, b) => a.index - b.index)) {
    if (live.has(rule.id)) continue; // restored meanwhile, maybe from another window
    rows.splice(Math.min(index, rows.length), 0, { rule, deleted: true });
  }
  return rows;
};

/** Chrome's refusal, as the panel says it: the rule it named, if any, and its reason in plain words. */
export interface Refusal {
  rule?: Rule;
  reason: string;
}

/** Chrome's message, matched to what it means for the person who wrote the rule. */
const REASONS: Array<[RegExp, string]> = [
  [/non-ascii/i, "its address has a character Chrome can't use"],
  [/memory|too (long|large)/i, 'its address is too long'],
  [/rule count|exceed|too many|maximum number/i, 'there are more rules than Chrome takes'],
  [/urlFilter|regexFilter|incorrect value|invalid/i, "its address filter isn't valid"],
];

export const refusalOf = (error: ApplyError | null, rules: Rule[]): Refusal | null => {
  // Rules left out for their token aren't a refusal: the others still apply.
  if (!error || error.skippedRuleIds) return null;
  const rule = rules.find((r) => r.id === error.ruleId);
  const known = REASONS.find(([pattern]) => pattern.test(error.message));
  return { ...(rule ? { rule } : {}), reason: known ? known[1] : error.message };
};

/** The headline of the refusal card. */
export const refusalTitle = (refusal: Refusal): string =>
  refusal.rule ? `Chrome couldn't use "${nameOf(refusal.rule)}"` : "Chrome couldn't use your rules";

/** What the "What changed" card says, worked out from the rules the migration copied. */
export interface Changes {
  copied: number;
  /** Rules kept exactly as written: raw filters, which name no site to anchor. */
  asWritten: Rule[];
  /** A copied rule has a path, which now ends at a path boundary. */
  paths: boolean;
}

export const changesOf = (whatsNew: WhatsNew | null, rules: Rule[]): Changes | null => {
  if (!whatsNew) return null;
  const copied = new Set(whatsNew.ruleIds);
  const theirs = rules.filter((rule) => copied.has(rule.id));
  return {
    copied: whatsNew.ruleIds.length,
    asWritten: theirs.filter((rule) => rule.filter !== undefined),
    paths: theirs.some((rule) => rule.path !== undefined),
  };
};

/** "1 rule" or "4 rules". */
export const rulesCount = (n: number): string => `${n} ${n === 1 ? 'rule' : 'rules'}`;

/**
 * Why a rule isn't used, as its row says: made by a later release (`newer`), or left out because its token
 * has a line break (`skipped`). Undefined for a rule in use, or simply off.
 */
export type Unused = 'newer' | 'skipped';

export const unusedOf = (rule: Rule, skippedIds: readonly string[]): Unused | undefined =>
  !readable(rule) ? 'newer' : skippedIds.includes(rule.id) ? 'skipped' : undefined;

/** The rules the header counts as adding headers: on, readable, and not left out. */
export const inUse = (rules: Rule[], skippedIds: readonly string[]): number =>
  rules.filter((rule) => rule.enabled && unusedOf(rule, skippedIds) === undefined).length;

/** The ids of the rules left out for their token, from the stored apply error. */
export const skippedIdsOf = (error: ApplyError | null): string[] => error?.skippedRuleIds ?? [];

/** The rules left out for their token that are still listed, in list order. */
export const skippedRules = (rules: Rule[], skippedIds: readonly string[]): Rule[] =>
  rules.filter((rule) => readable(rule) && skippedIds.includes(rule.id));

/** The line-break notice's heading: one rule by name, or how many. */
export const skippedTitle = (skipped: Rule[]): string => {
  const [only] = skipped;
  return skipped.length === 1 && only
    ? `"${nameOf(only)}" isn't sent: its token has a line break`
    : `${skipped.length} rules aren't sent: their tokens have line breaks`;
};

/** Names in quotes, as a sentence lists them: "A", "A" and "B", or "A", "B" and "C". */
export const namesText = (rules: Rule[]): string => {
  const names = rules.map((rule) => `"${nameOf(rule)}"`);
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
};
