import { useState } from 'react';
import { Snackbar } from '@/components/ui/snackbar';
import type { Rule } from '@/shared/types';
import { ChromeRefused, FirstRun, LineBreaks, WhatChanged } from './components/Notices';
import { PanelFooter } from './components/PanelFooter';
import { PanelHeader } from './components/PanelHeader';
import { rowIdOf } from './components/RuleRow';
import { RuleSheet } from './components/RuleSheet';
import { RulesList } from './components/RulesList';
import { ThisPage } from './components/ThisPage';
import { useAuthRules } from './hooks/useAuthRules';
import { useCurrentTab } from './hooks/useCurrentTab';
import { useExtensionEnabled } from './hooks/useExtensionEnabled';
import {
  applyErrorStore,
  dismissWhatsNew,
  matchedStore,
  migratedStore,
  whatsNewStore,
} from './stores';
import { useStore, valueOr } from './stores/store';
import {
  changesOf,
  type Deleted,
  inUse,
  refusalOf,
  skippedIdsOf,
  skippedRules,
  withDeleted,
} from './utils/recovery';
import { hostnameOf } from './utils/tab';
import { pageView } from './utils/thisPage';

/** How long "Token copied" shows. It holds no action, so it may go on its own. */
const NOTICE_MS = 4000;

/** What the sheet is open for: adding (maybe as a copy of a rule), or editing a rule. */
type Sheet = { id: string; copyOf?: Rule } | { id: string; rule: Rule } | null;

export function App() {
  const {
    rules,
    loading: rulesLoading,
    saveRule,
    updateRule,
    deleteRule,
    removeRule,
    restoreRule,
  } = useAuthRules();
  const { isEnabled, loading: enabledLoading, setEnabled } = useExtensionEnabled();
  const { tab, loading: tabLoading } = useCurrentTab();
  const page = useStore(matchedStore);
  const migrated = valueOr(useStore(migratedStore), true);
  const changes = changesOf(valueOr(useStore(whatsNewStore), null), rules);
  const applyError = valueOr(useStore(applyErrorStore), null);
  const refusal = refusalOf(applyError, rules);
  const skippedIds = skippedIdsOf(applyError);
  const skipped = skippedRules(rules, skippedIds);

  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  /** Rules deleted while the panel is open, kept so Undo can put them back. */
  const [deleted, setDeleted] = useState<Deleted[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const loading = rulesLoading || enabledLoading || tabLoading;
  const currentHostname = hostnameOf(tab.url);
  const tabHost = tab.isRestricted ? null : currentHostname;
  const rows = withDeleted(rules, deleted);
  const view = pageView(
    isEnabled,
    page.status === 'ready' ? page.value : page.status === 'error' ? 'failed' : 'loading',
    rules,
  );

  const add = (copyOf?: Rule) =>
    setSheet({ id: crypto.randomUUID(), ...(copyOf ? { copyOf } : {}) });
  const edit = (rule: Rule) => setSheet({ id: rule.id, rule });
  const close = () => setSheet(null);

  const announce = (message: string) => {
    setNotice(message);
    setTimeout(() => setNotice((now) => (now === message ? null : now)), NOTICE_MS);
  };

  /** One call to Chrome per click: the click exempts it from Chrome's limit. */
  const refresh = async () => {
    setRefreshing(true);
    await matchedStore.reload();
    setRefreshing(false);
  };

  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      announce('Token copied');
    } catch {
      announce("Couldn't copy the token");
    }
  };

  /**
   * Deletes at once, so its header stops; the row stays as Deleted, with Undo, until the panel closes. It's
   * kept before the delete is sent, so the list never shows without it (or as the first run, for the last
   * rule) between the storage change and the answer; a failed delete takes it back.
   */
  const remove = (rule: Rule, send: (id: string) => Promise<void>) => async () => {
    const index = rules.findIndex((r) => r.id === rule.id);
    setDeleted((before) => [...before, { rule, index }]);
    try {
      await send(rule.id);
    } catch (error) {
      setDeleted((before) => before.filter((d) => d.rule !== rule));
      throw error;
    }
  };

  const turnOff = (rule: Rule) =>
    void updateRule(rule.id, { enabled: false }).catch(() =>
      announce(`Couldn't turn off ${rule.label || 'the rule'}`),
    );

  const undo = async (rule: Rule) => {
    const gone = deleted.find((d) => d.rule.id === rule.id);
    if (!gone) return;
    try {
      await restoreRule(gone.rule, gone.index);
      setDeleted((before) => before.filter((d) => d.rule.id !== rule.id));
    } catch {
      announce(`Couldn't bring back ${rule.label || 'the rule'}`);
    }
  };

  const firstRun = !loading && rows.length === 0;

  return (
    <div className="flex h-screen flex-col bg-background">
      <div className="sticky top-0 z-20">
        <PanelHeader
          on={isEnabled}
          enabledRules={inUse(rules, skippedIds)}
          allRules={rules.length}
          disabled={loading}
          refused={refusal !== null}
          onToggle={setEnabled}
        />
      </div>

      <div className="flex flex-1 flex-col overflow-y-auto">
        {firstRun ? (
          <FirstRun syncing={!migrated} onAddRule={() => add()} />
        ) : (
          <>
            {refusal && isEnabled ? (
              <ChromeRefused refusal={refusal} onTurnOff={turnOff} onEdit={edit} />
            ) : null}
            {skipped.length > 0 && isEnabled ? (
              <LineBreaks
                skipped={skipped}
                onTurnOff={turnOff}
                onEdit={edit}
                onShow={(rule) => document.getElementById(rowIdOf(rule))?.scrollIntoView()}
              />
            ) : null}
            {changes ? (
              <WhatChanged
                changes={changes}
                onReview={edit}
                onDismiss={() => void dismissWhatsNew()}
              />
            ) : null}
            <ThisPage
              view={view}
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              onAddRule={() => add()}
            />
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <p className="text-on-surface-variant">Loading…</p>
              </div>
            ) : (
              <RulesList
                rows={rows}
                isEnabled={isEnabled}
                refusedId={refusal?.rule?.id}
                skippedIds={skippedIds}
                onAddRule={() => add()}
                onEditRule={edit}
                onDeleteRule={(rule) =>
                  void remove(rule, deleteRule)().catch(() =>
                    announce(`Couldn't delete ${rule.label || 'the rule'}`),
                  )
                }
                onUndoDelete={(rule) => void undo(rule)}
                onToggleRule={(id, enabled) =>
                  void updateRule(id, { enabled }).catch((error: unknown) =>
                    announce(String(error instanceof Error ? error.message : error)),
                  )
                }
                onCopyToken={(token) => void copy(token)}
                onDuplicateRule={(rule) => add(rule)}
              />
            )}
            <PanelFooter />
          </>
        )}
      </div>

      {sheet ? (
        <RuleSheet
          key={sheet.id}
          ruleId={sheet.id}
          {...('rule' in sheet ? { rule: sheet.rule } : {})}
          {...('copyOf' in sheet && sheet.copyOf ? { copyOf: sheet.copyOf } : {})}
          rules={rules}
          tabHost={tabHost}
          onSave={async (rule, tie) => {
            await saveRule(rule, tie);
            close();
          }}
          onCopy={(token) => void copy(token)}
          {...('rule' in sheet
            ? {
                onDelete: async () => {
                  await remove(sheet.rule, removeRule)();
                  close();
                },
              }
            : {})}
          onClose={close}
        />
      ) : null}

      <Snackbar message={notice} />
    </div>
  );
}
