/**
 * Finds a room in a vector floor plan by the space its walls enclose.
 *
 * The first reader (outerLoop in pdf-foundation.ts) joined wall lines end to
 * end and walked the outside of the loop. That needs every wall line to meet
 * the next one, so it failed on most real plans:
 *
 *   - a door opening is a gap in the wall line, and the loop never closes;
 *   - CAD corners often miss by a few inches;
 *   - walls drawn as two thin lines (inner and outer face) gave the OUTSIDE of
 *     the building, a wall thickness too big on every side;
 *   - walls drawn as solid filled bands (poché) have no lines at all.
 *
 * This works on the space instead, the way a person reads the drawing:
 *
 *   1. Bridge the gaps: a wall end that stops short is joined to the wall end
 *      across from it (a door) or to the corner both walls point at.
 *   2. Paint the walls into a grid: lines at their pen width, filled bands
 *      solid.
 *   3. Everything reachable from the edge of the page is outside. What is left
 *      and is not wall is inside. Thin enclosed slivers that touch the wall
 *      (the gap between the two faces of a double-line wall) count as wall.
 *   4. Join inside pieces split by a single line (an airwall drawn as a solid
 *      line), keep the biggest, fill the holes furniture leaves, and trace it.
 *
 * The room is returned on the centre of the innermost wall pen, which is what
 * the single-line reader returned, so plans that already worked come out the
 * same. Deterministic: plain geometry and pixel arithmetic, no model.
 */

import type { PdfPoint } from './pdf-vectors.js';
import { dilate, simplifyRing, squareUp, traceOutline } from './raster-room.js';

export interface WallLine {
  a: PdfPoint;
  b: PdfPoint;
  /** Pen width, points. */
  width: number;
}

export interface RoomRegionOptions {
  /** Widest door or corner gap to bridge, points. */
  maxGap: number;
  /** Thickest wall to look through for the inside face, points. */
  maxWall: number;
  /** Smallest room worth returning, square points. */
  minArea: number;
  /** Grid cells per point at most; the grid is capped at ~1600 cells a side. */
  resolution?: number;
}

export interface RoomRegion {
  ring: PdfPoint[];
  area: number;
}

const dist = (a: PdfPoint, b: PdfPoint) => Math.hypot(a.x - b.x, a.y - b.y);

