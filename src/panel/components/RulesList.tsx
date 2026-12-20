import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { Rule } from '@/shared/types';
import { type Row, unusedOf } from '../utils/recovery';
import { DeletedRow, RuleRow } from './RuleRow';

interface RulesListProps {
  /** Every rule, and each deleted one at its place until the panel closes. */
  rows: Row[];
  isEnabled: boolean;
  /** The rule Chrome refused, if it named one. */
  refusedId?: string | undefined;
  /** The rules left out because their tokens have line breaks. */
  skippedIds: readonly string[];
  onAddRule: () => void;
  onEditRule: (rule: Rule) => void;
  onDeleteRule: (rule: Rule) => void;
  onUndoDelete: (rule: Rule) => void;
  onToggleRule: (id: string, enabled: boolean) => void;
  onCopyToken: (token: string) => void;
  onDuplicateRule: (rule: Rule) => void;
  onAddToken: (rule: Rule) => void;
  /** More, after Add rule in the heading. */
  more?: ReactNode;
  /** Under the heading, above the rules: what More shows, and the cards import and export open. */
  tools?: ReactNode;
}

/**
 * Every rule, in one list, with Add rule above it. Off keeps the list usable, so a token can be fixed
 * before anything is sent again.
 */
export function RulesList({
  rows,
  isEnabled,
  refusedId,
  skippedIds,
  onAddRule,
  onEditRule,
  onDeleteRule,
  onUndoDelete,
  onToggleRule,
  onCopyToken,
  onDuplicateRule,
  onAddToken,
  more,
  tools,
}: RulesListProps) {
  const count = rows.filter((row) => !row.deleted).length;
  return (
    <section aria-labelledby="all-rules" className="pb-4">
      {isEnabled ? null : (
        <p className="mx-4 mt-3 mb-1 flex gap-2.5 rounded-lg bg-surface-container p-3 leading-normal">
          <Icon name="key_off" />
          Off: no headers are added. Your rules are kept.
        </p>
      )}
      <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-1">
        <h2 id="all-rules" className="text-xs font-semibold text-on-surface-variant">
          All rules: {count}
        </h2>
        <span className="flex items-center gap-1">
          <Button variant="secondary" onClick={onAddRule}>
            <Icon name="add" />
            Add rule
          </Button>
          {more}
        </span>
      </div>
      {tools}
      <ul className="flex flex-col gap-1 px-1">
        {rows.map(({ rule, deleted }) =>
          deleted ? (
            <DeletedRow key={rule.id} rule={rule} onUndo={() => onUndoDelete(rule)} />
          ) : (
            <RuleRow
              key={rule.id}
              rule={rule}
              refused={rule.id === refusedId}
              unused={unusedOf(rule, skippedIds)}
              onToggle={(enabled) => onToggleRule(rule.id, enabled)}
              onEdit={() => onEditRule(rule)}
              onDelete={() => onDeleteRule(rule)}
              onCopyToken={() => onCopyToken(rule.token)}
              onDuplicate={() => onDuplicateRule(rule)}
              onAddToken={() => onAddToken(rule)}
            />
          ),
        )}
      </ul>
    </section>
  );
}
