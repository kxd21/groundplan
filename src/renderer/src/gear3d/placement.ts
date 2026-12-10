/**
 * Reads a plan's scene into what the 3D view stands up: room walls (with
 * door gaps), the floor, and each placed item with its footprint and the way
 * it faces.
 *
 * Plan scenes carry only drawn outlines, not a turn per item, so the turn and
 * footprint come from the outline itself: the smallest rectangle around it.
 * Which of its four sides is the front is then decided by what the item is.
 * Chairs face the table they sit at, or the stage. Screens, speakers and
 * lecterns face the audience. Cameras, projectors and consoles face the
 * stage. Everything else just lines up with its long side.
 *
 * Everything here is in plan units (tenths of an inch), plan y pointing down
 * the screen.
 */

import type { Scene, ScenePrimitive } from '../../../format/scene.js';
import { gearKind, type GearKind } from './recipes.js';
import { TECH_DRAPE } from '../elevation-profiles.js';

export interface Item3D {
  id: number;
  name: string;
  kind: GearKind;
  /** Footprint centre. */
  x: number;
  y: number;
  /** Size across the front and front to back. */
  w: number;
  d: number;
  /** Plan direction of the front, radians: atan2(dy, dx). */
  facing: number;
  /** Outline points, relative to the centre, unrotated plan frame. */
  outline: Array<[number, number]>;
}

export interface Wall3D {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  thickness: number;
  /** Door gaps along the wall, as fractions 0..1 from (x0, y0). */
  gaps: Array<[number, number]>;
  /** Unit normal toward the outside of the room, when the plan shows it. */
  out?: [number, number];
}

/** A hole cut in a drape run for a screen, measured along the run. */
export interface DrapeOpening {
  /** Distance from the run's start to the screen's centre, plan units. */
  at: number;
  width: number;
  /** Screen bottom and top above the floor, plan units. */
  bottom: number;
  top: number;
  /** True when no screen is placed and one is implied by a projector aimed here. */
  implied: boolean;
}

/**
 * Pipe and drape sections joined end to end, drawn as one straight run.
 * `joints` are upright positions from start to end; each section is the span
 * between two neighbouring joints and keeps its own item id for selection.
 */
export interface DrapeRun {
  joints: P[];
  sectionIds: number[];
  sectionNames: string[];
  openings: DrapeOpening[];
  /** Short tech drape (masking a tech table): never carries screens. */
  tech: boolean;
}

export interface Room3D {
  walls: Wall3D[];
  /** Air walls and partitions inside the room (see readArchitecture). */
  partitions: Wall3D[];
  /** Loose drawing that stays on the floor. */
  floorLines: Array<[P, P]>;
  items: Item3D[];
  /** Pipe and drape, joined into runs (their sections are not in `items`). */
  drapes: DrapeRun[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Centre of the stage (risers, else screens and lecterns), when there is one. */
  stage: [number, number] | null;
  /** Centre of the seating, when there is any. */
  audience: [number, number] | null;
}

const DEFAULT_WALL = 40; // 4 in

type P = [number, number];

export function convexHull(points: P[]): P[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: P[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: P[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

export interface Rect {
  cx: number;
  cy: number;
  angle: number;
  len: number;
  wid: number;
}

/** Smallest-area rectangle around the points: centre, size along `angle` and across it. */
export function minAreaRect(points: P[]): Rect {
  const hull = convexHull(points);
  if (hull.length < 3) {
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, angle: 0, len: x1 - x0, wid: y1 - y0 };
  }
  let best = { area: Infinity, cx: 0, cy: 0, angle: 0, len: 0, wid: 0 };
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const p of hull) {
      const u = p[0] * c + p[1] * s;
      const v = -p[0] * s + p[1] * c;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    const area = (u1 - u0) * (v1 - v0);
    // Prefer square-to-the-plan rectangles when areas tie (most gear is).
    const tie = Math.abs(area - best.area) < best.area * 1e-6;
    const squarer = Math.abs(Math.sin(angle * 2)) < Math.abs(Math.sin(best.angle * 2));
    if (best.area === Infinity || area < best.area - best.area * 1e-6 || (tie && squarer)) {
      const um = (u0 + u1) / 2;
      const vm = (v0 + v1) / 2;
      best = { area, cx: um * c - vm * s, cy: um * s + vm * c, angle, len: u1 - u0, wid: v1 - v0 };
    }
  }
  return { cx: best.cx, cy: best.cy, angle: best.angle, len: best.len, wid: best.wid };
}

function pointsOf(prim: ScenePrimitive): P[] {
  const out: P[] = [];
  for (let i = 0; i + 1 < prim.pts.length; i += 2) out.push([prim.pts[i]!, prim.pts[i + 1]!]);
  return out;
}

/** A cubic Bezier chain [p0, c1, c2, p1, c1, c2, p2, …] as points along it. */
function flattenBezier(pts: P[]): P[] {
  if (pts.length < 4) return pts;
  const out: P[] = [pts[0]!];
  for (let i = 0; i + 3 < pts.length; i += 3) {
    const [a, b, c, d] = [pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!];
    const steps = Math.max(4, Math.min(24, Math.round(Math.hypot(d[0] - a[0], d[1] - a[1]) / 120)));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      out.push([
        u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
        u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
      ]);
    }
  }
  return out;
}

type Seg = [P, P];

export function segmentsOf(prim: ScenePrimitive): Seg[] {
  let pts = pointsOf(prim);
  if (prim.type === 'bezier') pts = flattenBezier(pts);
  const closed = prim.type === 'polygon';
  const out: Seg[] = [];
  for (let i = 0; i + 1 < pts.length + (closed ? 1 : 0); i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 1) out.push([a, b]);
  }
  return out;
}

