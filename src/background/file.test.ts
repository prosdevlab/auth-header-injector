import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Rule } from '@/shared/types';
import { FILE_VERSION, FORMAT, fileName, toFile } from './file';

const SECRET = 'sk-planted-secret-7f3a';
const USER = 'planted-username-91c2';

/** A stored rule, with the fields the file must never hold all set. */
const stored = (extra: Partial<Rule> = {}): Rule => ({
  id: 'rule-id-1',
  chromeId: 41,
  site: 'api.example.com',
  scheme: 'Bearer',
  token: SECRET,
  enabled: true,
  order: 3,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_100_000,
  ...extra,
});

const rulesOf = (rules: Rule[]) => JSON.parse(toFile(rules).text).rules;

describe('toFile', () => {
  it('writes the format, the version and each rule in a fixed key order', () => {
    const { text, left } = toFile([
      stored({
        label: 'Staging',
        path: '/v1',
        exact: true,
        scheme: 'Raw',
        header: 'X-API-Key',
        pageLoads: true,
        needs: 2,
        pageChromeIds: [42, 43],
      }),
    ]);
    expect(left).toBe(0);
    expect(text).toBe(
      `${JSON.stringify(
        {
          format: FORMAT,
          version: FILE_VERSION,
          rules: [
            {
              site: 'api.example.com',
              path: '/v1',
              exact: true,
              scheme: 'Raw',
              header: 'X-API-Key',
              pageLoads: true,
              label: 'Staging',
              needs: 2,
            },
          ],
        },
        null,
        2,
      )}\n`,
    );
    expect(text.startsWith('{\n  "format": "auth-hi-rules",\n  "version": 1,')).toBe(true);
  });

  it('always writes site, exact, scheme and needs, and the rest only when set', () => {
    expect(rulesOf([stored()])).toEqual([
      { site: 'api.example.com', exact: false, scheme: 'Bearer', needs: 1 },
    ]);
    expect(Object.keys(rulesOf([stored()])[0])).toEqual(['site', 'exact', 'scheme', 'needs']);
  });

  it('writes exact: false for a rule that covers subdomains, and for a wildcard site', () => {
    expect(rulesOf([stored()])[0].exact).toBe(false);
    expect(rulesOf([stored({ site: '*.example.com', exact: true })])[0].exact).toBe(false);
    expect(rulesOf([stored({ exact: true })])[0].exact).toBe(true);
  });

  it('writes needs 2 for a header name or page loads, and 1 otherwise', () => {
    const [plain, named, pages] = rulesOf([
      stored(),
      stored({ scheme: 'Raw', header: 'X-API-Key', needs: 2 }),
      stored({ pageLoads: true, needs: 2 }),
    ]);
    expect([plain.needs, named.needs, pages.needs]).toEqual([1, 2, 2]);
  });

  it('leaves out a rule from a newer release, and counts it', () => {
    const { text, left } = toFile([
      stored(),
      stored({ id: 'newer', site: 'newer.example.com', needs: 3 }),
    ]);
    expect(left).toBe(1);
    expect(JSON.parse(text).rules.map((r: { site: string }) => r.site)).toEqual([
      'api.example.com',
    ]);
    expect(text).not.toContain('newer.example.com');
  });

  it('drops a field this release does not know', () => {
    const rule = { ...stored(), group: 'work' } as Rule;
    expect(rulesOf([rule])[0]).not.toHaveProperty('group');
  });

  it('writes a filter rule with an empty site and its filter', () => {
    expect(rulesOf([stored({ site: '', filter: '||example.com/admin' })])[0]).toEqual({
      site: '',
      filter: '||example.com/admin',
      exact: false,
      scheme: 'Bearer',
      needs: 1,
    });
  });

  it('never writes a token, a username, ids, the switch, the order or the dates', () => {
    const { text } = toFile([
      stored({ scheme: 'Basic', username: USER, pageChromeIds: [42, 43], pageLoads: true }),
      stored({ id: 'raw', scheme: 'Raw', token: `Bearer ${SECRET}`, enabled: false }),
    ]);
    for (const value of [SECRET, USER, 'rule-id-1', '1700000000000', '1700000100000']) {
      expect(text).not.toContain(value);
    }
    for (const key of [
      'token',
      'username',
      'id',
      'chromeId',
      'pageChromeIds',
      'enabled',
      'order',
    ]) {
      expect(text).not.toContain(`"${key}"`);
    }
    expect(text).not.toMatch(/"(createdAt|updatedAt)"/);
  });

  it('writes an empty list for no rules', () => {
    expect(toFile([])).toEqual({
      text: `${JSON.stringify({ format: FORMAT, version: 1, rules: [] }, null, 2)}\n`,
      left: 0,
    });
  });
});

describe('fileName', () => {
  it('names the file by the local date', () => {
    expect(fileName(new Date(2026, 11, 19, 23, 59))).toBe('auth-hi-rules-2026-12-19.json');
    expect(fileName(new Date(2027, 0, 5))).toBe('auth-hi-rules-2027-01-05.json');
  });
});

describe("the README's example", () => {
  it('is what export writes for that rule', () => {
    const readme = readFileSync(join(import.meta.dirname, '../../README.md'), 'utf8').replace(
      /\r\n/g,
      '\n',
    );
    const example = readme.split('## The rules file')[1]?.match(/```json\n([\s\S]*?)```/)?.[1];
    const { text } = toFile([
      stored({
        site: 'api.example.com',
        path: '/v1',
        scheme: 'Raw',
        header: 'X-API-Key',
        label: 'Staging API',
        needs: 2,
      }),
    ]);
    expect(example).toBe(text);
  });
});
