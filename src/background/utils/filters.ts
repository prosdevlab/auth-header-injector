/**
 * Chrome's `urlFilter` syntax, for the rule sheet: whether Chrome accepts a filter, and whether it matches an
 * address. Pure. An end-to-end test holds both to what Chrome does.
 */

/**
 * Why Chrome would refuse a filter, or undefined if it accepts it. Chrome refuses only an empty filter, one
 * with a character outside ASCII, and one that starts with `||*`: it accepts any other string, even one
 * that can never match.
 */
export function checkFilter(filter: string): string | undefined {
  if (filter === '') return 'Enter a filter.';
  const outside = [...filter].find((char) => (char.codePointAt(0) ?? 0) > 0x7f);
  if (outside) return `Chrome can't use this filter: ${outside} isn't plain ASCII.`;
  if (filter.startsWith('||*')) {
    return "Chrome can't use this filter: it can't start with ||*. Start it with * instead.";
  }
  return undefined;
}

/** A character that `^` matches: anything but a letter, a digit or one of `_ - . %`. */
const SEPARATOR = '(?:[^a-z0-9_\\-.%]|$)';
/** The start of a host, or of one of its subdomains, for `||`. */
const DOMAIN_START = '^[a-z][a-z0-9+.\\-]*://(?:[^/?#@]*@)?(?:[^/?#:@]*\\.)?';

/**
 * Whether a rule's condition covers an address, as Chrome matches it: a `urlFilter` by `matches`, a
 * `regexFilter` as a regex, case ignored, on the address as Chrome writes it.
 */
export function covers(
  condition: { urlFilter: string } | { regexFilter: string },
  address: string,
): boolean {
  if ('urlFilter' in condition) return matches(condition.urlFilter, address);
  const url = canonical(address);
  return url !== undefined && new RegExp(condition.regexFilter, 'i').test(url);
}

/** The address as Chrome matches it: written out by the URL parser, without a fragment. */
function canonical(address: string): string | undefined {
  try {
    const url = new URL(address);
    url.hash = '';
    return url.href;
  } catch {
    return undefined;
  }
}

/**
 * Whether Chrome's `urlFilter` matches an address, as Chrome matches a request: case ignored, the address
 * as Chrome writes it (host lowercased, characters escaped), without a fragment. `*` is any run of
 * characters, `^` a separator or the end, `|` an anchor at either end and `||` the start of a domain.
 */
export function matches(filter: string, address: string): boolean {
  const url = canonical(address);
  if (checkFilter(filter) || url === undefined) return false;
  let body = filter.toLowerCase();
  let start = '';
  if (body.startsWith('||')) {
    start = DOMAIN_START;
    body = body.slice(2);
  } else if (body.startsWith('|')) {
    start = '^';
    body = body.slice(1);
  }
  let end = '';
  if (body.endsWith('|')) {
    end = '$';
    body = body.slice(0, -1);
  }
  const pattern = [...body]
    .map((char) => {
      if (char === '*') return '.*';
      if (char === '^') return SEPARATOR;
      return char.replace(/[\\.+?$(){}[\]|/-]/g, '\\$&');
    })
    .join('');
  return new RegExp(`${start}${pattern}${end}`).test(url.toLowerCase());
}
