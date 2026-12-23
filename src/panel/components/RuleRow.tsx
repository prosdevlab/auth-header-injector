import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { RowStatus } from '@/components/ui/row-status';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/shared/lib/utils';
import type { Rule } from '@/shared/types';
import { expiresText, expiryOf } from '../utils/expiry';
import type { Unused } from '../utils/recovery';
import { coverText, kindText, noToken } from '../utils/ruleText';
import { nameOf } from '../utils/sheet';

interface RuleRowProps {
  rule: Rule;
  onToggle: (enabled: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onCopyToken: () => void;
  /** Opens Add with this rule's kind and secret, for another site. */
  onDuplicate: () => void;
  /** Opens Edit to give a rule its token, and turn it on. */
  onAddToken: () => void;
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
 * only Copy token and Delete: an edit here couldn't keep what that release stored. A rule that's off with
 * no token yet, as an imported one arrives, has Add token in the switch's place: a switch that opened the
 * sheet would change context on input (WCAG 3.2.2). One already on keeps its switch, to turn it off.
 */
export function RuleRow({
  rule,
  onToggle,
  onEdit,
  onDelete,
  onCopyToken,
  onDuplicate,
  onAddToken,
  refused,
  unused,
}: RuleRowProps) {
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsId = useId();
  const lineId = useId();
  const newer = unused === 'newer';
  const tokenless = !newer && noToken(rule);
  const addToken = tokenless && !rule.enabled;
  // Worked out from the token each time the row is drawn: nothing is stored.
  const expiresAt = newer || tokenless ? undefined : expiryOf(rule);
  const stale = expiresAt !== undefined && expiresAt <= Date.now();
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
        ) : addToken ? (
          <Button
            variant="outline"
            aria-label={`Add token to ${name}`}
            className="h-8 w-[52px] shrink-0 border-outline px-0"
            onClick={onAddToken}
          >
            <Icon name="key" />
          </Button>
        ) : (
          <Switch
            id={switchIdOf(rule)}
            aria-label={`Use ${name}`}
            checked={rule.enabled}
            onCheckedChange={onToggle}
          />
        )}
        <div
          className={cn(
            'flex min-w-0 flex-1 flex-col gap-0.5',
            ((!rule.enabled && !addToken) || newer) && 'text-on-surface-variant',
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
            <RowStatus tone="error" icon="error">
              Chrome refused this rule
            </RowStatus>
          ) : null}
          {unused ? (
            <RowStatus
              id={lineId}
              tone={newer ? 'neutral' : 'error'}
              {...(newer ? {} : { icon: 'warning' as const })}
            >
              {UNUSED_LINES[unused]}
            </RowStatus>
          ) : null}
          {expiresAt === undefined ? null : stale ? (
            <RowStatus tone="warning" icon="warning">
              Expired
            </RowStatus>
          ) : (
            <RowStatus tone="neutral" icon="schedule">
              {expiresText(expiresAt)}
            </RowStatus>
          )}
          {tokenless ? (
            <RowStatus tone="neutral" icon="key_off">
              No token yet
            </RowStatus>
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
        <RowActions
          id={actionsId}
          newer={newer}
          tokenless={tokenless}
          onEdit={choose(onEdit)}
          onCopyToken={choose(onCopyToken)}
          onDuplicate={choose(onDuplicate)}
          onDelete={choose(onDelete)}
        />
      ) : null}
    </li>
  );
}

/**
 * A row's actions, under it. A later release's rule has only Copy token and Delete; a rule with no token
 * has nothing to copy.
 */
export function RowActions({
  id,
  newer,
  tokenless,
  onEdit,
  onCopyToken,
  onDuplicate,
  onDelete,
}: {
  id: string;
  newer: boolean;
  tokenless: boolean;
  onEdit: () => void;
  onCopyToken: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  return (
    <div id={id} className="flex flex-wrap gap-1 pb-2 pl-[76px]">
      {newer ? null : (
        <Button variant="link" size="sm" onClick={onEdit}>
          <Icon name="edit" />
          Edit
        </Button>
      )}
      {tokenless ? null : (
        <Button variant="link" size="sm" onClick={onCopyToken}>
          <Icon name="content_copy" />
          Copy token
        </Button>
      )}
      {newer ? null : (
        <Button variant="link" size="sm" onClick={onDuplicate}>
          <Icon name="add" />
          Duplicate for another site
        </Button>
      )}
      <Button variant="destructive" size="sm" onClick={onDelete}>
        <Icon name="delete" />
        Delete
      </Button>
    </div>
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

/** A row's switch, for focus to go to once Add token has turned the rule on. */
export const switchIdOf = (rule: Rule): string => `use-${rule.id}`;
