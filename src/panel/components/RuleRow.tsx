import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/shared/lib/utils';
import type { Rule } from '@/shared/types';
import type { Unused } from '../utils/recovery';
import { coverText, kindText } from '../utils/ruleText';
import { nameOf } from '../utils/sheet';

interface RuleRowProps {
  rule: Rule;
  onToggle: (enabled: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onCopyToken: () => void;
  /** Opens Add with this rule's kind and secret, for another site. */
  onDuplicate: () => void;
  /** Chrome refused this rule: every header stopped until it's fixed. */
  refused?: boolean;
  /** Why the rule isn't used: made by a later release, or left out for a line break in its token. */
  unused?: Unused | undefined;
}

/** What a row says about a rule it doesn't use. */
const UNUSED_LINES: Record<Unused, string> = {
  newer:
    "Made by a newer Auth HI!, so it isn't used here. It will work again when Auth HI! is updated.",
  skipped: "Its token has a line break, so it isn't sent. Edit it to fix the token.",
};

/**
 * One rule: its switch, its name, what it covers, and its token's kind and last 4 characters only (a Basic
 * rule's user, never its password). More actions opens Edit, Copy token, Duplicate for another site and
 * Delete below the row. A rule made by a later release has no switch, since there's nothing to switch, and
 * only Copy token and Delete: an edit here couldn't keep what that release stored.
 */
export function RuleRow({
  rule,
  onToggle,
  onEdit,
  onDelete,
  onCopyToken,
  onDuplicate,
  refused,
  unused,
}: RuleRowProps) {
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsId = useId();
  const lineId = useId();
  const newer = unused === 'newer';
  /** An action closes the actions it was chosen from. */
  const choose = (action: () => void) => () => {
    setActionsOpen(false);
    action();
  };
  const name = nameOf(rule);
  const covers = coverText(rule);

  return (
    <li id={rowIdOf(rule)} className="rounded-lg">
      <div className="flex items-center gap-3 py-1.5 pl-3">
        {newer ? (
          // In the switch's place, its width: nothing to switch.
          <span className="flex w-[52px] shrink-0 justify-center text-on-surface-variant">
            <Icon name="upgrade" />
          </span>
        ) : (
          <Switch aria-label={`Use ${name}`} checked={rule.enabled} onCheckedChange={onToggle} />
        )}
        <div
          className={cn(
            'flex min-w-0 flex-1 flex-col gap-0.5',
            (!rule.enabled || newer) && 'text-on-surface-variant',
          )}
        >
          <span className="truncate font-semibold">{name}</span>
          {covers === name ? null : (
            <span className="break-words text-xs leading-[1.4] text-on-surface-variant">
              {covers}
            </span>
          )}
          <span className="break-words text-xs text-on-surface-variant">{kindText(rule)}</span>
          {/* It widens where the token goes, so the row says so. */}
          {rule.pageLoads ? (
            <span className="text-xs text-on-surface-variant">Also when a page of it opens</span>
          ) : null}
          {refused ? (
            <span className="flex items-center gap-1 text-xs text-error">
              <Icon name="error" size={16} />
              Chrome refused this rule
            </span>
          ) : null}
          {unused ? (
            <span
              id={lineId}
              className={cn(
                'flex gap-1 text-xs leading-[1.4]',
                newer ? 'text-on-surface-variant' : 'text-error',
              )}
            >
              {newer ? null : <Icon name="warning" size={16} className="shrink-0" />}
              {UNUSED_LINES[unused]}
            </span>
          ) : null}
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`More actions for ${name}`}
          {...(unused ? { 'aria-describedby': lineId } : {})}
          aria-expanded={actionsOpen}
          aria-controls={actionsId}
          onClick={() => setActionsOpen((open) => !open)}
        >
          <Icon name="more_vert" />
        </Button>
      </div>
      {actionsOpen ? (
        <div id={actionsId} className="flex flex-wrap gap-1 pb-2 pl-[76px]">
          {newer ? null : (
            <Button variant="link" size="sm" onClick={choose(onEdit)}>
              <Icon name="edit" />
              Edit
            </Button>
          )}
          <Button variant="link" size="sm" onClick={choose(onCopyToken)}>
            <Icon name="content_copy" />
            Copy token
          </Button>
          {newer ? null : (
            <Button variant="link" size="sm" onClick={choose(onDuplicate)}>
              <Icon name="add" />
              Duplicate for another site
            </Button>
          )}
          <Button variant="destructive" size="sm" onClick={choose(onDelete)}>
            <Icon name="delete" />
            Delete
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/**
 * A rule deleted while the panel is open: its header has stopped, and Undo puts it back exactly as it was,
 * until the panel closes. No timer to race (WCAG 2.2.1). Focus moves to Undo.
 */
export function DeletedRow({ rule, onUndo }: { rule: Rule; onUndo: () => void }) {
  return (
    <li className="flex items-center gap-3 rounded-lg bg-surface-container py-2 pr-2 pl-4">
      <div className="flex flex-1 flex-col gap-0.5 text-on-surface-variant">
        <span className="font-semibold line-through">{nameOf(rule)}</span>
        <span role="status" className="text-xs">
          Deleted
        </span>
      </div>
      {/* Delete's row is gone, and focus with it: it moves to Undo. */}
      <Button variant="link" className="px-4" autoFocus onClick={onUndo}>
        Undo
      </Button>
    </li>
  );
}

/** A row's element id, for Show them to scroll to. */
export const rowIdOf = (rule: Rule): string => `rule-${rule.id}`;
