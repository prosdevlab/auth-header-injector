import { describe, expect, it, vi } from 'vitest';
import { READER, type Rule } from '@/shared/types';
import { createApply, type DynamicRules, SKIPPED } from './apply';
import { fromV1, type StorageArea } from './storage';
import { createQueue } from './utils/serial';

type ChromeRule = chrome.declarativeNetRequest.Rule;

/** Chrome's dynamic rules: an update is all or nothing, and `refuse` can make Chrome reject one. */
function fakeChrome(initial: Array<{ id: number }> = []) {
  const applied = new Map<number, ChromeRule | { id: number }>(initial.map((r) => [r.id, r]));
  const dnr = {
    applied,
    refuse: undefined as ((rules: ChromeRule[]) => string | undefined) | undefined,
    getDynamicRules: vi.fn(async () => [...applied.values()]),
    updateDynamicRules: vi.fn(
      async ({
        removeRuleIds = [],
        addRules = [],
      }: Parameters<DynamicRules['updateDynamicRules']>[0]) => {
        const refused = dnr.refuse?.(addRules);
        if (refused) throw new Error(refused);
        for (const id of removeRuleIds) applied.delete(id);
        for (const rule of addRules) {
          if (applied.has(rule.id))
            throw new Error(`Rule with id ${rule.id} does not have a unique ID.`);
          applied.set(rule.id, rule);
        }
      },
    ),
  };
  return dnr satisfies DynamicRules;
}

function fakeLocal(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  const local = {
    data,
    get: vi.fn(async (keys: string | string[]) =>
      Object.fromEntries(
        [keys]
          .flat()
          .filter((key) => key in data)
          .map((key) => [key, data[key]]),
      ),
    ),
    set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(data, items)),
  };
  return local satisfies StorageArea;
}

let nextId = 1;
const rule = (id: string, pattern: string, enabled = true): Rule =>
  fromV1(
    { id, pattern, token: `token-${id}`, scheme: 'Bearer', enabled, createdAt: 1, updatedAt: 1 },
    nextId++,
  );

function setup(stored: Record<string, unknown>, applied: Array<{ id: number }> = [{ id: 99 }]) {
  const dnr = fakeChrome(applied);
  const local = fakeLocal(stored);
  const { rebuild } = createApply({ dnr, local, serial: createQueue(), now: () => 1234 });
  const filters = () =>
    [...dnr.applied.values()].map((r) => ('condition' in r ? r.condition.urlFilter : r.id));
  return { dnr, local, rebuild, filters };
}

