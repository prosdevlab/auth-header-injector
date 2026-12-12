import { describe, expect, it, vi } from 'vitest';
import type { AuthRule, Rule } from '@/shared/types';
import { changeRules, type PanelChange, savePanelChange, toPanelRule } from './panelShape';
import { patternOf } from './rules';
import { fromV1, setRules } from './storage';
import { toUrlFilter } from './utils/requestTracking';

const PATTERNS = [
  'api.example.com',
  'api.example.com/v1',
  '*.example.com',
  'https://api.example.com/v1',
  '||api.example.com^',
  '|https://api.example.com',
  'api.*.example.com',
];

const panelRule = (id: string, pattern: string): AuthRule => ({
  id,
  pattern,
  token: `token-${id}`,
  scheme: 'Basic',
  label: `Label ${id}`,
  enabled: true,
  createdAt: 1,
  updatedAt: 2,
});

describe('toPanelRule', () => {
  it.each(PATTERNS)('shows %s exactly as it was typed', (pattern) => {
    const rule = panelRule('1', pattern);
    expect(toPanelRule(fromV1(rule, 1))).toEqual(rule);
  });
});

/** Local storage, answering the way chrome.storage does. */
function fakeLocal() {
  const data: Record<string, unknown> = {};
  const local = {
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
  return local;
}

/** Saves each change in turn, as the worker does, and returns the last result. */
async function save(local: ReturnType<typeof fakeLocal>, ...changes: PanelChange[]) {
  let result: Awaited<ReturnType<typeof savePanelChange>> | undefined;
  for (const change of changes) result = await savePanelChange(local, change);
  return result;
}

const add = (rule: AuthRule): PanelChange => ({ type: 'ADD_RULE', data: rule });
const stored = (local: ReturnType<typeof fakeLocal>) =>
  (local.data.rules_v2 as Rule[] | undefined) ?? [];

describe('changeRules', () => {
  it('keeps an edited rule its chromeId and username, and gives a new rule the next id', () => {
    const before = [{ ...fromV1(panelRule('a', 'a.com/v1'), 5), username: 'me' }];

    const edited = changeRules(before, { type: 'UPDATE_RULE', data: panelRule('a', 'a.com') }, 6);
    if ('error' in edited) throw new Error(edited.error);
    const added = changeRules(edited.rules, add(panelRule('new', 'b.com')), edited.nextChromeId);
    if ('error' in added) throw new Error(added.error);

    expect(added.rules.map((r) => [r.id, r.chromeId])).toEqual([
      ['a', 5],
      ['new', 6],
    ]);
    expect(added.rules[0]).toMatchObject({ site: 'a.com', username: 'me' });
    expect(added.rules[0]?.path).toBeUndefined(); // the edit dropped the path
    expect(added.nextChromeId).toBe(7);
  });

  it.each(PATTERNS)('saves %s back unchanged, with the same Chrome filter', (pattern) => {
    const before = [{ ...fromV1(panelRule('1', pattern), 3), username: 'me' }];

    const after = changeRules(
      before,
      { type: 'UPDATE_RULE', data: before.map(toPanelRule)[0] as AuthRule },
      4,
    );

    expect(after).toEqual({ rules: before, nextChromeId: 4 });
    expect(toUrlFilter(patternOf(before[0] as Rule))).toBe(toUrlFilter(pattern));
  });

  it('deletes only the rule named, and deleting it again changes nothing', () => {
    const before = [fromV1(panelRule('a', 'a.com'), 1), fromV1(panelRule('b', 'b.com'), 2)];
    const del = { type: 'DELETE_RULE', data: { id: 'b' } } as const;

    const once = changeRules(before, del, 3);
    const twice = 'rules' in once ? changeRules(once.rules, del, 3) : once;

    expect(once).toEqual({ rules: [before[0]], nextChromeId: 3 });
    expect(twice).toEqual(once);
  });

  it('reorders the rules, and refuses a list that is not exactly the stored rules', () => {
    const [a, b] = [fromV1(panelRule('a', 'a.com'), 1), fromV1(panelRule('b', 'b.com'), 2)];
    const reorder = (ids: string[]) => changeRules([a, b], { type: 'REORDER', data: { ids } }, 3);

    expect(reorder(['b', 'a'])).toEqual({ rules: [b, a], nextChromeId: 3 });
    for (const ids of [['a'], ['a', 'a'], ['a', 'c'], ['a', 'b', 'c']]) {
      expect(reorder(ids)).toEqual({ error: expect.any(String) });
    }
  });

  it('refuses to add a rule whose id exists, or edit one that is gone', () => {
    const before = [fromV1(panelRule('a', 'a.com'), 1)];
    expect(changeRules(before, add(panelRule('a', 'b.com')), 2)).toEqual({
      error: expect.any(String),
    });
    expect(
      changeRules(before, { type: 'UPDATE_RULE', data: panelRule('gone', 'b.com') }, 2),
    ).toEqual({
      error: expect.any(String),
    });
  });
});

describe('savePanelChange', () => {
  it('saves and returns every rule as the panel shows them', async () => {
    const local = fakeLocal();
    const result = await save(
      local,
      add(panelRule('a', 'a.com/v1')),
      add(panelRule('b', '*.b.com')),
    );
    expect(result).toEqual({
      saved: true,
      rules: [panelRule('a', 'a.com/v1'), panelRule('b', '*.b.com')],
    });
  });

  it('never gives a new rule the chromeId of one deleted', async () => {
    const local = fakeLocal();
    await save(
      local,
      add(panelRule('a', 'a.com')),
      add(panelRule('b', 'b.com')),
      { type: 'DELETE_RULE', data: { id: 'b' } }, // chromeId 2
      add(panelRule('c', 'c.com')),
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
      fromV1(panelRule(`r${i}`, `a.com/r${i}`), i + 1),
    );
    await setRules(local, rules, count + 1);
    local.set.mockClear();
    return { local, before: structuredClone(local.data) };
  }

  it('refuses the 301st enabled rule, and writes nothing', async () => {
    const { local, before } = await holding(300);

    const result = await save(local, add(panelRule('r300', 'a.com/r300')));

    expect(result).toEqual({ saved: false, reason: expect.stringContaining('300') });
    expect(local.set).not.toHaveBeenCalled();
    expect(local.data).toEqual(before);
  });

  it('refuses turning on a rule past 300', async () => {
    const { local } = await holding(300);
    const off = { ...panelRule('off', 'b.com'), enabled: false };
    expect((await save(local, add(off)))?.saved).toBe(true);

    const result = await save(local, { type: 'UPDATE_RULE', data: { ...off, enabled: true } });

    expect(result?.saved).toBe(false);
  });

  it('still saves a change that adds no enabled rule, even over 300', async () => {
    const { local } = await holding(301);

    expect((await save(local, add({ ...panelRule('x', 'x.com'), enabled: false })))?.saved).toBe(
      true,
    );
    expect(
      (
        await save(local, {
          type: 'UPDATE_RULE',
          data: { ...panelRule('r0', 'a.com/r0'), token: 'new' },
        })
      )?.saved,
    ).toBe(true);
    expect(
      (
        await save(local, {
          type: 'UPDATE_RULE',
          data: { ...panelRule('r1', 'a.com/r1'), enabled: false },
        })
      )?.saved,
    ).toBe(true);
    expect((await save(local, { type: 'DELETE_RULE', data: { id: 'r2' } }))?.saved).toBe(true);
  });
});
