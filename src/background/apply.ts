/**
 * Rebuilds Chrome's dynamic rules from storage, one rebuild at a time.
 *
 * Takes declarativeNetRequest, the local storage area and the worker's serial queue as arguments, and
 * imports nothing from Chrome or the panel.
 */

import type { ApplyError, Rule } from '../shared/types';
import { MAX_RULES, toChromeRules } from './rules';
import { getApplyError, getEnabled, getRules, type StorageArea, setApplyError } from './storage';

/** The part of chrome.declarativeNetRequest this module uses. */
export interface DynamicRules {
  getDynamicRules(): Promise<Array<{ id: number }>>;
  updateDynamicRules(options: {
    removeRuleIds?: number[];
    addRules?: chrome.declarativeNetRequest.Rule[];
  }): Promise<void>;
}

export type RebuildResult =
  | { status: 'applied'; count: number }
  | { status: 'off' }
  | { status: 'failed'; error: ApplyError };

interface Options {
  dnr: DynamicRules;
  local: StorageArea;
  /** The queue every write to storage goes through, so a rebuild never reads a half-made change. */
  serial: <T>(job: () => Promise<T>) => Promise<T>;
  now?: () => number;
}

export function createApply({ dnr, local, serial, now = Date.now }: Options) {
  /**
   * Replaces Chrome's rules with the enabled rules in storage, read afresh; with the switch off, removes
   * them all. If Chrome refuses the replacement, or there are too many rules, it fails closed: every rule
   * is removed, so a deleted or switched-off rule can't keep sending its token, and the error is stored.
   * Rejects only if Chrome won't even remove the rules.
   */
  async function rebuildNow(): Promise<RebuildResult> {
    const enabled = await getEnabled(local);
    const rules = enabled ? await getRules(local) : [];
    const removeRuleIds = (await dnr.getDynamicRules()).map((rule) => rule.id);

    if (!enabled) {
      await dnr.updateDynamicRules({ removeRuleIds });
      await clearError();
      return { status: 'off' };
    }

    const addRules = toChromeRules(rules);
    try {
      if (addRules.length > MAX_RULES) {
        throw new Error(
          `Too many rules (${addRules.length}/${MAX_RULES}): Chrome applies at most ${MAX_RULES}.`,
        );
      }
      await dnr.updateDynamicRules({ removeRuleIds, addRules }); // all or nothing
    } catch (cause) {
      await dnr.updateDynamicRules({ removeRuleIds });
      const error = toApplyError(cause, rules, now());
      await setApplyError(local, error);
      return { status: 'failed', error };
    }
    await clearError();
    return { status: 'applied', count: addRules.length };
  }

  async function clearError(): Promise<void> {
    if ((await getApplyError(local)) !== null) await setApplyError(local, null);
  }

  return {
    /** Queues a rebuild after every change already queued. */
    rebuild: (): Promise<RebuildResult> => serial(rebuildNow),
  };
}

/** Chrome names a rule by its id ("Rule with id 3 ..."): the rule with that `chromeId`. */
function toApplyError(cause: unknown, rules: Rule[], at: number): ApplyError {
  const message = cause instanceof Error ? cause.message : String(cause);
  const chromeId = /\bid (\d+)\b/.exec(message)?.[1];
  const rule =
    chromeId === undefined ? undefined : rules.find((r) => r.chromeId === Number(chromeId));
  return rule ? { message, ruleId: rule.id, at } : { message, at };
}
