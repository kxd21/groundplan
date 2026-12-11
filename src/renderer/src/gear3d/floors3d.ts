/**
 * Floors in 3D: the slab of each upper floor (with holes where stairs and
 * elevators come through), guard rails round a mezzanine, staircases that
 * climb from one floor to the next, and elevator shafts with their car.
 *
 * Models are built with the same Kit as gear recipes, in metres. Each builder
 * works in a local frame and the caller places it.
 */
import { floorHeight, floorsByHeight, stairPlan, type Floor, type FloorItem } from '../../../format/floors.js';
import { UNITS_PER_INCH } from '../../../format/units.js';
import { FT, IN, Kit } from './kit.js';

/** Plan units (tenths of an inch) to metres. */
const M = IN / UNITS_PER_INCH;
export const SLAB = 10 * IN;
const RAIL = 42 * IN;

type P = [number, number];

/** Everything buildScene needs to stack a multi-floor plan. */
export interface Floors3D {
  /** Floors, lowest first. */
  floors: Floor[];
  /** Item id → its floor's height above the lowest-level datum, plan units. */
  base: ReadonlyMap<number, number>;
  /** Item id → its floor id. */
  floorOf: ReadonlyMap<number, string>;
  /** Stairs and elevators by item id. */
  links: ReadonlyMap<number, FloorItem>;
  /** Floors higher than this (plan units) are left out (the cutaway). Infinity: all. */
  upTo: number;
  /** The floor being edited: an elevator's car waits there. */
  active: string | null;
}

export function floors3d(info: { floors: Floor[]; items: FloorItem[]; active: string | null }, upTo = Infinity): Floors3D | undefined {
  if (info.floors.length < 2) return undefined;
  const level = new Map(info.floors.map((f) => [f.id, f.elevation] as const));
  const base = new Map<number, number>();
  const floorOf = new Map<number, string>();
  const links = new Map<number, FloorItem>();
  for (const it of info.items) {
    floorOf.set(it.id, it.floor);
    const e = level.get(it.floor) ?? 0;
    if (e) base.set(it.id, e);
    if (it.toFloor && it.link) links.set(it.id, it);
  }
  return { floors: floorsByHeight(info.floors), base, floorOf, links, upTo, active: info.active };
}

/** A stair's geometry in metres: local +z climbs. */
export interface StairGeom {
  width: number;
  run: number;
  rise: number;
  steps: number;
}

export function stairGeom(w: number, d: number, rise: number): StairGeom {
  const plan = stairPlan(rise / M);
  // The drawn symbol is long in the direction of travel.
  return { width: Math.min(w, d), run: Math.max(w, d), rise, steps: plan.steps };
}

/** A straight flight: solid stepped treads, closed stringers, handrails both sides. */
export function buildStair(k: Kit, g: StairGeom): void {
  const { width, run, rise, steps } = g;
  const treads = Math.max(1, steps - 1);
  const tread = run / treads;
  const riser = rise / steps;
  const z0 = -run / 2;
  for (let i = 0; i < treads; i++) {
    const top = riser * (i + 1);
    k.box(width, top, tread, { at: [0, 0, z0 + tread * (i + 0.5)], mat: 'matte:#cfcac2', r: 0.003 });
    // Nosing strip on each tread.
    k.box(width, 0.012, 0.03, { at: [0, top - 0.012, z0 + tread * i + 0.015], mat: 'metal:aluminium', r: 0.002 });
  }
  // Stringers and handrails, both sides.
  const slope = Math.atan2(rise, run);
  const len = Math.hypot(rise, run);
  // mirrorX draws the far side mirrored: build the +x side only.
  k.mirrorX((k) => {
    const x = width / 2 + 0.02;
    k.box(0.04, 0.3, len, { at: [x, rise / 2 - 0.12, 0], rot: [-slope / (Math.PI / 180), 0, 0], mat: 'matte:#5c5f63', r: 0.005 });
    const hx = width / 2 - 0.05;
    k.rod([hx, RAIL - 0.05, z0], [hx, rise + RAIL - 0.05, run / 2], 0.02, { mat: 'metal:silver' });
    k.rod([hx, 0, z0 + 0.05], [hx, RAIL - 0.05, z0 + 0.05], 0.018, { mat: 'metal:silver' });
    k.rod([hx, rise, run / 2 - 0.05], [hx, rise + RAIL - 0.05, run / 2 - 0.05], 0.018, { mat: 'metal:silver' });
    // Balusters every ~4 ft.
    const posts = Math.max(1, Math.floor(len / (4 * FT)));
    for (let i = 1; i < posts; i++) {
      const t = i / posts;
      const z = z0 + run * t;
      const y = rise * t;
      k.rod([hx, y + riser, z], [hx, y + RAIL - 0.05, z], 0.012, { mat: 'metal:silver' });
    }
  });
}

