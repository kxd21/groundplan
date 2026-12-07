/**
 * Room Viewer shape libraries as inventory items.
 *
 * Every entry in an `.add`, `.stk`, `.lib` or single-shape `.se4` becomes one
 * placeable item, named exactly as Room Viewer names it, sized from the
 * definition's own bounds, and pointing at the library file so placement goes
 * through `placeFromLibrary` and keeps Room Viewer's own class (`RVChair`,
 * `RVScreen`, …). No `tracedIcon` is stored: the palette previews the
 * definition itself (`libraryThumbnail`), and 800-odd outlines would bloat an
 * inventory file that is rewritten on every change.
 */

import { createHash } from 'node:crypto';

import type { RVDocument } from '../format/rv.js';
import { isLibrary, readLibrary } from '../format/library.js';
import { classify } from './classify.js';
import { normaliseName, type InventoryItem } from './model.js';
import { INVENTORY_ASSET_DIRECTORY } from './store.js';

/** Marks an item as coming from a bundled or imported Room Viewer library. */
export const LIBRARY_MAP_REASON_PREFIX = 'Room Viewer library ';

/** Marks bundled current-production gear drawn from published dimensions. */
export const MODERN_GEAR_MAP_REASON = 'Groundplan modern gear';

/** Department per library, with the classifier's category refining it. */
export const DEPARTMENT_BY_FILE: Record<string, string> = {
  'av.add': 'AV',
  'buffet.add': 'Catering',
  'catering.add': 'Catering',
  'casino.add': 'Casino',
  'game.add': 'Games',
  'stockshapes.stk': 'Stock Shapes',
};
export const DEPARTMENT_BY_CLASS: Record<string, string> = {
  RVChair: 'Furniture',
  RVTable: 'Furniture',
  RVScreen: 'Video',
  RVProjector: 'Video',
  RVRiserSection: 'Staging',
  RVDanceFloorSection: 'Staging',
  RVRoomFeature: 'Venue',
};

const round = (n: number): number => Math.round(n * 10) / 10;

export interface LibrarySource {
  /** The library's file name as Room Viewer installed it, e.g. `AV.add`. */
  fileName: string;
  document: RVDocument;
  /** SHA-256 of the file's bytes; the asset is stored as `<hash><ext>`. */
  hash: string;
  extension: string;
  /**
   * Room Viewer's own category for each shape, by lower-cased name, from its
   * `rvtss.mdb` catalogue (`Round Tables`, `Projectors`, …). Used as the
   * department when present.
   */
  categories?: ReadonlyMap<string, string>;
}

/**
 * Items for every shape in one library, skipping names already in `seen`
 * (the first library to define a name wins, as in Room Viewer).
 */
export function libraryItems(
  source: LibrarySource,
  seen: Set<string>,
  addedAt: string,
): { items: InventoryItem[]; duplicates: number } {
  if (!isLibrary(source.document)) return { items: [], duplicates: 0 };
  const relativePath = `${INVENTORY_ASSET_DIRECTORY}/${source.hash}${source.extension}`;
  const items: InventoryItem[] = [];
  let duplicates = 0;
  for (const entry of readLibrary(source.document)) {
    const key = normaliseName(entry.name);
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    const width = round(entry.node.bounds.right - entry.node.bounds.left);
    const height = round(entry.node.bounds.bottom - entry.node.bounds.top);
    items.push({
      id: `li_rv_${createHash('sha1').update(`${source.fileName.toLowerCase()}|${entry.name}`).digest('hex').slice(0, 12)}`,
      name: entry.name,
      department:
        source.categories?.get(entry.name.trim().toLowerCase()) ??
        DEPARTMENT_BY_CLASS[entry.cls] ??
        DEPARTMENT_BY_FILE[source.fileName.toLowerCase()] ??
        'Room Viewer',
      category: classify(entry.name).category,
      width,
      height,
      sizeSource: 'symbol',
      timesSeen: 0,
      legacyTimesSeen: 0,
      provenanceIds: [],
      peakQuantity: 0,
      notes: `Room Viewer ${source.fileName} (${entry.cls}).`,
      symbolName: entry.name,
      symbolPath: relativePath,
      symbolAsset: { hash: source.hash, relativePath },
      mappedBy: 'user',
      mapReason: `${LIBRARY_MAP_REASON_PREFIX}${source.fileName}`,
      addedAt,
    });
  }
  return { items, duplicates };
}

/** Hash of a library file's bytes, as used for its asset name. */
export function libraryHash(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}
