/**
 * Auth Header Injector - Background Service Worker
 *
 * Rules and the switch live in chrome.storage.local (storage.ts), copied once from v1's
 * chrome.storage.sync. apply.ts rebuilds Chrome's rules from them, one change at a time.
 */

import { STORAGE_KEYS, STORAGE_KEYS_V2 } from '@/shared/types';
import { createApply, type RebuildResult } from './apply';
import { type RuleChange, saveChange, saveImport, undoImport } from './changes';
import { matchedOn } from './matched';
import { forgetStats, getEnabled, getRules, migrate, setEnabled } from './storage';
import { keepTileInStep } from './toolbar';
import { createQueue, once } from './utils/serial';

console.log('[Auth Header Injector] Initializing...');

// ============================================================================
// STARTUP, AND ONE CHANGE AT A TIME
// ============================================================================

const local = chrome.storage.local;
const sync = chrome.storage.sync;

/** Every write to v2's storage, and every rebuild of Chrome's rules, runs here, one after another. */
const serial = createQueue();

const { rebuild } = createApply({ dnr: chrome.declarativeNetRequest, local, serial });

/** Rebuilds Chrome's rules, after every change already queued, and logs the outcome. */
async function apply(): Promise<RebuildResult> {
  const result = await rebuild();
  if (result.status === 'failed') {
    console.error('[Auth Header Injector] Chrome refused the rules; none apply:', result.error);
  } else {
    console.log('[Auth Header Injector] Rules applied:', result);
  }
  return result;
}

/** As `apply`, where even a failure to remove the rules is only logged, and the next change tries again. */
async function applyOrLog(): Promise<void> {
  try {
    await apply();
  } catch (error) {
    console.error('[Auth Header Injector] Removing rules failed:', error);
  }
}

/**
 * Copies v1's rules from sync if they haven't been, then applies the rules. A failed copy leaves no
 * marker, so the next start, or the next change to sync, tries again.
 */
async function migrateAndApply(): Promise<void> {
  await serial(async () => {
    try {
      const { copied } = await migrate(local, sync);
      if (copied > 0) console.log(`[Auth Header Injector] Copied ${copied} rule(s) from sync`);
    } catch (error) {
      console.error('[Auth Header Injector] Copying rules from sync failed:', error);
    }
  });
  await applyOrLog();
}

/**
 * Startup: the worker's top-level code and runtime.onInstalled both come here, so the copy runs at most
 * once per worker. Every message handler waits for it.
 */
const start = once(async () => {
  await migrateAndApply();
  await forgetStats(local).catch((error) =>
    console.error('[Auth Header Injector] Deleting old request counts failed:', error),
  );
});

chrome.runtime.onInstalled.addListener(() => {
  void start();
});
void start();

// The toolbar tile: blue when on, grey when off, set at every start and on every change to the switch.
void keepTileInStep(chrome.action, local, chrome.storage.onChanged);

chrome.storage.onChanged.addListener((changes, area) => {
  // v1's rules arriving late from Chrome sync: append the ones not already here. A no-op once copied.
  if (area === 'sync' && changes[STORAGE_KEYS.RULES]) {
    start()
      .then(migrateAndApply)
      .catch((error) => console.error('[Auth Header Injector] Late copy failed:', error));
  }
});

// Handle extension icon click → Open side panel
chrome.action.onClicked.addListener(async (tab) => {
  if (tab.windowId) {
    await chrome.sidePanel.open({ windowId: tab.windowId });
  }
});

// Message handlers for Panel UI
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      // "This page": Chrome's quota exempts only the first call after the panel's gesture, so it goes
      // before anything else is awaited. Reading the rules waits for startup.
      if (message.type === 'GET_MATCHED') {
        const result = await matchedOn(
          chrome.declarativeNetRequest,
          message.data.tabId as number,
          async () => {
            await start();
            return getRules(local);
          },
        );
        sendResponse({ success: true, data: result });
        return;
      }

      await start();

      switch (message.type) {
        case 'GET_RULES': {
          const rules = await getRules(local);
          sendResponse({ success: true, data: rules });
          break;
        }

        // One change each: added, edited, deleted or reordered. The reply carries every rule.
        case 'ADD_RULE':
        case 'UPDATE_RULE':
        case 'SWITCH_RULE':
        case 'DELETE_RULE':
        case 'RESTORE_RULE':
        case 'REORDER': {
          const saved = await serial(() =>
            saveChange(local, message as RuleChange, (regex) =>
              chrome.declarativeNetRequest.isRegexSupported({ regex }),
            ),
          );
          if (!saved.saved) {
            sendResponse({ success: false, error: saved.reason }); // nothing changed
            break;
          }
          // A save succeeds even if Chrome refuses the rules: then none apply, and the error is stored.
          await applyOrLog();
          sendResponse({ success: true, data: saved.rules });
          break;
        }

        // A rules file: its rules added, off and without tokens, in one write. The reply says what came in.
        case 'IMPORT_RULES': {
          const imported = await serial(() =>
            saveImport(local, message.data.text as string, (regex) =>
              chrome.declarativeNetRequest.isRegexSupported({ regex }),
            ),
          );
          if (!imported.saved) {
            sendResponse({ success: false, error: imported.reason }); // nothing changed
            break;
          }
          await applyOrLog();
          const { saved: _, ...data } = imported;
          sendResponse({ success: true, data });
          break;
        }

        // Undo for an import: the given rules that still have no token go, in one write.
        case 'UNDO_IMPORT': {
          const undone = await serial(() => undoImport(local, message.data.ids as string[]));
          await applyOrLog();
          sendResponse({ success: true, data: undone });
          break;
        }

        case 'GET_ENABLED': {
          sendResponse({ success: true, data: await getEnabled(local) });
          break;
        }

        case 'SET_ENABLED': {
          const enabled = message.data as boolean;
          await serial(() => setEnabled(local, enabled));
          await apply(); // off removes every rule; a failure to remove them reaches the panel
          sendResponse({ success: true });
          break;
        }

        // "What changed" was read: it isn't shown again.
        case 'DISMISS_WHATS_NEW': {
          await serial(() => local.remove(STORAGE_KEYS_V2.WHATS_NEW));
          sendResponse({ success: true });
          break;
        }

        case 'GET_STATUS': {
          const rules = await getRules(local);
          sendResponse({
            success: true,
            data: {
              enabled: await getEnabled(local),
              ruleCount: rules.filter((rule) => rule.enabled).length,
            },
          });
          break;
        }

        default:
          sendResponse({ success: false, error: 'Unknown message type' });
      }
    } catch (error) {
      console.error('[Auth Header Injector] Message handler error:', error);
      sendResponse({ success: false, error: String(error) });
    }
  })();

  // Return true to indicate async response
  return true;
});
