import type { ImportResult } from '@/background/changes';
import { fileName, MAX_FILE_BYTES, toFile } from '@/background/file';
import { MAX_RULES, noToken } from '@/background/rules';
import type { Rule } from '@/shared/types';
import { rulesCount } from './recovery';
import { nameOf } from './sheet';

/** What Export would save: the file, how many rules it holds and leaves out, and whether import could take it. */
export interface ExportPlan {
  name: string;
  text: string;
  /** Rules in the file. */
  count: number;
  /** Rules made by a newer release, left out. */
  left: number;
  /**
   * Why import couldn't read it back, so it isn't saved: over the 1 MB import reads, or more rules than
   * import keeps (saves count only rules that are on, so a profile can hold more).
   */
  unsaved?: string;
}

/** The rules file's limits, as Export says them when a file would pass one. */
const OVER_SIZE =
  'This file would be over 1 MB, more than Auth HI! imports. Shorten long names or filters first.';
const overCount = (count: number) =>
  `This file would hold ${count} rules, and Auth HI! imports ${MAX_RULES} at most. Delete some first.`;

export function exportPlan(rules: Rule[], now: Date): ExportPlan {
  const { text, left } = toFile(rules);
  const count = rules.length - left;
  const unsaved =
    count > MAX_RULES
      ? overCount(count)
      : new TextEncoder().encode(text).length > MAX_FILE_BYTES
        ? OVER_SIZE
        : undefined;
  return { name: fileName(now), text, count, left, ...(unsaved ? { unsaved } : {}) };
}

/** "2 rules made by a newer Auth HI! aren't included", or the one. */
export const leftOutText = (left: number): string =>
  left === 1
    ? "1 rule made by a newer Auth HI! isn't included. Update to export it."
    : `${left} rules made by a newer Auth HI! aren't included. Update to export them.`;

/** A refused file, as its notice shows it: the worker's first line as the heading, the rest under it. */
export function fileRefusal(reason: string): { title: string; body?: string } {
  const [title = reason, ...rest] = reason.split('\n');
  const body = rest.join(' ').trim();
  return body ? { title, body } : { title };
}

/** What a file brought in, kept until Got it or the panel closes. */
export interface Imported {
  /** The rules added, in order. */
  ids: string[];
  duplicates: ImportResult['duplicates'];
  skipped: ImportResult['skipped'];
}

/** The summary card: the import as it came in, or after Undo, with the names of the rules it kept. */
export type ImportCard =
  | ({ step: 'added' } & Imported)
  | { step: 'undone'; removed: number; kept: string[] };

/** What the card says and offers, worked out from the rules as they are now. */
export interface Summary {
  title: string;
  line?: string;
  /** "api.partner.dev, the Authorization header", at most `LISTED` of them. */
  duplicates: string[];
  /** "old.example.com: its reason", at most `LISTED` of them. */
  skipped: string[];
  /** How many of each aren't listed. */
  moreDuplicates: number;
  moreSkipped: number;
  /** Show them: scroll to the first new rule. */
  show: boolean;
  /** Undo: some new rule still has no token. */
  undo: boolean;
}

/** A long file's duplicates and skips are counted past this many; its sites are on their own rows. */
export const LISTED = 5;

/** "a", "a and b", "a, b and c". */
export const joinNames = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** A rule Undo would remove: the worker's own test. */
const withoutToken = noToken;

const NO_SUMMARY = { duplicates: [], skipped: [], moreDuplicates: 0, moreSkipped: 0 };

export function summaryOf(card: ImportCard, rules: Rule[]): Summary {
  if (card.step === 'undone') return undoneSummary(card.removed, card.kept);
  const lists = {
    duplicates: card.duplicates
      .slice(0, LISTED)
      .map(({ where, header }) => `${where}, the ${header} header`),
    skipped: card.skipped.slice(0, LISTED).map(({ where, reason }) => `${where}: ${reason}`),
    moreDuplicates: Math.max(0, card.duplicates.length - LISTED),
    moreSkipped: Math.max(0, card.skipped.length - LISTED),
  };
  const added = card.ids.length;
  if (added === 0) return { ...nothingAdded(card), show: false, undo: false };

  const ids = new Set(card.ids);
  const ours = rules.filter((rule) => ids.has(rule.id));
  const without = ours.filter(withoutToken);
  const given = ours.filter((rule) => !withoutToken(rule));
  if (given.length === 0) {
    return {
      title: `${rulesCount(added)} added, turned off`,
      line:
        added === 1
          ? 'No token: add yours. Its rule is at the end of the list.'
          : 'No tokens: add yours to each. Their rules are at the end of the list.',
      ...lists,
      show: without.length > 0,
      undo: without.length > 0,
    };
  }
  const names = joinNames(given.map(nameOf));
  const keeps = given.length === 1 ? `${names} keeps its token.` : `${names} keep their tokens.`;
  return {
    title: `${rulesCount(added)} added`,
    ...NO_SUMMARY,
    ...(without.length === 0
      ? { line: added === 1 ? 'It has its token now.' : 'Each has its token now.' }
      : {
          line: `Undo now removes ${
            without.length === 1
              ? 'the one still without a token'
              : `the ${without.length} still without tokens`
          }. ${keeps}`,
        }),
    show: false,
    undo: without.length > 0,
  };
}

/** A file that added nothing: every rule already here, or some skipped. Not an error: the file was read. */
function nothingAdded(card: Imported): Omit<Summary, 'show' | 'undo'> {
  const all = card.duplicates.length;
  if (all === 0 && card.skipped.length === 0) {
    return { title: 'The file has no rules', line: 'Nothing added.', ...NO_SUMMARY };
  }
  if (card.skipped.length === 0) {
    return {
      title:
        all === 1
          ? 'The rule in the file is already here'
          : `All ${all} rules in the file are already here`,
      line: `${all === 1 ? 'It matches' : 'Each matches'} one of yours: the same address and header. Nothing added.`,
      ...NO_SUMMARY,
    };
  }
  return {
    title: 'No rules added',
    duplicates: card.duplicates
      .slice(0, LISTED)
      .map(({ where, header }) => `${where}, the ${header} header`),
    skipped: card.skipped.slice(0, LISTED).map(({ where, reason }) => `${where}: ${reason}`),
    moreDuplicates: Math.max(0, all - LISTED),
    moreSkipped: Math.max(0, card.skipped.length - LISTED),
  };
}

function undoneSummary(removed: number, kept: string[]): Summary {
  const names = joinNames(kept);
  const line =
    kept.length === 0
      ? undefined
      : kept.length === 1
        ? `${names} kept its token, so it stays.`
        : `${names} kept their tokens, so they stay.`;
  return {
    title: removed === 0 ? 'Nothing to undo' : `Import undone: ${rulesCount(removed)} removed`,
    ...(line ? { line } : {}),
    ...NO_SUMMARY,
    show: false,
    undo: false,
  };
}