/** Distance along the ray from `o` in direction `d` to the nearest segment, or Infinity. */
function rayHit(o: P, d: P, segs: Seg[], skip: Seg | null): number {
  let best = Infinity;
  for (const s of segs) {
    if (s === skip) continue;
    const [a, b] = s;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / den;
    const u = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / den;
    if (t > 0.5 && u >= -1e-6 && u <= 1 + 1e-6 && t < best) best = t;
  }
  return best;
}

/** True when a point lies outside the drawn room: rays from it escape in several directions. */
export function outside(p: P, segs: Seg[], skip: Seg | null): boolean {
  let escapes = 0;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.11;
    if (rayHit(p, [Math.cos(a), Math.sin(a)], segs, skip) === Infinity) escapes++;
  }
  return escapes >= 3;
}

/**
 * True when the space beside a line is room-sized: half the rays leaving the
 * line on that side run at least 4 ft before they hit another. The inside of a drawn object (a truss
 * leg, a table outline) is narrow; a room or a salon is not.
 */
export function roomy(p: P, away: P, segs: Seg[]): boolean {
  // Only rays heading away from the line being tested (along `away`).
  const hits: number[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.11;
    const d: P = [Math.cos(a), Math.sin(a)];
    if (d[0] * away[0] + d[1] * away[1] <= 0.05) continue;
    hits.push(rayHit(p, d, segs, null));
  }
  hits.sort((x, y) => x - y);
  return hits[Math.floor(hits.length / 2)]! >= 480;
}

export interface Architecture {
  walls: Wall3D[];
  /** Lines inside the room: air walls and partitions, drawn see-through. */
  partitions: Wall3D[];
  /** Small or stray drawing on no item: drawn as lines on the floor. */
  floorLines: Seg[];
}

/**
 * Room walls. New plans draw them on the walls layer with a 4″ pen. Room
 * Viewer's own plans (.rs4 and most older .rv4) draw the room as plain
 * hairline lines and arcs on no layer in particular, so those are sorted
 * here: a line with the outside of the room on one side is a wall (arcs make
 * curved walls), a line with room on both sides is an air wall or partition,
 * and small closed shapes and lines out in the open stay on the floor.
 * `doorItems` are outlines of placed door items; they open gaps.
 */
