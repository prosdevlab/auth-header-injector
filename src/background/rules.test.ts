import { describe, expect, it } from 'vitest';
import { type AuthScheme, READER, type Rule } from '@/shared/types';
import {
  badValue,
  conditionOf,
  findTies,
  headerValue,
  isExact,
  patternOf,
  readable,
  skippedForValue,
  toChromeRules,
  urlFilterOf,
} from './rules';
import { fromV1 } from './storage';
import { covers } from './utils/filters';

let nextId = 1;
/** A v2 rule from a pattern, as the panel saves it. */
const rule = (
  id: string,
  pattern: string,
  extra: { scheme?: AuthScheme; enabled?: boolean; createdAt?: number } = {},
): Rule =>
  fromV1(
    {
      id,
      pattern,
      token: `token-${id}`,
      scheme: extra.scheme ?? 'Bearer',
      enabled: extra.enabled ?? true,
      createdAt: extra.createdAt ?? 1,
      updatedAt: 1,
    },
    nextId++,
  );

const byFilter = (rules: Rule[]) =>
  new Map(toChromeRules(rules).map((r) => [r.condition.urlFilter, r]));

describe('toChromeRules', () => {
  // was: should enable interceptor with auth rules from storage
  it('builds one Chrome rule per enabled rule, with its chromeId, anchored filter and header', () => {
    const rules = [rule('1', '*.example.com'), rule('2', 'api.test.com')];

    const chrome = toChromeRules(rules);

    expect(chrome).toHaveLength(2);
    const api = chrome.find((r) => r.condition.urlFilter === '||api.test.com^');
    const wildcard = chrome.find((r) => r.condition.urlFilter === '||example.com^');
    expect(api?.id).toBe(rules[1]?.chromeId);
    expect(wildcard?.id).toBe(rules[0]?.chromeId);
    expect(api?.action.requestHeaders?.[0]).toEqual({
      header: 'Authorization',
      operation: 'set',
      value: 'Bearer token-2',
    });
    expect(api?.condition.resourceTypes).toEqual(['xmlhttprequest', 'other']);
  });

  // was: should use Bearer scheme by default / Raw / Basic / multiple rules with different schemes
  it.each([
    ['Bearer', 'Bearer abc123'],
    ['Raw', 'abc123'],
  ] as const)('sends a %s rule as %j', (scheme, value) => {
    expect(headerValue({ scheme, token: 'abc123' })).toBe(value);
    const [built] = toChromeRules([{ ...rule('1', 'a.com'), scheme, token: 'abc123' }]);
    expect(built?.action.requestHeaders?.[0]?.value).toBe(value);
  });

  it.each([
    ['Aladdin', 'open sesame', 'Basic QWxhZGRpbjpvcGVuIHNlc2FtZQ=='], // RFC 7617's example
    ['test', '123£', 'Basic dGVzdDoxMjPCow=='], // RFC 7617's UTF-8 example
    ['key-only', '', 'Basic a2V5LW9ubHk6'],
  ])(
    'sends a Basic rule for %j as the base64 of username:password, from UTF-8',
    (username, token, value) => {
      expect(headerValue({ scheme: 'Basic', username, token })).toBe(value);
      const [built] = toChromeRules([{ ...rule('1', 'a.com'), scheme: 'Basic', username, token }]);
      expect(built?.action.requestHeaders?.[0]?.value).toBe(value);
    },
  );

  // was: should filter out disabled rules
  it('leaves out disabled rules', () => {
    const chrome = toChromeRules([rule('on', 'a.com'), rule('off', 'b.com', { enabled: false })]);
    expect(chrome.map((r) => r.condition.urlFilter)).toEqual(['||a.com^']);
  });

  // was: should handle empty rules
  it('builds nothing from no rules', () => {
    expect(toChromeRules([])).toEqual([]);
  });

  // was: should assign priorities based on pattern specificity; should sort rules by specificity
  it('gives the more specific pattern the higher priority, whatever order they are stored in', () => {
    const rules = [
      rule('wide', '*.com'),
      rule('narrow', 'api.staging.com'),
      rule('mid', '*.api.com'),
    ];
    for (const order of [rules, [...rules].reverse()]) {
      const p = byFilter(order);
      expect(p.get('||api.staging.com^')?.priority).toBeGreaterThan(
        p.get('||api.com^')?.priority ?? 0,
      );
      expect(p.get('||api.com^')?.priority).toBeGreaterThan(p.get('||com^')?.priority ?? 0);
    }
  });

  // was: when rules overlap › gives a rule with a path priority over its site
  it('gives a rule with a path priority over its site', () => {
    const p = byFilter([rule('site', 'api.example.com'), rule('path', 'api.example.com/v1/users')]);
    expect(p.get('||api.example.com/v1/users^')?.priority).toBeGreaterThan(
      p.get('||api.example.com^')?.priority ?? 0,
    );
  });

  // was: when rules overlap › never gives two rules the same priority, whatever order they are stored in
  it('never gives two rules the same priority, whatever order they are stored in', () => {
    const a = rule('a', 'one.example.com', { createdAt: 1 });
    const b = rule('b', 'two.example.com', { createdAt: 2 });
    const first = byFilter([a, b]);
    const second = byFilter([b, a]);
    expect(new Set([...first.values()].map((r) => r.priority)).size).toBe(2);
    expect(second).toEqual(first);
  });

  it('gives the older rule the higher priority when two name the same place', () => {
    const older = rule('older', 'a.com', { createdAt: 1 });
    const newer = rule('newer', 'a.com', { createdAt: 2 });
    const [first] = toChromeRules([newer, older]);
    expect(first?.id).toBe(older.chromeId);
  });

  it('keeps a typed scheme pattern anchored, as 0.1.3 did', () => {
    const built = toChromeRules([rule('1', 'https://api.example.com/v1')]);
    expect(built[0]?.condition.urlFilter).toBe('|https://api.example.com/v1');
  });
});

