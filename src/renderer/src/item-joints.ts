/**
 * Joints: where one section of a run locks onto the next.
 *
 * Built for pipe and drape first; the same rules serve any item that is
 * assembled end to end (truss can add itself to `JOINT_FAMILIES`). Items only
 * join their own family: drape locks to drape, never to a truss end.
 *
 * Drape: *
 * A run of drape is built from sections that share their uprights. Room
 * Viewer's "Pipe and Drape" symbol draws each upright as a small circle at
 * either end of the wave, and those circles are the joints: two sections are
 * joined when one section's end circle sits exactly on the other's. A free
 * standing upright is a joint on its own.
 *
 * Joints are read from the drawn geometry, not from a catalogue size, because
 * a placed item is stored already turned and the circles do not sit on the
 * ends of its box (the stock 10ft section's uprights are 2.5″ in from the
 * ends and not on its centre line). Anything that names drape but draws no
 * circles still gets two joints, at the ends of its long axis.
 *
 * Pure geometry, like `snap.ts`, so it can be tested without a renderer.
 */

import { classify } from '../../inventory/classify.js';

export interface Point {
  x: number;
  y: number;
}

/** A family of things that join end to end. */
export type JointFamily = 'drape' | 'truss';

/** The joints of one placed item. */
export interface JointItem {
  id: number;
  family: JointFamily;
  /** One joint for an upright, two for a section. */
  joints: Point[];
  /** True for a free-standing upright (a joint with no drape of its own). */
  upright: boolean;
  /**
   * True for a section whose two joints sit on opposite sides of its long
   * axis. Room Viewer's drape is drawn as a zigzag with an upright at each
   * end of it, one at a low point and one at a high point, about 9 in apart
   * across the run. Laid joint to joint unchanged, such sections climb at
   * about 4°; a straight run mirrors every other one instead.
   */
  staggered?: boolean;
}

/** How close, in screen pixels, a joint has to come before it locks. */
export const JOINT_SNAP_PIXELS = 14;

/** Two joints this close (plan units, 0.2″) are the same upright. */
export const JOINED_EPSILON = 2;

/**
 * True for a placed name that is a drape section or a drape upright.
 *
 * Screen run-off drape, a cart with a skirt and a table skirt all name drape
 * but are not built in runs, so they are left out.
 */
export function isDrapeName(name: string | undefined): boolean {
  if (!name) return false;
  if (/run\s*-?\s*off|\bcart\b|\bskirt/i.test(name)) return false;
  if (!/\bdrape\b|\bupright\b|\bmasking\b/i.test(name)) return false;
  return classify(name).category === 'drape' || /\bpipe\s*(&|and)?\s*drape\b/i.test(name);
}

export function isUprightName(name: string | undefined): boolean {
  return !!name && /\bupright\b|\bbase\s*plate\b/i.test(name) && !/\bpipe\s*(&|and)?\s*drape\b/i.test(name);
}

interface Circle {
  x: number;
  y: number;
  r: number;
}

/**
 * A Bezier that is half a circle: its two end points are a diameter and its
 * two control points stand off the chord on the same side by about 2/3 of the
 * diameter (the 4/3·r rule for a cubic semicircle). Room Viewer draws every
 * circle as two of these.
 */
function semicircle(pts: number[]): Circle | null {
  if (pts.length !== 8) return null;
  const [x0, y0, x1, y1, x2, y2, x3, y3] = pts as [number, number, number, number, number, number, number, number];
  const chord = Math.hypot(x3 - x0, y3 - y0);
  if (!(chord > 0)) return null;
  const ux = (x3 - x0) / chord;
  const uy = (y3 - y0) / chord;
  // Signed distance of each control point off the chord.
  const off1 = (x1 - x0) * -uy + (y1 - y0) * ux;
  const off2 = (x2 - x0) * -uy + (y2 - y0) * ux;
  const want = (4 / 3) * (chord / 2);
  if (Math.sign(off1) !== Math.sign(off2) || off1 === 0) return null;
  if (Math.abs(Math.abs(off1) - want) > want * 0.35 || Math.abs(Math.abs(off2) - want) > want * 0.35) return null;
  // The control points sit straight off each end of the chord.
  const along1 = (x1 - x0) * ux + (y1 - y0) * uy;
  const along2 = (x3 - x2) * ux + (y3 - y2) * uy;
  if (Math.abs(along1) > chord * 0.2 || Math.abs(along2) > chord * 0.2) return null;
  return { x: (x0 + x3) / 2, y: (y0 + y3) / 2, r: chord / 2 };
}