export function readArchitecture(scene: Scene, doorItems: P[][]): Architecture {
  const walls: Wall3D[] = [];
  const partitions: Wall3D[] = [];
  const floorLines: Seg[] = [];
  const doors: P[][] = [...doorItems];
  const loose: Seg[] = [];
  const groups: Seg[][] = [];
  for (const prim of scene.primitives) {
    if (prim.owner || prim.layer === 'annotation' || prim.layer === 'furniture') continue;
    if (prim.type === 'text' || prim.type === 'dimension') continue;
    if (prim.layer === 'walls') {
      if (prim.paperInk) {
        doors.push(pointsOf(prim));
        continue;
      }
      const thickness = Math.max(prim.penWidth ?? DEFAULT_WALL, 10);
      for (const [a, b] of segmentsOf(prim)) walls.push({ x0: a[0], y0: a[1], x1: b[0], y1: b[1], thickness, gaps: [] });
      continue;
    }
    if (prim.layer === 'region') continue;
    const segs = segmentsOf(prim);
    if (segs.length) groups.push(segs);
  }

  // Group loose drawing into clusters that touch end to end (within a foot).
  // A small cluster on its own (a chandelier circle, a taped mark) is not
  // architecture; neither is a line with a free end (a leader to a note).
  const TOUCH = 120;
  const wallSegs: Seg[] = walls.map((w) => [[w.x0, w.y0], [w.x1, w.y1]] as Seg);
  const distToSeg = (p: P, [a, b]: Seg) => {
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const l2 = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2));
    return Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t);
  };
  const ends = (g: Seg[]): P[] => [g[0]![0], g[g.length - 1]![1]];
  const touches = (p: P, segs: Seg[]) => segs.some((s) => distToSeg(p, s) <= TOUCH);
  const parent = groups.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      if (ends(groups[i]!).some((p) => touches(p, groups[j]!)) || ends(groups[j]!).some((p) => touches(p, groups[i]!))) parent[find(i)] = find(j);
    }
  }
  const clusters = new Map<number, number[]>();
  groups.forEach((_, i) => clusters.set(find(i), [...(clusters.get(find(i)) ?? []), i]));
  for (const members of clusters.values()) {
    const segs = members.flatMap((i) => groups[i]!);
    const xs = segs.flatMap(([a, b]) => [a[0], b[0]]);
    const ys = segs.flatMap(([a, b]) => [a[1], b[1]]);
    const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const onWalls = members.some((i) => ends(groups[i]!).some((p) => touches(p, wallSegs)));
    if (!onWalls && size < 20 * 120 && members.length < 6) {
      floorLines.push(...segs);
      continue;
    }
    for (const i of members) {
      const g = groups[i]!;
      const others = [...wallSegs, ...members.filter((j) => j !== i).flatMap((j) => groups[j]!)];
      const closed = Math.hypot(g[0]![0][0] - g[g.length - 1]![1][0], g[0]![0][1] - g[g.length - 1]![1][1]) < 1;
      // A free end (touching nothing) means a leader line or a sketch stroke.
      if (!closed && !ends(g).every((p) => touches(p, others))) floorLines.push(...g);
      else loose.push(...g);
    }
  }
  const all: Seg[] = [...walls.map((w) => [[w.x0, w.y0], [w.x1, w.y1]] as Seg), ...loose];
  for (const seg of loose) {
    const [a, b] = seg;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = -(b[1] - a[1]) / len;
    const ny = (b[0] - a[0]) / len;
    const m: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const step = 60; // 6 in
    // Test a point 6″ either side; the line itself counts as a hit for both.
    // A side is room when it is enclosed and room-sized; the narrow inside
    // of a drawn object (a truss leg drawn as lines) does not count.
    const pl: P = [m[0] + nx * step, m[1] + ny * step];
    const pr: P = [m[0] - nx * step, m[1] - ny * step];
    const left = !outside(pl, all, null) && roomy(pl, [nx, ny], all);
    const right = !outside(pr, all, null) && roomy(pr, [-nx, -ny], all);
    const wall = { x0: a[0], y0: a[1], x1: b[0], y1: b[1], thickness: DEFAULT_WALL, gaps: [] as Array<[number, number]> };
    if (left && right) partitions.push({ ...wall, thickness: 20 });
    else if (left || right) walls.push({ ...wall, out: left ? [-nx, -ny] : [nx, ny] });
    else floorLines.push(seg);
  }
  // A door is a white rectangle laid over a wall: where it crosses, open a gap.
  for (const door of doors) {
    if (door.length < 3) continue;
    for (const wall of walls) {
      const dx = wall.x1 - wall.x0;
      const dy = wall.y1 - wall.y0;
      const len = Math.hypot(dx, dy);
      const ux = dx / len;
      const uy = dy / len;
      let t0 = Infinity;
      let t1 = -Infinity;
      let near = false;
      for (const [px, py] of door) {
        const t = (px - wall.x0) * ux + (py - wall.y0) * uy;
        const off = Math.abs(-(px - wall.x0) * uy + (py - wall.y0) * ux);
        if (off <= wall.thickness * 1.5 + 4 && t > -wall.thickness && t < len + wall.thickness) near = true;
        t0 = Math.min(t0, t);
        t1 = Math.max(t1, t);
      }
      if (!near) continue;
      const a = Math.max(0, t0 / len);
      const b = Math.min(1, t1 / len);
      // Only real gaps: narrower than the wall and wider than a few inches.
      if (b - a > 0.002 && (t1 - t0) > 60 && (t1 - t0) < len * 0.98 && b > 0 && a < 1) wall.gaps.push([a, b]);
    }
  }
  return { walls, partitions, floorLines };
}

/** Groups primitives into placed items, the way the Front/Side views do. */
function readItems(scene: Scene): RawItem[] {
  const byId = new Map<number, RawItem>();
  for (const prim of scene.primitives) {
    if (prim.layer === 'annotation' || prim.layer === 'region') continue;
    if (prim.type === 'text' || prim.type === 'dimension') continue;
    if (!prim.owner || /^(power|signal) run\b/i.test(prim.owner)) continue;
    const id = prim.selectId || prim.nodeId;
    if (!id) continue;
    const entry = byId.get(id) ?? { id, name: prim.owner, pts: [], curves: [] };
    const pts = pointsOf(prim);
    entry.pts.push(...pts);
    if (prim.type === 'bezier') entry.curves.push(pts);
    byId.set(id, entry);
  }
  return [...byId.values()].filter((e) => e.pts.length >= 2);
}

interface RawItem {
  id: number;
  name: string;
  pts: P[];
  /** Bezier pieces; a small circle (a drape upright's base) is two of them. */
  curves: P[][];
}

