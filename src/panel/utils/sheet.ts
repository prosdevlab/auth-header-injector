/**
 * The rule sheet's logic, as pure functions: what's typed (a draft) to a rule and back, each field's
 * error, the coverage sentence, "Try an address" and the tie question. The sheet only renders these.
 */

import type { RuleInput, TieAnswer } from '@/background/changes';
import { AUTHORIZATION, headerProblem, sameHeader } from '@/background/headers';
import {
  badValue,
  byPrecedence,
  conditionOf,
  findTies,
  patternOf,
  readable,
  specificityOf,
  urlFilterOf,
} from '@/background/rules';
import { checkFilter, covers } from '@/background/utils/filters';
import type { AuthScheme, Rule } from '@/shared/types';

/** Which addresses a site rule covers: its host only, or its subdomains too. */
export type Scope = 'only' | 'subdomains';

/** Everything the sheet holds, as typed. */
export interface Draft {
  site: string;
  scope: Scope;
  path: string;
  /** Advanced is open: the raw filter is used, and site, scope and path are set aside. */
  advanced: boolean;
  filter: string;
  scheme: AuthScheme;
  /** The token, or for Basic the password. */
  token: string;
  username: string;
  label: string;
  enabled: boolean;
  /** The header a Custom (Raw) rule sets, as typed. Kept while another kind is chosen, which sets Authorization. */
  header: string;
  /** Also when a page of the site opens: GET page opens, and frames from the same site. */
  pageLoads: boolean;
  /**
   * The answer to a tie: this rule wins or the other does, given against the rule `over`; none yet. It
   * holds only while that rule is the one tied with (`answerTo`).
   */
  winner: { side: 'this' | 'other'; over: string } | null;
}

/**
 * A copy of a rule for another site: its kind of token, secret and header, with the site left to name. Page
 * loads start off, as in every new rule, since they widen where the token goes.
 */
export const duplicateDraft = (rule: Rule): Draft => ({
  ...newDraft(),
  scheme: rule.scheme,
  token: rule.token,
  username: rule.username ?? '',
  header: rule.header ?? AUTHORIZATION,
});

/** A new rule: this site only, Bearer, on. */
export const newDraft = (site = ''): Draft => ({
  site,
  scope: 'only',
  path: '',
  advanced: false,
  filter: '',
  scheme: 'Bearer',
  token: '',
  username: '',
  label: '',
  enabled: true,
  header: AUTHORIZATION,
  pageLoads: false,
  winner: null,
});

/**
 * A saved rule as the sheet shows it. A rule without `exact` covers subdomains, so it shows that scope;
 * `*.example.com` shows as `example.com` with subdomains, which makes the same Chrome filter. A raw filter
 * opens Advanced.
 */
export const toDraft = (rule: Rule): Draft => ({
  ...newDraft(),
  ...(rule.filter !== undefined
    ? { advanced: true, filter: rule.filter }
    : {
        site: rule.site.replace(/^\*\.?/, ''),
        scope: rule.exact ? 'only' : 'subdomains',
        path: rule.path ?? '',
      }),
  scheme: rule.scheme,
  token: rule.token,
  username: rule.username ?? '',
  label: rule.label ?? '',
  enabled: rule.enabled,
  header: rule.header ?? AUTHORIZATION,
  pageLoads: rule.pageLoads === true,
});

/** The site as stored: trimmed and lowercased, without a `*.` (the scope says that). */
const siteOf = (draft: Draft) =>
  draft.site
    .trim()
    .toLowerCase()
    .replace(/^\*\.?/, '');

/** The path as stored: trimmed, starting with `/`, or none. */
const pathOf = (draft: Draft) => {
  const path = draft.path.trim();
  if (path === '') return undefined;
  return path.startsWith('/') ? path : `/${path}`;
};