/** A closed run of eight or more points all about the same distance from their middle. */
function ring(pts: number[]): Circle | null {
  const n = pts.length / 2;
  if (n < 8) return null;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i += 2) {
    cx += pts[i]!;
    cy += pts[i + 1]!;
  }
  cx /= n;
  cy /= n;
  let lo = Infinity;
  let hi = 0;
  for (let i = 0; i < pts.length; i += 2) {
    const d = Math.hypot(pts[i]! - cx, pts[i + 1]! - cy);
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }
  if (!(hi > 0) || lo < hi * 0.85) return null;
  return { x: cx, y: cy, r: (lo + hi) / 2 };
}

/** The circles drawn in an item, each counted once however many pieces draw it. */
function circlesOf(primitives: Array<{ type: string; pts: number[] }>): Circle[] {
  const found: Circle[] = [];
  for (const p of primitives) {
    const c = p.type === 'bezier' ? semicircle(p.pts) : p.type === 'polygon' || p.type === 'polyline' ? ring(p.pts) : null;
    if (!c) continue;
    const same = found.find((f) => Math.hypot(f.x - c.x, f.y - c.y) < Math.max(f.r, c.r) * 0.5 && Math.abs(f.r - c.r) < Math.max(f.r, c.r) * 0.3);
    if (!same) found.push(c);
  }
  return found;
}

/**
 * The two ends of an item's long axis, on its middle line.
 *
 * The long axis is the principal axis of every drawn point, which is the
 * length of a drape panel whether it is drawn as a wave, a box or a line.
 */
function axisEnds(primitives: Array<{ type: string; pts: number[] }>): Point[] {
  let n = 0;
  let mx = 0;
  let my = 0;
  for (const p of primitives) {
    for (let i = 0; i + 1 < p.pts.length; i += 2) {
      mx += p.pts[i]!;
      my += p.pts[i + 1]!;
      n++;
    }
  }
  if (n < 2) return [];
  mx /= n;
  my /= n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of primitives) {
    for (let i = 0; i + 1 < p.pts.length; i += 2) {
      const dx = p.pts[i]! - mx;
      const dy = p.pts[i + 1]! - my;
      sxx += dx * dx;
      syy += dy * dy;
      sxy += dx * dy;
    }
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ux = Math.cos(theta);
  const uy = Math.sin(theta);
  let lo = Infinity;
  let hi = -Infinity;
  let plo = Infinity;
  let phi = -Infinity;
  for (const p of primitives) {
    for (let i = 0; i + 1 < p.pts.length; i += 2) {
      const dx = p.pts[i]! - mx;
      const dy = p.pts[i + 1]! - my;
      const along = dx * ux + dy * uy;
      const across = -dx * uy + dy * ux;
      lo = Math.min(lo, along);
      hi = Math.max(hi, along);
      plo = Math.min(plo, across);
      phi = Math.max(phi, across);
    }
  }
  if (!(hi > lo)) return [];
  const mid = (plo + phi) / 2;
  const at = (along: number): Point => ({ x: mx + along * ux - mid * uy, y: my + along * uy + mid * ux });
  return [at(lo), at(hi)];
}

/**
 * How each family recognises its items and finds their joints.
 *
 * `match` is given the placed item's name. `joints` is given the name and the
 * item's drawn primitives in plan coordinates (already turned), and returns
 * its joints in plan coordinates. A truss rule would return `axisEnds` for a
 * straight section, four face middles for a corner block, and so on.
 */
export interface JointRule {
  family: JointFamily;
  match: (name: string) => boolean;
  joints: (name: string, primitives: Array<{ type: string; pts: number[] }>) => { joints: Point[]; upright: boolean };
}

export const JOINT_FAMILIES: JointRule[] = [
  { family: 'drape', match: isDrapeName, joints: (name, prims) => drapeJoints(name, prims) },
  { family: 'truss', match: isTrussName, joints: (name, prims) => ({ joints: trussJoints(name, prims), upright: false }) },
];

/** Exported for other families: the two ends of an item's long axis on its middle line. */
export function longAxisEnds(primitives: Array<{ type: string; pts: number[] }>): Point[] {
  return axisEnds(primitives);
}

/**
 * The joints of one drape item from its drawn primitives (plan coordinates).
 */
