import { describe, expect, it } from 'vitest';
import { hostnameOf, isRestricted, orgOf, patternOrgOf } from './tab';

describe('tab helpers', () => {
  it.each([
    ['chrome://settings', true],
    ['chrome-extension://abc/panel.html', true],
    ['edge://flags', true],
    ['about:blank', true],
    ['https://a.com', false],
  ])('%s is restricted: %s', (url, restricted) => {
    expect(isRestricted(url)).toBe(restricted);
  });

  it('reads a hostname, keeps an unreadable address, and gives null for none', () => {
    expect(hostnameOf('https://app.lytics.com/x')).toBe('app.lytics.com');
    expect(hostnameOf('not a url')).toBe('not a url');
    expect(hostnameOf(null)).toBeNull();
  });

  it('names the organisation of a hostname and of a pattern', () => {
    expect(orgOf('app.lytics.com')).toBe('lytics');
    expect(orgOf('localhost')).toBe('localhost');
    expect(orgOf(null)).toBeNull();
    expect(patternOrgOf('*.lytics.io')).toBe('lytics');
    expect(patternOrgOf('localhost')).toBeNull();
  });
});
