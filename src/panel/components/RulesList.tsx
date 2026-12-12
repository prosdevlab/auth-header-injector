import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { AuthRule } from '@/shared/types';
import { RuleCard } from './RuleCard';

interface RulesListProps {
  rules: AuthRule[];
  matchedRules: AuthRule[];
  isEnabled: boolean;
  isRestricted: boolean;
  currentHostname: string | null;
  getCountForRule?: (ruleId: string) => number;
  onAddRule: () => void;
  onEditRule: (rule: AuthRule) => void;
  onDeleteRule: (id: string) => void;
  onToggleRule: (id: string, enabled: boolean) => void;
  onCopyToken: (token: string) => void;
}

/**
 * Unified rules list with visual grouping
 * - Shows active rules at top (rules that have intercepted requests)
 * - Shows other rules below (dimmed)
 * - Context-specific empty states
 */
export function RulesList({
  rules,
  matchedRules,
  isEnabled,
  isRestricted,
  currentHostname,
  getCountForRule,
  onAddRule,
  onEditRule,
  onDeleteRule,
  onToggleRule,
  onCopyToken,
}: RulesListProps) {
  const [isOtherRulesExpanded, setIsOtherRulesExpanded] = useState(false);

  const hasRules = rules.length > 0;
  const hasMatches = matchedRules.length > 0;
  const otherRules = rules.filter((rule) => !matchedRules.some((m) => m.id === rule.id));

  // Empty State: Extension Disabled
  if (!isEnabled) {
    return (
      <div className="flex flex-col items-center gap-4 py-12 px-4 text-center">
        <div className="rounded-full bg-muted p-4">
          <Icon name="block" className="h-8 w-8 text-muted-foreground" />
        </div>
        <div>
          <p className="text-sm font-medium">Extension Disabled</p>
          <p className="text-xs text-muted-foreground mt-1">
            Enable the extension to inject auth headers
          </p>
        </div>
      </div>
    );
  }

  // Empty State: No Rules at All
  if (!hasRules) {
    return (
      <div className="flex flex-col items-center gap-4 py-12 px-4 text-center">
        <div className="rounded-full bg-primary/10 p-4">
          <Icon name="shield" className="h-8 w-8 text-primary" />
        </div>
        <div>
          <p className="text-sm font-medium">Welcome!</p>
          <p className="text-xs text-muted-foreground mt-1">
            Add your first auth rule to start injecting headers
          </p>
        </div>
        {!isRestricted && currentHostname && (
          <Button onClick={onAddRule} size="sm">
            Add Rule for {currentHostname}
          </Button>
        )}
        {(isRestricted || !currentHostname) && (
          <Button onClick={onAddRule} size="sm" variant="outline">
            Add New Rule
          </Button>
        )}
      </div>
    );
  }

  // Empty State: Has Rules, None Match
  if (!hasMatches && !isRestricted) {
    return (
      <div className="space-y-6 p-4">
        <div className="flex flex-col items-center gap-4 py-8 text-center">
          <div className="rounded-full bg-muted p-3">
            <Icon name="shield" className="h-6 w-6 text-muted-foreground" />
          </div>
          <div>
            <p className="text-sm font-medium">No rules match {currentHostname}</p>
            <p className="text-xs text-muted-foreground mt-1">
              Add a rule to inject headers on this page
            </p>
          </div>
          {currentHostname && (
            <Button onClick={onAddRule} size="sm">
              Add Rule for {currentHostname}
            </Button>
          )}
        </div>

        {/* Show existing rules below */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase text-muted-foreground">
              Your Rules ({rules.length})
            </p>
          </div>
          {rules.map((rule) => {
            const requestCount = getCountForRule?.(rule.id);
            return (
              <RuleCard
                key={rule.id}
                rule={rule}
                isMatched={false}
                {...(requestCount !== undefined && { requestCount })}
                onToggle={(enabled) => onToggleRule(rule.id, enabled)}
                onEdit={() => onEditRule(rule)}
                onDelete={() => onDeleteRule(rule.id)}
                onCopyToken={() => onCopyToken(rule.token)}
              />
            );
          })}
        </div>
      </div>
    );
  }

  // Main View: Unified List with Grouping
  return (
    <div className="space-y-6 p-4">
      {/* Actions Bar */}
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">Rules ({rules.length} total)</p>
        <Button onClick={onAddRule} size="sm">
          Add Rule
        </Button>
      </div>

      {/* Active Rules Section - Rules matching current page */}
      {hasMatches && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Icon name="check_circle" className="h-3.5 w-3.5 text-primary" />
            <p className="text-xs font-semibold uppercase text-primary">
              For This Page ({matchedRules.length})
            </p>
          </div>
          {matchedRules.map((rule) => {
            const requestCount = getCountForRule?.(rule.id);
            return (
              <RuleCard
                key={rule.id}
                rule={rule}
                isMatched={true}
                {...(requestCount !== undefined && { requestCount })}
                onToggle={(enabled) => onToggleRule(rule.id, enabled)}
                onEdit={() => onEditRule(rule)}
                onDelete={() => onDeleteRule(rule.id)}
                onCopyToken={() => onCopyToken(rule.token)}
              />
            );
          })}
        </div>
      )}

      {/* Other Rules Section - Collapsed by default */}
      {otherRules.length > 0 && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setIsOtherRulesExpanded(!isOtherRulesExpanded)}
            className="state-layer flex items-center gap-2 w-full rounded-md px-2 py-1 -mx-2"
          >
            {isOtherRulesExpanded ? (
              <Icon name="expand_more" className="h-3.5 w-3.5 text-muted-foreground" />
            ) : (
              <Icon name="chevron_right" className="h-3.5 w-3.5 text-muted-foreground" />
            )}
            <p className="text-xs font-semibold uppercase text-muted-foreground">
              Other Rules ({otherRules.length})
            </p>
          </button>
          {isOtherRulesExpanded &&
            otherRules.map((rule) => {
              const requestCount = getCountForRule?.(rule.id);
              return (
                <RuleCard
                  key={rule.id}
                  rule={rule}
                  isMatched={false}
                  {...(requestCount !== undefined && { requestCount })}
                  onToggle={(enabled) => onToggleRule(rule.id, enabled)}
                  onEdit={() => onEditRule(rule)}
                  onDelete={() => onDeleteRule(rule.id)}
                  onCopyToken={() => onCopyToken(rule.token)}
                />
              );
            })}
        </div>
      )}
    </div>
  );
}