function pointSegment(p: PdfPoint, a: PdfPoint, b: PdfPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-9) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function polygonArea(points: PdfPoint[]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

// ---------------------------------------------------------------------------
// 1. Gaps

interface End {
  p: PdfPoint;
  /** Unit direction pointing out of the line at this end. */
  u: PdfPoint;
  line: number;
}

/**
 * Lines that join a wall end stopping short to whatever it should meet: the
 * facing wall end across a door, the corner both walls point at, or the wall
 * it runs into.
 */
export function bridgeGaps(lines: WallLine[], bands: PdfPoint[][], maxGap: number): WallLine[] {
  const eps = 1.2;
  const touches = (p: PdfPoint, self: number): boolean => {
    for (let i = 0; i < lines.length; i++) {
      if (i === self) continue;
      const l = lines[i]!;
      if (pointSegment(p, l.a, l.b) <= eps + l.width / 2) return true;
    }
    for (const ring of bands) {
      for (let i = 0; i < ring.length; i++) {
        if (pointSegment(p, ring[i]!, ring[(i + 1) % ring.length]!) <= eps) return true;
      }
    }
    return false;
  };
  const ends: End[] = [];
  lines.forEach((l, i) => {
    const len = dist(l.a, l.b);
    if (len < 1e-6) return;
    const ux = (l.b.x - l.a.x) / len;
    const uy = (l.b.y - l.a.y) / len;
    if (!touches(l.a, i)) ends.push({ p: l.a, u: { x: -ux, y: -uy }, line: i });
    if (!touches(l.b, i)) ends.push({ p: l.b, u: { x: ux, y: uy }, line: i });
  });

  const along = Math.cos((8 * Math.PI) / 180);
  const parallel = Math.sin((8 * Math.PI) / 180);
  type Bridge = { cost: number; ends: number[]; lines: WallLine[] };
  const options: Bridge[] = [];
  for (let i = 0; i < ends.length; i++) {
    const e = ends[i]!;
    const pen = lines[e.line]!.width;
    for (let j = i + 1; j < ends.length; j++) {
      const f = ends[j]!;
      if (f.line === e.line) continue;
      const v = { x: f.p.x - e.p.x, y: f.p.y - e.p.y };
      const d = Math.hypot(v.x, v.y);
      const cross = Math.abs(e.u.x * f.u.y - e.u.y * f.u.x);
      if (cross <= parallel) {
        // A door: the two ends face each other along one line.
        if (d > maxGap || d < 1e-6) continue;
        if ((v.x * e.u.x + v.y * e.u.y) / d < along) continue;
        if ((-v.x * f.u.x - v.y * f.u.y) / d < along) continue;
        options.push({ cost: d, ends: [i, j], lines: [{ a: e.p, b: f.p, width: pen }] });
      } else if (cross >= 0.5) {
        // A corner: both walls run on to meet.
        const den = e.u.x * f.u.y - e.u.y * f.u.x;
        const te = (v.x * f.u.y - v.y * f.u.x) / den;
        const tf = (v.x * e.u.y - v.y * e.u.x) / den;
        if (te < -eps || tf < -eps || te > maxGap || tf > maxGap) continue;
        const x = { x: e.p.x + e.u.x * te, y: e.p.y + e.u.y * te };
        options.push({
          cost: Math.max(0, te) + Math.max(0, tf),
          ends: [i, j],
          lines: [
            { a: e.p, b: x, width: pen },
            { a: f.p, b: x, width: lines[f.line]!.width },
          ],
        });
      }
    }
    // A wall that stops short of the wall it runs into.
    let best = Infinity;
    for (let k = 0; k < lines.length; k++) {
      if (k === e.line) continue;
      const l = lines[k]!;
      const rx = l.b.x - l.a.x;
      const ry = l.b.y - l.a.y;
      const den = e.u.x * ry - e.u.y * rx;
      if (Math.abs(den) < 1e-9) continue;
      const wx = l.a.x - e.p.x;
      const wy = l.a.y - e.p.y;
      const t = (wx * ry - wy * rx) / den;
      const s = (wx * e.u.y - wy * e.u.x) / den;
      if (t > eps && t <= maxGap * 0.6 && s >= -0.01 && s <= 1.01) best = Math.min(best, t);
    }
    if (best < Infinity) {
      const x = { x: e.p.x + e.u.x * best, y: e.p.y + e.u.y * best };
      // Costs a little more than a pairing of the same length, so a door or a
      // corner wins over running into whatever happens to be ahead.
      options.push({ cost: best * 1.25, ends: [i], lines: [{ a: e.p, b: x, width: pen }] });
    }
  }
  options.sort((a, b) => a.cost - b.cost);
  const used = new Set<number>();
  const out: WallLine[] = [];
  for (const o of options) {
    if (o.ends.some((i) => used.has(i))) continue;
    o.ends.forEach((i) => used.add(i));
    out.push(...o.lines);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2–4. The grid

interface Grid {
  w: number;
  h: number;
  s: number;
  x0: number;
  y0: number;
}

function paintLine(mask: Uint8Array, g: Grid, a: PdfPoint, b: PdfPoint, pen: number): void {
  const r = Math.max(0.5, (pen * g.s) / 2);
  const ax = (a.x - g.x0) * g.s;
  const ay = (a.y - g.y0) * g.s;
  const bx = (b.x - g.x0) * g.s;
  const by = (b.y - g.y0) * g.s;
  const len = Math.hypot(bx - ax, by - ay);
  const steps = Math.max(1, Math.ceil(len * 2));
  const ri = Math.ceil(r);
  for (let k = 0; k <= steps; k++) {
    const cx = ax + ((bx - ax) * k) / steps;
    const cy = ay + ((by - ay) * k) / steps;
    for (let dy = -ri; dy <= ri; dy++) {
      for (let dx = -ri; dx <= ri; dx++) {
        if (dx * dx + dy * dy > r * r + 0.5) continue;
        const x = Math.round(cx + dx);
        const y = Math.round(cy + dy);
        if (x >= 0 && y >= 0 && x < g.w && y < g.h) mask[y * g.w + x] = 1;
      }
    }
  }
}

/** Even-odd scanline fill of one filled path's rings. */
function paintFill(mask: Uint8Array, g: Grid, rings: PdfPoint[][]): void {
  const edges: Array<[number, number, number, number]> = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!;
      const q = ring[(i + 1) % ring.length]!;
      edges.push([(p.x - g.x0) * g.s, (p.y - g.y0) * g.s, (q.x - g.x0) * g.s, (q.y - g.y0) * g.s]);
    }
  }
  for (let y = 0; y < g.h; y++) {
    const cy = y + 0.5;
    const xs: number[] = [];
    for (const [x1, y1, x2, y2] of edges) {
      if (y1 > cy !== y2 > cy) xs.push(x1 + ((cy - y1) * (x2 - x1)) / (y2 - y1));
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.round(xs[k]!));
      const to = Math.min(g.w - 1, Math.round(xs[k + 1]!) - 1);
      for (let x = from; x <= to; x++) mask[y * g.w + x] = 1;
    }
  }
}

