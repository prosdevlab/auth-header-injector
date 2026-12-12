/**
 * v2 rules to Chrome's declarativeNetRequest rules: the header, the filter, the order and the priorities,
 * and the ties a person should decide. Pure: no Chrome calls, no storage.
 */

import type { Rule } from '../shared/types';
import { calculateSpecificity, readHostPattern, toUrlFilter } from './utils/requestTracking';

type ChromeRule = chrome.declarativeNetRequest.Rule;

/** The most enabled rules applied at once, as in 0.1.x. */
export const MAX_RULES = 300;

/**
 * Why a change can't be saved: it would leave more than MAX_RULES enabled rules, and more than before.
 * A change that adds no enabled rule is never refused, so nothing already working stops.
 */
export function overLimit(before: Rule[], after: Rule[]): string | undefined {
  const enabled = (rules: Rule[]) => rules.filter((rule) => rule.enabled).length;
  const count = enabled(after);
  if (count <= MAX_RULES || count <= enabled(before)) return undefined;
  return `Chrome applies at most ${MAX_RULES} rules at once. Turn one off or delete one first.`;
}

/**
 * The Authorization header's value. A Basic rule's token is its password: the header carries `Basic `
 * and the base64 of `username:password`, from their UTF-8 bytes.
 */
export function headerValue(rule: Pick<Rule, 'scheme' | 'token' | 'username'>): string {
  switch (rule.scheme) {
    case 'Raw':
      return rule.token;
    case 'Basic':
      return `Basic ${base64(`${rule.username ?? ''}:${rule.token}`)}`;
    default:
      return `Bearer ${rule.token}`;
  }
}

function base64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Where a typed pattern points: a plain host and optional path become `site` and `path`; anything else
 * (a scheme, a leading `|`, a wildcard in the middle) is kept whole as a raw `filter`, with an empty site.
 */
export function whereOf(pattern: string): Pick<Rule, 'site' | 'path' | 'filter'> {
  return readHostPattern(pattern) ?? { site: '', filter: pattern };
}

/** The pattern a rule names: its `filter`, or its `site` and `path` joined, as it was typed. */
export function patternOf(rule: Rule): string {
  return rule.filter ?? `${rule.site}${rule.path ?? ''}`;
}

/**
 * The filter Chrome matches a rule's requests against. A raw `filter` is anchored as 0.1.3 did and is
 * otherwise as typed. A `site` is anchored to its domain; a `path` ends at a path boundary, so `/admin`
 * matches `/admin` and `/admin/users` but not `/administrator`. A path that already ends in `/` or `*`
 * is left open: `/api/` still matches `/api/users`.
 */
export function urlFilterOf(rule: Rule): string {
  const filter = toUrlFilter(patternOf(rule));
  if (rule.filter !== undefined || rule.path === undefined) return filter;
  // `^` matches a separator or the end of the address: anything but a letter, digit or `_ - . %`.
  return /[\w\-.%]$/.test(rule.path) ? `${filter}^` : filter;
}

/**
 * Which of two rules Chrome applies when both match: the more specific pattern, then the higher `order`
 * (a person's answer to a tie; none is 0), then the longer pattern, then the older rule. Never 0 for two
 * different rules created at different times.
 */
export function byPrecedence(a: Rule, b: Rule): number {
  const pa = patternOf(a);
  const pb = patternOf(b);
  return (
    calculateSpecificity(pb) - calculateSpecificity(pa) ||
    (b.order ?? 0) - (a.order ?? 0) ||
    pb.length - pa.length ||
    a.createdAt - b.createdAt
  );
}

/**
 * The Chrome rules for the enabled rules: each with its `chromeId` and its own priority, highest first in
 * precedence, so no two tie in Chrome.
 */
export function toChromeRules(rules: Rule[]): ChromeRule[] {
  const sorted = rules.filter((rule) => rule.enabled).sort(byPrecedence);
  return sorted.map((rule, index) => ({
    id: rule.chromeId,
    priority: 1000 + sorted.length - index,
    action: {
      type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
      requestHeaders: [
        {
          header: 'Authorization',
          operation: 'set' as chrome.declarativeNetRequest.HeaderOperation,
          value: headerValue(rule),
        },
      ],
    },
    condition: {
      urlFilter: urlFilterOf(rule),
      resourceTypes: [
        'xmlhttprequest' as chrome.declarativeNetRequest.ResourceType,
        'other' as chrome.declarativeNetRequest.ResourceType,
      ],
    },
  }));
}

/** Two enabled rules that can match the same request with equal standing, and the one that wins now. */
export interface Tie {
  rules: [Rule, Rule];
  winner: Rule;
}

/**
 * Pairs of enabled rules a person should order: the same `site`, `path` and `filter`, or the same
 * specificity on hosts and paths that overlap (`example.com/v1` and `api.example.com` both match
 * `api.example.com/v1`). The winner is the rule Chrome applies today.
 */
export function findTies(rules: Rule[]): Tie[] {
  const enabled = rules.filter((rule) => rule.enabled);
  const ties: Tie[] = [];
  enabled.forEach((a, i) => {
    for (const b of enabled.slice(i + 1)) {
      if (!samePlace(a, b) && !(sameSpecificity(a, b) && overlap(a, b))) continue;
      ties.push({ rules: [a, b], winner: byPrecedence(a, b) <= 0 ? a : b });
    }
  });
  return ties;
}

function samePlace(a: Rule, b: Rule): boolean {
  return a.site === b.site && a.path === b.path && a.filter === b.filter;
}

function sameSpecificity(a: Rule, b: Rule): boolean {
  return calculateSpecificity(patternOf(a)) === calculateSpecificity(patternOf(b));
}

/** Whether a site-and-path rule's requests can overlap another's. A raw filter overlaps only itself. */
function overlap(a: Rule, b: Rule): boolean {
  if (a.filter !== undefined || b.filter !== undefined) return false;
  const host = (rule: Rule) => rule.site.replace(/^\*\.?/, '').toLowerCase();
  const path = (rule: Rule) => (rule.path ?? '').replace(/\*+$/, '');
  const [ha, hb] = [host(a), host(b)];
  const [pa, pb] = [path(a), path(b)];
  const hosts = ha === hb || ha.endsWith(`.${hb}`) || hb.endsWith(`.${ha}`);
  return hosts && (pa.startsWith(pb) || pb.startsWith(pa));
}
