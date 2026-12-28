import { describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES } from '@/background/file';
import { READER, type Rule } from '@/shared/types';
import {
  exportPlan,
  fileRefusal,
  type ImportCard,
  joinNames,
  LISTED,
  leftOutText,
  summaryOf,
} from './transfer';

const rule = (id: string, over: Partial<Rule> = {}): Rule => ({
  id,
  chromeId: 1,
  site: `${id}.example.com`,
  scheme: 'Bearer',
  token: '',
  enabled: false,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

const added = (
  ids: string[],
  over: Partial<Extract<ImportCard, { step: 'added' }>> = {},
): ImportCard => ({
  step: 'added',
  ids,
  duplicates: [],
  skipped: [],
  ...over,
});

describe('exportPlan', () => {
  const now = new Date(2026, 11, 19);

  it('counts the rules the file holds and the newer ones it leaves out, and names the file by date', () => {
    const plan = exportPlan([rule('a'), rule('b', { needs: READER + 1 }), rule('c')], now);
    expect(plan).toMatchObject({ name: 'auth-hi-rules-2026-12-19.json', count: 2, left: 1 });
    expect(plan.unsaved).toBeUndefined();
    expect(JSON.parse(plan.text).rules).toHaveLength(2);
  });

  it('holds nothing when every rule is from a newer release', () => {
    expect(exportPlan([rule('a', { needs: READER + 1 })], now)).toMatchObject({
      count: 0,
      left: 1,
    });
  });

  it("won't save a file import couldn't read back: over 1 MB", () => {
    const long = rule('a', { label: 'x'.repeat(MAX_FILE_BYTES) });
    expect(exportPlan([long], now).unsaved).toContain('over 1 MB');
  });

  // Saves count only rules that are on, so a profile can hold more rules than import takes.
  it("won't save more rules than import takes, newer ones not counted", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => rule(`r${i}`));
    expect(exportPlan(many(300), now).unsaved).toBeUndefined();
    expect(
      exportPlan([...many(300), rule('newer', { needs: READER + 1 })], now).unsaved,
    ).toBeUndefined();
    expect(exportPlan(many(301), now).unsaved).toBe(
      'This file would hold 301 rules, and Auth HI! imports 300 at most. Delete some first.',
    );
  });

  it('never writes a token', () => {
    const plan = exportPlan([rule('a', { token: 'ghp_SECRET1234', enabled: true })], now);
    expect(plan.text).not.toContain('ghp_SECRET1234');
  });
});

describe('leftOutText', () => {
  it('says how many newer rules stay out', () => {
    expect(leftOutText(2)).toBe(
      "2 rules made by a newer Auth HI! aren't included. Update to export them.",
    );
    expect(leftOutText(1)).toBe(
      "1 rule made by a newer Auth HI! isn't included. Update to export it.",
    );
  });
});

describe('fileRefusal', () => {
  it("takes the worker's first line as the heading and the rest as what to do", () => {
    expect(
      fileRefusal("This isn't an Auth HI! rules file.\nChoose a file Auth HI! exported."),
    ).toEqual({
      title: "This isn't an Auth HI! rules file.",
      body: 'Choose a file Auth HI! exported.',
    });
  });

  it('shows a one-line reason as the heading alone', () => {
    expect(fileRefusal('Something else.')).toEqual({ title: 'Something else.' });
  });
});

describe('joinNames', () => {
  it.each([
    [[], ''],
    [['a'], 'a'],
    [['a', 'b'], 'a and b'],
    [['a', 'b', 'c'], 'a, b and c'],
  ])('joins %j as "%s"', (names, text) => {
    expect(joinNames(names)).toBe(text);
  });
});