describe('rebuild', () => {
  // was: should call disable then enable to update rules; should enable interceptor with auth rules
  it("replaces Chrome's rules with the enabled rules in storage, in one update", async () => {
    const { dnr, rebuild, filters } = setup({
      rules_v2: [rule('a', 'a.com'), rule('b', 'b.com', false)],
    });

    expect(await rebuild()).toEqual({ status: 'applied', count: 1 });

    expect(dnr.updateDynamicRules).toHaveBeenCalledTimes(1);
    expect(dnr.updateDynamicRules.mock.calls[0]?.[0].removeRuleIds).toEqual([99]);
    expect(filters()).toEqual(['||a.com^']);
  });

  // was: should handle empty rules
  it('removes every rule when storage has none', async () => {
    const { rebuild, filters } = setup({});
    expect(await rebuild()).toEqual({ status: 'applied', count: 0 });
    expect(filters()).toEqual([]);
  });

  // was: should remove all dynamic rules; when the extension is turned off › applies no rules …
  it('leaves no dynamic rules with the switch off', async () => {
    const { dnr, rebuild, filters } = setup({ rules_v2: [rule('a', 'a.com')], enabled_v2: false });

    expect(await rebuild()).toEqual({ status: 'off' });

    expect(filters()).toEqual([]);
    expect(dnr.updateDynamicRules.mock.calls.flatMap(([u]) => u.addRules ?? [])).toEqual([]);
  });

  // was: when the extension is turned off › applies the rules when the switch is on / never set
  it.each([
    ['on', { enabled_v2: true }],
    ['never set', {}],
  ])('applies the rules when the switch is %s', async (_label, switchState) => {
    const { rebuild, filters } = setup({ rules_v2: [rule('a', '*.example.com')], ...switchState });
    await rebuild();
    expect(filters()).toEqual(['||example.com^']);
  });

  // was: should emit interceptor:error on failure (it kept the old rules; now it fails closed)
  it('fails closed when Chrome refuses the rules, and stores the error naming the rule', async () => {
    const good = rule('good', 'a.com');
    const bad = rule('bad', 'b.com/é');
    const { dnr, local, rebuild, filters } = setup({ rules_v2: [good] });
    await rebuild();
    expect(filters()).toEqual(['||a.com^']);

    local.data.rules_v2 = [good, bad];
    dnr.refuse = (rules) =>
      rules.some((r) => r.id === bad.chromeId)
        ? `Rule with id ${bad.chromeId} specifies an incorrect value for the "condition.urlFilter" key.`
        : undefined;

    const result = await rebuild();

    expect(filters()).toEqual([]);
    const error = {
      message: `Rule with id ${bad.chromeId} specifies an incorrect value for the "condition.urlFilter" key.`,
      ruleId: 'bad',
      at: 1234,
    };
    expect(result).toEqual({ status: 'failed', error });
    expect(local.data.apply_error_v2).toEqual(error);
  });

  it('clears the stored error once a rebuild succeeds', async () => {
    const { local, rebuild } = setup({
      rules_v2: [rule('a', 'a.com')],
      apply_error_v2: { message: 'x', at: 1 },
    });
    await rebuild();
    expect(local.data.apply_error_v2).toBeNull();
  });

  // was: should reject when rule count exceeds 300. A save over 300 is refused first (savePanelRules);
  // this is the backstop, should storage hold more anyway: it fails closed.
  it('fails closed with more than 300 enabled rules', async () => {
    const rules = Array.from({ length: 301 }, (_, i) => rule(`r${i}`, `a.com/r${i}`));
    const { rebuild, filters, local } = setup({ rules_v2: rules });

    const result = await rebuild();

    expect(result).toMatchObject({
      status: 'failed',
      error: { message: expect.stringContaining('301/300') },
    });
    expect(filters()).toEqual([]);
    expect(local.data.apply_error_v2).toMatchObject({
      message: expect.stringContaining('301/300'),
    });
  });

  it('counts rules, not Chrome rules: 300 with page loads apply, as 900 Chrome rules', async () => {
    const rules = Array.from({ length: 300 }, (_, i): Rule => {
      const base = rule(`p${i}`, `p.com/p${i}`);
      return { ...base, pageLoads: true, needs: 2, pageChromeIds: [5000 + 2 * i, 5001 + 2 * i] };
    });
    const { dnr, rebuild } = setup({ rules_v2: rules });

    expect(await rebuild()).toEqual({ status: 'applied', count: 300 });
    expect(dnr.applied.size).toBe(900);
  });

  it('names the rule when Chrome refuses one of its page-load ids', async () => {
    const paged: Rule = {
      ...rule('paged', 'p.com'),
      pageLoads: true,
      needs: 2,
      pageChromeIds: [700, 701],
    };
    const { dnr, rebuild } = setup({ rules_v2: [paged] });
    dnr.refuse = (rules) =>
      rules?.some((r) => r.id === 701)
        ? 'Rule with id 701 specifies an incorrect value.'
        : undefined;

    expect(await rebuild()).toMatchObject({ status: 'failed', error: { ruleId: 'paged' } });
  });

  it('applies the second of two rebuilds started together last', async () => {
    const { dnr, local, rebuild, filters } = setup({ rules_v2: [rule('first', 'first.com')] });
    // The first rebuild's read of Chrome's rules is slow: without the queue, it would finish last.
    let release = () => {};
    const slow = new Promise<void>((done) => {
      release = done;
    });
    dnr.getDynamicRules.mockImplementationOnce(async () => {
      await slow;
      return [...dnr.applied.values()];
    });

    const first = rebuild();
    await vi.waitFor(() => expect(dnr.getDynamicRules).toHaveBeenCalled()); // it has read storage
    local.data.rules_v2 = [rule('second', 'second.com')];
    const second = rebuild();
    // Time for the second to finish, were it not waiting for the first.
    await new Promise((done) => setTimeout(done, 20));
    release();
    await Promise.all([first, second]);

    expect(filters()).toEqual(['||second.com^']);
  });

  it('runs the next rebuild after one that throws', async () => {
    const { dnr, rebuild, filters } = setup({ rules_v2: [rule('a', 'a.com')] });
    dnr.getDynamicRules.mockRejectedValueOnce(new Error('Chrome is shutting down'));

    await expect(rebuild()).rejects.toThrow('Chrome is shutting down');
    await rebuild();

    expect(filters()).toEqual(['||a.com^']);
  });
});

describe('rebuild with a rule it leaves out', () => {
  it('applies the others and names the rule whose value Chrome would refuse', async () => {
    const broken = { ...rule('broken', 'b.com'), token: 'one\ntwo' };
    const { local, rebuild, filters } = setup({ rules_v2: [rule('a', 'a.com'), broken] });

    expect(await rebuild()).toEqual({ status: 'applied', count: 1 });

    expect(filters()).toEqual(['||a.com^']);
    expect(local.data.apply_error_v2).toEqual({
      message: SKIPPED,
      ruleId: 'broken',
      at: 1234,
      skippedRuleIds: ['broken'],
    });
  });

  it('names every rule it left out', async () => {
    const broken = (id: string) => ({ ...rule(id, `${id}.com`), token: 'one\rtwo' });
    const { local, rebuild } = setup({ rules_v2: [broken('x'), rule('a', 'a.com'), broken('y')] });

    await rebuild();

    expect(local.data.apply_error_v2).toMatchObject({ ruleId: 'x', skippedRuleIds: ['x', 'y'] });
  });

  it('clears that error once the rule is fixed', async () => {
    const broken = { ...rule('broken', 'b.com'), token: 'one\ntwo' };
    const { local, rebuild } = setup({ rules_v2: [broken] });
    await rebuild();
    local.data.rules_v2 = [{ ...broken, token: 'one' }];

    await rebuild();

    expect(local.data.apply_error_v2).toBeNull();
  });

  it("applies nothing for a later release's rule, and stores no error for it", async () => {
    const later = { ...rule('later', 'l.com'), needs: READER + 1, header: 'X-Api-Key' } as Rule;
    const { local, rebuild, filters } = setup({ rules_v2: [later, rule('a', 'a.com')] });

    expect(await rebuild()).toEqual({ status: 'applied', count: 1 });

    expect(filters()).toEqual(['||a.com^']);
    expect(local.data.apply_error_v2).toBeUndefined();
  });
});
