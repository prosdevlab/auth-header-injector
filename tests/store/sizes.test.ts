/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pngInfo, STORE_IMAGES } from './sizes';

const STORE = join(import.meta.dirname, '../../store');

describe('store images', () => {
  it('are exactly the images the listing uses', () => {
    // Finder's .DS_Store and the like aren't images.
    expect(
      readdirSync(STORE)
        .filter((name) => !name.startsWith('.'))
        .sort(),
    ).toEqual(Object.keys(STORE_IMAGES).sort());
  });

  it.each(Object.entries(STORE_IMAGES))(
    '%s has the size and alpha the store asks for',
    (file, image) => {
      expect(pngInfo(readFileSync(join(STORE, file)))).toEqual(image);
    },
  );
});

describe('pngInfo', () => {
  /** A PNG's signature and IHDR fields: 1280×800, 8 bits, colour type `type`. */
  const header = (type: number) => {
    const png = new Uint8Array(26);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    new DataView(png.buffer).setUint32(16, 1280);
    new DataView(png.buffer).setUint32(20, 800);
    png.set([8, type], 24);
    return png;
  };

  it('reads the width, the height and whether there is alpha from the header', () => {
    expect(pngInfo(header(2))).toEqual({ width: 1280, height: 800, alpha: false });
    expect(pngInfo(header(6))).toEqual({ width: 1280, height: 800, alpha: true });
  });

  it('refuses a file that is not a PNG', () => {
    expect(() => pngInfo(new Uint8Array(26))).toThrow('Not a PNG');
  });
});
