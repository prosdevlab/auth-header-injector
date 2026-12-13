/// <reference types="node" />
// Node's types for this test only: it reads the README, which the extension itself never does.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HOW_RULES_MATCH_URL, PanelFooter } from './PanelFooter';

describe('PanelFooter', () => {
  const html = renderToStaticMarkup(<PanelFooter />);

  it('says when headers go and where tokens stay', () => {
    expect(html).toContain('Headers go on requests a page makes, not when you open a page.');
    expect(html).toContain('Tokens stay on this computer.');
  });

  it('links to how rules match, in a new tab, without a referrer', () => {
    expect(HOW_RULES_MATCH_URL).toMatch(/^https:\/\//);
    expect(html).toContain(`href="${HOW_RULES_MATCH_URL}"`);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noreferrer"');
    expect(html).toContain('How rules match');
  });

  it("links to a heading the README has, by GitHub's anchor for it", () => {
    const readme = readFileSync(join(import.meta.dirname, '../../../README.md'), 'utf8');
    const anchors = [...readme.matchAll(/^#+ (.+)$/gm)].map((m) =>
      (m[1] as string)
        .toLowerCase()
        .replace(/[^\w\- ]/g, '')
        .replace(/ /g, '-'),
    );
    expect(anchors).toContain(new URL(HOW_RULES_MATCH_URL).hash.slice(1));
  });
});
