// The sizes the Chrome Web Store asks for, for each image in store/.

/** A screenshot: 1280×800, full bleed with square corners. */
export const SCREENSHOT = { width: 1280, height: 800 } as const;

interface Image {
  width: number;
  height: number;
  /** Whether it has an alpha channel. The store takes promo tiles and screenshots without one. */
  alpha: boolean;
}

const screenshot: Image = { ...SCREENSHOT, alpha: false };

/** Every image in store/, by file name, as the store asks for it. */
export const STORE_IMAGES: Record<string, Image> = {
  // The icon's padding is transparent, as the store asks.
  'icon-128.png': { width: 128, height: 128, alpha: true },
  'promo-tile.png': { width: 440, height: 280, alpha: false },
  '1-rule-sheet-light.png': screenshot,
  '2-this-page-light.png': screenshot,
  '3-first-run-dark.png': screenshot,
  '4-off-dark.png': screenshot,
  '5-export-light.png': screenshot,
};

/** PNG colour types with an alpha channel: grey with alpha, and RGBA. */
const WITH_ALPHA = new Set([4, 6]);

/** A PNG's width, height and whether it has an alpha channel, from its IHDR chunk. */
export function pngInfo(png: Uint8Array): Image {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.byteLength < 26 || signature.some((byte, i) => png[i] !== byte)) {
    throw new Error('Not a PNG');
  }
  return {
    width: view.getUint32(16),
    height: view.getUint32(20),
    alpha: WITH_ALPHA.has(png[25] as number),
  };
}
