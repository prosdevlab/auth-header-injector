/**
 * Typed URL patterns: how specific a pattern is, the Chrome filter 0.1.3 made from it, and whether it
 * names a plain host and path. Pure.
 */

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
