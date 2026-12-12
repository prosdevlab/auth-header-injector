/**
 * Today's panel shows and sends rules in v1's shape, with one `pattern`. Until the panel is rebuilt on v2's
 * shape, the worker converts at its message boundary, and nothing else outside this file sees the old shape.
 *
 * Temporary: it goes when the panel sends one change at a time in v2's shape.
 */

import type { AuthRule, Rule } from '../shared/types';
import { fromV1 } from './storage';

/** A v2 rule as the panel shows it: its `site` and `path`, or its `filter`, joined back into `pattern`. */
export function toPanelRule(rule: Rule): AuthRule {
  return {
    id: rule.id,
    pattern: rule.filter ?? `${rule.site}${rule.path ?? ''}`,
    token: rule.token,
    ...(rule.label === undefined ? {} : { label: rule.label }),
    scheme: rule.scheme,
    enabled: rule.enabled,
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt,
  };
}

/**
 * The panel's whole list in v2's shape. A rule already stored keeps its `chromeId` and any field the
 * panel can't show; a new one gets the next `chromeId`.
 */
export function fromPanelRules(
  panelRules: AuthRule[],
  stored: Rule[],
  nextChromeId: number,
): { rules: Rule[]; nextChromeId: number } {
  const byId = new Map(stored.map((rule) => [rule.id, rule]));
  let next = nextChromeId;
  const rules = panelRules.map((panelRule) => {
    const before = byId.get(panelRule.id);
    const rule = fromV1(panelRule, before?.chromeId ?? next++);
    return before?.username === undefined ? rule : { ...rule, username: before.username };
  });
  return { rules, nextChromeId: next };
}
