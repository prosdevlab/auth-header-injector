/**
 * v2 rules to Chrome's declarativeNetRequest rules: the header, the filter, the order and the priorities,
 * and the ties a person should decide. Pure: no Chrome calls, no storage.
 */

import { READER, type Rule } from '../shared/types';
import { AUTHORIZATION, sameHeader, valueProblem } from './headers';
import { calculateSpecificity, readHostPattern, toUrlFilter } from './utils/patterns';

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
 * The header's value. A Basic rule's token is its password: the header carries `Basic `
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

/** Every Chrome rule id a rule holds: its `chromeId`, then its page-load ids if it was ever given them. */
export function chromeIdsOf(rule: Pick<Rule, 'chromeId' | 'pageChromeIds'>): number[] {
  return [rule.chromeId, ...(Array.isArray(rule.pageChromeIds) ? rule.pageChromeIds : [])];
}

/** Whether this release can read the rule: one made by a later release is left alone. */
export function readable(rule: Pick<Rule, 'needs'>): boolean {
  return (rule.needs ?? 1) <= READER;
}

/**
 * The reader a rule needs, from what it uses: only a rule that sets a header 2.0 can't name, or applies when
 * a page opens, needs 2.1 to read it. None means 1.
 */
export function needsOf(rule: Pick<Rule, 'header' | 'pageLoads'>): number | undefined {
  return rule.header !== undefined || rule.pageLoads === true ? 2 : undefined;
}

/**
 * The reader a saved rule needs: what `needsOf` says, or 3 while it's off with nothing to send (`noToken`),
 * as an import is until someone adds its token. 2.1 would let such a rule be turned on with an empty header,
 * replacing the site's own; a release below 3 leaves it alone instead, so after a rollback it can only be
 * deleted. A save that gives it a token works its needs out again. A rule already on with no token (only an
 * earlier release could turn one on) keeps what it uses, so after a rollback it goes on as it did.
 */
export function savedNeedsOf(
  rule: Pick<Rule, 'header' | 'pageLoads' | 'scheme' | 'token' | 'username' | 'enabled'>,
): number | undefined {
  return noToken(rule) && !rule.enabled ? 3 : needsOf(rule);
}

/**
 * Whether the rule's header value holds a line break or NUL, which Chrome refuses, and with it every
 * rule at once. A Basic password is safe: it goes in base64.
 */
export function badValue(rule: Pick<Rule, 'scheme' | 'token' | 'username'>): boolean {
  return valueProblem(headerValue(rule)) !== undefined;
}