export function drapeJoints(
  name: string | undefined,
  primitives: Array<{ type: string; pts: number[] }>,
): { joints: Point[]; upright: boolean } {
  const circles = circlesOf(primitives);
  if (isUprightName(name)) {
    if (circles.length) {
      // The biggest circle is the base; its centre is the pipe.
      const base = circles.reduce((a, b) => (b.r > a.r ? b : a));
      return { joints: [{ x: base.x, y: base.y }], upright: true };
    }
    const ends = axisEnds(primitives);
    if (ends.length === 2) {
      return { joints: [{ x: (ends[0]!.x + ends[1]!.x) / 2, y: (ends[0]!.y + ends[1]!.y) / 2 }], upright: true };
    }
    return { joints: [], upright: true };
  }
  if (circles.length >= 2) {
    // The two uprights are the circles farthest apart.
    let best: [Circle, Circle] | null = null;
    let bestD = -1;
    for (let i = 0; i < circles.length; i++) {
      for (let j = i + 1; j < circles.length; j++) {
        const d = Math.hypot(circles[i]!.x - circles[j]!.x, circles[i]!.y - circles[j]!.y);
        if (d > bestD) {
          bestD = d;
          best = [circles[i]!, circles[j]!];
        }
      }
    }
    if (best) return { joints: best.map((c) => ({ x: c.x, y: c.y })), upright: false };
  }
  return { joints: axisEnds(primitives), upright: false };
}

/**
 * True when a section's joints are a little off its long axis, on opposite
 * sides of it (between 0.5° and 15°). The axis comes from the straight
 * strokes, which are the panel itself; the joint circles would pull it over.
 */
function staggeredJoints(prims: Array<{ type: string; pts: number[] }>, a: Point, b: Point): boolean {
  const strokes = prims.filter((p) => p.type !== 'bezier');
  const ends = axisEnds(strokes.length ? strokes : prims);
  if (ends.length !== 2) return false;
  const axis = Math.atan2(ends[1]!.y - ends[0]!.y, ends[1]!.x - ends[0]!.x);
  const chord = Math.atan2(b.y - a.y, b.x - a.x);
  let off = Math.abs(chord - axis) % Math.PI;
  if (off > Math.PI / 2) off = Math.PI - off;
  const degrees = (off * 180) / Math.PI;
  return degrees > 0.5 && degrees < 15;
}

/**
 * Every jointed item in a draw list (drape, and any other family in
 * `JOINT_FAMILIES`), by selectable id.
 */
export function collectJointItems(
  primitives: Iterable<{ type: string; pts: number[]; selectId: number; owner?: string; visible?: boolean }>,
  rules: JointRule[] = JOINT_FAMILIES,
): Map<number, JointItem> {
  const groups = new Map<number, { name: string; rule: JointRule; prims: Array<{ type: string; pts: number[] }> }>();
  const ruleFor = new Map<string, JointRule | null>();
  for (const p of primitives) {
    if (p.visible === false || !p.owner || p.type === 'text' || p.type === 'dimension') continue;
    let rule = ruleFor.get(p.owner);
    if (rule === undefined) {
      rule = rules.find((r) => r.match(p.owner!)) ?? null;
      ruleFor.set(p.owner, rule);
    }
    if (!rule) continue;
    let g = groups.get(p.selectId);
    if (!g) {
      g = { name: p.owner, rule, prims: [] };
      groups.set(p.selectId, g);
    }
    g.prims.push({ type: p.type, pts: p.pts });
  }
  const out = new Map<number, JointItem>();
  for (const [id, g] of groups) {
    const { joints, upright } = g.rule.joints(g.name, g.prims);
    if (!joints.length) continue;
    const item: JointItem = { id, family: g.rule.family, joints, upright };
    if (!upright && joints.length === 2 && staggeredJoints(g.prims, joints[0]!, joints[1]!)) item.staggered = true;
    out.set(id, item);
  }
  return out;
}

/** Kept for callers that think in drape. */
export type DrapeItem = JointItem;
export const collectDrapeItems = collectJointItems;

/**
 * Where a drag of drape lands when one of its joints comes near another's.
 *
 * Every joint of every moving drape item is tried against every joint of the
 * drape that is staying put; the closest pair within reach wins and the drag
 * is shifted so the two coincide exactly. Returns null when nothing is close,
 * so the ordinary smart snap can take over.
 */
