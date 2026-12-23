import { type FormEvent, Fragment, type ReactNode, useId, useReducer, useState } from 'react';
import { flushSync } from 'react-dom';
import type { RuleInput, TieAnswer } from '@/background/changes';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Icon, type IconName } from '@/components/ui/icon';
import { ButtonGroup, RadioGroup } from '@/components/ui/radio';
import { RowStatus } from '@/components/ui/row-status';
import { Sheet } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { TextField } from '@/components/ui/text-field';
import { cn } from '@/shared/lib/utils';
import type { AuthScheme, Rule } from '@/shared/types';
import { FILTERS_URL } from '../links';
import { expiredText, expiresText, expiryOf } from '../utils/expiry';
import { lastFour } from '../utils/ruleText';
import {
  answerTo,
  breakIn,
  coverageOf,
  type Draft,
  errorsOf,
  type Failure,
  type Field,
  headerChips,
  nameOf,
  openSheet,
  type PageOpen,
  SaveFailed,
  type Scope,
  setAsideOf,
  sheetReducer,
  tieAnswerOf,
  tieOf,
  toRuleInput,
  tryAddress,
} from '../utils/sheet';

interface RuleSheetProps {
  /** The id the rule has, or will have once saved. */
  ruleId: string;
  /** The rule being edited; none to add one. */
  rule?: Rule;
  /** When adding: the rule to copy the kind of token and secret from (Duplicate for another site). */
  copyOf?: Rule;
  /** Every saved rule, to find ties and the rule that wins an address. */
  rules: Rule[];
  /** The active tab's host, offered as the site. */
  tabHost: string | null;
  /** Saves the rule. Rejects with `refusal` set to the worker's reason, or unset if it didn't answer. */
  onSave: (rule: RuleInput, tie: TieAnswer | undefined) => Promise<void>;
  onClose: () => void;
  /** Copies a saved secret: Edit's Copy. */
  onCopy?: (secret: string) => void;
  /** Deletes the rule being edited. Rejects as `onSave` does. */
  onDelete?: () => Promise<void>;
  /** Opened from a row's Add token: says why, starts at the first empty field, and turns the rule on. */
  addToken?: boolean;
  /** Puts focus somewhere of the owner's choosing as the sheet goes, if it wants to. */
  onCloseFocus?: (event: Event) => void;
}

const KINDS: { value: AuthScheme; label: string }[] = [
  { value: 'Bearer', label: 'Bearer' },
  { value: 'Basic', label: 'Basic' },
  { value: 'Raw', label: 'Custom' },
];

const KIND_HINTS: Record<AuthScheme, string | undefined> = {
  Bearer: 'Bearer is the usual one for API tokens.',
  Basic: undefined,
  Raw: 'Sent exactly as you paste it, in the header you name.',
};

/**
 * Adding or editing a rule: the site that receives the token, which of its addresses, the kind of token
 * and the token. Everything shown is worked out from what's typed (`utils/sheet.ts`); a failed save keeps
 * it all. Closing discards it.
 */
