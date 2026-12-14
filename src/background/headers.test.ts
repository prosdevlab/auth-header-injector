import { describe, expect, it } from 'vitest';
import { headerProblem, sameHeader, valueProblem } from './headers';

// Held to Chrome's own refusals by tests/e2e/headers.spec.ts; these are Auth HI!'s additions and the edges.

describe('headerProblem', () => {
  it.each(['X-Api-Key', 'x-ok', 'Authorization', "a!#$%&'*+-.^_`|~9", 'constructor', '__proto__'])(
    'accepts %s',
    (name) => {
      expect(headerProblem(name)).toBeUndefined();
    },
  );

  it.each(['', 'X-A B', 'X-A:', 'X(A)', 'é', 'a\tb'])('refuses "%s", not an HTTP token', (name) => {
    expect(headerProblem(name)).toContain("can't have spaces");
  });

  it.each([
    ['Cookie', 'sign you out'],
    ['COOKIE', 'sign you out'],
    ['Host', 'wrong site'],
    ['content-length', 'breaks the request'],
    ['Connection', 'Connection is about the connection'],
    ['transfer-encoding', 'transfer-encoding is about the connection'],
    ['Upgrade', 'about the connection'],
    ['TE', 'TE is about the connection'],
  ])('refuses %s, which Chrome accepts, and says why', (name, reason) => {
    expect(headerProblem(name)).toContain(reason);
  });
});

describe('valueProblem', () => {
  it.each(['a\nb', 'a\rb', 'a\0b'])('refuses %j', (value) => {
    expect(valueProblem(value)).toContain('line break');
  });

  it.each(['', 'a b\tc', 'café'])('accepts %j', (value) => {
    expect(valueProblem(value)).toBeUndefined();
  });
});

describe('sameHeader', () => {
  it('compares names without case, and none is Authorization', () => {
    expect(sameHeader('x-a', 'X-A')).toBe(true);
    expect(sameHeader(undefined, 'authorization')).toBe(true);
    expect(sameHeader('X-A', 'X-B')).toBe(false);
  });
});