/** The rule to send to the worker, with the id it has or will have. */
export const toRuleInput = (draft: Draft, id: string): RuleInput => {
  const path = pathOf(draft);
  const basic = draft.scheme === 'Basic';
  return {
    id,
    ...(draft.advanced
      ? { site: '', filter: draft.filter.trim() }
      : {
          site: siteOf(draft),
          ...(path ? { path } : {}),
          ...(draft.scope === 'only' && !draft.site.trim().startsWith('*') ? { exact: true } : {}),
        }),
    scheme: draft.scheme,
    token: basic ? draft.token : draft.token.trim(),
    ...(basic ? { username: draft.username.trim() } : {}),
    ...(draft.label.trim() ? { label: draft.label.trim() } : {}),
    // Only a Custom rule names its header, and only when it isn't Authorization, as the worker stores it.
    ...(named(draft) ? { header: draft.header.trim() } : {}),
    ...(draft.pageLoads ? { pageLoads: true as const } : {}),
    enabled: draft.enabled,
  };
};

/** Whether the draft names a header of its own: a Custom rule's, other than Authorization. */
const named = (draft: Draft) =>
  draft.scheme === 'Raw' &&
  draft.header.trim() !== '' &&
  !sameHeader(draft.header.trim(), undefined);

/**
 * The header the draft sends: Authorization for Bearer and Basic, a Custom rule's name as typed; undefined
 * while that name is empty or refused.
 */
export const headerOf = (draft: Draft): string | undefined => {
  if (draft.scheme !== 'Raw') return AUTHORIZATION;
  const name = draft.header.trim();
  return name === '' || headerProblem(name) ? undefined : name;
};

/** The names a Custom rule's header field offers, leaving out the one it holds, in any case. */
export const headerChips = (draft: Draft): string[] =>
  [AUTHORIZATION, 'X-API-Key'].filter((chip) => !sameHeader(chip, draft.header.trim()));

/** What Bearer or Basic says about a Custom header name it sets aside, or undefined when none is. */
export const setAsideOf = (draft: Draft): string | undefined => {
  const name = draft.header.trim();
  if (draft.scheme === 'Raw' || name === '' || sameHeader(name, undefined)) return undefined;
  return `${draft.scheme} always sends Authorization, not ${name}.`;
};

/** The draft as a stored rule would be, to compare with the others: newest unless it is `saved`. */
const asRule = (draft: Draft, saved: Rule | undefined, now: number): Rule => ({
  ...toRuleInput(draft, saved?.id ?? 'draft'),
  chromeId: saved?.chromeId ?? 0,
  ...(saved?.order === undefined ? {} : { order: saved.order }),
  createdAt: saved?.createdAt ?? now,
  updatedAt: now,
});

/** A host, with an optional `*.` and port: what the site field takes. */
const HOST = /^(\*\.)?([a-z0-9-]+\.)*[a-z0-9-]+(:\d{1,5})?$/i;

export type Field = 'site' | 'path' | 'filter' | 'header' | 'token' | 'username';

/** A Custom rule with no header name: it never falls back to Authorization. */
export const EMPTY_HEADER = 'Enter a header name, like X-API-Key.';

/** Chrome refuses a header value with one of these, and with it every rule. */
const BREAK = /[\r\n\0]/;
const ENDS = /^[\s\0]+|[\s\0]+$/g;

/** The worker's words, beside the field: a new token with a line break isn't saved. */
export const LINE_BREAK = 'This token has a line break in it. Paste it again on one line.';

/**
 * Where a token's line break is: only at its `start` or `end`, which removing keeps the token, or in its
 * `middle`; undefined without one.
 */
export const breakIn = (token: string): 'start' | 'end' | 'middle' | undefined => {
  if (!BREAK.test(token)) return undefined;
  if (BREAK.test(token.replace(ENDS, ''))) return 'middle';
  return BREAK.test(token.replace(/[\s\0]+$/, '')) ? 'start' : 'end';
};

/** The token without the line breaks (and spaces) at its start and end. */
export const withoutEndBreaks = (token: string): string => token.replace(ENDS, '');

/**
 * Each field's problem, worked out from the draft; empty when it can be saved. A new token with a line
 * break is refused; a saved one kept as it is isn't, so its other fields can still change.
 */
