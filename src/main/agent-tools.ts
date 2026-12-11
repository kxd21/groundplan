/**
 * What each assistant tool does inside the running app.
 *
 * Nothing here edits a document directly. Every change goes through the same
 * IPC handler a click in the window uses (`invoke`), so an assistant gets the
 * app's door-to-wall snapping, inventory symbols, seating solver, round-trip
 * gate and Undo for free, and cannot do anything the user could not.
 *
 * The only job of this file is translation: feet measured from the room's
 * top-left corner in, logical units (tenths of an inch, sheet origin) out, and
 * short, plain results back that a model can reason about.
 */

import { loupedeckLayout } from '../shell/loupedeck-layout.js';
import type { Session } from './session.js';
import type { RVNode } from '../format/rv.js';
import { measureNode, nodeCentre, shapeFacing } from '../format/edit.js';
import { buildSchedule } from '../format/schedule.js';
import { feetToUnits, unitsToFeet, type BridgeCallReply } from '../agent/protocol.js';
import { gearGroup, gearGroupRank } from '../inventory/groups.js';
import { mountingOf } from '../inventory/mounting.js';
import { AGENT_GUIDE } from '../agent/guide.js';
import { JOINT_FAMILIES, collectJointItems, connectedRun, nextSectionOffset, joinedJoints } from '../renderer/src/item-joints.js';
import {
  SCREEN_ASPECTS,
  checkScreen,
  footLamberts,
  imageSize,
  minimumImageHeight,
  stockScreenWidth,
  type ViewingRule,
} from '../format/projection.js';
import { PROJECTORS } from '../format/projector-lenses.js';
import { findSavedView, parseSavedViews } from '../format/saved-views.js';
import { classifyFurnitureName, countFurniture } from '../renderer/src/furniture-counts.js';
import { readRoom } from '../renderer/src/gear3d/placement.js';
import { showHealth } from '../renderer/src/gear3d/show-health.js';
import { findDuplicateItems } from '../format/fix-show.js';
import { SCHEDULE_FIELDS } from '../format/schedule.js';
import { buildStableSchedule } from './schedule-metadata.js';
import { toCsv, type GearItem, type GearList } from '../gear/model.js';
import { releasesUpTo } from '../update/changelog.js';
import { AI_FEATURES } from '../agent/coverage.js';
import { placedItems } from './plan-model.js';
import { CATEGORY_LABELS, classify } from '../inventory/classify.js';
import { kindOf, ratingFor, spatialCheck, weightOf, type SpatialItem } from '../format/load-check.js';
import { worldAabb } from './overlap-check.js';
import { suggestKit, type KitCandidate } from '../format/kit-fit.js';
import type { ShowBrief } from '../format/show-brief.js';

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const VIEW_MODES = new Set(['top', 'front', 'side', '3d']);

export interface AgentHostContext {
  /** Runs a registered IPC handler as if the window had called it. */
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  session(): Session | null;
  capturePng(): Promise<Buffer | null>;
  /** Shows a document the handlers returned; `opened` means a different plan. */
  showDoc(doc: unknown, opened: boolean): void;
  /**
   * Opens a plan file the assistant named. The window's own `file:open` only
   * accepts paths the user picked in a dialog, so this is its own door: it
   * still asks before discarding unsaved work, and only opens plan files.
   */
  openPlan(path: string): Promise<{ path?: string } | null>;
  /** Asks the window about state only it holds: layers, selection, view, the drawn sheet. */
  ui?(op: string, args: Record<string, unknown>): Promise<unknown>;
  /** Draws an SVG to a PNG of the given width. */
  rasterize?(svg: string, width: number): Promise<Buffer>;
  /** Checks and normalises a path an assistant wants written, adding the extension. */
  outputPath?(path: unknown, extension: string): string;
  writeFile?(path: string, data: string | Buffer): Promise<void>;
  printPdf?(request: Record<string, unknown>, path: string): Promise<{ fits: boolean; overBy: number; pages?: number }>;
  /** Prints a self-contained HTML page to PDF. */
  printHtml?(html: string, path: string): Promise<void>;
  dxf?(): { text: string; blocks?: number; inserts?: number; loose?: number };
  scheduleCsv?(): Promise<string>;
  /** Pull sheet, hang plot (CSV) or plan report (Markdown), counted against the stock the user owns. */
  paperwork?(kind: 'pull-sheet' | 'hang-plot' | 'report', show?: Record<string, string | undefined>): Promise<string>;
  savePlanAs?(path: string): Promise<{ ok: boolean; reason?: string; path?: string; cancelled?: boolean }>;
  commands?(): Array<{ id: string; title: string; section?: string }>;
  runCommand?(id: string): Promise<{ ok: boolean; reason?: string }>;
  /** Lets the handlers read a file the assistant named (they only read files the user picked or allowed). */
  allowFile?(path: string, extensions: string[]): string;
  /** The open gear list document (Gear tab), or null. */
  gearState?(): { path?: string; dirty: boolean; lists: GearList[] } | null;
  /** Objects that travel with this one (stage and its stairs, stacks). */
  linked?(id: number): number[];
}

interface EditReply {
  ok: boolean;
  reason?: string;
  created?: number[];
  placed?: number;
  note?: string;
  text?: string;
  method?: string;
  warnings?: string[];
  buildList?: unknown;
  path?: string;
  cancelled?: boolean;
  doc?: unknown;
}

/**
 * The room as the user sees it on screen.
 *
 * Plans store y pointing UP the sheet (the canvas flips it), so the top-left
 * corner on screen is (minX, maxY) and feet "down" are negative logical y.
 */
interface Frame {
  originX: number;
  originY: number;
  widthFt: number | null;
  depthFt: number | null;
}

function frameOf(session: Session | null): Frame {
  const extent = session?.scene.roomExtent;
  if (!extent) return { originX: 0, originY: 0, widthFt: null, depthFt: null };
  return {
    originX: extent.minX,
    originY: extent.maxY,
    widthFt: unitsToFeet(extent.maxX - extent.minX),
    depthFt: unitsToFeet(extent.maxY - extent.minY),
  };
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function requireNumbers(args: Record<string, unknown>, keys: string[]): void {
  const missing = keys.filter((key) => !finite(args[key]));
  if (missing.length) throw new Error(`${missing.join(', ')} must be numbers (feet)`);
}

function idList(raw: unknown): number[] {
  // A lone id is what an assistant most often sends for one object.
  if (typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '')) raw = [raw];
  if (!Array.isArray(raw) || !raw.length) throw new Error('ids must be a non-empty list of object ids from get_plan');
  return raw.map((value) => {
    const id = Number(value);
    if (!Number.isSafeInteger(id)) throw new Error(`not an object id: ${String(value)}`);
    return id;
  });
}

function nameOf(node: RVNode): string | undefined {
  if (node.cls === 'RVLabel' && node.labels.length >= 2) return node.labels[1];
  return node.labels.find((s) => !/^(Arial|Times|Courier|Helvetica|Tahoma|Verdana|Symbol)/i.test(s));
}

const optionalFeet = (value: unknown): number | undefined => (finite(value) ? feetToUnits(value) : undefined);

function roomSpec(args: Record<string, unknown>): Record<string, unknown> {
  const shape = typeof args.shape === 'string' ? args.shape : 'rectangle';
  const spec: Record<string, unknown> = { shape };
  if (shape === 'circle') {
    const diameter = finite(args.diameterFt) ? args.diameterFt : finite(args.widthFt) ? args.widthFt : undefined;
    if (!finite(diameter)) throw new Error('a circle room needs diameterFt');
    spec.diameter = feetToUnits(diameter);
    return spec;
  }
  requireNumbers(args, ['widthFt', 'depthFt']);
  spec.width = feetToUnits(args.widthFt);
  spec.depth = feetToUnits(args.depthFt);
  if (finite(args.cornerRadiusFt)) spec.cornerRadius = feetToUnits(args.cornerRadiusFt);
  if (finite(args.notchWidthFt)) spec.notchWidth = feetToUnits(args.notchWidthFt);
  if (finite(args.notchDepthFt)) spec.notchDepth = feetToUnits(args.notchDepthFt);
  return spec;
}

const KIND_NAMES: Record<string, string> = {
  RVSegmentLine: 'line',
  RVSegmentArc: 'arc',
  RVSegmentRect: 'rectangle',
  RVSegmentPoly: 'polyline',
  RVDimensionLine: 'dimension',
  RVGeometry: 'drawing',
  RVLabel: 'text',
  RVWalls: 'walls',
  RVRoom: 'room',
  RVRegion: 'region',
};

type Box = { minX: number; minY: number; maxX: number; maxY: number };

/**
 * Where each object is DRAWN, by id: the box round its primitives.
 *
 * A node's own bounds can be stale or measured from its insertion corner (a
 * 60" round read 5 ft off its circle), so positions an assistant reads and
 * sets go by what is on screen instead.
 */
function drawnBoxes(session: Session): Map<number, Box> {
  const cached = drawnCache.get(session.scene);
  if (cached) return cached;
  const boxes = new Map<number, Box>();
  for (const p of session.scene.primitives) {
    if (p.type === 'text' || p.type === 'dimension') continue;
    let box = boxes.get(p.selectId);
    for (let i = 0; i + 1 < p.pts.length; i += 2) {
      const x = p.pts[i]!;
      const y = p.pts[i + 1]!;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (!box) {
        box = { minX: x, minY: y, maxX: x, maxY: y };
        boxes.set(p.selectId, box);
      } else {
        box.minX = Math.min(box.minX, x);
        box.minY = Math.min(box.minY, y);
        box.maxX = Math.max(box.maxX, x);
        box.maxY = Math.max(box.maxY, y);
      }
    }
  }
  drawnCache.set(session.scene, boxes);
  return boxes;
}
const drawnCache = new WeakMap<object, Map<number, Box>>();

/** The centre of an object as drawn, falling back to its stored bounds. */
function drawnCentre(session: Session | null, node: RVNode): { x: number; y: number } {
  const box = session ? drawnBoxes(session).get(node.id) : undefined;
  if (box) return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
  return (
    nodeCentre(node) ?? { x: (node.bounds.left + node.bounds.right) / 2, y: (node.bounds.top + node.bounds.bottom) / 2 }
  );
}

let describing: Session | null = null;

/** Which way an item faces, clockwise on screen, 0 to 359. */
function facingDegrees(node: RVNode): number | undefined {
  const facing = shapeFacing(node);
  if (facing == null) return undefined;
  return ((Math.round((facing * 180) / Math.PI) % 360) + 360) % 360;
}

/** One object as an assistant sees it: where it is and how big, in feet. */
function describeObject(node: RVNode, frame: Frame, layer?: string): Record<string, unknown> {
  const size = measureNode(node);
  const centre = drawnCentre(describing, node);
  const name = nameOf(node);
  return {
    id: node.id,
    name,
    // Unnamed pieces are loose drawing: say what they are instead of nothing.
    kind: name ? undefined : KIND_NAMES[node.cls] ?? node.cls.replace(/^RV/, ''),
    layer,
    xFt: unitsToFeet(centre.x - frame.originX),
    yFt: unitsToFeet(frame.originY - centre.y),
    widthFt: unitsToFeet(size.width),
    depthFt: unitsToFeet(size.height),
    // Clockwise on screen, the same sense place_items and set_object take.
    rotationDeg: facingDegrees(node),
  };
}

