/**
 * Floors: a plan with more than one level, and the stairs and elevators that
 * join them.
 *
 * Room Viewer's format has one flat drawing and nowhere to say "this table is
 * upstairs". So the floors live in the plan's sidecar (the companion), like
 * heights and aims do:
 *
 *   companion.floors        the levels, each with a height above the ground
 *                           floor and, for a mezzanine or a raised area, the
 *                           part of the room it covers
 *   override.floor          which floor an item stands on (absent: the first)
 *   override.toFloor        for a stair or an elevator, the floor it reaches
 *   override.link           'stair' | 'elevator'
 *
 * The .rv4 still draws every item, so Room Viewer opens the plan as before
 * (all floors on one sheet). A plan with no floors behaves exactly as it did.
 *
 * Plan units throughout (tenths of an inch). No imports that reach Node or the
 * DOM: main, the renderer and the AI bridge all read this.
 */

import { UNITS_PER_FOOT, UNITS_PER_INCH } from './constants.js';

const IN = UNITS_PER_INCH;
const FT = UNITS_PER_FOOT;

export interface FloorArea {
  /** Lower-left corner and size, plan units. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Floor {
  id: string;
  name: string;
  /** Finished floor level above the ground floor, plan units (negative for a basement). */
  elevation: number;
  /** Floor to ceiling, plan units. Absent: up to the next floor, or the room's ceiling. */
  height?: number;
  /** The part of the room this floor covers (a mezzanine, a raised area). Absent: the whole room. */
  area?: FloorArea;
}

export type FloorLink = 'stair' | 'elevator';

/** What the views need to know about one placed item when a plan has floors. */
export interface FloorItem {
  id: number;
  floor: string;
  /** Stairs and elevators: the floor they reach. */
  toFloor?: string;
  link?: FloorLink;
  /** Stairs: plan direction of travel going up, radians (atan2 in the plan frame). */
  climb?: number;
}

/** Everything the views read: floors in height order, the one being edited, and items by floor. */
export interface FloorsInfo {
  floors: Floor[];
  /** The floor new items go on and the 2D plan shows in full. */
  active: string | null;
  items: FloorItem[];
}

export const EMPTY_FLOORS: FloorsInfo = { floors: [], active: null, items: [] };

export const MAX_FLOORS = 20;
/** Comfortable stair: 7″ risers, 11″ treads (IBC maximum riser, minimum tread). */
export const STAIR_RISER = 7 * IN;
export const STAIR_TREAD = 11 * IN;
export const STAIR_WIDTH = 4 * FT;
export const ELEVATOR_SIZE = 7 * FT;
/** A new floor goes this far above the one under it when nobody says. */
export const DEFAULT_STOREY = 14 * FT;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function parseFloorArea(value: unknown): FloorArea | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  if (!finite(v.x) || !finite(v.y) || !finite(v.width) || !finite(v.height)) return undefined;
  if (v.width < FT || v.height < FT) return undefined;
  return { x: v.x, y: v.y, width: v.width, height: v.height };
}

/** Reads floors from JSON or the renderer; drops anything malformed. */
export function parseFloors(value: unknown): Floor[] {
  if (!Array.isArray(value)) return [];
  const out: Floor[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id.trim() : '';
    if (!id || seen.has(id)) continue;
    const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : `Floor ${out.length + 1}`;
    const elevation = finite(r.elevation) ? Math.max(-500 * FT, Math.min(2000 * FT, r.elevation)) : 0;
    const floor: Floor = { id, name, elevation };
    if (finite(r.height) && r.height >= 2 * FT) floor.height = Math.min(200 * FT, r.height);
    const area = parseFloorArea(r.area);
    if (area) floor.area = area;
    seen.add(id);
    out.push(floor);
    if (out.length >= MAX_FLOORS) break;
  }
  return out;
}

/** Lowest first. Ties keep their order. */
export function floorsByHeight(floors: readonly Floor[]): Floor[] {
  return floors.map((f, i) => [f, i] as const).sort((a, b) => a[0].elevation - b[0].elevation || a[1] - b[1]).map(([f]) => f);
}

