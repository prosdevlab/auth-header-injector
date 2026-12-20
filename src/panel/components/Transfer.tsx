import { forwardRef } from 'react';
import { Button } from '@/components/ui/button';
import { FileButton } from '@/components/ui/file-button';
import { Icon } from '@/components/ui/icon';
import { Notice } from '@/components/ui/notice';
import { cn } from '@/shared/lib/utils';
import { type ExportPlan, fileRefusal, leftOutText, type Summary } from '../utils/transfer';

/** Focuses an element as it appears. Stable, so React calls it once per element, not on every render. */
const focusNow = (element: HTMLElement | null) => element?.focus();

/** What the file dialog offers: a rules file is JSON. */
export const RULES_FILE = '.json,application/json';

/** The caps, said before a file is picked (spec D-18). */
export const CAPS = 'Import takes an Auth HI! rules file, up to 1 MB and 300 rules in all.';

/**
 * More, in the rules heading: a disclosure, like a row's own, that shows Import and Export under the
 * heading. It comes after Add rule, so Tab goes from it to what it shows.
 */
export const MoreButton = forwardRef<
  HTMLButtonElement,
  { open: boolean; controls: string; onToggle: () => void }
>(({ open, controls, onToggle }, ref) => (
  <Button
    ref={ref}
    variant="ghost"
    className="px-3"
    aria-expanded={open}
    aria-controls={controls}
    onClick={onToggle}
  >
    More
    <Icon name="expand_more" className={cn('transition-transform', open && 'rotate-180')} />
  </Button>
));
MoreButton.displayName = 'MoreButton';

/** What More shows: Import, Export when there's a rule to export, and the caps. */
export function TransferLinks({
  id,
  canExport,
  onFile,
  onExport,
}: {
  id: string;
  canExport: boolean;
  onFile: (file: File) => void;
  onExport: () => void;
}) {
  return (
    <div id={id} className="flex flex-col gap-1 px-4 pb-1">
      <div className="flex flex-wrap gap-1">
        <FileButton variant="link" size="sm" accept={RULES_FILE} onFile={onFile}>
          Import rules
        </FileButton>
        {canExport ? (
          <Button variant="link" size="sm" onClick={onExport}>
            Export rules
          </Button>
        ) : null}
      </div>
      <p className="text-xs leading-normal text-on-surface-variant">{CAPS}</p>
    </div>
  );
}

/**
 * Before Export saves: what the file holds and what goes with it (spec D-23), and how many rules it holds.
 * A file too big to import again isn't offered. With only a later release's rules, there's nothing to save.
 */
export function ExportCard({
  plan,
  onCancel,
  onSave,
}: {
  plan: ExportPlan;
  onCancel: () => void;
  onSave: () => void;
}) {
  if (plan.count === 0) {
    const all =
      plan.left === 1
        ? 'The rule comes'
        : plan.left === 2
          ? 'Both rules come'
          : `All ${plan.left} rules come`;
    return (
      <Notice
        tone="info"
        icon="info"
        focus
        title="Nothing to export"
        actions={
          <Button variant="link" className="px-4" onClick={onCancel}>
            Got it
          </Button>
        }
      >
        <span className="text-on-surface-variant">
          {all} from a newer Auth HI!: update to export {plan.left === 1 ? 'it' : 'them'}.
        </span>
      </Notice>
    );
  }
  return (
    <Notice
      tone="warning"
      icon="warning"
      focus
      title="Before you save"
      actions={
        <>
          <Button variant="link" className="px-4" onClick={onCancel}>
            Cancel
          </Button>
          {plan.unsaved ? null : (
            <Button onClick={onSave}>
              Save {plan.count} {plan.count === 1 ? 'rule' : 'rules'}
            </Button>
          )}
        </>
      }
    >
      <span className="text-on-surface-variant">
        The file names your sites. A secret typed into a name, path or filter goes with it. Tokens
        never do.
      </span>
      {plan.left > 0 ? (
        <span className="text-on-surface-variant">{leftOutText(plan.left)}</span>
      ) : null}
      {plan.unsaved ? <span>{plan.unsaved}</span> : null}
    </Notice>
  );
}

/** A file import refused whole (spec D-24): why, what to do, and another try. Nothing was added. */
export function FileRefused({
  reason,
  focusRetry,
  onFile,
}: {
  reason: string;
  /** The file came from this card's own button, which went as it was replaced: focus goes back to it. */
  focusRetry?: boolean;
  onFile: (file: File) => void;
}) {
  const { title, body } = fileRefusal(reason);
  return (
    <Notice
      tone="error"
      icon="error"
      urgent
      title={title}
      actions={
        <FileButton
          {...(focusRetry ? { ref: focusNow } : {})}
          variant="link"
          className="px-4 text-on-error-container"
          accept={RULES_FILE}
          onFile={onFile}
        >
          Choose another file
        </FileButton>
      }
    >
      {body ? <span>{body}</span> : null}
    </Notice>
  );
}

/**
 * What an import did (spec D-22): how many rules came in, the ones already here and the ones skipped, with
 * Show them, Undo and Got it. Its words follow the rules as they change: a token added anywhere shows here.
 */
export function ImportSummary({
  summary,
  undoing,
  onShow,
  onUndo,
  onDone,
}: {
  summary: Summary;
  undoing: boolean;
  onShow: () => void;
  onUndo: () => void;
  onDone: () => void;
}) {
  const duplicates = summary.duplicates.length + summary.moreDuplicates;
  const skipped = summary.skipped.length + summary.moreSkipped;
  return (
    <Notice
      tone="info"
      icon="info"
      focus
      title={summary.title}
      actions={
        <>
          {summary.show ? (
            <Button variant="link" className="px-4" onClick={onShow}>
              Show them
            </Button>
          ) : null}
          {summary.undo ? (
            <Button variant="link" className="px-4" disabled={undoing} onClick={onUndo}>
              Undo
            </Button>
          ) : null}
          <Button variant="link" className="px-4" onClick={onDone}>
            Got it
          </Button>
        </>
      }
    >
      {summary.line ? <span className="text-on-surface-variant">{summary.line}</span> : null}
      {duplicates > 0 ? (
        <Listed
          heading={`${duplicates} already here, not added:`}
          items={summary.duplicates}
          more={summary.moreDuplicates}
        />
      ) : null}
      {skipped > 0 ? (
        <Listed
          heading={`${skipped} skipped:`}
          items={summary.skipped}
          more={summary.moreSkipped}
        />
      ) : null}
    </Notice>
  );
}

function Listed({ heading, items, more }: { heading: string; items: string[]; more: number }) {
  return (
    <>
      <span>{heading}</span>
      <ul className="flex list-disc flex-col gap-0.5 pl-5 text-xs text-on-surface-variant [overflow-wrap:anywhere]">
        {items.map((item, i) => (
          // Two duplicates can read the same: twins at one place.
          // biome-ignore lint/suspicious/noArrayIndexKey: the list never reorders
          <li key={i}>{item}</li>
        ))}
        {more > 0 ? <li>and {more} more</li> : null}
      </ul>
    </>
  );
}
