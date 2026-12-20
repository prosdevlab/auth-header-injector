import { isExact, noToken } from '@/background/rules';
import type { AuthScheme, Rule } from '@/shared/types';

/** How the panel names each kind of token. Raw is stored as Raw and shown as "Custom". */
const SCHEME_NAMES: Record<AuthScheme, string> = {
  Bearer: 'Bearer',
  Basic: 'Basic',
  Raw: 'Custom',
};

/** Shorter than this, even 4 characters give too much of a token away. */
const SHORT_TOKEN = 8;

/**
 * A rule's token as a row shows it: its kind, or the header a Custom rule names in its place, and its last 4
 * characters, never the rest. "Bearer, ends in 9f2c"; "X-API-Key, ends in 7c1e"; "Custom, short token" when
 * 4 characters would be half of it or more.
 */
export function tokenSummary(
  scheme: AuthScheme | undefined,
  token: string,
  header?: string,
): string {
  const kind = header ?? SCHEME_NAMES[scheme ?? 'Bearer'];
  const last = lastFour(token);
  return last ? `${kind}, ends in ${last}` : `${kind}, short token`;
}

/**
 * A token's last 4 characters, or undefined when it is too short to show any. A line break or space at its
 * end isn't one of them: they wouldn't show.
 */
export function lastFour(token: string): string | undefined {
  const shown = token.replace(/[\s\0]+$/, '');
  return shown.length < SHORT_TOKEN ? undefined : shown.slice(-4);
}

/** The header's status line under "On" or "Off". While Chrome refuses the rules, none is added. */
export function statusLine(
  on: boolean,
  enabledRules: number,
  allRules: number,
  refused = false,
): string {
  if (!on) return 'No headers are being added';
  if (refused) return 'No headers are being added: Chrome refused a rule';
  if (allRules === 0) return 'No rules yet';
  const rules = allRules === 1 ? 'rule' : 'rules';
  return `Adding headers with ${enabledRules} of ${allRules} ${rules}`;
}

/**
 * What a rule covers, as its row says it: "api.github.com" for one host, "staging.example.com and its
 * subdomains", or a filter "kept as written".
 */
export function coverText(rule: Rule): string {
  if (rule.filter !== undefined) return `${rule.filter}, kept as written`;
  const where = `${rule.site.replace(/^\*\.?/, '')}${rule.path ?? ''}`;
  return isExact(rule) ? where : `${where} and its subdomains`;
}

export { noToken };

/**
 * A rule's kind of token, as its row says it: a Basic rule by its user, never its password. A rule with no
 * token yet says only its kind, or the header a Custom rule names.
 */
export function kindText(rule: Rule): string {
  const header = rule.scheme === 'Raw' ? rule.header : undefined;
  if (noToken(rule)) return header ?? SCHEME_NAMES[rule.scheme];
  return rule.scheme === 'Basic'
    ? `Basic, user ${rule.username ?? ''}`
    : tokenSummary(rule.scheme, rule.token, header);
}
