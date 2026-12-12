// Draws Auth HI!'s icons into src/icons: Material's key on a tile, blue when on and grey when off.
//
//   node scripts/make-icons.mjs
//
// - icon-{16,32,48}.png and icon-off-{16,32,48}.png: the toolbar tile, full-bleed, which the worker
//   switches with chrome.action.setIcon. The colours hold at least 3:1 on Chrome's toolbars, light, dark and
//   themed.
// - icon-128.png: the store and extensions-page icon, 96px of artwork inside 16px of transparent padding, as
//   the Chrome Web Store asks.
//
// The key glyphs come from src/components/ui/icon-paths.ts, the panel's own Material Symbols.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'src/icons');

const ON = '#4C8DF6';
const OFF = '#8E918F';

const paths = readFileSync(join(ROOT, 'src/components/ui/icon-paths.ts'), 'utf8');
const glyph = (name) => {
  const match = new RegExp(`\\b${name}:\\s*'([^']+)'`).exec(paths);
  if (!match) throw new Error(`No symbol ${name} in icon-paths.ts`);
  return match[1];
};

/** A Material Symbol (960-unit box, viewBox 0 -960 960 960) at (x, y), `size` units wide, in white. */
const symbol = (name, x, y, size) =>
  `<g transform="translate(${x} ${y}) scale(${size / 960}) translate(0 960)"><path d="${glyph(name)}" fill="#FFFFFF"/></g>`;

/** The tile, drawn in a 128-unit box. */
function svg(px, on, { store = false } = {}) {
  const fill = on ? ON : OFF;
  const name = on ? 'key' : 'key_off';
  const art = store
    ? `<rect x="16" y="16" width="96" height="96" rx="24" fill="${fill}"/>${symbol(name, 28, 28, 72)}`
    : `<rect width="128" height="128" rx="28" fill="${fill}"/>${symbol(name, 16, 16, 96)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 128 128">${art}</svg>`;
}

const outputs = [
  ...[16, 32, 48].flatMap((px) => [
    [`icon-${px}.png`, svg(px, true)],
    [`icon-off-${px}.png`, svg(px, false)],
  ]),
  ['icon-128.png', svg(128, true, { store: true })],
];

for (const [file, source] of outputs) {
  await sharp(Buffer.from(source)).png().toFile(join(OUT, file));
  console.log(`wrote src/icons/${file}`);
}
