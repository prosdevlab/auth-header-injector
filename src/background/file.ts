/**
 * The rules file: what export writes and import reads. It names where each rule goes and how, never a
 * token or a username. Pure: no Chrome calls, no storage; the panel calls it with the rules it holds.
 */

import { type AuthScheme, READER, type Rule } from '../shared/types';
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

/** The largest file import reads, in bytes of UTF-8. */
export const MAX_FILE_BYTES = 1_000_000;

/** A rule read from a file, before it's checked as a save checks it: no id, token or switch yet. */
export type FileInput = Pick<
  FileRule,
  'site' | 'path' | 'filter' | 'scheme' | 'header' | 'pageLoads' | 'label'
> & { exact?: true };

/** One rule of a file: one this release can import, or why it's skipped. `where` names it. */
export type FileEntry = { rule: FileInput; where: string } | { skip: string; where: string };

/**
 * Why a whole file is refused. Each one's first line is the heading the panel shows, the second what to
 * do. A rule skipped for its own reason is one line.
 */
const NOT_OURS = "This isn't an Auth HI! rules file.\nChoose a file Auth HI! exported.";
const NEWER_FILE = 'Made by a newer Auth HI!\nUpdate Auth HI!, then import it again.';
export const TOO_BIG =
  "This file is over 1 MB.\nAn Auth HI! rules file is far smaller: check it's the right one.";
const NEWER = 'Made by a newer Auth HI!: update to import it.';
const SCHEMES: AuthScheme[] = ['Bearer', 'Basic', 'Raw'];

/** Where a rule of the file goes, in words: its site and path, or its filter. */
function whereOf(rule: Record<string, unknown>, index: number): string {
  if (typeof rule.filter === 'string' && rule.filter !== '') return rule.filter;
  if (typeof rule.site === 'string' && rule.site !== '') {
    return typeof rule.path === 'string' ? `${rule.site}${rule.path}` : rule.site;
  }
  return `Rule ${index + 1}`;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Why a rule of the file can't be imported, or the rule itself. Fields it doesn't know are ignored. */
function readRule(raw: unknown): FileInput | string {
  if (!isObject(raw)) return "It isn't a rule.";
  // First, before its fields: a later release's rule may hold fields this one reads differently.
  if (typeof raw.needs !== 'number' || !Number.isInteger(raw.needs) || raw.needs < 1) {
    return "It doesn't say which Auth HI! can use it (needs).";
  }
  if (raw.needs > READER) return NEWER;
  if (typeof raw.exact !== 'boolean') {
    return "It doesn't say whether it covers subdomains (exact).";
  }
  for (const key of ['site', 'path', 'filter', 'header', 'label'] as const) {
    const value = raw[key];
    if (value !== undefined && typeof value !== 'string') return `Its ${key} isn't text.`;
  }
  if (typeof raw.site !== 'string') return "It doesn't name a site.";
  if (!SCHEMES.includes(raw.scheme as AuthScheme)) return 'Its kind of token (scheme) is unknown.';
  if (raw.pageLoads !== undefined && raw.pageLoads !== true) {
    return "Its page-load setting (pageLoads) isn't true.";
  }
  // Each would be dropped on saving, and the rule would cover more than the file says.
  if (typeof raw.filter === 'string' && raw.site !== '')
    return 'It names both a site and a filter.';
  if (raw.exact && (raw.filter !== undefined || raw.site.startsWith('*'))) {
    return 'Only a plain site can be exact, not a filter or a *. site.';
  }
  // Dropping the name would send the token as Authorization once someone adds one.
  if (raw.header !== undefined && raw.scheme !== 'Raw')
    return 'Only a Custom rule names its header.';
  const text = (key: 'path' | 'filter' | 'header' | 'label') =>
    typeof raw[key] === 'string' ? { [key]: raw[key] as string } : {};
  return {
    site: raw.site,
    ...text('path'),
    ...text('filter'),
    ...(raw.exact ? { exact: true as const } : {}),
    scheme: raw.scheme as AuthScheme,
    ...text('header'),
    ...(raw.pageLoads === true ? { pageLoads: true as const } : {}),
    ...text('label'),
  };
}

/**
 * A rules file's entries, or why the whole file is refused: too big, not JSON, not Auth HI!'s, or a
 * version this release can't read. A rule it can't import is an entry with the reason, so the rest still
 * come in. `needs` is only read to skip a rule: a save works it out again.
 */
export function readFile(text: string): { entries: FileEntry[] } | { error: string } {
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) {
    return { error: TOO_BIG };
  }
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return { error: NOT_OURS };
  }
  if (!isObject(file) || file.format !== FORMAT) return { error: NOT_OURS };
  if (file.version !== FILE_VERSION) {
    return {
      error:
        typeof file.version === 'number' && file.version > FILE_VERSION ? NEWER_FILE : NOT_OURS,
    };
  }
  if (!Array.isArray(file.rules)) return { error: NOT_OURS };
  return {
    entries: file.rules.map((raw: unknown, index) => {
      const where = isObject(raw) ? whereOf(raw, index) : `Rule ${index + 1}`;
      const rule = readRule(raw);
      return typeof rule === 'string' ? { skip: rule, where } : { rule, where };
    }),
  };
}
