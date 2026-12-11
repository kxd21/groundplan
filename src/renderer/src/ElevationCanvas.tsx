/**
 * Front / Side view, drawn as a CAD section through the room.
 *
 * Horizontal position follows plan X (front) or plan Y (side). Vertical is
 * height above the finished floor. The room is cut: walls at each end are
 * solid poché, the floor and ceiling slabs are stippled like concrete, level
 * marks (▽) give the floor and ceiling heights, and a dimension line under the
 * floor gives the room's length. Gear is drawn as line art (see
 * elevation-profiles.ts): chairs with legs and backs, speakers on tripods with
 * woofer and tweeter, screens on their frames, consoles on tables. Nearer gear
 * hides gear behind it.
 *
 * Scroll to zoom, drag to pan, double-click to fit, click to select.
 */

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

import { UNITS_PER_INCH, formatLength, type UnitSystem } from '../../format/units.js';
import { COLUMN_SPEAKER, LINE_ARRAY, SCISSOR_LIFT, elevationCategory, elevationProfile, materialLiftTop, nameHeight, type Profile } from './elevation-profiles.js';
import { elevationAxis } from './plan-view.js';
import { floorHeight, type Floor, type FloorItem, type FloorsInfo } from '../../format/floors.js';

const IN = UNITS_PER_INCH;
const FT = 12 * IN;
const WALL = 8 * IN;
const SLAB = 8 * IN;
const PAD = 24;
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';

export interface ElevationItem {
  id: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  elevation?: number;
  /** Multi-floor plans: height of the item's floor above the lowest datum. */
  floorBase?: number;
}

export interface ElevationInventoryHint {
  name: string;
  view?: string | null;
  /** Optional path / polygon data for a future elevation stroke; unused. */
  outline?: unknown;
}

/** The room the section cuts through, in plan units. */
export interface ElevationRoom {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Ceiling height; 0 or missing when the plan does not say. */
  ceiling?: number;
}

interface Props {
  items: ElevationItem[];
  planView: 'front' | 'side';
  selectedIds: number[];
  units: UnitSystem;
  onSelect: (ids: number[]) => void;
  inventory?: ElevationInventoryHint[];
  room?: ElevationRoom | null;
  /** White drawing sheet (as the plan uses in light mode or on paper). */
  paper?: boolean;
  /** Items with an overload or a clash: outlined in red. */
  warningIds?: number[];
  /** Frame these items each time `n` changes (Layers list, select_objects zoom). */
  focusRequest?: { ids: number[]; n: number };
  /** Multi-floor plans: the floors and which item is on which (stairs and elevators too). */
  floors?: FloorsInfo;
}

interface ViewBox {
  scale: number;
  offsetX: number;
  offsetY: number;
}

interface Placed {
  id: number;
  name: string;
  left: number;
  bottom: number;
  depth: number;
  profile: Profile;
  selected: boolean;
}

interface Section {
  start: number;
  end: number;
  ceiling: number;
  ceilingKnown: boolean;
  /** Lowest floor level (0, or below it for a basement). */
  low: number;
}

/**
 * The line art of a stair or an elevator that joins floors. A stair seen
 * along its flight is a stepped profile with its handrail; seen end-on it is
 * the flight's end with a line at each riser. An elevator is its shaft with
 * a door at each stop and the car.
 */