describe('urlFilterOf', () => {
  it.each([
    ['a host', 'api.example.com', '||api.example.com^'],
    ['a path', 'api.example.com/admin', '||api.example.com/admin^'],
    ['a path ending in /', 'api.example.com/api/', '||api.example.com/api/'],
    ['a path ending in *', 'api.example.com/api/*', '||api.example.com/api/*'],
    ['a path ending in a digit', 'api.example.com/v1', '||api.example.com/v1^'],
    ['a raw filter, as typed', '||api.example.com/admin', '||api.example.com/admin'],
    ['a scheme pattern, as 0.1.3 anchored it', 'https://a.com/admin', '|https://a.com/admin'],
  ])('ends %s at a path boundary only when it is a site and path', (_label, pattern, filter) => {
    expect(urlFilterOf(rule('1', pattern))).toBe(filter);
  });
});

describe('patternOf', () => {
  it.each(['a.com', 'a.com/v1', '*.a.com', 'https://a.com', '||a.com^'])('gives back %s', (p) => {
    expect(patternOf(rule('1', p))).toBe(p);
  });
});

describe('findTies', () => {
  const ids = (rules: Rule[]) =>
    findTies(rules).map((t) => [...t.rules.map((r) => r.id), t.winner.id]);

  it('reports two enabled rules for the same place, the older winning', () => {
    const rules = [
      rule('new', 'a.com/v1', { createdAt: 2 }),
      rule('old', 'a.com/v1', { createdAt: 1 }),
    ];
    expect(ids(rules)).toEqual([['new', 'old', 'old']]);
  });

  it('reports equally specific rules whose hosts and paths overlap, with the one Chrome applies', () => {
    // Both match api.example.com/v1/...; both score 30; the longer pattern wins today.
    const rules = [rule('path', 'example.com/v1'), rule('host', 'api.example.com')];
    expect(ids(rules)).toEqual([['path', 'host', 'host']]);
  });

  it("lets a tie's answer decide: the higher order wins, over age and over pattern length", () => {
    const same = [
      rule('new', 'a.com/v1', { createdAt: 2 }),
      { ...rule('old', 'a.com/v1', { createdAt: 1 }), order: 0 },
    ];
    same[0] = { ...(same[0] as Rule), order: 1 };
    expect(ids(same)).toEqual([['new', 'old', 'new']]);
    const overlapping = [
      { ...rule('path', 'example.com/v1'), order: 1 },
      rule('host', 'api.example.com'),
    ];
    expect(ids(overlapping)).toEqual([['path', 'host', 'path']]);
    // Chrome gets the same answer: the winner has the higher priority.
    const [first] = toChromeRules(overlapping);
    expect(first?.id).toBe(overlapping[0]?.chromeId);
  });

  it('never lets order outrank specificity', () => {
    const rules = [{ ...rule('broad', 'a.com'), order: 5 }, rule('narrow', 'a.com/v1')];
    expect(toChromeRules(rules)[0]?.id).toBe(rules[1]?.chromeId);
  });

  it.each([
    ['different hosts', 'one.example.com', 'two.example.com'],
    ['different paths', 'a.com/v1', 'a.com/v2'],
    ['different specificity', 'a.com', 'api.a.com'],
    ['raw filters', '|https://a.com/x', '|https://a.com/y'],
  ])('reports no tie for %s', (_label, a, b) => {
    expect(findTies([rule('a', a), rule('b', b)])).toEqual([]);
  });

  it('ignores disabled rules', () => {
    expect(findTies([rule('a', 'a.com'), rule('b', 'a.com', { enabled: false })])).toEqual([]);
  });

  it('treats a wildcard host as its domain', () => {
    // *.a.com/v1 (20 + 10 - 1) never equals api.a.com (30): no tie. Same place still ties.
    expect(ids([rule('w', '*.a.com'), rule('w2', '*.a.com')])).toEqual([['w', 'w2', 'w']]);
  });
});

