// The sizes the Chrome Web Store asks for, for each image in store/.

/** A screenshot: 1280×800, full bleed with square corners. */
export const SCREENSHOT = { width: 1280, height: 800 } as const;

/** Every image in store/, by file name, with its size. */
export const STORE_IMAGES: Record<string, { width: number; height: number }> = {
  'icon-128.png': { width: 128, height: 128 },
  'promo-tile.png': { width: 440, height: 280 },
  '1-this-page-light.png': SCREENSHOT,
  '2-rule-sheet-light.png': SCREENSHOT,
  '3-off-dark.png': SCREENSHOT,
  '4-first-run-dark.png': SCREENSHOT,
};

/** A PNG's width and height, from its IHDR chunk. */
export function pngSize(png: Uint8Array): { width: number; height: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.byteLength < 24 || signature.some((byte, i) => png[i] !== byte)) {
    throw new Error('Not a PNG');
  }
  return { width: view.getUint32(16), height: view.getUint32(20) };
}
