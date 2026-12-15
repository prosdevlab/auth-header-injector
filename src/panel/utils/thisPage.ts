/**
 * "This page": what Chrome applied on the active tab, as pure functions. The store keeps a `PageCheck`;
 * `pageView` says which state to show, `matchNotes` explains two rules on one page, `lastAt` writes a time.
 */

import { AUTHORIZATION, sameHeader } from '@/background/headers';
import type { MatchedResult } from '@/background/matched';
import { byPrecedence, patternOf } from '@/background/rules';
import type { Rule } from '@/shared/types';
import { nameOf, whyFirst } from './sheet';
import { isRestricted } from './tab';

/** The active tab, as far as "This page" needs it. */
export interface PageTab {
  id: number;
  url: string;
}

/** What the panel knows about the active tab's record. */
export type PageCheck =
  | { kind: 'no-tab' }
  /** One of Chrome's own pages: no extension changes its requests. */
  | { kind: 'chrome'; tab: PageTab }
  /** A tab not asked about yet: after a switch, so no call to Chrome is spent. */
  | { kind: 'unchecked'; tab: PageTab }
  | { kind: 'checked'; tab: PageTab; result: MatchedResult };

/** The record to start from for a tab: a Chrome page, or not asked about yet. */
export const uncheckedFor = (tab: PageTab | null): PageCheck => {
  if (!tab) return { kind: 'no-tab' };
  return isRestricted(tab.url) ? { kind: 'chrome', tab } : { kind: 'unchecked', tab };
};

/**
 * After the active tab changed or moved to another address: the new record, or null if it is the tab and
 * address already shown, whose record still holds.
 */
export const afterTabChange = (
  shown: PageCheck | undefined,
  tab: PageTab | null,
): PageCheck | null => {
  const same =
    shown && 'tab' in shown && tab && shown.tab.id === tab.id && shown.tab.url === tab.url;
  return same ? null : uncheckedFor(tab);
};

/** The address as "This page" names it: the host, or a Chrome page's whole address. */
export const placeOf = (url: string): string => {
  if (isRestricted(url)) return url.replace(/[?#].*$/, '').replace(/\/$/, '');
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** One rule Chrome applied, as the panel lists it. */
export interface PageMatch {
  rule: Rule;
  at: number;
  /** With two rules or more: why this one is used where it is. */
  note?: string;
}

export type PageView =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'chrome'; place: string }
  | { kind: 'unchecked'; place: string }
  | { kind: 'failed'; place: string }
  | { kind: 'empty'; place: string }
  | { kind: 'matches'; place: string; matches: PageMatch[] };

/**
 * Which state "This page" shows. Off hides it: nothing is added, and the switch says so. Each matched
 * rule is shown as it is saved now, and a rule deleted since is left out.
 */
export const pageView = (
  enabled: boolean,
  check: PageCheck | 'loading' | 'failed',
  rules: Rule[],
): PageView => {
  if (!enabled || check === 'loading') return enabled ? { kind: 'loading' } : { kind: 'hidden' };
  if (check === 'failed') return { kind: 'failed', place: '' };
  if (check.kind === 'no-tab') return { kind: 'hidden' };
  const place = placeOf(check.tab.url);
  if (check.kind === 'chrome') return { kind: 'chrome', place };
  if (check.kind === 'unchecked') return { kind: 'unchecked', place };
  if (check.result.status === 'quota') return { kind: 'failed', place };
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  const matches = check.result.matches.flatMap(({ rule, at }) => {
    const now = byId.get(rule.id);
    return now ? [{ rule: now, at }] : [];
  });
  if (matches.length === 0) return { kind: 'empty', place };
  return { kind: 'matches', place, matches: matchNotes(matches) };
};

/**
 * Rules on a page grouped by the header they set, as Chrome applies them: different headers are all sent,
 * so only rules setting the same one compete. In a group of two or more, a note on each, and the one Chrome
 * uses where they both match first: it says why, the others cover the rest. A rule alone needs no note.
 */
export const matchNotes = (matches: PageMatch[]): PageMatch[] => {
  const sorted = [...matches].sort((a, b) => byPrecedence(a.rule, b.rule));
  const same = (a: PageMatch, b: PageMatch) => sameHeader(a.rule.header, b.rule.header);
  // Each header's first rule leads its group, in the order Chrome ranks them.
  const leads = sorted.filter((match, i) => sorted.findIndex((m) => same(m, match)) === i);
  return leads.flatMap((lead) => noted(sorted.filter((match) => same(match, lead))));
};

const noted = (group: PageMatch[]): PageMatch[] => {
  const [first, second] = group;
  if (!first || !second) return group;
  return group.map((match) => ({
    ...match,
    note:
      match.rule.id === first.rule.id
        ? firstNote(first.rule, second.rule)
        : "For the site's other addresses.",
  }));
};

const firstNote = (first: Rule, second: Rule): string => {
  switch (whyFirst(first, second)) {
    case 'more specific':
      return first.path
        ? `Path ${first.path}: the longer path wins where both match.`
        : `${patternOf(first)}: the more specific rule wins where both match.`;
    case 'chosen when both match':
      return `You chose ${nameOf(first)} to win where both match.`;
    case 'the longer pattern':
      return 'The longer pattern wins where both match.';
    default:
      return 'The older rule wins where both match.';
  }
};

/**
 * The header an entry says it added. Chrome's record names the rule, not the header: a rule changed since
 * the match may have sent another, so it says "the header" then.
 */
export const headerAdded = (rule: Rule, at: number): string =>
  rule.updatedAt > at ? 'the header' : (rule.header ?? AUTHORIZATION);

/** A time as the person's own clock writes it: "12:04", or "12:04 PM". */
export const lastAt = (at: number, locale?: string): string =>
  new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(at);