/**
 * An elevator: glass shaft from the bottom floor to the top floor's ceiling,
 * steel corner posts, a door frame on each floor it serves (local −z is the
 * door side), and the car waiting at `carAt` (metres above the shaft bottom).
 */
export function buildElevator(k: Kit, w: number, d: number, stops: number[], top: number, carAt: number): void {
  const t = 0.03;
  const glass = 'glass:#cfd8de';
  const steel = 'metal:#7d8287';
  // Posts.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.08, top, 0.08, { at: [(sx * (w - 0.08)) / 2, 0, (sz * (d - 0.08)) / 2], mat: steel });
  // Back and side glass.
  k.box(w - 0.16, top, t, { at: [0, 0, d / 2 - t / 2], mat: glass });
  k.mirrorX((k) => k.box(t, top, d - 0.16, { at: [(w - t) / 2, 0, 0], mat: glass }));
  // Front: glass between doors, a steel frame at each stop.
  const door = Math.min(w * 0.6, 4 * FT);
  const doorH = 7 * FT;
  const sorted = [...stops].sort((a, b) => a - b);
  let y = 0;
  for (const s of sorted) {
    if (s > y) k.box(w - 0.16, s - y, t, { at: [0, y, -d / 2 + t / 2], mat: glass });
    // Doors: two steel leaves, closed, in a frame.
    k.box(door + 0.16, 0.08, 0.06, { at: [0, s + doorH, -d / 2 + 0.03], mat: steel });
    k.mirrorX((k) => k.box(0.08, doorH, 0.06, { at: [door / 2 + 0.04, s, -d / 2 + 0.03], mat: steel }));
    k.mirrorX((k) => k.box(door / 2 - 0.005, doorH, 0.02, { at: [door / 4, s, -d / 2 + 0.01], mat: 'metal:silver' }));
    const side = (w - 0.16 - door - 0.16) / 2;
    if (side > 0.02) k.mirrorX((k) => k.box(side, doorH + 0.08, t, { at: [door / 2 + 0.08 + side / 2, s, -d / 2 + t / 2], mat: glass }));
    y = s + doorH + 0.08;
  }
  if (top > y) k.box(w - 0.16, top - y, t, { at: [0, y, -d / 2 + t / 2], mat: glass });
  // Roof of the shaft.
  k.box(w, 0.1, d, { at: [0, top, 0], mat: steel });
  // The car.
  const cw = w - 0.3;
  const cd = d - 0.3;
  k.group({ at: [0, carAt, 0] }, (k) => {
    k.box(cw, 0.12, cd, { mat: 'matte:#3a3c3f' });
    k.box(cw, 0.04, cd, { at: [0, 0.12, 0], mat: 'carpet:#6d6a66' });
    k.box(cw, doorH + 0.2, 0.04, { at: [0, 0.12, cd / 2 - 0.02], mat: 'satin:#d8d4cc' });
    k.mirrorX((k) => k.box(0.04, doorH + 0.2, cd, { at: [(cw - 0.04) / 2, 0.12, 0], mat: 'satin:#d8d4cc' }));
    k.box(cw, 0.1, cd, { at: [0, doorH + 0.32, 0], mat: 'matte:#3a3c3f' });
    k.box(cw * 0.6, 0.02, cd * 0.6, { at: [0, doorH + 0.3, 0], mat: 'glow:#fff6e0' });
  });
}

/** Rectangle corners of a footprint (metres, x/z), turned by `angle` (plan radians). */
export function footprintCorners(x: number, z: number, w: number, d: number, facing: number): P[] {
  // Local +z (depth) along the facing; local x across it.
  const fx = Math.cos(facing);
  const fz = Math.sin(facing);
  const ax = -fz;
  const az = fx;
  const hw = w / 2;
  const hd = d / 2;
  return [
    [x - ax * hw - fx * hd, z - az * hw - fz * hd],
    [x + ax * hw - fx * hd, z + az * hw - fz * hd],
    [x + ax * hw + fx * hd, z + az * hw + fz * hd],
    [x - ax * hw + fx * hd, z - az * hw + fz * hd],
  ];
}

