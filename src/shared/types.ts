/**
 * Shared types for Auth Header Injector
 */

/**
 * Authentication scheme types
 */
export type AuthScheme = 'Bearer' | 'Raw' | 'Basic';

/**
 * A rule as v1 stored it in chrome.storage.sync, and as today's panel still shows and sends it.
 */
export interface AuthRule {
  id: string;
  pattern: string;
  token: string;
  label?: string; // Optional friendly name like "Staging API" or "GitHub Dev"
  scheme?: AuthScheme; // Authentication scheme (defaults to 'Bearer')
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

/**
 * v1's keys, in chrome.storage.sync. Read only by the migration: v2 never writes them.
 */
export const STORAGE_KEYS = {
  RULES: 'auth_rules',
  ENABLED: 'extension_enabled',
} as const;

/**
 * A rule as v2 stores it, in chrome.storage.local.
 *
 * A rule names either a `site` (a host, optionally with a leading `*.`) and an optional `path`, or a raw
 * `filter`; a rule with a `filter` has an empty `site`. A Basic rule's `token` is its password, sent with
 * its `username`. `chromeId` is given once, from a counter, and never
 * reused.
 */
export interface Rule {
  id: string;
  chromeId: number;
  label?: string;
  site: string;
  path?: string;
  filter?: string;
  scheme: AuthScheme;
  token: string;
  username?: string;
  /** Only the `site` itself, not its subdomains. A rule without it covers them, as 0.1.x did. */
  exact?: true;
  enabled: boolean;
  /** A person's answer to a tie: the higher order wins among rules of equal specificity. None is 0. */
  order?: number;
  createdAt: number;
  updatedAt: number;
  /**
   * The lowest reader that can apply this rule (`READER`); none is 1. A release meeting a rule above its
   * own reader leaves it alone: it applies it to nothing and never rewrites it, so a rollback can't
   * send a later release's token in the wrong header or lose what that release stored.
   */
  needs?: number;
  /**
   * The header the rule sets, when it isn't `Authorization`: only a Custom (Raw) rule names one. Names
   * are compared without case. A rule with one needs reader 2.
   */
  header?: string;
  /** Also when a page opens: GET page loads, and frames from the same site. A rule with it needs reader 2. */
  pageLoads?: true;
  /**
   * The ids of the rule's page-load Chrome rules, given from the same counter as `chromeId` the first time
   * it saves with `pageLoads`, and kept after it's turned off, so they're never reused.
   */
  pageChromeIds?: [number, number];
}

/**
 * The rules this release can read: every rule whose `needs` is at most this. 1 is 2.0's rules; 2 adds a
 * header name and page loads; 3 adds a rule with nothing to send yet, such as an import waiting for its token.
 */
export const READER = 3;

/**
 * v2's keys, in chrome.storage.local.
 */
export const STORAGE_KEYS_V2 = {
  RULES: 'rules_v2',
  ENABLED: 'enabled_v2',
  MIGRATED: 'migrated_v2',
  NEXT_CHROME_ID: 'next_chrome_id_v2',
  APPLY_ERROR: 'apply_error_v2',
  /** Rules a migration copied, for the panel's "What changed": removed when it's dismissed. */
  WHATS_NEW: 'whats_new_v2',
} as const;

/** What the panel says once after an update: the rules the migration copied. */
export interface WhatsNew {
  ruleIds: string[];
}

/**
 * Why Chrome's rules couldn't be rebuilt, for the panel to show. While one is stored, no rule is applied.
 */
export interface ApplyError {
  message: string;
  /** The rule Chrome named, when it named one. */
  ruleId?: string;
  at: number;
  /**
   * The rules left out for a value Chrome would refuse, while the others were applied: every rule wasn't
   * removed. `ruleId` is the first of them.
   */
  skippedRuleIds?: string[];
}

/**
 * Message types for communication between extension parts
 */
export enum MessageType {
  UPDATE_RULES = 'UPDATE_RULES',
  GET_RULES = 'GET_RULES',
  TOGGLE_ENABLED = 'TOGGLE_ENABLED',
  GET_STATUS = 'GET_STATUS',
}

/**
 * Message structure
 */
export interface Message {
  type: MessageType;
  payload?: unknown;
}

/**
 * Response structure
 */
export interface Response<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}