describe('summaryOf, as the import came in', () => {
  const rules = [rule('a'), rule('b'), rule('c')];

  it('says how many were added, turned off, and offers Show them and Undo', () => {
    expect(summaryOf(added(['a', 'b', 'c']), rules)).toMatchObject({
      title: '3 rules added, turned off',
      line: 'No tokens: add yours to each. Their rules are at the end of the list.',
      show: true,
      undo: true,
    });
    expect(summaryOf(added(['a']), rules)).toMatchObject({
      title: '1 rule added, turned off',
      line: 'No token: add yours. Its rule is at the end of the list.',
    });
  });

  it('lists duplicates by site and header, and skipped rules with their reasons', () => {
    const card = added(['a'], {
      duplicates: [
        { where: 'api.partner.dev', header: 'Authorization' },
        { where: 'staging.example.com', header: 'X-API-Key' },
      ],
      skipped: [{ where: 'old.example.com', reason: 'It names both a site and a filter.' }],
    });
    expect(summaryOf(card, rules)).toMatchObject({
      duplicates: [
        'api.partner.dev, the Authorization header',
        'staging.example.com, the X-API-Key header',
      ],
      skipped: ['old.example.com: It names both a site and a filter.'],
      moreDuplicates: 0,
      moreSkipped: 0,
    });
  });

  it(`lists at most ${LISTED} of each and counts the rest`, () => {
    const many = Array.from({ length: LISTED + 3 }, (_, i) => ({
      where: `s${i}.com`,
      header: 'Authorization',
    }));
    const summary = summaryOf(added(['a'], { duplicates: many }), rules);
    expect(summary.duplicates).toHaveLength(LISTED);
    expect(summary.moreDuplicates).toBe(3);
  });
});

describe('summaryOf, as tokens are added', () => {
  it('says Undo now removes only the rules still without tokens, and names the ones kept', () => {
    const rules = [
      rule('a', { token: 't0k3n-abcdefgh', label: 'api.example.com' }),
      rule('b'),
      rule('c'),
    ];
    expect(summaryOf(added(['a', 'b', 'c']), rules)).toMatchObject({
      title: '3 rules added',
      line: 'Undo now removes the 2 still without tokens. api.example.com keeps its token.',
      duplicates: [],
      show: false,
      undo: true,
    });
  });

  it('says the one left, and names several kept', () => {
    const rules = [rule('a', { token: 'x' }), rule('b', { token: 'y' }), rule('c')];
    expect(summaryOf(added(['a', 'b', 'c']), rules).line).toBe(
      'Undo now removes the one still without a token. a.example.com and b.example.com keep their tokens.',
    );
  });

  it('drops Undo once every rule has its token', () => {
    const rules = [rule('a', { token: 'x' }), rule('b', { token: 'y' })];
    expect(summaryOf(added(['a', 'b']), rules)).toMatchObject({
      title: '2 rules added',
      line: 'Each has its token now.',
      undo: false,
    });
  });

  it('counts a Basic rule given its username as set up, its password may be empty, as Undo does', () => {
    const rules = [rule('a', { scheme: 'Basic', username: 'dev' }), rule('b', { scheme: 'Basic' })];
    expect(summaryOf(added(['a', 'b']), rules)).toMatchObject({
      line: 'Undo now removes the one still without a token. a.example.com keeps its token.',
      undo: true,
    });
  });

  it('offers nothing to Undo or show once the new rules are deleted', () => {
    expect(summaryOf(added(['a', 'b']), [])).toMatchObject({ show: false, undo: false });
  });
});

describe('summaryOf, a file that added nothing', () => {
  it('says every rule is already here', () => {
    const duplicates = ['a', 'b', 'c', 'd'].map((where) => ({ where, header: 'Authorization' }));
    expect(summaryOf(added([], { duplicates }), [])).toMatchObject({
      title: 'All 4 rules in the file are already here',
      line: 'Each matches one of yours: the same address and header. Nothing added.',
      duplicates: [],
      show: false,
      undo: false,
    });
    expect(summaryOf(added([], { duplicates: duplicates.slice(0, 1) }), []).title).toBe(
      'The rule in the file is already here',
    );
  });

  it('lists what was skipped when nothing came in', () => {
    const skipped = [{ where: 'x.com', reason: 'Made by a newer Auth HI!: update to import it.' }];
    expect(summaryOf(added([], { skipped }), [])).toMatchObject({
      title: 'No rules added',
      skipped: ['x.com: Made by a newer Auth HI!: update to import it.'],
      undo: false,
    });
  });

  it('says an empty file had no rules', () => {
    expect(summaryOf(added([]), [])).toMatchObject({ title: 'The file has no rules', undo: false });
  });
});

describe('summaryOf, after Undo', () => {
  it('says how many were removed, and which kept their tokens', () => {
    expect(summaryOf({ step: 'undone', removed: 2, kept: ['api.example.com'] }, [])).toMatchObject({
      title: 'Import undone: 2 rules removed',
      line: 'api.example.com kept its token, so it stays.',
      show: false,
      undo: false,
    });
    expect(summaryOf({ step: 'undone', removed: 1, kept: ['a', 'b'] }, []).line).toBe(
      'a and b kept their tokens, so they stay.',
    );
    expect(summaryOf({ step: 'undone', removed: 3, kept: [] }, []).line).toBeUndefined();
  });
});
