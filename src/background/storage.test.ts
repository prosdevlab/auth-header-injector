import { describe, expect, it, vi } from 'vitest';
import type { AuthRule, Rule } from '@/shared/types';
import { headerValue } from './rules';
import {
  forgetStats,
  fromV1,
  getEnabled,
  getNextChromeId,
  migrate,
  type StorageArea,
  setRules,
} from './storage';
import { toUrlFilter } from './utils/patterns';
import { createQueue, once } from './utils/serial';

/** An in-memory storage area, answering the way chrome.storage does. */
function area(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = structuredClone(initial);
  const store = {
    data,
    get: vi.fn(async (keys: string | string[]) =>
      Object.fromEntries(
        [keys]
          .flat()
          .filter((key) => key in data)
          .map((key) => [key, structuredClone(data[key])]),
      ),
    ),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(data, structuredClone(items));
    }),
  };
  return store satisfies StorageArea;
}

const v1 = (id: string, pattern: string, extra: Partial<AuthRule> = {}): AuthRule => ({
  id,
  pattern,
  token: `token-${id}`,
  scheme: 'Bearer',
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

/** The urlFilter a v2 rule names, as the worker builds it. */
const filterOf = (rule: Rule) => toUrlFilter(rule.filter ?? `${rule.site}${rule.path ?? ''}`);

describe('fromV1', () => {
  it.each([
    ['a host', 'api.example.com', { site: 'api.example.com' }],
    ['a host and path', 'api.example.com/v1/users', { site: 'api.example.com', path: '/v1/users' }],
    ['a wildcard host', '*.example.com', { site: '*.example.com' }],
    ['a host with a port', 'localhost:3000/api', { site: 'localhost:3000', path: '/api' }],
    ['a path ending in a wildcard', 'api.example.com/*', { site: 'api.example.com', path: '/*' }],
    ['a scheme', 'https://api.example.com/v1', { site: '', filter: 'https://api.example.com/v1' }],
    ['a wildcard scheme', '*://api.example.com', { site: '', filter: '*://api.example.com' }],
    ['an anchored filter', '||api.example.com^', { site: '', filter: '||api.example.com^' }],
    ['a wildcard inside the host', 'api.*.example.com', { site: '', filter: 'api.*.example.com' }],
  ])('keeps what %s matches', (_form, pattern, where) => {
    const rule = fromV1(v1('1', pattern), 7);
    expect(rule).toMatchObject(where);
    if (!('path' in where)) expect(rule.path).toBeUndefined();
    if (!('filter' in where)) expect(rule.filter).toBeUndefined();
    expect(filterOf(rule)).toBe(toUrlFilter(pattern));
  });

  it('sends the same header value for every scheme, a rule with no scheme staying Bearer', () => {
    const { scheme: _none, ...noScheme } = v1('1', 'a.com'); // as v1 stored rules saved before schemes
    const header = (rule: Rule) => headerValue(rule);
    expect(header(fromV1(noScheme, 1))).toBe('Bearer token-1');
    expect(fromV1(noScheme, 1).scheme).toBe('Bearer');
    expect(header(fromV1(v1('2', 'a.com', { scheme: 'Bearer' }), 1))).toBe('Bearer token-2');
    expect(header(fromV1(v1('3', 'a.com', { scheme: 'Raw' }), 1))).toBe('token-3');
  });

  // v2's Basic is built from a username and password; v1's token was already encoded.
  it('moves a Basic rule to "As is" with the same header, byte for byte', () => {
    const rule = fromV1(v1('b', 'a.com', { scheme: 'Basic', token: 'dXNlcjpwYXNz' }), 1);
    expect(rule.scheme).toBe('Raw');
    expect(headerValue(rule)).toBe('Basic dXNlcjpwYXNz');
  });

  it('keeps the id, label, token, state and dates, and takes the chromeId given', () => {
    const rule = fromV1(
      v1('abc', 'a.com', { label: 'Staging', enabled: false, createdAt: 5, updatedAt: 6 }),
      42,
    );
    expect(rule).toEqual({
      id: 'abc',
      chromeId: 42,
      label: 'Staging',
      site: 'a.com',
      scheme: 'Bearer',
      token: 'token-abc',
      enabled: false,
      createdAt: 5,
      updatedAt: 6,
    });
  });
});

describe('getEnabled', () => {
  it.each([
    [undefined, true],
    [true, true],
    [false, false],
  ])('reads %s as %s', async (stored, expected) => {
    const local = area(stored === undefined ? {} : { enabled_v2: stored });
    expect(await getEnabled(local)).toBe(expected);
  });
});

describe('getNextChromeId', () => {
  it('never gives an id a stored rule holds, even if the counter is behind', async () => {
    const local = area({ next_chrome_id_v2: 2, rules_v2: [fromV1(v1('1', 'a.com'), 9)] });
    expect(await getNextChromeId(local)).toBe(10);
  });

  it('never gives a page-load id a stored rule holds', async () => {
    const paged = {
      ...fromV1(v1('1', 'a.com'), 3),
      pageLoads: true as const,
      pageChromeIds: [20, 21] as [number, number],
    };
    const local = area({ next_chrome_id_v2: 4, rules_v2: [paged] });
    expect(await getNextChromeId(local)).toBe(22);
  });
});

describe('migrate', () => {
  const synced = (rules: AuthRule[], enabled?: boolean) =>
    area(
      enabled === undefined
        ? { auth_rules: rules }
        : { auth_rules: rules, extension_enabled: enabled },
    );

  it('copies the rules, switch, counter, marker and what it copied in one set, and never writes sync', async () => {
    const local = area();
    const sync = synced([v1('a', 'a.com'), v1('b', 'b.com/v1')], false);

    expect(await migrate(local, sync)).toEqual({ copied: 2, done: true });

    expect(local.set).toHaveBeenCalledTimes(1);
    expect(local.data).toEqual({
      rules_v2: [fromV1(v1('a', 'a.com'), 1), fromV1(v1('b', 'b.com/v1'), 2)],
      enabled_v2: false,
      next_chrome_id_v2: 3,
      migrated_v2: true,
      whats_new_v2: { ruleIds: ['a', 'b'] },
    });
    expect(sync.set).not.toHaveBeenCalled();
    expect(sync.data.auth_rules).toHaveLength(2);
  });

  it('has nothing to say when nothing was copied', async () => {
    const local = area();
    const before = [fromV1(v1('a', 'a.com'), 1)];
    await setRules(local, before, 2);
    await migrate(local, synced([v1('a2', 'a.com')]));
    expect(local.data.migrated_v2).toBe(true);
    expect(local.data.whats_new_v2).toBeUndefined();
  });

  it('leaves no marker when the write fails, and copies on the next run', async () => {
    const local = area();
    const sync = synced([v1('a', 'a.com')]);
    local.set.mockRejectedValueOnce(new Error('QUOTA_BYTES'));

    await expect(migrate(local, sync)).rejects.toThrow('QUOTA_BYTES');
    expect(local.data).toEqual({});

    expect(await migrate(local, sync)).toEqual({ copied: 1, done: true });
    expect(local.data.migrated_v2).toBe(true);
  });

  it('does nothing once the marker is set', async () => {
    const local = area({ migrated_v2: true, rules_v2: [] });
    const sync = synced([v1('a', 'a.com')]);

    expect(await migrate(local, sync)).toEqual({ copied: 0, done: true });
    expect(local.set).not.toHaveBeenCalled();
    expect(sync.get).not.toHaveBeenCalled();
  });

  it('sets nothing while sync has no rules', async () => {
    const local = area();

    expect(await migrate(local, area())).toEqual({ copied: 0, done: false });
    expect(await migrate(local, synced([]))).toEqual({ copied: 0, done: false });
    expect(local.set).not.toHaveBeenCalled();
  });

  it('appends late rules not already here, replacing none, after a rule was added first', async () => {
    // A new computer: someone added a rule for a.com before sync brought v1's rules.
    const added = { ...fromV1(v1('mine', 'a.com'), 1), token: 'typed-here' };
    const local = area({ rules_v2: [added], next_chrome_id_v2: 2, enabled_v2: true });
    const sync = synced([v1('old-a', 'a.com'), v1('old-b', 'b.com')], false);

    expect(await migrate(local, sync)).toEqual({ copied: 1, done: true });

    const rules = local.data.rules_v2 as Rule[];
    expect(rules).toEqual([added, fromV1(v1('old-b', 'b.com'), 2)]);
    expect(local.data.enabled_v2).toBe(true); // the switch set here stays
    expect(local.data.next_chrome_id_v2).toBe(3);
  });

  it('copies two v1 rules for the same place, as v1 had them', async () => {
    const local = area();
    const sync = synced([v1('on', 'a.com'), v1('off', 'a.com', { enabled: false })]);

    expect(await migrate(local, sync)).toEqual({ copied: 2, done: true });
  });

  // The worker runs the copy through once() at startup and its queue for late arrivals.
  it('copies once when the worker starts twice and sync changes at the same time', async () => {
    const local = area();
    const sync = synced([v1('a', 'a.com'), v1('b', 'b.com')]);
    const serial = createQueue();
    const start = once(() => serial(() => migrate(local, sync)));

    await Promise.all([start(), start(), serial(() => migrate(local, sync))]);

    expect(local.set).toHaveBeenCalledTimes(1);
    expect(local.data.rules_v2).toHaveLength(2);
  });
});

describe('createQueue', () => {
  it('runs one job at a time, in order, and a failure does not stop the next', async () => {
    const serial = createQueue();
    const log: string[] = [];
    const job = (name: string, ms: number, fail = false) =>
      serial(async () => {
        log.push(`start ${name}`);
        await new Promise((done) => setTimeout(done, ms));
        log.push(`end ${name}`);
        if (fail) throw new Error(name);
        return name;
      });

    const results = await Promise.allSettled([job('a', 10, true), job('b', 0)]);

    expect(log).toEqual(['start a', 'end a', 'start b', 'end b']);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled']);
  });
});

describe('forgetStats', () => {
  it("deletes 0.1.x's request counts, and nothing else", async () => {
    const remove = vi.fn(async () => {});
    await forgetStats({ remove });
    expect(remove).toHaveBeenCalledExactlyOnceWith('request_stats');
  });
});
