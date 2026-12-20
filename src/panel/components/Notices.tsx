import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { FileButton } from '@/components/ui/file-button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Notice } from '@/components/ui/notice';
import type { Rule } from '@/shared/types';
import {
  type Changes,
  namesText,
  type Refusal,
  refusalTitle,
  rulesCount,
  skippedTitle,
} from '../utils/recovery';
import { RULES_FILE } from './Transfer';

/**
 * Once after updating from 0.1.x: what came across, that tokens stay on this computer now, and the rules
 * kept exactly as written, each to review. Got it dismisses it for good.
 */
export function WhatChanged({
  changes,
  onReview,
  onDismiss,
}: {
  changes: Changes;
  onReview: (rule: Rule) => void;
  onDismiss: () => void;
}) {
  const [only] = changes.asWritten;
  const several = changes.asWritten.length > 1;
  return (
    <section
      aria-labelledby="what-changed"
      className="mx-4 mt-3 mb-1 flex flex-col gap-2.5 rounded-lg bg-primary-container p-3 text-on-primary-container"
    >
      <div className="flex gap-2.5">
        <Icon name="upgrade" />
        <div className="flex flex-col gap-2 leading-normal">
          <h2 id="what-changed" className="text-sm font-semibold">
            What changed in this update
          </h2>
          <span>
            Your {rulesCount(changes.copied)} came across, with{' '}
            {changes.copied === 1 ? 'its token' : 'their tokens'}.
          </span>
          <span>
            Tokens now stay on this computer. They no longer sync to your other computers; the
            synced copy from the old version is left as it was.
          </span>
          {changes.paths ? (
            <span>
              A rule with a path now covers that path and below, not longer names that start the
              same: /admin no longer matches /administrator.
            </span>
          ) : null}
          {changes.asWritten.length > 0 ? (
            <span>
              {rulesCount(changes.asWritten.length)} {several ? 'are' : 'is'} kept exactly as you
              wrote {several ? 'them' : 'it'}:{' '}
              {several ? null : <span className="font-mono text-xs">{only?.filter}</span>}
            </span>
          ) : null}
          {several ? (
            <ul className="flex flex-col">
              {changes.asWritten.map((rule) => (
                <li key={rule.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 font-mono text-xs [overflow-wrap:anywhere]">
                    {rule.filter}
                  </span>
                  <Button variant="link" className="px-4" onClick={() => onReview(rule)}>
                    Review
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        {only && !several ? (
          <Button variant="link" className="px-4" onClick={() => onReview(only)}>
            Review that rule
          </Button>
        ) : null}
        <Button variant="secondary" onClick={onDismiss}>
          Got it
        </Button>
      </div>
    </section>
  );
}

/**
 * Chrome refused a rule, so Auth HI! stopped adding every header (spec, D-5): which rule, Chrome's reason
 * in plain words, and the two ways to fix it.
 */
export function ChromeRefused({
  refusal,
  onTurnOff,
  onEdit,
}: {
  refusal: Refusal;
  onTurnOff: (rule: Rule) => void;
  onEdit: (rule: Rule) => void;
}) {
  const { rule } = refusal;
  return (
    <Notice
      tone="error"
      icon="error"
      urgent
      title={refusalTitle(refusal)}
      actions={rule ? <FixActions rule={rule} onTurnOff={onTurnOff} onEdit={onEdit} error /> : null}
    >
      <span>
        So Auth HI! stopped adding every header until it's fixed. Your rules and tokens are kept.
      </span>
      <span>Chrome's reason: {refusal.reason}.</span>
    </Notice>
  );
}

/**
 * Rules left out because their tokens have line breaks, which Chrome would refuse with every rule: the
 * others still work. One rule can be turned off or edited from here; several are named, and Show them
 * scrolls to the first. Already there when the panel opens, so a section, not an alert.
 */
export function LineBreaks({
  skipped,
  onTurnOff,
  onEdit,
  onShow,
}: {
  skipped: Rule[];
  onTurnOff: (rule: Rule) => void;
  onEdit: (rule: Rule) => void;
  onShow: (rule: Rule) => void;
}) {
  const [first] = skipped;
  if (!first) return null;
  const one = skipped.length === 1;
  return (
    <Notice
      tone="warning"
      icon="warning"
      title={skippedTitle(skipped)}
      actions={
        one ? (
          <FixActions rule={first} onTurnOff={onTurnOff} onEdit={onEdit} />
        ) : (
          <Button variant="secondary" onClick={() => onShow(first)}>
            Show them
          </Button>
        )
      }
    >
      {one ? (
        <span>The other rules still work. Fix the token to use it again.</span>
      ) : (
        <span>{namesText(skipped)}. The other rules still work.</span>
      )}
    </Notice>
  );
}

/** Turn that rule off, or edit it: a notice's two ways out for one rule. */
function FixActions({
  rule,
  onTurnOff,
  onEdit,
  error,
}: {
  rule: Rule;
  onTurnOff: (rule: Rule) => void;
  onEdit: (rule: Rule) => void;
  /** On the error colour, the link takes its text colour. */
  error?: boolean;
}) {
  return (
    <>
      <Button
        variant="link"
        className={error ? 'px-4 text-on-error-container' : 'px-4'}
        onClick={() => onTurnOff(rule)}
      >
        {error ? 'Turn that rule off' : 'Turn off'}
      </Button>
      <Button variant="secondary" onClick={() => onEdit(rule)}>
        Edit rule
      </Button>
    </>
  );
}

const STEPS: Array<[string, string]> = [
  [
    'Name the site that receives the token.',
    "Often that's your API, like api.example.com, not the page you're on.",
  ],
  ['Paste your token.', 'It stays hidden after you save it.'],
  [
    'Use the page as usual.',
    'This panel shows when Chrome added the header, and says so when nothing matched.',
  ],
];

/**
 * Before the first rule: what Auth HI! does, in three steps, and what to know before starting. Until
 * rules from 0.1.x arrive, someone who used it on another computer is told they will; v2's own rules
 * never sync. A rules file is the second way in, for someone moving computers; a file it refuses says so
 * above the two buttons.
 */
export function FirstRun({
  syncing,
  onAddRule,
  onImport,
  notice,
}: {
  syncing: boolean;
  onAddRule: () => void;
  onImport: (file: File) => void;
  /** A file's answer: why it was refused, or what it did when it added nothing. */
  notice?: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col gap-5 px-4 pt-6 pb-4">
      <div className="flex flex-col gap-2">
        <h2 className="text-[22px] leading-[1.3] font-semibold">
          Add your token to the requests you choose
        </h2>
        <p className="leading-normal text-on-surface-variant">
          For an API or a test site that wants a token in a header, without pasting it into every
          tool.
        </p>
      </div>
      <ol className="flex flex-col gap-3">
        {STEPS.map(([lead, more], i) => (
          <li key={lead} className="flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-container text-xs font-semibold text-on-primary-container">
              {i + 1}
            </span>
            <span className="leading-normal">
              <strong>{lead}</strong> {more}
            </span>
          </li>
        ))}
      </ol>
      <Card icon="info">
        <strong>Before you start</strong>
        <span className="text-on-surface-variant">
          Your tokens stay on this computer. Auth HI! sends a token only in its header, to the sites
          you name.
        </span>
        <span className="text-on-surface-variant">
          It adds the header to requests a page makes. A rule can also add it when a page opens.
        </span>
      </Card>
      <div className="mt-auto flex flex-col gap-3">
        {syncing ? (
          <p className="leading-normal text-on-surface-variant">
            Used an earlier version on another computer? Its rules will arrive from Chrome sync.
            Rules made in this version stay on this computer.
          </p>
        ) : null}
        {notice ? <div className="-mx-4 -mt-3">{notice}</div> : null}
        <Button className="w-full" onClick={onAddRule}>
          Add your first rule
        </Button>
        <FileButton
          id={FIRST_IMPORT}
          variant="outline"
          className="w-full"
          accept={RULES_FILE}
          onFile={onImport}
        >
          Import rules file
        </FileButton>
        <p className="text-xs leading-normal text-on-surface-variant">
          From another computer or a teammate: an Auth HI! rules file, up to 1 MB and 300 rules.
          Rules arrive turned off, without tokens.
        </p>
      </div>
    </div>
  );
}

/** First run's Import rules file, where focus goes back to when there's no More. */
export const FIRST_IMPORT = 'first-import';

function Card({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <div className="flex gap-2.5 rounded-lg bg-surface-container p-3 leading-normal">
      <Icon name={icon} />
      <div className="flex flex-1 flex-col gap-1.5">{children}</div>
    </div>
  );
}
