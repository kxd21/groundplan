/**
 * Where things land when you drag them.
 *
 * Pure geometry, kept out of the canvas component so it can be exercised
 * without a renderer — the same reason `transform-handles.ts` is its own file.
 */

import { UNITS_PER_METRE, type UnitSystem } from '../../format/units.js';

const UNITS_PER_INCH = 10;

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Modifier state while snapping.
 *
 * `alt` frees the drag completely (no grid, no objects). `smartOff` is the
 * Command (Mac) / Control (Windows) hold: it turns off the smart snapping to
 * nearby objects, walls and line ends but keeps the grid, the way Vectorworks
 * and Figma let you nudge something right next to a neighbour without it
 * jumping onto that neighbour's edge.
 */
export type SnapKeys = { shift: boolean; alt: boolean; smartOff?: boolean };

/**
 * A straight piece of drawing that things can snap to: a wall run, a drawn
 * line, a dimension. `owner` is the selectable object it belongs to, so a
 * dragged object never snaps to itself. `halfWidth` is half the drawn pen
 * width; a wall drawn 4″ thick offers both faces as well as its centre line,
 * because a riser goes flush to the face of the wall, not into it.
 */
export interface SnapSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  owner: number;
  halfWidth: number;
  /** Points only: a dimension offers its ends, not its extension lines. */
  pointsOnly?: boolean;
}

/** Everything other than object boxes that a drag can snap to. */
export interface SnapFeatures {
  segments: SnapSegment[];
}

/**
 * A guide drawn while a snap holds. An `x` guide is a vertical line at
 * x = `at` running from `from` to `to` in y; a `y` guide is the horizontal
 * equivalent. `gap` is the clear distance between the target and the moved
 * selection along the guide, shown as a live distance when it is not zero.
 */
export interface GuideLine {
  axis: 'x' | 'y';
  at: number;
  from: number;
  to: number;
  gap?: { from: number; to: number; distance: number };
}

/**
 * A live distance to the nearest neighbour. An `x` gap runs horizontally from
 * x = `from` to x = `to` at height `across`; a `y` gap runs vertically.
 */
export interface GapMark {
  axis: 'x' | 'y';
  from: number;
  to: number;
  across: number;
  distance: number;
}

/**
 * What to draw while dragging. `x` and `y` are the winning guide positions
 * (kept for callers that only need those); `lines`, `gaps` and `points` are
 * the full smart-guide picture.
 */
export interface SnapGuides {
  x?: number;
  y?: number;
  lines?: GuideLine[];
  gaps?: GapMark[];
  points?: { x: number; y: number }[];
  /** Drape (or truss) joints that have locked together, drawn as a filled ring. */
  joints?: { x: number; y: number }[];
}

/** How close, in screen pixels, a drag has to come before it snaps. */
export const SNAP_PIXELS = 7;

/**
 * Collects the snappable segments from drawn primitives.
 *
 * Walls, free-drawn lines and dimensions are what a drag should catch. The
 * outlines inside a catalogue item (the four sides of a chair) are not: the
 * item's own box already covers those, and offering every chair leg as a
 * target would make a dense plan impossible to drag through.
 */