/** The enabled rules this release can read but can't send, for their value: left out of Chrome's rules. */
export function skippedForValue(rules: Rule[]): Rule[] {
  return rules.filter((rule) => rule.enabled && readable(rule) && badValue(rule));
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

/** What Chrome matches a rule's requests against: a `urlFilter`, or for an exact site a `regexFilter`. */
export type Condition = { urlFilter: string } | { regexFilter: string };

/**
 * A rule with nothing to send yet: a Basic rule without a username, or another without a token. An imported
 * rule arrives so. A Basic password may be empty, so it doesn't count: a rule given only a username is set up.
 */
export const noToken = (rule: Pick<Rule, 'scheme' | 'token' | 'username'>): boolean =>
  rule.scheme === 'Basic' ? (rule.username ?? '').trim() === '' : rule.token.trim() === '';

/** Whether a rule names one host only, not its subdomains. Only a site rule can. */
export function isExact(rule: Pick<Rule, 'site' | 'filter' | 'exact'>): boolean {
  return rule.exact === true && rule.filter === undefined && !rule.site.startsWith('*');
}

/**
 * The condition Chrome matches a rule against. Chrome's `||` covers a host and all its subdomains, so an
 * exact site goes as a regex anchored to its host instead: `http` or `https`, the host, any port unless the
 * site names one, then the path, ending at a path boundary as `urlFilterOf` does.
 */
export function conditionOf(rule: Rule): Condition {
  return isExact(rule) ? { regexFilter: exactRegexOf(rule) } : { urlFilter: urlFilterOf(rule) };
}

/** A character that `^` matches in a filter: anything but a letter, a digit or one of `_ - . %`. */
const SEPARATOR = '(?:[^a-z0-9_.%-]|$)';

/** Text as a regex matches it literally. */
const literal = (text: string) => text.replace(/[\\.+?$(){}[\]|*^]/g, '\\$&');

function exactRegexOf(rule: Rule): string {
  const site = rule.site.toLowerCase();
  const port = /:\d+$/.test(site) ? '' : '(?::\\d+)?';
  const path = rule.path ?? '';
  const pathPart = [...path]
    .map((char) => {
      if (char === '*') return '.*';
      if (char === '^') return SEPARATOR;
      return literal(char);
    })
    .join('');
  const ending = path === '' ? '(?:[/?#]|$)' : /[\w\-.%]$/.test(path) ? SEPARATOR : '';
  return `^https?://${literal(site)}${port}${pathPart}${ending}`;
}

/**
 * How specific a rule is: host parts and path segments, from its pattern, and one more for an exact site,
 * which names less than the same site with its subdomains.
 */
export function specificityOf(rule: Rule): number {
  return calculateSpecificity(patternOf(rule)) + (isExact(rule) ? 1 : 0);
}

/**
 * Which of two rules Chrome applies when both match: the more specific rule, then the higher `order`
 * (a person's answer to a tie; none is 0), then the longer pattern, then the older rule. Never 0 for two
 * different rules created at different times.
 */
export function byPrecedence(a: Rule, b: Rule): number {
  const pa = patternOf(a);
  const pb = patternOf(b);
  return (
    specificityOf(b) - specificityOf(a) ||
    (b.order ?? 0) - (a.order ?? 0) ||
    pb.length - pa.length ||
    a.createdAt - b.createdAt
  );
}

/**
 * The Chrome rules for the enabled rules: each with its `chromeId` and its own priority, highest first in
 * precedence, so no two tie in Chrome. A rule with page loads adds two more, at the same priority: page
 * opens and same-site frames, GET only, with its `pageChromeIds`. A rule from a later release, or one whose value Chrome would
 * refuse, is left out.
 */
export function toChromeRules(rules: Rule[]): ChromeRule[] {
  const sorted = rules
    .filter((rule) => rule.enabled && readable(rule) && !badValue(rule))
    .sort(byPrecedence);
  return sorted.flatMap((rule, index) => {
    const priority = 1000 + sorted.length - index;
    const action = {
      type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
      requestHeaders: [
        {
          header: rule.header ?? AUTHORIZATION,
          operation: 'set' as chrome.declarativeNetRequest.HeaderOperation,
          value: headerValue(rule),
        },
      ],
    };
    const where = conditionOf(rule);
    const requests: ChromeRule = {
      id: rule.chromeId,
      priority,
      action,
      condition: { ...where, resourceTypes: [type('xmlhttprequest'), type('other')] },
    };
    if (!rule.pageLoads || !rule.pageChromeIds) return [requests];
    const [pageId, frameId] = rule.pageChromeIds;
    // A page opening: GET only, so a form posted from another site carries no token.
    const pages: ChromeRule = {
      id: pageId,
      priority,
      action,
      condition: {
        ...where,
        resourceTypes: [type('main_frame')],
        requestMethods: ['get' as chrome.declarativeNetRequest.RequestMethod],
      },
    };
    // A frame, only from a page on the same site (Chrome compares the request's initiator), and GET only:
    // a form posted into a frame carries no token either.
    const frames: ChromeRule = {
      id: frameId,
      priority,
      action,
      condition: {
        ...where,
        resourceTypes: [type('sub_frame')],
        requestMethods: ['get' as chrome.declarativeNetRequest.RequestMethod],
        domainType: 'firstParty' as chrome.declarativeNetRequest.DomainType,
      },
    };
    return [requests, pages, frames];
  });
}

const type = (name: string) => name as chrome.declarativeNetRequest.ResourceType;

/** Two enabled rules that can match the same request with equal standing, and the one that wins now. */
export interface Tie {
  rules: [Rule, Rule];
  winner: Rule;
}

/**
 * Pairs of enabled rules a person should order, among rules that set the same header (different headers
 * both arrive): the same `site`, `path` and `filter`, or the same
 * specificity on hosts and paths that overlap (`example.com/v1` and `api.example.com` both match
 * `api.example.com/v1`). The winner is the rule Chrome applies today. A rule from a later release isn't
 * applied, so it ties with nothing.
 */
export function findTies(rules: Rule[]): Tie[] {
  const enabled = rules.filter((rule) => rule.enabled && readable(rule));
  const ties: Tie[] = [];
  enabled.forEach((a, i) => {
    for (const b of enabled.slice(i + 1)) {
      if (!sameHeader(a.header, b.header)) continue;
      if (!samePlace(a, b) && !(sameSpecificity(a, b) && overlap(a, b))) continue;
      ties.push({ rules: [a, b], winner: byPrecedence(a, b) <= 0 ? a : b });
    }
  });
  return ties;
}

function samePlace(a: Rule, b: Rule): boolean {
  return (
    a.site === b.site && a.path === b.path && a.filter === b.filter && isExact(a) === isExact(b)
  );
}

function sameSpecificity(a: Rule, b: Rule): boolean {
  return specificityOf(a) === specificityOf(b);
}

/** Whether a site-and-path rule's requests can overlap another's. A raw filter overlaps only itself. */
function overlap(a: Rule, b: Rule): boolean {
  if (a.filter !== undefined || b.filter !== undefined) return false;
  const host = (rule: Rule) => rule.site.replace(/^\*\.?/, '').toLowerCase();
  const path = (rule: Rule) => (rule.path ?? '').replace(/\*+$/, '');
  const [ha, hb] = [host(a), host(b)];
  const [pa, pb] = [path(a), path(b)];
  // A host covers its subdomains unless its rule is exact.
  const hosts =
    ha === hb || (!isExact(b) && ha.endsWith(`.${hb}`)) || (!isExact(a) && hb.endsWith(`.${ha}`));
  return hosts && (pa.startsWith(pb) || pb.startsWith(pa));
}
