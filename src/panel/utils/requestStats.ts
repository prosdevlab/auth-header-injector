/**
 * The request stats, read for the context bar. Pure: stats in, numbers out.
 */

import {
  type DomainStats,
  domainMatchesRulePattern,
  type RequestStatsMap,
} from '@/background/utils/requestTracking';

export type { DomainStats, RequestStatsMap };

type Entry = { domain: string; stat: DomainStats };

const entries = (stats: RequestStatsMap): Entry[] =>
  Object.entries(stats).map(([domain, stat]) => ({ domain, stat }));

/** The domains whose requests any of the patterns covers. */
const covered = (stats: RequestStatsMap, patterns: string[]): Entry[] =>
  entries(stats).filter(({ domain }) =>
    patterns.some((pattern) => domainMatchesRulePattern(domain, pattern)),
  );

/** Every rule that has added a header to at least one request. */
export const activeRuleIds = (stats: RequestStatsMap): Set<string> =>
  new Set(Object.values(stats).flatMap((stat) => stat.ruleIds));

/** How many requests went to domains the patterns cover. */
export const countForPatterns = (stats: RequestStatsMap, patterns: string[]): number =>
  covered(stats, patterns).reduce((sum, { stat }) => sum + stat.count, 0);

/** The latest request to a domain the patterns cover, or null if there was none. */
export const lastSeenForPatterns = (stats: RequestStatsMap, patterns: string[]): number | null =>
  covered(stats, patterns).reduce<number | null>(
    (latest, { stat }) => (latest === null || stat.lastSeen > latest ? stat.lastSeen : latest),
    null,
  );

/** The domains the patterns cover, most recent first. */
export const domainsForPatterns = (stats: RequestStatsMap, patterns: string[]): Entry[] =>
  covered(stats, patterns).sort((a, b) => b.stat.lastSeen - a.stat.lastSeen);
