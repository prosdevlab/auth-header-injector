/// <reference types="node" />
// Where the project's links go: the panel's, the README's, and the old docs site's redirects.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: plain JavaScript, served as it is by GitHub Pages
import { MOVED, newAddressOf, SITE } from '../docs/redirects.js';
import { FILTERS_URL, HOW_RULES_MATCH_URL } from '../src/panel/links';

const ROOT = join(import.meta.dirname, '..');
const README = readFileSync(join(ROOT, 'README.md'), 'utf8');
const REPO = 'https://github.com/prosdevlab/auth-header-injector';

/** The site's set-up page's sections, by id (auth-hi-site, src/pages/set-up.astro). */
const SET_UP_SECTIONS = ['pin', 'add', 'covers', 'kinds', 'check', 'off', 'delete'];

/** Every page the docs site had, by its path under the site, before it was retired. */
const OLD_PAGES = [
  '',
  'getting-started',
  'guide/auth-schemes',
  'guide/examples',
  'guide/patterns',
  'guide/troubleshooting',
  'privacy',
  'support',
];

/** The README's headings, as GitHub's anchors for them. */
const anchors = [...README.matchAll(/^#+ (.+)$/gm)].map((m) =>
  (m[1] as string)
    .toLowerCase()
    .replace(/[^\w\- ]/g, '')
    .replace(/ /g, '-'),
);

/** Whether an address the project links to points at something that exists, as far as can be told here. */
function resolves(address: string): boolean {
  const url = new URL(address);
  const fragment = url.hash.slice(1);
  if (address.startsWith(`${SITE}/set-up`)) return !fragment || SET_UP_SECTIONS.includes(fragment);
  if (address.startsWith(REPO)) return !fragment || anchors.includes(fragment);
  return true;
}

describe('the panel’s links', () => {
  it('"How rules match" goes to the site’s section on what a rule covers', () => {
    expect(HOW_RULES_MATCH_URL).toBe(`${SITE}/set-up#covers`);
    expect(resolves(HOW_RULES_MATCH_URL)).toBe(true);
  });

  it('"See how filters are written" goes to a section the README has', () => {
    expect(new URL(FILTERS_URL).hash).toBe('#advanced-write-the-filter-yourself');
    expect(resolves(FILTERS_URL)).toBe(true);
  });
});

describe('the README’s links', () => {
  const links = [...README.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1] as string);

  it('to a section name a heading it has', () => {
    const inPage = links.filter((link) => link.startsWith('#'));
    expect(inPage.length).toBeGreaterThan(0);
    for (const link of inPage) expect(anchors).toContain(link.slice(1));
  });

  it('to a file name one the repository has', () => {
    const files = links.filter((link) => !/^(#|https?:|mailto:)/.test(link));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(existsSync(join(ROOT, file))).toBe(true);
  });
});

describe('the old docs site', () => {
  it.each(OLD_PAGES)('sends /%s to a page that exists', (page) => {
    expect(Object.keys(MOVED)).toContain(page);
    const address = newAddressOf(`/auth-header-injector/${page}`);
    expect(address).toBe(MOVED[page]);
    expect(resolves(address)).toBe(true);
  });

  it('finds a page however its address is written', () => {
    for (const path of [
      '/auth-header-injector/guide/patterns',
      '/auth-header-injector/guide/patterns/',
      '/auth-header-injector/guide/patterns.html',
    ]) {
      expect(newAddressOf(path)).toBe(`${SITE}/set-up#covers`);
    }
    for (const path of [
      '/auth-header-injector',
      '/auth-header-injector/',
      '/auth-header-injector/index.html',
    ]) {
      expect(newAddressOf(path)).toBe(SITE);
    }
  });

  it('sends any other address to the site’s home page', () => {
    expect(newAddressOf('/auth-header-injector/guide/nothing-here')).toBe(SITE);
  });

  it('serves a redirect page for the home page, the privacy policy and every other address', () => {
    const page = (file: string) => readFileSync(join(ROOT, 'docs', file), 'utf8');
    expect(page('index.html')).toContain(`url=${SITE}"`);
    expect(page('privacy.html')).toContain(`url=${SITE}/privacy"`);
    expect(page('404.html')).toContain('newAddressOf(location.pathname)');
  });
});
