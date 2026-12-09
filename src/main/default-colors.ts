/**
 * The colours new things are drawn in, from Settings → Default colours.
 *
 * Kept as module state so the plan model and the IPC handlers can both ask
 * without every edit function growing a settings argument. `index.ts` updates
 * it whenever settings load or change.
 *
 * Only creation reads this. Nothing already in a plan is ever recoloured by a
 * change here, so a plan opened from Room Viewer looks exactly as it was drawn.
 */

import { classify } from '../inventory/classify.js';
import { recolorNode } from '../format/edit.js';
import { suggestLayer } from '../format/layers.js';
import { walk, type RVDocument } from '../format/rv.js';
import { DEFAULT_COLORS, type DefaultColors } from './settings.js';

let current: DefaultColors = { ...DEFAULT_COLORS };

export function setDefaultColors(colors: Partial<DefaultColors> | undefined): void {
  current = { ...DEFAULT_COLORS, ...(colors ?? {}) };
}

/** `#rrggbb` as a Windows COLORREF (0x00BBGGRR), or undefined for `auto`. */
export function hexToColorRef(hex: string | undefined): number | undefined {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? '').trim());
  if (!m) return undefined;
  const v = parseInt(m[1]!, 16);
  return ((v >> 16) & 0xff) | (((v >> 8) & 0xff) << 8) | ((v & 0xff) << 16);
}

/** The COLORREF for a kind of new object, or undefined to leave it as built. */
export function defaultColor(kind: keyof DefaultColors): number | undefined {
  return hexToColorRef(current[kind]) ?? (kind === 'measurements' ? hexToColorRef(DEFAULT_COLORS.measurements) : undefined);
}

/** Which gear default, if any, a placed item's name falls under. */
export function gearColorKind(name: string): 'screens' | 'drape' | null {
  if (
    classify(name).category === 'screen' ||
    (/\bscreen\b/i.test(name) && !/\b(led|monitor|tv|confidence)\b/i.test(name))
  ) {
    return 'screens';
  }
  if (suggestLayer(name) === 'drape') return 'drape';
  return null;
}

/**
 * Paints newly placed gear in its kind's default colour.
 *
 * Called with the ids a placement created, inside the same edit, so the colour
 * is part of the one undo step that put the item down.
 */
export function paintPlacedGear(doc: RVDocument, created: readonly number[] | undefined, name: string): void {
  const kind = gearColorKind(name);
  if (!kind || !created?.length) return;
  const color = defaultColor(kind);
  if (color == null) return;
  const wanted = new Set(created);
  for (const node of walk(doc)) {
    if (wanted.has(node.id)) recolorNode(doc, node, color);
  }
}