/** Centres of the small circles drawn in an item (drape upright bases). */
function circleCentres(item: RawItem): P[] {
  const out: P[] = [];
  for (const c of item.curves) {
    if (c.length < 4) continue;
    const xs = c.map((p) => p[0]);
    const ys = c.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    if (Math.max(w, h) > 120) continue; // bigger than a 12-inch base: not an upright
    // A half circle's chord ends are the circle's diameter ends.
    const a = c[0]!;
    const b = c[c.length - 1]!;
    const centre: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!out.some((o) => Math.hypot(o[0] - centre[0], o[1] - centre[1]) < 10)) out.push(centre);
  }
  return out;
}

const FACES_AUDIENCE = new Set<GearKind>(['riser', 'stairs', 'screen', 'flat-panel', 'speaker', 'subwoofer', 'podium']);
// Lights light the stage, so they aim at it like cameras and projectors do.
const FACES_STAGE = new Set<GearKind>(['confidence-monitor', 'camera', 'projector', 'mixer', 'lighting-console', 'moving-light', 'par-light', 'ellipsoidal', 'light-tree']);

export function readRoom(scene: Scene): Room3D {
  const raw = readItems(scene);
  const { walls, partitions, floorLines } = readArchitecture(
    scene,
    raw.filter((r) => gearKind(r.name) === 'door').map((r) => r.pts),
  );

  const shaped = raw.map((r) => {
    const rect = minAreaRect(r.pts);
    return { ...r, rect, kind: gearKind(r.name) };
  });

  const centroid = (list: typeof shaped): P | null => {
    if (!list.length) return null;
    let x = 0;
    let y = 0;
    for (const s of list) {
      x += s.rect.cx;
      y += s.rect.cy;
    }
    return [x / list.length, y / list.length];
  };
  // Chairs turn to dining and classroom tables only: not carts, or the small
  // cocktail and highboy rounds (under 40″) people stand at.
  const tables = shaped.filter(
    (s) => (s.kind === 'table-round' || s.kind === 'table-rect') && !/\bcart\b|\bhigh\s*boy|\bcocktail\b/i.test(s.name) && Math.max(s.rect.len, s.rect.wid) >= 40 * IN,
  );
  const stageLike = shaped.filter((s) => s.kind === 'riser' || s.kind === 'screen' || s.kind === 'podium');
  const stage = centroid(stageLike.filter((s) => s.kind === 'riser').length ? stageLike.filter((s) => s.kind === 'riser') : stageLike);
  // Chairs on a riser are panel seats: they face the audience, and they are
  // not part of it.
  const decks = shaped.filter((s) => s.kind === 'riser');
  const onDeck = (r: Rect): boolean =>
    decks.some((d) => {
      const dx = r.cx - d.rect.cx;
      const dy = r.cy - d.rect.cy;
      const c = Math.cos(d.rect.angle);
      const sn = Math.sin(d.rect.angle);
      return Math.abs(dx * c + dy * sn) <= d.rect.len / 2 && Math.abs(-dx * sn + dy * c) <= d.rect.wid / 2;
    });
  const panel = new Set(shaped.filter((s) => s.kind === 'chair' && onDeck(s.rect)).map((s) => s.id));
  const audience = centroid(shaped.filter((s) => (s.kind === 'chair' && !panel.has(s.id)) || s.kind === 'table-round'));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const w of [...walls, ...partitions]) {
    grow(w.x0, w.y0);
    grow(w.x1, w.y1);
  }
  if (!Number.isFinite(minX) && scene.roomExtent) {
    grow(scene.roomExtent.minX, scene.roomExtent.minY);
    grow(scene.roomExtent.maxX, scene.roomExtent.maxY);
  }
  const roomMid: P = Number.isFinite(minX) ? [(minX + maxX) / 2, (minY + maxY) / 2] : [0, 0];

  const items: Item3D[] = shaped.map((s) => {
    const { rect } = s;
    let target: P | null = null;
    if (s.kind === 'chair' && panel.has(s.id)) {
      target = audience ?? roomMid;
    } else if (s.kind === 'chair') {
      // The nearest table within 3 ft of the chair's edge, else the stage.
      let best = Infinity;
      for (const t of tables) {
        const dist = Math.hypot(t.rect.cx - rect.cx, t.rect.cy - rect.cy) - Math.max(t.rect.len, t.rect.wid) / 2;
        if (dist < best && dist < 360) {
          best = dist;
          target = [t.rect.cx, t.rect.cy];
        }
      }
      if (!target) target = stage;
    } else if (FACES_AUDIENCE.has(s.kind)) {
      target = audience ?? roomMid;
    } else if (FACES_STAGE.has(s.kind)) {
      target = stage ?? roomMid;
    }
    // The four sides of the rectangle, as directions; pick the one that
    // points closest at the target. Without one, the front is the long side.
    let sides = [rect.angle + Math.PI / 2, rect.angle - Math.PI / 2, rect.angle, rect.angle + Math.PI];
    // A screen or panel drawn as a thin bar shows its picture on a long side,
    // even when the audience sits off to one end of it.
    if ((s.kind === 'screen' || s.kind === 'flat-panel') && Math.max(rect.len, rect.wid) > 2 * Math.min(rect.len, rect.wid)) {
      sides = rect.len >= rect.wid ? sides.slice(0, 2) : sides.slice(2);
    }
    let facing = sides[0]!;
    if (target && Math.hypot(target[0] - rect.cx, target[1] - rect.cy) > 1) {
      const want = Math.atan2(target[1] - rect.cy, target[0] - rect.cx);
      let bestDiff = Infinity;
      for (const a of sides) {
        const diff = Math.abs(Math.atan2(Math.sin(a - want), Math.cos(a - want)));
        if (diff < bestDiff) {
          bestDiff = diff;
          facing = a;
        }
      }
    } else if (rect.wid > rect.len) {
      facing = rect.angle;
    }
    // Width runs across the facing direction.
    const alongAngle = Math.abs(Math.sin(facing - rect.angle)) < 0.5;
    let w = alongAngle ? rect.wid : rect.len;
    let d = alongAngle ? rect.len : rect.wid;
    // Some old plans place a screen's front-view symbol (a square face) in
    // plan. Its name still says how wide it is: "Fastfold 15' x 15'".
    if (s.kind === 'screen') {
      const named = /(\d+(?:\.\d+)?)\s*['’]\s*x\s*(\d+(?:\.\d+)?)\s*['’]/i.exec(s.name);
      const nameW = named ? Math.max(Number(named[1]), Number(named[2])) * FT : 0;
      if (nameW > 0 && (w < nameW * 0.7 || d > w * 0.5)) {
        w = nameW;
        d = Math.min(d, 24 * IN);
      }
    }
    return {
      id: s.id,
      name: s.name,
      kind: s.kind,
      x: rect.cx,
      y: rect.cy,
      w,
      d,
      facing,
      outline: convexHull(s.pts).map(([x, y]) => [x - rect.cx, y - rect.cy] as P),
    };
  });

  matchScreens(items);

  for (const it of items) {
    grow(it.x - Math.max(it.w, it.d) / 2, it.y - Math.max(it.w, it.d) / 2);
    grow(it.x + Math.max(it.w, it.d) / 2, it.y + Math.max(it.w, it.d) / 2);
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 1200;
    maxY = 1200;
  }
  const drapes = buildDrapeRuns(raw.filter((r) => gearKind(r.name) === 'drape'), items, audience ?? roomMid);
  return { walls, partitions, floorLines, items: items.filter((it) => it.kind !== 'drape'), drapes, minX, minY, maxX, maxY, stage, audience };
}


