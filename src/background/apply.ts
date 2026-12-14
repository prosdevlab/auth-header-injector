/**
 * Rebuilds Chrome's dynamic rules from storage, one rebuild at a time.
 *
 * Takes declarativeNetRequest, the local storage area and the worker's serial queue as arguments, and
 * imports nothing from Chrome or the panel.
 */

import type { ApplyError, Rule } from '../shared/types';
import { chromeIdsOf, MAX_RULES, skippedForValue, toChromeRules } from './rules';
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
   * A rule whose value Chrome would refuse is left out instead, and named in the stored error, so it
   * can't turn the others off. Rejects only if Chrome won't even remove the rules.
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
    // Rules, not Chrome rules: one with page loads is three, all under Chrome's own limit.
    const ruleIds = new Set(rules.map((rule) => rule.chromeId));
    const count = addRules.filter((chromeRule) => ruleIds.has(chromeRule.id)).length;
    try {
      if (count > MAX_RULES) {
        throw new Error(
          `Too many rules (${count}/${MAX_RULES}): Chrome applies at most ${MAX_RULES}.`,
        );
      }
      await dnr.updateDynamicRules({ removeRuleIds, addRules }); // all or nothing
    } catch (cause) {
      await dnr.updateDynamicRules({ removeRuleIds });
      const error = toApplyError(cause, rules, now());
      await setApplyError(local, error);
      return { status: 'failed', error };
    }
    const skipped = skippedForValue(rules).map((rule) => rule.id);
    const [first] = skipped;
    if (first !== undefined) {
      await setApplyError(local, {
        message: SKIPPED,
        ruleId: first,
        at: now(),
        skippedRuleIds: skipped,
      });
    } else {
      await clearError();
    }
    return { status: 'applied', count };
  }

  async function clearError(): Promise<void> {
    if ((await getApplyError(local)) !== null) await setApplyError(local, null);
  }

  return {
    /** Queues a rebuild after every change already queued. */
    rebuild: (): Promise<RebuildResult> => serial(rebuildNow),
  };
}

/** Why a rule was left out, as the panel shows Chrome's reasons: "Chrome's reason: …". */
export const SKIPPED = 'its token has a line break in it';

/** Chrome names a rule by its id ("Rule with id 3 ..."): the rule holding that id, any of its own. */
function toApplyError(cause: unknown, rules: Rule[], at: number): ApplyError {
  const message = cause instanceof Error ? cause.message : String(cause);
  const chromeId = /\bid (\d+)\b/.exec(message)?.[1];
  const rule =
    chromeId === undefined
      ? undefined
      : rules.find((r) => chromeIdsOf(r).includes(Number(chromeId)));
  return rule ? { message, ruleId: rule.id, at } : { message, at };
}
