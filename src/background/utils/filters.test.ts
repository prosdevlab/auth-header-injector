import { describe, expect, it } from 'vitest';
import { checkFilter, covers, matches } from './filters';

describe('checkFilter', () => {
  it.each(['a', '*a', '|a|', 'a|b', '^^', '||', '|', 'a b', '||a.com:8080/x^', '|https://a.com'])(
    'accepts %j, as Chrome does',
    (filter) => {
      expect(checkFilter(filter)).toBeUndefined();
    },
  );

  it.each([
    ['', 'Enter a filter.'],
    ['||api.example.com/café', "Chrome can't use this filter: é isn't plain ASCII."],
    [
      '||*.a.com',
      "Chrome can't use this filter: it can't start with ||*. Start it with * instead.",
    ],
  ])('refuses %j, as Chrome does', (filter, reason) => {
    expect(checkFilter(filter)).toBe(reason);
  });
});

describe('matches', () => {
  it.each([
    // A site: its host and its subdomains, never an address that only mentions it.
    ['||a.com^', 'https://a.com/x', true],
    ['||a.com^', 'https://api.a.com/x', true],
    ['||a.com^', 'https://bba.com/x', false],
    ['||a.com^', 'https://happiness.com/?u=a.com', false],
    ['||a.com^', 'https://a.com.happiness.com/', false], // `.` is not a separator
    // A path ends at a path boundary.
    ['||a.com/admin^', 'https://a.com/admin', true],
    ['||a.com/admin^', 'https://a.com/admin/users', true],
    ['||a.com/admin^', 'https://a.com/admin?x=1', true],
    ['||a.com/admin^', 'https://a.com/administrator', false],
    ['||a.com/api/', 'https://a.com/api/users', true],
    // Ports, anchors and wildcards.
    ['||localhost:8080^', 'http://localhost:8080/x', true],
    ['||localhost:8080^', 'http://localhost:9090/x', false],
    ['|https://a.com/x', 'https://a.com/x/y', true],
    ['|https://a.com/x', 'http://a.com/x', false],
    ['a.com/x|', 'https://a.com/x', true],
    ['a.com/x|', 'https://a.com/x/y', false],
    ['a.com', 'https://xa.com/', true], // a raw filter matches anywhere
    ['||a.com/*/v1^', 'https://a.com/x/v1/users', true],
    // Case ignored; no fragment; never an unreadable address or a refused filter.
    ['||A.com/X^', 'https://a.COM/x', true],
    ['x^', 'https://a.com/x#y', true],
    ['||a.com^', 'not an address', false],
    ['||*a.com', 'https://a.com/', false],
  ])('%s on %s: %s', (filter, address, expected) => {
    expect(matches(filter, address)).toBe(expected);
  });
});

describe('covers', () => {
  it('matches a urlFilter as matches does, and a regexFilter as a regex, case ignored', () => {
    expect(covers({ urlFilter: '||a.com^' }, 'https://api.a.com/')).toBe(true);
    expect(covers({ regexFilter: '^https?://a\\.com/' }, 'https://A.com/x#frag')).toBe(true);
    expect(covers({ regexFilter: '^https?://a\\.com/' }, 'https://api.a.com/')).toBe(false);
    expect(covers({ regexFilter: '^https?://a\\.com/' }, 'not an address')).toBe(false);
  });
});
