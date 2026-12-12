import type { AuthScheme } from '@/shared/types';

/** How the panel names each kind of token. Raw is stored as Raw and shown as "As is". */
const SCHEME_NAMES: Record<AuthScheme, string> = { Bearer: 'Bearer', Basic: 'Basic', Raw: 'As is' };

/** Shorter than this, even 4 characters give too much of a token away. */
const SHORT_TOKEN = 8;

/**
 * A rule's token as a row shows it: its kind and its last 4 characters, never the rest. "Bearer, ends in 9f2c";
 * "As is, short token" when 4 characters would be half of it or more.
 */
export function tokenSummary(scheme: AuthScheme | undefined, token: string): string {
  const kind = SCHEME_NAMES[scheme ?? 'Bearer'];
  const last = lastFour(token);
  return last ? `${kind}, ends in ${last}` : `${kind}, short token`;
}

/** A token's last 4 characters, or undefined when it is too short to show any. */
export function lastFour(token: string): string | undefined {
  return token.length < SHORT_TOKEN ? undefined : token.slice(-4);
}

/** The header's status line under "On" or "Off". */
export function statusLine(on: boolean, enabledRules: number, allRules: number): string {
  if (!on) return 'Not adding any headers';
  if (allRules === 0) return 'No rules yet';
  const rules = allRules === 1 ? 'rule' : 'rules';
  return `Adding headers with ${enabledRules} of ${allRules} ${rules}`;
}
