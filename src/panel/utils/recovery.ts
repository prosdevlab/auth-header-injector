/**
 * Recovering from a mistake, and the first launch: deleted rows, Chrome's refusal in plain words, and what
 * an update changed. Pure.
 */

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
  if (!error) return null;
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
