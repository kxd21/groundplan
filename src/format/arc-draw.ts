/**
 * Drawing a free curve onto the plan: a curved wall face, a stage front, a
 * bowed truss run.
 *
 * The arc is held as its two ends and a bulge — the same exact form the room
 * model uses for curved walls — and written as one polyline flattened to a
 * hundredth of an inch, the tolerance curved room walls are already drawn at.
 * One object, so it selects, moves and deletes as the one curve it is, and a
 * legacy Room Viewer opens it as an ordinary polyline.
 */

import { appendChild, addRoot } from './edit.js';
import { bulgeThroughPoint, describeArc, type CurveReadout } from './curve.js';
import { planBody } from './plan-skeleton.js';
import { flattenWall } from './room.js';
import type { Point, RVDocument } from './rv.js';
import { createSegment } from './synthesize.js';

/** A hundredth of an inch, in logical units: what walls are flattened to. */
export const ARC_DRAW_TOLERANCE = 0.1;

export interface ArcDrawResult {
  ok: boolean;
  reason?: string;
  created?: number[];
  readout?: CurveReadout;
}

/** The points a free arc is written as. */
export function arcPolyline(start: Point, end: Point, bulge: number): Point[] {
  return flattenWall({ id: 'arc', start, end, bulge: bulge || undefined }, ARC_DRAW_TOLERANCE);
}

/** Draws an arc from `start` to `end` that passes through `through`. */
export function drawArcThrough(doc: RVDocument, start: Point, end: Point, through: Point): ArcDrawResult {
  for (const p of [start, end, through]) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      return { ok: false, reason: 'those points are not on the plan' };
    }
  }
  if (Math.hypot(end.x - start.x, end.y - start.y) < 1) {
    return { ok: false, reason: 'the two ends of the curve are the same point' };
  }
  const bulge = bulgeThroughPoint(start, through, end);
  if (bulge == null) return { ok: false, reason: 'that curve is too tight to draw' };
  return drawArc(doc, start, end, bulge);
}

/** Draws an arc from `start` to `end` with the given bulge (0 is a straight line). */
export function drawArc(doc: RVDocument, start: Point, end: Point, bulge: number): ArcDrawResult {
  if (!Number.isFinite(bulge)) return { ok: false, reason: 'that curve is not a number' };
  const points = arcPolyline(start, end, bulge);
  const built = createSegment(doc, {
    cls: points.length === 2 ? 'RVSegmentLine' : 'RVSegmentPoly',
    points,
  });
  if (!built.ok || !built.node) return { ok: false, reason: built.reason };
  const host = planBody(doc);
  const added = host ? appendChild(doc, host, built.node) : addRoot(doc, built.node);
  if (!added.ok) return { ok: false, reason: added.reason };
  return { ok: true, created: [built.node.id], readout: describeArc(start, end, bulge) };
}
