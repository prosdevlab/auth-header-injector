/**
 * Auth Header Injector - Background Service Worker
 *
 * Initializes SDK Kit with all plugins and manages header injection. Rules and the switch live in
 * chrome.storage.local (storage.ts), copied once from v1's chrome.storage.sync.
 */

import { SDK } from '@lytics/sdk-kit';
import { type AuthRule, type Rule, STORAGE_KEYS, STORAGE_KEYS_V2 } from '@/shared/types';
import { fromPanelRules, toPanelRule } from './panelShape';
import { chromeStoragePlugin } from './plugins/chromeStorage';
import { patternMatcherPlugin } from './plugins/patternMatcher';
import { requestInterceptorPlugin } from './plugins/requestInterceptor';
import { getEnabled, getNextChromeId, getRules, migrate, setEnabled, setRules } from './storage';
import {
  extractHostname,
  findMatchingRule,
  type RequestStatsMap,
  updateStats,
} from './utils/requestTracking';
import { createQueue, once } from './utils/serial';

console.log('[Auth Header Injector] Initializing...');

// Create SDK instance
const sdk = new SDK({
  name: 'auth-header-injector',
  version: '0.1.1',
});

// Register plugins
sdk.use(chromeStoragePlugin).use(patternMatcherPlugin).use(requestInterceptorPlugin);

// Listen to SDK events for debugging
sdk.on('sdk:ready', () => {
  console.log('[Auth Header Injector] Ready!');
});

sdk.on('interceptor:enabled', (data) => {
  console.log(`[Auth Header Injector] Interceptor enabled with ${data.ruleCount} rule(s)`);
});

sdk.on('interceptor:disabled', () => {
  console.log('[Auth Header Injector] Interceptor disabled');
});

sdk.on('interceptor:error', (error) => {
  console.error('[Auth Header Injector] Interceptor error:', error);
});

// ============================================================================
// OPTIMIZED REQUEST TRACKING
// ============================================================================

/**
 * Performance optimizations:
 * 1. Cache rules in memory (avoid storage reads on every request)
 * 2. Batch storage writes (reduce I/O by ~90%)
 * 3. Debounce duplicate requests (avoid redundant processing)
 */

// Cache rules in memory to avoid repeated storage reads
let cachedRules: AuthRule[] = [];

// Pending stats to batch write
let pendingStats: RequestStatsMap | null = null;
let writeTimeout: ReturnType<typeof setTimeout> | null = null;

// Recent request URLs to debounce duplicates (cleared after 1s)
const recentRequests = new Set<string>();

// ============================================================================
// STARTUP, AND ONE CHANGE AT A TIME
// ============================================================================

const local = chrome.storage.local;
const sync = chrome.storage.sync;

/** Every write to v2's storage, and every rebuild of Chrome's rules, runs here, one after another. */
const serial = createQueue();

/** Rebuilds Chrome's rules from storage; with the switch off, removes them all. */
async function apply(): Promise<void> {
  await (sdk as any).interceptor.enable();
}

/** As `apply`, where a failure is only logged, and the next change tries again. */
async function applyOrLog(): Promise<void> {
  try {
    await apply();
  } catch (error) {
    console.error('[Auth Header Injector] Applying rules failed:', error);
  }
}

/**
 * Copies v1's rules from sync if they haven't been, then applies the rules. A failed copy leaves no
 * marker, so the next start, or the next change to sync, tries again.
 */
async function migrateAndApply(): Promise<void> {
  try {
    const { copied } = await migrate(local, sync);
    if (copied > 0) console.log(`[Auth Header Injector] Copied ${copied} rule(s) from sync`);
  } catch (error) {
    console.error('[Auth Header Injector] Copying rules from sync failed:', error);
  }
  await applyOrLog();
}

/**
 * Startup: the worker's top-level code and runtime.onInstalled both come here, so the copy runs at most
 * once per worker. Every message handler waits for it.
 */
const start = once(async () => {
  await sdk.init();
  await serial(migrateAndApply);
  cachedRules = (await getRules(local)).map(toPanelRule);
});

chrome.runtime.onInstalled.addListener(() => {
  void start();
});
void start();

