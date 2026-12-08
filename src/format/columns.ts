/**
 * Columns: finding them on a plan, reading their exact size, and changing it.
 *
 * Room Viewer has no column object. A column is a room feature placed like any
 * other shape — an `RVShape` named "Column" (the stock library's round one, a
 * circle with a cross through it), "Post", or whatever a venue's own library
 * called it ("59th Floor Window Column" is a 2ft x 1ft 7in rect). So a column
 * here is recognised by its name, exactly as the seating and fitting passes
 * already treat it as an obstacle, and it is written back the same way: as a
 * named shape a legacy Room Viewer opens without knowing anything changed.
 *
 * What this adds is measurement. A column's size and position are read off its
 * own outline in double precision — not the cached integer rect — and every
 * change is made by transforming that outline, so "24 in round at 30 ft from
 * the left wall" goes into the file as those numbers and comes back out as
 * the same numbers.
 *
 * Changing a column keeps its look where it can. A resize, turn or move
 * transforms the geometry already there, which keeps the original pen, fill
 * and any detail lines (the stock column's cross). Only a change of *shape*
 * (square to round, say) redraws the outline, because there is no way to
 * scale a rectangle into a circle.
 */

import { appendChild, addRoot, deleteNode, indexDocument, moveNode, orientedExtent, renameNode, resizeNode, rotateNode } from './edit.js';
import { planBody } from './plan-skeleton.js';
import { walk, type Point, type RVDocument, type RVNode } from './rv.js';
import { createShape, type OutlineRun } from './synthesize.js';

/** Names that mean a structural column, as the rest of the app reads them. */
export const COLUMN_NAME = /\b(column|columns|pillar|pilaster|post)\b/i;

export type ColumnShape = 'rect' | 'round' | 'polygon';

/** A column as a person describes one. Lengths in logical units (tenths of an inch). */
export interface ColumnSpec {
  name?: string;
  shape: ColumnShape;
  /** Width across; the diameter of a round column; across the flats of a polygon. */
  width: number;
  /** Depth of a rectangular column. Ignored for round and polygon. */
  depth?: number;
  /** Number of sides of a polygon column, 3 to 24. */
  sides?: number;
  /** Centre of the column on the plan. */
  x: number;
  y: number;
  /** Turn in degrees, counter-clockwise in plan coordinates. */
  rotation?: number;
}

export interface ColumnInfo {
  id: number;
  name: string;
  /** `custom` is a column whose outline is none of the three regular shapes. */
  shape: ColumnShape | 'custom';
  width: number;
  depth: number;
  sides?: number;
  /** Centre, in plan coordinates, to double precision. */
  x: number;
  y: number;
  /** Degrees, normalised to (-180, 180]. */
  rotation: number;
  /** Plan area of the footprint, square logical units. */
  area: number;
}

export interface ColumnEdit {
  ok: boolean;
  reason?: string;
  /** Ids of columns this created; a reshape replaces the object, so its id changes. */
  created?: number[];
}

/** Narrowest column worth drawing: half an inch. */
const MIN_SIZE = 5;
/** Widest: 100 ft. Larger than that is a room, not a column. */
const MAX_SIZE = 12_000;
/** Cubic Bézier handle length for a quarter circle. */
const QUARTER_HANDLE = (4 / 3) * Math.tan(Math.PI / 8);

// ---------------------------------------------------------------------------
// Outlines
// ---------------------------------------------------------------------------

/**
 * A circle as four cubic arcs, which is how Room Viewer's own stock column is
 * drawn. A quarter-circle cubic is off the true circle by 0.027% of the radius
 * at worst: three thousandths of an inch on a 24 in column.
 */
export function roundColumnOutline(diameter: number): OutlineRun[] {
  const r = diameter / 2;
  const k = QUARTER_HANDLE * r;
  const runs: OutlineRun[] = [];
  for (let q = 0; q < 4; q++) {
    const a = (q * Math.PI) / 2;
    const b = a + Math.PI / 2;
    const p0 = { x: r * Math.cos(a), y: r * Math.sin(a) };
    const p3 = { x: r * Math.cos(b), y: r * Math.sin(b) };
    runs.push({
      curve: [
        p0,
        { x: p0.x - k * Math.sin(a), y: p0.y + k * Math.cos(a) },
        { x: p3.x + k * Math.sin(b), y: p3.y - k * Math.cos(b) },
        p3,
      ].map(clean),
    });
  }
  return runs;
}