/** How many of each named thing the plan holds, by object, not by drawn piece. */
function tally(session: Session): Map<string, number> {
  const counts = new Map<string, number>();
  const seen = new Set<number>();
  for (const primitive of session.scene.primitives) {
    if (seen.has(primitive.selectId)) continue;
    seen.add(primitive.selectId);
    const node = session.index.byId.get(primitive.selectId);
    if (!node) continue;
    const name = nameOf(node) ?? node.cls.replace(/^RV/, '');
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

/**
 * What an edit did, so an assistant need not call get_plan after every step:
 * counts that went up or down by name, and the new objects themselves.
 */
function describeChanges(
  before: Map<string, number>,
  session: Session,
  created: number[] | undefined,
): Record<string, unknown> {
  const after = tally(session);
  const added: Record<string, number> = {};
  const removed: Record<string, number> = {};
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const delta = (after.get(name) ?? 0) - (before.get(name) ?? 0);
    if (delta > 0) added[name] = delta;
    if (delta < 0) removed[name] = -delta;
  }
  const frame = frameOf(session);
  describing = session;
  const fresh = (created ?? [])
    .map((id) => session.index.byId.get(id))
    .filter((node): node is RVNode => node != null);
  return {
    added: Object.keys(added).length ? added : undefined,
    removed: Object.keys(removed).length ? removed : undefined,
    newObjects: fresh.length && fresh.length <= 20 ? fresh.map((node) => describeObject(node, frame)) : undefined,
    objectsOnPlan: [...after.values()].reduce((sum, n) => sum + n, 0),
    unsavedChanges: session.dirty,
  };
}

/** The plan as an assistant needs to see it: compact, in feet. */
function describePlan(session: Session, args: Record<string, unknown>) {
  describing = session;
  const frame = frameOf(session);
  const needle = typeof args.nameContains === 'string' ? args.nameContains.toLowerCase() : null;
  const limit = finite(args.limit) && args.limit >= 0 ? Math.min(1000, Math.floor(args.limit)) : 150;
  const near =
    finite(args.nearXFt) && finite(args.nearYFt)
      ? { x: args.nearXFt, y: args.nearYFt, r: finite(args.radiusFt) && args.radiusFt > 0 ? args.radiusFt : 5 }
      : null;

  const seen = new Set<number>();
  const objects: Array<Record<string, unknown>> = [];
  let total = 0;
  for (const primitive of session.scene.primitives) {
    if (seen.has(primitive.selectId)) continue;
    seen.add(primitive.selectId);
    const node = session.index.byId.get(primitive.selectId);
    if (!node) continue;
    total++;
    const name = nameOf(node);
    if (needle && !(name ?? '').toLowerCase().includes(needle)) continue;
    if (objects.length >= limit) continue;
    const described = describeObject(node, frame, String(primitive.discipline ?? primitive.layer));
    if (near && Math.hypot(Number(described.xFt) - near.x, Number(described.yFt) - near.y) > near.r) continue;
    objects.push(described);
  }
  const schedule = buildSchedule(session.loaded.document);
  return {
    file: session.path,
    name: session.loaded.name,
    unsavedChanges: session.dirty,
    canUndo: session.canUndo(),
    room:
      frame.widthFt == null
        ? null
        : { widthFt: frame.widthFt, depthFt: frame.depthFt, note: 'bounding box of the walls' },
    coordinates:
      'feet from the top-left corner of the room as drawn on screen; x right, y down. ' +
      'The front of the room (stage end, where seating faces) is the bottom wall, y = room depth.',
    counts: schedule.groups.map((group) => ({ name: group.name, count: group.count })),
    objectsOnPlan: total,
    listed: objects.length,
    objects,
  };
}


const hexColor = (colorref: number): string => {
  const r = colorref & 0xff;
  const g = (colorref >> 8) & 0xff;
  const b = (colorref >> 16) & 0xff;
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
};

function parseHexColor(value: unknown): number {
  const match = typeof value === 'string' ? /^#?([0-9a-f]{6})$/i.exec(value.trim()) : null;
  if (!match) throw new Error('color must be #rrggbb, e.g. "#d00000"');
  const n = parseInt(match[1]!, 16);
  // COLORREF is 0x00BBGGRR.
  return ((n & 0xff) << 16) | (n & 0xff00) | ((n >> 16) & 0xff);
}

/** Joints of drape/truss items, from the drawn primitives, keyed by object id. */
function jointItems(session: Session) {
  return collectJointItems(session.scene.primitives, JOINT_FAMILIES);
}

/** Everything about one object, for get_object / get_selection. */
function detailObject(
  session: Session,
  id: number,
  frame: Frame,
  linked?: (id: number) => number[],
  joints?: ReturnType<typeof jointItems>,
): Record<string, unknown> {
  const node = session.index.byId.get(id);
  if (!node) return { id, missing: true, note: 'no object with that id; ids can change after undo or reopening, call get_plan' };
  const prims = session.scene.primitives.filter((p) => p.selectId === id);
  describing = session;
  const base = describeObject(node, frame, prims[0]?.discipline);
  const out: Record<string, unknown> = { ...base, kind: base.kind ?? KIND_NAMES[node.cls] ?? node.cls.replace(/^RV/, '') };
  if (prims[0]) out.color = hexColor(prims[0].color);
  const text = prims.find((p) => p.type === 'text');
  if (text?.text) {
    out.text = text.text;
    if (text.textStyle) {
      out.font = {
        sizePt: text.textStyle.size,
        bold: text.textStyle.bold || undefined,
        italic: text.textStyle.italic || undefined,
        underline: text.textStyle.underline || undefined,
        rotationDeg: text.textStyle.angleDegrees || undefined,
      };
    }
  }
  if (node.children?.length) out.parts = node.children.length;
  const partners = linked?.(id).filter((other) => other !== id) ?? [];
  if (partners.length) out.linkedWith = partners;
  const item = joints?.get(id);
  if (item && joints) {
    const joined = joinedJoints(joints, id);
    out.joints = item.joints.map((p) => ({
      xFt: unitsToFeet(p.x - frame.originX),
      yFt: unitsToFeet(frame.originY - p.y),
      joined: joined.some((j) => Math.hypot(j.x - p.x, j.y - p.y) <= 2),
    }));
    out.family = item.family;
    const run = connectedRun(joints, id);
    if (run.length > 1) out.run = run;
  }
  return out;
}

/** Crops an exported SVG to a region of the room and tags objects with their ids. */
function frameSvg(
  svg: string,
  session: Session,
  frame: Frame,
  region: { x1Ft: number; y1Ft: number; x2Ft: number; y2Ft: number } | null,
  labelIds: number[] | 'all' | null,
): string {
  let out = svg;
  const box = /viewBox="([-\d.e]+) ([-\d.e]+) ([\d.e]+) ([\d.e]+)"/.exec(out);
  let view = box ? { x: Number(box[1]), y: Number(box[2]), w: Number(box[3]), h: Number(box[4]) } : null;
  if (region) {
    // SVG y is the plan's y flipped: svgY = -planY.
    const xs = [region.x1Ft, region.x2Ft].map((ft) => frame.originX + feetToUnits(ft));
    const ys = [region.y1Ft, region.y2Ft].map((ft) => -(frame.originY - feetToUnits(ft)));
    view = {
      x: Math.min(...xs),
      y: Math.min(...ys),
      w: Math.max(12, Math.abs(xs[1]! - xs[0]!)),
      h: Math.max(12, Math.abs(ys[1]! - ys[0]!)),
    };
    out = out.replace(/viewBox="[^"]*"/, `viewBox="${view.x} ${view.y} ${view.w} ${view.h}"`);
  }
  if (labelIds && view) {
    const wanted = labelIds === 'all' ? null : new Set(labelIds);
    const size = Math.max(view.w, view.h) / 90;
    const tags: string[] = [];
    const seen = new Set<number>();
    for (const primitive of session.scene.primitives) {
      const id = primitive.selectId;
      if (seen.has(id) || (wanted && !wanted.has(id))) continue;
      seen.add(id);
      if (primitive.layer === 'walls' || primitive.layer === 'region') continue;
      const node = session.index.byId.get(id);
      if (!node) continue;
      const centre = drawnCentre(session, node);
      const x = centre.x;
      const y = -centre.y;
      if (x < view.x || x > view.x + view.w || y < view.y || y > view.y + view.h) continue;
      tags.push(
        `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size.toFixed(1)}" font-family="Helvetica,Arial" ` +
          `font-weight="700" fill="#d0021b" stroke="#fff" stroke-width="${(size / 6).toFixed(1)}" paint-order="stroke" ` +
          `text-anchor="middle" dominant-baseline="central">${id}</text>`,
      );
      if (tags.length >= 600) break;
    }
    out = out.replace(/<\/svg>\s*$/, `<g id="agent-id-tags">${tags.join('')}</g></svg>`);
  }
  return out;
}

/**
 * Words of a library search, with sizes spelled one way: 60in, 60 inch, 60″
 * and 60" are all `60"`; 6ft, 6 foot and 6′ are all `6'`.
 */
function searchTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[″”“]/g, '"')
    .replace(/[′’‘]/g, "'")
    .replace(/(\d+(?:\.\d+)?)\s*(?:inches|inch|in)\b/g, '$1"')
    .replace(/(\d+(?:\.\d+)?)\s*(?:feet|foot|ft)\b/g, "$1'")
    .replace(/(\d)\s*[x×]\s*(\d)/g, '$1 $2')
    .replace(/[^a-z0-9'".]+/g, ' ')
    .split(' ')
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t && !['a', 'an', 'the', 'of', 'with', 'and', 'for'].includes(t))
    .map((t) => (t.length > 3 && t.endsWith('s') && !/\d/.test(t) ? t.slice(0, -1) : t));
}

/** How many query words a name holds; a bare number matches that size in inches or feet. */
function matchScore(query: string[], name: string[]): number {
  let score = 0;
  for (const q of query) {
    const bare = /^\d+(\.\d+)?$/.test(q);
    if (
      name.some(
        (n) => n === q || (bare && (n === `${q}"` || n === `${q}'`)) || (!/\d/.test(q) && q.length >= 3 && n.startsWith(q)),
      )
    ) {
      score++;
    }
  }
  return score;
}

/**
 * The seating solver counts a crescent or cabaret table by the chairs a full
 * round would hold and then leaves the stage side open (about 60% / 70% of the
 * ring). People say "crescent rounds of 6", meaning six chairs, so convert.
 */
function seatsForTable(style: string, args: Record<string, unknown>): number | undefined {
  const n = finite(args.seatsPerTable) ? Math.round(args.seatsPerTable) : undefined;
  if (n === undefined || (style !== 'crescent' && style !== 'cabaret')) return n;
  const share = style === 'cabaret' ? 0.7 : 0.6;
  for (let full = n; full <= 24; full++) if (Math.max(1, Math.round(full * share)) === n) return full;
  return Math.min(24, Math.ceil(n / share));
}

const ALIGN_MODES: Record<string, string> = {
  left: 'align-left',
  center: 'align-center',
  right: 'align-right',
  // Screen up is plan +y, so the top of the screen is the plan's maximum y.
  top: 'align-top',
  middle: 'align-middle',
  bottom: 'align-bottom',
  'distribute-horizontal': 'distribute-horizontal',
  'distribute-vertical': 'distribute-vertical',
};

/** Every placed item as a box in space, for clash and load checks. */
export function spatialItems(session: Session): SpatialItem[] {
  const out: SpatialItem[] = [];
  for (const item of placedItems(session.loaded.document)) {
    const node = session.index.byId.get(item.nodeId);
    const box = node ? worldAabb(node) : null;
    if (!box) continue;
    const category = kindOf(item.name, classify(item.name).category);
    out.push({
      id: item.nodeId,
      name: item.name,
      category,
      minX: box.minX,
      minY: box.minY,
      maxX: box.maxX,
      maxY: box.maxY,
      bottom: item.elevation,
      top: Math.max(item.top, item.elevation),
      weightLb: item.spec.weightLb ?? undefined,
    });
  }
  return out;
}

/** What a placed item is, how big it is in 3D, what it weighs and carries, and what it hits. */
function spaceFacts(items: SpatialItem[], id: number): Record<string, unknown> | null {
  const item = items.find((candidate) => candidate.id === id);
  if (!item) return null;
  const report = spatialCheck(items, new Set([id]));
  const weight = weightOf(item);
  const rating = ratingFor(item.name, item.category);
  const load = report.loads.find((l) => l.id === id);
  const restsOn = report.loads.filter((l) => l.carries.some((c) => c.id === id)).map((l) => ({ id: l.id, name: l.name }));
  return {
    whatItIs: item.category && item.category !== 'not-drawn' ? CATEGORY_LABELS[item.category] : undefined,
    heightFt: unitsToFeet(item.top - item.bottom) || undefined,
    topFt: unitsToFeet(item.top),
    weightLb: weight.weightLb,
    weightEstimated: weight.estimated || undefined,
    rated: rating
      ? {
          loadLb: rating.ratedLb,
          perSqFtLb: rating.perSqFtLb,
          carriesOnly: rating.onlyCarries ? 'drape' : undefined,
          notASupport: rating.notASupport || undefined,
          basis: rating.basis,
        }
      : undefined,
    restsOn: restsOn.length ? restsOn : undefined,
    carrying: load ? { loadLb: load.loadLb, status: load.status, note: load.note, items: load.carries } : undefined,
    clashesWith: report.conflicts.length
      ? report.conflicts.map((c) => ({ id: c.a === id ? c.b : c.a, name: c.a === id ? c.bName : c.aName, hint: c.hint }))
      : undefined,
  };
}

const LENGTH_NOTE = 'Lengths in settings (snapStep, nudgeStep, fineNudgeStep) are in tenths of an inch: 120 = 1 ft.';

