import { describe, expect, it } from 'vitest';
import {
  activeRuleIds,
  countForPatterns,
  domainsForPatterns,
  lastSeenForPatterns,
  type RequestStatsMap,
} from './requestStats';

const stats: RequestStatsMap = {
  'api.lytics.io': { count: 3, lastSeen: 10, ruleIds: ['a'] },
  'cdn.lytics.io': { count: 2, lastSeen: 30, ruleIds: ['a', 'b'] },
  'api.github.com': { count: 5, lastSeen: 20, ruleIds: ['c'] },
};

describe('request stats', () => {
  it('lists every rule seen adding a header', () => {
    expect(activeRuleIds(stats)).toEqual(new Set(['a', 'b', 'c']));
    expect(activeRuleIds({})).toEqual(new Set());
  });

  it('counts and dates the requests to the domains the patterns cover', () => {
    expect(countForPatterns(stats, ['*.lytics.io'])).toBe(5);
    expect(lastSeenForPatterns(stats, ['*.lytics.io'])).toBe(30);
    expect(countForPatterns(stats, [])).toBe(0);
    expect(lastSeenForPatterns(stats, ['nothing.example'])).toBeNull();
  });

  it('lists the covered domains, most recent first, without changing the stats', () => {
    const before = structuredClone(stats);
    expect(domainsForPatterns(stats, ['*.lytics.io']).map((d) => d.domain)).toEqual([
      'cdn.lytics.io',
      'api.lytics.io',
    ]);
    expect(stats).toEqual(before);
  });
});