/** A regular polygon, sized across its flats with one flat facing +x. */
export function polygonColumnOutline(acrossFlats: number, sides: number): OutlineRun[] {
  const n = Math.round(sides);
  const circumradius = acrossFlats / 2 / Math.cos(Math.PI / n);
  const points: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const angle = Math.PI / n + ((i % n) * 2 * Math.PI) / n;
    points.push(clean({ x: circumradius * Math.cos(angle), y: circumradius * Math.sin(angle) }));
  }
  return [points];
}

export function rectColumnOutline(width: number, depth: number): OutlineRun[] {
  const hw = width / 2;
  const hd = depth / 2;
  return [
    {
      rect: [
        { x: -hw, y: -hd },
        { x: hw, y: -hd },
        { x: hw, y: hd },
        { x: -hw, y: hd },
      ],
    },
  ];
}

function rotateRuns(runs: OutlineRun[], degrees: number): OutlineRun[] {
  if (!degrees) return runs;
  const t = (degrees * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const turn = (p: Point): Point => clean({ x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos });
  return runs.map((run) =>
    Array.isArray(run) ? run.map(turn) : 'curve' in run ? { curve: run.curve.map(turn) } : { rect: run.rect.map(turn) },
  );
}

/** Rounds away float dust (1e-12 of a tenth of an inch) so axis-aligned stays exact. */
function clean(p: Point): Point {
  const snap = (v: number): number => (Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(v) : v);
  return { x: snap(p.x), y: snap(p.y) };
}

export function validateColumn(spec: ColumnSpec): string | null {
  if (!['rect', 'round', 'polygon'].includes(spec.shape)) return 'choose square/rectangle, round or polygon';
  if (!Number.isFinite(spec.x) || !Number.isFinite(spec.y)) return 'the column position is not a number';
  if (!(spec.width >= MIN_SIZE && spec.width <= MAX_SIZE)) return 'a column must be between 1/2 in and 100 ft across';
  if (spec.shape === 'rect') {
    const depth = spec.depth ?? spec.width;
    if (!(depth >= MIN_SIZE && depth <= MAX_SIZE)) return 'a column must be between 1/2 in and 100 ft deep';
  }
  if (spec.shape === 'polygon') {
    const sides = spec.sides ?? 8;
    if (!(Number.isInteger(sides) && sides >= 3 && sides <= 24)) return 'a polygon column needs 3 to 24 sides';
  }
  if (spec.rotation != null && !Number.isFinite(spec.rotation)) return 'the rotation is not a number';
  return null;
}

export function columnOutline(spec: ColumnSpec): OutlineRun[] {
  const runs =
    spec.shape === 'round'
      ? roundColumnOutline(spec.width)
      : spec.shape === 'polygon'
        ? polygonColumnOutline(spec.width, spec.sides ?? 8)
        : rectColumnOutline(spec.width, spec.depth ?? spec.width);
  // A round column has no facing; turning one only moves float dust around.
  return spec.shape === 'round' ? runs : rotateRuns(runs, spec.rotation ?? 0);
}

// ---------------------------------------------------------------------------
// Reading columns off a plan
// ---------------------------------------------------------------------------

export function isColumn(node: RVNode): boolean {
  return node.cls === 'RVShape' && COLUMN_NAME.test(node.labels[0] ?? '');
}

/** Points that are actually drawn: an arc's last four, everything else's all. */
function drawnPoints(node: RVNode): Point[] {
  return node.cls === 'RVSegmentArc' && node.points.length >= 4 ? node.points.slice(-4) : node.points;
}

function segmentsOf(node: RVNode, out: RVNode[] = [], depth = 0): RVNode[] {
  if (depth > 64) return out;
  if (node.points.length && node.cls.startsWith('RVSegment')) out.push(node);
  for (const child of node.children) segmentsOf(child, out, depth + 1);
  return out;
}

function geometryOf(node: RVNode): RVNode | null {
  return node.children.find((child) => child.cls === 'RVGeometry') ?? null;
}

function boxOf(points: Point[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (!points.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

function normaliseDegrees(degrees: number): number {
  let d = degrees % 360;
  if (d <= -180) d += 360;
  if (d > 180) d -= 360;
  // A thousandth of a degree is drawing noise, not a decision.
  return Math.abs(d) < 1e-6 ? 0 : Math.round(d * 1e6) / 1e6;
}

/** The regular polygon a closed run describes, if it describes one. */
function regularPolygon(points: Point[]): { sides: number; acrossFlats: number; rotation: number; centre: Point } | null {
  let ring = points;
  if (ring.length >= 2) {
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) ring = ring.slice(0, -1);
  }
  const n = ring.length;
  if (n < 3 || n > 24) return null;
  const centre = {
    x: ring.reduce((s, p) => s + p.x, 0) / n,
    y: ring.reduce((s, p) => s + p.y, 0) / n,
  };
  const radii = ring.map((p) => Math.hypot(p.x - centre.x, p.y - centre.y));
  const r = radii.reduce((s, v) => s + v, 0) / n;
  if (!(r > 0)) return null;
  if (radii.some((v) => Math.abs(v - r) > r * 1e-6)) return null;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    const side = Math.hypot(b.x - a.x, b.y - a.y);
    if (Math.abs(side - 2 * r * Math.sin(Math.PI / n)) > r * 1e-6) return null;
  }
  // The outline put its first vertex at pi/n off the facing.
  const firstAngle = Math.atan2(ring[0]!.y - centre.y, ring[0]!.x - centre.x);
  const facing = ((firstAngle - Math.PI / n) * 180) / Math.PI;
  return { sides: n, acrossFlats: 2 * r * Math.cos(Math.PI / n), rotation: normaliseDegrees(facing % (360 / n)), centre };
}

/**
 * Strips float dust below a millionth of a tenth of an inch, so a 36 in column
 * reads 360 and not 360.00000000000006 after it has been turned.
 */
function tidy(info: ColumnInfo): ColumnInfo {
  const t = (v: number): number => Math.round(v * 1e6) / 1e6;
  return { ...info, width: t(info.width), depth: t(info.depth), x: t(info.x), y: t(info.y), area: t(info.area) };
}

/** Everything about one column, measured off its own outline. */
export function readColumn(node: RVNode): ColumnInfo | null {
  const info = measureColumn(node);
  return info ? tidy(info) : null;
}

function measureColumn(node: RVNode): ColumnInfo | null {
  if (node.cls !== 'RVShape') return null;
  const geometry = geometryOf(node) ?? node;
  const segments = segmentsOf(geometry);
  const points = segments.flatMap(drawnPoints);
  const box = boxOf(points);
  const anchor = node.points[0];
  if (!box || !anchor) return null;

  const name = node.labels[0] ?? 'Column';
  const centreLocal = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
  const base = {
    id: node.id,
    name,
    x: anchor.x + centreLocal.x,
    y: anchor.y + centreLocal.y,
  };
  const width = box.maxX - box.minX;
  const depth = box.maxY - box.minY;

  const arcs = segments.filter((s) => s.cls === 'RVSegmentArc');
  const others = segments.filter((s) => s.cls !== 'RVSegmentArc');
  // Arcs closing on a square box, with at most straight detail lines inside
  // it, is a round column — Room Viewer's stock one is four arcs and a cross.
  if (arcs.length >= 2 && others.every((s) => s.cls === 'RVSegmentLine') && Math.abs(width - depth) <= Math.max(1, width * 0.01)) {
    const diameter = (width + depth) / 2;
    return { ...base, shape: 'round', width: diameter, depth: diameter, rotation: 0, area: (Math.PI * diameter * diameter) / 4 };
  }

  if (segments.length === 1 && segments[0]!.cls !== 'RVSegmentRect' && segments[0]!.cls !== 'RVSegmentArc') {
    const poly = regularPolygon(segments[0]!.points);
    if (poly && poly.sides !== 4) {
      const flats = poly.acrossFlats;
      // A many-sided polygon is a round column drawn as a polyline.
      if (poly.sides >= 24) {
        return { ...base, shape: 'round', width: flats, depth: flats, rotation: 0, area: (Math.PI * flats * flats) / 4 };
      }
      const area = (poly.sides * flats * flats * Math.tan(Math.PI / poly.sides)) / 4;
      return {
        ...base,
        x: anchor.x + poly.centre.x,
        y: anchor.y + poly.centre.y,
        shape: 'polygon',
        sides: poly.sides,
        width: flats,
        depth: flats,
        rotation: poly.rotation,
        area,
      };
    }
  }

  const own = orientedExtent(node);
  if (own) {
    const isPlainRect = segments.length === 1;
    // Report the rectangle the way it reads on the plan: width along its own
    // x axis, rotation the turn of that axis.
    return {
      ...base,
      shape: isPlainRect ? 'rect' : 'custom',
      width: own.width,
      depth: own.height,
      rotation: normaliseDegrees((own.angleRadians * 180) / Math.PI),
      area: own.width * own.height,
    };
  }

  return { ...base, shape: 'custom', width, depth, rotation: 0, area: width * depth };
}

/** Every column on the plan, in drawing order. */
export function listColumns(doc: RVDocument): ColumnInfo[] {
  const out: ColumnInfo[] = [];
  const seen = new Set<RVNode>();
  for (const node of walk(doc)) {
    if (seen.has(node) || !isColumn(node)) continue;
    seen.add(node);
    const info = readColumn(node);
    if (info) out.push(info);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

function buildColumn(doc: RVDocument, spec: ColumnSpec, styleFrom?: RVDocument): { ok: boolean; reason?: string; node?: RVNode } {
  const problem = validateColumn(spec);
  if (problem) return { ok: false, reason: problem };
  return createShape(doc, {
    name: (spec.name ?? '').trim() || 'Column',
    x: spec.x,
    y: spec.y,
    outline: columnOutline(spec),
    styleFrom,
  });
}

function placeNode(doc: RVDocument, node: RVNode): ColumnEdit {
  const host = planBody(doc);
  const added = host ? appendChild(doc, host, node) : addRoot(doc, node);
  return added.ok ? { ok: true, created: [node.id] } : { ok: false, reason: added.reason };
}

/** Adds one column. */
export function addColumn(doc: RVDocument, spec: ColumnSpec): ColumnEdit {
  const built = buildColumn(doc, spec);
  if (!built.ok || !built.node) return { ok: false, reason: built.reason };
  return placeNode(doc, built.node);
}

export interface ColumnGridSpec extends Omit<ColumnSpec, 'x' | 'y'> {
  /** Centre of the first column. */
  x: number;
  y: number;
  columns: number;
  rows: number;
  /** Centre-to-centre spacing along x and y. */
  spacingX: number;
  spacingY: number;
}

/** A structural grid: columns at a fixed bay spacing, the way a building is set out. */
export function addColumnGrid(doc: RVDocument, grid: ColumnGridSpec): ColumnEdit {
  const columns = Math.floor(grid.columns);
  const rows = Math.floor(grid.rows);
  if (!(columns >= 1 && rows >= 1)) return { ok: false, reason: 'a column grid needs at least one column and one row' };
  if (columns * rows > 400) return { ok: false, reason: 'that is more than 400 columns' };
  if ((columns > 1 && !(Math.abs(grid.spacingX) >= MIN_SIZE)) || (rows > 1 && !(Math.abs(grid.spacingY) >= MIN_SIZE))) {
    return { ok: false, reason: 'enter the bay spacing between column centres' };
  }
  const created: number[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const placed = addColumn(doc, {
        ...grid,
        x: grid.x + col * grid.spacingX,
        y: grid.y + row * grid.spacingY,
      });
      if (!placed.ok) return placed;
      created.push(...(placed.created ?? []));
    }
  }
  return { ok: true, created };
}

export interface ColumnPatch {
  name?: string;
  shape?: ColumnShape;
  width?: number;
  depth?: number;
  sides?: number;
  x?: number;
  y?: number;
  rotation?: number;
}

/**
 * Changes one column to the numbers given, leaving the rest as they are.
 *
 * Size, turn and position transform the outline already there. A new shape —
 * or a column whose outline is none of the regular ones and is being given an
 * explicit shape — is redrawn in place at the same centre and with the same
 * name, which replaces the object and so changes its id.
 */
export function updateColumn(doc: RVDocument, node: RVNode, patch: ColumnPatch): ColumnEdit {
  const info = readColumn(node);
  if (!info) return { ok: false, reason: 'that column has no outline to measure' };

  const target = {
    name: patch.name?.trim() || info.name,
    shape: patch.shape ?? (info.shape === 'custom' ? null : info.shape),
    width: patch.width ?? info.width,
    depth: patch.depth ?? info.depth,
    sides: patch.sides ?? info.sides ?? 8,
    x: patch.x ?? info.x,
    y: patch.y ?? info.y,
    rotation: patch.rotation ?? info.rotation,
  };

  const reshape =
    target.shape != null &&
    (target.shape !== info.shape ||
      (target.shape === 'polygon' && target.sides !== info.sides));

  if (reshape) {
    const spec: ColumnSpec = {
      name: target.name,
      shape: target.shape!,
      width: target.width,
      depth: target.shape === 'rect' ? target.depth : undefined,
      sides: target.shape === 'polygon' ? target.sides : undefined,
      x: target.x,
      y: target.y,
      rotation: target.shape === 'round' ? 0 : target.rotation,
    };
    const built = buildColumn(doc, spec);
    if (!built.ok || !built.node) return { ok: false, reason: built.reason };
    const index = indexDocument(doc);
    const parent = index.parentOf.get(node);
    // Same place in the drawing order, so the column keeps its number in lists.
    const at = parent ? parent.slots.findIndex((slot) => slot.node === node) : -1;
    const before = parent ? null : doc.roots[doc.roots.indexOf(node) - 1];
    const removed = deleteNode(doc, index, node);
    if (!removed.ok) return { ok: false, reason: removed.reason };
    const added = parent
      ? appendChild(doc, parent, built.node, at >= 0 ? at : undefined)
      : addRoot(doc, built.node, before ?? undefined);
    if (!added.ok) return { ok: false, reason: added.reason };
    return { ok: true, created: [built.node.id] };
  }

  if (target.name !== info.name) {
    const renamed = renameNode(doc, node, target.name);
    if (!renamed.ok) return { ok: false, reason: renamed.reason };
  }

  const problem = validateColumn({
    shape: info.shape === 'custom' ? 'rect' : info.shape,
    width: target.width,
    depth: target.depth,
    sides: info.sides,
    x: target.x,
    y: target.y,
    rotation: target.rotation,
  });
  if (problem) return { ok: false, reason: problem };

  // 1. Size, measured on the column's own axes. A round column scales evenly
  //    whichever field changed.
  let sx = target.width / info.width;
  let sy = (info.shape === 'round' || info.shape === 'polygon' ? target.width : target.depth) / info.depth;
  if (info.shape === 'round' || info.shape === 'polygon') sy = sx;
  if (Math.abs(sx - 1) > 1e-12 || Math.abs(sy - 1) > 1e-12) {
    // Scale about the column's own centre so it does not drift.
    const anchor = node.points[0]!;
    const offset = { x: info.x - anchor.x, y: info.y - anchor.y };
    if (offset.x || offset.y) {
      const shifted = moveGeometryOrigin(doc, node, offset);
      if (!shifted.ok) return shifted;
    }
    const scaled = info.shape === 'polygon' || info.shape === 'round' ? scaleEvenly(doc, node, sx) : resizeNode(doc, node, sx, sy);
    if (!scaled.ok) return { ok: false, reason: scaled.reason };
    sx = 1;
    sy = 1;
  }

  // 2. Turn about the column's centre.
  const turn = normaliseDegrees(target.rotation - info.rotation);
  if (turn && info.shape !== 'round') {
    const turned = turnAboutCentre(doc, node, (turn * Math.PI) / 180);
    if (!turned.ok) return turned;
  }

  // 3. Move, measured from where the centre is now.
  const now = readColumn(node);
  if (!now) return { ok: false, reason: 'the column lost its outline' };
  const dx = target.x - now.x;
  const dy = target.y - now.y;
  if (dx || dy) {
    const moved = moveNode(doc, node, dx, dy);
    if (!moved.ok) return { ok: false, reason: moved.reason };
  }
  return { ok: true };
}

/**
 * Re-centres a shape's outline on its insertion point without moving it.
 *
 * Library columns are not always drawn about their insertion point, and
 * `resizeNode` / `rotateNode` scale and turn about that point. Shifting the
 * outline so the two coincide first is what keeps the column where it stands.
 */
function moveGeometryOrigin(doc: RVDocument, node: RVNode, offset: Point): ColumnEdit {
  const geometry = geometryOf(node);
  if (!geometry) return { ok: false, reason: 'this column has no outline' };
  // Outline moves by -offset, the insertion point by +offset: nothing visibly
  // moves, but the centre is now the origin of the outline.
  const shifted = shiftOutline(doc, geometry, -offset.x, -offset.y);
  if (!shifted) return { ok: false, reason: 'this column outline cannot be shifted' };
  const moved = moveNode(doc, node, offset.x, offset.y);
  return moved.ok ? { ok: true } : { ok: false, reason: moved.reason };
}

function shiftOutline(doc: RVDocument, geometry: RVNode, dx: number, dy: number): boolean {
  // Children are absolute within the geometry's local frame, so moving each
  // segment moves the outline relative to the insertion point.
  let touched = false;
  for (const child of geometry.children) {
    if (moveNode(doc, child, dx, dy).ok) touched = true;
  }
  return touched;
}

function scaleEvenly(doc: RVDocument, node: RVNode, factor: number): ColumnEdit {
  // `resizeNode` scales on the shape's own rectangle axes, which a polygon or
  // circle does not have; even scaling has no axes, so any frame is right.
  const r = resizeNode(doc, node, factor, factor);
  return r.ok ? { ok: true } : { ok: false, reason: r.reason };
}

function turnAboutCentre(doc: RVDocument, node: RVNode, radians: number): ColumnEdit {
  const info = readColumn(node);
  const anchor = node.points[0];
  if (!info || !anchor) return { ok: false, reason: 'this column has no outline' };
  const offset = { x: info.x - anchor.x, y: info.y - anchor.y };
  if (Math.abs(offset.x) > 1e-9 || Math.abs(offset.y) > 1e-9) {
    const shifted = moveGeometryOrigin(doc, node, offset);
    if (!shifted.ok) return shifted;
  }
  const r = rotateNode(doc, node, radians);
  return r.ok ? { ok: true } : { ok: false, reason: r.reason };
}

// ---------------------------------------------------------------------------
// Measuring against the room
// ---------------------------------------------------------------------------

export interface WallRun {
  start: Point;
  end: Point;
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}

/**
 * Clear distance from a column's face to the nearest wall.
 *
 * Measured from the face, not the centre, because that is the gap a table or a
 * truss leg has to fit through. Round columns subtract their radius; others
 * subtract the distance from centre to the face along the line to the wall,
 * found by sampling the footprint's outline.
 */
export function clearanceToWalls(column: ColumnInfo, walls: WallRun[]): { distance: number; wall: number } | null {
  if (!walls.length) return null;
  let best: { distance: number; wall: number } | null = null;
  const outline = footprintPoints(column);
  walls.forEach((w, index) => {
    let d = Infinity;
    for (const p of outline) d = Math.min(d, distanceToSegment(p, w.start, w.end));
    if (!best || d < best.distance) best = { distance: d, wall: index };
  });
  return best;
}

/** Points around the column's footprint, dense enough to measure a gap to 0.1 in. */
export function footprintPoints(column: ColumnInfo): Point[] {
  const out: Point[] = [];
  const t = (column.rotation * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const place = (x: number, y: number): Point => ({ x: column.x + x * cos - y * sin, y: column.y + x * sin + y * cos });
  if (column.shape === 'round') {
    const r = column.width / 2;
    const n = Math.max(64, Math.ceil((2 * Math.PI * r) / 2));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      out.push({ x: column.x + r * Math.cos(a), y: column.y + r * Math.sin(a) });
    }
    return out;
  }
  if (column.shape === 'polygon' && column.sides) {
    const n = column.sides;
    const R = column.width / 2 / Math.cos(Math.PI / n);
    const corners: Point[] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.PI / n + (i * 2 * Math.PI) / n;
      corners.push(place(R * Math.cos(a), R * Math.sin(a)));
    }
    return densify(corners);
  }
  const hw = column.width / 2;
  const hd = column.depth / 2;
  return densify([place(-hw, -hd), place(hw, -hd), place(hw, hd), place(-hw, hd)]);
}

function densify(corners: Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % corners.length]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 1));
    for (let s = 0; s < steps; s++) out.push({ x: a.x + ((b.x - a.x) * s) / steps, y: a.y + ((b.y - a.y) * s) / steps });
  }
  return out;
}
