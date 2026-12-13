/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pngSize, STORE_IMAGES } from './sizes';

const STORE = join(import.meta.dirname, '../../store');

describe('store images', () => {
  it('are exactly the images the listing uses', () => {
    expect(readdirSync(STORE).sort()).toEqual(Object.keys(STORE_IMAGES).sort());
  });

  it.each(Object.entries(STORE_IMAGES))('%s has the size the store asks for', (file, size) => {
    expect(pngSize(readFileSync(join(STORE, file)))).toEqual(size);
  });
});

describe('pngSize', () => {
  it('reads the width and height from the header', () => {
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    new DataView(png.buffer).setUint32(16, 1280);
    new DataView(png.buffer).setUint32(20, 800);
    expect(pngSize(png)).toEqual({ width: 1280, height: 800 });
  });

  it('refuses a file that is not a PNG', () => {
    expect(() => pngSize(new Uint8Array(24))).toThrow('Not a PNG');
  });
});