/**
 * Screens with the same name are the same screen: old plans mix a plan
 * symbol (a thin bar) with a front-view square of the same screen, which
 * reads as a deep box turned a quarter turn (Scott's CP-Dallas: two 15'
 * screens 28″ deep, two 240″ deep and facing 90° off). Each takes the size of
 * the thinnest one drawn and turns to the side of its own outline nearest
 * that screen's facing.
 */
export function matchScreens(items: Item3D[]): void {
  const groups = new Map<string, Item3D[]>();
  for (const it of items) {
    if (it.kind !== 'screen') continue;
    const key = it.name.trim().toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), it]);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const ref = list.reduce((a, b) => (b.d < a.d ? b : a));
    for (const it of list) {
      if (it === ref || it.d <= ref.d * 1.5) continue;
      let best = it.facing;
      let bestDiff = Infinity;
      for (let k = 0; k < 4; k++) {
        const a = it.facing + (k * Math.PI) / 2;
        const diff = Math.abs(Math.atan2(Math.sin(a - ref.facing), Math.cos(a - ref.facing)));
        if (diff < bestDiff) {
          bestDiff = diff;
          best = a;
        }
      }
      it.facing = Math.atan2(Math.sin(best), Math.cos(best));
      it.w = ref.w;
      it.d = ref.d;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Pipe and drape runs                                                  */
/* ------------------------------------------------------------------ */

const IN = 10; // plan units per inch
const FT = 12 * IN;
/** Uprights this close are one shared upright. */
const JOINT_SNAP = 8 * IN;
/** Bends sharper than this start a new straight leg. */
const MAX_BEND = (20 * Math.PI) / 180;

/** The two upright positions at a drape section's ends. */
function sectionEnds(item: RawItem): [P, P] {
  const circles = circleCentres(item);
  if (circles.length >= 2) {
    let best: [P, P] = [circles[0]!, circles[1]!];
    let far = -1;
    for (const a of circles) {
      for (const b of circles) {
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (d > far) {
          far = d;
          best = [a, b];
        }
      }
    }
    return best;
  }
  const r = minAreaRect(item.pts);
  const c = Math.cos(r.angle);
  const s = Math.sin(r.angle);
  const half = (r.len >= r.wid ? r.len : r.wid) / 2;
  const ux = r.len >= r.wid ? c : -s;
  const uy = r.len >= r.wid ? s : c;
  return [
    [r.cx - ux * half, r.cy - uy * half],
    [r.cx + ux * half, r.cy + uy * half],
  ];
}

/** Chains sections that share an upright, then straightens each leg. */
export function chainDrape(sections: Array<{ id: number; name: string; ends: [P, P] }>): Array<{ joints: P[]; ids: number[]; names: string[] }> {
  const left = [...sections];
  const runs: Array<{ joints: P[]; ids: number[]; names: string[] }> = [];
  const near = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= JOINT_SNAP;
  while (left.length) {
    const first = left.shift()!;
    const run = { joints: [first.ends[0], first.ends[1]], ids: [first.id], names: [first.name] };
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const sec = left[i]!;
        const head = run.joints[0]!;
        const tail = run.joints[run.joints.length - 1]!;
        let added = true;
        if (near(sec.ends[0], tail)) run.joints.push(sec.ends[1]), run.ids.push(sec.id), run.names.push(sec.name);
        else if (near(sec.ends[1], tail)) run.joints.push(sec.ends[0]), run.ids.push(sec.id), run.names.push(sec.name);
        else if (near(sec.ends[1], head)) run.joints.unshift(sec.ends[0]), run.ids.unshift(sec.id), run.names.unshift(sec.name);
        else if (near(sec.ends[0], head)) run.joints.unshift(sec.ends[1]), run.ids.unshift(sec.id), run.names.unshift(sec.name);
        else added = false;
        if (added) {
          left.splice(i, 1);
          grew = true;
          break;
        }
      }
    }
    runs.push(run);
  }
  // Split at real corners, then put every joint of a straight leg exactly on
  // the line between the leg's ends, so joined sections read as one line.
  const out: Array<{ joints: P[]; ids: number[]; names: string[] }> = [];
  for (const run of runs) {
    let start = 0;
    const flush = (end: number) => {
      const joints = run.joints.slice(start, end + 1);
      const a = joints[0]!;
      const b = joints[joints.length - 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const ux = (b[0] - a[0]) / len;
      const uy = (b[1] - a[1]) / len;
      const straight = joints.map((p) => {
        const t = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
        return [a[0] + ux * t, a[1] + uy * t] as P;
      });
      out.push({ joints: straight, ids: run.ids.slice(start, end), names: run.names.slice(start, end) });
      start = end;
    };
    for (let i = 1; i < run.joints.length - 1; i++) {
      const p = run.joints[i - 1]!;
      const q = run.joints[i]!;
      const r = run.joints[i + 1]!;
      const a1 = Math.atan2(q[1] - p[1], q[0] - p[0]);
      const a2 = Math.atan2(r[1] - q[1], r[0] - q[0]);
      const bend = Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)));
      if (bend > MAX_BEND) flush(i);
    }
    flush(run.joints.length - 1);
  }
  return out;
}

