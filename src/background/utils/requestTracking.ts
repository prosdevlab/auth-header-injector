/**
 * Pure utility functions for request tracking and rule matching
 * These are extracted for testability
 */

import type { AuthRule } from '@/shared/types';

/**
 * Calculate pattern specificity (higher = more specific)
 * More specific patterns have fewer wildcards and more specific parts
 *
 * This is a pure function used to determine rule priority when multiple rules match.
 * Higher specificity = higher priority = rule wins when multiple match.
 *
 * @param pattern - URL pattern (e.g., "*.api.com", "api.staging.com")
 * @returns Specificity score (higher = more specific)
 *
 * @example
 * calculateSpecificity("api.staging.com") // Higher (more specific)
 * calculateSpecificity("*.api.com") // Lower (less specific)
 * calculateSpecificity("*.com") // Lowest (least specific)
 */
export function calculateSpecificity(pattern: string): number {
  // Remove protocol if present (e.g., "https://" or "*://")
  const withoutScheme = pattern.replace(/^\|{0,2}[^:/]+:\/\//, '').replace(/^\|{1,2}/, '');
  const slash = withoutScheme.indexOf('/');
  const host = slash === -1 ? withoutScheme : withoutScheme.slice(0, slash);
  const path = slash === -1 ? '' : withoutScheme.slice(slash).replace(/[?#].*$/, '');

  // Count wildcards (fewer = more specific)
  const wildcardCount = (host.match(/\*/g) || []).length;

  // Count specific parts (more = more specific)
  const parts = host.split('.');
  const specificParts = parts.filter((p) => p !== '*' && p.length > 0).length;

  // A path narrows the rule: each real segment counts like a host part, so `api.example.com/v1`
  // outranks `api.example.com`. A wildcard-only path (`/*`) narrows nothing.
  const pathSegments = path.split('/').filter((p) => p.length > 0 && p !== '*').length;

  return (specificParts + pathSegments) * 10 - wildcardCount;
}

const SCHEME = /^([a-z][a-z0-9+.-]*:\/\/)(.*)$/i;
const HOST = /^(\*\.?)?((?:[a-z0-9-]+\.)*[a-z0-9-]+(?::\d+)?)(\/.*)?$/i;

/**
 * The `urlFilter` Chrome gets for a stored pattern, anchored to the domain.
 *
 * Unanchored, a filter matches anywhere in a URL: `api.github.com` would also match
 * `https://other.site/?next=api.github.com` and send the token there. A pattern that starts with a
 * host becomes `||host^` (that host and its subdomains, ending at the domain) or `||host/path`. A
 * leading `*` or `*.` is dropped, because `||` already covers subdomains. A pattern that is already anchored,
 * or that doesn't start with a plain host, is passed through as written.
 */
export function toUrlFilter(pattern: string): string {
  if (pattern.startsWith('|')) return pattern;
  const scheme = SCHEME.exec(pattern);
  const rest = scheme ? (scheme[2] ?? '') : pattern;
  const host = HOST.exec(rest);
  if (!host) return scheme ? `|${pattern}` : pattern;
  const [, , hostPort, path] = host;
  if (scheme && host[1]) return `|${pattern}`; // `https://*.example.com`: keep the wildcard as written
  const prefix = scheme ? `|${scheme[1]}` : '||';
  return `${prefix}${hostPort}${path ?? '^'}`;
}

/**
 * A pattern that starts with a plain host, split into that host (with any leading `*` or `*.`) and its path;
 * `null` for anything else: a scheme, a leading `|`, a wildcard inside the host. The parts join back into the
 * pattern exactly, so `toUrlFilter(site + (path ?? ''))` is the filter the pattern always had.
 */
export function readHostPattern(pattern: string): { site: string; path?: string } | null {
  if (pattern.startsWith('|') || SCHEME.test(pattern)) return null;
  const host = HOST.exec(pattern);
  if (!host) return null;
  const site = `${host[1] ?? ''}${host[2]}`;
  return host[3] === undefined ? { site } : { site, path: host[3] };
}

export interface DomainStats {
  count: number;
  lastSeen: number;
  ruleIds: string[];
}

export interface RequestStatsMap {
  [domain: string]: DomainStats;
}

/**
 * Extract hostname from a URL string
 * @param url - Full URL string
 * @returns Hostname or null if invalid
 */
export function extractHostname(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/**
 * Extract domain pattern from a rule pattern
 * Handles both simple wildcards and full URL patterns
 *
 * @param pattern - Rule pattern (e.g., "*.lytics.io" or "*://*.lytics.io/*")
 * @returns Domain pattern (e.g., "*.lytics.io")
 *
 * @example
 * extractDomainPattern("*.lytics.io") // "*.lytics.io"
 * extractDomainPattern("*://*.lytics.io/*") // "*.lytics.io"
 * extractDomainPattern("https://api.example.com/*") // "api.example.com"
 */
export function extractDomainPattern(pattern: string): string {
  // If pattern includes protocol, extract just the domain part
  if (pattern.includes('://')) {
    const match = pattern.match(/^[^:]+:\/\/([^/]+)/);
    if (match?.[1]) {
      return match[1]; // e.g., "*.lytics.io"
    }
  }
  return pattern;
}

/**
 * Check if a hostname matches a domain pattern
 *
 * @param hostname - The hostname to test (e.g., "api.lytics.io")
 * @param domainPattern - The pattern to match against (e.g., "*.lytics.io")
 * @returns True if hostname matches the pattern
 *
 * @example
 * matchesHostname("api.lytics.io", "*.lytics.io") // true
 * matchesHostname("api.lytics.io", "*.example.com") // false
 * matchesHostname("app.lytics.io", "api.lytics.io") // false
 */
export function matchesHostname(hostname: string, domainPattern: string): boolean {
  try {
    // Convert wildcard pattern to regex
    const pattern = domainPattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&') // Escape special chars
      .replace(/\*/g, '.*'); // Convert * to .*

    const regex = new RegExp(`^${pattern}$`, 'i');
    return regex.test(hostname);
  } catch {
    return false;
  }
}

/**
 * Check if a domain matches a rule pattern
 * Handles both simple domain patterns and full URL patterns with protocol
 *
 * @param domain - The domain to test (e.g., "api.lytics.io")
 * @param rulePattern - The rule pattern (e.g., "*.lytics.io" or "*://*.lytics.io/*")
 * @returns True if domain matches the pattern
 *
 * @example
 * domainMatchesRulePattern("api.lytics.io", "*.lytics.io") // true
 * domainMatchesRulePattern("api.lytics.io", "*://*.lytics.io/*") // true
 * domainMatchesRulePattern("api.lytics.io", "https://api.example.com/*") // false
 */
export function domainMatchesRulePattern(domain: string, rulePattern: string): boolean {
  const domainPattern = extractDomainPattern(rulePattern);
  return matchesHostname(domain, domainPattern);
}

/**
 * Find the first rule that matches a given URL
 *
 * @param url - The URL to match against
 * @param rules - Array of auth rules to check
 * @returns The matched rule or null
 */
export function findMatchingRule<R extends Pick<AuthRule, 'pattern'>>(
  url: string,
  rules: R[],
): R | null {
  const hostname = extractHostname(url);
  if (!hostname) return null;

  return (
    rules.find((rule) => {
      const domainPattern = extractDomainPattern(rule.pattern);
      return matchesHostname(hostname, domainPattern);
    }) || null
  );
}

/**
 * Update request statistics for a domain
 * Pure function - returns new stats object without mutating input
 *
 * @param currentStats - Current statistics map
 * @param domain - Domain to update stats for
 * @param ruleId - ID of the rule that matched
 * @returns New statistics map with updated values
 */
export function updateStats(
  currentStats: RequestStatsMap,
  domain: string,
  ruleId: string,
): RequestStatsMap {
  const newStats = { ...currentStats };

  // Update or create entry
  if (!newStats[domain]) {
    newStats[domain] = { count: 0, lastSeen: Date.now(), ruleIds: [] };
  } else {
    // Create a new object to avoid mutation
    newStats[domain] = { ...newStats[domain] };
  }

  newStats[domain].count += 1;
  newStats[domain].lastSeen = Date.now();

  // Add rule ID if not already tracked
  if (!newStats[domain].ruleIds.includes(ruleId)) {
    newStats[domain].ruleIds = [...newStats[domain].ruleIds, ruleId];
  }

  return newStats;
}
