/**
 * Giving outline-less inventory rows a real shape, without being asked.
 *
 * A row with no outline places as nothing (or a bare box), and the old answer
 * was a "Merge starter shapes" button whose effect nobody could predict. Most
 * of those rows can be fixed with no judgement at all:
 *
 *   1. The bundled starter pack (Room Viewer's own libraries plus modern gear)
 *      has a row of the same name with real geometry: take that geometry.
 *   2. The name says what the thing is (projector, 8' x 30" table, riser) and
 *      the library holds a drawn shape of that kind: borrow it, marked as an
 *      automatic match so the editor shows which shape was used and why.
 *
 * Rows that are cable, cases or consumables are never drawn on a plan, so they
 * are not "missing" anything and are not counted as such (see `isListOnly`).
 *
 * Nothing here adds or deletes rows, and a shape the user chose by hand is
 * never replaced.
 */

import { existsSync } from 'node:fs';
import { join, basename } from 'node:path';

import { classify, isListOnly } from './classify.js';

export { isListOnly };
import { chooseSymbol } from './match.js';
import { normaliseName, type Inventory, type InventoryItem } from './model.js';
import { INVENTORY_ASSET_DIRECTORY, manageInventorySymbols } from './store.js';
import { MODERN_GEAR_MAP_REASON } from './library-pack.js';

/** True when the row carries geometry placement can use. */
export function hasLiveOutline(item: InventoryItem): boolean {
  if (item.tracedIcon?.paths?.length) return true;
  return !!(item.symbolPath && existsSync(item.symbolPath));
}

