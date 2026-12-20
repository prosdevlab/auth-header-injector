import { describe, expect, it, vi } from 'vitest';
import { READER, type Rule } from '@/shared/types';
import {
  changeRules,
  type RuleChange,
  type RuleInput,
  regexRefusal,
  saveChange,
  type TieAnswer,
} from './changes';
import { setRules } from './storage';

const input = (id: string, where: Partial<RuleInput> = { site: `${id}.com` }): RuleInput => ({
  id,
  site: '',
  ...where,
  token: `token-${id}`,
  scheme: 'Bearer',
  enabled: true,
});

const storedRule = (id: string, chromeId: number, extra: Partial<Rule> = {}): Rule => ({
  ...input(id),
  chromeId,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const add = (rule: RuleInput, tie?: TieAnswer): RuleChange => ({
  type: 'ADD_RULE',
  data: rule,
  ...(tie ? { tie } : {}),
});

/** The rules after a change, or the test fails with its reason. */
function rulesAfter(stored: Rule[], change: RuleChange, next = 9, now = 50): Rule[] {
  const changed = changeRules(stored, change, next, now);
  if ('error' in changed) throw new Error(changed.error);
  return changed.rules;
}

describe('changeRules', () => {
  it('gives a new rule the next chromeId and its dates, and an edited rule keeps its own', () => {
    const before = [storedRule('a', 5, { order: 2 })];

    const edited = changeRules(
      before,
      { type: 'UPDATE_RULE', data: input('a', { site: 'x.com' }) },
      6,
      40,
    );
    if ('error' in edited) throw new Error(edited.error);
    const added = changeRules(edited.rules, add(input('new')), edited.nextChromeId, 50);
    if ('error' in added) throw new Error(added.error);

    expect(added.rules).toEqual([
      { ...input('a', { site: 'x.com' }), chromeId: 5, order: 2, createdAt: 1, updatedAt: 40 },
      { ...input('new'), chromeId: 6, createdAt: 50, updatedAt: 50 },
    ]);
    expect(added.nextChromeId).toBe(7);
  });

  it('keeps only what a rule is: site and path, or a filter; a username only for Basic', () => {
    const sent = {
      ...input('a', { site: 'a.com', path: '/v1' }),
      filter: undefined,
      label: '',
      username: 'me',
      extra: 'dropped',
      chromeId: 99,
      order: 7,
    } as unknown as RuleInput;
    expect(rulesAfter([], add(sent))).toEqual([
      { ...input('a', { site: 'a.com', path: '/v1' }), chromeId: 9, createdAt: 50, updatedAt: 50 },
    ]);

    const filtered = rulesAfter(
      [],
      add(input('f', { site: 'a.com', path: '/x', filter: '|https://a.com' })),
    );
    expect(filtered[0]).toMatchObject({ site: '', filter: '|https://a.com' });
    expect(filtered[0]?.path).toBeUndefined();

    const basic = rulesAfter([], add({ ...input('b'), scheme: 'Basic', username: 'me' }));
    expect(basic[0]).toMatchObject({ scheme: 'Basic', username: 'me', token: 'token-b' });
  });

  it('keeps exact only on a plain site', () => {
    const exact = (where: Partial<RuleInput>) =>
      rulesAfter([], add({ ...input('a', where), exact: true }))[0]?.exact;
    expect(exact({ site: 'a.com' })).toBe(true);
    expect(exact({ site: '*.a.com' })).toBeUndefined();
    expect(exact({ filter: '|https://a.com' })).toBeUndefined();
    expect(rulesAfter([], add(input('b')))[0]?.exact).toBeUndefined();
  });

  it.each([
    ['no site and no filter', input('a', { site: '' }), 'Enter a site.'],
    [
      'a Basic rule without a username',
      { ...input('a'), scheme: 'Basic' as const },
      'Enter a username.',
    ],
    [
      'a filter Chrome refuses',
      input('a', { filter: '||*.a.com' }),
      expect.stringContaining('||*'),
    ],
    ['a site Chrome refuses', input('a', { site: 'café.com' }), expect.stringContaining('é')],
    [
      'an unknown kind of token',
      { ...input('a'), scheme: 'Digest' } as unknown as RuleInput,
      'Choose a kind of token.',
    ],
  ])('refuses %s', (_label, rule, error) => {
    expect(changeRules([], add(rule), 1, 1)).toEqual({ error });
  });

  it('lets a rule Chrome refuses be turned off and kept, and refuses turning it back on', () => {
    const bad = storedRule('bad', 1, { site: 'café.com' });
    const off = { ...input('bad', { site: 'café.com' }), enabled: false };
    expect(rulesAfter([bad], { type: 'UPDATE_RULE', data: off })[0]?.enabled).toBe(false);
    expect(
      changeRules([bad], { type: 'UPDATE_RULE', data: { ...off, enabled: true } }, 2, 1),
    ).toEqual({
      error: expect.stringContaining('é'),
    });
  });

  it('deletes only the rule named, and deleting it again changes nothing', () => {
    const before = [storedRule('a', 1), storedRule('b', 2)];
    const del = { type: 'DELETE_RULE', data: { id: 'b' } } as const;

    const once = changeRules(before, del, 3, 1);
    const twice = 'rules' in once ? changeRules(once.rules, del, 3, 1) : once;

    expect(once).toEqual({ rules: [before[0]], nextChromeId: 3 });
    expect(twice).toEqual(once);
  });

  it('reorders the rules, and refuses a list that is not exactly the stored rules', () => {
    const [a, b] = [storedRule('a', 1), storedRule('b', 2)];
    const reorder = (ids: string[]) =>
      changeRules([a, b], { type: 'REORDER', data: { ids } }, 3, 1);

    expect(reorder(['b', 'a'])).toEqual({ rules: [b, a], nextChromeId: 3 });
    for (const ids of [['a'], ['a', 'a'], ['a', 'c'], ['a', 'b', 'c']]) {
      expect(reorder(ids)).toEqual({ error: expect.any(String) });
    }
  });

  it('refuses to add a rule whose id exists, or edit one that is gone', () => {
    const before = [storedRule('a', 1)];
    expect(changeRules(before, add(input('a')), 2, 1)).toEqual({ error: expect.any(String) });
    expect(changeRules(before, { type: 'UPDATE_RULE', data: input('gone') }, 2, 1)).toEqual({
      error: expect.any(String),
    });
  });

  describe('a tie answered with the change', () => {
    const old = storedRule('old', 1, { site: 'a.com', order: 3 });

    it('puts the winner one above the loser', () => {
      const rules = rulesAfter(
        [old],
        add(input('new', { site: 'a.com' }), { winner: 'new', loser: 'old' }),
      );
      expect(rules.map((r) => [r.id, r.order])).toEqual([
        ['old', 3],
        ['new', 4],
      ]);
    });

    it('can make the older rule win, changing only its order', () => {
      const rules = rulesAfter(
        [old],
        add(input('new', { site: 'a.com' }), { winner: 'old', loser: 'new' }),
      );
      expect(rules).toEqual([
        { ...old, order: 1 },
        { ...input('new', { site: 'a.com' }), chromeId: 9, createdAt: 50, updatedAt: 50 },
      ]);
    });

    it('refuses an answer naming a rule that is gone', () => {
      expect(changeRules([old], add(input('new'), { winner: 'new', loser: 'gone' }), 9, 1)).toEqual(
        { error: expect.any(String) },
      );
    });
  });
});

/** Local storage, answering the way chrome.storage does. */
function fakeLocal() {
  const data: Record<string, unknown> = {};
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

/** Chrome accepting every regex. */
const supported = async () => ({ isSupported: true });

/** Saves each change in turn, as the worker does, and returns the last result. */
async function save(local: ReturnType<typeof fakeLocal>, ...changes: RuleChange[]) {
  let result: Awaited<ReturnType<typeof saveChange>> | undefined;
  for (const change of changes) result = await saveChange(local, change, supported, 7);
  return result;
}

const stored = (local: ReturnType<typeof fakeLocal>) =>
  (local.data.rules_v2 as Rule[] | undefined) ?? [];

describe('RESTORE_RULE', () => {
  const gone = storedRule('b', 7, { order: 2, createdAt: 3, updatedAt: 4, exact: true });
  const restore = (index: number) =>
    ({ type: 'RESTORE_RULE', data: { rule: gone, index } }) as RuleChange;

  it('puts a deleted rule back exactly as it was, at its place, keeping its precedence', () => {
    const others = [storedRule('a', 5), storedRule('c', 9)];
    expect(rulesAfter(others, restore(1), 10, 99)).toEqual([others[0], gone, others[1]]);
  });

  it('keeps the place within the list', () => {
    expect(rulesAfter([storedRule('a', 5)], restore(9), 10).map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('refuses to restore over a rule with its id or chromeId', () => {
    expect(changeRules([storedRule('b', 1)], restore(0), 10, 1)).toEqual({
      error: expect.any(String),
    });
    expect(changeRules([storedRule('x', 7)], restore(0), 10, 1)).toEqual({
      error: expect.any(String),
    });
  });

  it('counts toward the 300-rule limit like any rule turned on', () => {
    const full = Array.from({ length: 300 }, (_, i) => storedRule(`r${i}`, i + 100));
    expect(changeRules(full, restore(0), 1000, 1)).toEqual({
      error: expect.stringContaining('300'),
    });
  });
});

describe('saveChange', () => {
  it('saves and returns every rule', async () => {
    const local = fakeLocal();
    const result = await save(
      local,
      add(input('a', { site: 'a.com', path: '/v1' })),
      add(input('b')),
    );
    expect(result).toEqual({ saved: true, rules: stored(local) });
    expect(stored(local).map((r) => [r.id, r.chromeId])).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
  });

  it('asks Chrome about an exact site, and refuses what it refuses, writing nothing', async () => {
    const local = fakeLocal();
    const tooLong = vi.fn(async () => ({ isSupported: false, reason: 'memoryLimitExceeded' }));
    const exact = { ...input('a', { site: 'a.com', path: '/long' }), exact: true as const };

    const result = await saveChange(local, add(exact), tooLong, 7);

    expect(tooLong).toHaveBeenCalledWith('^https?://a\\.com(?::\\d+)?/long(?:[^a-z0-9_.%-]|$)');
    expect(result).toEqual({ saved: false, reason: expect.stringContaining('too long') });
    expect(local.set).not.toHaveBeenCalled();
  });

  it("words both of Chrome's reasons", () => {
    expect(regexRefusal('memoryLimitExceeded')).toContain('too long');
    expect(regexRefusal('syntaxError')).toBe("Chrome can't use this rule's address.");
  });

  it('asks Chrome nothing about a rule that is off: it never goes to Chrome', async () => {
    const check = vi.fn(supported);
    const off = {
      ...input('a', { site: 'a.com', path: '/long' }),
      exact: true as const,
      enabled: false,
    };
    await saveChange(fakeLocal(), add(off), check, 7);
    expect(check).not.toHaveBeenCalled();
  });

  it('asks Chrome nothing for a rule without a regex', async () => {
    const check = vi.fn(supported);
    await saveChange(fakeLocal(), add(input('a')), check, 7);
    await saveChange(fakeLocal(), { type: 'DELETE_RULE', data: { id: 'a' } }, check, 7);
    expect(check).not.toHaveBeenCalled();
  });

  it('never gives a new rule the chromeId of one deleted', async () => {
    const local = fakeLocal();
    await save(
      local,
      add(input('a')),
      add(input('b')),
      { type: 'DELETE_RULE', data: { id: 'b' } }, // chromeId 2
      add(input('c')),
    );
    expect(stored(local).map((r) => [r.id, r.chromeId])).toEqual([
      ['a', 1],
      ['c', 3],
    ]);
  });

  /** Local storage already holding `count` enabled rules. */
  async function holding(count: number) {
    const local = fakeLocal();
    const rules = Array.from({ length: count }, (_, i) =>
      storedRule(`r${i}`, i + 1, { site: 'a.com', path: `/r${i}` }),
    );
    await setRules(local, rules, count + 1);
    local.set.mockClear();
    return { local, before: structuredClone(local.data) };
  }

  it('refuses the 301st enabled rule, and writes nothing', async () => {
    const { local, before } = await holding(300);

    const result = await save(local, add(input('r300')));

    expect(result).toEqual({ saved: false, reason: expect.stringContaining('300') });
    expect(local.set).not.toHaveBeenCalled();
    expect(local.data).toEqual(before);
  });

  it('refuses turning on a rule past 300', async () => {
    const { local } = await holding(300);
    const off = { ...input('off'), enabled: false };
    expect((await save(local, add(off)))?.saved).toBe(true);

    const result = await save(local, { type: 'UPDATE_RULE', data: { ...off, enabled: true } });

    expect(result?.saved).toBe(false);
  });

  it('still saves a change that adds no enabled rule, even over 300', async () => {
    const { local } = await holding(301);
    const r = (i: number) => input(`r${i}`, { site: 'a.com', path: `/r${i}` });

    expect((await save(local, add({ ...input('x'), enabled: false })))?.saved).toBe(true);
    expect(
      (await save(local, { type: 'UPDATE_RULE', data: { ...r(0), token: 'new' } }))?.saved,
    ).toBe(true);
    expect(
      (await save(local, { type: 'UPDATE_RULE', data: { ...r(1), enabled: false } }))?.saved,
    ).toBe(true);
    expect((await save(local, { type: 'DELETE_RULE', data: { id: 'r2' } }))?.saved).toBe(true);
  });
});

describe("a later release's rule", () => {
  /** A rule 2.1 might store: a header name and page loads this release knows nothing of. */
  const later = {
    ...storedRule('later', 3, { order: 1 }),
    needs: READER + 1,
    header: 'X-Api-Key',
    pageChromeIds: [301, 302],
    futureField: { kept: true },
  } as Rule;
  const others = () => [storedRule('a', 1), later, storedRule('b', 2)];

  it('survives every change to the other rules exactly as it was', () => {
    const changes: RuleChange[] = [
      add(input('new')),
      { type: 'UPDATE_RULE', data: input('a', { site: 'x.com' }) },
      { type: 'DELETE_RULE', data: { id: 'b' } },
      { type: 'REORDER', data: { ids: ['b', 'later', 'a'] } },
      { type: 'RESTORE_RULE', data: { rule: storedRule('c', 4), index: 0 } },
      add(input('tied', { site: 'a.com' }), { winner: 'tied', loser: 'a' }),
    ];
    for (const change of changes) {
      expect(rulesAfter(others(), change).find((rule) => rule.id === 'later')).toStrictEqual(later);
    }
  });

  it('refuses an edit and a tie answer naming it, and allows a delete', () => {
    const edit = changeRules(others(), { type: 'UPDATE_RULE', data: input('later') }, 9, 50);
    expect(edit).toEqual({ error: expect.stringContaining('Made by a newer Auth HI!') });
    const tie = changeRules(others(), add(input('new'), { winner: 'new', loser: 'later' }), 9, 50);
    expect(tie).toEqual({ error: expect.stringContaining('Made by a newer Auth HI!') });
    expect(rulesAfter(others(), { type: 'DELETE_RULE', data: { id: 'later' } })).toHaveLength(2);
  });

  it('comes back exactly as it was on Undo, even with a kind of token this release refuses', () => {
    const newer = { ...later, scheme: 'ApiKey' } as unknown as Rule;
    const restore: RuleChange = { type: 'RESTORE_RULE', data: { rule: newer, index: 1 } };
    const rules = rulesAfter([storedRule('a', 1), storedRule('b', 2)], restore);
    expect(rules[1]).toStrictEqual(newer);
  });
});

describe('an edit keeps what a later release stored', () => {
  it("keeps the fields this release doesn't know, and clears a known one the edit cleared", () => {
    const stored = {
      ...storedRule('a', 1, { label: 'Old name' }),
      futureField: 7,
      futureList: ['kept'],
    } as Rule;

    const [edited] = rulesAfter([stored], {
      type: 'UPDATE_RULE',
      data: input('a', { site: 'x.com' }),
    });

    expect(edited).toMatchObject({ site: 'x.com', futureField: 7, futureList: ['kept'] });
    expect(edited).not.toHaveProperty('label');
  });
});

describe('a header name', () => {
  const raw = (header: string | undefined) =>
    add({
      ...input('a'),
      scheme: 'Raw',
      token: 'key-1',
      ...(header === undefined ? {} : { header }),
    });

  it('is stored for a Custom rule, as typed, and the rule needs 2.1 to read it', () => {
    expect(rulesAfter([], raw('X-Api-Key'))[0]).toMatchObject({ header: 'X-Api-Key', needs: 2 });
  });

  it.each(['Authorization', 'authorization', 'AUTHORIZATION', ''])(
    'is the default when it is "%s": not stored, and the rule needs nothing new',
    (header) => {
      const [rule] = rulesAfter([], raw(header));
      expect(rule).not.toHaveProperty('header');
      expect(rule).not.toHaveProperty('needs');
    },
  );

  it.each(['Bearer', 'Basic'] as const)(
    'is never stored for %s, which sets Authorization',
    (scheme) => {
      const [rule] = rulesAfter(
        [],
        add({ ...input('a'), scheme, username: 'me', header: 'X-Api-Key' }),
      );
      expect(rule).not.toHaveProperty('header');
      expect(rule).not.toHaveProperty('needs');
    },
  );

  it('cleared by an edit goes, and so does needs: 2.0.1 can read the rule again', () => {
    const [named] = rulesAfter([], raw('X-Api-Key'));
    const [plain] = rulesAfter([named as Rule], {
      type: 'UPDATE_RULE',
      data: { ...input('a'), scheme: 'Raw', token: 'key-1' },
    });
    expect(plain).not.toHaveProperty('header');
    expect(plain).not.toHaveProperty('needs');
  });

  it.each([
    ['X-A B', "can't have spaces"],
    ['X-A:', "can't have spaces"],
    ['Cookie', 'sign you out'],
    ['host', 'wrong site'],
    ['Content-Length', 'breaks the request'],
  ])('"%s" is refused on save', (header, reason) => {
    const changed = changeRules([], raw(header), 9, 50);
    expect('error' in changed && changed.error).toContain(reason);
  });

  it('is not checked on a rule that is off, so one can always be turned off', () => {
    const off = add({ ...input('a'), scheme: 'Raw', token: 'k', header: 'Cookie', enabled: false });
    expect(rulesAfter([], off)).toHaveLength(1);
  });
});

describe('a token with a line break', () => {
  it.each([
    ['Bearer', 'one\ntwo'],
    ['Bearer', 'one\rtwo'],
    ['Raw', 'one\u0000two'],
  ] as const)('is refused for %s, as Chrome would refuse every rule with it', (scheme, token) => {
    const changed = changeRules([], add({ ...input('a'), scheme, token }), 9, 50);
    expect(changed).toEqual({
      error: 'This token has a line break in it. Paste it again on one line.',
    });
  });

  it('is fine as a Basic password, which goes in base64', () => {
    const basic = { ...input('a'), scheme: 'Basic' as const, username: 'me', token: 'one\ntwo' };
    expect(rulesAfter([], add(basic))).toHaveLength(1);
  });

  it('is refused when an edit changes the token to one, and not when the edit keeps a stored one', () => {
    const stored = storedRule('a', 1, { token: 'one\ntwo' });
    const keep = { ...input('a', { site: 'fixed.com' }), token: 'one\ntwo' };
    expect(rulesAfter([stored], { type: 'UPDATE_RULE', data: keep })[0]?.site).toBe('fixed.com');

    const change = { ...input('a'), token: 'three\nfour' };
    expect(changeRules([stored], { type: 'UPDATE_RULE', data: change }, 9, 50)).toEqual({
      error: 'This token has a line break in it. Paste it again on one line.',
    });
    const clean = storedRule('b', 2);
    const broken = { ...input('b'), token: 'one\ntwo' };
    expect(changeRules([clean], { type: 'UPDATE_RULE', data: broken }, 9, 50)).toHaveProperty(
      'error',
    );
  });

  it('can still be turned off when stored, since a rule that is off never goes to Chrome', () => {
    const stored = storedRule('a', 1, { token: 'one\ntwo' });
    const off = { ...input('a'), token: 'one\ntwo', enabled: false };
    expect(rulesAfter([stored], { type: 'UPDATE_RULE', data: off })[0]?.enabled).toBe(false);
  });
});

describe('page loads', () => {
  const paged = (id: string, extra: Partial<RuleInput> = {}) =>
    input(id, { site: `${id}.com`, pageLoads: true, ...extra });

  it('gives a new rule two page-load ids after its chromeId, and the rule needs 2.1 to read it', () => {
    const changed = changeRules([], add(paged('a')), 9, 50);
    if ('error' in changed) throw new Error(changed.error);
    expect(changed.rules[0]).toMatchObject({
      chromeId: 9,
      pageLoads: true,
      pageChromeIds: [10, 11],
      needs: 2,
    });
    expect(changed.nextChromeId).toBe(12);
  });

  it('gives a rule its ids when an edit turns page loads on, keeps them off, and reuses them on again', () => {
    const update = (rule: RuleInput) => ({ type: 'UPDATE_RULE' as const, data: rule });
    const on = changeRules([storedRule('a', 1)], update(paged('a')), 9, 50);
    if ('error' in on) throw new Error(on.error);
    expect(on.rules[0]).toMatchObject({ chromeId: 1, pageChromeIds: [9, 10], needs: 2 });
    expect(on.nextChromeId).toBe(11);

    const off = changeRules(on.rules, update(input('a')), on.nextChromeId, 60);
    if ('error' in off) throw new Error(off.error);
    expect(off.rules[0]).toMatchObject({ pageChromeIds: [9, 10] });
    expect(off.rules[0]).not.toHaveProperty('pageLoads');
    expect(off.rules[0]).not.toHaveProperty('needs');

    const again = changeRules(off.rules, update(paged('a')), off.nextChromeId, 70);
    if ('error' in again) throw new Error(again.error);
    expect(again.rules[0]).toMatchObject({ pageChromeIds: [9, 10], pageLoads: true });
    expect(again.nextChromeId).toBe(11);
  });

  it('ignores page-load ids the panel sends: only the worker gives them', () => {
    const sent = { ...paged('a'), pageChromeIds: [1, 2] } as RuleInput;
    expect(rulesAfter([], add(sent))[0]).toMatchObject({ pageChromeIds: [10, 11] });
  });

  it('refuses to restore a rule whose page-load id another rule holds now', () => {
    const was = storedRule('gone', 3, { pageLoads: true, needs: 2, pageChromeIds: [7, 8] });
    const holder = storedRule('b', 8);
    const changed = changeRules(
      [holder],
      { type: 'RESTORE_RULE', data: { rule: was, index: 0 } },
      9,
      50,
    );
    expect(changed).toEqual({ error: expect.stringContaining('changed meanwhile') });
  });
});

describe("a row's switch (SWITCH_RULE)", () => {
  const sw = (id: string, enabled: boolean): RuleChange => ({
    type: 'SWITCH_RULE',
    data: { id, enabled },
  });

  // Two panel windows: one saves a new token, the other still shows the old copy and is switched off. The
  // switch carries only whether the rule is on, so the new token is kept.
  it('keeps a token saved since the window switching it last saw the rule', () => {
    const stored = [storedRule('a', 1, { token: 'newer-token', label: 'API', order: 3 })];
    const [rule] = rulesAfter(stored, sw('a', false), 9, 60);
    expect(rule).toEqual({ ...stored[0], enabled: false, updatedAt: 60 });

    // An old copy sent whole, as the switch did before, would write the old token back.
    const old = { ...input('a'), token: 'older-token', label: 'API' };
    expect(
      rulesAfter(stored, { type: 'UPDATE_RULE', data: { ...old, enabled: false } })[0]?.token,
    ).toBe('older-token');
  });

  it('turns a rule on as an edit would, refusing one with no token', () => {
    const off = [storedRule('a', 1, { enabled: false })];
    expect(rulesAfter(off, sw('a', true))[0]?.enabled).toBe(true);
    const empty = [storedRule('a', 1, { enabled: false, token: '' })];
    expect(changeRules(empty, sw('a', true), 9, 1)).toEqual({ error: 'Enter a token.' });
  });

  it("refuses a rule that's gone or from a later release", () => {
    expect(changeRules([], sw('a', false), 9, 1)).toEqual({
      error: expect.stringContaining('no longer exists'),
    });
    const later = [storedRule('a', 1, { needs: READER + 1 })];
    expect(changeRules(later, sw('a', false), 9, 1)).toEqual({
      error: expect.stringContaining('newer Auth HI!'),
    });
  });

  it('asks Chrome about an exact site it turns on', async () => {
    const local = fakeLocal();
    await setRules(local, [storedRule('a', 1, { site: 'a.com', exact: true, enabled: false })], 2);
    const refuses = vi.fn(async () => ({ isSupported: false, reason: 'syntaxError' }));
    const result = await saveChange(local, sw('a', true), refuses, 7);
    expect(refuses).toHaveBeenCalled();
    expect(result).toEqual({ saved: false, reason: "Chrome can't use this rule's address." });
  });
});
