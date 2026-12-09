/**
 * Walls that share a corner stay joined when one of them is dragged.
 *
 * Drawing a room out of separate lines leaves each wall its own object, so
 * moving one used to leave a gap at both corners: the side walls stayed where
 * they were and the dragged wall floated free. Here, any free line or polyline
 * whose corner sits on a corner of something being moved has that corner
 * carried along, so the neighbours stretch to follow, the way walls behave in
 * Vectorworks or SketchUp.
 *
 * Only plain drawn lines and polylines take part. Rectangles stay square,
 * catalogue items keep their outlines, and anything locked or hidden is left
 * exactly where it is.
 */

export interface JoinPrimitive {
  id: number;
  nodeId: number;
  selectId: number;
  cls: string;
  type: string;
  pts: number[];
  owner?: string;
}

/** One corner of a neighbouring wall that follows the drag. */
export interface JoinedEnd {
  /** The primitive drawn for the neighbour, to preview it stretched. */
  primitiveId: number;
  /** The object a click selects; never part of the moving selection. */
  selectId: number;
  /** The node that owns the point array. */
  nodeId: number;
  /** Index into the primitive's points (pairs in `pts`). */
  pointIndex: number;
  /** Where the corner is before the drag, in plan units. */
  x: number;
  y: number;
}

const STRETCHABLE_CLASSES = new Set(['RVSegmentLine', 'RVSegmentPoly']);

/** A free line or polyline whose corners can be moved one at a time. */
export function isStretchable(p: Pick<JoinPrimitive, 'cls' | 'type' | 'owner' | 'pts'>): boolean {
  return (
    STRETCHABLE_CLASSES.has(p.cls) &&
    !p.owner &&
    (p.type === 'line' || p.type === 'polyline') &&
    p.pts.length >= 4
  );
}

/**
 * The neighbouring corners that should follow when `moving` is dragged.
 *
 * `tolerance` is in plan units: corners closer than that count as joined.
 * `skip` holds ids that must not change (locked or hidden items).
 */
export function findJoinedEnds(
  primitives: Iterable<JoinPrimitive>,
  moving: ReadonlySet<number>,
  skip: ReadonlySet<number>,
  tolerance: number,
): JoinedEnd[] {
  const list = [...primitives];
  const corners: Array<{ x: number; y: number }> = [];
  for (const p of list) {
    if (!moving.has(p.selectId) || !isStretchable(p)) continue;
    for (let i = 0; i + 1 < p.pts.length; i += 2) corners.push({ x: p.pts[i]!, y: p.pts[i + 1]! });
  }
  if (!corners.length) return [];

  const out: JoinedEnd[] = [];
  for (const p of list) {
    if (moving.has(p.selectId) || skip.has(p.selectId) || !isStretchable(p)) continue;
    const count = p.pts.length / 2;
    for (let index = 0; index < count; index++) {
      const x = p.pts[index * 2]!;
      const y = p.pts[index * 2 + 1]!;
      if (corners.some((c) => Math.hypot(c.x - x, c.y - y) <= tolerance)) {
        out.push({ primitiveId: p.id, selectId: p.selectId, nodeId: p.nodeId, pointIndex: index, x, y });
      }
    }
  }
  return out;
}

/** A primitive's points with its joined corners shifted by the drag. */
export function stretchedPoints(pts: number[], ends: JoinedEnd[], dx: number, dy: number): number[] {
  const next = pts.slice();
  for (const end of ends) {
    next[end.pointIndex * 2] = end.x + dx;
    next[end.pointIndex * 2 + 1] = end.y + dy;
  }
  return next;
}

/**
 * Whether a press lands on the body of a free line, away from its corners.
 *
 * With the Line tool in hand, a press on a corner starts the next wall from
 * that corner (that is how a run of walls is drawn). A press on the middle of
 * an existing wall that then drags means "move this wall", not "draw another
 * one on top of it". Returns the wall's select id, or null.
 */
export function wallBodyUnder(
  primitives: Iterable<JoinPrimitive>,
  point: { x: number; y: number },
  reach: number,
  cornerClear: number,
  skip: ReadonlySet<number>,
): number | null {
  let best: { id: number; distance: number } | null = null;
  for (const p of primitives) {
    if (skip.has(p.selectId) || !isStretchable(p)) continue;
    const pts = p.pts;
    let nearCorner = false;
    for (let i = 0; i + 1 < pts.length; i += 2) {
      if (Math.hypot(pts[i]! - point.x, pts[i + 1]! - point.y) <= cornerClear) {
        nearCorner = true;
        break;
      }
    }
    if (nearCorner) continue;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const d = distanceToSegment(point.x, point.y, pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!);
      if (d <= reach && (!best || d < best.distance)) best = { id: p.selectId, distance: d };
    }
  }
  return best?.id ?? null;
}

function distanceToSegment(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length2 = dx * dx + dy * dy;
  const t = length2 > 0 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / length2)) : 0;
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}