export function createAgentDispatcher(ctx: AgentHostContext) {
  const call = async (channel: string, ...args: unknown[]): Promise<EditReply> => {
    try {
      const reply = (await ctx.invoke(channel, ...args)) as EditReply | null | undefined;
      return reply ?? { ok: false, reason: 'nothing changed' };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  };

  /** Feet from the on-screen top-left of the room → logical units on the sheet. */
  const at = (xFt: unknown, yFt: unknown) => {
    const frame = frameOf(ctx.session());
    return { x: frame.originX + feetToUnits(xFt), y: frame.originY - feetToUnits(yFt) };
  };

  const finish = (reply: EditReply, extra?: Record<string, unknown>): BridgeCallReply => {
    if (reply.doc) ctx.showDoc(reply.doc, false);
    if (!reply.ok) return { ok: false, reason: reply.reason ?? (reply.cancelled ? 'the user cancelled' : 'refused') };
    return {
      ok: true,
      result: {
        ok: true,
        // A seating fill creates hundreds of ids; the count is what matters.
        created: reply.created && reply.created.length > 20 ? undefined : reply.created,
        createdCount: reply.created?.length,
        note: reply.note ?? reply.text,
        warnings: reply.warnings,
        ...extra,
      },
    };
  };

  /** What the shop owns, by name: the stock pull sheets count against. */
  const ownedStock = async (): Promise<Array<{ name: string; quantity: number }>> => {
    const state = (await ctx.invoke('inventory:list', '', null, null).catch(() => null)) as {
      items?: Array<{ name: string; quantityOwned?: number | null }>;
    } | null;
    return (state?.items ?? [])
      .filter((item) => typeof item.quantityOwned === 'number')
      .map((item) => ({ name: item.name, quantity: item.quantityOwned as number }));
  };

  /** Puts placed items at a height above the floor (null: back to their usual height). */
  const setHeights = async (list: number[], height: number | null): Promise<BridgeCallReply> => {
    const info = (await ctx.invoke('plan:selection-elevations', list)) as Array<{ id: number; key: string }>;
    const done: number[] = [];
    const refused: Array<{ id: number; reason: string }> = [];
    let last: EditReply | null = null;
    for (const row of info ?? []) {
      if (!row.key) {
        refused.push({ id: row.id, reason: 'not a placed item (labels, walls and lines have no height)' });
        continue;
      }
      const reply = (await ctx.invoke('plan:set-elevation', row.key, height === null ? null : feetToUnits(height))) as EditReply;
      if (reply.ok) {
        done.push(row.id);
        last = reply;
      } else refused.push({ id: row.id, reason: reply.reason ?? 'refused' });
    }
    if (last?.doc) ctx.showDoc(last.doc, false);
    if (!done.length) return { ok: false, reason: refused[0]?.reason ?? 'nothing to change' };
    return { ok: true, result: { ok: true, set: done.length, heightFt: height, refused: refused.length ? refused : undefined } };
  };

  /** Heights above the floor for get_object, keyed by id (placed items only). */
  const elevationsOf = async (list: number[]): Promise<Map<number, { elevationFt: number; elevationGuessed?: boolean }>> => {
    const out = new Map<number, { elevationFt: number; elevationGuessed?: boolean }>();
    const rows = (await ctx.invoke('plan:selection-elevations', list).catch(() => [])) as Array<{
      id: number;
      key: string;
      elevation: number;
      inferred: boolean;
    }>;
    for (const row of rows ?? []) {
      if (!row?.key || !finite(row.elevation)) continue;
      out.set(row.id, { elevationFt: unitsToFeet(row.elevation), elevationGuessed: row.inferred || undefined });
    }
    return out;
  };

  const needPlan = (): Session => {
    const session = ctx.session();
    if (!session) throw new Error('no plan is open. Use new_plan or open_plan first');
    return session;
  };

  /** Tools that read or switch plans; everything else edits and reports its changes. */
  const READ_ONLY = new Set([
    'check_clearance',
    // Inventory tools change the company library, never the open plan.
    'list_inventory',
    'get_inventory_item',
    'update_inventory_item',
    'get_plan',
    'get_plan_image',
    'get_object',
    'get_selection',
    'select_objects',
    'get_report',
    'show_health',
    'list_layers',
    'set_layer',
    'set_object_state',
    'set_view',
    'search_library',
    'copy_objects',
    'new_plan',
    'open_plan',
    'calculate_projection',
    'export_plan',
    'list_recent_plans',
    'run_command',
    'get_settings',
    'set_settings',
    'get_app_info',
    'control_surfaces',
    'help',
    // The patch list lives beside the drawing; it never changes what is placed.
    'patch_list',
  ]);

  const ui = async (op: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    if (!ctx.ui) throw new Error('this needs the VenueDraft window');
    return ((await ctx.ui(op, args)) ?? {}) as Record<string, unknown>;
  };

  /** Runs a batch edit and shows the result; refusals come back as a reason. */
  const batch = async (kind: string, list: number[], a = 0, b = 0, options?: Record<string, unknown>) =>
    finish(options ? await call('edit:batch', kind, list, a, b, options) : await call('edit:batch', kind, list, a, b));

  async function dispatch(tool: string, args: Record<string, unknown>): Promise<BridgeCallReply> {
    const session = READ_ONLY.has(tool) ? null : ctx.session();
    const before = session ? tally(session) : null;
    const reply = await run(tool, args);
    const after = ctx.session();
    if (!before || !after || !reply.ok) return reply;
    const result = (reply.result ?? { ok: true }) as Record<string, unknown>;
    const created = Array.isArray(result.created)
      ? (result.created as number[])
      : Array.isArray(result.results)
        ? (result.results as Array<{ id?: number }>).map((r) => r.id).filter((id): id is number => finite(id))
        : finite(result.id)
          ? [result.id]
          : undefined;
    return { ...reply, result: { ...result, changes: describeChanges(before, after, created) } };
  }

  async function run(tool: string, args: Record<string, unknown>): Promise<BridgeCallReply> {
    // "id": 12 where the tool wants "ids": [12] is the commonest slip; take it.
    if (args.ids === undefined && args.id !== undefined) args = { ...args, ids: [args.id] };
    try {
      switch (tool) {
        case 'get_plan': {
          const session = ctx.session();
          if (!session) return { ok: true, result: { open: false, note: 'no plan is open; use new_plan or open_plan' } };
          return { ok: true, result: describePlan(session, args) };
        }

        case 'get_plan_image': {
          if (typeof args.view === 'string' && args.view !== 'top') {
            if (!VIEW_MODES.has(args.view)) throw new Error('view must be top, front, side or 3d');
            needPlan();
            const before = await ui('view.set', {});
            await ui('view.set', { mode: args.view });
            // Elevations draw at once; 3D builds its scene and eases the camera.
            await pause(args.view === '3d' ? 1500 : 600);
            const png = await ctx.capturePng();
            if (args.keepView !== true && before.mode && before.mode !== args.view) await ui('view.set', { mode: before.mode });
            if (!png) return { ok: false, reason: 'the VenueDraft window is not showing' };
            return {
              ok: true,
              imagePng: png.toString('base64'),
              result: {
                ok: true,
                what: `the ${args.view === '3d' ? '3D view' : `${args.view} elevation`} (a screenshot of the window)`,
                note: args.view === '3d' ? 'Aim the camera with set_view camera / turnDeg / zoom, then look again.' : undefined,
              },
            };
          }
          if (args.what === 'window' || !ctx.ui || !ctx.rasterize) {
            const png = await ctx.capturePng();
            if (!png) return { ok: false, reason: 'the VenueDraft window is not showing' };
            return { ok: true, imagePng: png.toString('base64'), result: { ok: true, what: 'window' } };
          }
          const session = needPlan();
          const frame = frameOf(session);
          const drawn = await ui('drawing.svg', { sheet: false });
          const region =
            args.region && typeof args.region === 'object'
              ? (args.region as { x1Ft: number; y1Ft: number; x2Ft: number; y2Ft: number })
              : null;
          if (region) requireNumbers(region as unknown as Record<string, unknown>, ['x1Ft', 'y1Ft', 'x2Ft', 'y2Ft']);
          const labels =
            args.labelIds === true ? ('all' as const) : Array.isArray(args.labelIds) ? idList(args.labelIds) : null;
          const svg = frameSvg(String(drawn.svg ?? ''), session, frame, region, labels);
          const width = finite(args.widthPx) ? Math.max(400, Math.min(2400, Math.round(args.widthPx))) : 1600;
          const png = await ctx.rasterize(svg, width);
          return {
            ok: true,
            imagePng: png.toString('base64'),
            result: {
              ok: true,
              what: region ? 'part of the plan' : 'the plan',
              layersShown: drawn.layers,
              note: 'North of the page is the top wall; the front of the room is the bottom wall.',
            },
          };
        }

        case 'get_object': {
          const session = needPlan();
          const frame = frameOf(session);
          const joints = jointItems(session);
          const list = idList(args.ids).slice(0, 100);
          const heights = await elevationsOf(list);
          const space = spatialItems(session);
          return {
            ok: true,
            result: {
              objects: list.map((id) => ({
                ...detailObject(session, id, frame, ctx.linked, joints),
                ...heights.get(id),
                ...spaceFacts(space, id),
              })),
            },
          };
        }

        case 'get_selection': {
          const session = needPlan();
          const picked = await ui('selection.get');
          const list = Array.isArray(picked.ids) ? (picked.ids as number[]) : [];
          const frame = frameOf(session);
          const joints = jointItems(session);
          return {
            ok: true,
            result: {
              selected: list.length,
              objects: list.slice(0, 100).map((id) => detailObject(session, id, frame, ctx.linked, joints)),
              note: list.length ? undefined : 'nothing is selected in the window',
            },
          };
        }

        case 'select_objects': {
          const session = needPlan();
          const list = Array.isArray(args.ids) ? args.ids.map(Number).filter((id) => session.index.byId.has(id)) : [];
          await ui('selection.set', { ids: list });
          return { ok: true, result: { ok: true, selected: list.length } };
        }

        case 'get_report': {
          const session = needPlan();
          switch (args.kind) {
            case 'counts': {
              const schedule = buildSchedule(session.loaded.document);
              return {
                ok: true,
                result: {
                  kind: 'counts',
                  groups: schedule.groups.map((group) => ({ name: group.name, count: group.count })),
                },
              };
            }
            case 'seating': {
              // The same counts as the status bar: the scene knows which pieces
              // of a Room Viewer table set are chairs, whatever they are named.
              const inventory = (session.scene as { inventory?: Array<{ name: string; count?: number; category?: string }> })
                .inventory ?? [];
              const { chairs, tables } = countFurniture(inventory);
              const brief = (await ctx.invoke('plan:show-brief').catch(() => null)) as {
                brief?: { targetAttendance?: number };
              } | null;
              return {
                ok: true,
                result: {
                  kind: 'seating',
                  chairs,
                  tables,
                  targetAttendance: brief?.brief?.targetAttendance,
                  byName: inventory
                    .filter((row) => row.category === 'chair' || row.category === 'table' || classifyFurnitureName(row.name) !== 'gear')
                    .map((row) => ({ name: row.name, count: row.count ?? 1 })),
                },
              };
            }
            case 'load':
              return { ok: true, result: { kind: 'load', ...(((await ctx.invoke('plan:load-summary')) ?? {}) as object) } };
            case 'cables':
              return { ok: true, result: { kind: 'cables', runs: (await ctx.invoke('plan:cable-schedule')) ?? [] } };
            case 'av':
              return { ok: true, result: { kind: 'av', ...(((await ctx.invoke('plan:av-summary')) ?? {}) as object) } };
            case 'brief':
              return { ok: true, result: { kind: 'brief', ...(((await ctx.invoke('plan:show-brief')) ?? {}) as object) } };
            case 'allocation':
              return {
                ok: true,
                result: { kind: 'allocation', ...(((await ctx.invoke('plan:allocation', await ownedStock())) ?? {}) as object) },
              };
            default:
              throw new Error('kind must be counts, seating, load, cables, av, brief or allocation');
          }
        }

        case 'set_show_info': {
          needPlan();
          const fields = [
            'name',
            'client',
            'jobNumber',
            'venue',
            'roomName',
            'address',
            'eventStart',
            'eventEnd',
            'loadIn',
            'loadOut',
            'venueContact',
            'productionContact',
            'notes',
          ];
          const patch: Record<string, unknown> = {};
          for (const key of fields) if (typeof args[key] === 'string') patch[key] = args[key];
          if (finite(args.targetAttendance)) patch.targetAttendance = Math.round(args.targetAttendance);
          if (!Object.keys(patch).length) throw new Error('give at least one field to set');
          const reply = (await ctx.invoke('plan:show-brief-set', patch)) as EditReply & { brief?: unknown };
          if (reply?.doc) ctx.showDoc(reply.doc, false);
          if (!reply?.ok) return { ok: false, reason: reply?.reason ?? 'the brief could not be saved' };
          return { ok: true, result: { ok: true, set: Object.keys(patch), brief: reply.brief } };
        }

        case 'list_layers': {
          needPlan();
          return { ok: true, result: await ui('layers.get') };
        }

        case 'set_layer': {
          needPlan();
          if (typeof args.layer !== 'string' || !args.layer) throw new Error('layer is required (see list_layers)');
          await ui('layers.set', args);
          const layers = await ui('layers.get');
          const id = args.layer;
          const now = (layers.layers as Array<Record<string, unknown>>).find(
            (l) => l.id === id || String(l.name).toLowerCase() === id.toLowerCase(),
          );
          return { ok: true, result: { ok: true, layer: now ?? layers.layers } };
        }

        case 'set_object_state': {
          needPlan();
          const list = idList(args.ids);
          if (typeof args.hidden !== 'boolean' && typeof args.locked !== 'boolean') {
            throw new Error('give hidden and/or locked (true or false)');
          }
          await ui('objects.state', { ids: list, hidden: args.hidden, locked: args.locked });
          return { ok: true, result: { ok: true, ids: list } };
        }

        case 'set_view': {
          const sizeOnly = args.interfaceSize != null && args.fit !== true && !finite(args.rotationDeg) && args.mode === undefined && args.present === undefined;
          if (!sizeOnly) needPlan();
          const camera = ['camera', 'turnDeg', 'zoom', 'walls3d'].some((key) => args[key] !== undefined);
          const any = args.fit === true || finite(args.rotationDeg) || typeof args.mode === 'string' || typeof args.present === 'boolean' || args.interfaceSize != null || camera;
          if (!any) throw new Error('give at least one of fit, rotationDeg, interfaceSize, mode, camera, turnDeg, zoom, walls3d, present');
          if (typeof args.mode === 'string' && !VIEW_MODES.has(args.mode)) throw new Error('mode must be top, front, side or 3d');
          const { camera: cam, turnDeg, zoom, walls3d, ...rest } = args;
          let view = await ui('view.set', rest);
          if (camera) {
            if (view.mode !== '3d') {
              view = await ui('view.set', { mode: '3d' });
              await pause(1200);
            }
            view = await ui('view.camera', { camera: cam, turnDeg, zoom, walls3d });
          }
          return { ok: true, result: { ok: true, ...view } };
        }

        case 'seat_view': {
          needPlan();
          const action = String(args.action ?? 'status');
          const ask: Record<string, unknown> = {
            action,
            distances: args.distances,
            turnRightDeg: args.turnRightDeg,
            turnUpDeg: args.turnUpDeg,
            show: args.show,
            ratings: args.ratings,
          };
          if (action === 'measure') {
            if (Array.isArray(args.ids) && args.ids.length === 2) ask.ids = idList(args.ids);
            else if (Array.isArray(args.points) && args.points.length === 2) {
              const pts = args.points as Array<Record<string, unknown>>;
              pts.forEach((pt) => requireNumbers(pt, ['xFt', 'yFt']));
              ask.points = pts.map((pt) => at(pt.xFt, pt.yFt));
            } else throw new Error('measure needs ids (two objects) or points (two {xFt, yFt})');
          }
          if (action === 'sit') {
            if (finite(args.id)) ask.id = Number(args.id);
            else if (finite(args.seat)) ask.seat = Number(args.seat);
            else if (finite(args.xFt) && finite(args.yFt)) Object.assign(ask, at(args.xFt, args.yFt));
            else throw new Error('sit needs id, seat, or xFt and yFt');
          }
          const seen = await ui('seat.set', ask);
          // Distances come back in metres from the 3D view; the bridge speaks feet.
          const measurements = Array.isArray(seen.measurements)
            ? (seen.measurements as Array<{ label: string; metres: number }>).map((m) => ({
                label: m.label,
                distanceFt: Math.round((m.metres / 0.3048) * 100) / 100,
              }))
            : [];
          return { ok: true, result: { ok: true, ...seen, measurements } };
        }

        case 'export_3d': {
          needPlan();
          if (!ctx.outputPath || !ctx.writeFile) throw new Error('exporting needs the VenueDraft app');
          const what = String(args.what ?? '');
          if (!['picture', 'video', 'ratings'].includes(what)) throw new Error('what must be picture, video or ratings');
          const made = (await ui('seat.export', { what, views: args.views, holdSeconds: args.holdSeconds })) as Record<string, unknown>;
          const ext = String(made.ext ?? 'png');
          const path = ctx.outputPath(args.path, ext);
          if (typeof made.html === 'string') {
            if (!ctx.printHtml) throw new Error('printing needs the VenueDraft app');
            await ctx.printHtml(made.html, path);
          } else await ctx.writeFile(path, Buffer.from(String(made.base64 ?? ''), 'base64'));
          return { ok: true, result: { ok: true, path, ...(made.views ? { views: made.views } : {}) } };
        }

        case 'list_views': {
          needPlan();
          const views = parseSavedViews(await ctx.invoke('plan:saved-views'));
          return { ok: true, result: { views: views.map((v) => ({ id: v.id, name: v.name, fromSeat: v.seatId ?? null })) } };
        }

        case 'save_view': {
          needPlan();
          const name = typeof args.name === 'string' ? args.name : undefined;
          return { ok: true, result: { ok: true, ...(await ui('views.save', { name })) } };
        }

        case 'go_to_view':
        case 'delete_view': {
          needPlan();
          const key = String(args.name ?? args.id ?? '').trim();
          if (!key) throw new Error('give the view name or id (list_views shows them)');
          const views = parseSavedViews(await ctx.invoke('plan:saved-views'));
          const view = findSavedView(views, key);
          if (!view) throw new Error(`no saved view "${key}" (list_views shows them)`);
          if (tool === 'go_to_view') return { ok: true, result: { ok: true, ...(await ui('views.go', { view })) } };
          const reply = await call('plan:set-saved-views', views.filter((v) => v.id !== view.id));
          if (reply.ok) await ui('views.reload').catch(() => undefined);
          return finish(reply);
        }

        case 'set_elevation': {
          needPlan();
          const list = idList(args.ids);
          const height = args.heightFt === null ? null : finite(args.heightFt) ? args.heightFt : undefined;
          if (height === undefined) throw new Error('heightFt must be a number of feet, or null to clear it');
          if (height !== null && height < 0) throw new Error('heightFt cannot be below the floor');
          return setHeights(list, height);
        }

        case 'check_space': {
          const session = needPlan();
          const items = spatialItems(session);
          const focus = Array.isArray(args.ids) && args.ids.length ? new Set(idList(args.ids)) : undefined;
          const report = spatialCheck(items, focus);
          const problems = report.loads.filter((l) => l.status !== 'ok');
          const limit = finite(args.limit) && args.limit > 0 ? Math.min(500, Math.floor(args.limit)) : 100;
          return {
            ok: true,
            result: {
              checked: focus ? focus.size : items.length,
              clashes: report.conflicts.slice(0, limit).map((c) => ({ ...c })),
              moreClashes: report.conflicts.length > limit ? report.conflicts.length - limit : undefined,
              loadProblems: problems.slice(0, limit),
              loadsOk: report.loads.filter((l) => l.status === 'ok').map((l) => ({ id: l.id, name: l.name, note: l.note })),
              note:
                'Planning check, not a rigging sign-off. Weights marked estimated are typical for the kind of item; ratings are conservative typical figures with their basis.',
            },
          };
        }

        case 'clear_plan': {
          needPlan();
          if (args.what === 'stage') return finish(await call('plan:stage-clear'));
          if (args.what !== 'seating' && args.what !== 'gear' && args.what !== 'all') {
            throw new Error('what must be seating, gear, all or stage');
          }
          return finish(await call('plan:clear-furniture', args.what));
        }

        case 'plan_versions': {
          needPlan();
          if (args.action === 'list') {
            const list = ((await ctx.invoke('versions:list')) ?? []) as Array<Record<string, unknown>>;
            return { ok: true, result: { versions: list } };
          }
          if (args.action === 'save') {
            const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : 'Saved by AI assistant';
            const reply = (await ctx.invoke('versions:save', name)) as EditReply & { version?: unknown };
            return reply.ok ? { ok: true, result: { ok: true, saved: reply.version } } : finish(reply);
          }
          if (args.action === 'restore') {
            if (typeof args.id !== 'string' || !args.id) throw new Error('id is required: call plan_versions list first');
            return finish(await call('versions:restore', args.id));
          }
          if (args.action === 'rename' || args.action === 'delete') {
            if (typeof args.id !== 'string' || !args.id) throw new Error('id is required: call plan_versions list first');
            if (args.action === 'rename') {
              const name = typeof args.name === 'string' ? args.name.trim() : '';
              if (!name) throw new Error('name is required to rename a version');
              const done = await ctx.invoke('versions:rename', args.id, name);
              return done ? { ok: true, result: { ok: true } } : { ok: false, reason: 'no version with that id' };
            }
            const done = await ctx.invoke('versions:delete', args.id);
            return done ? { ok: true, result: { ok: true } } : { ok: false, reason: 'no version with that id' };
          }
          throw new Error('action must be list, save, restore, rename or delete');
        }

        case 'patch_list': {
          const session = needPlan();
          type Report = {
            cables: Array<{ id: string; type: string; label?: string; lengthFt?: number; from: { item: string; port: string; key?: string }; to: { item: string; port: string; key?: string }; runKey?: string }>;
            devices: Array<{ name: string; planName?: string; zone?: string; inputs?: string[]; outputs?: string[] }>;
            rows: Array<{ id: string; fromId: number | null; toId: number | null; needFt: number | null; source: string; stockFt: number | null; pullName: string; guessed: boolean }>;
            pull: Array<{ name: string; type: string; stockFt: number | null; count: number; estimated: number }>;
            runs: Array<{ key: string; id: number; name: string; lengthFt: number }>;
          };
          const read = async () => ((await ctx.invoke('plan:patches')) ?? { cables: [], devices: [], rows: [], pull: [], runs: [] }) as Report;
          const text = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
          const write = async (cables: Report['cables'], devices: Report['devices'], extra?: Record<string, unknown>) => {
            const reply = (await ctx.invoke('plan:set-patches', { cables, devices })) as EditReply & { report?: Report };
            if (reply.doc) ctx.showDoc(reply.doc, false);
            if (!reply.ok) return { ok: false, reason: reply.reason ?? 'could not change the patch list' } as BridgeCallReply;
            const r = reply.report;
            return {
              ok: true,
              result: { ok: true, cables: r?.cables.length ?? cables.length, pull: r?.pull, ...extra },
            } as BridgeCallReply;
          };
          const rowView = (r: Report, filter = '') => {
            const rows = new Map(r.rows.map((x) => [x.id, x] as const));
            const q = filter.toLowerCase();
            return r.cables
              .filter((c) => !q || [c.type, c.label ?? '', c.from.item, c.from.port, c.to.item, c.to.port].join(' ').toLowerCase().includes(q))
              .map((c) => {
                const row = rows.get(c.id);
                return {
                  id: c.id,
                  type: c.type,
                  label: c.label || undefined,
                  from: `${c.from.item}${c.from.port ? ` · ${c.from.port}` : ''}`,
                  to: `${c.to.item}${c.to.port ? ` · ${c.to.port}` : ''}`,
                  fromObjectId: row?.fromId ?? undefined,
                  toObjectId: row?.toId ?? undefined,
                  pinned: c.from.key || c.to.key ? true : undefined,
                  typedFt: c.lengthFt,
                  needFt: row?.needFt ?? undefined,
                  lengthFrom: row?.source,
                  pull: row?.pullName,
                };
              });
          };
          const action = args.action;
          if (action === 'show') {
            await ui('cable.show');
            return { ok: true, result: { ok: true, note: 'Cable mode is open under the plan' } };
          }
          const r = await read();
          if (action === 'list' || action == null) {
            const rows = rowView(r, text(args.filter));
            return {
              ok: true,
              result: {
                count: rows.length,
                cables: rows.slice(0, 500),
                truncated: rows.length > 500 || undefined,
                notOnPlan: r.rows.filter((x) => x.source === 'unknown').length,
                note: 'lengthFrom: typed, run (a drawn cable run), plan (estimated from where the gear sits), unknown (an end is not placed)',
              },
            };
          }
          if (action === 'pull') return { ok: true, result: { lines: r.pull, total: r.pull.reduce((n, l) => n + l.count, 0) } };
          if (action === 'devices') {
            const { patchDevices } = await import('../format/patch.js');
            const { suggestPorts } = await import('../format/patch-ports.js');
            const devices = patchDevices({ cables: r.cables, devices: r.devices }).map((d) => {
              const own = r.devices.find((x) => x.name.toLowerCase() === d.name.toLowerCase());
              const sug = suggestPorts(d.name);
              return {
                name: d.name,
                planName: own?.planName,
                zone: own?.zone,
                usedOutputs: d.outputs,
                usedInputs: d.inputs,
                suggestedOutputs: sug.outputs.length ? sug.outputs : undefined,
                suggestedInputs: sug.inputs.length ? sug.inputs : undefined,
              };
            });
            return { ok: true, result: { devices } };
          }
          if (action === 'add') {
            const list = Array.isArray(args.cables) ? (args.cables as Array<Record<string, unknown>>).slice(0, 500) : [];
            if (!list.length) throw new Error('cables is required: [{type, fromItem, fromPort, toItem, toPort}]');
            const { newPatchId, canonicalType } = await import('../format/patch.js');
            const added = list.map((c) => ({
              id: newPatchId(),
              type: canonicalType(text(c.type)) || 'Other',
              ...(text(c.label) ? { label: text(c.label) } : {}),
              ...(finite(c.lengthFt) && (c.lengthFt as number) > 0 ? { lengthFt: c.lengthFt as number } : {}),
              from: { item: text(c.fromItem), port: text(c.fromPort) },
              to: { item: text(c.toItem), port: text(c.toPort) },
            }));
            return write([...r.cables, ...added], r.devices, { added: added.map((a) => a.id) });
          }
          if (action === 'update') {
            const id = text(args.id);
            const cable = r.cables.find((c) => c.id === id);
            if (!cable) throw new Error('no cable with that id: call patch_list list first');
            const next = structuredClone(cable);
            const { canonicalType } = await import('../format/patch.js');
            if (args.type != null) next.type = canonicalType(text(args.type)) || 'Other';
            if (args.label != null) next.label = text(args.label) || undefined;
            if (args.lengthFt != null) next.lengthFt = finite(args.lengthFt) && (args.lengthFt as number) > 0 ? (args.lengthFt as number) : undefined;
            if (args.fromItem != null) next.from = { item: text(args.fromItem), port: next.from.port };
            if (args.fromPort != null) next.from.port = text(args.fromPort);
            if (args.toItem != null) next.to = { item: text(args.toItem), port: next.to.port };
            if (args.toPort != null) next.to.port = text(args.toPort);
            const keyOf = (objectId: unknown) => {
              const item = placedItems(session.loaded.document).find((p) => p.nodeId === Number(objectId));
              if (!item) throw new Error(`no placed object with id ${String(objectId)}: call get_plan for ids`);
              return item;
            };
            if (args.fromObjectId != null) {
              const item = keyOf(args.fromObjectId);
              next.from = { item: next.from.item || item.name, port: next.from.port, key: item.key };
            }
            if (args.toObjectId != null) {
              const item = keyOf(args.toObjectId);
              next.to = { item: next.to.item || item.name, port: next.to.port, key: item.key };
            }
            if (args.runId != null) {
              if (Number(args.runId) === 0) delete next.runKey;
              else {
                const run = r.runs.find((x) => x.id === Number(args.runId));
                if (!run) throw new Error('that id is not a drawn cable run (draw one with add_cable_run)');
                next.runKey = run.key;
              }
            }
            return write(r.cables.map((c) => (c.id === id ? next : c)), r.devices);
          }
          if (action === 'remove') {
            const ids = new Set(Array.isArray(args.ids) ? args.ids.map(String) : []);
            if (!ids.size) throw new Error('ids is required');
            const kept = r.cables.filter((c) => !ids.has(c.id));
            return write(kept, r.devices, { removed: r.cables.length - kept.length });
          }
          if (action === 'clear') return write([], r.devices, { removed: r.cables.length });
          if (action === 'set_device') {
            const name = text(args.name);
            if (!name) throw new Error('name is required');
            const k = name.toLowerCase();
            const own = r.devices.find((d) => d.name.toLowerCase() === k) ?? { name };
            const listOf = (v: unknown) => (Array.isArray(v) ? v.map(text).filter(Boolean) : undefined);
            const next = {
              name: own.name,
              planName: args.planName != null ? text(args.planName) || undefined : own.planName,
              zone: args.zone != null ? text(args.zone) || undefined : own.zone,
              inputs: listOf(args.inputs) ?? own.inputs,
              outputs: listOf(args.outputs) ?? own.outputs,
            };
            return write(r.cables, [...r.devices.filter((d) => d.name.toLowerCase() !== k), next]);
          }
          if (action === 'import') {
            const csv = typeof args.csv === 'string' ? args.csv : '';
            const path = text(args.path);
            if (!csv && !path) throw new Error('give csv (the text) or path (a .csv file)');
            const reply = (await ctx.invoke('plan:patches-import', {
              ...(csv ? { text: csv } : { path }),
              mode: args.mode === 'replace' ? 'replace' : 'add',
            })) as EditReply & { imported?: number; skipped?: number; warnings?: string[]; report?: Report };
            if (reply.doc) ctx.showDoc(reply.doc, false);
            if (!reply.ok) return { ok: false, reason: reply.reason ?? 'could not read that patch list' };
            return {
              ok: true,
              result: {
                ok: true,
                imported: reply.imported,
                skipped: reply.skipped || undefined,
                warnings: reply.warnings?.length ? reply.warnings : undefined,
                cables: reply.report?.cables.length,
                pull: reply.report?.pull,
              },
            };
          }
          if (action === 'export') {
            const path = text(args.path);
            const reply = (await ctx.invoke('plan:patches-export', path ? { path } : { returnText: true })) as {
              ok: boolean;
              path?: string;
              csv?: string;
              reason?: string;
            };
            if (!reply.ok) return { ok: false, reason: reply.reason ?? 'could not export' };
            return { ok: true, result: path ? { ok: true, path: reply.path } : { ok: true, csv: reply.csv } };
          }
          throw new Error('action must be list, add, update, remove, clear, import, export, pull, devices, set_device or show');
        }

        case 'fix_show': {
          const session = needPlan();
          const fixes = findDuplicateItems(session.scene);
          if (args.apply !== true || !fixes.length) {
            return { ok: true, result: { duplicates: fixes, note: fixes.length ? 'call again with apply true to remove them' : 'no items are drawn twice' } };
          }
          return finish(await call('edit:batch', 'delete', fixes.map((f) => f.id)), { removed: fixes });
        }

        case 'gear_list': {
          const state = () => ctx.gearState?.() ?? null;
          const summary = (gear: ReturnType<typeof state>) => {
            if (!gear) return { open: false, note: 'no gear list is open; action "new" starts one' };
            const rows = (items: GearItem[]): unknown[] =>
              items.map((item) => ({
                id: item.id,
                quantity: item.quantity,
                description: item.description,
                checked: item.checked || undefined,
                note: item.note || undefined,
                package: item.children.length ? rows(item.children) : undefined,
              }));
            return {
              open: true,
              path: gear.path,
              unsaved: gear.dirty,
              lists: gear.lists.map((list, listIndex) => ({
                listIndex,
                title: list.title,
                departments: list.departments.map((d) => ({ id: d.id, name: d.name, items: rows(d.items) })),
              })),
            };
          };
          const listIndex = finite(args.listIndex) ? Math.max(0, Math.floor(args.listIndex)) : 0;
          const show = async (reply: { ok?: boolean; reason?: string; gear?: unknown; createdId?: string } | null) => {
            if (!reply) return { ok: false, reason: 'the user cancelled' } as BridgeCallReply;
            if (reply.ok === false) return { ok: false, reason: reply.reason ?? 'refused' } as BridgeCallReply;
            const gear = (reply.gear ?? reply) as unknown;
            await ctx.ui?.('gear.set', { gear }).catch(() => undefined);
            return { ok: true, result: { ok: true, createdId: reply.createdId, ...summary(state()) } } as BridgeCallReply;
          };
          switch (args.action) {
            case 'status':
              return { ok: true, result: summary(state()) };
            case 'new':
              return show((await ctx.invoke('gear:new')) as never);
            case 'add-department':
              if (typeof args.name !== 'string' || !args.name.trim()) throw new Error('name is required');
              return show((await ctx.invoke('gear:add-department', listIndex, args.name)) as never);
            case 'add': {
              const gear = state();
              const list = gear?.lists[listIndex];
              if (!list) throw new Error('no gear list is open; action "new" starts one');
              const wanted = typeof args.department === 'string' ? args.department.trim().toLowerCase() : '';
              const dept = list.departments.find((d) => d.id === args.department || d.name.toLowerCase() === wanted) ?? (!wanted ? list.departments[0] : undefined);
              if (!dept) throw new Error(`no department "${String(args.department)}"; add it with action "add-department"`);
              if (typeof args.description !== 'string' || !args.description.trim()) throw new Error('description is required');
              const qty = finite(args.quantity) ? Math.max(0, Math.floor(args.quantity)) : 1;
              const parent = typeof args.parentId === 'string' && args.parentId ? args.parentId : null;
              return show((await ctx.invoke('gear:add', listIndex, dept.id, parent, args.description, qty)) as never);
            }
            case 'update': {
              if (typeof args.itemId !== 'string' || !args.itemId) throw new Error('itemId is required: call status first');
              const patch: Record<string, unknown> = {};
              if (finite(args.quantity)) patch.quantity = Math.max(0, Math.floor(args.quantity));
              if (typeof args.description === 'string') patch.description = args.description;
              if (typeof args.checked === 'boolean') patch.checked = args.checked;
              if (args.remove === true) patch.remove = true;
              if (!Object.keys(patch).length) throw new Error('give quantity, description, checked or remove');
              return show((await ctx.invoke('gear:update', listIndex, args.itemId, patch)) as never);
            }
            case 'duplicate':
              if (typeof args.itemId !== 'string' || !args.itemId) throw new Error('itemId is required');
              return show((await ctx.invoke('gear:duplicate', listIndex, args.itemId)) as never);
            case 'open':
            case 'import': {
              if (!ctx.allowFile) throw new Error('opening files needs the VenueDraft app');
              const path = ctx.allowFile(String(args.path ?? ''), args.action === 'open' ? ['.json'] : ['.pdf']);
              return show((await ctx.invoke(args.action === 'open' ? 'gear:open-path' : 'gear:import-path', path)) as never);
            }
            case 'restore':
              return show((await ctx.invoke('gear:restore-last')) as never);
            case 'link': {
              const reply = (await ctx.invoke('show:link-current', listIndex)) as { ok?: boolean; reason?: string } | null;
              return reply?.ok === false ? { ok: false, reason: reply.reason ?? 'refused' } : { ok: true, result: { ok: true, linked: true } };
            }
            case 'compare':
              needPlan();
              return { ok: true, result: { report: (await ctx.invoke('gear:reconcile', listIndex)) ?? null } };
            case 'save': {
              const reply = (await ctx.invoke('gear:save', false)) as { ok?: boolean; reason?: string; path?: string; cancelled?: boolean } | null;
              if (!reply || reply.cancelled) return { ok: false, reason: 'the user cancelled' };
              return reply.ok === false ? { ok: false, reason: reply.reason ?? 'refused' } : { ok: true, result: { ok: true, path: reply.path } };
            }
            case 'export-csv': {
              const list = state()?.lists[listIndex];
              if (!list) throw new Error('no gear list is open');
              if (!ctx.outputPath || !ctx.writeFile) throw new Error('exporting needs the VenueDraft app');
              const path = ctx.outputPath(args.path, 'csv');
              await ctx.writeFile(path, toCsv(list));
              return { ok: true, result: { ok: true, path } };
            }
            default:
              throw new Error('action must be status, new, open, import, add-department, add, update, duplicate, restore, compare, link, save or export-csv');
          }
        }

        case 'scale_plan': {
          needPlan();
          if (!finite(args.dimensionId) || !finite(args.lengthFt) || args.lengthFt <= 0) {
            throw new Error('dimensionId (a dimension line id from get_plan) and lengthFt (its real length) are required');
          }
          return finish(await call('edit:scale-to-dimension', args.dimensionId, feetToUnits(args.lengthFt)));
        }

        case 'seating_presets': {
          if (args.action === 'list') return { ok: true, result: { presets: (await ctx.invoke('plan:list-bank-presets')) ?? [] } };
          if (args.action === 'delete') {
            if (typeof args.id !== 'string' || !args.id) throw new Error('id is required: call list first');
            await ctx.invoke('plan:delete-bank-preset', args.id);
            return { ok: true, result: { ok: true } };
          }
          throw new Error('action must be list or delete');
        }

        case 'stacks': {
          needPlan();
          if (args.action === 'attach' || args.action === 'attach-stairs') {
            if (!finite(args.parentId) || !finite(args.childId)) throw new Error('parentId and childId are object ids from get_plan');
            const channel = args.action === 'attach' ? 'edit:attach-stack' : 'edit:attach-stairs';
            return finish(await call(channel, args.parentId, args.childId));
          }
          if (args.action === 'detach') return finish(await call('edit:detach-stack', idList(args.ids)));
          throw new Error('action must be attach, attach-stairs or detach');
        }

        case 'schedule_field': {
          needPlan();
          if (!finite(args.id)) throw new Error('id is an object id from get_plan');
          if (typeof args.field !== 'string' || !args.field.trim()) throw new Error('field is required, e.g. "purpose", "channel"');
          const session = needPlan();
          const field = args.field.trim().toLowerCase();
          if (!(SCHEDULE_FIELDS as readonly string[]).includes(field)) {
            throw new Error(`field must be one of ${SCHEDULE_FIELDS.join(', ')}`);
          }
          const item = placedItems(session.loaded.document).find((p) => p.nodeId === args.id);
          if (!item) return { ok: false, reason: 'not a placed item: labels, walls and lines have no schedule row' };
          // Schedule rows have their own ids; find this one by name and spot (and which copy, if stacked).
          const { schedule } = await buildStableSchedule(session.loaded.document, session.path);
          const rows = schedule.groups
            .flatMap((group) => group.entries)
            .filter((entry) => entry.name === item.name && entry.x === item.x && entry.y === item.y);
          const copy = Number(/#(\d+)$/.exec(item.key)?.[1] ?? 1);
          const key = rows[copy - 1]?.key ?? rows[0]?.key;
          if (!key) return { ok: false, reason: 'that item has no schedule row yet; save the plan first' };
          const reply = (await ctx.invoke('schedule:set-field', key, field, String(args.value ?? ''))) as EditReply;
          return reply?.ok === false ? { ok: false, reason: reply.reason ?? 'refused' } : { ok: true, result: { ok: true } };
        }

        case 'layout_kits': {
          if (args.action === 'list') {
            const kits = ((await ctx.invoke('plan:list-layout-kits')) ?? []) as KitCandidate[];
            // The same pick Show Setup offers: the brief's headcount and layout
            // first, else the biggest kit that fits the room as drawn.
            const frame = frameOf(ctx.session());
            const briefReply = ctx.session()
              ? ((await ctx.invoke('plan:show-brief').catch(() => null)) as { brief?: ShowBrief } | null)
              : null;
            const suggestion = suggestKit(kits, briefReply?.brief ?? null, {
              widthFt: frame.widthFt ?? undefined,
              depthFt: frame.depthFt ?? undefined,
            });
            return {
              ok: true,
              result: {
                kits,
                ...(suggestion ? { suggested: { id: suggestion.kitId, why: suggestion.reason, oversize: suggestion.oversize } } : {}),
              },
            };
          }
          needPlan();
          if (args.action === 'save') {
            const name = typeof args.name === 'string' ? args.name.trim() : '';
            if (!name) throw new Error('name is required to save a kit');
            const reply = (await ctx.invoke('plan:save-open-as-kit', name)) as EditReply & { id?: string };
            return reply && reply.ok !== false ? { ok: true, result: { ok: true, saved: reply } } : finish(reply);
          }
          if (args.action === 'apply') {
            if (typeof args.id !== 'string' || !args.id) throw new Error('id is required: call layout_kits list first');
            const include = Array.isArray(args.include) ? (args.include as string[]) : null;
            const has = (part: string) => (include ? include.includes(part) : undefined);
            return finish(
              await call('plan:apply-layout-recipe', args.id, {
                kitId: args.id,
                replaceExistingSeating: args.replaceSeating === true,
                replaceExistingGear: args.replaceGear === true,
                includeStage: has('stage'),
                includeSeating: has('seating'),
                includeGear: has('gear'),
                includeAnnotations: has('notes'),
              }),
            );
          }
          throw new Error('action must be list, apply or save');
        }

        case 'edit_gear': {
          const id = typeof args.id === 'string' ? args.id : '';
          const needId = () => {
            if (!id) throw new Error('id is required: find it with search_library');
          };
          let reply: EditReply & { id?: string; changed?: boolean };
          if (args.action === 'add') {
            const name = typeof args.name === 'string' ? args.name.trim() : '';
            if (!name) throw new Error('name is required');
            reply = (await ctx.invoke('inventory:add', name, typeof args.department === 'string' ? args.department : undefined)) as typeof reply;
          } else if (args.action === 'update') {
            needId();
            const patch: Record<string, unknown> = {};
            if (typeof args.name === 'string' && args.name.trim()) patch.name = args.name.trim();
            if (typeof args.department === 'string') patch.department = args.department;
            if (typeof args.notes === 'string') patch.notes = args.notes;
            // Inventory sizes are in plan units: tenths of an inch.
            if (finite(args.widthIn) && args.widthIn > 0) patch.width = args.widthIn * 10;
            if (finite(args.depthIn) && args.depthIn > 0) patch.height = args.depthIn * 10;
            if (args.quantityOwned === null || finite(args.quantityOwned)) patch.quantityOwned = args.quantityOwned;
            if (!Object.keys(patch).length) throw new Error('give at least one of name, department, widthIn, depthIn, notes, quantityOwned');
            reply = (await ctx.invoke('inventory:update', id, patch)) as typeof reply;
          } else if (args.action === 'duplicate') {
            needId();
            reply = (await ctx.invoke('inventory:duplicate', id, typeof args.name === 'string' ? args.name : undefined)) as typeof reply;
          } else if (args.action === 'remove') {
            needId();
            reply = (await ctx.invoke('inventory:remove', id)) as typeof reply;
          } else if (args.action === 'restore') {
            reply = (await ctx.invoke('inventory:restore-last')) as typeof reply;
          } else {
            throw new Error('action must be add, update, duplicate, remove or restore');
          }
          if (!reply?.ok) return { ok: false, reason: reply?.reason ?? 'refused' };
          await ctx.ui?.('inventory.reload', {}).catch(() => undefined);
          return { ok: true, result: { ok: true, id: reply.id ?? id, changed: reply.changed } };
        }

        case 'plan_folders': {
          const id = typeof args.id === 'string' ? args.id : '';
          const needId = () => {
            if (!id) throw new Error('id is required: call plan_folders list first');
          };
          const parent = typeof args.parentId === 'string' && args.parentId ? args.parentId : null;
          let reply: unknown;
          switch (args.action) {
            case 'list':
              return { ok: true, result: (await ctx.invoke('plan-folders:list')) as object };
            case 'create': {
              const name = typeof args.name === 'string' ? args.name.trim() : '';
              if (!name) throw new Error('name is required');
              reply = await ctx.invoke('plan-folders:create', name, parent);
              break;
            }
            case 'rename':
              needId();
              if (typeof args.name !== 'string' || !args.name.trim()) throw new Error('name is required');
              reply = await ctx.invoke('plan-folders:rename', id, args.name.trim());
              break;
            case 'move':
              needId();
              reply = await ctx.invoke('plan-folders:move', id, parent);
              break;
            case 'remove':
              needId();
              reply = await ctx.invoke('plan-folders:remove', id);
              break;
            case 'add-current':
              needId();
              reply = await ctx.invoke('plan-folders:add-current', id);
              break;
            case 'cleanup-missing':
              reply = await ctx.invoke('plan-folders:cleanup-missing', id || null);
              break;
            case 'remove-plan':
              needId();
              if (typeof args.path !== 'string' || !args.path) throw new Error('path is required');
              reply = await ctx.invoke('plan-folders:remove-plan', id, args.path);
              break;
            default:
              throw new Error('action must be list, create, rename, move, remove, add-current, remove-plan or cleanup-missing');
          }
          await ctx.ui?.('folders.reload', {}).catch(() => undefined);
          const out = (reply ?? {}) as Record<string, unknown>;
          if (out.ok === false) return { ok: false, reason: String(out.reason ?? 'refused') };
          return { ok: true, result: { ok: true, ...out } };
        }

        case 'get_settings': {
          const all = ((await ctx.invoke('settings:get')) ?? {}) as Record<string, unknown>;
          const section = typeof args.section === 'string' ? args.section.trim() : '';
          if (section) {
            if (!(section in all)) throw new Error(`no settings section "${section}"; sections are ${Object.keys(all).join(', ')}`);
            return { ok: true, result: { [section]: all[section], note: LENGTH_NOTE } };
          }
          return { ok: true, result: { ...all, note: LENGTH_NOTE } };
        }

        case 'set_settings': {
          const patch = args.patch;
          if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('patch must be an object of sections');
          const current = ((await ctx.invoke('settings:get')) ?? {}) as Record<string, unknown>;
          for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
            if (key === 'assistants') throw new Error('only the user can change the AI assistants settings');
            if (!(key in current)) throw new Error(`no settings section "${key}"; sections are ${Object.keys(current).join(', ')}`);
            if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${key} must be an object of fields`);
          }
          const reply = (await ctx.invoke('settings:patch', patch)) as { ok?: boolean; settings?: Record<string, unknown> };
          await ui('settings.reload').catch(() => undefined);
          const changed = Object.fromEntries(Object.keys(patch as object).map((key) => [key, reply?.settings?.[key]]));
          return { ok: true, result: { ok: true, changed } };
        }

        case 'get_app_info': {
          const version = String((await ctx.invoke('app:version').catch(() => '')) ?? '');
          if (args.checkForUpdate === true) await ctx.invoke('app:check-update').catch(() => undefined);
          const count = finite(args.releases) && args.releases > 0 ? Math.min(20, Math.floor(args.releases)) : 3;
          return {
            ok: true,
            result: {
              version,
              platform: process.platform,
              checkedForUpdate: args.checkForUpdate === true ? 'asked; if one is available the app shows its update prompt' : undefined,
              releases: (version ? releasesUpTo(version) : []).slice(0, count),
              forAssistants: AI_FEATURES,
            },
          };
        }

        case 'control_surfaces': {
          if (args.action === 'loupedeck-layout') return { ok: true, result: loupedeckLayout() };
          const channel = {
            status: 'control-surface:status',
            'install-stream-deck': 'control-surface:install-stream-deck',
            'save-loupedeck': 'control-surface:save-loupedeck-profile',
            'save-profiles': 'control-surface:save-deck-profiles',
          }[String(args.action)];
          if (!channel) throw new Error('action must be status, install-stream-deck, save-loupedeck, save-profiles or loupedeck-layout');
          const reply = (await ctx.invoke(channel)) as Record<string, unknown> | null;
          if (reply && reply.ok === false) return { ok: false, reason: String(reply.reason ?? 'refused') };
          return { ok: true, result: reply ?? { ok: true } };
        }

        case 'group_objects':
          needPlan();
          return finish(await call('edit:group', idList(args.ids)));

        case 'ungroup_objects':
          needPlan();
          return finish(await call('edit:ungroup', idList(args.ids)));

        case 'align_objects': {
          needPlan();
          const mode = ALIGN_MODES[String(args.mode)];
          if (!mode) throw new Error(`mode must be one of ${Object.keys(ALIGN_MODES).join(', ')}`);
          return finish(await call('edit:arrange', mode, idList(args.ids)));
        }

        case 'flip_objects':
          needPlan();
          if (args.axis !== 'horizontal' && args.axis !== 'vertical') throw new Error('axis must be horizontal or vertical');
          return batch(args.axis === 'horizontal' ? 'flip-horizontal' : 'flip-vertical', idList(args.ids));

        case 'set_stacking':
          needPlan();
          if (args.order !== 'front' && args.order !== 'back') throw new Error('order must be front or back');
          return batch(args.order === 'front' ? 'bring-to-front' : 'send-to-back', idList(args.ids));

        case 'set_color':
          needPlan();
          return batch('recolor', idList(args.ids), parseHexColor(args.color));

        case 'set_wall_distance': {
          needPlan();
          requireNumbers(args, ['distanceFt']);
          return finish(
            await call('edit:setback-from-wall', idList(args.ids), feetToUnits(args.distanceFt), {
              mode: args.mode === 'group' ? 'group' : 'each',
              faceWall: args.faceWall === true,
            }),
          );
        }

        case 'add_section': {
          const session = needPlan();
          requireNumbers(args, ['id']);
          let id = Number(args.id);
          const count = finite(args.count) ? Math.max(1, Math.min(40, Math.floor(args.count))) : 1;
          const made: number[] = [];
          for (let i = 0; i < count; i++) {
            const live = ctx.session() ?? session;
            const items = jointItems(live);
            if (!items.has(id)) {
              throw new Error(
                `object ${id} is not a drape or truss section with joints (get_object shows joints); place a section first`,
              );
            }
            const offset = nextSectionOffset(items, id);
            if (!offset) return { ok: false, reason: `section ${id} is joined at both ends; add from the section at the end of the run` };
            const copied = await call(
              'edit:batch',
              'duplicate',
              [id],
              offset.dx,
              offset.dy,
              offset.mirrorAt ? { mirrorAt: offset.mirrorAt } : undefined,
            );
            if (copied.doc) ctx.showDoc(copied.doc, false);
            const fresh = copied.created?.[0];
            if (!copied.ok || fresh == null) return { ok: false, reason: copied.reason ?? 'the section could not be added' };
            made.push(fresh);
            if (i === 0 && finite(args.turnDeg) && args.turnDeg % 360 !== 0) {
              const after = ctx.session() ?? live;
              const near = jointItems(after).get(fresh);
              const shared = near?.joints.find((p) =>
                (items.get(id)?.joints ?? []).some((q) => Math.hypot(p.x - q.x, p.y - q.y) <= 2),
              );
              if (shared) {
                const turned = await call('edit:batch', 'rotate', [fresh], args.turnDeg, 0, { pivot: shared });
                if (turned.doc) ctx.showDoc(turned.doc, false);
                if (!turned.ok) return { ok: false, reason: `added, but could not turn it: ${turned.reason ?? 'refused'}` };
              }
            }
            id = fresh;
          }
          return { ok: true, result: { ok: true, created: made, lastSection: id } };
        }

        case 'draw_arc': {
          needPlan();
          requireNumbers(args, ['x1Ft', 'y1Ft', 'x2Ft', 'y2Ft', 'throughXFt', 'throughYFt']);
          return finish(
            await call('plan:draw-arc', at(args.x1Ft, args.y1Ft), at(args.x2Ft, args.y2Ft), at(args.throughXFt, args.throughYFt), null),
          );
        }

        case 'add_columns': {
          needPlan();
          requireNumbers(args, ['xFt', 'yFt']);
          const shape = args.shape === 'round' ? 'round' : args.shape === 'polygon' ? 'polygon' : 'rect';
          const width = feetToUnits(finite(args.widthFt) ? args.widthFt : 2);
          const depth = finite(args.depthFt) ? feetToUnits(args.depthFt) : width;
          const point = at(args.xFt, args.yFt);
          const columns = finite(args.columns) ? Math.max(1, Math.floor(args.columns)) : 1;
          const rows = finite(args.rows) ? Math.max(1, Math.floor(args.rows)) : 1;
          const spec = { shape, width, depth, sides: shape === 'polygon' ? 8 : undefined, x: point.x, y: point.y };
          if (columns === 1 && rows === 1) return finish(await call('plan:column-add', spec));
          requireNumbers(args, columns > 1 && rows > 1 ? ['spacingXFt', 'spacingYFt'] : columns > 1 ? ['spacingXFt'] : ['spacingYFt']);
          return finish(
            await call('plan:column-grid', {
              ...spec,
              columns,
              rows,
              spacingX: optionalFeet(args.spacingXFt) ?? 0,
              // Down the screen is -y on the sheet.
              spacingY: -(optionalFeet(args.spacingYFt) ?? 0),
            }),
          );
        }

        case 'dimension_room':
          needPlan();
          return finish(await call('plan:room-dimension', { corners: args.corners === true }));

        case 'set_table_seats': {
          needPlan();
          requireNumbers(args, ['seats']);
          return finish(
            await call('plan:set-table-seats', {
              tableIds: idList(args.tableIds),
              seats: Math.max(0, Math.floor(Number(args.seats))),
              chair: typeof args.chair === 'string' && args.chair.trim() ? args.chair.trim() : undefined,
            }),
          );
        }

        case 'number_tables': {
          needPlan();
          const order = ['left-right', 'top-bottom', 'right-left', 'bottom-top'].includes(String(args.order))
            ? args.order
            : 'left-right';
          return finish(
            await call('plan:auto-number-tables', {
              tableIds: idList(args.tableIds),
              start: finite(args.start) ? Math.floor(args.start) : 1,
              order,
            }),
          );
        }

        case 'calculate_projection':
          return { ok: true, result: projectionAnswer(args) };

        case 'place_projector': {
          const session = needPlan();
          requireNumbers(args, ['throwFt']);
          const screenNodeId = finite(args.screenId) ? Number(args.screenId) : null;
          if (screenNodeId != null && !session.index.byId.has(screenNodeId)) throw new Error(`no object with id ${screenNodeId}`);
          const widthFt = finite(args.screenWidthFt) ? args.screenWidthFt : finite(args.screenHeightFt) ? (args.screenHeightFt * 16) / 9 : 16;
          const heightFt = finite(args.screenHeightFt) ? args.screenHeightFt : (widthFt * 9) / 16;
          const projector = typeof args.projector === 'string' && args.projector.trim() ? args.projector.trim() : 'Projector';
          const model = PROJECTORS.find((p) => p.name.toLowerCase() === projector.toLowerCase() || p.id === projector);
          return finish(
            await call('plan:place-projection', {
              screenNodeId,
              projectorName: model?.name ?? projector,
              body: model?.body ?? { width: 240, depth: 300 },
              throwDistance: feetToUnits(args.throwFt),
              screenWidth: feetToUnits(widthFt),
              screenHeight: feetToUnits(heightFt),
            }),
          );
        }

        case 'add_led_wall': {
          needPlan();
          requireNumbers(args, ['xFt', 'yFt', 'columns', 'rows']);
          if (typeof args.panel !== 'string' || !args.panel.trim()) throw new Error('panel is required');
          const point = at(args.xFt, args.yFt);
          const reply = (await call('plan:led-wall', point.x, point.y, {
            panel: args.panel.trim(),
            columns: Math.max(1, Math.floor(Number(args.columns))),
            rows: Math.max(1, Math.floor(Number(args.rows))),
            name: typeof args.name === 'string' ? args.name : undefined,
          })) as EditReply & { wall?: unknown };
          return finish(reply, { wall: reply.wall, buildList: reply.buildList });
        }

        case 'export_plan': {
          const session = needPlan();
          if (!ctx.outputPath || !ctx.writeFile) throw new Error('exporting needs the VenueDraft app');
          const format = String(args.format ?? '');
          const PAPERWORK: Record<string, 'csv' | 'md'> = { 'pull-sheet': 'csv', 'hang-plot': 'csv', report: 'md' };
          if (format in PAPERWORK) {
            if (!ctx.paperwork) throw new Error('exporting needs the VenueDraft app');
            const kind = format as 'pull-sheet' | 'hang-plot' | 'report';
            const path = ctx.outputPath(args.path, PAPERWORK[kind]);
            let show: Record<string, string | undefined> | undefined;
            if (kind === 'report') {
              const reply = (await ctx.invoke('plan:show-brief').catch(() => null)) as {
                brief?: { name?: string; client?: string; venue?: string; eventStart?: string };
              } | null;
              const brief = reply?.brief;
              show = { event: brief?.name || undefined, client: brief?.client, venue: brief?.venue, date: brief?.eventStart };
            }
            await ctx.writeFile(path, await ctx.paperwork(kind, show));
            return { ok: true, result: { ok: true, path } };
          }
          if (!['pdf', 'svg', 'dxf', 'png', 'csv'].includes(format)) {
            throw new Error('format must be pdf, svg, dxf, png, csv, pull-sheet, hang-plot or report');
          }
          const path = ctx.outputPath(args.path, format);
          if (format === 'dxf') {
            const dxf = ctx.dxf!();
            await ctx.writeFile(path, dxf.text);
            return { ok: true, result: { ok: true, path, blocks: dxf.blocks, inserts: dxf.inserts } };
          }
          if (format === 'csv') {
            await ctx.writeFile(path, await ctx.scheduleCsv!());
            return { ok: true, result: { ok: true, path } };
          }
          const drawn = await ui('drawing.svg', {
            sheet: true,
            scale: typeof args.scale === 'string' ? args.scale : undefined,
            paper: typeof args.paper === 'string' ? args.paper : undefined,
            landscape: typeof args.landscape === 'boolean' ? args.landscape : undefined,
          });
          const svg = String(drawn.svg ?? '');
          if (format === 'svg') {
            await ctx.writeFile(path, svg);
            return { ok: true, result: { ok: true, path, layers: drawn.layers } };
          }
          if (format === 'png') {
            const png = await ctx.rasterize!(frameSvg(svg, session, frameOf(session), null, null), 2400);
            await ctx.writeFile(path, png);
            return { ok: true, result: { ok: true, path, layers: drawn.layers } };
          }
          const sheet = (drawn.sheet ?? {}) as Record<string, unknown>;
          const fit = await ctx.printPdf!({ ...sheet, svg }, path);
          return {
            ok: true,
            result: {
              ok: true,
              path,
              pages: fit.pages,
              layers: drawn.layers,
              warning: fit.fits ? undefined : 'the room is larger than the sheet at this scale; use a smaller scale or "fit"',
            },
          };
        }

        case 'list_recent_plans': {
          const recent = ((await ctx.invoke('app:recent').catch(() => [])) ?? []) as Array<Record<string, unknown>>;
          return {
            ok: true,
            result: { plans: recent.slice(0, 30).map((r) => ({ name: r.name, path: r.path, folder: r.folder, modified: r.modified })) },
          };
        }

        case 'run_command': {
          const id = typeof args.id === 'string' ? args.id.trim() : '';
          if (!id || id === 'list') return { ok: true, result: { commands: ctx.commands?.() ?? [] } };
          if (!ctx.runCommand) throw new Error('commands need the VenueDraft window');
          const reply = await ctx.runCommand(id);
          return reply.ok ? { ok: true, result: { ok: true, ran: id } } : { ok: false, reason: reply.reason ?? 'refused' };
        }

        case 'help':
          return { ok: true, result: { guide: AGENT_GUIDE } };

        case 'new_plan': {
          const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : 'Untitled plan';
          const reply = await call('file:new', {
            name,
            room: roomSpec(args),
            ceilingHeight: optionalFeet(args.ceilingFt),
            autosave: true,
          });
          if (reply.ok && reply.doc) ctx.showDoc(reply.doc, true);
          if (!reply.ok) return finish(reply);
          return { ok: true, result: { ok: true, file: (reply.doc as { path?: string })?.path, ...describeRoom(ctx) } };
        }

        case 'open_plan': {
          if (typeof args.path !== 'string' || !args.path) throw new Error('path is required');
          const doc = await ctx.openPlan(args.path);
          if (!doc) return { ok: false, reason: 'that file could not be opened' };
          ctx.showDoc(doc, true);
          return { ok: true, result: { ok: true, file: doc.path, ...describeRoom(ctx) } };
        }

        case 'set_room': {
          needPlan();
          const reply = await call('plan:room-create-from-spec', roomSpec(args));
          return finish(reply, reply.ok ? describeRoom(ctx) : undefined);
        }

        case 'set_room_outline': {
          needPlan();
          const raw = Array.isArray(args.points) ? (args.points as Array<Record<string, unknown>>) : [];
          if (raw.length < 3) throw new Error('give at least three corners');
          raw.forEach((point) => requireNumbers(point, ['xFt', 'yFt']));
          const xs = raw.map((p) => Number(p.xFt));
          const ys = raw.map((p) => Number(p.yFt));
          const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
          const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
          const points = raw.map((p) => ({ x: feetToUnits(Number(p.xFt) - cx), y: feetToUnits(cy - Number(p.yFt)) }));
          const reply = await call('plan:room-create-polygon', points);
          return finish(reply, reply.ok ? describeRoom(ctx) : undefined);
        }

        case 'list_inventory':
        case 'get_inventory_item':
        case 'update_inventory_item': {
          type Row = {
            id: string;
            name: string;
            department?: string;
            category?: string;
            view?: string;
            width?: number;
            height?: number;
            quantityOwned?: number | null;
            notes?: string;
            timesSeen?: number;
            symbolPath?: string;
            tracedIcon?: unknown;
          };
          type State = {
            items?: Row[];
            total?: number;
            departmentGroups?: Array<{ group: string; departments: Array<{ name: string; count: number }> }>;
            groups?: Array<{ label: string; categories: Array<{ id: string; label: string; count: number }> }>;
          };
          const state = ((await ctx.invoke('inventory:list', '', null, null)) ?? {}) as State;
          const rows = state.items ?? [];
          const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
          const brief = (item: Row) => ({
            name: item.name,
            department: item.department,
            category: item.category,
            widthFt: finite(item.width) ? unitsToFeet(item.width) : undefined,
            depthFt: finite(item.height) ? unitsToFeet(item.height) : undefined,
            owned: item.quantityOwned ?? undefined,
            mounting: mountingOf(item) ?? undefined,
          });

          if (tool === 'list_inventory') {
            const by = args.by === 'category' ? 'category' : 'department';
            const group = typeof args.group === 'string' ? args.group : '';
            const department = typeof args.department === 'string' ? args.department : '';
            const mounting = args.mounting === 'ground' || args.mounting === 'flown' ? args.mounting : '';
            const limit = finite(args.limit) && args.limit > 0 ? Math.min(500, Math.floor(args.limit)) : 100;
            if (group || department || mounting) {
              const picked = rows
                .filter((item) => !mounting || mountingOf(item) === mounting)
                .filter((item) => !department || same(item.department ?? 'Unfiled', department))
                .filter((item) => !group || same(gearGroup(item).group, group))
                .sort(
                  (a, b) =>
                    gearGroupRank(gearGroup(a).group) - gearGroupRank(gearGroup(b).group) ||
                    (a.department ?? '').localeCompare(b.department ?? '') ||
                    a.name.localeCompare(b.name, undefined, { numeric: true }),
                );
              return {
                ok: true,
                result: {
                  group: group || undefined,
                  department: department || undefined,
                  mounting: mounting || undefined,
                  found: picked.length,
                  items: picked.slice(0, limit).map(brief),
                  note: picked.length ? undefined : 'nothing there; call list_inventory with no arguments for the groups and departments',
                },
              };
            }
            const groups =
              by === 'department'
                ? (state.departmentGroups ?? []).map((g) => ({ group: g.group, departments: g.departments }))
                : (state.groups ?? []).map((g) => ({
                    group: g.label,
                    categories: g.categories.map((c) => ({ id: c.id, name: c.label, count: c.count })),
                  }));
            return { ok: true, result: { by, total: state.total ?? rows.length, groups } };
          }

          const wanted = typeof args.name === 'string' ? args.name : typeof args.id === 'string' ? args.id : '';
          const item = rows.find((row) => row.id === wanted) ?? rows.find((row) => same(row.name, wanted));
          if (!item) {
            return { ok: false, reason: `no inventory item called "${wanted}"; find the exact name with search_library or list_inventory` };
          }

          if (tool === 'get_inventory_item') {
            const base = item.name.replace(/\s*\((FV|SV|FV-SV|FV & SV|FV\/SV|R|RV|FV-RV)\)\s*$/i, '').trim();
            const siblings = rows.filter((row) => row.name.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase() === base.toLowerCase());
            const views = [...new Set(siblings.map((row) => row.view ?? 'plan'))];
            return {
              ok: true,
              result: {
                ...brief(item),
                id: item.id,
                group: gearGroup(item).group,
                notes: item.notes,
                usedOnJobs: item.timesSeen,
                hasPlanSymbol: Boolean(item.symbolPath || item.tracedIcon),
                views,
                note: 'the app shows this item with Top, Front, Side and 3D views on its details page (Inventory, click the item)',
              },
            };
          }

          const patch: Record<string, unknown> = {};
          if (typeof args.newName === 'string' && args.newName.trim()) patch.name = args.newName.trim();
          if (typeof args.department === 'string' && args.department.trim()) patch.department = args.department.trim();
          if (typeof args.notes === 'string') patch.notes = args.notes;
          if (finite(args.owned)) {
            if (args.owned < 0) patch.quantityOwned = null;
            else if (Number.isInteger(args.owned)) patch.quantityOwned = args.owned;
            else return { ok: false, reason: 'owned must be a whole number (or -1 to clear it)' };
          }
          if (args.widthFt !== undefined || args.depthFt !== undefined) {
            if (!finite(args.widthFt) || !finite(args.depthFt) || args.widthFt <= 0 || args.depthFt <= 0) {
              return { ok: false, reason: 'give both widthFt and depthFt, as positive numbers of feet' };
            }
            patch.width = feetToUnits(args.widthFt);
            patch.height = feetToUnits(args.depthFt);
          }
          if (!Object.keys(patch).length) {
            return { ok: false, reason: 'nothing to change; give newName, department, widthFt + depthFt, owned or notes' };
          }
          const reply = (await ctx.invoke('inventory:update', item.id, patch)) as { ok: boolean; reason?: string; changed?: boolean };
          if (!reply?.ok) return { ok: false, reason: reply?.reason ?? 'could not update that item' };
          ui('inventory.refresh').catch(() => undefined);
          return { ok: true, result: { ok: true, changed: Boolean(reply.changed), item: brief({ ...item, ...patch } as Row) } };
        }

        case 'search_library': {
          const query = typeof args.query === 'string' ? args.query : '';
          const limit = finite(args.limit) && args.limit > 0 ? Math.min(100, Math.floor(args.limit)) : 25;
          type Item = {
            id: string;
            name: string;
            department?: string;
            category?: string;
            view?: string;
            width?: number;
            height?: number;
            quantityOwned?: number | null;
          };
          const state = (await ctx.invoke('inventory:list', '', null, null)) as { items?: Item[]; total?: number };
          // Elevations are drawings of the side of a thing; a top-down plan wants the plan view.
          const all = (state?.items ?? []).filter((item) => !item.view || item.view === 'plan' || item.view === 'top');
          const wanted = searchTokens(query);
          const ranked = wanted.length
            ? all
                .map((item) => ({ item, score: matchScore(wanted, searchTokens(`${item.name} ${item.category ?? ''} ${item.department ?? ''}`)) }))
                .filter((r) => r.score > 0)
                .sort((a, b) => b.score - a.score || a.item.name.length - b.item.name.length)
            : all.map((item) => ({ item, score: 1 }));
          const best = ranked[0]?.score ?? 0;
          const items = ranked
            // Everything that matched every word; failing that, the closest partial matches.
            .filter((r) => r.score >= Math.min(best, wanted.length))
            .slice(0, limit)
            .map(({ item }) => ({
              id: item.id,
              name: item.name,
              department: item.department,
              quantityOwned: typeof item.quantityOwned === 'number' ? item.quantityOwned : undefined,
              category: item.category,
              widthFt: finite(item.width) ? unitsToFeet(item.width) : undefined,
              depthFt: finite(item.height) ? unitsToFeet(item.height) : undefined,
            }));
          return {
            ok: true,
            result: {
              query,
              found: items.length,
              exact: best >= wanted.length,
              libraryTotal: state?.total,
              items,
              note: items.length ? undefined : 'nothing matched; try one word, e.g. "round", "door", "riser", "truss"',
            },
          };
        }

        case 'place_items': {
          needPlan();
          const list = Array.isArray(args.items) ? (args.items as Array<Record<string, unknown>>) : [];
          if (!list.length) throw new Error('items must list at least one thing to place');
          if (list.length > 200) throw new Error('place at most 200 items per call');
          const results: Array<Record<string, unknown>> = [];
          let lastDoc: unknown;
          for (const item of list) {
            const name = typeof item.name === 'string' ? item.name.trim() : '';
            if (!name || !finite(item.xFt) || !finite(item.yFt)) {
              results.push({ name, ok: false, reason: 'needs name, xFt and yFt' });
              continue;
            }
            const point = at(item.xFt, item.yFt);
            // Up in the air or on top of something: the floor-plan overlap check
            // does not apply; check_space below looks at it in 3D instead.
            let height: number | undefined = finite(item.elevationFt) && item.elevationFt >= 0 ? item.elevationFt : undefined;
            if (finite(item.onTopOf)) {
              const base = spatialItems(needPlan()).find((candidate) => candidate.id === item.onTopOf);
              if (!base) {
                results.push({ name, ok: false, reason: `onTopOf ${item.onTopOf} is not a placed item; use get_plan` });
                continue;
              }
              height = unitsToFeet(base.top);
            }
            const overlap = item.allowOverlap === true || args.allowOverlap === true || (height ?? 0) > 0;
            const placed = overlap
              ? await call('plan:place-gear', name, point.x, point.y, { allowOverlap: true })
              : await call('plan:place-gear', name, point.x, point.y);
            if (placed.doc) lastDoc = placed.doc;
            if (!placed.ok) {
              results.push({ name, ok: false, reason: placed.reason });
              continue;
            }
            const id = placed.created?.[0];
            if (id != null && finite(item.rotationDeg) && item.rotationDeg % 360 !== 0) {
              const turned = await call('plan:rotate', id, item.rotationDeg);
              if (turned.doc) lastDoc = turned.doc;
            }
            if (id != null && height != null && height > 0) {
              if (lastDoc) ctx.showDoc(lastDoc, false);
              const raised = await setHeights([id], height);
              if (!raised.ok) results.push({ name, ok: true, id, how: placed.method, heightNote: raised.reason });
              else results.push({ name, ok: true, id, how: placed.method, elevationFt: height });
              continue;
            }
            results.push({ name, ok: true, id, how: placed.method });
          }
          if (lastDoc) ctx.showDoc(lastDoc, false);
          const placedCount = results.filter((r) => r.ok).length;
          // What the new items hit in 3D, and anything now carrying too much.
          const newIds = results.map((r) => r.id).filter((id): id is number => finite(id));
          const session = ctx.session();
          const report = session && newIds.length ? spatialCheck(spatialItems(session), new Set(newIds)) : null;
          const loadProblems = report?.loads.filter((l) => l.status !== 'ok' && l.status !== 'weights-unknown');
          return {
            ok: placedCount > 0,
            reason: placedCount ? undefined : 'nothing was placed: ' + JSON.stringify(results),
            result: {
              placed: placedCount,
              of: list.length,
              results,
              clashes: report?.conflicts.length ? report.conflicts : undefined,
              loadProblems: loadProblems?.length ? loadProblems : undefined,
            },
          };
        }

        case 'fill_seating': {
          const session = needPlan();
          if (typeof args.chair !== 'string' || !args.chair.trim()) throw new Error('chair is required (use search_library)');
          const extent = session.scene.roomExtent;
          if (!extent) return { ok: false, reason: 'draw a room first (set_room)' };
          // As the Room panel: everyone faces a point just beyond the front
          // wall, the bottom of the room on screen (lowest stored y) unless the
          // assistant names another wall or a point to face.
          const midX = (extent.minX + extent.maxX) / 2;
          const midY = (extent.minY + extent.maxY) / 2;
          const beyond = 6 * 120;
          const focus =
            finite(args.faceXFt) && finite(args.faceYFt)
              ? at(args.faceXFt, args.faceYFt)
              : args.front === 'top'
                ? { x: midX, y: extent.maxY + beyond }
                : args.front === 'left'
                  ? { x: extent.minX - beyond, y: midY }
                  : args.front === 'right'
                    ? { x: extent.maxX + beyond, y: midY }
                    : { x: midX, y: extent.minY - beyond };
          const request = {
            style: typeof args.style === 'string' ? args.style : 'theatre',
            focusX: focus.x,
            focusY: focus.y,
            crescent: args.style === 'crescent' || args.crescent === true ? true : undefined,
            stagger: typeof args.stagger === 'boolean' ? args.stagger : undefined,
            tablesAcross: finite(args.tablesAcross) ? Math.floor(args.tablesAcross) : undefined,
            tableDiameter: optionalFeet(args.tableDiameterFt),
            chairName: args.chair,
            tableName: typeof args.table === 'string' ? args.table : undefined,
            seatsPerTable: seatsForTable(String(args.style ?? ''), args),
            maxSeats: finite(args.maxSeats) ? args.maxSeats : undefined,
            front: optionalFeet(args.frontClearanceFt),
            side: optionalFeet(args.sideClearanceFt),
            rear: optionalFeet(args.rearClearanceFt),
            aisle: optionalFeet(args.aisleFt),
            centreAisle: optionalFeet(args.centreAisleFt) ?? 0,
            append: args.add === true,
          };
          const reply = await call(
            'plan:seating-apply',
            request,
            args.chair,
            typeof args.table === 'string' && args.table.trim() ? args.table : undefined,
          );
          return finish(reply, { placed: reply.placed });
        }

        case 'add_stage': {
          needPlan();
          requireNumbers(args, ['xFt', 'yFt', 'widthFt', 'depthFt']);
          // The builder takes the stage's lower-left corner on the sheet and
          // calls the +y edge (up the screen) its front. Assistants give the
          // centre and which way the audience is, so turn that into the corner
          // and, for an audience below the stage, swap front and back stairs.
          const centre = at(args.xFt, args.yFt);
          const width = feetToUnits(args.widthFt);
          const depth = feetToUnits(args.depthFt);
          const audienceBelow = args.facing === 'bottom';
          const height = finite(args.heightIn) ? Math.round(args.heightIn * 10) : 240;
          const sides = Array.isArray(args.stairs)
            ? args.stairs.filter((side): side is 'front' | 'back' | 'left' | 'right' =>
                ['front', 'back', 'left', 'right'].includes(String(side)),
              )
            : (['front'] as const);
          const stairs = sides.map((side) =>
            audienceBelow && (side === 'front' || side === 'back') ? (side === 'front' ? 'back' : 'front') : side,
          );
          const reply = await call(
            'plan:stage-add',
            centre.x - width / 2,
            centre.y - depth / 2,
            width,
            depth,
            height,
            undefined,
            stairs,
          );
          return finish(reply, { buildList: reply.buildList });
        }

        case 'add_label': {
          needPlan();
          requireNumbers(args, ['xFt', 'yFt']);
          if (typeof args.text !== 'string' || !args.text.trim()) throw new Error('text is required');
          const point = at(args.xFt, args.yFt);
          return finish(await call('plan:add-label', args.text, point.x, point.y));
        }

        case 'draw': {
          needPlan();
          requireNumbers(args, ['x1Ft', 'y1Ft', 'x2Ft', 'y2Ft']);
          const shape = args.shape === 'rect' || args.shape === 'ellipse' ? args.shape : 'line';
          const a = at(args.x1Ft, args.y1Ft);
          const b = at(args.x2Ft, args.y2Ft);
          return finish(await call('plan:draw', shape, a.x, a.y, b.x, b.y));
        }

        case 'add_dimension': {
          needPlan();
          requireNumbers(args, ['x1Ft', 'y1Ft', 'x2Ft', 'y2Ft']);
          const a = at(args.x1Ft, args.y1Ft);
          const b = at(args.x2Ft, args.y2Ft);
          return finish(await call('plan:add-dimension', a.x, a.y, b.x, b.y));
        }

        case 'set_object': {
          const session = needPlan();
          requireNumbers(args, ['id']);
          const id = Number(args.id);
          if (!session.index.byId.has(id)) throw new Error(`no object with id ${id}; use get_plan`);
          const steps: string[] = [];
          if (finite(args.widthFt) || finite(args.depthFt)) {
            requireNumbers(args, ['widthFt', 'depthFt']);
            const sized = await call('plan:resize', id, feetToUnits(args.widthFt), feetToUnits(args.depthFt));
            if (sized.doc) ctx.showDoc(sized.doc, false);
            if (!sized.ok) return { ok: false, reason: `size: ${sized.reason ?? 'refused'}` };
            steps.push('size');
          }
          if (finite(args.rotationDeg)) {
            const turned = await call('edit:batch', 'orient', [id], args.rotationDeg);
            if (turned.doc) ctx.showDoc(turned.doc, false);
            if (!turned.ok) return { ok: false, reason: `rotation: ${turned.reason ?? 'refused'}` };
            steps.push('rotation');
          }
          if (finite(args.xFt) || finite(args.yFt)) {
            // Move by the gap between where it is drawn and where it should be,
            // so the centre get_plan reported is the centre that lands there.
            const live = ctx.session() ?? session;
            const node = live.index.byId.get(id)!;
            const now = drawnCentre(live, node);
            const point = at(finite(args.xFt) ? args.xFt : 0, finite(args.yFt) ? args.yFt : 0);
            const dx = finite(args.xFt) ? point.x - now.x : 0;
            const dy = finite(args.yFt) ? point.y - now.y : 0;
            const moved = await call('edit:batch', 'move', [id], dx, dy, { allowOverlap: true });
            if (moved.doc) ctx.showDoc(moved.doc, false);
            if (!moved.ok) return { ok: false, reason: `position: ${moved.reason ?? 'refused'}` };
            steps.push('position');
          }
          if (typeof args.name === 'string' && args.name.trim()) {
            const renamed = await call('edit:relabel', id, args.name.trim());
            if (renamed.doc) ctx.showDoc(renamed.doc, false);
            if (!renamed.ok) return { ok: false, reason: `name: ${renamed.reason ?? 'refused'}` };
            steps.push('name');
          }
          if (!steps.length) throw new Error('give at least one of xFt, yFt, rotationDeg, widthFt+depthFt or name');
          const now = ctx.session()?.index.byId.get(id);
          describing = ctx.session();
          return {
            ok: true,
            result: { ok: true, changed: steps, object: now ? describeObject(now, frameOf(ctx.session())) : undefined },
          };
        }

        case 'edit_text': {
          const session = needPlan();
          requireNumbers(args, ['id']);
          const id = Number(args.id);
          const node = session.index.byId.get(id);
          if (!node || node.cls !== 'RVLabel') throw new Error(`object ${id} is not a text label; use get_plan`);
          const steps: string[] = [];
          if (typeof args.text === 'string' && args.text.trim()) {
            const renamed = await call('edit:relabel', id, args.text);
            if (renamed.doc) ctx.showDoc(renamed.doc, false);
            if (!renamed.ok) return { ok: false, reason: `text: ${renamed.reason ?? 'refused'}` };
            steps.push('text');
          }
          const patch: Record<string, unknown> = {};
          if (finite(args.sizePt)) patch.size = args.sizePt;
          if (typeof args.bold === 'boolean') patch.bold = args.bold;
          if (typeof args.italic === 'boolean') patch.italic = args.italic;
          if (typeof args.underline === 'boolean') patch.underline = args.underline;
          if (finite(args.rotationDeg)) patch.angleDegrees = args.rotationDeg;
          if (Object.keys(patch).length) {
            const styled = await call('edit:text-style', id, patch);
            if (styled.doc) ctx.showDoc(styled.doc, false);
            if (!styled.ok) return { ok: false, reason: `style: ${styled.reason ?? 'refused'}` };
            steps.push(...Object.keys(patch));
          }
          if (!steps.length) throw new Error('give text, sizePt, bold, italic, underline or rotationDeg');
          return { ok: true, result: { ok: true, changed: steps } };
        }

        case 'add_cable_run': {
          needPlan();
          const raw = Array.isArray(args.points) ? (args.points as Array<Record<string, unknown>>) : [];
          if (raw.length < 2) throw new Error('a run needs at least two points');
          raw.forEach((point) => requireNumbers(point, ['xFt', 'yFt']));
          const kinds = ['power', 'audio', 'video', 'network', 'fiber', 'dmx'];
          const kind = typeof args.kind === 'string' && kinds.includes(args.kind) ? args.kind : 'power';
          const name =
            typeof args.name === 'string' && args.name.trim()
              ? args.name.trim()
              : kind === 'power'
                ? 'Power run'
                : 'Signal run';
          return finish(
            await call(
              'plan:add-cable-path',
              name,
              raw.map((p) => ({ ...at(p.xFt, p.yFt), ...(finite(p.heightFt) && p.heightFt > 0 ? { z: feetToUnits(p.heightFt) } : {}) })),
              kind,
            ),
          );
        }

        case 'move_objects': {
          needPlan();
          requireNumbers(args, ['dxFt', 'dyFt']);
          return finish(
            await call('edit:batch', 'move', idList(args.ids), feetToUnits(args.dxFt), -feetToUnits(args.dyFt), {
              withChairs: args.withChairs !== false,
            }),
          );
        }

        case 'rotate_objects': {
          needPlan();
          requireNumbers(args, ['degrees']);
          return finish(await call('edit:batch', 'rotate-each', idList(args.ids), args.degrees));
        }

        case 'set_height': {
          needPlan();
          if (args.clear !== true) requireNumbers(args, ['heightFt']);
          if (args.clear !== true && (args.heightFt as number) < 0) throw new Error('heightFt must be 0 or more');
          return finish(
            await call('plan:set-elevations', idList(args.ids), args.clear === true ? null : feetToUnits(args.heightFt as number)),
          );
        }

        case 'duplicate_objects': {
          needPlan();
          requireNumbers(args, ['dxFt', 'dyFt']);
          return finish(
            await call('edit:batch', 'duplicate', idList(args.ids), feetToUnits(args.dxFt), -feetToUnits(args.dyFt), {
              withChairs: args.withChairs !== false,
            }),
          );
        }

        case 'aim_lights': {
          needPlan();
          if (args.clear === true) return finish(await call('plan:set-aim', idList(args.ids), null));
          if (args.xFt == null && args.yFt == null) {
            // No target: report where these lights point now.
            const frame = frameOf(ctx.session());
            const wanted = new Set(idList(args.ids));
            const aims = (await call('plan:aims')) as unknown as Array<{ id: number; x: number; y: number; z: number }>;
            return {
              ok: true,
              result: {
                aims: aims
                  .filter((a) => wanted.has(a.id))
                  .map((a) => ({ id: a.id, xFt: unitsToFeet(a.x - frame.originX), yFt: unitsToFeet(frame.originY - a.y), heightFt: unitsToFeet(a.z) })),
              },
            };
          }
          requireNumbers(args, ['xFt', 'yFt']);
          const point = at(args.xFt, args.yFt);
          const z = finite(args.heightFt) ? Math.max(0, feetToUnits(args.heightFt)) : 0;
          return finish(await call('plan:set-aim', idList(args.ids), { x: point.x, y: point.y, z }));
        }

        case 'check_clearance': {
          needPlan();
          const ids = args.ids == null ? undefined : idList(args.ids);
          const issues = (await call('plan:check-clearance', ids)) as unknown as Array<{ id: number; name: string; overlaps: string[]; blocksExit: string | null }>;
          return { ok: true, result: { clear: issues.length === 0, issues } };
        }

        case 'array_grid': {
          needPlan();
          requireNumbers(args, ['id', 'columns', 'rows']);
          return finish(
            await call(
              'edit:array-grid',
              Number(args.id),
              Math.max(1, Math.floor(Number(args.columns))),
              Math.max(1, Math.floor(Number(args.rows))),
              optionalFeet(args.gapXFt) ?? null,
              optionalFeet(args.gapYFt) ?? null,
            ),
          );
        }

        case 'copy_objects': {
          needPlan();
          const reply = await call('edit:clipboard-copy', idList(args.ids));
          return finish(reply, reply.ok ? { copied: (reply as { count?: number }).count } : undefined);
        }

        case 'paste_objects': {
          needPlan();
          const point = finite(args.xFt) && finite(args.yFt) ? at(args.xFt, args.yFt) : undefined;
          return finish(point ? await call('edit:clipboard-paste', point) : await call('edit:clipboard-paste'));
        }

        case 'delete_objects': {
          needPlan();
          return finish(await call('edit:batch', 'delete', idList(args.ids)));
        }

        case 'undo':
        case 'redo': {
          needPlan();
          const steps = tool === 'undo' && finite(args.steps) ? Math.max(1, Math.min(50, Math.floor(args.steps))) : 1;
          let done = 0;
          let doc: unknown = null;
          for (let i = 0; i < steps; i++) {
            const next = await ctx.invoke(tool === 'undo' ? 'edit:undo' : 'edit:redo');
            if (!next) break;
            doc = next;
            done++;
          }
          if (doc) ctx.showDoc(doc, false);
          return done
            ? { ok: true, result: { ok: true, steps: done } }
            : { ok: false, reason: `nothing to ${tool}` };
        }

        case 'show_health': {
          const session = needPlan();
          const frame = frameOf(session);
          const health = showHealth(readRoom(session.scene), findDuplicateItems(session.scene));
          const ft = (u: number) => Math.round(unitsToFeet(u) * 10) / 10;
          return {
            ok: true,
            result: {
              score: health.score,
              checks: health.checks.filter((c) => c.total > 0).map((c) => ({ check: c.id, label: c.label, ok: c.ok, of: c.total })),
              needsALook: health.issues.slice(0, 200).map((i) => ({
                check: i.check,
                ids: i.ids,
                name: i.name,
                note: i.note,
                xFt: ft(i.x - frame.originX),
                yFt: ft(frame.originY - i.y),
              })),
              more: Math.max(0, health.issues.length - 200),
            },
          };
        }

        case 'save_plan': {
          needPlan();
          if (typeof args.path === 'string' && args.path.trim()) {
            if (!ctx.savePlanAs || !ctx.outputPath) throw new Error('Save As needs the VenueDraft app');
            // .vd is VenueDraft's own type; a path ending .rv4 saves for Room Viewer.
            const target = ctx.outputPath(args.path, /\.rv4\s*$/i.test(args.path) ? 'rv4' : 'vd');
            const reply = await ctx.savePlanAs(target);
            if (!reply.ok) return { ok: false, reason: reply.reason ?? 'the plan could not be saved there' };
            return { ok: true, result: { ok: true, file: reply.path ?? target, note: 'The window now edits this copy.' } };
          }
          const reply = await call('file:save', false);
          return finish(reply, { file: reply.path });
        }

        default:
          return { ok: false, reason: `unknown tool: ${tool}` };
      }
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  }

  return dispatch;
}

function describeRoom(ctx: AgentHostContext): Record<string, unknown> {
  const frame = frameOf(ctx.session());
  return frame.widthFt == null
    ? { room: null }
    : { room: { widthFt: frame.widthFt, depthFt: frame.depthFt } };
}

/** The Lens and Screen calculators as one answer, in feet. */
function projectionAnswer(args: Record<string, unknown>): Record<string, unknown> {
  const projectors = PROJECTORS.map((p) => ({
    id: p.id,
    name: p.name,
    lumens: p.lumens,
    resolution: p.resolution,
    lenses: p.lenses.map((l) => `${l.name} (${l.min}–${l.max}:1)`),
  }));
  const aspect = SCREEN_ASPECTS.find((a) => a.id === args.aspect)?.ratio ?? { w: 16, h: 9 };
  const rule = (
    ['rule-4', 'rule-6', 'rule-8', 'discas-bdm', 'discas-adm'].includes(String(args.rule)) ? args.rule : 'rule-6'
  ) as ViewingRule;
  const farthest = finite(args.farthestSeatFt) ? feetToUnits(args.farthestSeatFt) : 0;
  let size;
  if (finite(args.screenWidthFt)) size = imageSize('width', feetToUnits(args.screenWidthFt), aspect);
  else if (finite(args.screenHeightFt)) size = imageSize('height', feetToUnits(args.screenHeightFt), aspect);
  else if (farthest > 0) size = imageSize('height', minimumImageHeight(farthest, rule), aspect);
  else return { projectors, note: 'give screenWidthFt, screenHeightFt or farthestSeatFt to calculate' };

  const stock = stockScreenWidth(size.width);
  const ft = (u: number) => unitsToFeet(u);
  const out: Record<string, unknown> = {
    image: { widthFt: ft(size.width), heightFt: ft(size.height), diagonalFt: ft(size.diagonal) },
    stockScreenWidthFt: ft(stock),
    rule,
  };
  if (farthest > 0 || finite(args.closestSeatFt)) {
    const check = checkScreen({
      image: size,
      closest: finite(args.closestSeatFt) ? feetToUnits(args.closestSeatFt) : 0,
      farthest,
      bottom: feetToUnits(finite(args.bottomFt) ? args.bottomFt : 5),
      ceiling: finite(args.ceilingFt) ? feetToUnits(args.ceilingFt) : 0,
      rule,
    });
    out.sightLines = {
      minimumImageHeightFt: ft(check.minimumHeight),
      servesSeatsUpToFt: ft(check.servesTo),
      lowestBottomEdgeFt: ft(check.minimumBottom),
      topOfImageFt: ft(check.top),
      warnings: check.warnings,
    };
  }
  const projector =
    typeof args.projector === 'string'
      ? PROJECTORS.find(
          (p) => p.id === args.projector || p.name.toLowerCase().includes(String(args.projector).toLowerCase()),
        )
      : undefined;
  if (finite(args.throwRatio)) {
    out.throwFt = ft(size.width * args.throwRatio);
  } else if (projector) {
    out.projector = projector.name;
    out.footLamberts = Math.round(footLamberts(projector.lumens, size));
    out.lenses = projector.lenses.map((lens) => ({
      lens: lens.name,
      ratio: `${lens.min}–${lens.max}:1`,
      throwFt: { nearest: ft(size.width * lens.min), farthest: ft(size.width * lens.max) },
    }));
  } else {
    out.projectors = projectors;
    out.note = 'name a projector (or give throwRatio) for throw distances';
  }
  return out;
}
