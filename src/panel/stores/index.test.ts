import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Rule, STORAGE_KEYS_V2 } from '@/shared/types';
import {
  enabledStore,
  rulesStore,
  sendEnabled,
  sendImport,
  sendRuleChange,
  sendUndoImport,
} from '.';

type Listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => void;

const rules = (...ids: string[]) => ids.map((id) => ({ id }) as Rule);
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** What this window hears from storage: every listener the stores added. */
function storageEvent(key: string, newValue: unknown) {
  const calls = vi.mocked(chrome.storage.onChanged.addListener).mock.calls;
  for (const [listener] of calls) (listener as Listener)({ [key]: { newValue } }, 'local');
}

/**
 * The worker's reply to `type`, delivered after another window's change reached storage: `before` runs
 * first, then the reply comes. Other messages answer `initial`.
 */
function replyAfter(type: string, before: () => void, data: unknown, initial: unknown) {
  vi.mocked(chrome.runtime.sendMessage).mockImplementation((async (message: { type: string }) => {
    if (message.type !== type) return { success: true, data: initial };
    before();
    return { success: true, data };
  }) as never);
}

describe('a reply that arrives after another window’s change', () => {
  beforeEach(() => {
    // tests/setup.ts has no sendMessage; the stores read it from chrome.runtime when they send.
    chrome.runtime.sendMessage = vi.fn() as never;
    vi.mocked(chrome.storage.onChanged.addListener).mockClear();
  });

  const follow = async (store: { subscribe(listener: () => void): () => void }) => {
    const leave = store.subscribe(() => {});
    await tick();
    return leave;
  };

  it('never puts back a rule another window deleted, after a change', async () => {
    replyAfter(
      'SWITCH_RULE',
      () => storageEvent(STORAGE_KEYS_V2.RULES, rules('a')), // B deleted b after A's change was saved
      rules('a', 'b'),
      rules('a', 'b'),
    );
    const leave = await follow(rulesStore);

    await sendRuleChange({ type: 'SWITCH_RULE', data: { id: 'a', enabled: false } } as never);

    expect(rulesStore.getSnapshot()).toEqual({ status: 'ready', value: rules('a') });
    leave();
  });

  it('never puts back a rule another window deleted, after an import or its undo', async () => {
    const leave = await follow(rulesStore);
    replyAfter(
      'IMPORT_RULES',
      () => storageEvent(STORAGE_KEYS_V2.RULES, rules('x')),
      { rules: rules('x', 'b') },
      rules('b'),
    );
    await sendImport('{}');
    expect(rulesStore.getSnapshot()).toEqual({ status: 'ready', value: rules('x') });

    replyAfter(
      'UNDO_IMPORT',
      () => storageEvent(STORAGE_KEYS_V2.RULES, rules('y')),
      { rules: rules('x'), removed: [], kept: [] },
      rules('x'),
    );
    await sendUndoImport(['x']);
    expect(rulesStore.getSnapshot()).toEqual({ status: 'ready', value: rules('y') });
    leave();
  });

  it('keeps the switch as another window set it', async () => {
    replyAfter('SET_ENABLED', () => storageEvent(STORAGE_KEYS_V2.ENABLED, true), null, true);
    const leave = await follow(enabledStore);

    await sendEnabled(false);

    expect(enabledStore.getSnapshot()).toEqual({ status: 'ready', value: true });
    leave();
  });

  it('still shows the reply at once when nothing came first', async () => {
    replyAfter('SWITCH_RULE', () => {}, rules('c'), rules('a'));
    const leave = await follow(rulesStore);

    await sendRuleChange({ type: 'SWITCH_RULE', data: { id: 'a', enabled: false } } as never);

    expect(rulesStore.getSnapshot()).toEqual({ status: 'ready', value: rules('c') });
    leave();
  });
});