/** The floor an item with no floor of its own stands on: the first one made. */
export function mainFloor(floors: readonly Floor[]): Floor | null {
  return floors[0] ?? null;
}

export function newFloorId(floors: readonly Floor[]): string {
  let n = floors.length + 1;
  const used = new Set(floors.map((f) => f.id));
  while (used.has(`floor-${n}`)) n++;
  return `floor-${n}`;
}

/** "Floor 2", or the next free number. */
export function nextFloorName(floors: readonly Floor[]): string {
  const used = new Set(floors.map((f) => f.name.toLowerCase()));
  let n = floors.length + 1;
  while (used.has(`floor ${n}`)) n++;
  return `Floor ${n}`;
}

/**
 * Finds a floor by id, name or 1-based number (as people and AI assistants
 * name them: "floor-2", "Mezzanine", 2). Numbers count up from the lowest.
 */
export function findFloor(floors: readonly Floor[], key: unknown): Floor | null {
  if (key == null || key === '') return null;
  const text = String(key).trim().toLowerCase();
  const byId = floors.find((f) => f.id.toLowerCase() === text) ?? floors.find((f) => f.name.toLowerCase() === text);
  if (byId) return byId;
  const n = Number(text);
  if (Number.isInteger(n) && n >= 1) return floorsByHeight(floors)[n - 1] ?? null;
  return null;
}

/** How far up the next floor goes: the top floor's height, else the storey default. */
export function nextFloorElevation(floors: readonly Floor[], ceiling: number): number {
  const sorted = floorsByHeight(floors);
  const top = sorted[sorted.length - 1];
  if (!top) return Math.max(ceiling, DEFAULT_STOREY);
  const storey = top.height ?? (sorted.length === 1 && ceiling > 0 ? ceiling : DEFAULT_STOREY);
  return top.elevation + storey;
}

/**
 * How tall a floor is inside: its own height, else up to the next floor that
 * covers the whole room, else up to the room's ceiling (a storey when that is
 * too low to stand under).
 */
export function floorHeight(floor: Floor, floors: readonly Floor[], ceiling: number): number {
  if (floor.height && floor.height > 0) return floor.height;
  const above = floorsByHeight(floors).filter((f) => f.elevation > floor.elevation + IN && !f.area);
  if (above.length) return above[0]!.elevation - floor.elevation;
  // The room's ceiling is measured from the main floor: a balcony under it gets what is left.
  const left = ceiling - floor.elevation;
  if (ceiling > 0 && (left >= 7 * 12 * IN || (floor.area && left > 0))) return left;
  return DEFAULT_STOREY;
}

/** True when a plan point is on this floor's area (always, for a whole-room floor). */
export function onFloorArea(floor: Floor, x: number, y: number): boolean {
  const a = floor.area;
  if (!a) return true;
  return x >= a.x && x <= a.x + a.width && y >= a.y && y <= a.y + a.height;
}

/** Floors an item shows on in full: its own, and every floor a stair or elevator joins. */
export function itemFloors(item: FloorItem, floors: readonly Floor[]): Set<string> {
  const out = new Set<string>([item.floor]);
  if (!item.toFloor) return out;
  const from = floors.find((f) => f.id === item.floor);
  const to = floors.find((f) => f.id === item.toFloor);
  if (!from || !to) return out.add(item.toFloor);
  const lo = Math.min(from.elevation, to.elevation);
  const hi = Math.max(from.elevation, to.elevation);
  if (item.link === 'elevator') {
    for (const f of floors) if (f.elevation >= lo && f.elevation <= hi) out.add(f.id);
  } else {
    out.add(to.id);
  }
  return out;
}

/** Item ids drawn faded on the 2D plan when `active` is shown: everything on another floor. */
export function otherFloorIds(info: FloorsInfo, active: string | null = info.active): number[] {
  if (info.floors.length < 2 || !active) return [];
  const out: number[] = [];
  for (const it of info.items) if (!itemFloors(it, info.floors).has(active)) out.push(it.id);
  return out;
}