describe('an exact site', () => {
  const exact = (id: string, pattern: string, extra = {}): Rule => ({
    ...rule(id, pattern, extra),
    exact: true,
  });

  it.each([
    ['api.a.com', '^https?://api\\.a\\.com(?::\\d+)?(?:[/?#]|$)'],
    ['localhost:8080', '^https?://localhost:8080(?:[/?#]|$)'],
    ['a.com/admin', '^https?://a\\.com(?::\\d+)?/admin(?:[^a-z0-9_.%-]|$)'],
    ['a.com/api/', '^https?://a\\.com(?::\\d+)?/api/'],
    ['a.com/*/v1', '^https?://a\\.com(?::\\d+)?/.*/v1(?:[^a-z0-9_.%-]|$)'],
  ])('sends %s to Chrome as a regex anchored to its host', (pattern, regexFilter) => {
    expect(conditionOf(exact('1', pattern))).toEqual({ regexFilter });
    expect(toChromeRules([exact('1', pattern)])[0]?.condition).toMatchObject({ regexFilter });
  });

  it.each([
    ['api.a.com', 'https://api.a.com/x', true],
    ['api.a.com', 'http://api.a.com:8443/', true],
    ['api.a.com', 'https://v2.api.a.com/x', false],
    ['api.a.com', 'https://api.a.com.happiness.com/', false],
    ['api.a.com', 'https://happiness.com/?u=https://api.a.com/', false],
    ['localhost:8080', 'http://localhost:9090/', false],
    ['a.com', 'https://a.community/', false],
    ['a.com/admin', 'https://a.community/admin', false],
    ['localhost:8080', 'http://localhost:80801/', false],
    ['a.com/admin', 'https://a.com/admin/users', true],
    ['a.com/admin', 'https://a.com/administrator', false],
    ['a.com/admin', 'https://A.COM/Admin?x=1', true],
  ])('%s covers %s: %s', (pattern, address, expected) => {
    expect(covers(conditionOf(exact('1', pattern)), address)).toBe(expected);
  });

  it('covers subdomains without the flag, as 0.1.x did', () => {
    expect(covers(conditionOf(rule('1', 'api.a.com')), 'https://v2.api.a.com/x')).toBe(true);
  });

  it('means nothing on a wildcard site or a raw filter', () => {
    expect(isExact(exact('w', '*.a.com'))).toBe(false);
    expect(isExact(exact('f', '|https://a.com'))).toBe(false);
    expect(conditionOf(exact('w', '*.a.com'))).toEqual({ urlFilter: '||a.com^' });
  });

  it('wins over the same site with its subdomains, without a tie to decide', () => {
    const rules = [
      rule('wide', 'a.com', { createdAt: 1 }),
      exact('exact', 'a.com', { createdAt: 2 }),
    ];
    expect(findTies(rules)).toEqual([]);
    expect(toChromeRules(rules)[0]?.id).toBe(rules[1]?.chromeId);
  });

  it('overlaps only its own host', () => {
    // A subdomain rule for a.com reaches api.a.com; an exact a.com rule doesn't.
    expect(findTies([exact('e', 'a.com/v1'), rule('s', 'api.a.com')])).toEqual([]);
    const both = [exact('e', 'api.a.com'), exact('e2', 'api.a.com')];
    expect(findTies(both).map((t) => t.winner.id)).toEqual(['e']);
  });
});

