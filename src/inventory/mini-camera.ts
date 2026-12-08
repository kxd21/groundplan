/**
 * Miniature cameras (Marshall CV-series, POV, lipstick cams).
 *
 * The classifier files these under `camera`, and the only camera symbol most
 * shops have is Room Viewer's "Video Camera": a full-size camera with its
 * operator and the word TECH beside it. A two-inch box camera drawn as a
 * camera operator is wrong on the plan and wrong in the footprint, so these
 * get their own drawing, built from the real body size on the data sheet.
 */

import { generateSymbol } from '../catalog/symbols.js';
import { MODERN_GEAR_MAP_REASON } from './library-pack.js';
import type { Inventory, InventoryItem } from './model.js';

const MINI_WORDS = /\b(mini|miniature|micro|pov|lipstick|bullet)\b/i;
const MARSHALL_MODEL = /\bcv\s?-?\d{3}\b/i;

/** Whether a gear description names a miniature camera. */
export function isMiniCamera(description: string): boolean {
  const text = description.toLowerCase();
  if (MARSHALL_MODEL.test(text) && /\b(marshall|camera|cam)\b/.test(text)) return true;
  return /\b(camera|cam)\b/.test(text) && MINI_WORDS.test(text);
}

/** Marshall CV503 body: 44 mm × 47.95 mm, in logical units (tenths of an inch). */
const BODY = { width: (44 / 25.4) * 10, depth: (47.95 / 25.4) * 10 };

/** The drawn outline for a miniature camera, on a tripod when the name says so. */
export function miniCameraIcon(description: string): NonNullable<InventoryItem['tracedIcon']> {
  const onTripod = /\btripod\b/i.test(description);
  const symbol = generateSymbol({
    id: 'mini-camera',
    name: description,
    category: 'camera',
    dimensions: onTripod ? { width: 360, depth: 360 } : { width: BODY.width, depth: BODY.depth },
  } as Parameters<typeof generateSymbol>[0]);
  return { paths: symbol.paths, width: symbol.width, height: symbol.height };
}

/**
 * Gives every miniature camera in the inventory its real drawing.
 *
 * Touches only what the app drew for it: an automatic symbol match, a bundled
 * modern-gear outline, or nothing at all. A symbol the user picked or traced
 * by hand is left alone. Returns how many items changed.
 */
export function fixMiniCameras(inventory: Inventory): number {
  let changed = 0;
  for (const item of inventory.items) {
    if (!isMiniCamera(item.name)) continue;
    const autoSymbol = item.symbolPath && item.mappedBy === 'auto';
    const bundled = item.mapReason === MODERN_GEAR_MAP_REASON;
    const bare = !item.symbolPath && !item.tracedIcon?.paths?.length;
    if (!autoSymbol && !bundled && !bare) continue;

    const icon = miniCameraIcon(item.name);
    const same =
      item.tracedIcon &&
      !item.symbolPath &&
      JSON.stringify(item.tracedIcon.paths) === JSON.stringify(icon.paths);
    if (same) continue;

    if (autoSymbol) {
      delete item.symbolPath;
      delete item.symbolName;
      delete item.mappedBy;
      delete item.mapReason;
    }
    item.tracedIcon = icon;
    // A size the user typed stays; one borrowed from the wrong symbol goes.
    if (item.sizeSource !== 'user') {
      item.width = icon.width;
      item.height = icon.height;
      item.sizeSource = 'symbol';
    }
    changed++;
  }
  return changed;
}
