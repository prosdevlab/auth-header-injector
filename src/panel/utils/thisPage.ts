/**
 * "This page": what Chrome applied on the active tab, as pure functions. The store keeps a `PageCheck`;
 * `pageView` says which state to show, `matchNotes` explains two rules on one page, `lastAt` writes a time.
 */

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
 * With two rules or more on a page, a note on each, and the one Chrome uses where they both match first:
 * it says why, the others cover the rest. One rule needs no note.
 */
export const matchNotes = (matches: PageMatch[]): PageMatch[] => {
  if (matches.length < 2) return matches;
  const sorted = [...matches].sort((a, b) => byPrecedence(a.rule, b.rule));
  const [first, second] = sorted;
  if (!first || !second) return matches;
  return sorted.map((match) => ({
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

/** A time as the person's own clock writes it: "12:04", or "12:04 PM". */
export const lastAt = (at: number, locale?: string): string =>
  new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(at);
