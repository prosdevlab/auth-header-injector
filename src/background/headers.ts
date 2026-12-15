/**
 * Which header names and values a rule may set. Chrome refuses a name that isn't an HTTP token and a value
 * with CR, LF or NUL, and with one refused rule it refuses them all; Auth HI! also refuses a few names
 * Chrome accepts, whose value Chrome or the site depends on. Held to Chrome by tests/e2e/headers.spec.ts.
 */

/** The header a rule sets when it names none. Bearer and Basic always set it. */
export const AUTHORIZATION = 'Authorization';

/** An HTTP token (RFC 9110): letters, digits and ! # $ % & ' * + - . ^ _ ` | ~. */
const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/** Names Chrome accepts but Auth HI! refuses, by lowercase name, with the reason a person sees. */
const REFUSED = new Map<string, string>([
  ['cookie', "Setting Cookie would replace the site's cookies and sign you out."],
  ['host', 'Chrome sets Host from the address; changing it sends the request to the wrong site.'],
  [
    'content-length',
    "Chrome sets Content-Length from the request's body; changing it breaks the request.",
  ],
]);

/** Hop-by-hop headers (RFC 9110): Chrome accepts them, but they steer the connection itself. */
const HOP_BY_HOP = new Set(['connection', 'transfer-encoding', 'upgrade', 'te']);

/** Why a rule can't set a header with this name, or undefined when it can. */
export function headerProblem(name: string): string | undefined {
  if (!TOKEN.test(name)) {
    return "A header name can't have spaces or characters like : or ( ). Use letters, digits and hyphens, like X-API-Key.";
  }
  const lower = name.toLowerCase();
  if (HOP_BY_HOP.has(lower)) {
    return `${name} is about the connection, not the request: setting it can break every request to the site.`;
  }
  return REFUSED.get(lower);
}

/** Why a header can't carry this value, or undefined when it can: Chrome refuses CR, LF and NUL. */
export function valueProblem(value: string): string | undefined {
  return /[\r\n\0]/.test(value)
    ? 'This token has a line break in it. Paste it again on one line.'
    : undefined;
}

/** Whether two header names are the same header: names are compared without case. */
export function sameHeader(a: string | undefined, b: string | undefined): boolean {
  return (a ?? AUTHORIZATION).toLowerCase() === (b ?? AUTHORIZATION).toLowerCase();
}