export function floorLinkProfile(link: FloorItem, floors: readonly Floor[], span: number, planView: 'front' | 'side'): Profile | null {
  const from = floors.find((f) => f.id === link.floor);
  const to = floors.find((f) => f.id === link.toFloor);
  if (!from || !to) return null;
  const rise = Math.abs(to.elevation - from.elevation);
  const ops: Profile['ops'] = [];
  if (link.link === 'elevator') {
    const stops = floors.filter((f) => f.elevation >= from.elevation && f.elevation <= to.elevation).map((f) => f.elevation - from.elevation);
    const top = rise + 9 * FT;
    ops.push({ k: 'shape', pts: [0, 0, span, 0, span, top, 0, top], fill: 'sheet' });
    const door = Math.min(span * 0.6, 4 * FT);
    const d0 = (span - door) / 2;
    for (const y of stops) {
      ops.push({ k: 'shape', pts: [d0, y, d0 + door, y, d0 + door, y + 7 * FT, d0, y + 7 * FT] });
      ops.push({ k: 'line', pts: [span / 2, y, span / 2, y + 7 * FT], thin: true });
    }
    // The car, at the bottom stop, drawn as a box with an X like the plan symbol.
    ops.push({ k: 'line', pts: [IN * 4, 4 * IN, span - 4 * IN, 8 * FT], thin: true });
    ops.push({ k: 'line', pts: [IN * 4, 8 * FT, span - 4 * IN, 4 * IN], thin: true });
    return { category: 'generic', ops, minX: 0, maxX: span, height: top };
  }
  const climb = link.climb ?? 0;
  const along = planView === 'front' ? Math.cos(climb) : Math.sin(climb);
  const steps = Math.max(1, Math.ceil(rise / (7 * IN) - 1e-6));
  const riser = rise / steps;
  if (Math.abs(along) > 0.5) {
    // Seen along the flight: climbing left to right when it runs that way on the sheet.
    // Side view: the viewer is at +x, so plan +y reads right to left.
    const rightward = planView === 'front' ? along > 0 : along < 0;
    const treads = Math.max(1, steps - 1);
    const tread = span / treads;
    const xs = (t: number) => (rightward ? t : span - t);
    const pts: number[] = [xs(0), 0];
    for (let i = 0; i < treads; i++) {
      pts.push(xs(tread * i), riser * (i + 1), xs(tread * (i + 1)), riser * (i + 1));
    }
    pts.push(xs(span), rise, xs(span), Math.max(0, rise - 10 * IN), xs(0), 0);
    ops.push({ k: 'shape', pts, fill: 'sheet' });
    const rail = 36 * IN;
    ops.push({ k: 'line', pts: [xs(0), rail, xs(span), rise + rail] });
    ops.push({ k: 'line', pts: [xs(0), riser, xs(0), rail], thin: true });
    ops.push({ k: 'line', pts: [xs(span), rise, xs(span), rise + rail], thin: true });
    return { category: 'stairs', ops, minX: 0, maxX: span, height: rise + rail };
  }
  // End-on: the flight's end, a line at each riser.
  ops.push({ k: 'shape', pts: [0, 0, span, 0, span, rise, 0, rise], fill: 'sheet' });
  const every = steps > 30 ? Math.ceil(steps / 30) : 1;
  for (let i = 1; i < steps; i += every) ops.push({ k: 'line', pts: [0, riser * i, span, riser * i], thin: true });
  ops.push({ k: 'line', pts: [0, rise + 36 * IN, span, rise + 36 * IN] });
  return { category: 'stairs', ops, minX: 0, maxX: span, height: rise + 36 * IN };
}

/**
 * How tall an item stands, when its name says so: the third figure of
 * "Stage 24' x 12' x 24\"".
 *
 * `ElevationItem.height` is the plan DEPTH, not a height.
 */
export function standingHeight(name: string): number | null {
  return nameHeight(name);
}

function placeItems(
  items: ElevationItem[],
  planView: 'front' | 'side',
  selected: ReadonlySet<number>,
  trimHeight: number,
  floors?: FloorsInfo,
): Placed[] {
  const links = new Map((floors?.items ?? []).filter((it) => it.toFloor && it.link).map((it) => [it.id, it] as const));
  const axis = elevationAxis(planView);
  // Gear standing on a stage sits on its deck, not on the floor.
  const decks = items
    .filter((item) => elevationCategory(item.name) === 'riser')
    .map((item) => ({
      id: item.id,
      x0: item.x - item.width / 2,
      x1: item.x + item.width / 2,
      y0: item.y - item.height / 2,
      y1: item.y + item.height / 2,
      top: nameHeight(item.name) ?? 24 * IN,
      base: item.floorBase ?? 0,
    }));
  const deckUnder = (item: ElevationItem): number => {
    let top = 0;
    for (const d of decks) {
      if (d.id === item.id || d.base !== (item.floorBase ?? 0)) continue;
      if (item.x > d.x0 && item.x < d.x1 && item.y > d.y0 && item.y < d.y1) top = Math.max(top, d.top);
    }
    return top;
  };
  // A material lift (Genie Superlift) carries a speaker on its forks.
  const lifts = items
    .filter((item) => elevationCategory(item.name) === 'lift' && !SCISSOR_LIFT.test(item.name))
    .map((item) => ({
      id: item.id,
      x0: item.x - item.width / 2,
      x1: item.x + item.width / 2,
      y0: item.y - item.height / 2,
      y1: item.y + item.height / 2,
      top: materialLiftTop(item.name, trimHeight),
    }));
  const liftUnder = (item: ElevationItem): number | null => {
    if (elevationCategory(item.name) !== 'speaker' || LINE_ARRAY.test(item.name) || COLUMN_SPEAKER.test(item.name)) return null;
    for (const l of lifts) {
      if (l.id !== item.id && item.x > l.x0 && item.x < l.x1 && item.y > l.y0 && item.y < l.y1) return l.top;
    }
    return null;
  };
  const placed = items.map((item) => {
    const along = axis === 'y' ? item.y : item.x;
    const span = Math.max(axis === 'y' ? item.height : item.width, IN);
    const across = Math.max(axis === 'y' ? item.width : item.height, IN);
    const given = item.elevation != null && Number.isFinite(item.elevation) ? item.elevation : 0;
    const category = elevationCategory(item.name);
    const onLift = given ? null : liftUnder(item);
    const onDeck = category === 'riser' || category === 'stairs' || category === 'truss' ? 0 : deckUnder(item);
    const elev = given || (onLift ?? onDeck);
    const link = links.get(item.id);
    const linkProfile = link && floors ? floorLinkProfile(link, floors.floors, span, planView) : null;
    return {
      id: item.id,
      name: item.name,
      left: along - span / 2,
      bottom: (linkProfile ? 0 : elev) + (item.floorBase ?? 0),
      // Front: the viewer stands at the bottom of the plan, so the top of the
      // plan is farthest. Side: the viewer stands at the right.
      depth: axis === 'y' ? -item.x : item.y,
      profile: linkProfile ?? elevationProfile({ name: item.name, span, across, facing: planView, trimHeight, mounted: onLift != null }),
      selected: selected.has(item.id),
    };
  });
  // Farthest first, so nearer gear paints over it.
  placed.sort((a, b) => a.depth - b.depth);
  return placed;
}

