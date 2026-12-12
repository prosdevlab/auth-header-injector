import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { AuthRule } from '@/shared/types';
import { RuleRow } from './RuleRow';

interface RulesListProps {
  rules: AuthRule[];
  isEnabled: boolean;
  isRestricted: boolean;
  currentHostname: string | null;
  onAddRule: () => void;
  onEditRule: (rule: AuthRule) => void;
  onDeleteRule: (id: string) => void;
  onToggleRule: (id: string, enabled: boolean) => void;
  onCopyToken: (token: string) => void;
}

/** Every rule, in one list, with Add rule above it; or what to do when there's nothing to list. */
export function RulesList({
  rules,
  isEnabled,
  isRestricted,
  currentHostname,
  onAddRule,
  onEditRule,
  onDeleteRule,
  onToggleRule,
  onCopyToken,
}: RulesListProps) {
  if (!isEnabled) {
    return (
      <div className="flex flex-col items-center gap-4 px-4 py-12 text-center">
        <div className="rounded-full bg-surface-container-high p-4">
          <Icon name="block" size={32} className="text-on-surface-variant" />
        </div>
        <div>
          <p className="text-sm font-semibold">Auth HI! is off</p>
          <p className="mt-1 text-xs text-on-surface-variant">Turn it on to add headers again.</p>
        </div>
      </div>
    );
  }

  if (rules.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 px-4 py-12 text-center">
        <div className="rounded-full bg-primary-container p-4">
          <Icon name="key" size={32} className="text-on-primary-container" />
        </div>
        <div>
          <p className="text-sm font-semibold">No rules yet</p>
          <p className="mt-1 text-xs text-on-surface-variant">
            Add a rule to send a token to the sites you choose.
          </p>
        </div>
        <Button onClick={onAddRule}>
          <Icon name="add" />
          {!isRestricted && currentHostname ? `Add rule for ${currentHostname}` : 'Add rule'}
        </Button>
      </div>
    );
  }

  return (
    <section aria-labelledby="all-rules" className="pb-4">
      <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-1">
        <h2 id="all-rules" className="text-xs font-semibold text-on-surface-variant">
          All rules: {rules.length}
        </h2>
        <Button variant="secondary" onClick={onAddRule}>
          <Icon name="add" />
          Add rule
        </Button>
      </div>
      <ul className="flex flex-col px-1">
        {rules.map((rule) => (
          <RuleRow
            key={rule.id}
            rule={rule}
            onToggle={(enabled) => onToggleRule(rule.id, enabled)}
            onEdit={() => onEditRule(rule)}
            onDelete={() => onDeleteRule(rule.id)}
            onCopyToken={() => onCopyToken(rule.token)}
          />
        ))}
      </ul>
    </section>
  );
}
