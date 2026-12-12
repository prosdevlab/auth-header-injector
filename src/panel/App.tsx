import { useState } from 'react';
import type { Rule } from '@/shared/types';
import { PanelFooter } from './components/PanelFooter';
import { PanelHeader } from './components/PanelHeader';
import { RuleSheet } from './components/RuleSheet';
import { RulesList } from './components/RulesList';
import { ThisPage } from './components/ThisPage';
import { useAuthRules } from './hooks/useAuthRules';
import { useCurrentTab } from './hooks/useCurrentTab';
import { useExtensionEnabled } from './hooks/useExtensionEnabled';
import { matchedStore } from './stores';
import { useStore } from './stores/store';
import { hostnameOf } from './utils/tab';
import { pageView } from './utils/thisPage';

export function App() {
  const {
    rules,
    loading: rulesLoading,
    saveRule,
    updateRule,
    deleteRule,
    removeRule,
  } = useAuthRules();
  const { isEnabled, loading: enabledLoading, setEnabled } = useExtensionEnabled();
  const { tab, loading: tabLoading } = useCurrentTab();
  const page = useStore(matchedStore);
  const [refreshing, setRefreshing] = useState(false);

  /** The id a new rule will have, while the sheet to add it is open. */
  const [adding, setAdding] = useState<string | null>(null);
  const [editingRule, setEditingRule] = useState<Rule | null>(null);

  const loading = rulesLoading || enabledLoading || tabLoading;
  const currentHostname = hostnameOf(tab.url);
  const view = pageView(
    isEnabled,
    page.status === 'ready' ? page.value : page.status === 'error' ? 'failed' : 'loading',
    rules,
  );

  /** One call to Chrome per click: the click exempts it from Chrome's limit. */
  const refresh = async () => {
    setRefreshing(true);
    await matchedStore.reload();
    setRefreshing(false);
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
      </div>

      {/* Scrollable Content */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        <ThisPage
          view={view}
          refreshing={refreshing}
          onRefresh={() => void refresh()}
          onAddRule={() => setAdding(crypto.randomUUID())}
        />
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
            onAddRule={() => setAdding(crypto.randomUUID())}
            onEditRule={(rule) => setEditingRule(rule)}
            onDeleteRule={deleteRule}
            onToggleRule={(id, enabled) => updateRule(id, { enabled })}
            onCopyToken={handleCopyToken}
          />
        )}
        <PanelFooter />
      </div>

      {adding ? (
        <RuleSheet
          key={adding}
          ruleId={adding}
          rules={rules}
          tabHost={tab.isRestricted ? null : currentHostname}
          onSave={async (rule, tie) => {
            await saveRule(rule, tie);
            setAdding(null);
          }}
          onClose={() => setAdding(null)}
        />
      ) : null}

      {editingRule ? (
        <RuleSheet
          key={editingRule.id}
          ruleId={editingRule.id}
          rule={editingRule}
          rules={rules}
          tabHost={tab.isRestricted ? null : currentHostname}
          onSave={async (rule, tie) => {
            await saveRule(rule, tie);
            setEditingRule(null);
          }}
          onCopy={handleCopyToken}
          onDelete={async () => {
            await removeRule(editingRule.id);
            setEditingRule(null);
          }}
          onClose={() => setEditingRule(null)}
        />
      ) : null}
    </div>
  );
}
