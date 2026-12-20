import { useId, useRef, useState } from 'react';
import { MAX_FILE_BYTES, TOO_BIG } from '@/background/file';
import { Snackbar } from '@/components/ui/snackbar';
import type { Rule } from '@/shared/types';
import {
  ChromeRefused,
  FIRST_IMPORT,
  FirstRun,
  LineBreaks,
  WhatChanged,
} from './components/Notices';
import { PanelFooter } from './components/PanelFooter';
import { PanelHeader } from './components/PanelHeader';
import { rowIdOf, switchIdOf } from './components/RuleRow';
import { RuleSheet } from './components/RuleSheet';
import { RulesList } from './components/RulesList';
import { ThisPage } from './components/ThisPage';
import {
  ExportCard,
  FileRefused,
  ImportSummary,
  MoreButton,
  TransferLinks,
} from './components/Transfer';
import { useAuthRules } from './hooks/useAuthRules';
import { useCurrentTab } from './hooks/useCurrentTab';
import { useExtensionEnabled } from './hooks/useExtensionEnabled';
import {
  applyErrorStore,
  dismissWhatsNew,
  matchedStore,
  migratedStore,
  sendImport,
  sendUndoImport,
  whatsNewStore,
} from './stores';
import { Refused } from './stores/sources';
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
import { nameOf } from './utils/sheet';
import { hostnameOf } from './utils/tab';
import { pageView } from './utils/thisPage';
import { type ExportPlan, exportPlan, type ImportCard, summaryOf } from './utils/transfer';

/** How long "Token copied" shows. It holds no action, so it may go on its own. */
const NOTICE_MS = 4000;

/** What the sheet is open for: adding (maybe as a copy of a rule), or editing a rule (maybe to add its token). */
type Sheet = { id: string; copyOf?: Rule } | { id: string; rule: Rule; addToken?: boolean } | null;

/** Why a file wasn't imported when the worker gave no reason: it didn't answer. */
const NO_ANSWER = "Auth HI! didn't respond.\nNothing was imported. Choose the file again.";
const UNREADABLE = "Couldn't read this file.\nChoose it again, or another file.";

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
  /** More, in the rules heading, is open. */
  const [moreOpen, setMoreOpen] = useState(false);
  /** Export's card, with the file it would save. */
  const [exporting, setExporting] = useState<ExportPlan | null>(null);
  /**
   * Why the last file was refused, numbered so the same refusal twice is announced twice, and whether it
   * was chosen from the refusal's own Choose another file, where focus goes back to.
   */
  const [refused, setRefused] = useState<{ reason: string; n: number; retry: boolean } | null>(
    null,
  );
  /** What the last import did, until Got it or the panel closes, numbered so each takes focus. */
  const [imported, setImported] = useState<ImportCard | null>(null);
  const [imports, setImports] = useState(0);
  const [undoing, setUndoing] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const linksId = useId();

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
  const addToken = (rule: Rule) => setSheet({ id: rule.id, rule, addToken: true });
  const close = () => setSheet(null);

  /** After a card closes: back to More, or on the first run to its Import rules file. */
  const backToMore = () => (moreRef.current ?? document.getElementById(FIRST_IMPORT))?.focus();

  /**
   * One file, sent whole to the worker, which adds its rules off and without tokens (spec D-17). A refusal
   * shown stays until the answer comes, so the button chosen from keeps focus meanwhile.
   */
  const importFile = async (file: File, retry = false) => {
    setExporting(null);
    const refuse = (reason: string) =>
      setRefused((before) => ({ reason, n: (before?.n ?? 0) + 1, retry }));
    // Not read at all past the cap: the worker would refuse it anyway.
    if (file.size > MAX_FILE_BYTES) return refuse(TOO_BIG);
    let text: string;
    try {
      text = await file.text();
    } catch {
      return refuse(UNREADABLE);
    }
    try {
      const result = await sendImport(text);
      setRefused(null);
      setImported({ step: 'added', ids: result.added, ...result });
      setImports((n) => n + 1);
      setMoreOpen(false);
    } catch (error) {
      refuse(error instanceof Refused ? error.message : NO_ANSWER);
    }
  };

  const startExport = () => {
    setRefused(null);
    setExporting(exportPlan(rules, new Date()));
  };

  /** Saves through a download link: no downloads permission (spec D-23). It can't know the file was kept. */
  const saveExport = (plan: ExportPlan) => {
    const url = URL.createObjectURL(new Blob([plan.text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = plan.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), NOTICE_MS);
    setExporting(null);
    setMoreOpen(false);
    announce(`Rules file made: ${plan.name}`);
    backToMore();
  };

  /** Removes the imported rules still without a token, as the worker finds them when it runs. */
  const undoImport = async (ids: string[]) => {
    setUndoing(true);
    try {
      const { removed, kept } = await sendUndoImport(ids);
      const names = kept.flatMap((id) => rules.filter((r) => r.id === id).map(nameOf));
      setImported({ step: 'undone', removed: removed.length, kept: names });
    } catch {
      announce("Couldn't undo the import");
    } finally {
      setUndoing(false);
    }
  };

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

  const fileRefused = refused ? (
    <FileRefused
      key={refused.n}
      reason={refused.reason}
      focusRetry={refused.retry}
      onFile={(f) => void importFile(f, true)}
    />
  ) : null;
  const summary = imported ? (
    <ImportSummary
      key={`${imports}-${imported.step}`}
      summary={summaryOf(imported, rules)}
      undoing={undoing}
      onShow={() => {
        const first =
          imported.step === 'added' ? rules.find((r) => imported.ids.includes(r.id)) : undefined;
        if (first) document.getElementById(rowIdOf(first))?.scrollIntoView();
      }}
      onUndo={() => imported.step === 'added' && void undoImport(imported.ids)}
      onDone={() => {
        setImported(null);
        backToMore();
      }}
    />
  ) : null;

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
          <FirstRun
            syncing={!migrated}
            onAddRule={() => add()}
            onImport={(file) => void importFile(file)}
            notice={fileRefused ?? summary}
          />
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
                onAddToken={addToken}
                more={
                  <MoreButton
                    ref={moreRef}
                    open={moreOpen}
                    controls={linksId}
                    onToggle={() => setMoreOpen((open) => !open)}
                  />
                }
                tools={
                  <>
                    {moreOpen ? (
                      <TransferLinks
                        id={linksId}
                        canExport={rules.length > 0}
                        onFile={(file) => void importFile(file)}
                        onExport={startExport}
                      />
                    ) : null}
                    {fileRefused}
                    {exporting ? (
                      <ExportCard
                        plan={exporting}
                        onCancel={() => {
                          setExporting(null);
                          backToMore();
                        }}
                        onSave={() => saveExport(exporting)}
                      />
                    ) : null}
                    {summary}
                  </>
                }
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
          {...('addToken' in sheet && sheet.addToken
            ? {
                addToken: true,
                // Add token has gone with the save: focus goes to the switch in its place.
                onCloseFocus: (event: Event) => {
                  const turnedOn = document.getElementById(switchIdOf(sheet.rule));
                  if (!turnedOn) return;
                  event.preventDefault();
                  turnedOn.focus();
                },
              }
            : {})}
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
