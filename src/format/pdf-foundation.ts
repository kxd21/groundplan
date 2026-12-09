/**
 * Turns a vector floor plan PDF into the foundation of a show: the room
 * outline at true size, airwall lines, round tables with their chair counts,
 * stage decks, and screens.
 *
 * Everything is deterministic geometry over the page's own paths and text
 * (see pdf-vectors.ts). There is no model and nothing leaves the machine, so
 * the same PDF always builds the same plan.
 *
 * How the scale is found: plans carry dimension strings such as "66 ft 8 in"
 * sitting on, or right beside, the dimension line they describe. Each string
 * is paired with every straight line near it, which proposes a scale, and the
 * scale that most strings agree on wins. A single misread label cannot move
 * the answer, and a plan with no labels just asks for one known length.
 *
 * Results are in plan units (tenths of an inch, y up) about the room's centre,
 * which is how a new plan lays its room out, and also in feet from the room's
 * top-left corner as seen on screen, which is how an assistant addresses it.
 */

import { UNITS_PER_FOOT, UNITS_PER_INCH, parseLength } from './units.js';
import type { PdfPageVectors, PdfPath, PdfPoint, PdfTextRun } from './pdf-vectors.js';
import { findRoomRegion, type WallLine } from './room-regions.js';

export interface FoundationPoint {
  x: number;
  y: number;
}

export interface FoundationScale {
  /** Plan units (0.1 in) per PDF point. 0 when no scale was found. */
  unitsPerPoint: number;
  source: 'dimensions' | 'scale-note' | 'known-length' | 'none';
  /** The labels that agreed, e.g. ["66 ft 8 in", "102 ft 6 in"]. */
  agreeing: string[];
  /** Labels that were read but disagreed with the winner. */
  disagreeing: string[];
  /** Plain sentence for the dialog and for an assistant. */
  note: string;
}

export interface FoundationTable {
  /** Centre, plan units. */
  x: number;
  y: number;
  /** Diameter, plan units, as drawn. */
  diameter: number;
  /** Nearest stock round, inches (30, 36, 48, 60, 66, 72). */
  stockDiameterIn: number;
  seats: number;
  /** Direction of one chair from the centre, degrees counter-clockwise; the rest follow evenly. */
  chairAngle: number;
}

export interface FoundationStage {
  /** Centre, plan units. */
  x: number;
  y: number;
  width: number;
  depth: number;
  /** Degrees counter-clockwise, as stored. */
  rotation: number;
  label?: string;
  decks: number;
}

export interface FoundationScreen {
  x: number;
  y: number;
  /** Screen surface size as labelled, feet (e.g. 9 x 16). */
  heightFt: number;
  widthFt: number;
  /** Direction of the screen's long side, degrees counter-clockwise. */
  rotation: number;
  label: string;
}

export interface FoundationLine {
  a: FoundationPoint;
  b: FoundationPoint;
}

export interface PdfFoundation {
  ok: boolean;
  reason?: string;
  page: { width: number; height: number };
  scale: FoundationScale;
  /** PDF point that becomes the plan origin (the room's centre). */
  anchor: PdfPoint;
  /** Room outline in plan units, counter-clockwise; null if none was found. */
  room: FoundationPoint[] | null;
  roomIsRectangle: boolean;
  roomWidth: number;
  roomDepth: number;
  /** Interior wall-to-wall lines: airwalls and partitions. */
  dividers: FoundationLine[];
  tables: FoundationTable[];
  /** Chairs and rectangular tables that are not part of a round set. */
  items: FoundationItem[];
  stages: FoundationStage[];
  screens: FoundationScreen[];
  /** "Room: Salon 1, 2 & 3" → "Salon 1, 2 & 3", when the page says so. */
  roomName?: string;
  /** Totals the page prints, e.g. "22 Tables of 6", "132 seats", for a cross-check. */
  statedTotals: string[];
  /** Where the PDF page lands on the plan, for the underlay. */
  underlay: { x: number; y: number; width: number; height: number } | null;
}

export interface FoundationOptions {
  /**
   * The real width of the room's outline (left to right on the page), plan
   * units. Used when the page has no dimension labels, or to override them.
   */
  knownRoomWidth?: number;
  /**
   * A room outline the user picked (page points, y up), e.g. by clicking
   * inside a room on a picture of a plan. Replaces the automatic outline.
   */
  room?: PdfPoint[];
  /** Closed drawn shapes inside that room, from a picture (page points, y up). */
  shapes?: PageShape[];
  /** Airwalls found where picked areas meet (page points, y up). */
  dividers?: Array<{ a: PdfPoint; b: PdfPoint }>;
}

/** A closed drawn shape found in a picture, mapped to page points. */
export interface PageShape {
  x: number;
  y: number;
  /** Long and short side, points. */
  w: number;
  h: number;
  /** Long-side direction, degrees counter-clockwise. */
  angle: number;
  /** Filled share of its box: ≈1 rectangle, ≈0.785 circle. */
  fill: number;
}

/** A single placed item: a chair, or a rectangular table. */
export interface FoundationItem {
  kind: 'chair' | 'table';
  x: number;
  y: number;
  /** Plan units; width is the long side. */
  width: number;
  depth: number;
  /** Degrees counter-clockwise; chairs face their table. */
  rotation: number;
}

// ---------------------------------------------------------------------------
// Small geometry

interface Seg {
  a: PdfPoint;
  b: PdfPoint;
  len: number;
  width: number;
  stroke: string;
  path: PdfPath;
}