export function snapDrapeJoints(
  items: Map<number, JointItem>,
  selection: number[],
  raw: { dx: number; dy: number },
  viewScale: number,
  pixels = JOINT_SNAP_PIXELS,
): { dx: number; dy: number; joint: Point } | null {
  if (!items.size || !selection.length) return null;
  const selected = new Set(selection);
  const moving: Array<Point & { family: JointFamily }> = [];
  for (const id of selection) {
    const item = items.get(id);
    if (item) for (const j of item.joints) moving.push({ x: j.x, y: j.y, family: item.family });
  }
  if (!moving.length || moving.length > 400) return null;
  const reach = pixels / viewScale;
  let best: { dx: number; dy: number; joint: Point } | null = null;
  let bestD = reach;
  for (const [id, item] of items) {
    if (selected.has(id)) continue;
    for (const t of item.joints) {
      for (const m of moving) {
        if (m.family !== item.family) continue;
        const d = Math.hypot(m.x + raw.dx - t.x, m.y + raw.dy - t.y);
        if (d < bestD) {
          bestD = d;
          best = { dx: t.x - m.x, dy: t.y - m.y, joint: { x: t.x, y: t.y } };
        }
      }
    }
  }
  return best;
}

/** Which of an item's joints are shared with drape that is not in `exclude`. */
export function joinedJoints(items: Map<number, JointItem>, id: number, exclude: Set<number> = new Set([id])): Point[] {
  const item = items.get(id);
  if (!item) return [];
  const out: Point[] = [];
  for (const j of item.joints) {
    let shared = false;
    for (const [other, o] of items) {
      if (other === id || exclude.has(other) || o.family !== item.family) continue;
      if (o.joints.some((k) => Math.hypot(k.x - j.x, k.y - j.y) <= JOINED_EPSILON)) {
        shared = true;
        break;
      }
    }
    if (shared) out.push(j);
  }
  return out;
}

/**
 * The point a drape section turns about when its rotate grip is dragged.
 *
 * A section joined at one end swings about that joint, so the other end opens
 * into an angled run and the joint holds. Joined at both ends, it swings
 * about the end farther from the grab, the one the user is not reaching for.
 * Not joined at all, it turns about its middle like anything else (null).
 */
export function drapePivot(items: Map<number, JointItem>, id: number, grab: Point): { pivot: Point; free: Point | null } | null {
  const item = items.get(id);
  if (!item || item.upright || item.joints.length !== 2) return null;
  const joined = joinedJoints(items, id);
  if (!joined.length) return null;
  let pivot = joined[0]!;
  if (joined.length > 1) {
    const d0 = Math.hypot(joined[0]!.x - grab.x, joined[0]!.y - grab.y);
    const d1 = Math.hypot(joined[1]!.x - grab.x, joined[1]!.y - grab.y);
    pivot = d1 > d0 ? joined[1]! : joined[0]!;
  }
  const free = item.joints.find((j) => j !== pivot) ?? null;
  return { pivot: { x: pivot.x, y: pivot.y }, free: free ? { x: free.x, y: free.y } : null };
}

/** Turns `p` about `pivot` by `degrees`, the same way the rotate edit does. */
export function turnAbout(p: Point, pivot: Point, degrees: number): Point {
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const dx = p.x - pivot.x;
  const dy = p.y - pivot.y;
  return { x: pivot.x + dx * cos - dy * sin, y: pivot.y + dx * sin + dy * cos };
}

/**
 * While a joined section swings about its pivot, lets its free end click onto
 * another joint it passes, so a run can be closed into a corner or a box.
 * Returns the adjusted turn, or the one asked for when nothing is in reach.
 */
export function snapSwing(
  items: Map<number, JointItem>,
  id: number,
  pivot: Point,
  free: Point,
  degrees: number,
  viewScale: number,
): { degrees: number; joint: Point | null } {
  const reach = JOINT_SNAP_PIXELS / viewScale;
  const swung = turnAbout(free, pivot, degrees);
  const length = Math.hypot(free.x - pivot.x, free.y - pivot.y);
  let best: Point | null = null;
  let bestD = reach;
  const family = items.get(id)?.family;
  for (const [other, item] of items) {
    if (other === id || item.family !== family) continue;
    for (const t of item.joints) {
      if (Math.hypot(t.x - pivot.x, t.y - pivot.y) <= JOINED_EPSILON) continue;
      const d = Math.hypot(t.x - swung.x, t.y - swung.y);
      if (d < bestD && Math.abs(Math.hypot(t.x - pivot.x, t.y - pivot.y) - length) < reach) {
        bestD = d;
        best = t;
      }
    }
  }
  if (!best) return { degrees, joint: null };
  const from = Math.atan2(free.y - pivot.y, free.x - pivot.x);
  const to = Math.atan2(best.y - pivot.y, best.x - pivot.x);
  let turn = ((to - from) * 180) / Math.PI;
  while (turn > 180) turn -= 360;
  while (turn < -180) turn += 360;
  return { degrees: turn, joint: { x: best.x, y: best.y } };
}

