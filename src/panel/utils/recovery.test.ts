import { describe, expect, it } from 'vitest';
import type { Rule } from '@/shared/types';
import { changesOf, refusalOf, refusalTitle, rulesCount, withDeleted } from './recovery';
import { coverText, kindText, statusLine } from './ruleText';

const rule = (id: string, extra: Partial<Rule> = {}): Rule => ({
  id,
  chromeId: 1,
  site: 'api.example.com',
  scheme: 'Bearer',
  token: 'token-abcd9f2c',
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

describe('the row wording', () => {
  it.each([
    [{ exact: true as const }, 'api.example.com'],
    [{}, 'api.example.com and its subdomains'],
    [{ site: '*.example.com' }, 'example.com and its subdomains'],
    [{ exact: true as const, path: '/v1' }, 'api.example.com/v1'],
    [{ site: '', filter: '||sandbox.partner.dev' }, '||sandbox.partner.dev, kept as written'],
  ])('says what %j covers', (extra, text) => {
    expect(coverText(rule('r', extra))).toBe(text);
  });

  it('names a Basic rule by its user, never its password', () => {
    expect(kindText(rule('b', { scheme: 'Basic', username: 'dev', token: 'secret-pass' }))).toBe(
      'Basic, user dev',
    );
    expect(kindText(rule('t'))).toBe('Bearer, ends in 9f2c');
  });

  it('says no header is added while Chrome refuses the rules', () => {
    expect(statusLine(true, 3, 4, true)).toBe('No headers are being added: Chrome refused a rule');
    expect(statusLine(false, 3, 4, true)).toBe('No headers are being added');
  });
});

describe('withDeleted', () => {
  const [a, b, c] = [rule('a'), rule('b'), rule('c')];

  it('puts each deleted rule back at its place', () => {
    const rows = withDeleted([a, c], [{ rule: b, index: 1 }]);
    expect(rows.map((r) => [r.rule.id, r.deleted])).toEqual([
      ['a', false],
      ['b', true],
      ['c', false],
    ]);
  });

  it('keeps several in order, past the end too, and drops one restored meanwhile', () => {
    const rows = withDeleted(
      [a],
      [
        { rule: c, index: 5 },
        { rule: b, index: 1 },
      ],
    );
    expect(rows.map((r) => r.rule.id)).toEqual(['a', 'b', 'c']);
    expect(withDeleted([a, b], [{ rule: b, index: 1 }]).filter((r) => r.deleted)).toEqual([]);
  });
});

describe('refusalOf', () => {
  const partner = rule('p', { label: 'Partner sandbox' });

  it.each([
    [
      'Rule with id 5 specifies an incorrect value for the "urlFilter" key.',
      "its address filter isn't valid",
    ],
    [
      'Rule with id 5 cannot have non-ascii characters as part of "urlFilter" key.',
      "its address has a character Chrome can't use",
    ],
    [
      'Rule with id 5 was skipped as the "regexFilter" value exceeded the 2KB memory limit.',
      'its address is too long',
    ],
    ['Something new', 'Something new'],
  ])('says %j as %j', (message, reason) => {
    expect(refusalOf({ message, ruleId: 'p', at: 1 }, [partner])).toEqual({
      rule: partner,
      reason,
    });
  });

  it('names the rule when Chrome named one, and says nothing with no error', () => {
    const named = refusalOf({ message: 'x', ruleId: 'p', at: 1 }, [partner]);
    expect(named && refusalTitle(named)).toBe('Chrome couldn\'t use "Partner sandbox"');
    const unnamed = refusalOf({ message: 'x', at: 1 }, [partner]);
    expect(unnamed && refusalTitle(unnamed)).toBe("Chrome couldn't use your rules");
    expect(refusalOf(null, [partner])).toBeNull();
  });
});

describe('changesOf', () => {
  it('counts what came across, and finds the rules kept as written and any path', () => {
    const rules = [
      rule('a'),
      rule('b', { site: '', filter: '||sandbox.partner.dev' }),
      rule('c', { path: '/v1' }),
      rule('mine'),
    ];
    const changes = changesOf({ ruleIds: ['a', 'b', 'c'] }, rules);
    expect(changes).toMatchObject({ copied: 3, paths: true });
    expect(changes?.asWritten.map((r) => r.id)).toEqual(['b']);
    expect(changesOf({ ruleIds: ['a'] }, rules)).toMatchObject({ asWritten: [], paths: false });
    expect(changesOf(null, rules)).toBeNull();
  });

  it('counts rules in words', () => {
    expect([rulesCount(1), rulesCount(4)]).toEqual(['1 rule', '4 rules']);
  });
});
