import { describe, expect, it } from 'vitest';
import { conditionOf, urlFilterOf } from '@/background/rules';
import { READER, type Rule } from '@/shared/types';
import {
  breakIn,
  coverageOf,
  type Draft,
  duplicateDraft,
  EMPTY_HEADER,
  errorsOf,
  failureOf,
  headerChips,
  headerOf,
  LINE_BREAK,
  newDraft,
  openSheet,
  type SheetAction,
  type SheetState,
  setAsideOf,
  sheetReducer,
  tieAnswerOf,
  tieOf,
  toDraft,
  toRuleInput,
  tryAddress,
  whyFirst,
} from './sheet';

const draft = (extra: Partial<Draft> = {}): Draft => ({
  ...newDraft('api.example.com'),
  token: 'tok-123',
  ...extra,
});

const stored = (id: string, extra: Partial<Rule> = {}): Rule => ({
  id,
  chromeId: 1,
  site: 'api.example.com',
  scheme: 'Bearer',
  token: `token-${id}`,
  enabled: true,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

/** The draft as the worker would store it. */
const saved = (d: Draft): Rule => ({
  ...toRuleInput(d, 'new'),
  chromeId: 9,
  createdAt: 5,
  updatedAt: 5,
});

describe('toRuleInput', () => {
  it.each([
    [{}, { site: 'api.example.com', exact: true }],
    [{ scope: 'subdomains' as const }, { site: 'api.example.com' }],
    [
      { site: '  API.Example.com ', path: 'v1' },
      { site: 'api.example.com', path: '/v1', exact: true },
    ],
    [{ site: '*.example.com' }, { site: 'example.com' }],
    [
      { advanced: true, filter: ' |https://a.com/x ' },
      { site: '', filter: '|https://a.com/x' },
    ],
  ])('turns %j into site, path and exact, or a filter', (typed, where) => {
    const input = toRuleInput(draft(typed), 'id');
    expect(input).toMatchObject(where);
    expect('exact' in input).toBe('exact' in where);
    expect('path' in input).toBe('path' in where);
  });

  it('gives each the filter Chrome gets for that site and path', () => {
    expect(conditionOf(saved(draft({ path: '/admin' })))).toEqual({
      regexFilter: '^https?://api\\.example\\.com(?::\\d+)?/admin(?:[^a-z0-9_.%-]|$)',
    });
    expect(urlFilterOf(saved(draft({ scope: 'subdomains', path: '/admin' })))).toBe(
      '||api.example.com/admin^',
    );
  });

  it('sends a username only for Basic, and keeps a label only when there is one', () => {
    const basic = toRuleInput(draft({ scheme: 'Basic', username: ' me ', token: ' pw ' }), 'id');
    expect(basic).toMatchObject({ scheme: 'Basic', username: 'me', token: ' pw ' });
    const bearer = toRuleInput(draft({ username: 'stale', label: '  ' }), 'id');
    expect('username' in bearer).toBe(false);
    expect('label' in bearer).toBe(false);
  });

  it('round-trips a saved rule through the sheet unchanged', () => {
    for (const rule of [
      stored('a', { exact: true, path: '/v1', label: 'Staging' }),
      stored('b'),
      stored('c', { site: '', filter: '|https://a.com' }),
      stored('d', { scheme: 'Basic', username: 'me', token: 'pw' }),
    ]) {
      const { chromeId: _c, createdAt: _a, updatedAt: _u, ...input } = rule;
      expect(toRuleInput(toDraft(rule), rule.id)).toEqual(input);
    }
  });

  it('shows a *. site as the domain with its subdomains, the same Chrome filter', () => {
    const wildcard = stored('w', { site: '*.example.com' });
    const d = toDraft(wildcard);
    expect(d).toMatchObject({ site: 'example.com', scope: 'subdomains' });
    expect(urlFilterOf(saved(d))).toBe(urlFilterOf(wildcard));
  });
});

describe('errorsOf', () => {
  it('has none for a rule that can be saved', () => {
    expect(errorsOf(draft())).toEqual({});
    expect(errorsOf(draft({ scheme: 'Basic', username: 'me', token: '' }))).toEqual({});
  });

  it.each([
    [{ site: '' }, 'site', 'Enter the site that receives the token, like api.example.com.'],
    [{ site: 'café.com' }, 'site', "Chrome can't use this site: é isn't plain ASCII."],
    [{ site: 'https://a.com/v1' }, 'site', expect.stringContaining('under Path')],
    [{ path: '/a b' }, 'path', "A path can't contain spaces."],
    [{ token: ' ' }, 'token', 'Enter a token.'],
    [{ scheme: 'Basic' as const }, 'username', expect.stringContaining('Enter a username.')],
    [{ advanced: true, filter: '' }, 'filter', 'Enter a filter.'],
    [{ advanced: true, filter: '||api.example.com/café' }, 'filter', expect.stringContaining('é')],
  ])('for %j, says what is wrong with the %s', (typed, field, message) => {
    expect(errorsOf(draft(typed))).toMatchObject({ [field]: message });
  });

  it('ignores the site while Advanced is open, and the filter while it is closed', () => {
    expect(errorsOf(draft({ site: '', advanced: true, filter: 'a.com' }))).toEqual({});
    expect(errorsOf(draft({ filter: 'é' }))).toEqual({});
  });
});

describe('coverageOf', () => {
  const sentence = (d: Draft) =>
    coverageOf(d)
      .map((piece) => (piece.strong ? `[${piece.text}]` : piece.text))
      .join('');

  it.each([
    [{}, 'api.example.com only]'],
    [{ scope: 'subdomains' as const }, 'api.example.com and its subdomains]'],
    [{ path: '/v1' }, '], /v1 and under it.'],
    [{ path: '/v1/' }, '], under /v1/.'],
    [{}, '], any path. Not when you open the page itself.'],
  ])('for %j, says %s', (typed, part) => {
    expect(sentence(draft(typed))).toContain(part);
  });

  it('says what page loads add, and their two limits, only when they are on', () => {
    expect(sentence(draft({ pageLoads: true }))).toBe(
      'Sends [Authorization] on requests pages make to [api.example.com only], any path, and when a page ' +
        'of it opens, from anywhere: a link, a redirect, a typed address, or Chrome loading it ahead of ' +
        'a click. Only for a page opened with GET, not a form posted to it, and in a frame only when a ' +
        'page of the same site opens it.',
    );
    expect(sentence(draft())).not.toContain('a page of it opens');
  });

  it('says the same of a filter under Advanced', () => {
    const on = sentence(draft({ advanced: true, filter: '||api.example.com^', pageLoads: true }));
    expect(on).toBe(
      'Sends [Authorization] on requests that match this filter, once Chrome accepts it, and when a ' +
        'page it matches opens or Chrome loads it ahead of a click. Only for a page opened with GET, not a ' +
        'form posted to it, and in a ' +
        'frame only when a page of the same site opens it.',
    );
    expect(sentence(draft({ advanced: true }))).toContain(
      'once Chrome accepts it. Not when you open the page itself.',
    );
  });

  it('asks for a site before it can say anything, and speaks of a filter under Advanced', () => {
    expect(sentence(draft({ site: ' ' }))).toBe(
      'Enter a site to see which requests get the header.',
    );
    expect(sentence(draft({ advanced: true }))).toContain('match this filter');
  });
});

describe('tieOf and tieAnswerOf', () => {
  const partner = stored('partner', { label: 'Partner API', exact: true });

  it('finds a rule the draft would tie with, and none without one', () => {
    expect(tieOf(draft(), [partner], undefined, 10)?.other.id).toBe('partner');
    expect(tieOf(draft({ site: 'other.example.com' }), [partner])).toBeNull();
    expect(tieOf(draft({ scope: 'subdomains' }), [partner])).toBeNull(); // the exact one wins outright
  });

  it('never ties a rule with itself when editing it', () => {
    expect(tieOf(toDraft(partner), [partner], partner)).toBeNull();
  });

  it('sends an answer only when one is chosen', () => {
    const tie = { other: partner };
    expect(tieAnswerOf(draft(), tie, 'me')).toBeUndefined();
    expect(tieAnswerOf(draft({ winner: { side: 'this', over: 'partner' } }), tie, 'me')).toEqual({
      winner: 'me',
      loser: 'partner',
    });
    expect(tieAnswerOf(draft({ winner: { side: 'other', over: 'partner' } }), tie, 'me')).toEqual({
      winner: 'partner',
      loser: 'me',
    });
  });
});

describe('tryAddress', () => {
  const at = 'https://api.example.com/v1/me';

  // Only rules with page loads apply when the page itself opens, so it can get other headers, or from
  // other rules, than its requests.
  describe('when the page itself opens', () => {
    const admin = 'https://api.example.com/admin';
    const pageOpenOf = (d: Draft, rules: Rule[]) => {
      const result = tryAddress(d, rules, admin);
      return result && 'pageOpen' in result ? result.pageOpen : undefined;
    };
    const keys = (extra: Partial<Rule> = {}) =>
      stored('keys', { label: 'Keys', scheme: 'Raw', header: 'X-API-Key', ...extra });

    it('names a wider rule with page loads, when this one wins only the requests', () => {
      const wide = stored('wide', { label: 'Preview', pageLoads: true });
      expect(tryAddress(draft({ path: '/admin' }), [wide], admin)?.kind).toBe('yes');
      expect(pageOpenOf(draft({ path: '/admin' }), [wide])).toEqual([
        { header: 'Authorization', name: 'Preview', mine: false },
      ]);
    });

    it('names this rule, when it has page loads and another wins the requests', () => {
      const narrow = stored('narrow', { label: 'Admin', path: '/admin' });
      expect(tryAddress(draft({ pageLoads: true }), [narrow], admin)?.kind).toBe('other');
      expect(pageOpenOf(draft({ pageLoads: true }), [narrow])).toEqual([
        { header: 'Authorization', name: 'api.example.com', mine: true },
      ]);
    });

    // The requests get X-API-Key too, but the page itself only gets what has page loads.
    it('leaves out a header whose rule has no page loads', () => {
      expect(pageOpenOf(draft({ pageLoads: true }), [keys()])).toEqual([
        { header: 'Authorization', name: 'api.example.com', mine: true },
      ]);
    });

    it('lists every header the page gets, when one comes from another rule', () => {
      const wide = stored('wide', { label: 'Preview', pageLoads: true });
      expect(pageOpenOf(draft({ path: '/admin' }), [wide, keys({ pageLoads: true })])).toEqual([
        { header: 'Authorization', name: 'Preview', mine: false },
        { header: 'X-API-Key', name: 'Keys', mine: false },
      ]);
    });

    it('says nothing when the page gets what its requests get, or nothing at all', () => {
      const narrow = stored('narrow', { label: 'Admin', path: '/admin', pageLoads: true });
      expect(pageOpenOf(draft({ pageLoads: true }), [narrow])).toBeUndefined();
      expect(pageOpenOf(draft({ pageLoads: true }), [keys({ pageLoads: true })])).toBeUndefined();
      expect(pageOpenOf(draft(), [stored('wide', { label: 'Preview' })])).toBeUndefined();
      expect(pageOpenOf(draft({ path: '/admin', pageLoads: true }), [])).toBeUndefined();
    });

    it('counts no header from this rule while its name is empty', () => {
      // Counted as Authorization, it would win the requests, and the page's line would name Preview.
      const unnamed = draft({ scheme: 'Raw', header: '', path: '/admin' });
      const wide = stored('wide', { label: 'Preview', pageLoads: true });
      expect(pageOpenOf(unnamed, [wide])).toBeUndefined();
    });
  });

  // The worker keeps a saved token with a line break when an edit leaves it, but Chrome never gets the rule.
  it("names no rule's header while this rule's token has a line break", () => {
    const saved = stored('broken', { token: 'abc\ndef', pageLoads: true });
    const narrow = stored('narrow', { label: 'Admin', path: '/admin' });
    expect(
      tryAddress(toDraft(saved), [saved, narrow], 'https://api.example.com/admin', saved),
    ).toEqual({
      kind: 'no',
      text: "This rule's token has a line break, so no address gets its header",
    });
  });

  it('says nothing until an address is typed', () => {
    expect(tryAddress(draft(), [], '  ')).toBeNull();
  });

  it.each([
    [{}, at, 'yes'],
    [{}, 'https://v2.api.example.com/', 'no'],
    [{ scope: 'subdomains' as const }, 'https://v2.api.example.com/', 'yes'],
    [{ path: '/admin' }, 'https://api.example.com/administrator', 'no'],
    [{ site: '' }, at, 'fix'],
    [{}, 'api.example.com/v1', 'no'],
    [{ enabled: false }, at, 'no'],
  ])('for %j on %s: %s', (typed, address, kind) => {
    expect(tryAddress(draft(typed), [], address)?.kind).toBe(kind);
  });

  it('names the rule that wins instead', () => {
    const narrower = stored('users', { label: 'Users API', path: '/v1', exact: true });
    expect(tryAddress(draft(), [narrower], at)).toEqual({
      kind: 'other',
      header: 'Authorization',
      also: [],
      name: 'Users API',
      pattern: 'api.example.com/v1',
      reason: 'more specific',
    });
    expect(tryAddress(draft(), [{ ...narrower, enabled: false }], at)?.kind).toBe('yes');
  });

  it('follows the tie answer: today the older rule wins, and choosing this rule makes it win', () => {
    const partner = stored('partner', { label: 'Partner API', exact: true });
    expect(tryAddress(draft(), [partner], at, undefined, 10)?.kind).toBe('other');
    const chosen = draft({ winner: { side: 'this', over: 'partner' } });
    expect(tryAddress(chosen, [partner], at, undefined, 10)?.kind).toBe('yes');
  });
});

describe('failureOf', () => {
  it('puts what Chrome refuses at its field, anything else in the banner', () => {
    const tooLong =
      "Chrome can't use this rule: its address is too long for one host only. Shorten the path.";
    expect(failureOf(draft(), tooLong)).toEqual({ field: 'path', message: tooLong });
    expect(failureOf(draft({ advanced: true }), "Chrome can't use this filter: x")).toMatchObject({
      field: 'filter',
    });
    expect(failureOf(draft(), 'Chrome applies at most 300 rules at once.')).toEqual({
      banner: 'Chrome applies at most 300 rules at once.',
      retry: false,
    });
    expect(failureOf(draft(), undefined)).toMatchObject({ retry: true });
  });
});

describe('sheetReducer', () => {
  const editing = openSheet(stored('a', { token: 'saved-secret-9f2c' }));
  const run = (state: SheetState, ...actions: SheetAction[]) => actions.reduce(sheetReducer, state);

  it('opens a new rule ready to type its secret, and an edited one with the secret kept back', () => {
    expect(openSheet()).toMatchObject({ replacing: true, savedScheme: null, draft: newDraft() });
    expect(editing).toMatchObject({ replacing: false, savedScheme: 'Bearer' });
    expect(editing.draft.token).toBe('saved-secret-9f2c');
  });

  it('opens from Add token with the secret to type, set to turn the rule on as it saves', () => {
    const imported = stored('a', { token: '', enabled: false });
    expect(openSheet(imported, undefined, true)).toMatchObject({
      replacing: true,
      draft: { enabled: true, token: '' },
    });
    // Edit leaves a rule as it was: off stays off.
    expect(openSheet(imported).draft.enabled).toBe(false);
  });

  it('clears a failed save on any edit, and keeps what was typed when a save fails', () => {
    const failed = run(
      editing,
      { type: 'edit', part: { label: 'X' } },
      { type: 'saving' },
      {
        type: 'failed',
        refusal: undefined,
      },
    );
    expect(failed).toMatchObject({ saving: false, failure: { retry: true } });
    expect(failed.draft.label).toBe('X');
    expect(run(failed, { type: 'edit', part: { label: 'Y' } }).failure).toBeNull();
  });

  it('starts a new secret when the kind changes from the saved one, and keeps it otherwise', () => {
    const basic = run(editing, { type: 'chooseKind', scheme: 'Basic' });
    expect(basic).toMatchObject({ replacing: true, draft: { scheme: 'Basic', token: '' } });
    const back = run(
      basic,
      { type: 'edit', part: { token: 'typed' } },
      { type: 'chooseKind', scheme: 'Bearer' },
    );
    expect(back.draft.token).toBe('typed'); // already replacing: what's typed stays
    expect(
      run(
        openSheet(),
        { type: 'edit', part: { token: 't' } },
        { type: 'chooseKind', scheme: 'Raw' },
      ).draft.token,
    ).toBe('t');
  });

  it('empties the secret on Replace', () => {
    expect(run(editing, { type: 'replace' })).toMatchObject({
      replacing: true,
      draft: { token: '' },
    });
  });

  it('shows field problems only once Save was pressed', () => {
    expect(editing.tried).toBe(false);
    expect(run(editing, { type: 'tried' }).tried).toBe(true);
  });
});

describe('whyFirst', () => {
  const at = 'https://api.example.com/v1/me';

  it('names a rule without a label by its pattern, with no pattern line', () => {
    const unnamed = stored('u', { path: '/v1', exact: true });
    expect(tryAddress(draft(), [unnamed], at)).toEqual({
      kind: 'other',
      header: 'Authorization',
      also: [],
      name: 'api.example.com/v1',
      reason: 'more specific',
    });
  });

  it.each([
    ['more specific', stored('a', { path: '/v1' }), stored('b')],
    ['chosen when both match', stored('a', { order: 1 }), stored('b', { createdAt: 0 })],
    [
      'the longer pattern',
      stored('a', { site: 'example.com', path: '/v1' }),
      stored('b', { createdAt: 0 }),
    ],
    ['the older rule', stored('a', { createdAt: 0 }), stored('b', { createdAt: 5 })],
  ])('says %s, in the order Chrome decides', (reason, first, second) => {
    expect(whyFirst(first, second)).toBe(reason);
  });
});

describe('a token with a line break', () => {
  it.each([
    ['one-line', undefined],
    ['token\n', 'end'],
    ['token\r\n', 'end'],
    ['\ntoken', 'start'],
    ['tok\nen', 'middle'],
    ['tok\u0000en', 'middle'],
  ] as const)('finds where the break is in %j', (token, where) => {
    expect(breakIn(token)).toBe(where);
  });

  it('refuses a new token with a break in its middle, beside the field; Save trims one at its ends', () => {
    expect(errorsOf(draft({ token: 'tok\nen' })).token).toBe(LINE_BREAK);
    expect(errorsOf(draft({ token: 'token\n' })).token).toBeUndefined();
    expect(toRuleInput(draft({ token: 'token\n' }), 'a').token).toBe('token');
  });

  it('lets a saved token with a break be kept, and a Basic password have one', () => {
    expect(errorsOf(draft({ token: 'tok\nen' }), false).token).toBeUndefined();
    const basic = draft({ scheme: 'Basic', username: 'me', token: 'pass\nword' });
    expect(errorsOf(basic).token).toBeUndefined();
  });

  it('removes a break at the ends of the saved token, keeping it saved', () => {
    const editing = openSheet(stored('a', { token: '\nsaved-secret-9f2c\r\n' }));
    const fixed = sheetReducer(editing, { type: 'removeBreak' });
    expect(fixed.draft.token).toBe('saved-secret-9f2c');
    expect(fixed.replacing).toBe(false);
  });
});

describe('a header name and page loads, kept through the sheet', () => {
  const named = stored('k', {
    scheme: 'Raw',
    token: 'key-1',
    header: 'X-API-Key',
    pageLoads: true,
    needs: 2,
    pageChromeIds: [20, 21],
  });

  it('survive an edit of another field', () => {
    const input = toRuleInput({ ...toDraft(named), label: 'Renamed' }, 'k');
    expect(input).toMatchObject({ label: 'Renamed', header: 'X-API-Key', pageLoads: true });
    expect(input).not.toHaveProperty('pageChromeIds');
  });

  // Page loads widen where the token goes, so a copy starts without them, like every new rule.
  it('give a duplicate the header name, but not page loads', () => {
    const input = toRuleInput(duplicateDraft(named), 'copy');
    expect(input).toMatchObject({ header: 'X-API-Key' });
    expect(input).not.toHaveProperty('pageLoads');
  });

  // Chrome applies page loads to a filter as to a site, so moving into Advanced keeps them, and the sheet
  // shows the checkbox there too.
  it('keep page loads when the rule moves into Advanced', () => {
    const input = toRuleInput(
      { ...toDraft(named), advanced: true, filter: '||api.example.com^' },
      'k',
    );
    expect(input).toMatchObject({ filter: '||api.example.com^', pageLoads: true });
  });

  it('send no header name once the kind is no longer Custom', () => {
    const input = toRuleInput({ ...toDraft(named), scheme: 'Bearer' }, 'k');
    expect(input).not.toHaveProperty('header');
    expect(input).toMatchObject({ pageLoads: true });
  });

  it('are absent from a plain rule', () => {
    const input = toRuleInput(draft(), 'p');
    expect(input).not.toHaveProperty('header');
    expect(input).not.toHaveProperty('pageLoads');
  });
});

describe('a Custom rule names its header', () => {
  const custom = (header: string, extra: Partial<Draft> = {}) =>
    draft({ scheme: 'Raw', header, ...extra });
  const sentence = (d: Draft) =>
    coverageOf(d)
      .map((piece) => (piece.strong ? `[${piece.text}]` : piece.text))
      .join('');

  it('starts as Authorization, for a new rule, a saved one without a name, and a copy', () => {
    expect(newDraft().header).toBe('Authorization');
    expect(toDraft(stored('a', { scheme: 'Raw' })).header).toBe('Authorization');
    expect(duplicateDraft(stored('a', { scheme: 'Raw' })).header).toBe('Authorization');
    expect(toDraft(stored('a', { scheme: 'Raw', header: 'X-API-Key' })).header).toBe('X-API-Key');
  });

  it('offers Authorization and X-API-Key, leaving out the one the field holds, case ignored', () => {
    expect(headerChips(custom('Authorization'))).toEqual(['X-API-Key']);
    expect(headerChips(custom(' x-api-key '))).toEqual(['Authorization']);
    expect(headerChips(custom(''))).toEqual(['Authorization', 'X-API-Key']);
  });

  it('is sent only when it names a header other than Authorization, as the worker keeps it', () => {
    expect(toRuleInput(custom(' X-API-Key '), 'a')).toMatchObject({ header: 'X-API-Key' });
    expect(toRuleInput(custom('authorization'), 'a')).not.toHaveProperty('header');
    expect(toRuleInput(custom('X-API-Key', { scheme: 'Basic' }), 'a')).not.toHaveProperty('header');
  });

  it('is checked for Custom only: empty first, then as the worker checks it', () => {
    expect(errorsOf(custom('  ')).header).toBe(EMPTY_HEADER);
    expect(errorsOf(custom('Cookie')).header).toMatch(/sign you out/);
    expect(errorsOf(custom('connection')).header).toMatch(/^connection is about the connection/);
    expect(errorsOf(custom('X API')).header).toMatch(/can't have spaces/);
    expect(errorsOf(custom('X-API-Key')).header).toBeUndefined();
    expect(errorsOf(custom('', { scheme: 'Bearer' })).header).toBeUndefined();
  });

  it('comes before the token, so Save moves focus to it first', () => {
    expect(Object.keys(errorsOf(custom('', { token: '' })))).toEqual(['header', 'token']);
  });

  it('is named in the sentence, in bold; "the header you name" while it is empty or refused', () => {
    expect(sentence(custom('X-API-Key'))).toMatch(/^Sends \[X-API-Key\] on requests pages make to/);
    expect(sentence(draft())).toMatch(/^Sends \[Authorization\] on/);
    expect(sentence(custom(''))).toMatch(/^Sends the header you name on/);
    expect(sentence(custom('Host'))).toMatch(/^Sends the header you name on/);
    expect(sentence(custom('X-API-Key', { advanced: true, filter: '||a.com' }))).toMatch(
      /^Sends \[X-API-Key\] on requests that match this filter/,
    );
    expect(headerOf(custom('Host'))).toBeUndefined();
  });

  it('is set aside, and said so, while Bearer or Basic is chosen', () => {
    expect(setAsideOf(custom('X-API-Key', { scheme: 'Bearer' }))).toBe(
      'Bearer always sends Authorization, not X-API-Key.',
    );
    expect(setAsideOf(custom('X-API-Key', { scheme: 'Basic' }))).toMatch(/^Basic always sends/);
    expect(setAsideOf(custom('X-API-Key'))).toBeUndefined();
    expect(setAsideOf(custom('authorization', { scheme: 'Bearer' }))).toBeUndefined();
  });

  it('comes back when Custom is chosen again; in Edit the token still clears on a change of kind', () => {
    const rule = stored('k', { scheme: 'Raw', header: 'X-API-Key', token: 'key-1' });
    const away = sheetReducer(openSheet(rule), { type: 'chooseKind', scheme: 'Bearer' });
    const back = sheetReducer(away, { type: 'chooseKind', scheme: 'Raw' });
    expect(back.draft.header).toBe('X-API-Key');
    expect(away.draft.token).toBe('');
    expect(back.draft.token).toBe('');
  });

  it("puts the worker's refusal of the name at the field", () => {
    const refusal = errorsOf(custom('Content-Length')).header;
    expect(failureOf(custom('Content-Length'), refusal)).toEqual({
      field: 'header',
      message: refusal,
    });
    expect(failureOf(draft(), refusal)).toMatchObject({ banner: refusal });
  });
});

describe('Try an address, between rules that set different headers', () => {
  const at = 'https://api.example.com/v1/me';
  const partner = stored('partner', { label: 'Partner API', exact: true });
  const keys = stored('keys', {
    label: 'Partner keys',
    exact: true,
    scheme: 'Raw',
    header: 'X-API-Key',
  });

  it('compares only rules that set the same header, case ignored, and lists the others', () => {
    const mine = draft({ scheme: 'Raw', header: 'x-api-key' });
    expect(tryAddress(mine, [partner], at, undefined, 10)).toEqual({
      kind: 'yes',
      header: 'x-api-key',
      also: [{ name: 'Partner API', header: 'Authorization' }],
    });
    expect(tryAddress(mine, [keys], at, undefined, 10)).toMatchObject({
      kind: 'other',
      header: 'x-api-key',
      name: 'Partner keys',
      also: [],
    });
  });

  it('compares with no rule while the name is empty or refused, which never means Authorization', () => {
    for (const header of ['', 'Cookie']) {
      const unnamed = draft({ scheme: 'Raw', header });
      expect(tieOf(unnamed, [partner], undefined, 10)).toBeNull();
      expect(tryAddress(unnamed, [partner], at, undefined, 10)).toEqual({
        kind: 'yes',
        header: undefined,
        also: [{ name: 'Partner API', header: 'Authorization' }],
      });
    }
  });

  it('leaves out rules Chrome is never given: from a newer version, or with a token it refuses', () => {
    const newer = { ...keys, needs: READER + 1 };
    const broken = { ...keys, id: 'broken', token: 'a\nb' };
    for (const other of [newer, broken]) {
      expect(tryAddress(draft(), [other], at, undefined, 10)).toMatchObject({
        kind: 'yes',
        also: [],
      });
      const mine = draft({ scheme: 'Raw', header: 'X-API-Key' });
      expect(tryAddress(mine, [other], at, undefined, 10)?.kind).toBe('yes');
    }
  });

  it('keeps a tie answer only for the rule it was given against', () => {
    const answered = draft({ winner: { side: 'this', over: 'partner' } });
    const other = stored('other', { label: 'Other API', exact: true });
    expect(tieAnswerOf(answered, { other: partner }, 'me')).toEqual({
      winner: 'me',
      loser: 'partner',
    });
    expect(tieAnswerOf(answered, { other }, 'me')).toBeUndefined();
    expect(tryAddress(answered, [other], at, undefined, 10)?.kind).toBe('other');
  });

  it('asks no tie question between different headers', () => {
    expect(
      tieOf(draft({ scheme: 'Raw', header: 'X-API-Key' }), [partner], undefined, 10),
    ).toBeNull();
  });

  it('names the header in every result', () => {
    expect(tryAddress(draft(), [], 'https://other.com/')).toEqual({
      kind: 'no',
      text: "This address wouldn't get Authorization from this rule",
    });
    expect(
      tryAddress(draft({ scheme: 'Raw', header: '' }), [], 'https://other.com/'),
    ).toMatchObject({
      text: "This address wouldn't get the header you name from this rule",
    });
    expect(
      tryAddress(draft({ scheme: 'Raw', header: 'Cookie' }), [], 'https://api.example.com/'),
    ).toEqual({
      kind: 'yes',
      header: undefined,
      also: [],
    });
  });
});
