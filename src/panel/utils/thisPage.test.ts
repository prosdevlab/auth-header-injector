import { describe, expect, it } from 'vitest';
import type { Rule } from '@/shared/types';
import {
  afterTabChange,
  headerAdded,
  lastAt,
  matchNotes,
  type PageCheck,
  pageView,
  placeOf,
  uncheckedFor,
} from './thisPage';

const rule = (id: string, extra: Partial<Rule> = {}): Rule => ({
  id,
  chromeId: 1,
  site: 'app.example.com',
  scheme: 'Bearer',
  token: 't',
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const tab = { id: 4, url: 'https://app.example.com/home?x=1' };
const checked = (matches: Array<{ rule: Rule; at: number }>): PageCheck => ({
  kind: 'checked',
  tab,
  result: { status: 'ok', matches: matches.map((m) => ({ ...m, count: 1 })) },
});

describe('the record for a tab', () => {
  it('starts a web page unchecked, a Chrome page as Chrome, and no tab as none', () => {
    expect(uncheckedFor(tab)).toEqual({ kind: 'unchecked', tab });
    expect(uncheckedFor({ id: 1, url: 'chrome://settings/' }).kind).toBe('chrome');
    expect(uncheckedFor(null)).toEqual({ kind: 'no-tab' });
  });

  it('keeps the record for the same tab at the same address, and starts over otherwise', () => {
    const shown = checked([]);
    expect(afterTabChange(shown, tab)).toBeNull();
    expect(afterTabChange(shown, { ...tab, url: 'https://app.example.com/other' })).toEqual({
      kind: 'unchecked',
      tab: { ...tab, url: 'https://app.example.com/other' },
    });
    expect(afterTabChange(shown, { id: 5, url: tab.url })?.kind).toBe('unchecked');
    expect(afterTabChange(undefined, tab)?.kind).toBe('unchecked');
  });

  it('names a web page by its host, and a Chrome page by its address', () => {
    expect(placeOf(tab.url)).toBe('app.example.com');
    expect(placeOf('http://localhost:3000/x')).toBe('localhost:3000');
    expect(placeOf('chrome://settings/?search=x')).toBe('chrome://settings');
  });
});

describe('pageView', () => {
  const staging = rule('s', { label: 'Staging API' });

  it.each([
    ['off', false, checked([]), 'hidden'],
    ['loading', true, 'loading' as const, 'loading'],
    ['a failed read', true, 'failed' as const, 'failed'],
    ['no tab', true, { kind: 'no-tab' } as PageCheck, 'hidden'],
    ['a Chrome page', true, uncheckedFor({ id: 1, url: 'chrome://extensions' }), 'chrome'],
    ['a switched-to tab', true, uncheckedFor(tab), 'unchecked'],
    ['nothing matched', true, checked([]), 'empty'],
    ['a match', true, checked([{ rule: staging, at: 5 }]), 'matches'],
  ])('shows %s as %s', (_label, enabled, check, kind) => {
    expect(pageView(enabled, check, [staging]).kind).toBe(kind);
  });

  it('shows Chrome refusing the read as a failed read, not as nothing matched', () => {
    const quota: PageCheck = {
      kind: 'checked',
      tab,
      result: { status: 'quota', message: 'quota' },
    };
    expect(pageView(true, quota, [])).toEqual({ kind: 'failed', place: 'app.example.com' });
  });

  it('shows each matched rule as saved now, and leaves out one deleted since', () => {
    const renamed = { ...staging, label: 'Renamed' };
    const view = pageView(
      true,
      checked([
        { rule: staging, at: 5 },
        { rule: rule('gone'), at: 4 },
      ]),
      [renamed],
    );
    expect(view).toEqual({
      kind: 'matches',
      place: 'app.example.com',
      matches: [{ rule: renamed, at: 5 }],
    });
    expect(pageView(true, checked([{ rule: rule('gone'), at: 4 }]), []).kind).toBe('empty');
  });
});

describe('matchNotes', () => {
  const users = rule('users', { label: 'Users API', path: '/v1/users' });
  const partner = rule('partner', { label: 'Partner API' });

  it('says nothing about one rule', () => {
    expect(matchNotes([{ rule: users, at: 1 }])).toEqual([{ rule: users, at: 1 }]);
  });

  it('lists the rule Chrome uses where both match first, says why, and what the other covers', () => {
    const notes = matchNotes([
      { rule: partner, at: 2 },
      { rule: users, at: 1 },
    ]).map((m) => [m.rule.id, m.note]);
    expect(notes).toEqual([
      ['users', 'Path /v1/users: the longer path wins where both match.'],
      ['partner', "For the site's other addresses."],
    ]);
  });

  it.each([
    ['a tie someone answered', { order: 1 }, 'You chose Users API to win where both match.'],
    ['an unanswered tie', { createdAt: 0 }, 'The older rule wins where both match.'],
  ])('explains %s', (_label, extra, note) => {
    const winner = rule('users', { label: 'Users API', ...extra });
    const other = rule('other', { createdAt: 5 });
    const [first] = matchNotes([
      { rule: other, at: 1 },
      { rule: winner, at: 2 },
    ]);
    expect(first).toMatchObject({ rule: winner, note });
  });
  it('compares only rules that set the same header, case ignored; a header alone gets no note', () => {
    const keys = rule('keys', { label: 'Partner keys', scheme: 'Raw', header: 'X-API-Key' });
    const oldKeys = rule('old', { scheme: 'Raw', header: 'x-api-key', createdAt: 0 });
    expect(
      matchNotes([
        { rule: keys, at: 3 },
        { rule: partner, at: 2 },
      ]).map((m) => m.note),
    ).toEqual([undefined, undefined]);
    const notes = matchNotes([
      { rule: keys, at: 3 },
      { rule: partner, at: 2 },
      { rule: users, at: 1 },
      { rule: oldKeys, at: 1 },
    ]).map((m) => [m.rule.id, m.note]);
    expect(notes).toEqual([
      ['users', 'Path /v1/users: the longer path wins where both match.'],
      ['partner', "For the site's other addresses."],
      ['old', 'The older rule wins where both match.'],
      ['keys', "For the site's other addresses."],
    ]);
  });
});

describe('headerAdded', () => {
  it('names the header a rule sets, unless the rule changed since the match', () => {
    const keys = rule('keys', { scheme: 'Raw', header: 'X-API-Key', updatedAt: 5 });
    expect(headerAdded(keys, 10)).toBe('X-API-Key');
    expect(headerAdded(rule('plain', { updatedAt: 5 }), 10)).toBe('Authorization');
    expect(headerAdded(keys, 4)).toBe('the header');
  });
});

describe('lastAt', () => {
  it("writes a time on the person's own clock", () => {
    const at = new Date(2026, 11, 12, 12, 4).getTime();
    expect(lastAt(at, 'en-GB')).toBe('12:04');
    expect(lastAt(at, 'en-US')).toMatch(/^12:04\sPM$/);
  });
});