type Chain = { joints: P[]; ids: number[]; names: string[] };

/**
 * Old plans often draw a drape line as loose sections: overlapping, a few
 * inches apart, or stopping either side of a screen, without sharing upright
 * circles. Straight runs on the same line join into one when they overlap,
 * when the gap is 4 ft or less, or when a screen stands in the gap (then the
 * screen is cut into the joined run). A section wholly covered by another is
 * the same drape drawn twice and is dropped.
 */
export function mergeCollinear(runs: Chain[], screens: Array<{ x: number; y: number; w: number }>): Chain[] {
  const list = runs.map((r) => ({ joints: [...r.joints], ids: [...r.ids], names: [...r.names] }));
  // Each section's own ends as drawn, so later merges judge overlaps on them
  // and not on the boundaries an earlier merge chose.
  const drawn = new Map<number, [P, P]>();
  for (const r of runs) r.ids.forEach((id, k) => drawn.set(id, [r.joints[k]!, r.joints[k + 1]!]));
  const LINE_OFF = 18 * IN;
  const PARALLEL = Math.sin((6 * Math.PI) / 180);
  const frame = (r: Chain) => {
    const a = r.joints[0]!;
    const b = r.joints[r.joints.length - 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    return {
      a,
      ux,
      uy,
      len,
      along: (p: P) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy,
      off: (p: P) => -(p[0] - a[0]) * uy + (p[1] - a[1]) * ux,
    };
  };
  const joinable = (r0: Chain, q0_: Chain): boolean => {
    // Judge against the longer run's line: a short, slightly skewed section
    // drifts off when its line is carried far past its ends.
    const [r, q] = frame(r0).len >= frame(q0_).len ? [r0, q0_] : [q0_, r0];
    const f = frame(r);
    const g = frame(q);
    if (f.len < 2 * FT || g.len < 2 * FT) return false;
    if (Math.abs(f.ux * g.uy - f.uy * g.ux) > PARALLEL) return false;
    const q0 = q.joints[0]!;
    const q1 = q.joints[q.joints.length - 1]!;
    if (Math.abs(f.off(q0)) > LINE_OFF || Math.abs(f.off(q1)) > LINE_OFF) return false;
    const t0 = Math.min(f.along(q0), f.along(q1));
    const t1 = Math.max(f.along(q0), f.along(q1));
    // Gap between [0, len] and [t0, t1]; negative when they overlap.
    const lo = t0 > f.len ? f.len : t1;
    const hi = t0 > f.len ? t0 : 0;
    const gap = t0 > f.len ? t0 - f.len : -t1;
    // Scott's CP-Dallas drape: 6.5 ft sections stamped on a 10 ft pitch leave
    // 42″ between them; that is one line of drape, not a row of gaps.
    if (gap <= 4 * FT) return true;
    return screens.some((s) => {
      const t = f.along([s.x, s.y]);
      return Math.abs(f.off([s.x, s.y])) <= 3 * FT && t > Math.min(lo, hi) && t < Math.max(lo, hi) && gap <= s.w + 6 * FT;
    });
  };
  const combine = (r: Chain, q: Chain): Chain => {
    // The joined line follows the drawn sections: their summed direction,
    // through the middle of everything drawn.
    const base = frame(r);
    let sx = 0;
    let sy = 0;
    let mx = 0;
    let my = 0;
    let n = 0;
    for (const c of [r, q]) {
      c.ids.forEach((id, k) => {
        const [p0, p1] = drawn.get(id) ?? [c.joints[k]!, c.joints[k + 1]!];
        let dx = p1[0] - p0[0];
        let dy = p1[1] - p0[1];
        if (dx * base.ux + dy * base.uy < 0) (dx = -dx), (dy = -dy);
        sx += dx;
        sy += dy;
        mx += p0[0] + p1[0];
        my += p0[1] + p1[1];
        n += 2;
      });
    }
    const sl = Math.hypot(sx, sy) || 1;
    const ux = sx / sl;
    const uy = sy / sl;
    const f = { a: [mx / n, my / n] as P, ux, uy, along: (p: P) => (p[0] - mx / n) * ux + (p[1] - my / n) * uy };
    const segs: Array<{ t0: number; t1: number; id: number; name: string }> = [];
    for (const c of [r, q]) {
      c.ids.forEach((id, k) => {
        const [p0, p1] = drawn.get(id) ?? [c.joints[k]!, c.joints[k + 1]!];
        const u = f.along(p0);
        const v = f.along(p1);
        segs.push({ t0: Math.min(u, v), t1: Math.max(u, v), id, name: c.names[k]! });
      });
    }
    segs.sort((x, y) => x.t0 - y.t0 || y.t1 - x.t1);
    const kept: typeof segs = [];
    let reach = -Infinity;
    for (const sg of segs) {
      if (sg.t1 <= reach + 1 * IN) continue; // drawn twice
      kept.push(sg);
      reach = Math.max(reach, sg.t1);
    }
    const ts = [kept[0]!.t0];
    for (let k = 0; k < kept.length - 1; k++) {
      const mid = (kept[k]!.t1 + kept[k + 1]!.t0) / 2;
      ts.push(Math.max(mid, ts[ts.length - 1]! + 1 * IN));
    }
    ts.push(Math.max(kept[kept.length - 1]!.t1, ts[ts.length - 1]! + 1 * IN));
    return {
      joints: ts.map((t) => [f.a[0] + f.ux * t, f.a[1] + f.uy * t] as P),
      ids: kept.map((k) => k.id),
      names: kept.map((k) => k.name),
    };
  };
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (joinable(list[i]!, list[j]!)) {
          list[i] = combine(list[i]!, list[j]!);
          list.splice(j, 1);
          changed = true;
          break outer;
        }
      }
    }
  }
  return list;
}

