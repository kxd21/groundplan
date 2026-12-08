/**
 * Live furniture tallies for the status bar.
 *
 * Counts come from the open scene inventory — what is actually on the drawing —
 * not from the last seating preview. Names cover common rental wording, not
 * only the literal words "chair" and "table".
 */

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

export function classifyFurnitureName(name: string): 'chair' | 'table' | 'gear' {
  if (CHAIR_RE.test(name)) return 'chair';
  if (TABLE_RE.test(name)) return 'table';
  return 'gear';
}

export function countFurniture(
  items: Array<{ name: string; count?: number }>,
): FurnitureCounts {
  let chairs = 0;
  let tables = 0;
  for (const item of items) {
    const n = item.count && item.count > 0 ? item.count : 1;
    const name = item.name ?? '';
    if (CHAIR_RE.test(name)) chairs += n;
    else if (TABLE_RE.test(name)) tables += n;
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
