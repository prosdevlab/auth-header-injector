import { describe, expect, it } from 'vitest';
import { statusLine, tokenSummary } from './ruleText';

describe('tokenSummary', () => {
  const token = 'ghp_abcdefghijklmnop9f2c';

  it.each([
    ['Bearer', 'Bearer, ends in 9f2c'],
    ['Basic', 'Basic, ends in 9f2c'],
    ['Raw', 'Custom, ends in 9f2c'],
    [undefined, 'Bearer, ends in 9f2c'],
  ] as const)('names a %s token by its last 4 characters', (scheme, text) => {
    expect(tokenSummary(scheme, token)).toBe(text);
  });

  it('never shows more of the token than its last 4 characters', () => {
    const text = tokenSummary('Bearer', token);
    expect(text).not.toContain(token.slice(0, -4));
    for (let i = 0; i + 5 <= token.length; i++) expect(text).not.toContain(token.slice(i, i + 5));
  });

  it('names the header a Custom rule sets in place of its kind', () => {
    expect(tokenSummary('Raw', token, 'X-API-Key')).toBe('X-API-Key, ends in 9f2c');
    expect(tokenSummary('Raw', 'short', 'X-API-Key')).toBe('X-API-Key, short token');
  });

  it('shows none of a short token', () => {
    expect(tokenSummary('Bearer', 'abc1234')).toBe('Bearer, short token');
    expect(tokenSummary('Bearer', 'abc12345')).toBe('Bearer, ends in 2345');
  });
});

describe('statusLine', () => {
  it.each([
    [true, 3, 4, 'Adding headers with 3 of 4 rules'],
    [true, 1, 1, 'Adding headers with 1 of 1 rule'],
    [true, 0, 2, 'Adding headers with 0 of 2 rules'],
    [true, 0, 0, 'No rules yet'],
    [false, 3, 4, 'No headers are being added'],
  ])('on %s, %i of %i enabled: %s', (on, enabled, all, text) => {
    expect(statusLine(on, enabled, all)).toBe(text);
  });
});
