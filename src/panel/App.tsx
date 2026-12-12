import { useState } from 'react';
import { patternOf } from '@/background/rules';
import type { Rule } from '@/shared/types';
import { ContextBar } from './components/ContextBar';
import { PanelFooter } from './components/PanelFooter';
import { PanelHeader } from './components/PanelHeader';
import { RuleForm } from './components/RuleForm';
import { RulesList } from './components/RulesList';
import { useAuthRules } from './hooks/useAuthRules';
import { useCurrentTab } from './hooks/useCurrentTab';
import { useExtensionEnabled } from './hooks/useExtensionEnabled';
import { useRequestStats } from './hooks/useRequestStats';
import { type FormRule, fromFormRule, toFormRule } from './utils/formRule';
import {
  activeRuleIds,
  countForPatterns,
  domainsForPatterns,
  lastSeenForPatterns,
} from './utils/requestStats';
import { hostnameOf, orgOf, patternOrgOf } from './utils/tab';

export function App() {
  const { rules, loading: rulesLoading, addRule, updateRule, deleteRule } = useAuthRules();
  const { isEnabled, loading: enabledLoading, setEnabled } = useExtensionEnabled();
  const { tab, loading: tabLoading } = useCurrentTab();
  const { stats, loading: statsLoading } = useRequestStats();

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<Rule | null>(null);

  const loading = rulesLoading || enabledLoading || tabLoading || statsLoading;

  const currentHostname = hostnameOf(tab.url);
  const currentOrg = orgOf(currentHostname);

  // Rules for the current page's organisation: on app.lytics.com, rules like *.lytics.io
  const relevantRules = currentOrg
    ? rules.filter((rule) => patternOrgOf(patternOf(rule)) === currentOrg)
    : [];
  const relevantPatterns = relevantRules.map(patternOf);

  // Active: relevant, enabled, and seen adding a header
  const activeIds = activeRuleIds(stats);
  const activeDisplayRules = relevantRules.filter((rule) => rule.enabled && activeIds.has(rule.id));

  const handleAddRule = async (form: FormRule) => {
    await addRule(fromFormRule(form));
    setIsFormOpen(false);
  };

  const handleEditRule = async (form: FormRule) => {
    if (editingRule) {
      await updateRule(editingRule.id, fromFormRule(form));
      setEditingRule(null);
    }
  };

  const handleCopyToken = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      // TODO: Show toast notification (Phase 2)
    } catch (error) {
      console.error('Failed to copy token:', error);
    }
  };

  return (
    <div className="h-screen flex flex-col bg-background">
      <div className="sticky top-0 z-20">
        <PanelHeader
          on={isEnabled}
          enabledRules={rules.filter((rule) => rule.enabled).length}
          allRules={rules.length}
          disabled={loading}
          onToggle={setEnabled}
        />

        {/* This page, from the request stats until "This page" comes from Chrome */}
        <ContextBar
          tab={tab}
          matchCount={relevantRules.length}
          requestCount={countForPatterns(stats, relevantPatterns)}
          lastSeen={lastSeenForPatterns(stats, relevantPatterns)}
          isEnabled={isEnabled}
          activeRulesCount={activeDisplayRules.length}
          domains={domainsForPatterns(stats, relevantPatterns)}
          loading={loading}
        />
      </div>

      {/* Scrollable Content */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <p className="text-sm text-muted-foreground">Loading...</p>
          </div>
        ) : (
          <RulesList
            rules={rules}
            isEnabled={isEnabled}
            isRestricted={tab.isRestricted}
            currentHostname={currentHostname}
            onAddRule={() => setIsFormOpen(true)}
            onEditRule={(rule) => setEditingRule(rule)}
            onDeleteRule={deleteRule}
            onToggleRule={(id, enabled) => updateRule(id, { enabled })}
            onCopyToken={handleCopyToken}
          />
        )}
        <PanelFooter />
      </div>

      {/* Add Rule Dialog */}
      <RuleForm
        open={isFormOpen}
        onOpenChange={setIsFormOpen}
        onSubmit={handleAddRule}
        title="Add Auth Rule"
      />

      {/* Edit Rule Dialog */}
      {editingRule && (
        <RuleForm
          open={!!editingRule}
          onOpenChange={(open) => !open && setEditingRule(null)}
          onSubmit={handleEditRule}
          initialData={toFormRule(editingRule)}
          title="Edit Auth Rule"
        />
      )}
    </div>
  );
}