/** Throw ratio from a projector name ("Barco LC w/1.2 Lens"), else a common 1.5. */
export function throwRatio(name: string): number {
  const m = name.match(/(\d+(?:\.\d+)?)\s*(?::\s*1)?\s*(?:lens|throw|tr\b)/i) ?? name.match(/\b(\d\.\d{1,2})\b/);
  const n = m ? Number(m[1]) : NaN;
  return n > 0.2 && n < 10 ? n : 1.5;
}

function screenAspect(name: string): number {
  if (/4\s*[:x×]\s*3/.test(name)) return 4 / 3;
  if (/16\s*[:x×]\s*10/.test(name)) return 16 / 10;
  return 16 / 9;
}

/**
 * Screens in the drape line: placed screen items standing on it, and, where
 * a projector is aimed at the drape with no screen there, the screen it
 * implies (width from throw distance and lens). Neighbouring screens are
 * narrowed so at least a foot of drape stays between them.
 */
function buildDrapeRuns(drapeItems: RawItem[], items: Item3D[], audience: P): DrapeRun[] {
  // Tech drape and regular drape never join into one run: they differ in height.
  const isTech = (d: RawItem) => TECH_DRAPE.test(d.name);
  const screens = items.filter((it) => it.kind === 'screen').map((it) => ({ x: it.x, y: it.y, w: it.w }));
  const chained = [
    ...mergeCollinear(chainDrape(drapeItems.filter((d) => !isTech(d)).map((d) => ({ id: d.id, name: d.name, ends: sectionEnds(d) }))), screens),
    ...mergeCollinear(chainDrape(drapeItems.filter(isTech).map((d) => ({ id: d.id, name: d.name, ends: sectionEnds(d) }))), []),
  ];
  // Run each leg so its left-hand side (the drape's face) is towards the audience.
  for (const c of chained) {
    const a = c.joints[0]!;
    const b = c.joints[c.joints.length - 1]!;
    const nx = -(b[1] - a[1]);
    const ny = b[0] - a[0];
    if (nx * (audience[0] - a[0]) + ny * (audience[1] - a[1]) < 0) {
      c.joints.reverse();
      c.ids.reverse();
      c.names.reverse();
    }
  }
  const runs: DrapeRun[] = chained.map((c) => ({
    joints: c.joints,
    sectionIds: c.ids,
    sectionNames: c.names,
    openings: [],
    tech: c.names.some((n) => TECH_DRAPE.test(n)),
  }));
  // Screens stand with their bottom at 48″, as the Front/Side views draw them.
  const BOTTOM = 48 * IN;

  // Drape that stops a few inches short of a screen standing just past its
  // end leaves a slit of light (Scott's CP-Dallas: 9″ each side). Run the
  // drape on to the screen's edge.
  for (const run of runs) {
    if (run.tech || run.joints.length < 2) continue;
    const a = run.joints[0]!;
    const b = run.joints[run.joints.length - 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < FT) continue;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    let lo0 = 0;
    let hi0 = len;
    for (const it of items) {
      if (it.kind !== 'screen') continue;
      if (Math.abs(-(it.x - a[0]) * uy + (it.y - a[1]) * ux) > 3 * FT) continue;
      const t = (it.x - a[0]) * ux + (it.y - a[1]) * uy;
      const lo = t - it.w / 2;
      const hi = t + it.w / 2;
      if (lo > len && lo - len <= 2 * FT) hi0 = Math.max(hi0, lo);
      else if (hi < 0 && -hi <= 2 * FT) lo0 = Math.min(lo0, hi);
    }
    if (hi0 > len) run.joints[run.joints.length - 1] = [a[0] + ux * hi0, a[1] + uy * hi0];
    if (lo0 < 0) run.joints[0] = [a[0] + ux * lo0, a[1] + uy * lo0];
  }

  for (const run of runs) {
    const a = run.joints[0]!;
    const b = run.joints[run.joints.length - 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < FT || run.tech) continue;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    const along = (x: number, y: number) => (x - a[0]) * ux + (y - a[1]) * uy;
    const off = (x: number, y: number) => -(x - a[0]) * uy + (y - a[1]) * ux;

    for (const it of items) {
      if (it.kind !== 'screen') continue;
      if (Math.abs(off(it.x, it.y)) > 3 * FT) continue;
      const t = along(it.x, it.y);
      if (t < 0 || t > len) continue;
      const h = it.w / screenAspect(it.name);
      run.openings.push({ at: t, width: it.w, bottom: BOTTOM, top: BOTTOM + h, implied: false });
    }
    for (const it of items) {
      if (it.kind !== 'projector') continue;
      const dx = Math.cos(it.facing);
      const dy = Math.sin(it.facing);
      // Where the projector's beam crosses the run's line.
      const denom = dx * -uy + dy * ux;
      if (Math.abs(denom) < 0.2) continue;
      const dist = -off(it.x, it.y) / denom;
      if (dist <= 2 * FT || dist > 120 * FT) continue;
      const hx = it.x + dx * dist;
      const hy = it.y + dy * dist;
      const t = along(hx, hy);
      if (t < 0 || t > len) continue;
      if (run.openings.some((o) => !o.implied && Math.abs(o.at - t) < o.width / 2)) continue;
      const width = Math.min(dist / throwRatio(it.name), 20 * FT);
      const h = width / screenAspect(it.name);
      run.openings.push({ at: t, width, bottom: BOTTOM, top: BOTTOM + h, implied: true });
    }
    run.openings.sort((p, q) => p.at - q.at);
    // Keep a foot of drape between neighbours and at the run's ends.
    for (let i = 0; i < run.openings.length; i++) {
      const o = run.openings[i]!;
      const prev = run.openings[i - 1];
      const next = run.openings[i + 1];
      let room = Math.min(o.at, len - o.at) * 2 - 2 * FT;
      if (prev) room = Math.min(room, (o.at - prev.at) - FT);
      if (next) room = Math.min(room, (next.at - o.at) - FT);
      if (o.implied && o.width > room) {
        const aspect = o.width / (o.top - o.bottom);
        o.width = Math.max(4 * FT, room);
        o.top = o.bottom + o.width / aspect;
      }
    }
  }
  return runs;
}
