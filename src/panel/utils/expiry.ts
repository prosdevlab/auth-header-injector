import type { Rule } from '@/shared/types';

/** The furthest from 1970 a Date reaches, in milliseconds either way. */
const LATEST = 8.64e15;

/** A base64url part of a JWT: letters, digits, `-` and `_`, without padding. */
const PART = /^[A-Za-z0-9_-]+$/;

/** A base64url string's bytes read as UTF-8, or undefined when it isn't base64url. */
function fromBase64Url(text: string): string | undefined {
  if (!PART.test(text) || text.length % 4 === 1) return undefined;
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/**
 * When a rule's token expires, in milliseconds, read from a JWT's `exp` (seconds, RFC 7519 §4.1.4): for
 * Bearer, and for Custom after a leading `Bearer `. A token of three dot-separated parts whose middle decodes
 * to JSON with a numeric `exp`; anything else, Basic, five-part tokens and what won't decode, gives undefined.
 * Nothing is stored: the panel works it out when it shows the rule.
 */
export function expiryOf(rule: Pick<Rule, 'scheme' | 'token'>): number | undefined {
  if (rule.scheme === 'Basic') return undefined;
  let token = rule.token.trim();
  if (rule.scheme === 'Raw') {
    const bearer = /^Bearer\s+/i.exec(token);
    if (!bearer) return undefined;
    token = token.slice(bearer[0].length);
  }
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => part === '')) return undefined;
  const payload = fromBase64Url(parts[1] ?? '');
  if (payload === undefined) return undefined;
  try {
    const claims: unknown = JSON.parse(payload);
    if (typeof claims !== 'object' || claims === null || !('exp' in claims)) return undefined;
    const { exp } = claims;
    if (typeof exp !== 'number') return undefined;
    const at = exp * 1000;
    // Past ±8.64e15 ms a Date can't hold it, and formatting it would throw.
    return Math.abs(at) <= LATEST ? at : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the token has expired at `now`: `exp` is the first moment it's no longer valid. */
export const expired = (rule: Pick<Rule, 'scheme' | 'token'>, now: number): boolean => {
  const at = expiryOf(rule);
  return at !== undefined && at <= now;
};

/** One formatter per language and time zone, so a long list of rows doesn't build one per row. */
const formatters = new Map<string, Intl.DateTimeFormat>();

/** A moment as the browser's language and time zone write it, always with its date: "18 Dec 2026, 14:02". */
const dateOf = (at: number, locale?: string, timeZone?: string): string => {
  const key = `${locale ?? ''}|${timeZone ?? ''}`;
  let format = formatters.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...(timeZone ? { timeZone } : {}),
    });
    formatters.set(key, format);
  }
  return format.format(at);
};

/** "This token expired on 18 Dec 2026, 14:02.", for the sheet. */
export const expiredText = (at: number, locale?: string, timeZone?: string): string =>
  `This token expired on ${dateOf(at, locale, timeZone)}.`;

/**
 * "Expires 18 Dec 2026, 14:02", for a token still to expire. With its date, never "today" or a time alone, so
 * it stays true however long the panel stays open; once the time has passed, the next draw says "Expired".
 */
export const expiresText = (at: number, locale?: string, timeZone?: string): string =>
  `Expires ${dateOf(at, locale, timeZone)}`;