function inside(p: P, minX: number, minZ: number, maxX: number, maxZ: number, pad: number): boolean {
  return p[0] > minX + pad && p[0] < maxX - pad && p[1] > minZ + pad && p[1] < maxZ - pad;
}

/** Winds a polygon counter-clockwise in (x, −z), as three.js shapes want outlines. */
function ccw(poly: P[], wantCcw: boolean): P[] {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    area += a[0] * -b[1] - b[0] * -a[1];
  }
  return area > 0 === wantCcw ? poly : [...poly].reverse();
}

/**
 * The slab under one floor: its area (or the room's), less the holes where
 * stairs arrive and elevators pass. Metres; the slab's top is y = 0.
 */
export function buildSlab(
  k: Kit,
  rect: { minX: number; minZ: number; maxX: number; maxZ: number },
  holes: P[][],
  paper: boolean,
): void {
  const outline: P[] = ccw(
    [
      [rect.minX, rect.minZ],
      [rect.maxX, rect.minZ],
      [rect.maxX, rect.maxZ],
      [rect.minX, rect.maxZ],
    ],
    true,
  );
  const ok = holes.filter((h) => h.every((p) => inside(p, rect.minX, rect.minZ, rect.maxX, rect.maxZ, 0.02))).map((h) => ccw(h, false));
  k.slab(outline, SLAB - 0.02, { at: [0, -SLAB, 0], holes: ok, mat: paper ? 'matte:#d9d5ce' : 'matte:#8d8a85' });
  k.slab(outline, 0.02, { at: [0, -0.02, 0], holes: ok, mat: paper ? 'carpet:#b7afa3' : 'carpet:#4a4744' });
}

/** Guard rail round a raised area's edges, with gaps (metres along each edge) where stairs arrive. */
export function buildEdgeRail(k: Kit, rect: { minX: number; minZ: number; maxX: number; maxZ: number }, gaps: P[]): void {
  const corners: P[] = [
    [rect.minX, rect.minZ],
    [rect.maxX, rect.minZ],
    [rect.maxX, rect.maxZ],
    [rect.minX, rect.maxZ],
  ];
  for (let i = 0; i < 4; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % 4]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.1) continue;
    const ux = (b[0] - a[0]) / len;
    const uz = (b[1] - a[1]) / len;
    // Gaps: stair tops that sit on this edge, by distance along it.
    const cuts = gaps
      .map(([gx, gz]) => {
        const along = (gx - a[0]) * ux + (gz - a[1]) * uz;
        const off = Math.abs((gx - a[0]) * -uz + (gz - a[1]) * ux);
        return off < 0.9 ? along : null;
      })
      .filter((v): v is number => v != null)
      .sort((p, q) => p - q);
    const spans: Array<[number, number]> = [];
    let from = 0;
    for (const c of cuts) {
      const g0 = c - 0.75;
      if (g0 > from) spans.push([from, g0]);
      from = Math.max(from, c + 0.75);
    }
    if (from < len) spans.push([from, len]);
    for (const [s0, s1] of spans) {
      if (s1 - s0 < 0.05) continue;
      const p0: [number, number, number] = [a[0] + ux * s0, RAIL, a[1] + uz * s0];
      const p1: [number, number, number] = [a[0] + ux * s1, RAIL, a[1] + uz * s1];
      k.rod(p0, p1, 0.022, { mat: 'metal:silver' });
      k.rod([p0[0], RAIL / 2, p0[2]], [p1[0], RAIL / 2, p1[2]], 0.012, { mat: 'metal:silver' });
      const posts = Math.max(1, Math.round((s1 - s0) / 1.5));
      for (let j = 0; j <= posts; j++) {
        const t = s0 + ((s1 - s0) * j) / posts;
        k.rod([a[0] + ux * t, 0, a[1] + uz * t], [a[0] + ux * t, RAIL, a[1] + uz * t], 0.018, { mat: 'metal:silver' });
      }
    }
  }
}

/** How tall each floor's walls stand, metres, for a whole-room floor. */
export function wallHeightOf(floor: Floor, floors: readonly Floor[], ceilingUnits: number): number {
  return floorHeight(floor, floors, ceilingUnits) * M;
}

export { M as FLOOR_M };
