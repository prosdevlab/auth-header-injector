import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { READER, type Rule } from '@/shared/types';
import { FILE_VERSION, FORMAT, fileName, MAX_FILE_BYTES, readFile, toFile } from './file';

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

  // A file never holds a token, so needs 3 here would make 2.1 skip every rule in every file.
  it('writes what a rule uses for one still waiting for its token (stored at 3), never 3', () => {
    const [plain, named, basic] = rulesOf([
      stored({ token: '', enabled: false, needs: 3 }),
      stored({ scheme: 'Raw', header: 'X-API-Key', token: '', enabled: false, needs: 3 }),
      stored({ scheme: 'Basic', token: '', enabled: false, needs: 3 }),
    ]);
    expect([plain.needs, named.needs, basic.needs]).toEqual([1, 2, 1]);
  });

  it('leaves out a rule from a newer release, and counts it', () => {
    const { text, left } = toFile([
      stored(),
      stored({ id: 'newer', site: 'newer.example.com', needs: READER + 1 }),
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

describe('readFile', () => {
  const file = (rules: unknown[], extra: Record<string, unknown> = {}) =>
    JSON.stringify({ format: FORMAT, version: 1, rules, ...extra });
  const rule = (extra: Record<string, unknown> = {}) => ({
    site: 'api.example.com',
    exact: false,
    scheme: 'Bearer',
    needs: 1,
    ...extra,
  });
  const entries = (text: string) => {
    const read = readFile(text);
    if ('error' in read) throw new Error(read.error);
    return read.entries;
  };
  const skipOf = (extra: Record<string, unknown>) => entries(file([rule(extra)]))[0];

  it('reads what export writes', () => {
    const { text } = toFile([
      stored({ label: 'Staging', path: '/v1', exact: true }),
      stored({ site: '', filter: '||example.com/x', scheme: 'Raw', header: 'X-API-Key' }),
      stored({ site: 'pages.example.com', pageLoads: true, scheme: 'Basic', username: USER }),
    ]);
    expect(entries(text)).toEqual([
      {
        rule: {
          site: 'api.example.com',
          path: '/v1',
          exact: true,
          scheme: 'Bearer',
          label: 'Staging',
        },
        where: 'api.example.com/v1',
      },
      {
        rule: { site: '', filter: '||example.com/x', scheme: 'Raw', header: 'X-API-Key' },
        where: '||example.com/x',
      },
      {
        rule: { site: 'pages.example.com', scheme: 'Basic', pageLoads: true },
        where: 'pages.example.com',
      },
    ]);
  });

  it.each([
    ['not JSON', '{"format": ', "This isn't an Auth HI! rules file."],
    [
      'another format',
      JSON.stringify({ format: 'modheader', version: 1, rules: [] }),
      "isn't an Auth HI!",
    ],
    ['no format', JSON.stringify({ version: 1, rules: [] }), "isn't an Auth HI!"],
    ['an array', '[]', "isn't an Auth HI!"],
    [
      'a newer version',
      JSON.stringify({ format: FORMAT, version: 2, rules: [] }),
      'newer Auth HI!',
    ],
    [
      'a version that is text',
      JSON.stringify({ format: FORMAT, version: '1', rules: [] }),
      "isn't",
    ],
    [
      'rules that are not a list',
      JSON.stringify({ format: FORMAT, version: 1, rules: {} }),
      "isn't",
    ],
  ])('refuses %s', (_, text, reason) => {
    expect(readFile(text)).toEqual({ error: expect.stringContaining(reason) });
  });

  it('words a refused file as a heading and what to do, for the panel', () => {
    const lines = (text: string) => {
      const read = readFile(text);
      return 'error' in read ? read.error.split('\n') : [];
    };
    expect(lines('[]')).toEqual([
      "This isn't an Auth HI! rules file.",
      'Choose a file Auth HI! exported.',
    ]);
    expect(lines(JSON.stringify({ format: FORMAT, version: 2, rules: [] }))).toEqual([
      'Made by a newer Auth HI!',
      'Update Auth HI!, then import it again.',
    ]);
    expect(lines(' '.repeat(MAX_FILE_BYTES + 1))).toEqual([
      'This file is over 1 MB.',
      "An Auth HI! rules file is far smaller: check it's the right one.",
    ]);
  });

  it('reads a file of exactly 1 MB and refuses one byte more, counting UTF-8 bytes', () => {
    const base = file([rule()]);
    const pad = (bytes: number) => `${base}${' '.repeat(bytes - base.length)}`;
    expect(readFile(pad(MAX_FILE_BYTES))).toHaveProperty('entries');
    expect(readFile(pad(MAX_FILE_BYTES + 1))).toEqual({ error: expect.stringContaining('1 MB') });
    // é is two bytes: half a million of them in a label is 1 MB and more.
    expect(readFile(file([rule({ label: 'é'.repeat(500_000) })]))).toHaveProperty('error');
  });

  it('skips a rule from a newer release, before reading its fields', () => {
    expect(skipOf({ needs: READER + 1, scheme: 'Cookie', exact: 'sometimes' })).toEqual({
      skip: expect.stringContaining('newer Auth HI!'),
      where: 'api.example.com',
    });
  });

  it.each([
    ['no needs', { needs: undefined }, 'needs'],
    ['needs that is text', { needs: '1' }, 'needs'],
    ['no exact', { exact: undefined }, 'exact'],
    ['exact that is text', { exact: 'true' }, 'exact'],
    ['a site that is a number', { site: 42 }, 'site'],
    ['no site', { site: undefined }, 'site'],
    ['a path that is not text', { path: ['/v1'] }, 'path'],
    ['an unknown scheme', { scheme: 'Digest' }, 'scheme'],
    ['page loads that are not true', { pageLoads: 'yes' }, 'pageLoads'],
    ['a Bearer rule naming a header', { header: 'X-API-Key' }, 'Custom'],
    ['both a site and a filter', { filter: '||example.com/x' }, 'both'],
    ['an exact filter', { site: '', filter: '||example.com/x', exact: true }, 'plain site'],
    ['an exact *. site', { site: '*.example.com', exact: true }, 'plain site'],
  ])('skips a rule with %s, and names why', (_, extra, reason) => {
    expect(skipOf(extra)).toEqual({
      skip: expect.stringContaining(reason),
      where: expect.any(String),
    });
  });

  it('skips what is not a rule, and names it by its place', () => {
    expect(entries(file(['api.example.com', null]))).toEqual([
      { skip: "It isn't a rule.", where: 'Rule 1' },
      { skip: "It isn't a rule.", where: 'Rule 2' },
    ]);
  });

  it('ignores fields it does not know, so a later file imports its rules without them', () => {
    const later = file([rule({ groups: ['work'], token: SECRET, enabled: true })], {
      groups: [{ id: 'work' }],
    });
    expect(entries(later)).toEqual([
      { rule: { site: 'api.example.com', scheme: 'Bearer' }, where: 'api.example.com' },
    ]);
  });

  it('keeps going past a skipped rule', () => {
    const read = entries(file([rule({ scheme: 'Digest' }), rule({ site: 'b.example.com' })]));
    expect(read.map((entry) => 'rule' in entry)).toEqual([false, true]);
  });
});