function sectionFor(placed: Placed[], room: ElevationRoom | null | undefined, planView: 'front' | 'side', floors?: FloorsInfo): Section {
  const axis = elevationAxis(planView);
  let lo = Infinity;
  let hi = -Infinity;
  let tallest = 0;
  for (const p of placed) {
    lo = Math.min(lo, p.left + p.profile.minX);
    hi = Math.max(hi, p.left + p.profile.maxX);
    if (p.profile.category !== 'truss') tallest = Math.max(tallest, p.bottom + p.profile.height);
  }
  let start = room ? (axis === 'y' ? room.minY : room.minX) : lo - 4 * FT;
  let end = room ? (axis === 'y' ? room.maxY : room.maxX) : hi + 4 * FT;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < 4 * FT) {
    start = 0;
    end = 40 * FT;
  }
  const known = !!room?.ceiling && room.ceiling > 0;
  let ceiling = known ? room!.ceiling! : Math.max(12 * FT, Math.ceil((tallest + 2 * FT) / FT) * FT);
  let low = 0;
  if (floors && floors.floors.length > 1) {
    // The section's roof is over the top floor.
    for (const f of floors.floors) {
      low = Math.min(low, f.elevation);
      ceiling = Math.max(ceiling, f.elevation + floorHeight(f, floors.floors, known ? room!.ceiling! : 0));
    }
  }
  return { start, end, ceiling, ceilingKnown: known, low };
}

function fitView(section: Section, cssW: number, cssH: number): ViewBox {
  // Room for level marks at the sides and the dimension and title below.
  const side = 150;
  const below = 90;
  const x0 = section.start - WALL;
  const x1 = section.end + WALL;
  const y0 = section.low - SLAB;
  const y1 = section.ceiling + SLAB;
  const scale = Math.min((cssW - (PAD + side) * 2) / (x1 - x0), (cssH - PAD * 2 - below) / (y1 - y0));
  return {
    scale,
    offsetX: cssW / 2 - ((x0 + x1) / 2) * scale,
    offsetY: (cssH - below) / 2 + ((y0 + y1) / 2) * scale,
  };
}

/**
 * Centres the given items, zoomed so they fill about a third of the view,
 * but never further out than the whole-room fit. Null when none are drawn.
 */
function frameItems(
  placed: Placed[],
  ids: ReadonlySet<number>,
  cssW: number,
  cssH: number,
  fitScale: number,
): (ViewBox & { ring: number }) | null {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of placed) {
    if (!ids.has(p.id)) continue;
    const b = bbox(p);
    x0 = Math.min(x0, b.x0);
    x1 = Math.max(x1, b.x1);
    y0 = Math.min(y0, b.y0);
    y1 = Math.max(y1, b.y1);
  }
  if (!Number.isFinite(x0)) return null;
  const span = Math.max(x1 - x0, y1 - y0, 8 * FT);
  const scale = Math.max(fitScale, Math.min(cssW, cssH) / (span * 3));
  return {
    scale,
    offsetX: cssW / 2 - ((x0 + x1) / 2) * scale,
    offsetY: cssH / 2 + ((y0 + y1) / 2) * scale,
    ring: Math.hypot(x1 - x0, y1 - y0) * scale,
  };
}

function readCssVar(el: HTMLElement, name: string, fallback: string): string {
  const value = getComputedStyle(el).getPropertyValue(name).trim();
  return value || fallback;
}