/** Height of each item's floor above the ground floor, by id (plan units). */
export function floorBases(info: FloorsInfo): Map<number, number> {
  const out = new Map<number, number>();
  if (info.floors.length < 2) return out;
  const level = new Map(info.floors.map((f) => [f.id, f.elevation] as const));
  for (const it of info.items) {
    const e = level.get(it.floor) ?? 0;
    if (e) out.set(it.id, e);
  }
  return out;
}

export interface StairPlan {
  /** Number of risers. */
  steps: number;
  riser: number;
  tread: number;
  /** Horizontal length of the flight, plan units. */
  run: number;
  rise: number;
}

/** A straight flight for a rise: 7″ risers at most, 11″ treads. */
export function stairPlan(rise: number): StairPlan {
  const r = Math.abs(rise);
  const steps = Math.max(1, Math.ceil(r / STAIR_RISER - 1e-6));
  return { steps, riser: r / steps, tread: STAIR_TREAD, run: Math.max(STAIR_TREAD, (steps - 1) * STAIR_TREAD), rise: r };
}

type Pt = { x: number; y: number };

/**
 * The plan symbol of a straight stair, local to its centre with the climb
 * toward +x: the outline, a line at each tread, and the walking line with an
 * arrowhead at the top (the drafting convention for "up").
 */
export function stairOutline(width: number, run: number, steps: number): Pt[][] {
  const hw = run / 2;
  const hd = width / 2;
  const runs: Pt[][] = [
    [
      { x: -hw, y: -hd },
      { x: hw, y: -hd },
      { x: hw, y: hd },
      { x: -hw, y: hd },
      { x: -hw, y: -hd },
    ],
  ];
  const treads = Math.max(1, steps - 1);
  const every = treads > 40 ? Math.ceil(treads / 40) : 1;
  for (let i = 1; i < treads; i += every) {
    const x = -hw + (run * i) / treads;
    runs.push([
      { x, y: -hd },
      { x, y: hd },
    ]);
  }
  // Walking line, up the middle, with an arrowhead at the top.
  const head = Math.min(width * 0.25, run * 0.2, 12 * IN);
  runs.push([
    { x: -hw + Math.min(6 * IN, run * 0.1), y: 0 },
    { x: hw - Math.min(3 * IN, run * 0.05), y: 0 },
  ]);
  runs.push([
    { x: hw - Math.min(3 * IN, run * 0.05) - head, y: head * 0.6 },
    { x: hw - Math.min(3 * IN, run * 0.05), y: 0 },
    { x: hw - Math.min(3 * IN, run * 0.05) - head, y: -head * 0.6 },
  ]);
  return runs;
}

/** The plan symbol of an elevator: the shaft, an X across the car, and the door on its front (−y). */
export function elevatorOutline(width: number, depth: number): Pt[][] {
  const hw = width / 2;
  const hd = depth / 2;
  const door = Math.min(width * 0.6, 4 * FT) / 2;
  return [
    [
      { x: -hw, y: -hd },
      { x: hw, y: -hd },
      { x: hw, y: hd },
      { x: -hw, y: hd },
      { x: -hw, y: -hd },
    ],
    [
      { x: -hw, y: -hd },
      { x: hw, y: hd },
    ],
    [
      { x: -hw, y: hd },
      { x: hw, y: -hd },
    ],
    [
      { x: -door, y: -hd - 4 * IN },
      { x: door, y: -hd - 4 * IN },
    ],
  ];
}

/** Rotates local points by `angle` (plan frame, radians). */
export function turnOutline(runs: Pt[][], angle: number): Pt[][] {
  if (!angle) return runs;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return runs.map((run) => run.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c })));
}

/** True for names this feature gives its stairs and elevators, so views can tell them apart from stage stairs. */
export const FLOOR_STAIR_NAME = /^staircase\b/i;
export const ELEVATOR_NAME = /^(elevator|lift car|passenger lift)\b/i;

/** A short height text for names and labels: 14' or 3'6". */
export function feetText(units: number): string {
  const inches = Math.round(Math.abs(units) / IN);
  const ft = Math.floor(inches / 12);
  const rest = inches % 12;
  const sign = units < 0 ? '-' : '';
  return rest ? `${sign}${ft}'${rest}"` : `${sign}${ft}'`;
}
