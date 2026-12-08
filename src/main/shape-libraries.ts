/**
 * Loads the Room Viewer shape libraries that plans draw their library shapes
 * from, and registers them as the default catalogue for every scene.
 *
 * The bundled set comes first: it is the same `StockShapes.stk`, add-on `.add`
 * catalogues and `UserLib.lib` Room Viewer installed, listed in the starter
 * pack's `room-viewer-libraries.json`. Libraries the user imported into their
 * own equipment library follow and fill in any name the bundled ones lack.
 *
 * This runs synchronously before any plan opens. The libraries are a few
 * hundred kilobytes in all, and a plan opened before they were read would show
 * its rooms without chairs or tables.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

import { loadBuffer } from '../format/index.js';
import { ShapeCatalog, setDefaultShapeCatalog } from '../format/shape-catalog.js';
import { findStarterInventoryDir } from '../inventory/seed.js';
import { INVENTORY_ASSET_DIRECTORY } from '../inventory/store.js';

const LIBRARY_EXTENSIONS = new Set(['.stk', '.add', '.lib']);

interface BundledLibraryList {
  libraries?: Array<{ fileName?: string; hash?: string; extension?: string }>;
}

/** Library files bundled with the app, in the order the manifest lists them. */
export function bundledLibraryFiles(starterDir: string): string[] {
  const assets = join(starterDir, INVENTORY_ASSET_DIRECTORY);
  const out: string[] = [];
  try {
    const list = JSON.parse(
      readFileSync(join(starterDir, 'room-viewer-libraries.json'), 'utf8'),
    ) as BundledLibraryList;
    for (const lib of list.libraries ?? []) {
      if (!lib.hash || !lib.extension || !/^[0-9a-f]{16,}$/i.test(lib.hash)) continue;
      const path = join(assets, `${lib.hash}${lib.extension}`);
      if (existsSync(path)) out.push(path);
    }
  } catch {
    // No manifest: fall back to whatever libraries the asset folder holds.
  }
  return out.length ? out : libraryFilesIn(assets);
}

function libraryFilesIn(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((name) => LIBRARY_EXTENSIONS.has(extname(name).toLowerCase()))
      .sort()
      .map((name) => join(dir, name));
  } catch {
    return [];
  }
}

/** Builds a catalogue from library files, skipping any that fail to read. */
export function catalogFromFiles(files: string[]): ShapeCatalog {
  const catalog = new ShapeCatalog();
  for (const file of files) {
    try {
      catalog.addLibrary(loadBuffer(readFileSync(file), file).document, file);
    } catch {
      // One unreadable library must not cost the others.
    }
  }
  return catalog;
}

export function installShapeCatalog(roots: {
  resourcesPath?: string;
  appPath?: string;
  userDataDir?: string;
}): ShapeCatalog {
  const files: string[] = [];
  const starterDir = findStarterInventoryDir(roots);
  if (starterDir) files.push(...bundledLibraryFiles(starterDir));
  if (roots.userDataDir) files.push(...libraryFilesIn(join(roots.userDataDir, INVENTORY_ASSET_DIRECTORY)));
  const catalog = catalogFromFiles(files);
  setDefaultShapeCatalog(catalog);
  return catalog;
}