function bbox(p: Placed) {
  return {
    x0: p.left + p.profile.minX,
    x1: p.left + p.profile.maxX,
    y0: p.bottom,
    y1: p.bottom + p.profile.height,
  };
}

function hitTest(placed: Placed[], worldX: number, worldY: number): number | null {
  // Nearest (drawn last) wins; prefer the smallest box among equals.
  for (let i = placed.length - 1; i >= 0; i--) {
    const b = bbox(placed[i]!);
    if (worldX >= b.x0 && worldX <= b.x1 && worldY >= b.y0 && worldY <= b.y1) return placed[i]!.id;
  }
  return null;
}

/** Cheap stable hash for the stipple. */
function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function stipple(
  ctx: CanvasRenderingContext2D,
  view: ViewBox,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  ink: string,
) {
  // Dots on a world grid, so they stay put while panning.
  const step = Math.max(2 * IN, Math.ceil(6 / view.scale / IN) * IN);
  ctx.save();
  const s0 = toScreen(x0, y1, view);
  const s1 = toScreen(x1, y0, view);
  ctx.beginPath();
  ctx.rect(s0.x, s0.y, s1.x - s0.x, s1.y - s0.y);
  ctx.clip();
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.6;
  const gx0 = Math.floor(x0 / step);
  const gx1 = Math.ceil(x1 / step);
  const gy0 = Math.floor(y0 / step);
  const gy1 = Math.ceil(y1 / step);
  if ((gx1 - gx0) * (gy1 - gy0) > 60000) {
    ctx.restore();
    return;
  }
  for (let gx = gx0; gx < gx1; gx++) {
    for (let gy = gy0; gy < gy1; gy++) {
      const r = hash(gx, gy);
      const wx = (gx + hash(gy, gx)) * step;
      const wy = (gy + r) * step;
      const p = toScreen(wx, wy, view);
      if (r < 0.06) {
        // The odd aggregate triangle, as in a concrete section.
        const t = 2.2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - t);
        ctx.lineTo(p.x + t, p.y + t);
        ctx.lineTo(p.x - t, p.y + t);
        ctx.closePath();
        ctx.stroke();
      } else if (r < 0.7) {
        ctx.fillRect(p.x, p.y, 0.9, 0.9);
      }
    }
  }
  ctx.restore();
}

