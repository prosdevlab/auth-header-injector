import { describe, expect, it, vi } from 'vitest';
import type { AuthRule, Rule } from '@/shared/types';
import { fromPanelRules, savePanelRules, toPanelRule } from './panelShape';
import { fromV1, getNextChromeId, setRules } from './storage';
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

describe('fromPanelRules', () => {
  it('keeps a stored rule its chromeId and username, and gives a new rule the next id', () => {
    const stored = [{ ...fromV1(panelRule('a', 'a.com/v1'), 5), username: 'me' }];

    const { rules, nextChromeId } = fromPanelRules(
      [panelRule('a', 'a.com'), panelRule('new', 'b.com')],
      stored,
      6,
    );

    expect(rules.map((r) => [r.id, r.chromeId])).toEqual([
      ['a', 5],
      ['new', 6],
    ]);
    expect(rules[0]).toMatchObject({ site: 'a.com', username: 'me' });
    expect(rules[0]?.path).toBeUndefined(); // the edit dropped the path
    expect(nextChromeId).toBe(7);
  });

  it.each(PATTERNS)('saves %s back unchanged, with the same Chrome filter', (pattern) => {
    const stored = [{ ...fromV1(panelRule('1', pattern), 3), username: 'me' }];

    const { rules, nextChromeId } = fromPanelRules(stored.map(toPanelRule), stored, 4);

    expect(rules).toEqual(stored);
    expect(nextChromeId).toBe(4);
    const filter = (r: (typeof rules)[number]) =>
      toUrlFilter(r.filter ?? `${r.site}${r.path ?? ''}`);
    expect(rules.map(filter)).toEqual([toUrlFilter(pattern)]);
  });

  it('drops a rule the panel no longer lists', () => {
    const kept = fromV1(panelRule('a', 'a.com'), 1);
    const stored = [kept, fromV1(panelRule('b', 'b.com'), 2)];

    const { rules } = fromPanelRules([toPanelRule(kept)], stored, 3);

    expect(rules.map((r) => r.id)).toEqual(['a']);
  });

  it('never gives a new rule the chromeId of one deleted', async () => {
    const data: Record<string, unknown> = {};
    const local = {
      get: async (keys: string | string[]) =>
        Object.fromEntries(
          [keys]
            .flat()
            .filter((k) => k in data)
            .map((k) => [k, data[k]]),
        ),
      set: async (items: Record<string, unknown>) => void Object.assign(data, items),
    };
    /** One save from the panel, as the worker's SET_RULES does it. */
    const save = async (panelRules: AuthRule[]) => {
      const stored = (data.rules_v2 as Rule[] | undefined) ?? [];
      const result = fromPanelRules(panelRules, stored, await getNextChromeId(local));
      await setRules(local, result.rules, result.nextChromeId);
      return result.rules;
    };

    await save([panelRule('a', 'a.com'), panelRule('b', 'b.com')]);
    await save([panelRule('a', 'a.com')]); // b, chromeId 2, is deleted
    const rules = await save([panelRule('a', 'a.com'), panelRule('c', 'c.com')]);

    expect(rules.map((r) => [r.id, r.chromeId])).toEqual([
      ['a', 1],
      ['c', 3],
    ]);
  });
});

describe('savePanelRules', () => {
  /** Local storage already holding `count` enabled rules, saved through the panel. */
  async function holding(count: number) {
    const data: Record<string, unknown> = {};
    const local = {
      get: async (keys: string | string[]) =>
        Object.fromEntries(
          [keys]
            .flat()
            .filter((k) => k in data)
            .map((k) => [k, structuredClone(data[k])]),
        ),
      set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(data, items)),
    };
    const list = Array.from({ length: count }, (_, i) => panelRule(`r${i}`, `a.com/r${i}`));
    expect(await savePanelRules(local, list)).toEqual({ saved: true });
    local.set.mockClear();
    return { local, data, list, before: structuredClone(data) };
  }

  it('refuses the 301st enabled rule, and writes nothing', async () => {
    const { local, data, list, before } = await holding(300);

    const result = await savePanelRules(local, [...list, panelRule('r300', 'a.com/r300')]);

    expect(result).toEqual({ saved: false, reason: expect.stringContaining('300') });
    expect(local.set).not.toHaveBeenCalled();
    expect(data).toEqual(before);
  });

  it('refuses turning on a rule past 300', async () => {
    const { local, list } = await holding(300);
    const off = { ...panelRule('off', 'b.com'), enabled: false };
    expect(await savePanelRules(local, [...list, off])).toEqual({ saved: true });

    const result = await savePanelRules(local, [...list, { ...off, enabled: true }]);

    expect(result.saved).toBe(false);
  });

  it('still saves a change that adds no enabled rule, even over 300', async () => {
    const { local, list } = await holding(300);
    const over = [...list, panelRule('r300', 'a.com/r300')];
    expect((await savePanelRules(local, over)).saved).toBe(false);

    // A disabled rule, an edited token, and a rule turned off are all saved.
    expect(
      await savePanelRules(local, [...list, { ...panelRule('x', 'x.com'), enabled: false }]),
    ).toEqual({
      saved: true,
    });
    const edited = list.map((r, i) => (i === 0 ? { ...r, token: 'new' } : r));
    expect(await savePanelRules(local, edited)).toEqual({ saved: true });
    expect(await savePanelRules(local, list.slice(1))).toEqual({ saved: true });
  });
});
