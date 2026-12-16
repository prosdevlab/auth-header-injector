/// <reference types="node" />
// Node's types for this test only: it reads the project's files, which the extension itself never does.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'src/manifest.json'), 'utf8')) as {
  permissions: string[];
  host_permissions: string[];
  minimum_chrome_version?: string;
};

// A new permission needs Chrome Web Store review and can disable the extension for current users until
// they accept it (AGENTS.md): changing this list is a decision, not a side effect.
it('asks for exactly these permissions', () => {
  expect([...manifest.permissions].sort()).toEqual([
    'declarativeNetRequest',
    'declarativeNetRequestFeedback',
    'sidePanel',
    'storage',
    'tabs',
  ]);
  expect(manifest.host_permissions).toEqual(['<all_urls>']);
});

// 158: close to current Chrome, while few people use an older one, so the extension can use what Chrome
// offers now (116 was enough for the side panel's open()). An older Chrome isn't offered the update and
// keeps the version it has.
it('needs Chrome 158 or later', () => {
  expect(manifest.minimum_chrome_version).toBe('158');
});

it('watches no requests: no webRequest anywhere in the source', () => {
  const sources = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(ts|tsx|json)$/.test(name) && !name.endsWith('manifest.test.ts'))
    .filter((name) => readFileSync(join(ROOT, 'src', name), 'utf8').includes('webRequest'));
  expect(sources).toEqual([]);
});