export const errorsOf = (draft: Draft, newToken = true): Partial<Record<Field, string>> => {
  const errors: Partial<Record<Field, string>> = {};
  if (draft.advanced) {
    const filter = draft.filter.trim();
    const refused = filter === '' ? 'Enter a filter.' : checkFilter(urlFilterOf(asFilter(filter)));
    if (refused) errors.filter = refused;
  } else {
    const site = draft.site.trim();
    const ascii = [...site].find((char) => (char.codePointAt(0) ?? 0) > 0x7f);
    if (site === '') errors.site = 'Enter the site that receives the token, like api.example.com.';
    else if (ascii) errors.site = `Chrome can't use this site: ${ascii} isn't plain ASCII.`;
    else if (!HOST.test(site)) {
      errors.site = 'Enter the site only, like api.example.com. Put what follows a / under Path.';
    }
    if (/\s/.test(draft.path.trim())) errors.path = "A path can't contain spaces.";
  }
  if (draft.scheme === 'Raw') {
    // Empty first: headerProblem('') would call it a name with the wrong characters.
    const name = draft.header.trim();
    const refused = name === '' ? EMPTY_HEADER : headerProblem(name);
    if (refused) errors.header = refused;
  }
  if (draft.scheme === 'Basic') {
    if (draft.username.trim() === '') {
      errors.username = 'Enter a username. For an API key used as a username, paste it here.';
    }
  } else if (draft.token.trim() === '') {
    errors.token = 'Enter a token.';
  } else if (newToken && breakIn(draft.token) === 'middle') {
    errors.token = LINE_BREAK;
  }
  return errors;
};

const asFilter = (filter: string): Rule => ({
  id: '',
  chromeId: 0,
  site: '',
  filter,
  scheme: 'Bearer',
  token: '',
  enabled: true,
  createdAt: 0,
  updatedAt: 0,
});

/** A piece of the sentence saying which requests get the header; `strong` ones are shown in bold. */
export interface Piece {
  text: string;
  strong?: true;
}

const NOT_OPENING = ' Not when you open the page itself.';
/**
 * Page loads add GET page opens and frames only; a site's service worker that passes a posted form on with
 * `fetch` makes a request like any other, which the rule covers either way. A frame gets it only when a
 * page of the same site opens it: Chrome compares the frame's opener with its address, not the page around
 * it (`rules.ts`).
 */
const OPENING_LIMITS =
  ' Only for a page opened with GET, not a form posted to it, and in a frame only when a page of the same site opens it.';

/**
 * The sentence saying which requests get the header, naming it: in bold, or "the header you name" while a
 * Custom rule's name is empty or refused.
 */