/** Blend two #rrggbb colours; t = 0 gives a, t = 1 gives b. */
function mixHex(a: string, b: string, t: number): string {
  const pa = /^#([0-9a-f]{6})$/i.exec(a);
  const pb = /^#([0-9a-f]{6})$/i.exec(b);
  if (!pa || !pb) return a;
  const na = parseInt(pa[1]!, 16);
  const nb = parseInt(pb[1]!, 16);
  const ch = (n: number, sh: number) => (n >> sh) & 255;
  const out = [16, 8, 0].map((sh) => Math.round(ch(na, sh) + (ch(nb, sh) - ch(na, sh)) * t));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function toScreen(x: number, y: number, view: ViewBox): { x: number; y: number } {
  return { x: x * view.scale + view.offsetX, y: -y * view.scale + view.offsetY };
}

export function ElevationCanvas({ items, planView, selectedIds, units, onSelect, room, paper = false, warningIds, focusRequest, floors }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef<ViewBox>({ scale: 0.05, offsetX: 0, offsetY: 0 });
  const placedRef = useRef<Placed[]>([]);
  const fittedRef = useRef(false);
  const focusSeen = useRef(focusRequest?.n ?? 0);
  /** Items the last jump framed; refits keep them in view until the view or room changes. */
  const focusIdsRef = useRef<ReadonlySet<number> | null>(null);
  const [pulse, setPulse] = useState<{ n: number; x: number; y: number; d: number } | null>(null);
  useEffect(() => {
    if (!pulse) return;
    const timer = window.setTimeout(() => setPulse((p) => (p === pulse ? null : p)), 1300);
    return () => window.clearTimeout(timer);
  }, [pulse]);
  const focusRef = useRef(focusRequest);
  focusRef.current = focusRequest;
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean; shift: boolean } | null>(null);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const dpr = window.devicePixelRatio || 1;
    const cssW = Math.max(1, wrap.clientWidth);
    const cssH = Math.max(1, wrap.clientHeight);
    if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
    }

    // Flown truss hangs two feet under the ceiling (or at 16′ if lower).
    const ceilingGuess = room?.ceiling && room.ceiling > 0 ? room.ceiling : 0;
    const trim = ceilingGuess > 0 ? Math.min(16 * FT, ceilingGuess - 2 * FT) : 16 * FT;
    const multi = floors && floors.floors.length > 1 ? floors : undefined;
    let placed = placeItems(items, planView, new Set(selectedIds), trim, multi);
    const section = sectionFor(placed, room, planView, multi);
    // Flown truss belongs under the ceiling we ended up with.
    const fitTrim = Math.min(16 * FT, section.ceiling - 2 * FT);
    if (fitTrim < trim && placed.some((p) => p.profile.category === 'truss')) {
      placed = placeItems(items, planView, new Set(selectedIds), fitTrim, multi);
    }
    // Doors in the side walls are seen edge-on in this view: the cut walls
    // already show them, and a square-on door there would float outside.
    placed = placed.filter((p) => {
      if (p.profile.category !== 'door') return true;
      const centre = p.left + (p.profile.minX + p.profile.maxX) / 2;
      if (centre < section.start + 3 * FT || centre > section.end - 3 * FT) return false;
      // Doors in the wall nearest the viewer are cut away with that wall.
      if (room) {
        const nearWall = planView === 'side' ? -room.minX : room.maxY;
        if (p.depth > nearWall - 3 * FT) return false;
      }
      return true;
    });
    placedRef.current = placed;

    const focus = focusRef.current;
    let jumped = false;
    if (focus && focus.n !== focusSeen.current) {
      focusSeen.current = focus.n;
      focusIdsRef.current = new Set(focus.ids);
      fittedRef.current = false;
      jumped = true;
    }
    if (!fittedRef.current) {
      const fit = fitView(section, cssW, cssH);
      // A jump stays framed through a refit (the panel beside it resizing).
      const framed = focusIdsRef.current ? frameItems(placed, focusIdsRef.current, cssW, cssH, fit.scale) : null;
      viewRef.current = framed ? { scale: framed.scale, offsetX: framed.offsetX, offsetY: framed.offsetY } : fit;
      fittedRef.current = true;
      if (jumped && framed) setPulse({ n: focus!.n, x: cssW / 2, y: cssH / 2, d: Math.max(36, framed.ring + 24) });
    }
    const view = viewRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Same sheet colours as the plan, so switching views does not flash.
    const sheet = paper ? '#fbfbfb' : '#030303';
    const ink = paper ? '#1b1b1b' : '#ececec';
    const ink2 = paper ? '#555555' : '#a8a8a8';
    const ink3 = paper ? '#8a8a8a' : '#6e6e6e';
    // --accent is a neutral grey in the black-and-white theme (near-white in
    // light mode), which hid the selection. Blue means selected.
    const accent = readCssVar(wrap, '--gp-accent', paper ? '#0062cc' : '#0a84ff');

    ctx.fillStyle = sheet;
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const S = (x: number, y: number) => toScreen(x, y, view);
    const px = (u: number) => u * view.scale;
    const { start, end, ceiling, low } = section;

    // ── Slabs ─────────────────────────────────────────────────────────
    const slab = (y0: number, y1: number) => {
      const a = S(start - WALL, y1);
      const b = S(end + WALL, y0);
      ctx.fillStyle = sheet;
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      stipple(ctx, view, start - WALL, y0, end + WALL, y1, ink3);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.6;
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    };
    slab(low - SLAB, low);
    slab(ceiling, ceiling + SLAB);
    // Ground beyond the walls.
    ctx.strokeStyle = ink3;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const g0 = S(start - WALL - 5 * FT, -SLAB);
    const g1 = S(end + WALL + 5 * FT, -SLAB);
    ctx.moveTo(g0.x, g0.y);
    ctx.lineTo(g1.x, g1.y);
    ctx.stroke();

    // ── The far wall, seen beyond the cut ─────────────────────────────
    // A faint tone and a skirting line give the room a back plane, so the
    // gear in front of it reads as standing in space.
    {
      const a = S(start, ceiling);
      const b = S(end, low);
      ctx.fillStyle = mixHex(sheet, ink, 0.035);
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      const sk = S(start, 6 * IN).y;
      ctx.strokeStyle = ink3;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.moveTo(a.x, sk);
      ctx.lineTo(b.x, sk);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Floors: a slab at each upper floor, across the part of the room it covers.
    const axisY = elevationAxis(planView) === 'y';
    const floorSpan = (f: Floor): [number, number] => {
      if (!f.area) return [start - WALL, end + WALL];
      return axisY ? [f.area.y, f.area.y + f.area.height] : [f.area.x, f.area.x + f.area.width];
    };
    if (multi) {
      for (const f of multi.floors) {
        if (f.elevation === low && !f.area) continue;
        const [a0, a1] = floorSpan(f);
        const a = S(a0, f.elevation);
        const b = S(a1, f.elevation - SLAB);
        ctx.fillStyle = sheet;
        ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        stipple(ctx, view, a0, f.elevation - SLAB, a1, f.elevation, ink3);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      }
    }

    // ── Cut walls (solid poché) ───────────────────────────────────────
    ctx.fillStyle = ink;
    for (const wx of [start - WALL, end]) {
      const a = S(wx, ceiling + SLAB);
      const b = S(wx + WALL, low - SLAB);
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    }

    // ── Gear ─────────────────────────────────────────────────────────
    // Depth cue: gear farther from the viewer is drawn lighter, so rows of
    // chairs and the set behind a stage read in depth.
    let nearest = -Infinity;
    let farthest = Infinity;
    for (const p of placed) {
      nearest = Math.max(nearest, p.depth);
      farthest = Math.min(farthest, p.depth);
    }
    const depthRange = nearest - farthest;
    for (const p of placed) {
      const color = p.selected ? accent : ink;
      const near = depthRange > 2 * FT ? (p.depth - farthest) / depthRange : 1;
      // Atmospheric perspective, as a drafter would ink it: near gear in
      // full-weight ink, far gear in fine, faint line with a slightly toned
      // fill so it sits back behind what is in front of it.
      ctx.globalAlpha = p.selected ? 1 : 0.22 + 0.78 * near;
      const weight = 0.55 + 0.95 * near;
      const tone = mixHex(sheet, ink, (1 - near) * 0.07);
      for (const op of p.profile.ops) {
        ctx.beginPath();
        if (op.k === 'circle') {
          const c = S(p.left + op.cx, p.bottom + op.cy);
          ctx.arc(c.x, c.y, Math.max(0.5, px(op.r)), 0, Math.PI * 2);
        } else {
          for (let i = 0; i + 1 < op.pts.length; i += 2) {
            const q = S(p.left + op.pts[i]!, p.bottom + op.pts[i + 1]!);
            if (i === 0) ctx.moveTo(q.x, q.y);
            else ctx.lineTo(q.x, q.y);
          }
          if (op.k === 'shape') ctx.closePath();
        }
        const fill = op.k === 'line' ? undefined : op.fill;
        if (fill) {
          // Fills stay opaque so nearer gear still hides what is behind it.
          const alpha = ctx.globalAlpha;
          ctx.globalAlpha = 1;
          ctx.fillStyle = fill === 'ink' ? color : tone;
          ctx.fill();
          ctx.globalAlpha = alpha;
        }
        const isThin = (op.k === 'line' || op.k === 'circle') && op.thin;
        ctx.strokeStyle = isThin && !p.selected ? ink2 : color;
        ctx.lineWidth = isThin ? 0.35 + 0.35 * near : p.selected ? 1.8 : weight;
        ctx.stroke();
      }
      // A short heavy contact line where near gear meets the floor or deck,
      // so it reads as standing in front of what is behind it.
      if (near > 0.55 && p.profile.ops.length > 0 && p.profile.category !== 'truss') {
        const b = bbox(p);
        const l = S(b.x0, p.bottom);
        const r = S(b.x1, p.bottom);
        ctx.strokeStyle = color;
        ctx.lineWidth = weight + 0.8;
        ctx.beginPath();
        ctx.moveTo(l.x, l.y);
        ctx.lineTo(r.x, r.y);
        ctx.stroke();
      }
    }

    ctx.globalAlpha = 1;

    // ── Annotation ───────────────────────────────────────────────────
    ctx.font = `11px ${FONT}`;
    ctx.textBaseline = 'alphabetic';
    const level = (y: number, label: string, side: 1 | -1) => {
      const wx = side > 0 ? end + WALL : start - WALL;
      const a = S(wx, y);
      const len = Math.min(90, Math.max(50, px(5 * FT)));
      const x2 = a.x + side * len;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(a.x + side * 4, a.y);
      ctx.lineTo(x2, a.y);
      ctx.stroke();
      // ▽ with its tip on the level line.
      const tx = a.x + side * (len - 14);
      ctx.beginPath();
      ctx.moveTo(tx, a.y);
      ctx.lineTo(tx - 5, a.y - 8);
      ctx.lineTo(tx + 5, a.y - 8);
      ctx.closePath();
      ctx.fillStyle = sheet;
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(tx, a.y);
      ctx.lineTo(tx + 5, a.y - 8);
      ctx.lineTo(tx, a.y - 8);
      ctx.closePath();
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.textAlign = side > 0 ? 'left' : 'right';
      ctx.fillText(label, tx + side * 9, a.y - 4);
    };
    const signed = (v: number) => (v === 0 ? `±${formatLength(0, units)}` : v < 0 ? `-${formatLength(-v, units)}` : `+${formatLength(v, units)}`);
    if (multi) {
      // Every floor gets its level mark and name.
      for (const f of multi.floors) {
        level(f.elevation, `${signed(f.elevation)} ${f.name}`, 1);
        level(f.elevation, signed(f.elevation), -1);
      }
      if (!multi.floors.some((f) => f.elevation === 0)) level(0, `${signed(0)} FFL`, 1);
    } else {
      level(0, `${signed(0)} FFL`, 1);
      level(0, signed(0), -1);
    }
    level(ceiling, `${signed(ceiling)} CLG${section.ceilingKnown || multi ? '' : ' (est.)'}`, 1);
    level(ceiling, signed(ceiling), -1);

    // Overall dimension under the floor, with architectural ticks.
    const dimY = low - SLAB - 28 / view.scale;
    const d0 = S(start, dimY);
    const d1 = S(end, dimY);
    ctx.strokeStyle = ink2;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (const wx of [start, end]) {
      const top = S(wx, low - SLAB - 4 / view.scale);
      const bot = S(wx, dimY - 6 / view.scale);
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(bot.x, bot.y);
    }
    ctx.moveTo(d0.x - 8, d0.y);
    ctx.lineTo(d1.x + 8, d1.y);
    for (const d of [d0, d1]) {
      ctx.moveTo(d.x - 4, d.y + 4);
      ctx.lineTo(d.x + 4, d.y - 4);
    }
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.fillText(formatLength(end - start, units), (d0.x + d1.x) / 2, d0.y - 4);

    // Heights dimensioned up the left wall: floor to ceiling, or on a
    // multi-floor plan a chain from floor to floor, so the difference
    // between floors reads straight off the sheet.
    const hx = S(start - WALL, 0).x - 40;
    const marks = multi
      ? [...new Set([...multi.floors.map((f) => f.elevation), ceiling])].sort((a, b) => a - b)
      : [0, ceiling];
    ctx.beginPath();
    for (let i = 0; i + 1 < marks.length; i++) {
      const h0 = S(0, marks[i]!).y;
      const h1 = S(0, marks[i + 1]!).y;
      ctx.moveTo(hx, h0);
      ctx.lineTo(hx, h1);
    }
    for (const m of marks) {
      const hy = S(0, m).y;
      ctx.moveTo(hx - 4, hy + 4);
      ctx.lineTo(hx + 4, hy - 4);
    }
    ctx.stroke();
    for (let i = 0; i + 1 < marks.length; i++) {
      const h0 = S(0, marks[i]!).y;
      const h1 = S(0, marks[i + 1]!).y;
      if (Math.abs(h0 - h1) < 24) continue;
      ctx.save();
      ctx.translate(hx - 5, (h0 + h1) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(formatLength(marks[i + 1]! - marks[i]!, units), 0, 0);
      ctx.restore();
    }

    // Title, underlined, with a scale bar.
    const titleY = S(0, low - SLAB).y + 62;
    const titleX = (d0.x + d1.x) / 2;
    const title = planView === 'front' ? 'FRONT ELEVATION' : 'SIDE ELEVATION';
    ctx.font = `600 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(title, titleX, titleY);
    const tw = ctx.measureText(title).width;
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.moveTo(titleX - tw / 2, titleY + 4);
    ctx.lineTo(titleX + tw / 2, titleY + 4);
    ctx.stroke();
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(titleX - tw / 2, titleY + 7);
    ctx.lineTo(titleX + tw / 2, titleY + 7);
    ctx.stroke();
    // Scale bar: 0 to 10 ft (or 0 to 2 m) in alternating blocks.
    const metric = units === 'metric';
    const barLen = metric ? 2000 / 25.4 * IN : 10 * FT;
    const blocks = metric ? 4 : 5;
    const bx = titleX + tw / 2 + 24;
    const bw = px(barLen);
    if (bw > 40) {
      for (let i = 0; i < blocks; i++) {
        ctx.fillStyle = i % 2 ? sheet : ink;
        ctx.fillRect(bx + (bw / blocks) * i, titleY - 8, bw / blocks, 4);
      }
      ctx.strokeRect(bx, titleY - 8, bw, 4);
      ctx.font = `10px ${FONT}`;
      ctx.fillStyle = ink3;
      ctx.textAlign = 'left';
      ctx.fillText('0', bx - 2, titleY + 6);
      ctx.textAlign = 'right';
      ctx.fillText(metric ? '2 m' : `10'`, bx + bw + 2, titleY + 6);
    }

    // Overloads and clashes: a red dashed outline, as on the plan.
    if (warningIds?.length) {
      const warned = new Set(warningIds);
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 59, 48, 0.95)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      for (const p of placed) {
        if (!warned.has(p.id)) continue;
        const b = bbox(p);
        const a = S(b.x0, b.y1);
        const c = S(b.x1, b.y0);
        ctx.strokeRect(Math.min(a.x, c.x) - 3, Math.min(a.y, c.y) - 3, Math.abs(c.x - a.x) + 6, Math.abs(c.y - a.y) + 6);
      }
      ctx.restore();
    }

    // Selected gear: name and height.
    ctx.font = `11px ${FONT}`;
    for (const p of placed) {
      if (!p.selected) continue;
      const b = bbox(p);
      const top = S(b.x0, b.y1);
      const right = S(b.x1, b.y0);
      ctx.strokeStyle = accent;
      ctx.fillStyle = accent;
      ctx.lineWidth = 0.8;
      // Height dimension on the right.
      const x = right.x + 8;
      ctx.beginPath();
      ctx.moveTo(x, right.y);
      ctx.lineTo(x, top.y);
      for (const y of [right.y, top.y]) {
        ctx.moveTo(x - 3, y + 3);
        ctx.lineTo(x + 3, y - 3);
      }
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.fillText(formatLength(b.y1 - b.y0, units), x + 5, (right.y + top.y) / 2 + 4);
      const label = p.name.replace(/\s*\((FV-SV|FV|SV|RV|R)\)\s*$/i, '');
      ctx.textAlign = 'center';
      ctx.fillText(label, (top.x + right.x) / 2, top.y - 6);
    }
  }, [items, planView, selectedIds, room, units, paper, warningIds, floors]);

  // Refit only when the view or the room itself changes: the parent rebuilds
  // `room` and `items` on every render, and a refit then would undo zooming.
  const roomKey = (room ? `${room.minX},${room.minY},${room.maxX},${room.maxY},${room.ceiling ?? 0}` : '') + (floors?.floors.map((f) => `${f.id}:${f.elevation}`).join(',') ?? '');
  const paintRef = useRef(paint);
  paintRef.current = paint;
  useEffect(() => {
    fittedRef.current = false;
    focusIdsRef.current = null;
    paintRef.current();
  }, [planView, roomKey]);

  useEffect(() => {
    paint();
  }, [paint, selectedIds, items, focusRequest?.n]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      fittedRef.current = false;
      paint();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [paint]);

  // Repaint when the theme changes (sheet and ink come from CSS variables).
  useEffect(() => {
    const root = document.documentElement;
    if (typeof MutationObserver === 'undefined') return;
    const mo = new MutationObserver(() => paint());
    mo.observe(root, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => mo.disconnect();
  }, [paint]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      const view = viewRef.current;
      const factor = Math.exp(-event.deltaY * 0.0015);
      const scale = Math.min(Math.max(view.scale * factor, 0.002), 5);
      const k = scale / view.scale;
      viewRef.current = {
        scale,
        offsetX: sx - (sx - view.offsetX) * k,
        offsetY: sy - (sy - view.offsetY) * k,
      };
      paint();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [paint]);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    const view = viewRef.current;
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      ox: view.offsetX,
      oy: view.offsetY,
      moved: false,
      shift: event.shiftKey || event.metaKey || event.ctrlKey,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }, []);

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      viewRef.current = { ...viewRef.current, offsetX: drag.ox + dx, offsetY: drag.oy + dy };
      paint();
    },
    [paint],
  );

  const onPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag || drag.moved) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const view = viewRef.current;
      const worldX = (event.clientX - rect.left - view.offsetX) / view.scale;
      const worldY = -(event.clientY - rect.top - view.offsetY) / view.scale;
      const id = hitTest(placedRef.current, worldX, worldY);
      if (id == null) {
        if (!drag.shift) onSelect([]);
        return;
      }
      if (drag.shift) {
        const next = new Set(selectedIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        onSelect([...next]);
      } else {
        onSelect([id]);
      }
    },
    [onSelect, selectedIds],
  );

  const onDoubleClick = useCallback(() => {
    fittedRef.current = false;
    focusIdsRef.current = null;
    paint();
  }, [paint]);

  return (
    <div
      ref={wrapRef}
      className="elevation-canvas"
      data-plan-view={planView}
      aria-label={`${planView} elevation`}
      style={{ position: 'relative', width: '100%', height: '100%', minHeight: 160, overflow: 'hidden' }}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={onDoubleClick}
        style={{ display: 'block', cursor: 'default', touchAction: 'none' }}
      />
      {pulse && (
        <span
          key={pulse.n}
          className="plan-focus-pulse"
          aria-hidden
          style={{ left: pulse.x, top: pulse.y, width: pulse.d, height: pulse.d }}
        />
      )}
    </div>
  );
}