chrome.storage.onChanged.addListener((changes, area) => {
  // v1's rules arriving late from Chrome sync: append the ones not already here. A no-op once copied.
  if (area === 'sync' && changes[STORAGE_KEYS.RULES]) {
    start()
      .then(() => serial(migrateAndApply))
      .catch((error) => console.error('[Auth Header Injector] Late copy failed:', error));
  }
  // Keep the stats cache in step with v2's rules
  const v2Rules = area === 'local' ? changes[STORAGE_KEYS_V2.RULES] : undefined;
  if (v2Rules) {
    const rules = (v2Rules.newValue as Rule[] | undefined) ?? [];
    cachedRules = rules.map(toPanelRule);
    console.log('[Request Tracker] Rule cache updated:', cachedRules.length, 'rules');
  }
});

/**
 * Schedule a batched write to storage (debounced by 3 seconds)
 */
function scheduleBatchWrite(stats: RequestStatsMap) {
  pendingStats = stats;

  if (writeTimeout) return; // Already scheduled

  writeTimeout = setTimeout(async () => {
    if (pendingStats) {
      try {
        await chrome.storage.local.set({ request_stats: pendingStats });
        console.log('[Request Tracker] ✓ Batch write completed');
      } catch (error) {
        console.error('[Request Tracker] Batch write error:', error);
      }
    }
    pendingStats = null;
    writeTimeout = null;
  }, 3000); // Batch writes every 3 seconds
}

/**
 * Track matched requests (optimized with caching and batching)
 */
chrome.webRequest.onBeforeRequest.addListener(
  // Only observes: returning nothing leaves the request as it is.
  (details): undefined => {
    // Debounce: ignore duplicate requests within 1 second
    if (recentRequests.has(details.url)) return;
    recentRequests.add(details.url);
    setTimeout(() => recentRequests.delete(details.url), 1000);

    // Run async tracking in background (non-blocking)
    (async () => {
      try {
        // Use cached rules instead of storage read (HUGE perf win!)
        const enabledRules = cachedRules.filter((rule) => rule.enabled);
        if (enabledRules.length === 0) return;

        // Find matching rule using pure function
        const matchedRule = findMatchingRule(details.url, enabledRules);
        if (!matchedRule) return;

        const hostname = extractHostname(details.url);
        if (!hostname) return;

        // Get current stats (only read once, then use pendingStats)
        let currentStats: RequestStatsMap;
        if (pendingStats) {
          currentStats = pendingStats; // Use pending changes
        } else {
          const result = await chrome.storage.local.get<{ request_stats?: RequestStatsMap }>(
            'request_stats',
          );
          currentStats = result.request_stats || {};
        }

        // Update stats using pure function
        const newStats = updateStats(currentStats, hostname, matchedRule.id);

        // Schedule batched write (reduces I/O by ~90%)
        scheduleBatchWrite(newStats);
      } catch (error) {
        console.error('[Request Tracker] Error tracking request:', error);
      }
    })();
  },
  {
    urls: ['<all_urls>'],
    types: [
      'xmlhttprequest', // Old-school XMLHttpRequest
      'other', // Modern fetch() API calls
    ],
  },
);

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
      await start();

      switch (message.type) {
        case 'GET_RULES': {
          const rules = await getRules(local);
          sendResponse({ success: true, data: rules.map(toPanelRule) });
          break;
        }

        case 'SET_RULES': {
          const panelRules = message.data as AuthRule[];
          await serial(async () => {
            const converted = fromPanelRules(
              panelRules,
              await getRules(local),
              await getNextChromeId(local),
            );
            await setRules(local, converted.rules, converted.nextChromeId);
            await applyOrLog(); // as before: a save succeeds even if Chrome refuses the rules
          });
          sendResponse({ success: true });
          break;
        }

        case 'GET_ENABLED': {
          sendResponse({ success: true, data: await getEnabled(local) });
          break;
        }

        case 'SET_ENABLED': {
          const enabled = message.data as boolean;
          await serial(async () => {
            await setEnabled(local, enabled);
            await apply(); // off removes every rule; a failure reaches the panel, as before
          });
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
