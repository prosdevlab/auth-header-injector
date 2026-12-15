/**
 * v2's storage: rules and the switch in chrome.storage.local, and the one-time copy of v1's rules from
 * chrome.storage.sync.
 *
 * Takes the storage areas as arguments and imports nothing from Chrome or the panel.
 */

import {
  type ApplyError,
  type AuthRule,
  STORAGE_KEYS_V2 as KEYS,
  type Rule,
  STORAGE_KEYS,
} from '../shared/types';
import { chromeIdsOf, whereOf } from './rules';

/** The part of a chrome.storage area this module uses. */
export interface StorageArea {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export async function getRules(local: StorageArea): Promise<Rule[]> {
  const result = await local.get(KEYS.RULES);
  return (result[KEYS.RULES] as Rule[] | undefined) ?? [];
}

/** Writes the rules and, when given, the chromeId counter, in one call. */
export async function setRules(
  local: StorageArea,
  rules: Rule[],
  nextChromeId?: number,
): Promise<void> {
  await local.set(
    nextChromeId === undefined
      ? { [KEYS.RULES]: rules }
      : { [KEYS.RULES]: rules, [KEYS.NEXT_CHROME_ID]: nextChromeId },
  );
}

/** The switch. Never set means on. */
export async function getEnabled(local: StorageArea): Promise<boolean> {
  const result = await local.get(KEYS.ENABLED);
  return result[KEYS.ENABLED] !== false;
}

export async function setEnabled(local: StorageArea, enabled: boolean): Promise<void> {
  await local.set({ [KEYS.ENABLED]: enabled });
}

/** The last rebuild's error, if it failed; `null` once a rebuild succeeds. */
export async function getApplyError(local: StorageArea): Promise<ApplyError | null> {
  const result = await local.get(KEYS.APPLY_ERROR);
  return (result[KEYS.APPLY_ERROR] as ApplyError | null | undefined) ?? null;
}

export async function setApplyError(local: StorageArea, error: ApplyError | null): Promise<void> {
  await local.set({ [KEYS.APPLY_ERROR]: error });
}

/** The next unused chromeId: the stored counter, and never one an existing rule holds. */
export async function getNextChromeId(local: StorageArea): Promise<number> {
  const result = await local.get([KEYS.NEXT_CHROME_ID, KEYS.RULES]);
  const rules = (result[KEYS.RULES] as Rule[] | undefined) ?? [];
  return nextChromeId(result[KEYS.NEXT_CHROME_ID], rules);
}

function nextChromeId(stored: unknown, rules: Rule[]): number {
  const counter = typeof stored === 'number' ? stored : 1;
  return Math.max(counter, ...rules.flatMap(chromeIdsOf).map((id) => id + 1));
}

/**
 * A v1 rule in v2's shape. A pattern that starts with a plain host becomes `site` and `path`; anything
 * else is kept whole in `filter`. The rule matches what it matched before, with one deliberate change: a
 * path now ends at a path boundary (`urlFilterOf` in rules.ts), so `/admin` no longer matches
 * `/administrator`. Every rule sends the same header value as before.
 */
export function fromV1(rule: AuthRule, chromeId: number): Rule {
  const where = whereOf(rule.pattern);
  return {
    id: rule.id,
    chromeId,
    ...(rule.label === undefined ? {} : { label: rule.label }),
    ...where,
    // v1's Basic token is already encoded: it becomes Custom (Raw) with the same header value, since v2's
    // Basic is built from a username and password. A rule with no scheme stays Bearer.
    ...(rule.scheme === 'Basic'
      ? { scheme: 'Raw' as const, token: `Basic ${rule.token}` }
      : { scheme: rule.scheme ?? 'Bearer', token: rule.token }),
    enabled: rule.enabled,
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt,
  };
}

/** Two rules that name the same place: same `site`, `path` and `filter`. */
function placeOf(rule: Rule): string {
  return JSON.stringify([rule.site, rule.path ?? null, rule.filter ?? null]);
}

export interface MigrateResult {
  /** v1 rules copied this time. */
  copied: number;
  /** The marker is set: nothing is left to copy. */
  done: boolean;
}

/**
 * Copies v1's rules and switch from sync into local, once. Sync is never written.
 *
 * Until the marker is set it may run again: at each worker start, and when sync's rules arrive late. Each
 * run appends the v1 rules whose place no local rule already names, never replacing one, and writes the
 * rules, the switch (unless already set here), the counter and the marker in one `set`, so a failure
 * leaves no marker. With no v1 rules in sync yet, it sets nothing.
 */
export async function migrate(local: StorageArea, sync: StorageArea): Promise<MigrateResult> {
  const state = await local.get([KEYS.MIGRATED, KEYS.RULES, KEYS.ENABLED, KEYS.NEXT_CHROME_ID]);
  if (state[KEYS.MIGRATED] === true) return { copied: 0, done: true };

  const v1 = await sync.get([STORAGE_KEYS.RULES, STORAGE_KEYS.ENABLED]);
  const v1Rules = (v1[STORAGE_KEYS.RULES] as AuthRule[] | undefined) ?? [];
  if (v1Rules.length === 0) return { copied: 0, done: false };

  const existing = (state[KEYS.RULES] as Rule[] | undefined) ?? [];
  const taken = new Set(existing.map(placeOf));
  let next = nextChromeId(state[KEYS.NEXT_CHROME_ID], existing);
  const added: Rule[] = [];
  for (const v1Rule of v1Rules) {
    const rule = fromV1(v1Rule, next);
    if (taken.has(placeOf(rule))) continue;
    added.push(rule);
    next += 1;
  }

  const v1Enabled = v1[STORAGE_KEYS.ENABLED];
  await local.set({
    [KEYS.RULES]: [...existing, ...added],
    ...(state[KEYS.ENABLED] === undefined && typeof v1Enabled === 'boolean'
      ? { [KEYS.ENABLED]: v1Enabled }
      : {}),
    [KEYS.NEXT_CHROME_ID]: next,
    [KEYS.MIGRATED]: true,
    ...(added.length > 0 ? { [KEYS.WHATS_NEW]: { ruleIds: added.map((rule) => rule.id) } } : {}),
  });
  return { copied: added.length, done: true };
}

/** 0.1.x kept request counts by domain here. v2 doesn't count requests, so it deletes them. */
export const OLD_STATS_KEY = 'request_stats';

/** Deletes 0.1.x's request counts. Deleting a key that isn't there does nothing, so it runs every start. */
export async function forgetStats(local: { remove(key: string): Promise<void> }): Promise<void> {
  await local.remove(OLD_STATS_KEY);
}
