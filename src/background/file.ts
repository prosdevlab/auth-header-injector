/**
 * The rules file: what export writes and import reads. It names where each rule goes and how, never a
 * token or a username. Pure: no Chrome calls, no storage; the panel calls it with the rules it holds.
 */

import type { AuthScheme, Rule } from '../shared/types';
import { isExact, needsOf, readable } from './rules';

/** What marks a file as Auth HI!'s. */
export const FORMAT = 'auth-hi-rules';

/**
 * The file's version. It rises only for a change no older reader can skip safely: a new field is read or
 * ignored, and a field that changes what a rule sends raises the rule's `needs` instead.
 */
export const FILE_VERSION = 1;

/** A rule in the file, its keys in this order. */
export interface FileRule {
  site: string;
  path?: string;
  filter?: string;
  /** Always written: a rule without it would cover subdomains. */
  exact: boolean;
  scheme: AuthScheme;
  header?: string;
  pageLoads?: true;
  label?: string;
  /** Always written: the lowest reader that can apply the rule, 1 included. */
  needs: number;
}

export interface RulesFile {
  format: typeof FORMAT;
  version: typeof FILE_VERSION;
  rules: FileRule[];
}

/** A stored rule as the file holds it: no token, username, ids, switch, order or dates. */
function toFileRule(rule: Rule): FileRule {
  return {
    site: rule.site,
    ...(rule.path ? { path: rule.path } : {}),
    ...(rule.filter !== undefined ? { filter: rule.filter } : {}),
    exact: isExact(rule),
    scheme: rule.scheme,
    ...(rule.header !== undefined ? { header: rule.header } : {}),
    ...(rule.pageLoads === true ? { pageLoads: true as const } : {}),
    ...(rule.label ? { label: rule.label } : {}),
    needs: needsOf(rule) ?? 1,
  };
}

/**
 * The file for these rules, and how many were left out: a rule from a newer release is, since this
 * release doesn't know its fields and would write it without the ones it needs.
 */
export function toFile(rules: Rule[]): { text: string; left: number } {
  const kept = rules.filter(readable);
  const file: RulesFile = { format: FORMAT, version: FILE_VERSION, rules: kept.map(toFileRule) };
  return { text: `${JSON.stringify(file, null, 2)}\n`, left: rules.length - kept.length };
}

/** The file's name, from the local date: `auth-hi-rules-2026-12-19.json`. */
export function fileName(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${FORMAT}-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
}