const dist = (a: PdfPoint, b: PdfPoint) => Math.hypot(a.x - b.x, a.y - b.y);

function pointSegment(p: PdfPoint, a: PdfPoint, b: PdfPoint): { d: number; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-9) return { d: dist(p, a), t: 0 };
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  const c = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(p.x - (a.x + c * dx), p.y - (a.y + c * dy)), t };
}

function bbox(points: PdfPoint[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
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

function insidePolygon(p: PdfPoint, poly: PdfPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function distanceToPolygonEdge(p: PdfPoint, poly: PdfPoint[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    best = Math.min(best, pointSegment(p, poly[i]!, poly[(i + 1) % poly.length]!).d);
  }
  return best;
}

/** Drops the closing duplicate and collinear midpoints. */
function cleanRing(points: PdfPoint[], tolerance: number): PdfPoint[] {
  const ring = points.slice();
  while (ring.length > 1 && dist(ring[0]!, ring[ring.length - 1]!) <= tolerance) ring.pop();
  let changed = true;
  while (changed && ring.length > 3) {
    changed = false;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[(i + ring.length - 1) % ring.length]!;
      const b = ring[i]!;
      const c = ring[(i + 1) % ring.length]!;
      if (dist(a, b) <= tolerance || pointSegment(b, a, c).d <= tolerance) {
        ring.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return ring;
}

/** A closed 4-corner path that is a rectangle: its centre, sides and angle. */
function asRectangle(path: PdfPath): { c: PdfPoint; w: number; h: number; angle: number } | null {
  if (path.curved || !path.closed) return null;
  const ring = cleanRing(path.points, 0.05);
  if (ring.length !== 4) return null;
  const [a, b, c, d] = ring as [PdfPoint, PdfPoint, PdfPoint, PdfPoint];
  const ab = dist(a, b);
  const bc = dist(b, c);
  const cd = dist(c, d);
  const da = dist(d, a);
  if (ab < 0.2 || bc < 0.2) return null;
  if (Math.abs(ab - cd) > 0.08 * Math.max(ab, cd) || Math.abs(bc - da) > 0.08 * Math.max(bc, da)) return null;
  // Right angle at b.
  const dot = (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y);
  if (Math.abs(dot) > 0.08 * ab * bc) return null;
  const long = ab >= bc ? [a, b] : [b, c];
  let angle = (Math.atan2(long[1]!.y - long[0]!.y, long[1]!.x - long[0]!.x) * 180) / Math.PI;
  angle = ((angle % 180) + 180) % 180;
  return { c: { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }, w: Math.max(ab, bc), h: Math.min(ab, bc), angle };
}

/** A closed curved path that is a circle: centre and diameter. */
function asCircle(path: PdfPath): { c: PdfPoint; d: number } | null {
  if (!path.curved || !path.closed || path.points.length < 8) return null;
  const b = bbox(path.points);
  if (b.w < 0.5 || Math.abs(b.w - b.h) > 0.1 * Math.max(b.w, b.h)) return null;
  const c = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  const r = (b.w + b.h) / 4;
  // Every point close to the radius: a rounded square is not a round table.
  for (const p of path.points) if (Math.abs(dist(p, c) - r) > 0.12 * r) return null;
  return { c, d: 2 * r };
}

function segmentsOf(paths: PdfPath[]): Seg[] {
  const out: Seg[] = [];
  for (const path of paths) {
    if (path.curved || !path.stroked) continue;
    const pts = path.points;
    const n = pts.length;
    for (let i = 1; i < n + (path.closed ? 1 : 0); i++) {
      const a = pts[i - 1]!;
      const b = pts[i % n]!;
      const len = dist(a, b);
      if (len < 0.5) continue;
      out.push({ a, b, len, width: path.lineWidth, stroke: path.stroke, path });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Scale

/** A dimension string's real length, plan units, or null if it is not one. */
export function readDimensionLabel(text: string): number | null {
  const cleaned = text
    .replace(/[’′]/g, "'")
    .replace(/[”″]/g, '"')
    .replace(/'\s*-\s*/g, "' ")
    .trim();
  // A bare number is a table number or a seat count, not a length.
  if (!/(ft|feet|foot|'|in\b|inch|"|mm|cm|\dm\b|metre|meter)/i.test(cleaned)) return null;
  const units = parseLength(cleaned, 'imperial');
  return units != null && units > 0 ? units : null;
}

/** "SCALE: 1/8" = 1'-0"" → plan units per point. */
function readScaleNote(texts: PdfTextRun[]): { unitsPerPoint: number; label: string } | null {
  for (const t of texts) {
    const m = t.str
      .replace(/[’′]/g, "'")
      .replace(/[”″]/g, '"')
      .match(/(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+))?\s*(?:"|in)\s*=\s*(\d+(?:\.\d+)?)\s*(?:'|ft)\s*(?:-?\s*0\s*"?)?/i);
    if (!m || !/scale|=/.test(t.str)) continue;
    const paperInches = m[2] ? Number(m[1]) / Number(m[2]) : Number(m[1]);
    const realFeet = Number(m[3]);
    if (!(paperInches > 0) || !(realFeet > 0)) continue;
    // 72 points per paper inch.
    return { unitsPerPoint: (realFeet * UNITS_PER_FOOT) / (paperInches * 72), label: t.str };
  }
  return null;
}

function findScale(texts: PdfTextRun[], segs: Seg[]): FoundationScale & { usedSegments: Set<Seg> } {
  const proposals: Array<{ ratio: number; text: number; seg: Seg }> = [];
  const labels: Array<{ run: PdfTextRun; length: number }> = [];
  for (const run of texts) {
    const length = readDimensionLabel(run.str);
    if (length) labels.push({ run, length });
  }
  labels.forEach(({ run, length }, index) => {
    const reach = run.size * 1.8 + 3;
    for (const seg of segs) {
      if (seg.len < Math.max(run.width * 0.8, 6)) continue;
      const { d, t } = pointSegment(run, seg.a, seg.b);
      if (d > reach || t < 0.15 || t > 0.85) continue;
      proposals.push({ ratio: length / seg.len, text: index, seg });
    }
  });

  const empty = { agreeing: [], disagreeing: labels.map((l) => l.run.str), usedSegments: new Set<Seg>() };
  if (!proposals.length) {
    return { unitsPerPoint: 0, source: 'none', note: 'No dimension labels were found next to lines.', ...empty };
  }

  // The ratio most labels agree on (within 1.5%).
  let best: { ratio: number; texts: Set<number> } = { ratio: 0, texts: new Set() };
  for (const p of proposals) {
    const texts = new Set<number>();
    for (const q of proposals) if (Math.abs(q.ratio - p.ratio) <= 0.015 * p.ratio) texts.add(q.text);
    if (texts.size > best.texts.size || (texts.size === best.texts.size && p.seg.len > 0 && p.ratio < best.ratio)) {
      best = { ratio: p.ratio, texts };
    }
  }
  const winners = proposals.filter((q) => Math.abs(q.ratio - best.ratio) <= 0.015 * best.ratio);
  // Weight long lines more: a 300-point line pins the scale far better than a 20-point one.
  const total = winners.reduce((s, w) => s + w.seg.len, 0);
  const ratio = winners.reduce((s, w) => s + w.ratio * w.seg.len, 0) / total;
  const agreeing = [...best.texts].map((i) => labels[i]!.run.str);
  const disagreeing = labels.filter((_, i) => !best.texts.has(i)).map((l) => l.run.str);
  if (best.texts.size < 2 && labels.length > 2) {
    return {
      unitsPerPoint: 0,
      source: 'none',
      note: 'The dimension labels did not agree on one scale.',
      agreeing: [],
      disagreeing: labels.map((l) => l.run.str),
      usedSegments: new Set(),
    };
  }
  return {
    unitsPerPoint: ratio,
    source: 'dimensions',
    agreeing,
    disagreeing,
    note: `Scale read from ${agreeing.length} dimension label${agreeing.length === 1 ? '' : 's'} (${agreeing
      .slice(0, 3)
      .join(', ')}${agreeing.length > 3 ? ', …' : ''}).`,
    usedSegments: new Set(winners.map((w) => w.seg)),
  };
}

// ---------------------------------------------------------------------------
// Room outline

/** The page border most printouts draw: a closed box around everything. */
function isPageFrame(path: PdfPath, page: { width: number; height: number }): boolean {
  if (!path.closed) return false;
  const b = bbox(path.points);
  return b.w >= page.width * 0.85 || b.h >= page.height * 0.85;
}

/** How dark a #rrggbb colour is, 0 black to 255 white. */
function luma(hex: string): number {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return 255;
  return 0.299 * parseInt(m[1]!, 16) + 0.587 * parseInt(m[2]!, 16) + 0.114 * parseInt(m[3]!, 16);
}

/**
 * Walls are the heaviest marks on a plan: the heaviest stroke weight with
 * real length on the page, and any solid dark bands (filled walls). The room
 * is the biggest space they enclose, with door openings and corners that miss
 * bridged (room-regions.ts). When that finds nothing, the older reader joins
 * the heavy lines at shared corners and walks the outside of the biggest loop.
 */
function findRoom(
  paths: PdfPath[],
  segs: Seg[],
  dimensionSegs: Set<Seg>,
  page: { width: number; height: number },
  unitsPerPoint: number,
): PdfPoint[] | null {
  const candidates = segs.filter((s) => !dimensionSegs.has(s) && !isPageFrame(s.path, page) && !s.path.filled);
  const pageSize = Math.min(page.width, page.height);
  const minArea = pageSize * pageSize * 0.05;
  const feet = (ft: number) => (ft * UNITS_PER_FOOT) / unitsPerPoint;
  const regionOptions = {
    maxGap: unitsPerPoint > 0 ? feet(10) : pageSize * 0.035,
    maxWall: unitsPerPoint > 0 ? feet(3) : pageSize * 0.012,
    minArea,
  };

  // Solid dark fills that are not the page border: walls drawn as bands.
  const groups = new Map<number, PdfPoint[][]>();
  for (const path of paths) {
    if (!path.filled || path.curved || path.points.length < 3 || isPageFrame(path, page)) continue;
    if (luma(path.fill) >= 140) continue;
    const list = groups.get(path.group) ?? [];
    list.push(path.points);
    groups.set(path.group, list);
  }
  const bands = [...groups.values()];

  const byWidth = new Map<number, number>();
  for (const s of candidates) {
    const key = Math.round(s.width * 100) / 100;
    byWidth.set(key, (byWidth.get(key) ?? 0) + s.len);
  }
  const widths = [...byWidth.entries()]
    .filter(([, total]) => total >= pageSize * 0.8)
    .map(([w]) => w)
    .sort((a, b) => b - a);

  for (const w of widths) {
    const heavy = candidates.filter((s) => s.width >= w * 0.9 && s.len >= pageSize * 0.01);
    const lines: WallLine[] = heavy.map((s) => ({ a: s.a, b: s.b, width: s.width }));
    const curves = paths
      .filter((p) => p.curved && p.stroked && !p.filled && p.lineWidth >= w * 0.9 && !isPageFrame(p, page))
      .map((p) => ({ points: p.points, closed: p.closed, width: p.lineWidth }));
    const region = findRoomRegion(lines, bands, curves, regionOptions);
    if (region) return region.ring;
    const ring = outerLoop(heavy, pageSize * 0.012);
    if (ring && Math.abs(polygonArea(ring)) >= minArea) return ring;
  }
  if (bands.length) {
    const region = findRoomRegion([], bands, [], regionOptions);
    if (region) return region.ring;
  }

  // No weight stands out: the largest closed outline on the page that is not the border.
  let best: PdfPoint[] | null = null;
  let bestArea = 0;
  for (const path of paths) {
    if (path.curved || !path.closed || isPageFrame(path, page)) continue;
    const area = Math.abs(polygonArea(path.points));
    if (area > bestArea) {
      bestArea = area;
      best = cleanRing(path.points, 0.5);
    }
  }
  return best && bestArea >= pageSize * pageSize * 0.05 ? best : null;
}

/**
 * Joins line ends that meet within `tol`, splits lines where another ends on
 * them, and returns the outside boundary of the largest connected piece.
 */
function outerLoop(segs: Seg[], tol: number): PdfPoint[] | null {
  if (segs.length < 3) return null;
  // Snap endpoints together.
  const nodes: PdfPoint[] = [];
  const sums: Array<{ x: number; y: number; n: number }> = [];
  const nodeOf = (p: PdfPoint): number => {
    for (let i = 0; i < nodes.length; i++) {
      if (dist(nodes[i]!, p) <= tol) {
        const s = sums[i]!;
        s.x += p.x;
        s.y += p.y;
        s.n++;
        nodes[i] = { x: s.x / s.n, y: s.y / s.n };
        return i;
      }
    }
    nodes.push({ ...p });
    sums.push({ x: p.x, y: p.y, n: 1 });
    return nodes.length - 1;
  };
  let edges: Array<[number, number]> = [];
  for (const s of segs) {
    const i = nodeOf(s.a);
    const j = nodeOf(s.b);
    if (i !== j) edges.push([i, j]);
  }
  // Split edges at nodes that lie on them (T-junctions).
  let split = true;
  let guard = 0;
  while (split && guard++ < 2000) {
    split = false;
    for (let e = 0; e < edges.length; e++) {
      const [i, j] = edges[e]!;
      for (let k = 0; k < nodes.length; k++) {
        if (k === i || k === j) continue;
        const { d, t } = pointSegment(nodes[k]!, nodes[i]!, nodes[j]!);
        if (d <= tol && t > 0.001 && t < 0.999) {
          edges.splice(e, 1, [i, k], [k, j]);
          split = true;
          break;
        }
      }
      if (split) break;
    }
  }
  const key = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const unique = new Map<string, [number, number]>();
  for (const [a, b] of edges) unique.set(key(a, b), [a, b]);
  edges = [...unique.values()];

  const adj = new Map<number, number[]>();
  for (const [a, b] of edges) {
    adj.set(a, [...(adj.get(a) ?? []), b]);
    adj.set(b, [...(adj.get(b) ?? []), a]);
  }
  // Prune dangling ends repeatedly (door swings, stubs).
  let pruned = true;
  while (pruned) {
    pruned = false;
    for (const [n, list] of adj) {
      if (list.length < 2) {
        for (const m of list) adj.set(m, (adj.get(m) ?? []).filter((x) => x !== n));
        adj.delete(n);
        pruned = true;
      }
    }
  }
  if (adj.size < 3) return null;

  // Start at the lowest, then leftmost node: it is on the outside.
  let start = -1;
  for (const n of adj.keys()) {
    const p = nodes[n]!;
    if (start < 0 || p.y < nodes[start]!.y - 1e-6 || (Math.abs(p.y - nodes[start]!.y) <= 1e-6 && p.x < nodes[start]!.x)) start = n;
  }
  // Walk keeping the outside on the right: always take the most clockwise turn.
  const ring: number[] = [start];
  let prevAngle = Math.PI; // arrived heading +x from the left
  let current = start;
  let previous = -1;
  for (let steps = 0; steps < 4 * adj.size + 10; steps++) {
    const options = (adj.get(current) ?? []).filter((n) => n !== previous || (adj.get(current) ?? []).length === 1);
    if (!options.length) return null;
    let best = -1;
    let bestTurn = Infinity;
    for (const n of options) {
      const a = Math.atan2(nodes[n]!.y - nodes[current]!.y, nodes[n]!.x - nodes[current]!.x);
      // Angle measured counter-clockwise from the reverse of where we came from.
      let turn = a - prevAngle;
      while (turn <= 0) turn += 2 * Math.PI;
      while (turn > 2 * Math.PI) turn -= 2 * Math.PI;
      if (turn < bestTurn) {
        bestTurn = turn;
        best = n;
      }
    }
    previous = current;
    current = best;
    prevAngle = Math.atan2(nodes[previous]!.y - nodes[current]!.y, nodes[previous]!.x - nodes[current]!.x);
    if (current === start) break;
    ring.push(current);
  }
  if (current !== start || ring.length < 3) return null;
  const pts = cleanRing(
    ring.map((n) => nodes[n]!),
    tol * 0.5,
  );
  if (pts.length < 3) return null;
  return polygonArea(pts) < 0 ? pts.reverse() : pts;
}

// ---------------------------------------------------------------------------
// Contents

const STOCK_ROUNDS_IN = [30, 36, 42, 48, 54, 60, 66, 72];

function nearestStock(diameterIn: number): number {
  return STOCK_ROUNDS_IN.reduce((best, d) => (Math.abs(d - diameterIn) < Math.abs(best - diameterIn) ? d : best));
}

/** Clusters angles (degrees) that are within `gap` of each other, around the circle. */
function countAngleClusters(angles: number[], gap: number): number {
  return angleClusters(angles, gap).length;
}

/** Mean direction of each cluster of angles, degrees. */
function angleClusters(angles: number[], gap: number): number[] {
  if (!angles.length) return [];
  const sorted = angles.map((a) => ((a % 360) + 360) % 360).sort((a, b) => a - b);
  const groups: number[][] = [[sorted[0]!]];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]! - sorted[i - 1]! > gap) groups.push([]);
    groups[groups.length - 1]!.push(sorted[i]!);
  }
  if (groups.length > 1 && sorted[0]! + 360 - sorted[sorted.length - 1]! <= gap) {
    const first = groups.shift()!;
    groups[groups.length - 1]!.push(...first.map((a) => a + 360));
  }
  return groups.map((g) => (g.reduce((s, a) => s + a, 0) / g.length) % 360);
}

/** The ring's rotation: one chair's direction, averaged over all of them. */
function ringPhase(directions: number[]): number {
  if (!directions.length) return 90;
  const step = 360 / directions.length;
  // Average on the circle of period `step`.
  let x = 0;
  let y = 0;
  for (const d of directions) {
    const a = ((d % step) / step) * 2 * Math.PI;
    x += Math.cos(a);
    y += Math.sin(a);
  }
  const mean = ((Math.atan2(y, x) / (2 * Math.PI)) * step + step) % step;
  return mean;
}

function findTables(paths: PdfPath[], room: PdfPoint[] | null, k: number): FoundationTable[] {
  const ft = UNITS_PER_FOOT / k; // points per foot
  const found: Array<{ c: PdfPoint; d: number }> = [];
  for (const path of paths) {
    const circle = asCircle(path);
    if (!circle) continue;
    if (circle.d < 2.3 * ft || circle.d > 8.5 * ft) continue;
    if (room && !insidePolygon(circle.c, room)) continue;
    const twin = found.find((f) => dist(f.c, circle.c) < 0.6 * ft);
    if (twin) {
      twin.d = Math.max(twin.d, circle.d);
      continue;
    }
    found.push(circle);
  }
  if (!found.length) return [];

  // Chairs: small closed shapes ringed around a table.
  const small: PdfPoint[] = [];
  for (const path of paths) {
    if (!path.closed || path.curved) continue;
    const b = bbox(path.points);
    const size = Math.max(b.w, b.h);
    if (size < 0.6 * ft || size > 3.4 * ft) continue;
    small.push({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });
  }
  const perTable: number[][] = found.map(() => []);
  for (const p of small) {
    let bestIndex = -1;
    let bestGap = Infinity;
    found.forEach((t, i) => {
      const gap = dist(p, t.c) - t.d / 2;
      if (gap > -0.4 * ft && gap < 2.6 * ft && gap < bestGap) {
        bestGap = gap;
        bestIndex = i;
      }
    });
    if (bestIndex < 0) continue;
    const t = found[bestIndex]!;
    perTable[bestIndex]!.push((Math.atan2(p.y - t.c.y, p.x - t.c.x) * 180) / Math.PI);
  }

  return found.map((t, i) => {
    const diameterIn = t.d / ft * 12;
    // A chair's back and seat are drawn as separate pieces at the same angle.
    const directions = angleClusters(perTable[i]!, 14);
    return {
      x: t.c.x,
      y: t.c.y,
      diameter: t.d * k,
      stockDiameterIn: nearestStock(diameterIn),
      seats: directions.length,
      chairAngle: ringPhase(directions),
    };
  });
}

function findStages(
  paths: PdfPath[],
  texts: PdfTextRun[],
  room: PdfPoint[] | null,
  roomRect: { w: number; h: number } | null,
  k: number,
): FoundationStage[] {
  const ft = UNITS_PER_FOOT / k;
  const decks: Array<{ c: PdfPoint; w: number; h: number; angle: number; corners: PdfPoint[] }> = [];
  for (const path of paths) {
    const r = asRectangle(path);
    if (!r) continue;
    if (r.h < 3.5 * ft || r.w > 48 * ft) continue;
    if (roomRect && r.w >= 0.9 * Math.max(roomRect.w, roomRect.h)) continue;
    if (room && !insidePolygon(r.c, room)) continue;
    if (decks.some((d) => dist(d.c, r.c) < 0.3 * ft && Math.abs(d.w - r.w) < 0.3 * ft)) continue;
    decks.push({ ...r, corners: cleanRing(path.points, 0.05) });
  }
  if (!decks.length) return [];

  // Group decks that touch and share an orientation.
  const group = decks.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i]!)));
  const sameAngle = (a: number, b: number) => {
    const d = Math.abs(((a - b) % 90) + 90) % 90;
    return d < 3 || d > 87;
  };
  for (let i = 0; i < decks.length; i++) {
    for (let j = i + 1; j < decks.length; j++) {
      const a = decks[i]!;
      const b = decks[j]!;
      if (!sameAngle(a.angle, b.angle)) continue;
      const reach = (a.w + b.w) / 2 + 0.5 * ft;
      if (dist(a.c, b.c) > reach) continue;
      const touching = a.corners.some((p) => b.corners.some((q) => dist(p, q) < 0.6 * ft)) ||
        a.corners.some((p) => distanceToPolygonEdge(p, b.corners) < 0.4 * ft);
      if (touching) group[find(i)] = find(j);
    }
  }
  const groups = new Map<number, number[]>();
  decks.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]));

  const stages: FoundationStage[] = [];
  for (const members of groups.values()) {
    const all = members.flatMap((i) => decks[i]!.corners);
    const angle = decks[members[0]!]!.angle;
    // Oriented box in the decks' own direction.
    const rad = (angle * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of all) {
      const u = p.x * ux + p.y * uy;
      const v = -p.x * uy + p.y * ux;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const cu = (minU + maxU) / 2;
    const cv = (minV + maxV) / 2;
    const centre = { x: cu * ux - cv * uy, y: cu * uy + cv * ux };
    const along = maxU - minU;
    const across = maxV - minV;
    const area = (along / ft) * (across / ft);
    const label = texts.find(
      (t) => /stage|riser|platform/i.test(t.str) && dist(t, centre) < Math.max(along, across) * 0.75,
    );
    if (!label && (members.length < 2 || area < 64)) continue;
    stages.push({
      x: centre.x,
      y: centre.y,
      // Nearest inch: decks come in whole sizes, and 24' 0.1" reads as noise.
      width: Math.round((along * k) / 10) * 10,
      depth: Math.round((across * k) / 10) * 10,
      rotation: angle,
      label: label?.str,
      decks: members.length,
    });
  }
  return stages;
}

function findScreens(texts: PdfTextRun[], room: PdfPoint[] | null): FoundationScreen[] {
  const out: FoundationScreen[] = [];
  for (const t of texts) {
    const m = t.str.match(/(\d+(?:\.\d+)?)\s*['′]?\s*[x×]\s*(\d+(?:\.\d+)?)\s*['′]?\s*(?:fast[- ]?fold\s*)?screen/i);
    if (!m) continue;
    if (room && !insidePolygon(t, room)) continue;
    const a = Number(m[1]);
    const b = Number(m[2]);
    // Text runs along the screen surface.
    out.push({ x: t.x, y: t.y, heightFt: Math.min(a, b), widthFt: Math.max(a, b), rotation: t.angle, label: t.str });
  }
  return out;
}

/** Parameter along a→b where it crosses c→d, or null. */
function crossing(a: PdfPoint, b: PdfPoint, c: PdfPoint, d: PdfPoint): number | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
  return u >= -1e-6 && u <= 1 + 1e-6 ? t : null;
}