/** Labels 4-connected components of `open` cells; -1 where not open. */
function components(open: Uint8Array, w: number, h: number): { label: Int32Array; sizes: number[]; edges: number[] } {
  const label = new Int32Array(open.length).fill(-1);
  const sizes: number[] = [];
  const edges: number[] = [];
  const stack = new Int32Array(open.length);
  for (let start = 0; start < open.length; start++) {
    if (!open[start] || label[start] !== -1) continue;
    const id = sizes.length;
    let top = 0;
    stack[top++] = start;
    label[start] = id;
    let size = 0;
    let edge = 0;
    while (top) {
      const i = stack[--top]!;
      size++;
      const x = i % w;
      const y = (i - x) / w;
      const look = (ok: boolean, j: number) => {
        if (!ok || !open[j]) {
          edge++;
          return;
        }
        if (label[j] === -1) {
          label[j] = id;
          stack[top++] = j;
        }
      };
      look(x > 0, i - 1);
      look(x < w - 1, i + 1);
      look(y > 0, i - w);
      look(y < h - 1, i + w);
    }
    sizes.push(size);
    edges.push(edge);
  }
  return { label, sizes, edges };
}

function erode(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return mask.slice();
  const inverse = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) inverse[i] = mask[i] ? 0 : 1;
  const grown = dilate(inverse, w, h, r);
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = grown[i] ? 0 : 1;
  return out;
}

function fillHoles(region: Uint8Array, w: number, h: number): Uint8Array {
  const outside = new Uint8Array(region.length);
  const stack: number[] = [];
  const push = (i: number) => {
    if (!outside[i] && !region[i]) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < region.length - w) push(i + w);
  }
  const out = new Uint8Array(region.length);
  for (let i = 0; i < out.length; i++) out[i] = outside[i] ? 0 : 1;
  return out;
}

/**
 * The biggest room the walls enclose, or null. `curves` are wall-weight
 * curved paths (a rounded end wall) already flattened to points.
 */
