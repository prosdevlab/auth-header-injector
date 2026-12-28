import { describe, expect, it, vi } from 'vitest';
import type { Rule } from '@/shared/types';
import {
  changeRules,
  importRules,
  overImportLimit,
  type RuleChange,
  saveChange,
  saveImport,
  undoImport,
} from './changes';
import { type FileEntry, type FileInput, FORMAT } from './file';
import { createQueue } from './utils/serial';

/** A chrome.storage.local double, holding what's set. */
function fakeLocal(data: Record<string, unknown> = {}) {
  return {
    data,
    get: async (keys: string | string[]) =>
      Object.fromEntries(
        [keys]
          .flat()
          .filter((k) => k in data)
          .map((k) => [k, structuredClone(data[k])]),
      ),
    set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(data, items)),
  };
}

const storedRule = (id: string, chromeId: number, extra: Partial<Rule> = {}): Rule => ({
  id,
  chromeId,
  site: `${id}.com`,
  scheme: 'Bearer',
  token: `token-${id}`,
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const entry = (rule: Partial<FileInput> = {}): FileEntry => {
  const full: FileInput = { site: 'api.example.com', scheme: 'Bearer', ...rule };
  return { rule: full, where: full.filter ?? `${full.site}${full.path ?? ''}` };
};

/** Ids from a counter, so tests can name them. */
const ids = () => {
  let n = 0;
  return () => `new-${++n}`;
};

/** The import's result, with ids new-1, new-2… */
const imported = (stored: Rule[], entries: FileEntry[], next = 50) =>
  importRules(stored, entries, next, 99, ids());

const fileOf = (rules: object[]) =>
  JSON.stringify({
    format: FORMAT,
    version: 1,
    rules: rules.map((rule) => ({ exact: false, scheme: 'Bearer', needs: 1, ...rule })),
  });

const supported = async () => ({ isSupported: true });

describe('importRules', () => {
  it('adds each rule off, without a token, after the rules already here, with fresh ids', () => {
    const here = [storedRule('a', 1)];
    const result = imported(here, [
      entry({ label: 'Staging', path: '/v1' }),
      entry({ site: 'b.example.com' }),
    ]);

    expect(result.rules.slice(0, 1)).toEqual(here);
    expect(result.rules.slice(1)).toEqual([
      {
        id: 'new-1',
        chromeId: 50,
        label: 'Staging',
        site: 'api.example.com',
        path: '/v1',
        scheme: 'Bearer',
        token: '',
        enabled: false,
        createdAt: 99,
        updatedAt: 99,
        needs: 3,
      },
      expect.objectContaining({ id: 'new-2', chromeId: 51, token: '', enabled: false, needs: 3 }),
    ]);
    expect(result).toMatchObject({
      added: ['new-1', 'new-2'],
      duplicates: [],
      skipped: [],
      nextChromeId: 52,
    });
  });

  it('gives page-load ids from the same counter, never one a stored rule holds', () => {
    const here = [storedRule('a', 1, { pageLoads: true, needs: 2, pageChromeIds: [2, 3] })];
    const result = imported(
      here,
      [entry({ pageLoads: true }), entry({ site: 'b.example.com' })],
      4,
    );
    expect(result.rules.slice(1).map((r) => [r.chromeId, r.pageChromeIds, r.needs])).toEqual([
      [4, [5, 6], 3],
      [7, undefined, 3],
    ]);
    const all = result.rules.flatMap((r) => [r.chromeId, ...(r.pageChromeIds ?? [])]);
    expect(new Set(all).size).toBe(all.length);
    expect(result.nextChromeId).toBe(8);
  });

  it('stores a Basic rule without a username: the sheet asks for it with the token', () => {
    const [, rule] = imported([storedRule('a', 1)], [entry({ scheme: 'Basic' })]).rules;
    expect(rule).toMatchObject({ scheme: 'Basic', token: '' });
    expect(rule).not.toHaveProperty('username');
  });

  describe('checks each rule as a save does, though it arrives off', () => {
    it.each([
      ['a filter Chrome refuses', { site: '', filter: 'exämple.com' }],
      ['a header Auth HI! refuses', { scheme: 'Raw' as const, header: 'Cookie' }],
      ['a header name with a space', { scheme: 'Raw' as const, header: 'X API Key' }],
      ['no site', { site: '' }],
    ])('skips %s, with the reason, and adds the rest', (_, rule) => {
      const result = imported([], [entry(rule), entry({ site: 'ok.example.com' })]);
      expect(result.skipped).toEqual([{ where: expect.any(String), reason: expect.any(String) }]);
      expect(result.rules.map((r) => r.site)).toEqual(['ok.example.com']);
    });
  });

  it('carries the skips the file already named', () => {
    const result = imported(
      [],
      [{ skip: 'Made by a newer Auth HI!: update to import it.', where: 'x.com' }],
    );
    expect(result).toMatchObject({
      added: [],
      skipped: [{ where: 'x.com', reason: expect.stringContaining('newer') }],
    });
  });

  describe('duplicates: the same site, path, filter and header name', () => {
    it('lists a rule already here, and adds nothing for it', () => {
      const here = [storedRule('a', 1, { site: 'api.example.com', path: '/v1' })];
      const result = imported(here, [entry({ path: '/v1' }), entry({ path: '/v2' })]);
      expect(result.duplicates).toMatchObject([{ where: 'api.example.com/v1' }]);
      expect(result.added).toEqual(['new-2']);
    });

    it('matches each stored rule to one file rule, so two rules at one place come back from an export', () => {
      const twins = [entry({ label: 'Account A' }), entry({ label: 'Account B' })];
      expect(imported([], twins)).toMatchObject({ added: ['new-1', 'new-2'], duplicates: [] });

      const one = [storedRule('a', 1, { site: 'api.example.com' })];
      expect(imported(one, twins)).toMatchObject({
        added: ['new-2'],
        duplicates: [{ where: 'api.example.com' }],
      });

      const both = [...one, storedRule('b', 2, { site: 'api.example.com', label: 'B' })];
      expect(imported(both, twins)).toMatchObject({
        added: [],
        duplicates: [{ where: 'api.example.com' }, { where: 'api.example.com' }],
      });
    });

    it('tells an exact site from one that covers subdomains, as ties do', () => {
      const wide = [storedRule('a', 1, { site: 'api.example.com' })];
      expect(imported(wide, [entry({ exact: true })])).toMatchObject({
        added: ['new-1'],
        duplicates: [],
      });

      const exact = [storedRule('a', 1, { site: 'api.example.com', exact: true })];
      expect(imported(exact, [entry({ exact: true })]).duplicates).toMatchObject([
        { where: 'api.example.com' },
      ]);
    });

    it("doesn't compare page loads: a rule that differs only in them is already here", () => {
      const here = [storedRule('a', 1, { site: 'api.example.com' })];
      expect(imported(here, [entry({ pageLoads: true })]).duplicates).toMatchObject([
        { where: 'api.example.com' },
      ]);
    });

    it('compares header names without case, and none as Authorization', () => {
      const here = [
        storedRule('a', 1, {
          site: 'api.example.com',
          scheme: 'Raw',
          header: 'X-API-KEY',
          needs: 2,
        }),
        storedRule('b', 2, { site: 'b.example.com' }),
      ];
      const result = imported(here, [
        entry({ scheme: 'Raw', header: 'x-api-key' }),
        entry({ site: 'b.example.com', scheme: 'Raw', header: 'authorization' }),
        entry({ scheme: 'Raw', header: 'X-Other' }),
      ]);
      // Named with the header it sets, so the summary can tell two rules at one site apart.
      expect(result.duplicates).toEqual([
        { where: 'api.example.com', header: 'x-api-key' },
        { where: 'b.example.com', header: 'Authorization' },
      ]);
      expect(result.added).toHaveLength(1);
    });

    it('compares a host without case', () => {
      const result = imported(
        [storedRule('a', 1, { site: 'api.example.com' })],
        [entry({ site: 'API.Example.com' })],
      );
      expect(result.duplicates).toMatchObject([{ where: 'API.Example.com' }]);
    });

    it('tells filter rules apart by their filter, though every one has an empty site', () => {
      const result = imported(
        [],
        [entry({ site: '', filter: '||a.com/x' }), entry({ site: '', filter: '||b.com/x' })],
      );
      expect(result.added).toHaveLength(2);
    });

    it('meets a rule from a newer release by its place too', () => {
      const newer = storedRule('n', 1, { site: 'api.example.com', needs: 3 });
      expect(imported([newer], [entry()]).duplicates).toMatchObject([{ where: 'api.example.com' }]);
    });
  });

  it('leaves the 300-rule limit to saveImport, once Chrome has answered', () => {
    const many = Array.from({ length: 300 }, (_, i) =>
      storedRule(`r${i}`, i + 1, { enabled: false }),
    );
    expect(imported(many, [entry()], 400).added).toEqual(['new-1']);
  });
});

describe('300 rules in all, on or off', () => {
  const many = (count: number, enabled: boolean) =>
    Array.from({ length: count }, (_, i) => storedRule(`r${i}`, i + 1, { enabled }));
  const fileOfSites = (...sites: string[]) => fileOf(sites.map((site) => ({ site })));

  it('says how many fit', () => {
    expect(overImportLimit(299, 2)).toBe(
      'Only 1 more rule fits.\nThis file has 2 new rules, and Auth HI! keeps 300 at most, on or off. Delete some first.',
    );
    expect(overImportLimit(300, 1)).toBe(
      'No more rules fit.\nThis file has 1 new rule, and Auth HI! keeps 300 at most, on or off. Delete some first.',
    );
    expect(overImportLimit(290, 24)?.split('\n')[0]).toBe('Only 10 more rules fit.');
    expect(overImportLimit(295, 3)).toBeUndefined();
    expect(overImportLimit(299, 1)).toBeUndefined();
  });

  it('refuses an import that would leave more, counting rules that are off, writing nothing', async () => {
    const local = fakeLocal({ rules_v2: many(299, false) });
    const result = await saveImport(
      local,
      fileOfSites('a.example.com', 'b.example.com'),
      supported,
    );
    expect(result).toEqual({
      saved: false,
      reason: expect.stringContaining('Only 1 more rule fits.'),
    });
    expect(local.set).not.toHaveBeenCalled();
  });

  it('counts only rules it would add, not duplicates or skips', async () => {
    const local = fakeLocal({ rules_v2: many(299, true) });
    const result = await saveImport(
      local,
      fileOfSites('a.example.com', 'r0.com', ''),
      supported,
      99,
      ids(),
    );
    expect(result).toMatchObject({
      saved: true,
      added: ['new-1'],
      duplicates: [{ where: 'r0.com' }],
    });
    expect(local.data.rules_v2).toHaveLength(300);
  });

  it("doesn't count a rule Chrome refuses, so the rest still fit", async () => {
    const local = fakeLocal({ rules_v2: many(299, false) });
    const tooLong = async (regex: string) =>
      regex.includes('long')
        ? { isSupported: false, reason: 'memoryLimitExceeded' }
        : { isSupported: true };
    const result = await saveImport(
      local,
      fileOf([{ site: 'a.example.com', path: '/long', exact: true }, { site: 'b.example.com' }]),
      tooLong,
      99,
      ids(),
    );
    expect(result).toMatchObject({
      saved: true,
      added: ['new-2'],
      skipped: [{ where: 'a.example.com/long' }],
    });
  });
});

describe('saveImport', () => {
  it('writes the rules and the counter in one call, and replies with what came in', async () => {
    const local = fakeLocal({ rules_v2: [storedRule('a', 1)], next_chrome_id_v2: 2 });
    const result = await saveImport(
      local,
      fileOf([{ site: 'api.example.com' }, { site: 'a.com' }, { site: 'x.com', scheme: 'Digest' }]),
      supported,
      99,
      ids(),
    );
    expect(local.set).toHaveBeenCalledTimes(1);
    expect(local.set).toHaveBeenCalledWith({ rules_v2: expect.any(Array), next_chrome_id_v2: 3 });
    expect(result).toEqual({
      saved: true,
      rules: local.data.rules_v2,
      added: ['new-1'],
      duplicates: [{ where: 'a.com', header: 'Authorization' }],
      skipped: [{ where: 'x.com', reason: expect.stringContaining('scheme') }],
    });
  });

  it('meets its own rules as duplicates when it runs twice, twins included', async () => {
    const local = fakeLocal();
    const text = fileOf([{ site: 'api.example.com' }, { site: 'api.example.com', label: 'B' }]);
    await saveImport(local, text, supported, 99, ids());
    const again = await saveImport(local, text, supported, 99, ids());
    expect(again).toMatchObject({
      saved: true,
      added: [],
      duplicates: [{ where: 'api.example.com' }, { where: 'api.example.com' }],
    });
    expect(local.data.rules_v2).toHaveLength(2);
  });

  it('writes nothing when nothing is added, or the file is refused', async () => {
    const local = fakeLocal({ rules_v2: [storedRule('a', 1)] });
    expect(await saveImport(local, fileOf([{ site: 'a.com' }]), supported)).toMatchObject({
      saved: true,
      added: [],
      duplicates: [{ where: 'a.com' }],
    });
    expect(await saveImport(local, '{}', supported)).toEqual({
      saved: false,
      reason: "This isn't an Auth HI! rules file.\nChoose a file Auth HI! exported.",
    });
    expect(local.set).not.toHaveBeenCalled();
  });

  it("asks Chrome about each new exact site, and skips one it can't use", async () => {
    const local = fakeLocal();
    const check = vi.fn(async (regex: string) =>
      regex.includes('long')
        ? { isSupported: false, reason: 'memoryLimitExceeded' }
        : { isSupported: true },
    );
    const result = await saveImport(
      local,
      fileOf([
        { site: 'a.example.com', path: '/long', exact: true },
        { site: 'b.example.com', exact: true },
        { site: 'c.example.com' },
      ]),
      check,
      99,
      ids(),
    );
    expect(check).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({
      added: ['new-2', 'new-3'],
      skipped: [{ where: 'a.example.com/long', reason: expect.stringContaining('too long') }],
    });
    expect((local.data.rules_v2 as Rule[]).map((r) => r.site)).toEqual([
      'b.example.com',
      'c.example.com',
    ]);
  });

  it('meets the rules as an edit queued before it left them', async () => {
    const local = fakeLocal();
    const serial = createQueue();
    const add: RuleChange = {
      type: 'ADD_RULE',
      data: { id: 'a', site: 'api.example.com', scheme: 'Bearer', token: 't', enabled: true },
    };
    const [, result] = await Promise.all([
      serial(() => saveChange(local, add, supported)),
      serial(() => saveImport(local, fileOf([{ site: 'api.example.com' }]), supported)),
    ]);
    expect(result).toMatchObject({
      saved: true,
      added: [],
      duplicates: [{ where: 'api.example.com' }],
    });
  });
});

describe('undoImport', () => {
  const holding = (rules: Rule[]) => fakeLocal({ rules_v2: rules });
  const imp = (id: string, extra: Partial<Rule> = {}) =>
    storedRule(id, 10, { token: '', enabled: false, ...extra });

  it('removes the imported rules that still have no token, in one write', async () => {
    const local = holding([storedRule('a', 1), imp('n1'), imp('n2')]);
    const result = await undoImport(local, ['n1', 'n2']);
    expect(result).toEqual({ rules: [storedRule('a', 1)], removed: ['n1', 'n2'], kept: [] });
    expect(local.set).toHaveBeenCalledTimes(1);
    expect(local.data.rules_v2).toEqual([storedRule('a', 1)]);
  });

  it('keeps one given a token since, here or in another window', async () => {
    const local = holding([imp('n1'), imp('n2', { token: 'typed', enabled: true })]);
    const result = await undoImport(local, ['n1', 'n2']);
    expect(result).toMatchObject({ removed: ['n1'], kept: ['n2'] });
    expect((local.data.rules_v2 as Rule[]).map((r) => r.id)).toEqual(['n2']);
  });

  // A Basic password may be empty, so a username is what sets the rule up: one turned on with only a
  // username, an API key as the username for instance, is kept.
  it('keeps a Basic rule given its username, its password empty, and removes one without', async () => {
    const local = holding([
      imp('n1', { scheme: 'Basic', username: 'api-key-as-user', enabled: true }),
      imp('n2', { scheme: 'Basic' }),
    ]);
    const result = await undoImport(local, ['n1', 'n2']);
    expect(result).toMatchObject({ removed: ['n2'], kept: ['n1'] });
  });

  it('ignores one already deleted', async () => {
    const result = await undoImport(holding([imp('n2')]), ['n1', 'n2']);
    expect(result).toMatchObject({ removed: ['n2'], kept: [] });
  });

  it('never removes a rule it was not given, token or not', async () => {
    const local = holding([imp('other'), imp('n1')]);
    await undoImport(local, ['n1']);
    expect((local.data.rules_v2 as Rule[]).map((r) => r.id)).toEqual(['other']);
  });

  it('writes nothing when there is nothing to remove', async () => {
    const local = holding([imp('n1', { token: 'typed' })]);
    await undoImport(local, ['n1']);
    expect(local.set).not.toHaveBeenCalled();
  });
});

describe('Undo for a delete', () => {
  it('puts back an imported Basic rule as it was, with no username or token yet', () => {
    const [, rule] = imported([storedRule('a', 1)], [entry({ scheme: 'Basic' })]).rules;
    const restored = changeRules(
      [],
      { type: 'RESTORE_RULE', data: { rule: rule as Rule, index: 0 } },
      60,
      99,
    );
    expect(restored).toEqual({ rules: [rule], nextChromeId: 60 });
  });

  it('still asks a Basic rule that is on for its username', () => {
    const on = { id: 'b', site: 'b.com', scheme: 'Basic' as const, token: 'pw', enabled: true };
    expect(changeRules([], { type: 'ADD_RULE', data: on }, 1, 1)).toEqual({
      error: 'Enter a username.',
    });
  });
});

describe('turning on a rule with no token', () => {
  const update = (rule: Rule, extra: Partial<Rule>): RuleChange => ({
    type: 'UPDATE_RULE',
    data: { ...rule, ...extra },
  });

  it.each([
    ['Bearer', {}],
    ['Custom', { scheme: 'Raw' as const }],
    ['Custom with a header name', { scheme: 'Raw' as const, header: 'X-API-Key' }],
  ])('refuses an imported %s rule, as the row switch would send it', (_, extra) => {
    const [, rule] = imported([storedRule('a', 1)], [entry(extra)]).rules;
    expect(changeRules([rule as Rule], update(rule as Rule, { enabled: true }), 60, 99)).toEqual({
      error: 'Enter a token.',
    });
  });

  it('refuses a token of spaces, and a new rule added on with none', () => {
    const add = (token: string): RuleChange => ({
      type: 'ADD_RULE',
      data: { id: 'n', site: 'n.com', scheme: 'Bearer', token, enabled: true },
    });
    expect(changeRules([], add('   '), 1, 1)).toEqual({ error: 'Enter a token.' });
    expect(changeRules([], add(''), 1, 1)).toEqual({ error: 'Enter a token.' });
  });

  it('turns it on once it has a token', () => {
    const [, rule] = imported([storedRule('a', 1)], [entry()]).rules;
    const on = changeRules(
      [rule as Rule],
      update(rule as Rule, { enabled: true, token: 't' }),
      60,
      99,
    );
    expect(on).toMatchObject({ rules: [{ enabled: true, token: 't' }] });
  });

  it('lets a rule already on with no token be edited and turned off', () => {
    const old = storedRule('old', 1, { token: '' });
    expect(changeRules([old], update(old, { label: 'Renamed' }), 60, 99)).toMatchObject({
      rules: [{ label: 'Renamed', enabled: true }],
    });
    expect(changeRules([old], update(old, { enabled: false }), 60, 99)).toMatchObject({
      rules: [{ enabled: false }],
    });
  });

  it('allows a Basic rule an empty password: it is checked by its username', () => {
    const add: RuleChange = {
      type: 'ADD_RULE',
      data: { id: 'b', site: 'b.com', scheme: 'Basic', username: 'u', token: '', enabled: true },
    };
    expect(changeRules([], add, 1, 1)).toMatchObject({ rules: [{ scheme: 'Basic', token: '' }] });
  });
});

// 2.1 lets a rule with no token be turned on, so a rollback could send an empty header that replaces the
// site's own. Stored at reader 3 until it has a token, it's one 2.1 can delete but never change.
describe('an imported rule waits at reader 3 for its token', () => {
  const save = (rule: Rule, extra: Partial<Rule>) =>
    changeRules([rule], { type: 'UPDATE_RULE', data: { ...rule, ...extra } }, 60, 99);
  const first = (result: ReturnType<typeof changeRules>) =>
    'rules' in result ? result.rules[0] : undefined;

  it.each([
    ['Bearer', {}, undefined],
    ['Custom', { scheme: 'Raw' as const }, undefined],
    ['Custom with a header name', { scheme: 'Raw' as const, header: 'X-API-Key' }, 2],
    ['with page loads', { pageLoads: true as const }, 2],
  ])('%s: needs 3 until a save gives it a token, then what it uses', (_, extra, after) => {
    const [, rule] = imported([storedRule('a', 1)], [entry(extra)]).rules as Rule[];
    expect(rule?.needs).toBe(3);
    expect(first(save(rule as Rule, { label: 'Renamed' }))?.needs).toBe(3);
    expect(first(save(rule as Rule, { token: 't', enabled: true }))?.needs).toBe(after);
  });

  it('a Basic rule waits until it has a username; its password may stay empty', () => {
    const [, rule] = imported([storedRule('a', 1)], [entry({ scheme: 'Basic' })]).rules as Rule[];
    expect(rule?.needs).toBe(3);
    expect(first(save(rule as Rule, { username: 'me', enabled: true }))?.needs).toBeUndefined();
  });

  it('goes back to 3 if its token is cleared while it is off', () => {
    const set = storedRule('a', 1, { enabled: false });
    expect(first(save(set, { token: '' }))?.needs).toBe(3);
  });

  // Only an earlier release could turn one on. After a rollback, it should go on as it did there.
  it('keeps what a rule uses when it is already on with no token, and edited', () => {
    const old = storedRule('old', 1, { token: '' });
    expect(first(save(old, { label: 'Renamed' }))).toMatchObject({ enabled: true });
    expect(first(save(old, { label: 'Renamed' }))?.needs).toBeUndefined();
    const named = storedRule('named', 1, {
      token: '',
      scheme: 'Raw',
      header: 'X-API-Key',
      needs: 2,
    });
    expect(first(save(named, { label: 'Renamed' }))?.needs).toBe(2);
    expect(first(save(old, { enabled: false }))?.needs).toBe(3);
  });
});
