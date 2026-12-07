/**
 * The equipment library a brand-new install starts with.
 *
 * Without this, the first launch opens an empty inventory and an empty palette
 * — nothing to place until someone imports a plan or traces icons by hand. The
 * shared catalog already describes a full starter set of shapes, so a fresh
 * install copies that set into the private inventory once, the first time the
 * inventory file is absent. Later launches leave the user's library alone.
 */

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { readFile } from 'node:fs/promises';

import { normaliseName, type Inventory } from './model.js';
import { importInventoryPack } from './share.js';
import { LIBRARY_MAP_REASON_PREFIX, MODERN_GEAR_MAP_REASON } from './library-pack.js';
import { atomicWriteJson } from '../main/storage.js';

export const STARTER_INVENTORY_DIRNAME = 'starter-inventory';

export interface StarterSeedResult {
  ok: boolean;
  seeded: boolean;
  items: number;
  reason?: string;
}

/**
 * Folders that may hold the bundled starter pack.
 *
 * Packaged builds put it under `process.resourcesPath` via electron-builder
 * `extraResources`. Development builds keep it in the repo under `resources/`.
 */
export function starterInventoryCandidates(roots: {
  resourcesPath?: string;
  appPath?: string;
}): string[] {
  const out: string[] = [];
  if (roots.resourcesPath) out.push(join(roots.resourcesPath, STARTER_INVENTORY_DIRNAME));
  if (roots.appPath) {
    out.push(join(roots.appPath, 'resources', STARTER_INVENTORY_DIRNAME));
    out.push(join(roots.appPath, '..', 'resources', STARTER_INVENTORY_DIRNAME));
  }
  return out;
}

export function findStarterInventoryDir(roots: {
  resourcesPath?: string;
  appPath?: string;
}): string | null {
  for (const dir of starterInventoryCandidates(roots)) {
    if (existsSync(join(dir, 'inventory.json'))) return dir;
  }
  return null;
}

/**
 * Imports the bundled starter pack into an unused inventory.
 *
 * "Unused" means no items and no import history. A missing file qualifies, and
 * so does an empty `inventory.json` left by an earlier build that never seeded.
 * Once the user has imported anything (or kept the starter and later deleted
 * rows), the import ledger is non-empty and this leaves their library alone.
 */
export async function seedStarterInventory(options: {
  inventoryFile: string;
  inventory: Inventory;
  resourcesPath?: string;
  appPath?: string;
}): Promise<StarterSeedResult> {
  const unused =
    options.inventory.items.length === 0 && (options.inventory.imports?.length ?? 0) === 0;
  if (!unused) {
    return { ok: true, seeded: false, items: options.inventory.items.length };
  }

  const starterDir = findStarterInventoryDir({
    resourcesPath: options.resourcesPath,
    appPath: options.appPath,
  });
  if (!starterDir) {
    return {
      ok: false,
      seeded: false,
      items: 0,
      reason: 'the starter equipment pack is not bundled with this build',
    };
  }

  const imported = await importInventoryPack(starterDir, options.inventoryFile, options.inventory);
  if (!imported.ok) {
    return { ok: false, seeded: false, items: 0, reason: imported.reason };
  }

  return { ok: true, seeded: true, items: imported.items };
}

/** Remembers which bundled Room Viewer libraries an install has been offered. */
export const STARTER_LIBRARIES_MARKER = 'starter-libraries.json';

/**
 * Adds the bundled Room Viewer library shapes and modern gear to an inventory
 * that was seeded before they were bundled.
 *
 * First launch gets them through `seedStarterInventory`. An install that
 * already has an inventory gets only the library shapes whose names it does
 * not have yet, so nothing the user has edited is touched. Each library is
 * offered once, by content hash: a shape the user deletes afterwards stays
 * deleted, and a later build that bundles a changed library offers that one.
 * Modern gear items are offered once each, by id.
 */
export async function topUpStarterLibraries(options: {
  inventoryFile: string;
  inventory: Inventory;
  resourcesPath?: string;
  appPath?: string;
}): Promise<{ added: number }> {
  const starterDir = findStarterInventoryDir({ resourcesPath: options.resourcesPath, appPath: options.appPath });
  if (!starterDir) return { added: 0 };

  let pack: { items?: Array<{ id?: string; mapReason?: string; symbolAsset?: { hash?: string } }> };
  try {
    pack = JSON.parse(await readFile(join(starterDir, 'inventory.json'), 'utf8'));
  } catch {
    return { added: 0 };
  }
  // Offer keys: a library by its content hash, a modern gear item by its id.
  const keyOf = (item: { id?: string; mapReason?: string; symbolAsset?: { hash?: string } }): string | null => {
    if (item.mapReason?.startsWith(LIBRARY_MAP_REASON_PREFIX) && item.symbolAsset?.hash) return item.symbolAsset.hash;
    if (item.mapReason === MODERN_GEAR_MAP_REASON && item.id) return `gear:${item.id}`;
    return null;
  };
  const bundled = new Set((pack.items ?? []).map(keyOf).filter((key): key is string => !!key));
  if (bundled.size === 0) return { added: 0 };

  const markerPath = join(dirname(options.inventoryFile), STARTER_LIBRARIES_MARKER);
  let offered: string[] = [];
  try {
    const marker = JSON.parse(await readFile(markerPath, 'utf8')) as { offered?: unknown };
    if (Array.isArray(marker.offered)) offered = marker.offered.filter((h): h is string => typeof h === 'string');
  } catch {
    // No marker yet: nothing offered.
  }
  const fresh = [...bundled].filter((hash) => !offered.includes(hash));
  if (fresh.length === 0) return { added: 0 };

  const have = new Set(options.inventory.items.map((item) => normaliseName(item.name)));
  const imported = await importInventoryPack(starterDir, options.inventoryFile, options.inventory, {
    filter: (item) => {
      const key = keyOf(item);
      return !!key && fresh.includes(key) && !have.has(normaliseName(item.name));
    },
    label: 'Bundled Room Viewer shapes and modern gear',
  });

  // Recorded even when every name was already present, so this runs once.
  await atomicWriteJson(markerPath, { offered: [...new Set([...offered, ...fresh])] });
  return { added: imported.ok ? imported.added : 0 };
}
