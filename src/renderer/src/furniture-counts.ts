/**
 * Live furniture tallies for the status bar.
 *
 * Counts come from the open scene inventory — what is actually on the drawing —
 * not from the last seating preview. Names cover common rental wording, not
 * only the literal words "chair" and "table".
 */

import { classify } from '../../inventory/classify.js';

export interface FurnitureCounts {
  chairs: number;
  tables: number;
}

// `Standard 18"x18"` is Room Viewer's stock chair (rvtss.mdb files it under
// Chairs); banquet rounds in its plans are seated with it.
export const CHAIR_RE =
  /^\s*standard\s*\d+\s*["″]?\s*x\s*\d+\s*["″]?\s*$|\bchair\b|\bseat\b|stool|chiavari|stacker|folding.?chair|armchair|banquet.?chair|padded.?chair|ballroom.?chair|conference.?chair/i;
export const TABLE_RE =
  /\btable\b|banquet|cabaret|cocktail|schoolroom|serpentine|high.?top|round\s*\d|rect(angular)?\s*\d|\d+\s*["″]?\s*round/i;

export type FurnitureKind = 'seating' | 'chairs' | 'tables' | 'gear';

/**
 * Chair, table, or anything else, from a placed item's name.
 *
 * Rental wording first, then the shape catalogue: the planner's own chairs are
 * named by size alone ("18\"x18\" - No Detail"), which no word list catches,
 * and the status bar read "Chairs: 0" under a room full of them.
 */
export function classifyFurnitureName(name: string): 'chair' | 'table' | 'gear' {
  if (CHAIR_RE.test(name)) return 'chair';
  if (TABLE_RE.test(name)) return 'table';
  const category = classify(name).category;
  if (category === 'chair') return 'chair';
  if (category === 'table-round' || category === 'table-rect') return 'table';
  return 'gear';
}

export function countFurniture(
  items: Array<{ name: string; count?: number; category?: string }>,
): FurnitureCounts {
  let chairs = 0;
  let tables = 0;
  for (const item of items) {
    const n = item.count && item.count > 0 ? item.count : 1;
    // The scene marks the pieces of a Room Viewer table-and-chair set by their
    // place in the set, which is surer than any name ("Standard 18\"x18\"").
    const kind =
      item.category === 'chair' || item.category === 'table'
        ? item.category
        : classifyFurnitureName(item.name ?? '');
    if (kind === 'chair') chairs += n;
    else if (kind === 'table') tables += n;
  }
  return { chairs, tables };
}

/** Selectable shape ids on the furniture layer matching chairs, tables, or other gear. */
export function furnitureSelectIds(
  primitives: Array<{ layer: string; selectId: number; owner?: string }>,
  kind: FurnitureKind,
): number[] {
  const ids = new Set<number>();
  for (const primitive of primitives) {
    if (primitive.layer !== 'furniture' || !primitive.owner) continue;
    const classed = classifyFurnitureName(primitive.owner);
    const match =
      kind === 'chairs'
        ? classed === 'chair'
        : kind === 'tables'
          ? classed === 'table'
          : kind === 'seating'
            ? classed === 'chair' || classed === 'table'
            : classed === 'gear';
    if (match) ids.add(primitive.selectId);
  }
  return [...ids];
}