export function RuleSheet({
  ruleId,
  rule,
  copyOf,
  rules,
  tabHost,
  onSave,
  onClose,
  onCopy,
  onDelete,
  addToken = false,
  onCloseFocus,
}: RuleSheetProps) {
  const [state, dispatch] = useReducer(sheetReducer, [rule, copyOf] as const, ([r, c]) =>
    openSheet(r, c, addToken),
  );
  const { draft, tried, saving, failure, replacing } = state;
  const [showToken, setShowToken] = useState(false);
  const [address, setAddress] = useState('');

  const change = (part: Partial<Draft>) => dispatch({ type: 'edit', part });
  const saved = rule && !replacing;
  /** When the saved token expired, if it has: worked out as the sheet is drawn, never stored. */
  const expiresAt = saved ? expiryOf(draft) : undefined;
  const now = Date.now();
  const expiredAt = expiresAt !== undefined && expiresAt <= now ? expiresAt : undefined;
  /** When the saved token expires, while it's still to: shown under it. */
  const expiresLater = expiresAt !== undefined && expiresAt > now ? expiresAt : undefined;
  const errors = tried ? errorsOf(draft, !saved) : {};
  /** A saved token Chrome can't send, for its line break: flagged, with the way to fix it. */
  const savedBreak = saved && draft.scheme !== 'Basic' ? breakIn(draft.token) : undefined;
  const errorAt = (field: Field) =>
    failure && 'field' in failure && failure.field === field ? failure.message : errors[field];
  const tie = tieOf(draft, rules, rule);
  const coverage = coverageOf(draft);
  const result = tryAddress(draft, rules, address, rule);
  const setAside = setAsideOf(draft);
  const chips = headerChips(draft);

  const chooseHeader = (header: string) => {
    change({ header });
    // The chip may go with the change: focus stays in the field, to go on typing.
    document.getElementById('sheet-header')?.focus();
  };
  const refusalOf = (error: unknown) => (error instanceof SaveFailed ? error.refusal : undefined);

  const replace = () => {
    // Render the empty field now, so it can take focus at once.
    flushSync(() => dispatch({ type: 'replace' }));
    document.getElementById('sheet-token')?.focus();
  };

  const removeBreak = () => {
    // The button goes with the break: focus moves on to Save, the next step.
    flushSync(() => dispatch({ type: 'removeBreak' }));
    document.getElementById('sheet-save')?.focus();
  };

  async function remove() {
    if (!onDelete) return;
    dispatch({ type: 'saving' });
    try {
      await onDelete();
    } catch (error) {
      dispatch({ type: 'failed', refusal: refusalOf(error) });
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const problems = Object.keys(errorsOf(draft, !saved)) as Field[];
    if (problems.length > 0) {
      dispatch({ type: 'tried' });
      document.getElementById(`sheet-${problems[0]}`)?.focus();
      return;
    }
    dispatch({ type: 'saving' });
    try {
      await onSave(toRuleInput(draft, ruleId), tieAnswerOf(draft, tie, ruleId));
    } catch (error) {
      dispatch({ type: 'failed', refusal: refusalOf(error) });
    }
  }

  const advancedToggle = (
    <button
      type="button"
      aria-expanded={draft.advanced}
      onClick={() => change({ advanced: !draft.advanced })}
      className={cn(
        'flex min-h-10 items-center gap-1 self-start',
        draft.advanced ? 'font-semibold text-on-surface' : 'text-on-surface-variant',
      )}
    >
      <Icon
        name="chevron_right"
        className={cn('transition-transform', draft.advanced && 'rotate-90')}
      />
      Advanced: write the address filter yourself
    </button>
  );

  return (
    <Sheet
      title={rule ? `Edit ${nameOf(rule)}` : 'Add rule'}
      onClose={onClose}
      {...(onCloseFocus ? { onCloseFocus } : {})}
      onOpenFocus={(event) => {
        event.preventDefault();
        // Opened to add a token: straight to the first empty field, a Basic rule's username first.
        const empty = addToken
          ? draft.scheme === 'Basic' && draft.username.trim() === ''
            ? 'sheet-username'
            : 'sheet-token'
          : undefined;
        // Opened to fix a token's line break: straight to the fix.
        const fix = document.getElementById(empty ?? 'sheet-remove-break');
        (fix ?? document.getElementById(draft.advanced ? 'sheet-filter' : 'sheet-site'))?.focus();
      }}
      footer={
        <>
          <span className="flex-1" />
          <Button type="button" variant="link" className="px-4" onClick={onClose}>
            Cancel
          </Button>
          <Button id="sheet-save" type="submit" form="rule-sheet" disabled={saving}>
            {addToken && draft.enabled ? 'Save and turn on' : rule ? 'Save' : 'Save rule'}
          </Button>
          {/* Last in reading order, drawn on its own line above Cancel and Save. */}
          {onDelete ? (
            <div className="order-first w-full">
              <Button
                type="button"
                variant="destructive"
                className="px-4"
                disabled={saving}
                onClick={remove}
              >
                Delete rule
              </Button>
            </div>
          ) : null}
        </>
      }
    >
      <form id="rule-sheet" noValidate onSubmit={save} className="flex flex-col gap-[18px] p-4">
        {failure && 'banner' in failure ? <SaveBanner failure={failure} /> : null}

        {addToken ? (
          <p className="flex gap-2.5 rounded-lg bg-surface-container p-3 leading-normal text-on-surface-variant">
            <Icon name="info" className="text-on-surface" />
            Add your token to use this rule. It came from a file, so it had none.
          </p>
        ) : null}

        {rule ? (
          <div className="flex items-center gap-3">
            <label htmlFor="sheet-use" className="flex flex-1 flex-col gap-0.5">
              <span className="font-semibold">Use this rule</span>
              <span className="text-xs text-on-surface-variant">
                Off keeps it without adding the header
              </span>
            </label>
            <Switch
              id="sheet-use"
              checked={draft.enabled}
              onCheckedChange={(enabled) => change({ enabled })}
            />
          </div>
        ) : null}

        {draft.advanced ? (
          <>
            {advancedToggle}
            <p className="text-on-surface-variant leading-normal">
              Site, subdomains and Path are set aside while you write a filter. Close Advanced to go
              back to them.
            </p>
            <TextField
              id="sheet-filter"
              label="Address filter"
              mono
              value={draft.filter}
              onChange={(e) => change({ filter: e.target.value })}
              error={
                errorAt('filter') ? (
                  <>
                    {errorAt('filter')}{' '}
                    <a href={FILTERS_URL} target="_blank" rel="noreferrer">
                      See how filters are written.
                    </a>
                  </>
                ) : undefined
              }
            />
          </>
        ) : (
          <>
            <TextField
              id="sheet-site"
              label="Site that receives the token"
              mono
              placeholder="api.example.com"
              autoComplete="off"
              spellCheck={false}
              value={draft.site}
              onChange={(e) => change({ site: e.target.value })}
              error={errorAt('site')}
              hint="Often your API, like api.example.com, not the page you're on."
              below={
                tabHost && tabHost !== draft.site.trim() ? (
                  <button
                    type="button"
                    onClick={() => change({ site: tabHost })}
                    className="state-layer inline-flex h-8 items-center gap-1.5 self-start rounded-md border border-outline pr-3 pl-2 text-xs font-medium"
                  >
                    <Icon name="add" size={18} className="text-on-surface-variant" />
                    <span className="font-mono">{tabHost}</span>
                    <span className="text-on-surface-variant">this tab</span>
                  </button>
                ) : null
              }
            />
            <RadioGroup<Scope>
              label="Which addresses"
              name="sheet-scope"
              value={draft.scope}
              onChange={(scope) => change({ scope })}
              options={[
                { value: 'only', label: 'This site only' },
                {
                  value: 'subdomains',
                  label: 'This site and its subdomains',
                  description: 'For example www. and api. under it',
                },
              ]}
            />
            <TextField
              id="sheet-path"
              label="Path"
              optional
              mono
              placeholder="/v1"
              autoComplete="off"
              spellCheck={false}
              value={draft.path}
              onChange={(e) => change({ path: e.target.value })}
              error={errorAt('path')}
              hint="For example /v1. Leave empty for every path."
            />
          </>
        )}

        <div className="flex flex-col gap-2.5 rounded-lg bg-surface-container p-3">
          <span className="break-words leading-normal">
            {coverage.map((piece) =>
              piece.strong ? <strong key={piece.text}>{piece.text}</strong> : piece.text,
            )}
          </span>
          <TextField
            id="sheet-try"
            label="Try an address"
            mono
            type="url"
            placeholder="https://api.example.com/v1/me"
            autoComplete="off"
            spellCheck={false}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          {/* Always present, so a screen reader announces each new result. */}
          <div role="status">{result ? <TryLine result={result} /> : null}</div>
        </div>

        <Checkbox
          id="sheet-page-loads"
          label="Also when a page of it opens"
          description="For sites that ask for the header before showing anything, like a protected preview."
          checked={draft.pageLoads}
          onChange={(pageLoads) => change({ pageLoads })}
        />

        {tie ? (
          <Card icon="info">
            <strong>{nameOf(tie.other)} covers the same addresses, just as specifically.</strong>
            <span>Which should Chrome use when both match?</span>
            <RadioGroup<'this' | 'other'>
              label="Which rule wins"
              name="sheet-winner"
              value={answerTo(draft, tie)}
              onChange={(side) => change({ winner: { side, over: tie.other.id } })}
              options={[
                { value: 'this', label: 'This rule' },
                { value: 'other', label: nameOf(tie.other) },
              ]}
            />
          </Card>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <span className="font-semibold">Kind of token</span>
          <ButtonGroup<AuthScheme>
            label="Kind of token"
            name="sheet-kind"
            value={draft.scheme}
            onChange={(scheme) => dispatch({ type: 'chooseKind', scheme })}
            options={KINDS}
          />
          {KIND_HINTS[draft.scheme] ? (
            <span className="text-xs leading-[1.4] text-on-surface-variant">
              {KIND_HINTS[draft.scheme]}
            </span>
          ) : null}
          {saved ? (
            <span className="text-xs leading-[1.4] text-on-surface-variant">
              Changing the kind needs a new token.
            </span>
          ) : null}
          {/* Always present, so a screen reader announces where a header name went. */}
          <div role="status" className="break-words text-xs leading-[1.4] text-on-surface-variant">
            {setAside}
          </div>
        </div>

        {draft.scheme === 'Raw' ? (
          <TextField
            id="sheet-header"
            label="Header"
            mono
            autoComplete="off"
            spellCheck={false}
            value={draft.header}
            onChange={(e) => change({ header: e.target.value })}
            error={errorAt('header')}
            hint="Most APIs use Authorization. Bearer and Basic always do."
            below={
              chips.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {chips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => chooseHeader(chip)}
                      className="state-layer inline-flex h-8 items-center self-start rounded-md border border-outline px-3 font-mono text-xs font-medium"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              ) : null
            }
          />
        ) : null}

        {expiredAt !== undefined ? (
          <div className="flex gap-2.5 rounded-lg bg-warning-container p-3 leading-normal">
            <Icon name="warning" className="text-warning" />
            <div className="flex flex-1 flex-col gap-1.5">
              <strong>{expiredText(expiredAt)}</strong>
              <span className="text-on-surface-variant">
                The site will likely refuse it. Replace it with a new one.
              </span>
            </div>
          </div>
        ) : null}

        {draft.scheme === 'Basic' ? (
          <>
            <TextField
              id="sheet-username"
              label="Username"
              autoComplete="off"
              spellCheck={false}
              value={draft.username}
              onChange={(e) => change({ username: e.target.value })}
              error={errorAt('username')}
            />
            {saved ? (
              <SavedSecret
                label="Password"
                shown="Saved, hidden"
                onCopy={() => onCopy?.(draft.token)}
                onReplace={replace}
              />
            ) : (
              <TextField
                id="sheet-token"
                label="Password"
                optional
                type="password"
                autoComplete="new-password"
                value={draft.token}
                onChange={(e) => change({ token: e.target.value })}
                hint="Some APIs use only a username or key. Auth HI! encodes both into the Basic header."
              />
            )}
          </>
        ) : saved ? (
          <div className="flex flex-col gap-2">
            <SavedSecret
              label="Token"
              shown={
                lastFour(draft.token) ? (
                  <>
                    Ends in <span className="font-mono text-xs">{lastFour(draft.token)}</span>
                  </>
                ) : (
                  'Saved, hidden'
                )
              }
              onCopy={() => onCopy?.(draft.token)}
              onReplace={replace}
              {...(savedBreak ? { error: BREAK_LINES[savedBreak] } : {})}
              fix={
                savedBreak === 'start' || savedBreak === 'end' ? (
                  <Button
                    id="sheet-remove-break"
                    type="button"
                    variant="secondary"
                    className="self-start"
                    onClick={removeBreak}
                  >
                    Remove the line break
                  </Button>
                ) : null
              }
            />
            {expiresLater === undefined ? null : (
              <RowStatus tone="neutral" icon="schedule">
                {expiresText(expiresLater)}
              </RowStatus>
            )}
          </div>
        ) : (
          <TextField
            id="sheet-token"
            label="Token"
            mono
            type={showToken ? 'text' : 'password'}
            autoComplete="new-password"
            spellCheck={false}
            value={draft.token}
            onChange={(e) => change({ token: e.target.value })}
            error={errorAt('token')}
            hint={lastFour(draft.token) ? `Ends in ${lastFour(draft.token)}` : undefined}
            trailing={
              <button
                type="button"
                aria-label={showToken ? 'Hide token' : 'Show token'}
                aria-pressed={showToken}
                onClick={() => setShowToken(!showToken)}
                className="state-layer -mr-2 flex size-10 items-center justify-center rounded-full text-on-surface-variant"
              >
                <Icon name={showToken ? 'visibility_off' : 'visibility'} size={24} />
              </button>
            }
          />
        )}

        <TextField
          id="sheet-name"
          label="Name"
          optional
          autoComplete="off"
          value={draft.label}
          onChange={(e) => change({ label: e.target.value })}
        />

        {draft.advanced ? null : advancedToggle}
      </form>
    </Sheet>
  );
}

/** Why a saved token can't be sent, by where its line break is. */
const BREAK_LINES = {
  start: "This token starts with a line break, so Chrome can't send it.",
  end: "This token ends with a line break, so Chrome can't send it.",
  middle:
    "This token has a line break in it, so Chrome can't send it. Replace it with the token on one line.",
};

/**
 * A saved secret, which isn't shown again: its last 4 characters at most, with Copy, and Replace to type a
 * new one. With an `error`, the saved secret can't be used as it is: the error replaces the hint, and `fix`
 * goes under it.
 */
function SavedSecret({
  label,
  shown,
  onCopy,
  onReplace,
  error,
  fix,
}: {
  label: string;
  shown: ReactNode;
  onCopy: () => void;
  onReplace: () => void;
  error?: string;
  fix?: ReactNode;
}) {
  const errorId = useId();
  return (
    <fieldset
      {...(error ? { 'aria-describedby': errorId } : {})}
      className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0"
    >
      <legend className="mb-1.5 p-0 font-semibold">{label}</legend>
      <div
        className={cn(
          'flex min-h-11 flex-wrap items-center gap-x-2 rounded border py-0.5 pr-1 pl-3',
          error ? 'border-error' : 'border-outline-variant',
        )}
      >
        <span className="flex flex-auto items-center gap-2 whitespace-nowrap text-on-surface-variant">
          <Icon name="lock" size={18} />
          {shown}
        </span>
        <span className="ml-auto flex">
          <Button type="button" variant="link" className="px-4" onClick={onCopy}>
            Copy
          </Button>
          <Button type="button" variant="link" className="px-4" onClick={onReplace}>
            Replace
          </Button>
        </span>
      </div>
      {error ? (
        <span id={errorId} className="flex gap-1 text-xs leading-[1.4] text-error">
          <Icon name="error" size={16} />
          {error}
        </span>
      ) : (
        <span className="text-xs leading-[1.4] text-on-surface-variant">
          A saved secret isn't shown again. Copy it, or replace it when it expires.
        </span>
      )}
      {fix}
    </fieldset>
  );
}

/** A tinted card with an icon: the tie question. */
function Card({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <div className="flex gap-2.5 rounded-lg bg-surface-container p-3 leading-normal">
      <Icon name={icon} />
      <div className="flex flex-1 flex-col gap-1.5">{children}</div>
    </div>
  );
}

/** Why the save failed, over the form, which keeps everything typed. */
function SaveBanner({ failure }: { failure: Extract<Failure, { banner: string }> }) {
  return (
    <div
      role="alert"
      className="flex gap-2.5 rounded-lg bg-error-container p-3 leading-normal text-on-error-container"
    >
      <Icon name="error" />
      <div className="flex flex-1 flex-col gap-1.5">
        <strong>Couldn't save this rule</strong>
        <span>{failure.banner}</span>
        {failure.retry ? (
          <span>Press Save rule again. If it keeps failing, close and reopen the panel.</span>
        ) : null}
      </div>
    </div>
  );
}

const TRY_LOOK: Record<string, { icon: IconName; className: string }> = {
  yes: { icon: 'check', className: 'font-semibold text-success' },
  no: { icon: 'close', className: 'text-on-surface-variant' },
  other: { icon: 'info', className: 'text-on-surface-variant' },
  fix: { icon: 'remove', className: 'text-on-surface-variant' },
};

/** What "Try an address" found, announced as it changes. */
function TryLine({ result }: { result: NonNullable<ReturnType<typeof tryAddress>> }) {
  const look = TRY_LOOK[result.kind] ?? TRY_LOOK.no;
  if (result.kind === 'other') {
    // Two lines: the rule whose header the address gets, then its pattern and why, as supporting text.
    return (
      <span className="flex flex-col gap-1.5">
        <span className="flex items-start gap-1.5">
          <Icon name="info" size={18} className="mt-px text-on-surface-variant" />
          <span className="flex min-w-0 flex-col gap-0.5 break-words">
            <span>
              This address would get <HeaderName header={result.header} /> from{' '}
              <strong>{result.name}</strong> instead
            </span>
            <span className="text-xs text-on-surface-variant">
              {result.pattern ? (
                <>
                  <span className="font-mono">{result.pattern}</span>,{' '}
                </>
              ) : null}
              {result.reason}
            </span>
          </span>
        </span>
        <AlsoLines also={result.also} />
        <PageOpenLine pageOpen={result.pageOpen} />
      </span>
    );
  }
  if (result.kind === 'yes') {
    return (
      <span className="flex flex-col gap-1.5">
        <span className={cn('flex items-start gap-1.5', look?.className)}>
          <Icon name="check" size={18} className="mt-px" />
          <span className="min-w-0 break-words">
            This address would get <HeaderName header={result.header} /> from this rule
          </span>
        </span>
        <AlsoLines also={result.also} />
        <PageOpenLine pageOpen={result.pageOpen} />
      </span>
    );
  }
  return (
    <span className={cn('flex items-start gap-1.5', look?.className)}>
      <Icon name={look?.icon ?? 'close'} size={18} className="mt-px" />
      <span className="min-w-0 break-words">{result.text}</span>
    </span>
  );
}

/** A header's name in code type, or "the header you name" while there is none to show. */
function HeaderName({ header }: { header: string | undefined }) {
  return header ? <span className="font-mono">{header}</span> : <>the header you name</>;
}

/**
 * What the page itself gets when it opens, when that isn't what its requests get: only rules with page loads
 * apply then. Every header it gets, so the lines above aren't read as applying to it too.
 */
function PageOpenLine({ pageOpen }: { pageOpen: PageOpen | undefined }) {
  if (!pageOpen) return null;
  return (
    <span className="break-words text-xs leading-[1.4] text-on-surface-variant">
      When this page opens, it gets only{' '}
      {pageOpen.map(({ header, name, mine }, i) => (
        <Fragment key={header}>
          {i === 0 ? '' : i === pageOpen.length - 1 ? ' and ' : ', '}
          <span className="font-mono">{header}</span> from{' '}
          {mine ? 'this rule' : <strong>{name}</strong>}
        </Fragment>
      ))}
      .
    </span>
  );
}

/** Other headers the address gets from other rules: sent as well, so no rule replaces another. */
function AlsoLines({ also }: { also: { name: string; header: string }[] }) {
  return also.map(({ name, header }) => (
    <span key={header} className="break-words text-xs leading-[1.4] text-on-surface-variant">
      {name} sends {header} to this address too. Both are sent: they're different headers, so
      neither replaces the other.
    </span>
  ));
}
