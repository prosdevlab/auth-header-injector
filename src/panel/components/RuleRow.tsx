import { useId, useState } from 'react';
import { patternOf } from '@/background/rules';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/shared/lib/utils';
import type { Rule } from '@/shared/types';
import { tokenSummary } from '../utils/ruleText';

interface RuleRowProps {
  rule: Rule;
  onToggle: (enabled: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onCopyToken: () => void;
}

/**
 * One rule: its switch, its name, the pattern it covers, and its token's kind and last 4 characters only.
 * More actions opens Edit, Copy token and Delete below the row.
 */
export function RuleRow({ rule, onToggle, onEdit, onDelete, onCopyToken }: RuleRowProps) {
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsId = useId();
  /** An action closes the actions it was chosen from. */
  const choose = (action: () => void) => () => {
    setActionsOpen(false);
    action();
  };
  const pattern = patternOf(rule);
  const name = rule.label || pattern;

  return (
    <li className="rounded-lg">
      <div className="flex items-center gap-3 py-1.5 pl-3">
        <Switch aria-label={`Use ${name}`} checked={rule.enabled} onCheckedChange={onToggle} />
        <div
          className={cn(
            'flex min-w-0 flex-1 flex-col gap-0.5',
            !rule.enabled && 'text-on-surface-variant',
          )}
        >
          <span className="truncate font-semibold">{name}</span>
          {rule.label ? (
            <span className="break-words text-xs text-on-surface-variant">{pattern}</span>
          ) : null}
          <span className="text-xs text-on-surface-variant">
            {tokenSummary(rule.scheme, rule.token)}
          </span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`More actions for ${name}`}
          aria-expanded={actionsOpen}
          aria-controls={actionsId}
          onClick={() => setActionsOpen((open) => !open)}
        >
          <Icon name="more_vert" />
        </Button>
      </div>
      {actionsOpen ? (
        <div id={actionsId} className="flex flex-wrap gap-1 pb-2 pl-[76px]">
          <Button variant="link" size="sm" onClick={choose(onEdit)}>
            <Icon name="edit" />
            Edit
          </Button>
          <Button variant="link" size="sm" onClick={choose(onCopyToken)}>
            <Icon name="content_copy" />
            Copy token
          </Button>
          <Button variant="destructive" size="sm" onClick={choose(onDelete)}>
            <Icon name="delete" />
            Delete
          </Button>
        </div>
      ) : null}
    </li>
  );
}
