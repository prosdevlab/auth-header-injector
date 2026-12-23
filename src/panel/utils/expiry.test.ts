import { describe, expect, it } from 'vitest';
import { expired, expiredText, expiresText, expiryOf } from './expiry';

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const jwt = (claims: unknown) =>
  `${part({ alg: 'HS256', typ: 'JWT' })}.${part(claims)}.c2lnbmF0dXJl`;
const EXP = 1_766_066_520; // 2025-12-18T14:02:00Z, in seconds
const bearer = (token: string) => ({ scheme: 'Bearer' as const, token });

describe('expiryOf', () => {
  it("reads a Bearer JWT's exp, in seconds, as milliseconds", () => {
    expect(expiryOf(bearer(jwt({ sub: 'a', exp: EXP })))).toBe(EXP * 1000);
  });

  it('reads a Custom value after a leading Bearer', () => {
    expect(expiryOf({ scheme: 'Raw', token: `Bearer ${jwt({ exp: EXP })}` })).toBe(EXP * 1000);
  });

  it('reads nothing from a Custom value without Bearer, even a JWT', () => {
    expect(expiryOf({ scheme: 'Raw', token: jwt({ exp: EXP }) })).toBeUndefined();
    expect(expiryOf({ scheme: 'Raw', token: `Token ${jwt({ exp: EXP })}` })).toBeUndefined();
  });

  it('reads nothing from Basic, whose token is a password', () => {
    expect(expiryOf({ scheme: 'Basic', token: jwt({ exp: EXP }) })).toBeUndefined();
  });

  it.each([
    ['a five-part token (an encrypted JWT)', `${jwt({ exp: EXP })}.a.b`],
    ['a two-part token', `${part({ alg: 'none' })}.${part({ exp: EXP })}`],
    ['bad base64url', `${part({ alg: 'HS256' })}.not+base64/!.c2ln`],
    [
      'a middle that is not JSON',
      `${part({ alg: 'HS256' })}.${Buffer.from('nope').toString('base64url')}.c2ln`,
    ],
    ['JSON without exp', jwt({ sub: 'a', iat: EXP })],
    ['a string exp', jwt({ exp: String(EXP) })],
    ['JSON that is not an object', jwt(EXP)],
    ['an empty part', `${part({ alg: 'HS256' })}.${part({ exp: EXP })}.`],
    ['an opaque token', 'ghp_SECRETabcdefghijkl9f2c'],
    ['an exp past what a date can hold', jwt({ exp: -1e20 })],
    [
      'an exp of Infinity, as JSON writes 1e999',
      `${part({ alg: 'HS256' })}.${Buffer.from('{"exp":1e999}').toString('base64url')}.c2ln`,
    ],
    ['no token', ''],
  ])('reads nothing from %s', (_, token) => {
    expect(expiryOf(bearer(token))).toBeUndefined();
  });
});

describe('expired', () => {
  const rule = bearer(jwt({ exp: EXP }));

  it('is false one second before exp, and true at it and one second after', () => {
    expect(expired(rule, EXP * 1000 - 1000)).toBe(false);
    expect(expired(rule, EXP * 1000)).toBe(true);
    expect(expired(rule, EXP * 1000 + 1000)).toBe(true);
  });

  it('is false for a token with no expiry', () => {
    expect(expired(bearer('ghp_SECRETabcdefghijkl9f2c'), Date.now())).toBe(false);
  });
});

describe('expiredText', () => {
  it('names the date and time in the given language and time zone', () => {
    expect(expiredText(EXP * 1000, 'en-GB', 'UTC')).toBe(
      'This token expired on 18 Dec 2025, 14:02.',
    );
    expect(expiredText(EXP * 1000, 'en-GB', 'Asia/Kolkata')).toBe(
      'This token expired on 18 Dec 2025, 19:32.',
    );
  });
});

describe('expiresText', () => {
  it('always names the date, with its year, and the time', () => {
    expect(expiresText(EXP * 1000, 'en-GB', 'UTC')).toBe('Expires 18 Dec 2025, 14:02');
    const later = Date.UTC(2031, 0, 2, 9, 5);
    expect(expiresText(later, 'en-GB', 'UTC')).toBe('Expires 2 Jan 2031, 09:05');
  });
});
