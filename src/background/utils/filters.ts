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
 * Whether Chrome's `urlFilter` matches an address, as Chrome matches a request: case ignored, the address
 * as Chrome writes it (host lowercased, characters escaped), without a fragment. `*` is any run of
 * characters, `^` a separator or the end, `|` an anchor at either end and `||` the start of a domain.
 */
export function matches(filter: string, address: string): boolean {
  if (checkFilter(filter)) return false;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  url.hash = '';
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
  return new RegExp(`${start}${pattern}${end}`).test(url.href.toLowerCase());
}
