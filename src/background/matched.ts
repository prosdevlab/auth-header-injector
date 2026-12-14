/**
 * "This page": the rules Chrome applied to a tab's requests, from declarativeNetRequest.getMatchedRules.
 *
 * Chrome allows getMatchedRules 20 calls in 10 minutes, unless the call follows a user gesture; and only
 * the first call made for a message from a gesture is exempt. So `matchedOn` makes exactly one call: no
 * loop, no retry. Takes declarativeNetRequest as an argument and imports nothing from Chrome or the panel.
 */

import type { Rule } from '../shared/types';
import { chromeIdsOf } from './rules';

/** The part of chrome.declarativeNetRequest this module uses. */
export interface MatchedRulesApi {
  getMatchedRules(filter: { tabId: number }): Promise<{
    rulesMatchedInfo: Array<{ rule: { ruleId: number; rulesetId: string }; timeStamp: number }>;
  }>;
}

/** The ruleset Chrome files dynamic rules under. */
const DYNAMIC = '_dynamic';

/** One rule Chrome applied on the tab: when it last did, and how many matches Chrome still keeps. */
export interface Match {
  rule: Rule;
  at: number;
  count: number;
}

export type MatchedResult =
  | { status: 'ok'; matches: Match[] }
  /** Over Chrome's quota: the call wasn't made from a gesture, or too many were. Try again later. */
  | { status: 'quota'; message: string };

/** Asks Chrome once. A quota error comes back as a result; any other error rejects. */
export async function askChrome(
  dnr: MatchedRulesApi,
  tabId: number,
): Promise<Awaited<ReturnType<MatchedRulesApi['getMatchedRules']>> | { quota: string }> {
  try {
    return await dnr.getMatchedRules({ tabId });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/quota/i.test(message)) return { quota: message };
    throw error;
  }
}

/**
 * Chrome's answer as rules, newest first, one entry per rule. A match whose id no rule holds any more
 * (deleted since) is dropped, as is anything outside the dynamic ruleset.
 */
export function toMatches(
  answer: Awaited<ReturnType<typeof askChrome>>,
  rules: Rule[],
): MatchedResult {
  if ('quota' in answer) return { status: 'quota', message: answer.quota };
  // A rule with page loads holds three ids: any of them is a match for it.
  const byChromeId = new Map(
    rules.flatMap((rule) => chromeIdsOf(rule).map((id) => [id, rule] as const)),
  );
  const byRule = new Map<string, Match>();
  for (const { rule: matched, timeStamp } of answer.rulesMatchedInfo) {
    if (matched.rulesetId !== DYNAMIC) continue;
    const rule = byChromeId.get(matched.ruleId);
    if (!rule) continue;
    const seen = byRule.get(rule.id);
    byRule.set(rule.id, {
      rule,
      at: Math.max(seen?.at ?? 0, timeStamp),
      count: (seen?.count ?? 0) + 1,
    });
  }
  return { status: 'ok', matches: [...byRule.values()].sort((a, b) => b.at - a.at) };
}

/**
 * The rules Chrome applied on a tab. Calls Chrome first, before reading anything, so nothing comes between
 * the panel's gesture and the one call it exempts; then reads the rules to name the matches.
 */
export async function matchedOn(
  dnr: MatchedRulesApi,
  tabId: number,
  readRules: () => Promise<Rule[]>,
): Promise<MatchedResult> {
  const answer = await askChrome(dnr, tabId);
  return toMatches(answer, await readRules());
}