/**
 * Every drape item joined to `id` through shared joints, `id` included: the
 * whole run it belongs to.
 */
export function connectedRun(items: Map<number, JointItem>, id: number): number[] {
  if (!items.has(id)) return [id];
  const seen = new Set<number>([id]);
  const queue = [id];
  while (queue.length) {
    const current = items.get(queue.shift()!)!;
    for (const [other, item] of items) {
      if (seen.has(other) || item.family !== current.family) continue;
      const touches = item.joints.some((k) =>
        current.joints.some((j) => Math.hypot(k.x - j.x, k.y - j.y) <= JOINED_EPSILON),
      );
      if (touches) {
        seen.add(other);
        queue.push(other);
      }
    }
  }
  return [...seen];
}

/**
 * Where a copy of a section goes to carry the run on past its free end: the
 * offset that puts the copy's near joint on the original's far joint, at the
 * same angle. Null for an upright, or for a section joined at both ends (it
 * has no free end). A section joined at neither end carries on past its
 * second joint.
 */
export function nextSectionOffset(
  items: Map<number, JointItem>,
  id: number,
): { dx: number; dy: number; mirrorAt?: Point } | null {
  const item = items.get(id);
  if (!item || item.upright || item.joints.length !== 2) return null;
  const joined = joinedJoints(items, id);
  const [a, b] = item.joints as [Point, Point];
  const isJoined = (p: Point) => joined.some((j) => Math.hypot(j.x - p.x, j.y - p.y) <= JOINED_EPSILON);
  if (isJoined(a) && isJoined(b)) return null;
  // Carry on away from the joined end; with neither joined, toward the second.
  const [from, to] = isJoined(b) ? [b, a] : [a, b];
  // A staggered section is copied mirrored across its long axis, its near
  // joint put back on `to` afterwards, so the run stays straight.
  return item.staggered
    ? { dx: to.x - from.x, dy: to.y - from.y, mirrorAt: { x: to.x, y: to.y } }
    : { dx: to.x - from.x, dy: to.y - from.y };
}

/**
 * True for a placed name that is a piece of truss built in runs: straight
 * sections, corner blocks and circle-truss arcs. Towers, bases and side or
 * rear views (Room Viewer's "(SV)" and "(RV)" shapes) are left out.
 */
export function isTrussName(name: string | undefined): boolean {
  if (!name) return false;
  if (/\((S|R)V?\)|\btower\b|\bbase\b|\btree\b/i.test(name)) return false;
  return classify(name).category === 'truss';
}

type Prim = { type: string; pts: number[] };

function polylineLength(pts: number[]): number {
  let total = 0;
  for (let i = 2; i + 1 < pts.length; i += 2) total += Math.hypot(pts[i]! - pts[i - 2]!, pts[i + 1]! - pts[i - 1]!);
  return total;
}

/**
 * A corner block's joints: the middle of each face that carries a plate line.
 *
 * The block is drawn as its outer square with a short line just inside every
 * face that takes truss (src/catalog/truss-symbols.ts), so a 2-way corner
 * offers two faces and a 6-way block four, whichever way it is turned.
 */
