/// <reference types="node" />
// Node's types for this test only: it reads the icon files the build ships.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { TILES } from './toolbar';

const ROOT = join(import.meta.dirname, '../..');
const icon = (file: string) => sharp(join(ROOT, 'src/icons', file.replace(/^\//, '')));
const manifest = JSON.parse(readFileSync(join(ROOT, 'src/manifest.json'), 'utf8'));

describe('the icons scripts/make-icons.mjs draws', () => {
  const sized = [
    ...Object.entries(manifest.icons as Record<string, string>),
    ...Object.entries(manifest.action.default_icon as Record<string, string>),
    ...Object.entries(TILES.on),
    ...Object.entries(TILES.off),
  ];

  it.each(sized)('%spx: %s is that size', async (size, file) => {
    const { width, height } = await icon(file).metadata();
    expect([width, height]).toEqual([Number(size), Number(size)]);
  });

  it('has a 128px store icon of 96px artwork inside 16px of transparent padding', async () => {
    const { data, info } = await icon('icon-128.png')
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const alpha = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
    for (let i = 0; i < 128; i++) {
      for (const edge of [0, 15, 112, 127]) {
        expect(alpha(i, edge), `row ${edge}, column ${i}`).toBe(0);
        expect(alpha(edge, i), `column ${edge}, row ${i}`).toBe(0);
      }
    }
    expect(alpha(64, 17)).toBe(255); // the tile starts at 16
    expect(alpha(17, 64)).toBe(255);
  });

  it('draws the toolbar tiles full-bleed', async () => {
    for (const file of [TILES.on[48], TILES.off[48]]) {
      const { data, info } = await icon(file)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect(data[(24 * info.width + 0) * info.channels + 3]).toBe(255); // middle of the left edge
    }
  });
});
