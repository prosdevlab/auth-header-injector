/**
 * The toolbar tile says whether Auth HI! is on: blue when on, grey when off.
 *
 * Chrome forgets an icon set with action.setIcon when the browser restarts, so the worker sets it at every
 * start, then again whenever the switch changes in storage, whatever changed it (the panel, or the copy
 * from 0.1.x). Takes the Chrome APIs it uses as arguments.
 */

import { STORAGE_KEYS_V2 } from '../shared/types';
import { getEnabled, type StorageArea } from './storage';

/** The part of chrome.action this module uses. */
export interface ActionApi {
  setIcon(details: { path: Record<string, string> }): Promise<void>;
}

/** The part of chrome.storage.onChanged this module uses. */
export interface StorageChanges {
  addListener(
    listener: (changes: Record<string, { newValue?: unknown }>, area: string) => void,
  ): void;
}

/** The tile for each state, by size: drawn by scripts/make-icons.mjs. */
export const TILES = {
  on: { 16: '/icon-16.png', 32: '/icon-32.png', 48: '/icon-48.png' },
  off: { 16: '/icon-off-16.png', 32: '/icon-off-32.png', 48: '/icon-off-48.png' },
} as const;

/** Shows the tile for `on`. */
export function showTile(action: ActionApi, on: boolean): Promise<void> {
  return action.setIcon({ path: { ...(on ? TILES.on : TILES.off) } });
}

/**
 * Sets the tile from the stored switch now, and again on each change to it. A failure is logged, not
 * thrown: the tile is a hint, and the next change sets it again.
 */
export async function keepTileInStep(
  action: ActionApi,
  local: StorageArea,
  onChanged: StorageChanges,
): Promise<void> {
  const show = (on: boolean) =>
    showTile(action, on).catch((error) =>
      console.error('[Auth Header Injector] Setting the toolbar icon failed:', error),
    );
  // Listening before reading, so no change is missed; a change that lands first wins over the read.
  let changed = false;
  onChanged.addListener((changes, area) => {
    const change = area === 'local' ? changes[STORAGE_KEYS_V2.ENABLED] : undefined;
    if (!change) return;
    changed = true;
    void show(change.newValue !== false);
  });
  const on = await getEnabled(local);
  if (!changed) await show(on);
}