export function collectSnapSegments(
  primitives: Iterable<{
    type: string;
    pts: number[];
    selectId: number;
    layer: string;
    owner?: string;
    penWidth?: number;
    visible: boolean;
  }>,
  limit = 20000,
): SnapSegment[] {
  const out: SnapSegment[] = [];
  for (const p of primitives) {
    if (!p.visible || p.type === 'text' || p.pts.length < 4) continue;
    const isWall = p.layer === 'walls';
    const isDimension = p.type === 'dimension';
    if (!isWall && !isDimension && p.owner) continue;
    const halfWidth = isWall && p.penWidth && p.penWidth > 1 ? p.penWidth / 2 : 0;
    const pts = p.pts;
    if (isDimension) {
      // The two measured ends are the first and last points of the run.
      const n = pts.length;
      out.push({
        x0: pts[0]!,
        y0: pts[1]!,
        x1: pts[n - 2]!,
        y1: pts[n - 1]!,
        owner: p.selectId,
        halfWidth: 0,
        pointsOnly: true,
      });
    } else if (p.type === 'bezier') {
      const n = pts.length;
      out.push({ x0: pts[0]!, y0: pts[1]!, x1: pts[n - 2]!, y1: pts[n - 1]!, owner: p.selectId, halfWidth, pointsOnly: true });
    } else {
      for (let i = 0; i + 3 < pts.length; i += 2) {
        out.push({ x0: pts[i]!, y0: pts[i + 1]!, x1: pts[i + 2]!, y1: pts[i + 3]!, owner: p.selectId, halfWidth });
      }
      if (p.type === 'polygon' && pts.length >= 6) {
        const n = pts.length;
        out.push({ x0: pts[n - 2]!, y0: pts[n - 1]!, x1: pts[0]!, y1: pts[1]!, owner: p.selectId, halfWidth });
      }
    }
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Where a single click lands for a drawing tool: on the nearest wall corner,
 * line end, dimension end, or an object's corner, edge middle or centre.
 *
 * This is the "endpoint" snap every CAD tool has. Drawing a dimension from
 * one wall corner to another by eye is never exact; this makes it exact.
 * Returns null when nothing is within reach, so the caller can fall back to
 * the grid.
 */
export function snapToFeaturePoint(
  point: { x: number; y: number },
  objectBounds: Map<number, Bounds>,
  features: SnapFeatures | undefined,
  viewScale: number,
): { x: number; y: number } | null {
  const reach = SNAP_PIXELS / viewScale;
  let best: { x: number; y: number } | null = null;
  let bestD = reach;
  const offer = (x: number, y: number) => {
    const d = Math.hypot(x - point.x, y - point.y);
    if (d < bestD) {
      bestD = d;
      best = { x, y };
    }
  };
  for (const seg of features?.segments ?? []) {
    offer(seg.x0, seg.y0);
    offer(seg.x1, seg.y1);
  }
  for (const b of objectBounds.values()) {
    if (
      point.x < b.minX - reach ||
      point.x > b.maxX + reach ||
      point.y < b.minY - reach ||
      point.y > b.maxY + reach
    ) {
      continue;
    }
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    for (const x of [b.minX, cx, b.maxX]) {
      for (const y of [b.minY, cy, b.maxY]) offer(x, y);
    }
  }
  return best;
}

/**
 * Step used while dragging / placing on the plan.
 *
 * Plan snap is often a full foot — too coarse for careful edits — so interactive
 * tools clamp to 1″ (or 1 cm) unless Shift asks for a finer step, or Alt leaves
 * the value free (returns 0).
 */
export function editSnapStep(snapStep: number, units: UnitSystem, keys: SnapKeys): number {
  if (keys.alt) return 0;
  const inchOrCm = units === 'metric' ? UNITS_PER_METRE / 100 : UNITS_PER_INCH;
  const fine = units === 'metric' ? UNITS_PER_METRE / 1000 : 1; // 1 mm or 0.1″
  const coarse = snapStep > 0 ? Math.min(snapStep, inchOrCm) : inchOrCm;
  return keys.shift ? fine : coarse;
}

export function snapScalar(value: number, step: number): number {
  if (!(step > 0)) return value;
  return Math.round(value / step) * step;
}

export function snapPlanPoint(
  point: { x: number; y: number },
  snapStep: number,
  units: UnitSystem,
  keys: SnapKeys,
): { x: number; y: number } {
  const step = editSnapStep(snapStep, units, keys);
  if (!(step > 0)) return point;
  return { x: snapScalar(point.x, step), y: snapScalar(point.y, step) };
}

/** Snap a single-axis drag delta (walls, nudges). */
export function snapDragDelta(
  delta: number,
  snapStep: number,
  units: UnitSystem,
  keys: SnapKeys,
): number {
  return snapScalar(delta, editSnapStep(snapStep, units, keys));
}


/**
 * Where a drag lands.
 *
 * The old rule was that only the moving selection's CENTRE could snap, against
 * other objects' centre and edges. That is the wrong half of the problem for
 * this application. A stage is built by butting decks together; an LED wall is
 * built by butting panels together; a riser goes flush to a wall. Every one of
 * those is an EDGE meeting an EDGE, and none of them was reachable by dragging
 * — the centre would have had to land on the other object's edge, which is a
 * different position entirely.
 *
 * So both sides now offer three candidates per axis — near edge, centre, far
 * edge — and any of the nine pairings can hold. Edge-to-edge is preferred over
 * centre-to-centre at equal distance, because two objects touching is almost
 * always the thing that was meant.
 *
 * Equal spacing is detected separately: with a run of objects already evenly
 * spaced, the next one snaps to continue the rhythm.
 */
export function applySnap(
  objectBounds: Map<number, Bounds>,
  selection: number[],
  raw: { dx: number; dy: number },
  snapStep: number,
  viewScale: number,
  objectSnap: boolean,
  units: UnitSystem = 'imperial',
  keys: SnapKeys = { shift: false, alt: false },
  features?: SnapFeatures,
): { dx: number; dy: number; guides: SnapGuides } {
  if (!selection.length) return { ...raw, guides: {} };

  const moving = boundsOfMany(objectBounds, selection);
  if (!moving) return { ...raw, guides: {} };

  // Where the three snap points on each axis will be once the raw drag lands.
  const movedMinX = moving.minX + raw.dx;
  const movedMaxX = moving.maxX + raw.dx;
  const movedMinY = moving.minY + raw.dy;
  const movedMaxY = moving.maxY + raw.dy;
  const movingX = [movedMinX, (movedMinX + movedMaxX) / 2, movedMaxX];
  const movingY = [movedMinY, (movedMinY + movedMaxY) / 2, movedMaxY];

  // Snap tolerance is a fixed screen distance, so it feels the same at any zoom.
  const tolerance = SNAP_PIXELS / viewScale;
  const selected = new Set(selection);
  const guides: SnapGuides = {};
  let dx = raw.dx;
  let dy = raw.dy;

  /**
   * The winning snap on one axis.
   *
   * `shift` is what to add to the drag; `at` is where to draw the guide. Ties
   * are broken by `rank`, low first, so an edge pairing beats a centre pairing
   * when both are equally close. `lo`/`hi` is how far the target reaches along
   * the guide, so the guide can be drawn from the target to the selection
   * rather than across the whole sheet.
   */
  type Hit = { shift: number; at: number; gap: number; rank: number; lo: number; hi: number };
  let bestX: Hit | null = null;
  let bestY: Hit | null = null;
  // Every target that lines up exactly with the winner draws its own guide.
  const xTargets: { at: number; lo: number; hi: number }[] = [];
  const yTargets: { at: number; lo: number; hi: number }[] = [];

  const consider = (
    current: Hit | null,
    movingAt: number,
    targetAt: number,
    rank: number,
    lo: number,
    hi: number,
  ): Hit | null => {
    const gap = Math.abs(targetAt - movingAt);
    if (gap >= tolerance) return current;
    if (current && (current.gap < gap || (current.gap === gap && current.rank <= rank))) return current;
    return { shift: targetAt - movingAt, at: targetAt, gap, rank, lo, hi };
  };

  const smart = objectSnap && !keys.alt && !keys.smartOff;
  // Only things near the drag can win, and scanning the whole plan on a
  // 2,000-chair drawing is what makes a drag stutter. A generous window
  // around the moving box keeps this proportional to what is on screen.
  const window = tolerance * 40;
  const near = (minX: number, minY: number, maxX: number, maxY: number) =>
    !(
      maxX < movedMinX - window ||
      minX > movedMaxX + window ||
      maxY < movedMinY - window ||
      minY > movedMaxY + window
    );

  /*
   * The old guard was `selection.length <= 40`, which turned object snapping
   * off without saying so — and it did it on exactly the selections where
   * alignment matters most, like a whole seating bank. The real cost is the
   * scan over every other object, which does not depend on how many are
   * selected, so the selection size was never the thing to limit. The bound
   * that matters is how many candidates get scanned, and that is capped below.
   */
  if (smart) {
    for (const [id, bounds] of objectBounds) {
      if (selected.has(id)) continue;
      const { minX, minY, maxX, maxY } = bounds;
      if (!near(minX, minY, maxX, maxY)) continue;
      const targetX = [minX, (minX + maxX) / 2, maxX];
      const targetY = [minY, (minY + maxY) / 2, maxY];

      for (let m = 0; m < 3; m++) {
        for (let t = 0; t < 3; t++) {
          // Rank 0 is edge-to-edge, 2 is centre-to-centre, 1 is the mixed case.
          const rank = (m === 1 ? 1 : 0) + (t === 1 ? 1 : 0);
          bestX = consider(bestX, movingX[m]!, targetX[t]!, rank, minY, maxY);
          bestY = consider(bestY, movingY[m]!, targetY[t]!, rank, minX, maxX);
        }
      }
    }

    /*
     * Walls, drawn lines and dimension ends. A straight run that is level or
     * plumb offers its line (and, for a thick wall, both faces) to the
     * moving box's edges; every run offers its two ends as points, so a
     * corner of the selection can land on a wall corner or a line end.
     */
    for (const seg of features?.segments ?? []) {
      if (selected.has(seg.owner)) continue;
      const sMinX = Math.min(seg.x0, seg.x1);
      const sMaxX = Math.max(seg.x0, seg.x1);
      const sMinY = Math.min(seg.y0, seg.y1);
      const sMaxY = Math.max(seg.y0, seg.y1);
      if (!near(sMinX - seg.halfWidth, sMinY - seg.halfWidth, sMaxX + seg.halfWidth, sMaxY + seg.halfWidth)) continue;

      for (const [px, py] of [
        [seg.x0, seg.y0],
        [seg.x1, seg.y1],
      ] as const) {
        for (let m = 0; m < 3; m++) {
          // An end point is a single spot; edges reach it before centres do.
          const rank = m === 1 ? 1 : 0;
          bestX = consider(bestX, movingX[m]!, px, rank, py, py);
          bestY = consider(bestY, movingY[m]!, py, rank, px, px);
        }
      }
      if (seg.pointsOnly) continue;

      const length = Math.hypot(seg.x1 - seg.x0, seg.y1 - seg.y0);
      if (!(length > 0)) continue;
      const level = Math.abs(seg.y1 - seg.y0) <= length * 1e-3;
      const plumb = Math.abs(seg.x1 - seg.x0) <= length * 1e-3;
      // A wall only catches what is beside it, not something a room away
      // that happens to share its line.
      if (level && movedMaxX >= sMinX - window && movedMinX <= sMaxX + window) {
        const y = (seg.y0 + seg.y1) / 2;
        const h = seg.halfWidth;
        // Below the wall: the top edge meets the near face. Above: the bottom edge.
        bestY = consider(bestY, movedMaxY, y - h, 0, sMinX, sMaxX);
        bestY = consider(bestY, movedMinY, y + h, 0, sMinX, sMaxX);
        if (h > 0) {
          bestY = consider(bestY, movedMaxY, y, 1, sMinX, sMaxX);
          bestY = consider(bestY, movedMinY, y, 1, sMinX, sMaxX);
        }
        bestY = consider(bestY, movingY[1]!, y, 2, sMinX, sMaxX);
      }
      if (plumb && movedMaxY >= sMinY - window && movedMinY <= sMaxY + window) {
        const x = (seg.x0 + seg.x1) / 2;
        const h = seg.halfWidth;
        bestX = consider(bestX, movedMaxX, x - h, 0, sMinY, sMaxY);
        bestX = consider(bestX, movedMinX, x + h, 0, sMinY, sMaxY);
        if (h > 0) {
          bestX = consider(bestX, movedMaxX, x, 1, sMinY, sMaxY);
          bestX = consider(bestX, movedMinX, x, 1, sMinY, sMaxY);
        }
        bestX = consider(bestX, movingX[1]!, x, 2, sMinY, sMaxY);
      }
    }
  }

  const gridStep = editSnapStep(snapStep, units, keys);

  if (bestX) {
    dx += bestX.shift;
    guides.x = bestX.at;
  } else if (gridStep > 0) {
    const centreX = (movedMinX + movedMaxX) / 2;
    dx += snapScalar(centreX, gridStep) - centreX;
  }

  if (bestY) {
    dy += bestY.shift;
    guides.y = bestY.at;
  } else if (gridStep > 0) {
    const centreY = (movedMinY + movedMaxY) / 2;
    dy += snapScalar(centreY, gridStep) - centreY;
  }

  if (smart) {
    const final: Bounds = {
      minX: moving.minX + dx,
      minY: moving.minY + dy,
      maxX: moving.maxX + dx,
      maxY: moving.maxY + dy,
    };
    if (bestX) xTargets.push({ at: bestX.at, lo: bestX.lo, hi: bestX.hi });
    if (bestY) yTargets.push({ at: bestY.at, lo: bestY.lo, hi: bestY.hi });
    guides.lines = [
      ...xTargets.map((t) => guideLine('x', t, final.minY, final.maxY)),
      ...yTargets.map((t) => guideLine('y', t, final.minX, final.maxX)),
    ];
    // Distances reach further than snapping does: a gap is worth reading
    // before it is close enough to catch.
    guides.gaps = nearestGaps(final, objectBounds, selected, features, 300 / viewScale);
    const points: { x: number; y: number }[] = [];
    if (bestX && bestY && bestX.lo === bestX.hi && bestY.lo === bestY.hi) {
      // Both axes caught the same end point: a corner landed on a corner.
      points.push({ x: bestX.at, y: bestY.at });
    }
    if (points.length) guides.points = points;
  }

  return { dx, dy, guides };
}

/** A guide from the target to the moved selection, with the clear gap between. */
function guideLine(
  axis: 'x' | 'y',
  target: { at: number; lo: number; hi: number },
  movedLo: number,
  movedHi: number,
): GuideLine {
  const line: GuideLine = {
    axis,
    at: target.at,
    from: Math.min(target.lo, movedLo),
    to: Math.max(target.hi, movedHi),
  };
  if (target.hi < movedLo) {
    line.gap = { from: target.hi, to: movedLo, distance: movedLo - target.hi };
  } else if (target.lo > movedHi) {
    line.gap = { from: movedHi, to: target.lo, distance: target.lo - movedHi };
  }
  return line;
}

/**
 * The clear distance from the moved selection to the nearest thing on each
 * side: left, right, below and above. Only neighbours that overlap the
 * selection across the gap count, so the number is the distance you would
 * actually measure with a tape between the two.
 */
export function nearestGaps(
  moved: Bounds,
  objectBounds: Map<number, Bounds>,
  selected: Set<number>,
  features: SnapFeatures | undefined,
  reach: number,
): GapMark[] {
  type Side = { distance: number; edge: number; lo: number; hi: number } | null;
  let left: Side = null;
  let right: Side = null;
  let below: Side = null;
  let above: Side = null;
  const take = (current: Side, distance: number, edge: number, lo: number, hi: number): Side =>
    distance >= 0 && distance <= reach && (!current || distance < current.distance)
      ? { distance, edge, lo, hi }
      : current;

  const offerBox = (b: Bounds) => {
    const overlapY = b.maxY > moved.minY && b.minY < moved.maxY;
    const overlapX = b.maxX > moved.minX && b.minX < moved.maxX;
    if (overlapY) {
      const lo = Math.max(b.minY, moved.minY);
      const hi = Math.min(b.maxY, moved.maxY);
      left = take(left, moved.minX - b.maxX, b.maxX, lo, hi);
      right = take(right, b.minX - moved.maxX, b.minX, lo, hi);
    }
    if (overlapX) {
      const lo = Math.max(b.minX, moved.minX);
      const hi = Math.min(b.maxX, moved.maxX);
      below = take(below, moved.minY - b.maxY, b.maxY, lo, hi);
      above = take(above, b.minY - moved.maxY, b.minY, lo, hi);
    }
  };

  for (const [id, b] of objectBounds) {
    if (selected.has(id)) continue;
    // Something the selection sits inside (the room outline, a stage the
    // chairs are on) is not a neighbour across a gap.
    if (b.minX <= moved.minX && b.maxX >= moved.maxX && b.minY <= moved.minY && b.maxY >= moved.maxY) continue;
    offerBox(b);
  }
  for (const seg of features?.segments ?? []) {
    if (selected.has(seg.owner) || seg.pointsOnly) continue;
    const length = Math.hypot(seg.x1 - seg.x0, seg.y1 - seg.y0);
    if (!(length > 0)) continue;
    const h = seg.halfWidth;
    if (Math.abs(seg.y1 - seg.y0) <= length * 1e-3) {
      const y = (seg.y0 + seg.y1) / 2;
      offerBox({ minX: Math.min(seg.x0, seg.x1), maxX: Math.max(seg.x0, seg.x1), minY: y - h, maxY: y + h });
    } else if (Math.abs(seg.x1 - seg.x0) <= length * 1e-3) {
      const x = (seg.x0 + seg.x1) / 2;
      offerBox({ minY: Math.min(seg.y0, seg.y1), maxY: Math.max(seg.y0, seg.y1), minX: x - h, maxX: x + h });
    }
  }

  const out: GapMark[] = [];
  const l = left as Side;
  const r = right as Side;
  const b = below as Side;
  const a = above as Side;
  if (l && l.distance > 0) out.push({ axis: 'x', from: l.edge, to: moved.minX, across: (l.lo + l.hi) / 2, distance: l.distance });
  if (r && r.distance > 0) out.push({ axis: 'x', from: moved.maxX, to: r.edge, across: (r.lo + r.hi) / 2, distance: r.distance });
  if (b && b.distance > 0) out.push({ axis: 'y', from: b.edge, to: moved.minY, across: (b.lo + b.hi) / 2, distance: b.distance });
  if (a && a.distance > 0) out.push({ axis: 'y', from: moved.maxY, to: a.edge, across: (a.lo + a.hi) / 2, distance: a.distance });
  return out;
}

/** Combined bounding box of a whole selection. */
export function boundsOfMany(objectBounds: Map<number, Bounds>, ids: number[]) {
  let box: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  for (const id of ids) {
    const b = objectBounds.get(id);
    if (!b) continue;
    box = box
      ? {
          minX: Math.min(box.minX, b.minX),
          minY: Math.min(box.minY, b.minY),
          maxX: Math.max(box.maxX, b.maxX),
          maxY: Math.max(box.maxY, b.maxY),
        }
      : b;
  }
  return box;
}


/** How Shift regularises the far end of a two-click span. */
export type SpanConstraint = 'none' | 'angle' | 'regular';

/**
 * The far end of a two-click span while Shift is held.
 *
 * Shift is the "make it regular" key in every drawing application anybody has
 * used, and it did nothing here: the constraint step ran only for multi-point
 * paths, so the rectangle, ellipse, line, dimension and measure tools had no
 * square, no circle, and no way to draw a truly horizontal or vertical run
 * except by landing the pixel exactly.
 *
 * A rectangle and an ellipse become regular by equalising their two sides — the
 * larger one wins, so the shape follows the pointer rather than collapsing to
 * the smaller axis. A line, a dimension or a measurement becomes regular by
 * snapping to 45°, which covers horizontal and vertical as the cases people
 * actually reach for.
 */
export function constrainSpanEnd(
  from: { x: number; y: number },
  to: { x: number; y: number },
  constraint: SpanConstraint,
): { x: number; y: number } {
  if (constraint === 'none') return { x: to.x, y: to.y };
  const dx = to.x - from.x;
  const dy = to.y - from.y;

  if (constraint === 'regular') {
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    // Math.sign(0) is 0, which would pin the side to zero and make a shape with
    // no width the moment the pointer is level with its start.
    const sx = dx < 0 ? -1 : 1;
    const sy = dy < 0 ? -1 : 1;
    return { x: from.x + sx * size, y: from.y + sy * size };
  }

  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return { x: from.x, y: from.y };
  const step = Math.PI / 4;
  const snapped = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: from.x + Math.cos(snapped) * length, y: from.y + Math.sin(snapped) * length };
}

/** The constraint a span preview implies, given whether Shift is down. */
export function spanConstraintFor(preview: string, shift: boolean): SpanConstraint {
  if (!shift) return 'none';
  if (preview === 'rect' || preview === 'ellipse') return 'regular';
  if (preview === 'line' || preview === 'measure') return 'angle';
  return 'none';
}