describe('rules this release leaves alone', () => {
  it('reads a rule with no needs, or needs up to READER, and not one that needs a later release', () => {
    expect(READER).toBe(3);
    expect(readable({})).toBe(true);
    expect(readable({ needs: 1 })).toBe(true);
    expect(readable({ needs: 2 })).toBe(true);
    expect(readable({ needs: 3 })).toBe(true);
    expect(readable({ needs: READER + 1 })).toBe(false);
  });

  it('finds a line break or NUL in the header value; a Basic password goes in base64', () => {
    const value = (scheme: AuthScheme, token: string) =>
      badValue({ scheme, token, username: 'me' });
    for (const bad of ['a\nb', 'a\rb', 'a\0b']) {
      expect(value('Bearer', bad)).toBe(true);
      expect(value('Raw', bad)).toBe(true);
      expect(value('Basic', bad)).toBe(false);
    }
    expect(value('Bearer', 'a b\tc')).toBe(false);
  });

  it('sends neither to Chrome, and keeps the others', () => {
    const later = { ...rule('later', 'a.com'), needs: READER + 1, header: 'X-Api-Key' } as Rule;
    const broken = { ...rule('broken', 'b.com'), token: 'one\ntwo' };
    const fine = rule('fine', 'c.com');

    expect(toChromeRules([later, broken, fine]).map((r) => r.id)).toEqual([fine.chromeId]);
    expect(skippedForValue([later, broken, fine])).toEqual([broken]);
    expect(skippedForValue([{ ...broken, enabled: false }])).toEqual([]);
  });
});

describe("ties with a later release's rule", () => {
  it('leaves it out: it is never applied, so it ties with nothing', () => {
    const later = { ...rule('later', 'a.com'), needs: READER + 1 } as Rule;
    expect(findTies([rule('a', 'a.com'), later])).toEqual([]);
  });
});

describe('a rule that names its header', () => {
  const named = (id: string, pattern: string, header: string): Rule => ({
    ...rule(id, pattern, { scheme: 'Raw' }),
    header,
    needs: 2,
  });

  it('sets that header in Chrome; a rule without one sets Authorization', () => {
    const headers = toChromeRules([named('a', 'a.com', 'X-Api-Key'), rule('b', 'b.com')]).map(
      (r) => r.action.requestHeaders?.[0]?.header,
    );
    expect(headers).toEqual(['X-Api-Key', 'Authorization']);
  });

  it('ties only with a rule that sets the same header, without case', () => {
    const ids = (rules: Rule[]) => findTies(rules).map((t) => t.rules.map((r) => r.id));
    expect(ids([named('a', 'a.com', 'X-Api-Key'), rule('b', 'a.com')])).toEqual([]);
    expect(ids([named('a', 'a.com', 'X-A'), named('b', 'a.com', 'X-B')])).toEqual([]);
    expect(ids([named('a', 'a.com', 'x-api-key'), named('b', 'a.com', 'X-API-KEY')])).toEqual([
      ['a', 'b'],
    ]);
    expect(ids([named('a', 'a.com', 'authorization'), rule('b', 'a.com')])).toEqual([['a', 'b']]);
  });
});

describe('a rule with page loads', () => {
  const paged = (id: string, pattern: string): Rule => ({
    ...rule(id, pattern),
    pageLoads: true,
    needs: 2,
    pageChromeIds: [900, 901],
  });

  it('is three Chrome rules at one priority: requests, GET page opens, and same-site frames', () => {
    const [requests, pages, frames, ...rest] = toChromeRules([paged('p', 'a.com')]);
    expect(rest).toEqual([]);
    expect(new Set([requests, pages, frames].map((r) => r?.priority)).size).toBe(1);
    expect(pages).toMatchObject({
      id: 900,
      condition: { urlFilter: '||a.com^', resourceTypes: ['main_frame'], requestMethods: ['get'] },
    });
    expect(frames).toMatchObject({
      id: 901,
      condition: {
        urlFilter: '||a.com^',
        resourceTypes: ['sub_frame'],
        requestMethods: ['get'],
        domainType: 'firstParty',
      },
    });
    expect(requests?.condition.resourceTypes).toEqual(['xmlhttprequest', 'other']);
    expect(pages?.action).toEqual(requests?.action);
  });

  it('is one Chrome rule once page loads is off, though it keeps its ids', () => {
    const { pageLoads: _off, ...off } = paged('p', 'a.com');
    expect(toChromeRules([off]).map((r) => r.id)).toEqual([off.chromeId]);
  });
});