/** Loose key: punctuation and spacing differences don't make a different shape. */
export function looseName(name: string): string {
  return normaliseName(name)
    .replace(/[″]/g, '"')
    .replace(/[′]/g, "'")
    .replace(/\s*([x'"/\-–(),])\s*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface OutlineRepairSummary {
  /** Took the starter pack's geometry for a row of the same name. */
  fromStarter: number;
  /** Borrowed a drawn shape of the same kind (automatic match). */
  matched: number;
  /** Bundled gear drawings brought up to the current build's drawing. */
  refreshed: number;
  /** Sizes filled in from the shape now used. */
  sized: number;
  /** Plan rows still without an outline, cable etc. excluded. */
  stillMissing: string[];
  /** Pull-sheet-only rows (cable, cases, consumables). */
  listOnly: number;
}

function sizeOf(item: InventoryItem): boolean {
  return !!(item.width && item.height);
}

/**
 * Fills in outlines for every plan row that lacks one.
 *
 * `starter` is the bundled starter pack with its asset folder, or null when the
 * build has none. Mutates `inventory`; the caller persists it.
 */
export async function repairMissingOutlines(options: {
  inventoryFile: string;
  inventory: Inventory;
  starter: { dir: string; inventory: Inventory } | null;
}): Promise<OutlineRepairSummary> {
  const { inventory, starter } = options;
  const summary: OutlineRepairSummary = { fromStarter: 0, matched: 0, refreshed: 0, sized: 0, stillMissing: [], listOnly: 0 };

  const needs = (item: InventoryItem): boolean =>
    (item.view ?? classify(item.name).view) === 'plan' && !hasLiveOutline(item);

  // 0. Bundled gear drawings improve between builds. A row still marked as
  // bundled gear was never re-traced by the user (tracing changes the reason),
  // so it takes the current drawing.
  if (starter) {
    const bundled = new Map<string, InventoryItem>();
    for (const item of starter.inventory.items) {
      if (item.mapReason === MODERN_GEAR_MAP_REASON && item.tracedIcon?.paths?.length) bundled.set(looseName(item.name), item);
    }
    for (const item of inventory.items) {
      if (item.mapReason !== MODERN_GEAR_MAP_REASON || !item.tracedIcon) continue;
      const source = bundled.get(looseName(item.name));
      if (!source?.tracedIcon) continue;
      if (JSON.stringify(source.tracedIcon) === JSON.stringify(item.tracedIcon)) continue;
      item.tracedIcon = structuredClone(source.tracedIcon);
      if (item.sizeSource !== 'user' && source.width && source.height) {
        item.width = source.width;
        item.height = source.height;
      }
      summary.refreshed++;
    }
  }

  // 1. Same name in the starter pack.
  if (starter) {
    const byName = new Map<string, InventoryItem>();
    for (const item of starter.inventory.items) {
      const key = looseName(item.name);
      if (!byName.has(key)) byName.set(key, item);
    }
    const assetRoot = join(starter.dir, INVENTORY_ASSET_DIRECTORY);
    let touched = false;
    for (const item of inventory.items) {
      if (!needs(item)) continue;
      const source = byName.get(looseName(item.name)) ?? byName.get(looseName(item.symbolName ?? ''));
      if (!source) continue;
      const bundled = source.symbolAsset ? join(assetRoot, basename(source.symbolAsset.relativePath)) : null;
      const hasBundled = !!(bundled && existsSync(bundled));
      if (!hasBundled && !source.tracedIcon?.paths?.length) continue;
      if (hasBundled) {
        // manageInventorySymbols copies it into this install's own store.
        item.symbolPath = bundled!;
        delete item.symbolAsset;
        item.symbolName = source.symbolName ?? source.name;
        touched = true;
      }
      if (source.tracedIcon?.paths?.length && !item.tracedIcon?.paths?.length) {
        item.tracedIcon = structuredClone(source.tracedIcon);
      }
      // The starter's own rows are marked as hand-mapped so a harvest never
      // redirects them; a row that takes their geometry keeps that guard.
      if (source.mappedBy === 'user') item.mappedBy = 'user';
      else delete item.mappedBy;
      item.mapReason = source.mapReason ?? 'Same-named shape in the bundled Room Viewer libraries';
      if (!sizeOf(item) && source.width && source.height) {
        item.width = source.width;
        item.height = source.height;
        item.sizeSource = 'symbol';
        summary.sized++;
      }
      if (!item.view && source.view) item.view = source.view;
      summary.fromStarter++;
    }
    if (touched) await manageInventorySymbols(options.inventoryFile, inventory);
  }

  // 2. A drawn shape of the same kind. Candidates are fixed for the run so the
  // order rows sit in can't change what any of them maps to.
  // The shop's own drawn shapes first, then the starter pack's (by bundled
  // path), so a library that never had a projector still finds one.
  const own = inventory.items.filter(
    (i) => i.symbolPath && existsSync(i.symbolPath) && i.width && i.height && i.mappedBy !== 'auto',
  );
  const ownNames = new Set(own.map((i) => looseName(i.name)));
  const bundledCandidates: InventoryItem[] = [];
  if (starter) {
    const assetRoot = join(starter.dir, INVENTORY_ASSET_DIRECTORY);
    for (const item of starter.inventory.items) {
      if (!item.symbolAsset || !item.width || !item.height || item.mappedBy === 'auto') continue;
      if (ownNames.has(looseName(item.name))) continue;
      const bundled = join(assetRoot, basename(item.symbolAsset.relativePath));
      if (!existsSync(bundled)) continue;
      bundledCandidates.push({ ...item, symbolPath: bundled, symbolAsset: undefined });
    }
  }
  // Only top-down drawings: a side view of a lift is not what a plan shows.
  const candidates = [...own, ...bundledCandidates].filter(
    // Room Viewer sometimes puts the view mid-name: "Fastfold 6' x 8' (SV) with back leg".
    (c) => (c.view ?? classify(c.name).view) === 'plan' && !/\((FV|SV|RV|R)\b/i.test(c.name),
  );
  let borrowedBundled = false;
  const byPath = new Map<string, InventoryItem>();
  for (const c of candidates) byPath.set(`${c.symbolPath}\u0000${c.symbolName ?? c.name}`, c);
  for (const item of inventory.items) {
    // Never guess over a shape the user chose by hand.
    if (!needs(item) || item.mappedBy === 'user') continue;
    if (isListOnly(item)) continue;
    const choice = chooseSymbol(inventory, item.name, candidates);
    if (!choice) continue;
    item.symbolPath = choice.symbolPath;
    item.symbolName = choice.symbolName;
    item.mappedBy = 'auto';
    item.mapReason = choice.reason;
    const pick = byPath.get(`${choice.symbolPath}\u0000${choice.symbolName}`);
    // Share the shop shape's managed copy; a bundled one is copied in below.
    if (pick?.symbolAsset) item.symbolAsset = structuredClone(pick.symbolAsset);
    else delete item.symbolAsset;
    if (!sizeOf(item)) {
      const parsed = classify(item.name);
      const width = parsed.width ?? pick?.width;
      const height = parsed.height ?? pick?.height;
      if (width && height) {
        item.width = width;
        item.height = height;
        item.sizeSource = parsed.width ? 'parsed' : 'symbol';
        summary.sized++;
      }
    }
    if (pick && bundledCandidates.includes(pick)) borrowedBundled = true;
    summary.matched++;
  }
  if (borrowedBundled) await manageInventorySymbols(options.inventoryFile, inventory);

  for (const item of inventory.items) {
    if ((item.view ?? classify(item.name).view) !== 'plan') continue;
    if (hasLiveOutline(item)) continue;
    if (isListOnly(item)) summary.listOnly++;
    else summary.stillMissing.push(item.name);
  }
  return summary;
}