export function findRoomRegion(
  lines: WallLine[],
  bands: PdfPoint[][][],
  curves: Array<{ points: PdfPoint[]; closed: boolean; width: number }>,
  options: RoomRegionOptions,
): RoomRegion | null {
  if (!lines.length && !bands.length && !curves.length) return null;
  const bridges = bridgeGaps(lines, bands.flat(), options.maxGap);
  const all = [...lines, ...bridges];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (p: PdfPoint) => {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  };
  for (const l of all) (grow(l.a), grow(l.b));
  for (const group of bands) for (const ring of group) ring.forEach(grow);
  for (const c of curves) c.points.forEach(grow);
  const pad = 6;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  const span = Math.max(maxX - minX, maxY - minY);
  const s = Math.min(options.resolution ?? 4, 1600 / span);
  const g: Grid = { s, x0: minX, y0: minY, w: Math.ceil((maxX - minX) * s) + 1, h: Math.ceil((maxY - minY) * s) + 1 };
  const n = g.w * g.h;

  const ink = new Uint8Array(n);
  for (const l of all) paintLine(ink, g, l.a, l.b, l.width);
  for (const group of bands) paintFill(ink, g, group);
  for (const c of curves) {
    for (let i = 1; i < c.points.length + (c.closed ? 1 : 0); i++) {
      paintLine(ink, g, c.points[i - 1]!, c.points[i % c.points.length]!, c.width);
    }
  }

  // Outside: everything the page edge reaches without crossing a wall.
  const open = new Uint8Array(n);
  for (let i = 0; i < n; i++) open[i] = ink[i] ? 0 : 1;
  const { label, sizes, edges } = components(open, g.w, g.h);
  const outsideIds = new Set<number>();
  for (let x = 0; x < g.w; x++) {
    outsideIds.add(label[x]!);
    outsideIds.add(label[(g.h - 1) * g.w + x]!);
  }
  for (let y = 0; y < g.h; y++) {
    outsideIds.add(label[y * g.w]!);
    outsideIds.add(label[y * g.w + g.w - 1]!);
  }
  outsideIds.delete(-1);

  // Wall material: ink, plus enclosed slivers no thicker than a wall.
  const maxWallPx = options.maxWall * s;
  const thin = sizes.map((size, id) => !outsideIds.has(id) && (2 * size) / Math.max(1, edges[id]!) <= maxWallPx);
  const material = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const id = label[i]!;
    material[i] = id === -1 || thin[id] ? 1 : 0;
  }
  // The wall band is the material that touches the outside.
  const band = new Uint8Array(n);
  const stack = new Int32Array(n);
  let top = 0;
  for (let i = 0; i < n; i++) {
    if (!material[i] || band[i]) continue;
    const x = i % g.w;
    const y = (i - x) / g.w;
    const outsideNext =
      (x > 0 && outsideIds.has(label[i - 1]!)) ||
      (x < g.w - 1 && outsideIds.has(label[i + 1]!)) ||
      (y > 0 && outsideIds.has(label[i - g.w]!)) ||
      (y < g.h - 1 && outsideIds.has(label[i + g.w]!));
    if (!outsideNext) continue;
    band[i] = 1;
    stack[top++] = i;
    while (top) {
      const j = stack[--top]!;
      const jx = j % g.w;
      const next = [jx > 0 ? j - 1 : -1, jx < g.w - 1 ? j + 1 : -1, j - g.w, j + g.w];
      for (const k of next) {
        if (k < 0 || k >= n || band[k] || !material[k]) continue;
        band[k] = 1;
        stack[top++] = k;
      }
    }
  }

  const inside = new Uint8Array(n);
  for (let i = 0; i < n; i++) inside[i] = !band[i] && !outsideIds.has(label[i]!) ? 1 : 0;
  // Pieces split by one line (an airwall drawn solid) join back up: close by
  // just over the widest pen.
  let widest = 0;
  for (const l of all) widest = Math.max(widest, l.width);
  for (const c of curves) widest = Math.max(widest, c.width);
  const r = Math.max(1, Math.ceil((widest * s) / 2) + 1);
  const joined = erode(dilate(inside, g.w, g.h, r), g.w, g.h, r);
  // Closing must not spill outside the building.
  for (let i = 0; i < n; i++) if (outsideIds.has(label[i]!)) joined[i] = 0;

  const pieces = components(joined, g.w, g.h);
  let best = -1;
  for (let id = 0; id < pieces.sizes.length; id++) if (best < 0 || pieces.sizes[id]! > pieces.sizes[best]!) best = id;
  if (best < 0) return null;
  let room: Uint8Array = new Uint8Array(n);
  for (let i = 0; i < n; i++) room[i] = pieces.label[i] === best ? 1 : 0;
  room = fillHoles(room, g.w, g.h);

  const area = pieces.sizes[best]! / (s * s);
  if (area < options.minArea) return null;

  // Back out to the centre of the inner wall pen, where single-line plans put
  // the room. Filled walls have no pen: their face is the room's edge.
  let innerPen = 0;
  let penLength = 0;
  for (const l of lines) {
    const len = dist(l.a, l.b);
    innerPen += l.width * len;
    penLength += len;
  }
  const halfPenPx = penLength ? (innerPen / penLength) * s * 0.5 : 0;
  const outward = Math.round(halfPenPx);
  if (outward > 0) room = dilate(room, g.w, g.h, outward);

  const raw = traceOutline(room, g.w, g.h);
  const simple = simplifyRing(raw, Math.max(1, s * 0.75));
  const squared = squareUp(simple, 3, Math.max(1, s * 1.5));
  if (squared.length < 3) return null;
  let ring = squared.map((p) => ({ x: g.x0 + p.x / s, y: g.y0 + p.y / s }));
  if (polygonArea(ring) < 0) ring = ring.reverse();
  return { ring, area };
}
