/// <reference types="node" />
// Node's types for this test only: it reads the project's files, which the extension itself never does.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../../..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

/** The panel's source files, by their path from the project root. */
const SOURCES = ['src/panel', 'src/components', 'src/shared'].flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(ts|tsx|css)$/.test(name))
    .map((name) => join(dir, name)),
);

/** `--md-name: value` declarations in a block of CSS. */
function roles(css: string): Map<string, string> {
  return new Map(
    [...css.matchAll(/--md-([a-z-]+):\s*([^;]+);/g)].map((m) => [m[1] as string, m[2] as string]),
  );
}

const tokens = read('src/shared/styles/tokens.css');
const darkAt = tokens.indexOf('@media (prefers-color-scheme: dark)');
const light = roles(tokens.slice(0, darkAt));
const dark = roles(tokens.slice(darkAt));

describe('tokens.css', () => {
  it('gives every colour role a light and a dark value, each a hex colour', () => {
    expect(light.size).toBeGreaterThan(20);
    expect([...dark.keys()].sort()).toEqual([...light.keys()].sort());
    for (const value of [...light.values(), ...dark.values()]) {
      expect(value).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('has every role the Tailwind config names', () => {
    const named = [...read('tailwind.config.ts').matchAll(/'([a-z]+(?:-[a-z]+)*)'/g)]
      .map((m) => m[1] as string)
      .filter(
        (name) =>
          light.has(name) || /^(on-|surface|outline|primary|error|success|warning)/.test(name),
      );
    for (const name of named) expect(light.has(name), name).toBe(true);
  });
});

// A colour anywhere else would skip the dark theme, or drift from Chrome's palette.
describe('colours outside tokens.css', () => {
  const LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
  const PALETTE =
    /\b(?:bg|text|border|ring|fill|stroke|from|via|to|outline|shadow|divide|decoration)-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/;

  const checked = SOURCES.filter(
    (path) => !path.endsWith('tokens.css') && !path.endsWith('.test.ts'),
  );

  it.each(checked)('%s has none', (path) => {
    const lines = read(path)
      .split('\n')
      .map((line, i) => [i + 1, line] as const)
      .filter(([, line]) => LITERAL.test(line) || PALETTE.test(line));
    expect(lines.map(([n, line]) => `${n}: ${line.trim()}`)).toEqual([]);
  });
});
