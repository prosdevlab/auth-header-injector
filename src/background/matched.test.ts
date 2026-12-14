import { describe, expect, it, vi } from 'vitest';
import type { Rule } from '@/shared/types';
import { type MatchedRulesApi, matchedOn } from './matched';
import { fromV1 } from './storage';

const rule = (id: string, chromeId: number): Rule =>
  fromV1(
    {
      id,
      pattern: `${id}.com`,
      token: 't',
      scheme: 'Bearer',
      enabled: true,
      createdAt: 1,
      updatedAt: 1,
    },
    chromeId,
  );

const match = (ruleId: number, timeStamp: number, rulesetId = '_dynamic') => ({
  rule: { ruleId, rulesetId },
  timeStamp,
});

function chromeAnswering(rulesMatchedInfo: ReturnType<typeof match>[]) {
  return {
    getMatchedRules: vi.fn(async () => ({ rulesMatchedInfo })),
  } satisfies MatchedRulesApi;
}

describe('matchedOn', () => {
  const rules = [rule('a', 1), rule('b', 2)];

  it('maps Chrome ids back to rules, one entry per rule, newest first', async () => {
    const dnr = chromeAnswering([match(1, 100), match(2, 300), match(1, 200)]);

    const result = await matchedOn(dnr, 7, async () => rules);

    expect(dnr.getMatchedRules).toHaveBeenCalledWith({ tabId: 7 });
    expect(result).toEqual({
      status: 'ok',
      matches: [
        { rule: rules[1], at: 300, count: 1 },
        { rule: rules[0], at: 200, count: 2 },
      ],
    });
  });

  it('drops a match whose rule was deleted since, and any outside the dynamic rules', async () => {
    const dnr = chromeAnswering([match(9, 100), match(1, 50, 'static_ruleset')]);
    expect(await matchedOn(dnr, 7, async () => rules)).toEqual({ status: 'ok', matches: [] });
  });

  it("maps any of a page-load rule's ids to it, as one entry", async () => {
    const paged: Rule = { ...rule('p', 3), pageLoads: true, needs: 2, pageChromeIds: [40, 41] };
    const dnr = chromeAnswering([match(40, 100), match(41, 200), match(3, 50)]);

    expect(await matchedOn(dnr, 7, async () => [paged])).toEqual({
      status: 'ok',
      matches: [{ rule: paged, at: 200, count: 3 }],
    });
  });

  it('types the quota error, after exactly one call', async () => {
    const message = 'This request exceeds the MAX_GETMATCHEDRULES_CALLS_PER_INTERVAL quota.';
    const dnr = { getMatchedRules: vi.fn().mockRejectedValue(new Error(message)) };

    expect(await matchedOn(dnr, 7, async () => rules)).toEqual({ status: 'quota', message });
    expect(dnr.getMatchedRules).toHaveBeenCalledTimes(1);
  });

  it('rejects any other error, after exactly one call', async () => {
    const dnr = { getMatchedRules: vi.fn().mockRejectedValue(new Error('No tab with id: 7.')) };

    await expect(matchedOn(dnr, 7, async () => rules)).rejects.toThrow('No tab with id');
    expect(dnr.getMatchedRules).toHaveBeenCalledTimes(1);
  });

  it('asks Chrome before reading the rules, so nothing comes between the gesture and the call', async () => {
    const order: string[] = [];
    const dnr = {
      getMatchedRules: vi.fn(async () => {
        order.push('chrome');
        return { rulesMatchedInfo: [] };
      }),
    };

    await matchedOn(dnr, 7, async () => {
      order.push('rules');
      return rules;
    });

    expect(order).toEqual(['chrome', 'rules']);
  });
});