export const coverageOf = (draft: Draft): Piece[] => {
  const header = headerOf(draft);
  const sends: Piece[] = header
    ? [{ text: 'Sends ' }, { text: header, strong: true }]
    : [{ text: 'Sends the header you name' }];
  if (draft.advanced) {
    return [
      ...sends,
      {
        text: draft.pageLoads
          ? ` on requests that match this filter, once Chrome accepts it, and when a page it matches opens or Chrome loads it ahead of a click.${OPENING_LIMITS}`
          : ` on requests that match this filter, once Chrome accepts it.${NOT_OPENING}`,
      },
    ];
  }
  const site = siteOf(draft);
  if (site === '') return [{ text: 'Enter a site to see which requests get the header.' }];
  const subdomains = draft.scope === 'subdomains' || draft.site.trim().startsWith('*');
  const path = pathOf(draft);
  const where =
    path === undefined ? 'any path' : /[/*]$/.test(path) ? `under ${path}` : `${path} and under it`;
  return [
    ...sends,
    { text: ' on requests pages make to ' },
    { text: subdomains ? `${site} and its subdomains` : `${site} only`, strong: true },
    {
      text: draft.pageLoads
        ? `, ${where}, and when a page of it opens, from anywhere: a link, a redirect, a typed address, or Chrome loading it ahead of a click.${OPENING_LIMITS}`
        : `, ${where}.${NOT_OPENING}`,
    },
  ];
};

/** A rule's name: its label, or what it covers. */
export const nameOf = (rule: Rule): string => rule.label || patternOf(rule);

/** The tie the draft would make, and the other rule in it. */
export interface DraftTie {
  other: Rule;
}

/**
 * The first enabled rule the draft would tie with (spec: a person decides), or null. A Custom rule whose name
 * is empty or refused sends no header yet, so it ties with none.
 */
export const tieOf = (
  draft: Draft,
  rules: Rule[],
  saved?: Rule,
  now = Date.now(),
): DraftTie | null => {
  if (!draft.enabled || !headerOf(draft) || Object.keys(whereErrors(draft)).length > 0) return null;
  const mine = asRule(draft, saved, now);
  const others = rules.filter((rule) => rule.id !== mine.id);
  const tie = findTies([...others, mine]).find((t) => t.rules.some((rule) => rule.id === mine.id));
  const other = tie?.rules.find((rule) => rule.id !== mine.id);
  return other ? { other } : null;
};

/**
 * The draft's answer to `tie`: only one given against the rule it ties with now, so an edit that makes it
 * tie with another rule asks again.
 */
export const answerTo = (draft: Draft, tie: DraftTie | null): 'this' | 'other' | null =>
  tie && draft.winner?.over === tie.other.id ? draft.winner.side : null;

/** The tie answer to send with the save, if the person gave one. */
export const tieAnswerOf = (
  draft: Draft,
  tie: DraftTie | null,
  id: string,
): TieAnswer | undefined => {
  const side = answerTo(draft, tie);
  if (!tie || side === null) return undefined;
  return side === 'this'
    ? { winner: id, loser: tie.other.id }
    : { winner: tie.other.id, loser: id };
};

const whereErrors = (draft: Draft) => {
  const { site, path, filter } = errorsOf(draft);
  return { ...(site ? { site } : {}), ...(path ? { path } : {}), ...(filter ? { filter } : {}) };
};

/** Another rule sending a different header to the address: both are sent. */
export interface AlsoSent {
  name: string;
  header: string;
}

/** What "Try an address" says. */
/** A header the page itself gets when it opens, and the rule it comes from: `mine` is the draft. */
export interface OpenSent {
  header: string;
  name: string;
  mine: boolean;
}

/**
 * What the page itself gets when it opens, when that isn't what its requests get: only rules with page
 * loads apply then, so a header can come from another rule, or not come at all.
 */
export type PageOpen = OpenSent[];

export type TryResult =
  /** `header` is undefined while a Custom rule's name is empty or refused. */
  | { kind: 'yes'; header: string | undefined; also: AlsoSent[]; pageOpen?: PageOpen }
  | { kind: 'no'; text: string }
  | {
      kind: 'other';
      header: string | undefined;
      /** The rule whose header the address gets: its label, or its pattern without one. */
      name: string;
      /** The rule's pattern, under the name, when the name is its label. */
      pattern?: string;
      /** Why Chrome uses that rule here. */
      reason: string;
      also: AlsoSent[];
      pageOpen?: PageOpen;
    }
  | { kind: 'fix'; text: string };

/**
 * Whether an address would get this rule's header: covered by its condition, and this rule winning there
 * over every other enabled rule that sets the same header and covers it, with a tie answered as the draft
 * answers it. Rules setting other headers don't compete: each is sent too, and listed. Null for no address.
 */
export const tryAddress = (
  draft: Draft,
  rules: Rule[],
  address: string,
  saved?: Rule,
  now = Date.now(),
): TryResult | null => {
  const typed = address.trim();
  if (typed === '') return null;
  if (Object.keys(whereErrors(draft)).length > 0) {
    return { kind: 'fix', text: `Fix the ${draft.advanced ? 'filter' : 'site'} to try an address` };
  }
  if (!/^https?:\/\//i.test(typed)) {
    return { kind: 'no', text: 'Enter a full address, starting with https://' };
  }
  const mine = asRule(draft, saved, now);
  const header = headerOf(draft);
  if (!covers(conditionOf(mine), typed)) {
    return {
      kind: 'no',
      text: `This address wouldn't get ${header ?? 'the header you name'} from this rule`,
    };
  }
  if (!draft.enabled)
    return { kind: 'no', text: 'This rule is off, so no address gets its header' };
  // An edit can keep a saved token with a line break; Chrome is never given that rule.
  if (badValue(mine))
    return {
      kind: 'no',
      text: "This rule's token has a line break, so no address gets its header",
    };
  const tie = tieOf(draft, rules, saved, now);
  // Only the rules Chrome is given: not one from a newer version, nor one whose token it would refuse.
  const applied = rules.filter((rule) => rule.id !== mine.id && readable(rule) && !badValue(rule));
  const covering = answer(applied, mine, tie, answerTo(draft, tie)).filter(
    (rule) => rule.enabled && covers(conditionOf(rule), typed),
  );
  // With no usable name yet, the draft competes with no rule; every other header is still sent.
  const [same, others] = partition(
    covering,
    (rule) => rule.id === mine.id || (header !== undefined && sameHeader(rule.header, mine.header)),
  );
  const also = winnersByHeader(others).map((rule) => ({
    name: nameOf(rule),
    header: rule.header ?? AUTHORIZATION,
  }));
  const winner = same.sort(byPrecedence)[0];
  const pageOpen = pageOpenOf(covering, mine, header);
  if (!winner || winner.id === mine.id) return { kind: 'yes', header, also, ...pageOpen };
  return {
    kind: 'other',
    header,
    name: nameOf(winner),
    ...(winner.label ? { pattern: patternOf(winner) } : {}),
    reason: whyFirst(winner, mine),
    also,
    ...pageOpen,
  };
};

const partition = <T>(items: T[], test: (item: T) => boolean): [T[], T[]] => [
  items.filter(test),
  items.filter((item) => !test(item)),
];

/** The rule Chrome uses for each header among `rules`, by precedence, in the order they come first. */
/**
 * What the page itself gets when it opens, or nothing when it's what its requests get. Chrome matches a
 * page opening with the rules that have page loads only, at the same priorities, so each header's winner
 * is found among those. A draft without a usable header name sends nothing, either way.
 */
const pageOpenOf = (
  covering: Rule[],
  mine: Rule,
  header: string | undefined,
): { pageOpen?: PageOpen } => {
  const usable = covering.filter((rule) => rule.id !== mine.id || header !== undefined);
  const requests = winnersByHeader(usable).map((rule) => rule.id);
  const opens = winnersByHeader(usable.filter((rule) => rule.pageLoads === true));
  const same =
    opens.length === requests.length && opens.every((rule) => requests.includes(rule.id));
  if (opens.length === 0 || same) return {};
  return {
    pageOpen: opens.map((rule) => ({
      header: rule.header ?? AUTHORIZATION,
      name: nameOf(rule),
      mine: rule.id === mine.id,
    })),
  };
};

export const winnersByHeader = (rules: Rule[]): Rule[] =>
  [...rules]
    .sort(byPrecedence)
    .filter(
      (rule, i, sorted) => sorted.findIndex((other) => sameHeader(other.header, rule.header)) === i,
    );

/**
 * Why Chrome uses `first` over `second` where both match, in the order `byPrecedence` decides: the more
 * specific rule, a tie's answer, the longer pattern, the older rule.
 */
export const whyFirst = (first: Rule, second: Rule): string => {
  if (specificityOf(first) !== specificityOf(second)) return 'more specific';
  if ((first.order ?? 0) !== (second.order ?? 0)) return 'chosen when both match';
  if (patternOf(first).length !== patternOf(second).length) return 'the longer pattern';
  return 'the older rule';
};

/** Every rule with the draft among them, the tie answered as the draft answers it. */
const answer = (
  others: Rule[],
  mine: Rule,
  tie: DraftTie | null,
  winner: 'this' | 'other' | null,
): Rule[] => {
  if (!tie || winner === null) return [...others, mine];
  const [up, down] = winner === 'this' ? [mine, tie.other] : [tie.other, mine];
  const order = (down.order ?? 0) + 1;
  return [...others, mine].map((rule) => (rule.id === up.id ? { ...rule, order } : rule));
};

/** Rejected by `onSave`: the worker's reason, or none when it didn't answer. */
export class SaveFailed extends Error {
  constructor(readonly refusal: string | undefined) {
    super(refusal ?? 'No answer');
  }
}

/** Where a failed save shows: at the field it concerns, or in the banner over the sheet. */
export type Failure =
  | { field: Field; message: string }
  | { banner: string /** Nothing answered: trying again may work. */; retry: boolean };

/**
 * A failed save, placed. `refusal` is the worker's reason, or undefined when it didn't answer. Chrome
 * refusing a site, path or filter belongs at that field, as does a header name refused; anything else goes
 * in the banner.
 */
export const failureOf = (draft: Draft, refusal: string | undefined): Failure => {
  if (refusal === undefined) {
    return { banner: "Auth HI! didn't respond. Nothing you typed was lost.", retry: true };
  }
  if (/too long/.test(refusal))
    return { field: draft.advanced ? 'filter' : 'path', message: refusal };
  if (refusal.startsWith("Chrome can't use")) {
    return { field: draft.advanced ? 'filter' : 'site', message: refusal };
  }
  if (draft.scheme === 'Raw' && refusal === headerProblem(draft.header.trim())) {
    return { field: 'header', message: refusal };
  }
  return { banner: refusal, retry: false };
};

/** Everything the sheet remembers, beside what it works out from the draft. */
export interface SheetState {
  draft: Draft;
  /** Save was pressed: show each field's problem from now on. */
  tried: boolean;
  saving: boolean;
  failure: Failure | null;
  /** The kind of the saved rule, whose secret isn't shown again; null when adding. */
  savedScheme: AuthScheme | null;
  /** A new secret is being typed in place of the saved one; always so when adding. */
  replacing: boolean;
}

export type SheetAction =
  | { type: 'edit'; part: Partial<Draft> }
  | { type: 'chooseKind'; scheme: AuthScheme }
  | { type: 'replace' }
  /** Takes the line breaks off the saved token's ends: the same token, now one Chrome can send. */
  | { type: 'removeBreak' }
  | { type: 'tried' }
  | { type: 'saving' }
  | { type: 'failed'; refusal: string | undefined };

/**
 * The sheet as it opens: a new rule, a copy of `copyOf` for another site (its kind and secret, the site
 * empty), or the rule being edited with its secret kept back. Opened from Add token, the rule is set to
 * turn on as it saves.
 */
export const openSheet = (rule?: Rule, copyOf?: Rule, addToken = false): SheetState => ({
  draft: rule
    ? { ...toDraft(rule), ...(addToken ? { enabled: true } : {}) }
    : copyOf
      ? duplicateDraft(copyOf)
      : newDraft(),
  tried: false,
  saving: false,
  failure: null,
  savedScheme: rule ? rule.scheme : null,
  replacing: !rule || rule.token === '',
});

/**
 * The sheet's rules, as one pure function: any edit clears a failed save's message; a new kind of token
 * needs a new secret, since the saved one meant something else; Replace starts the secret empty.
 */
export function sheetReducer(state: SheetState, action: SheetAction): SheetState {
  switch (action.type) {
    case 'edit':
      return { ...state, draft: { ...state.draft, ...action.part }, failure: null };
    case 'chooseKind': {
      const newSecret = !state.replacing && action.scheme !== state.savedScheme;
      return {
        ...state,
        draft: { ...state.draft, scheme: action.scheme, ...(newSecret ? { token: '' } : {}) },
        replacing: state.replacing || newSecret,
        failure: null,
      };
    }
    case 'replace':
      return { ...state, draft: { ...state.draft, token: '' }, replacing: true, failure: null };
    case 'removeBreak':
      return {
        ...state,
        draft: { ...state.draft, token: withoutEndBreaks(state.draft.token) },
        failure: null,
      };
    case 'tried':
      return { ...state, tried: true };
    case 'saving':
      return { ...state, saving: true, failure: null };
    case 'failed':
      return { ...state, saving: false, failure: failureOf(state.draft, action.refusal) };
  }
}