/** Stretches a line both ways until it meets the outline. */
function extendToWalls(a: PdfPoint, b: PdfPoint, ring: PdfPoint[]): [PdfPoint, PdfPoint] {
  const ts: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const t = crossing(a, b, ring[i]!, ring[(i + 1) % ring.length]!);
    if (t != null) ts.push(t);
  }
  const before = ts.filter((t) => t <= 0.5);
  const after = ts.filter((t) => t >= 0.5);
  const t0 = before.length ? Math.max(...before) : 0;
  const t1 = after.length ? Math.min(...after) : 1;
  const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  return [at(t0), at(t1)];
}

function findDividers(segs: Seg[], dimensionSegs: Set<Seg>, room: PdfPoint[], tol: number): Array<[PdfPoint, PdfPoint]> {
  const b = bbox(room);
  const span = Math.min(b.w, b.h);
  const out: Array<[PdfPoint, PdfPoint]> = [];
  for (const s of segs) {
    if (dimensionSegs.has(s) || s.path.filled || /^#(ff|f.)0000$/.test(s.stroke)) continue;
    if (s.len < span * 0.5) continue;
    const endOk = (p: PdfPoint) => distanceToPolygonEdge(p, room) <= tol || !insidePolygon(p, room);
    if (!endOk(s.a) || !endOk(s.b)) continue;
    const mid = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
    if (!insidePolygon(mid, room) || distanceToPolygonEdge(mid, room) <= tol) continue;
    // Clip to the walls: where the line crosses the outline nearest each end.
    const ts: number[] = [];
    for (let i = 0; i < room.length; i++) {
      const t = crossing(s.a, s.b, room[i]!, room[(i + 1) % room.length]!);
      if (t != null) ts.push(t);
    }
    const t0 = Math.max(0, ...ts.filter((t) => t <= 0.5));
    const t1 = Math.min(1, ...ts.filter((t) => t >= 0.5));
    const lerp = (t: number) => ({ x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t });
    const a = lerp(t0);
    const b = lerp(t1);
    if (distanceToPolygonEdge(a, room) > tol || distanceToPolygonEdge(b, room) > tol) continue;
    if (out.some(([p, q]) => (dist(p, a) < tol && dist(q, b) < tol) || (dist(p, b) < tol && dist(q, a) < tol))) continue;
    out.push([a, b]);
  }
  return out;
}

/**
 * Sorts shapes from a picture into round tables (with the chairs around
 * them counted), rectangular tables, and loose chairs that face the nearest
 * table. Positions stay in page points; sizes come back in plan units.
 */
function classifyShapes(
  shapes: PageShape[],
  k: number,
): { tables: FoundationTable[]; items: FoundationItem[] } {
  const ft = UNITS_PER_FOOT / k;
  const rounds: PageShape[] = [];
  const rects: PageShape[] = [];
  const chairs: PageShape[] = [];
  for (const s of shapes) {
    const wFt = s.w / ft;
    const hFt = s.h / ft;
    const square = s.h / s.w > 0.87;
    if (square && s.fill > 0.7 && s.fill < 0.86 && wFt >= 2.3 && wFt <= 8.5) rounds.push(s);
    else if (wFt >= 0.9 && wFt <= 3.2 && hFt >= 0.8) chairs.push(s);
    else if (s.fill > 0.86 && hFt >= 1.4 && wFt >= 3.5 && wFt <= 24) rects.push(s);
  }
  const roundTables: FoundationTable[] = rounds.map((r) => {
    const angles = chairs
      .filter((c) => {
        const gap = dist(c, r) - r.w / 2;
        return gap > -0.4 * ft && gap < 2.6 * ft;
      })
      .map((c) => (Math.atan2(c.y - r.y, c.x - r.x) * 180) / Math.PI);
    return {
      x: r.x,
      y: r.y,
      diameter: r.w * k,
      stockDiameterIn: nearestStock((r.w / ft) * 12),
      seats: countAngleClusters(angles, 14),
      chairAngle: ringPhase(angleClusters(angles, 14)),
    };
  });
  const atRound = (c: PageShape) => rounds.some((r) => dist(c, r) - r.w / 2 < 2.6 * ft);
  const items: FoundationItem[] = [];
  for (const t of rects) {
    items.push({ kind: 'table', x: t.x, y: t.y, width: t.w * k, depth: t.h * k, rotation: t.angle });
  }
  for (const c of chairs) {
    if (atRound(c)) continue;
    // Face the nearest table: the chair's rotation points at the closest edge.
    let facing = 0;
    let best = Infinity;
    for (const t of rects) {
      const rad = (t.angle * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uy = Math.sin(rad);
      const du = (c.x - t.x) * ux + (c.y - t.y) * uy;
      const dv = -(c.x - t.x) * uy + (c.y - t.y) * ux;
      const cu = Math.max(-t.w / 2, Math.min(t.w / 2, du));
      const cv = Math.max(-t.h / 2, Math.min(t.h / 2, dv));
      const near = { x: t.x + cu * ux - cv * uy, y: t.y + cu * uy + cv * ux };
      const d = dist(c, near);
      if (d < best) {
        best = d;
        facing = (Math.atan2(near.y - c.y, near.x - c.x) * 180) / Math.PI;
      }
    }
    items.push({ kind: 'chair', x: c.x, y: c.y, width: c.w * k, depth: c.h * k, rotation: facing });
  }
  return { tables: roundTables, items };
}

// ---------------------------------------------------------------------------

const EMPTY_SCALE: FoundationScale = {
  unitsPerPoint: 0,
  source: 'none',
  agreeing: [],
  disagreeing: [],
  note: '',
};

export function analyzePdfFoundation(page: PdfPageVectors, options: FoundationOptions = {}): PdfFoundation {
  const segs = segmentsOf(page.paths);
  const found = findScale(page.texts, segs);
  const { usedSegments, ...scaleFound } = found;
  let scale: FoundationScale = scaleFound;
  if (!scale.unitsPerPoint) {
    const note = readScaleNote(page.texts);
    if (note) {
      scale = { ...EMPTY_SCALE, unitsPerPoint: note.unitsPerPoint, source: 'scale-note', note: `Scale read from “${note.label}”.` };
    }
  }

  const picked = options.room && options.room.length >= 3 ? options.room.map((p) => ({ ...p })) : null;
  const ring = picked ?? findRoom(page.paths, segs, usedSegments, page, scale.unitsPerPoint);
  const roomName = page.texts
    .map((t) => t.str.match(/^room\s*:\s*(.+)$/i)?.[1]?.trim())
    .find((name): name is string => !!name);
  const statedTotals = page.texts
    .map((t) => t.str)
    .filter((s) => /\b\d+\s+(tables?|seats|chairs|guests|pax)\b/i.test(s));

  if (options.knownRoomWidth && options.knownRoomWidth > 0 && ring) {
    const b = bbox(ring);
    scale = {
      ...EMPTY_SCALE,
      unitsPerPoint: options.knownRoomWidth / b.w,
      source: 'known-length',
      note: 'Scale set from the room width you entered.',
    };
  }

  const base: PdfFoundation = {
    ok: false,
    page: { width: page.width, height: page.height },
    scale,
    anchor: { x: page.width / 2, y: page.height / 2 },
    room: null,
    roomIsRectangle: false,
    roomWidth: 0,
    roomDepth: 0,
    dividers: [],
    tables: [],
    items: [],
    stages: [],
    screens: [],
    roomName,
    statedTotals,
    underlay: null,
  };

  if (!ring) {
    return {
      ...base,
      reason: page.paths.length
        ? 'No room outline was found on this page. Place it as a background and trace the walls instead.'
        : 'This page has no drawn lines; it is probably a scanned image. Place it as a background and trace the walls instead.',
    };
  }
  const rb = bbox(ring);
  // Walls are drawn on the centre of a thick pen, so the outline overshoots
  // the dimension that names it by half a pen at each end. When a labelled
  // dimension line runs the full width or depth, the label wins.
  if (!picked && scale.source === 'dimensions' && usedSegments.size) {
    const fit = (horizontal: boolean) => {
      const side = horizontal ? rb.w : rb.h;
      let best: Seg | null = null;
      for (const seg of usedSegments) {
        const dx = Math.abs(seg.b.x - seg.a.x);
        const dy = Math.abs(seg.b.y - seg.a.y);
        if (horizontal ? dy > dx * 0.02 : dx > dy * 0.02) continue;
        if (Math.abs(seg.len - side) > side * 0.012) continue;
        if (!best || Math.abs(seg.len - side) < Math.abs(best.len - side)) best = seg;
      }
      return best ? best.len / side : 1;
    };
    const fx = fit(true);
    const fy = fit(false);
    if (fx !== 1 || fy !== 1) {
      const cx = (rb.minX + rb.maxX) / 2;
      const cy = (rb.minY + rb.maxY) / 2;
      for (const p of ring) {
        p.x = cx + (p.x - cx) * fx;
        p.y = cy + (p.y - cy) * fy;
      }
      Object.assign(rb, bbox(ring));
    }
  }
  const anchor = { x: (rb.minX + rb.maxX) / 2, y: (rb.minY + rb.maxY) / 2 };
  if (!scale.unitsPerPoint) {
    return {
      ...base,
      anchor,
      reason: 'The room was found, but not its size. Enter the room width to set the scale.',
      roomIsRectangle: ring.length === 4 && !!asRectangle({ ...page.paths[0]!, points: ring, closed: true, curved: false }),
      room: ring.map((p) => ({ x: p.x - anchor.x, y: p.y - anchor.y })),
    };
  }

  const k = scale.unitsPerPoint;
  const toPlan = (p: PdfPoint): FoundationPoint => ({ x: (p.x - anchor.x) * k, y: (p.y - anchor.y) * k });
  const pointsPerFoot = UNITS_PER_FOOT / k;
  const tables = findTables(page.paths, ring, k).map((t) => ({ ...t, ...toPlan(t) }));
  // "22 Tables of 6" printed on the page settles a chair count that a prop
  // drawn beside a table (a laptop, a podium) would otherwise inflate.
  for (const stated of statedTotals) {
    const m = stated.match(/(\d+)\s+(?:round\s+)?tables?\s+of\s+(\d+)/i);
    if (m && Number(m[1]) === tables.length) for (const t of tables) t.seats = Number(m[2]);
  }
  const items: FoundationItem[] = [];
  if (options.shapes?.length) {
    const fromPicture = classifyShapes(options.shapes, k);
    if (!tables.length) tables.push(...fromPicture.tables.map((t) => ({ ...t, ...toPlan(t) })));
    items.push(...fromPicture.items.map((it) => ({ ...it, ...toPlan(it) })));
  }
  const stages = findStages(page.paths, page.texts, ring, { w: rb.w, h: rb.h }, k).map((s) => ({ ...s, ...toPlan(s) }));
  const screens = findScreens(page.texts, ring).map((s) => ({ ...s, ...toPlan(s) }));
  const dividers = [
    ...findDividers(segs, usedSegments, ring, pointsPerFoot * 0.75),
    ...(options.dividers ?? []).map((d) => extendToWalls(d.a, d.b, ring)),
  ].map(([a, b]) => ({ a: toPlan(a), b: toPlan(b) }));
  const roomPlan = ring.map(toPlan);
  const isRect =
    ring.length === 4 &&
    ring.every((p, i) => {
      const q = ring[(i + 1) % 4]!;
      return Math.abs(p.x - q.x) < 0.5 || Math.abs(p.y - q.y) < 0.5;
    });

  return {
    ...base,
    ok: true,
    anchor,
    room: roomPlan,
    roomIsRectangle: isRect,
    roomWidth: rb.w * k,
    roomDepth: rb.h * k,
    dividers,
    tables,
    items,
    stages,
    screens,
    underlay: {
      x: (0 - anchor.x) * k,
      y: (0 - anchor.y) * k,
      width: page.width * k,
      height: page.height * k,
    },
  };
}

/** Seats on every detected table. */
export function foundationSeatCount(f: PdfFoundation): number {
  return f.tables.reduce((s, t) => s + t.seats, 0);
}

/** One-line summary, e.g. "66′ 8″ × 102′ 6″ room, 22 rounds (132 seats), 1 stage". */
export function describeFoundation(f: PdfFoundation): string {
  if (!f.room || !f.scale.unitsPerPoint) return f.reason ?? 'Nothing found.';
  const feet = (u: number) => {
    const inches = Math.round(u / UNITS_PER_INCH);
    const ft = Math.floor(inches / 12);
    const inch = inches - ft * 12;
    return inch ? `${ft}′ ${inch}″` : `${ft}′`;
  };
  const parts = [`${feet(f.roomWidth)} × ${feet(f.roomDepth)} room`];
  if (f.dividers.length) parts.push(`${f.dividers.length} airwall${f.dividers.length === 1 ? '' : 's'}`);
  if (f.tables.length) {
    parts.push(`${f.tables.length} round${f.tables.length === 1 ? '' : 's'} (${foundationSeatCount(f)} seats)`);
  }
  const chairs = f.items.filter((i) => i.kind === 'chair').length;
  const tables = f.items.length - chairs;
  if (tables) parts.push(`${tables} table${tables === 1 ? '' : 's'}`);
  if (chairs) parts.push(`${chairs} chair${chairs === 1 ? '' : 's'}`);
  if (f.stages.length) parts.push(`${f.stages.length} stage${f.stages.length === 1 ? '' : 's'}`);
  if (f.screens.length) parts.push(`${f.screens.length} screen${f.screens.length === 1 ? '' : 's'}`);
  return parts.join(', ');
}