function blockJoints(prims: Prim[]): Point[] {
  const squares = prims.filter((p) => (p.pts.length === 8 || p.pts.length === 10) && p.type !== 'bezier');
  if (!squares.length) return [];
  const outer = squares.reduce((a, b) => (polylineLength(b.pts) > polylineLength(a.pts) ? b : a));
  const side = polylineLength(outer.pts) / (outer.pts.length === 10 ? 4 : 3);
  if (!(side > 0)) return [];
  const corners: Point[] = [0, 1, 2, 3].map((i) => ({ x: outer.pts[i * 2]!, y: outer.pts[i * 2 + 1]! }));
  const segments = prims.filter((p) => p.pts.length === 4);
  const joints: Point[] = [];
  for (let i = 0; i < 4; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % 4]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(len > 0)) continue;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    // A plate: parallel to this face, a few percent of the side inside it.
    const plated = segments.some((p) => {
      const [x0, y0, x1, y1] = p.pts as [number, number, number, number];
      const along = Math.abs((x1 - x0) * ux + (y1 - y0) * uy);
      const seg = Math.hypot(x1 - x0, y1 - y0);
      if (!(seg > len * 0.3) || along < seg * 0.98) return false;
      const off0 = Math.abs((x0 - a.x) * -uy + (y0 - a.y) * ux);
      const off1 = Math.abs((x1 - a.x) * -uy + (y1 - a.y) * ux);
      return off0 > 0 && off0 < len * 0.08 && Math.abs(off0 - off1) < len * 0.01;
    });
    if (plated) joints.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }
  return joints;
}

/**
 * An open run of evenly spaced points on one circle, as an arc's chords are
 * drawn. The zigzag webbing between them alternates radius and fails this.
 */
function isArcRun(pts: number[]): boolean {
  const n = pts.length / 2;
  if (n < 12) return false;
  const first = { x: pts[0]!, y: pts[1]! };
  const last = { x: pts[pts.length - 2]!, y: pts[pts.length - 1]! };
  if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) return false; // closed: a full ring
  const mi = Math.floor(n / 2) * 2;
  const mid = { x: pts[mi]!, y: pts[mi + 1]! };
  // Circle through first, middle and last points.
  const ax = first.x, ay = first.y, bx = mid.x, by = mid.y, cx = last.x, cy = last.y;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return false;
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);
  for (let i = 0; i + 1 < pts.length; i += 2) {
    if (Math.abs(Math.hypot(pts[i]! - ux, pts[i + 1]! - uy) - r) > r * 0.005 + 0.5) return false;
  }
  return true;
}

/**
 * A circle-truss arc's joints: the two ends of its centre line.
 *
 * The arc's chords are drawn as open polylines that all run from one end to
 * the other; the longest is the outside edge and the shortest the inside
 * edge, and each joint sits halfway between their end points. A full circle
 * has no ends and no joints.
 */
function arcJoints(prims: Prim[]): Point[] {
  const rings = prims.filter((p) => p.type !== 'bezier' && isArcRun(p.pts));
  if (rings.length < 2) return [];
  const sorted = [...rings].sort((a, b) => polylineLength(a.pts) - polylineLength(b.pts));
  const inner = sorted[0]!.pts;
  const outer = sorted[sorted.length - 1]!.pts;
  const n = inner.length;
  const m = outer.length;
  return [
    { x: (inner[0]! + outer[0]!) / 2, y: (inner[1]! + outer[1]!) / 2 },
    { x: (inner[n - 2]! + outer[m - 2]!) / 2, y: (inner[n - 1]! + outer[m - 1]!) / 2 },
  ];
}

/** The joints of one placed truss piece, in plan coordinates. */
export function trussJoints(name: string, prims: Prim[]): Point[] {
  if (/\bcircle truss\b/i.test(name)) return arcJoints(prims);
  if (/\b(corner|block|junction)\b/i.test(name)) return blockJoints(prims);
  return sectionEnds(prims) ?? longAxisEnds(prims);
}

/**
 * A straight section's joints: the middles of the two short sides of its
 * outline, which is the largest closed rectangle it draws. Exact even though
 * the webbing inside would skew a fitted axis.
 */
function sectionEnds(prims: Prim[]): Point[] | null {
  const rects = prims.filter((p) => p.type !== 'bezier' && (p.pts.length === 8 || p.pts.length === 10));
  if (!rects.length) return null;
  const outer = rects.reduce((a, b) => (polylineLength(b.pts) > polylineLength(a.pts) ? b : a));
  const c: Point[] = [0, 1, 2, 3].map((i) => ({ x: outer.pts[i * 2]!, y: outer.pts[i * 2 + 1]! }));
  const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const d01 = Math.hypot(c[1]!.x - c[0]!.x, c[1]!.y - c[0]!.y);
  const d12 = Math.hypot(c[2]!.x - c[1]!.x, c[2]!.y - c[1]!.y);
  if (!(d01 > 0) || !(d12 > 0)) return null;
  return d01 < d12 ? [mid(c[0]!, c[1]!), mid(c[2]!, c[3]!)] : [mid(c[1]!, c[2]!), mid(c[3]!, c[0]!)];
}
