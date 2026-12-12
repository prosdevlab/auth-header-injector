/// <reference types="node" />
// Node's types for this test only: it reads the project's files, which the extension itself never does.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');

/** The UI's source files, tests left out, by their path from the project root. */
const SOURCES = ['src/panel', 'src/components', 'src/shared'].flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .map((name) => join(dir, name)),
);

/** Biome refuses importing an effect by name; this also catches `React.useEffect`. */
it('uses no React effect anywhere in the UI', () => {
  const effect = /\buse(?:Layout|Insertion)?Effect\b/;
  const using = SOURCES.filter((path) => effect.test(readFileSync(join(ROOT, path), 'utf8')));
  expect(using).toEqual([]);
});
