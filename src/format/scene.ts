/**
 * Flattens a parsed Room Viewer document into a draw list.
 *
 * Two coordinate systems exist in these files. Objects placed directly in the
 * plan (walls, region outlines, free-drawn shapes) carry absolute coordinates.
 * A placed catalogue item is an `RVShape` whose `RVGeometry` child holds the
 * outline in *local* coordinates centred on the origin — a 66in round table is
 * stored as points on a radius-330 circle regardless of where it sits.
 *
 * Placement comes from the shape's insertion point, **not** its `CRect`. The
 * rect is a cached bounding box that goes stale when a table-and-chairs group
 * is duplicated: a plan with 105 chairs has 105 distinct insertion points but
 * only 20 distinct rects, so trusting the rect stacks most of the room on top
 * of itself. Rotation needs no handling because each instance stores its
 * outline already rotated — a chair turned 150 degrees has a 272x281 geometry
 * box rather than its native 190x215.
 */

import { walk, UNITS_PER_FOOT, type RVDocument, type RVNode } from './rv.js';
import { disciplineFor } from './layers.js';
import { TRAILER_EVENT, TRAILER_VENUE } from './trailer.js';
import type { Extent } from './index.js';
import { getDefaultShapeCatalog, type ShapeCatalog } from './shape-catalog.js';

export type PrimitiveType = 'line' | 'polyline' | 'polygon' | 'bezier' | 'text' | 'dimension';

/** Broad groupings the UI exposes as toggleable layers. */
export type Layer = 'walls' | 'furniture' | 'annotation' | 'region' | 'other';

export interface ScenePrimitive {
  id: number;
  /** Object this primitive was drawn from. */
  nodeId: number;
  /**
   * What a click should select. For catalogue items this is the placed shape
   * rather than the individual outline segment, so clicking a chair selects
   * the chair and not one of its four edges.
   */
  selectId: number;
  type: PrimitiveType;
  /** Flat [x0, y0, x1, y1, ...] in logical units (tenths of an inch). */
  pts: number[];
  /** COLORREF as 0x00BBGGRR. */
  color: number;
  cls: string;
  layer: Layer;
  /**
   * The production layer this belongs to — Video, Audio, Staging and so on.
   *
   * `layer` above says what KIND of geometry this is, which is what the file
   * format cares about and what decides how it is drawn. This says which
   * DISCIPLINE owns it, which is what a production cares about, and it is the
   * one a user turns on and off, locks, solos and prints.
   */
  discipline: string;
  /** Catalogue name of the owning shape, e.g. `Round 66"`. */
  owner?: string;
  /**
   * Room Viewer's pen width, in logical units, when it is wider than a
   * hairline. Walls carry 40: four inches, drawn at that size in the room
   * rather than as a fixed printed weight.
   */
  penWidth?: number;
  /**
   * Win32 pen style when it is a broken line: 1 dash, 2 dot, 3 dash-dot,
   * 4 dash-dot-dot. Absent for solid and inside-frame pens.
   */
  penStyle?: number;
  /**
   * Drawn in the sheet's own colour. Room Viewer marks a door opening with a
   * white-pen rectangle over the wall; on paper that is a gap in the wall, not
   * a box. Text is never marked: a white label is a legibility problem, not a
   * mask.
   */
  paperInk?: boolean;
  /** Rendered text, for labels and dimensions. */
  text?: string;
  /** Saved RVLabel typography. Present only for editable text labels. */
  textStyle?: {
    family: string;
    size: number;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strikeOut: boolean;
    angleDegrees: number;
  };
}

export interface Scene {
  primitives: ScenePrimitive[];
  extent: Extent | null;
  /** Room outline extent only — a better default view than every annotation. */
  roomExtent: Extent | null;
  counts: Record<string, number>;
  /**
   * Names of placed catalogue items with how many of each appear. `category`
   * is filled in from the installation's shape catalogue when one is found.
   */
  inventory: Array<{ name: string; count: number; category?: string }>;
  /**
   * Library shapes no catalogue defines, with how many of each. Each is drawn
   * as a dashed box of its recorded size so it can still be seen and selected.
   */
  unresolved?: Array<{ name: string; count: number }>;
  title?: string;
}

export interface SceneOptions {
  /**
   * Where to find the outlines of shapes the plan names but does not carry.
   * Defaults to the catalogue the app registered at startup.
   */
  catalog?: ShapeCatalog | null;
}

/** COLORREF white. */
const WHITE = 0x00ffffff;

function classify(cls: string, ancestors: string[]): Layer {
  if (cls === 'RVLabel' || cls === 'RVDimensionLine') return 'annotation';
  if (ancestors.includes('RVWalls')) return 'walls';
  if (ancestors.includes('RVShape')) return 'furniture';
  if (ancestors.includes('RVRegion')) return 'region';
  return 'other';
}

function primitiveTypeFor(node: RVNode): PrimitiveType | null {
  switch (node.cls) {
    case 'RVSegmentLine':
      return node.points.length > 2 ? 'polyline' : 'line';
    case 'RVSegmentRect':
      return 'polygon';
    case 'RVSegmentPoly':
      return 'polyline';
    case 'RVSegmentArc':
      // Arcs store a cubic Bezier in their final four points; earlier points
      // are construction data the original renderer did not draw.
      return node.points.length >= 4 ? 'bezier' : 'polyline';
    case 'RVDimensionLine':
      return 'dimension';
    case 'RVLabel':
      return 'text';
    case 'RVSegmentOle':
      return 'polygon';
    default:
      return null;
  }
}

function extendExtent(e: Extent | null, x: number, y: number): Extent {
  if (!e) return { minX: x, minY: y, maxX: x, maxY: y };
  if (x < e.minX) e.minX = x;
  if (y < e.minY) e.minY = y;
  if (x > e.maxX) e.maxX = x;
  if (y > e.maxY) e.maxY = y;
  return e;
}

/** Text of a label: strings are [fontName, text], so prefer the second. */
function labelText(node: RVNode): string | undefined {
  if (node.labels.length >= 2) return node.labels[1];
  const only = node.labels[0];
  if (!only) return undefined;
  // A lone string is the font name when it looks like one.
  return /^(Arial|Times|Courier|Helvetica|Tahoma|Verdana|Symbol)/i.test(only) ? undefined : only;
}

/** Segment classes a library definition draws with. */
const LIBRARY_DRAWABLE = new Set(['RVSegmentLine', 'RVSegmentRect', 'RVSegmentPoly', 'RVSegmentArc']);

/** Bounds-sized stand-in for an unresolved library shape, if the bounds are sane. */
const MAX_STANDIN_SIDE = 100 * 120;

/**
 * The table and the chairs of every Room Viewer table-and-chair set.
 *
 * Room Viewer writes a banquet or schoolroom set as one group whose first shape
 * is the table and whose other shapes are the seats. The names inside it are
 * whatever the library called them ("Standard 18\"x18\""), so this is the one
 * reliable way to tell a chair from a table in a legacy plan.
 */
function tableSetRoles(doc: RVDocument): Map<number, 'table' | 'chair'> {
  const roles = new Map<number, 'table' | 'chair'>();
  const stack: Array<{ node: RVNode; depth: number }> = doc.roots.map((node) => ({ node, depth: 0 }));
  while (stack.length) {
    const { node, depth } = stack.pop()!;
    if (depth > 96) continue;
    if (/^RVTableAndChair/.test(node.cls)) {
      let first = true;
      for (const child of node.children) {
        if (child.cls !== 'RVShape') continue;
        roles.set(child.id, first ? 'table' : 'chair');
        first = false;
      }
    }
    for (const child of node.children) stack.push({ node: child, depth: depth + 1 });
  }
  return roles;
}

export function buildScene(doc: RVDocument, options: SceneOptions = {}): Scene {
  const catalog = options.catalog === undefined ? getDefaultShapeCatalog() : options.catalog;
  const unresolved = new Map<string, number>();
  const primitives: ScenePrimitive[] = [];
  const counts: Record<string, number> = {};
  const inventory = new Map<string, number>();
  const inventoryRole = new Map<string, 'table' | 'chair'>();
  const setRole = tableSetRoles(doc);
  let extent: Extent | null = null;
  let roomExtent: Extent | null = null;
  let id = 0;

  interface Frame {
    node: RVNode;
    ancestors: string[];
    dx: number;
    dy: number;
    owner?: string;
    depth: number;
    /** Nearest enclosing placed shape, which is the unit a user selects. */
    selectId?: number;
  }

  // The parser rejects back-references that would close a cycle, but this
  // traversal must stay bounded even for a file that defeats that check.
  const MAX_DEPTH = 96;
  const MAX_PRIMITIVES = 400_000;

  const stack: Frame[] = doc.roots.map((node) => ({ node, ancestors: [], dx: 0, dy: 0, depth: 0 }));

  while (stack.length) {
    if (primitives.length >= MAX_PRIMITIVES) break;
    const { node, ancestors, dx, dy, owner, depth, selectId } = stack.pop()!;
    if (depth > MAX_DEPTH) continue;
    counts[node.cls] = (counts[node.cls] ?? 0) + 1;

    let childDx = dx;
    let childDy = dy;
    let childOwner = owner;
    let childSelectId = selectId;

    if (node.cls === 'RVShape') {
      childSelectId = node.id;
      // Children are stored around the origin; move them to the insertion point.
      const at = node.points[0];
      childDx = at ? at.x : (node.bounds.left + node.bounds.right) / 2;
      childDy = at ? at.y : (node.bounds.top + node.bounds.bottom) / 2;
      const name = node.labels.find((s) => !/^(Arial|Times|Courier|Helvetica|Tahoma|Verdana|Symbol)/i.test(s));
      if (name) {
        childOwner = name;
        inventory.set(name, (inventory.get(name) ?? 0) + 1);
        const role = setRole.get(node.id);
        if (role && !inventoryRole.has(name)) inventoryRole.set(name, role);
      }
    }

    const type = primitiveTypeFor(node);
    if (type && node.points.length) {
      const layer = classify(node.cls, ancestors);
      const source = node.cls === 'RVSegmentArc' && node.points.length >= 4 ? node.points.slice(-4) : node.points;

      const pts: number[] = [];
      for (const p of source) {
        const x = p.x + dx;
        const y = p.y + dy;
        pts.push(x, y);
        extent = extendExtent(extent, x, y);
        if (layer === 'walls' || layer === 'region') roomExtent = extendExtent(roomExtent, x, y);
      }

      const text = type === 'text' || type === 'dimension' ? labelText(node) : undefined;
      if (type !== 'text' || text) {
        primitives.push({
          id: id++,
          nodeId: node.id,
          selectId: selectId ?? node.id,
          type,
          pts,
          color: node.color ?? 0x000000,
          cls: node.cls,
          layer,
          discipline: disciplineFor(layer, owner, type),
          owner,
          ...(type !== 'text' && node.pen && node.pen.width > 1 ? { penWidth: node.pen.width } : {}),
          ...(type !== 'text' && node.pen && node.pen.style >= 1 && node.pen.style <= 4
            ? { penStyle: node.pen.style }
            : {}),
          ...(type !== 'text' && type !== 'dimension' && node.pen && (node.color ?? 0) === WHITE
            ? { paperInk: true }
            : {}),
          text,
          textStyle:
            type === 'text'
              ? {
                  family: node.font?.family || 'Arial',
                  size: Math.max(4, Math.abs(node.font?.height ?? -90) / 10),
                  bold: (node.font?.weight ?? (node.bold ? 700 : 400)) >= 600,
                  italic: node.font?.italic ?? false,
                  underline: node.font?.underline ?? false,
                  strikeOut: node.font?.strikeOut ?? false,
                  angleDegrees: ((node.angle ?? 0) * 180) / Math.PI,
                }
              : undefined,
        });
      }
    }

    if (node.cls === 'RVShape' && !node.children.some((c) => c.cls === 'RVGeometry')) {
      drawLibraryShape(node, childOwner);
    }

    const nextAncestors = [...ancestors, node.cls];
    for (let i = node.children.length - 1; i >= 0; i--) {
      stack.push({
        node: node.children[i],
        ancestors: nextAncestors,
        dx: childDx,
        dy: childDy,
        owner: childOwner,
        depth: depth + 1,
        selectId: childSelectId,
      });
    }
  }

  /**
   * Draws a shape the plan names but carries no outline for, from the library.
   *
   * Room Viewer stores such a shape's turn in its angle field and draws the
   * definition turned by the opposite of it about the insertion point: across
   * 3,000 shapes that carry both an outline and a library name, the stored
   * outline matches the definition turned by -angle for 93% of them, and
   * neither +angle nor no turn comes close.
   */
  function drawLibraryShape(node: RVNode, name: string | undefined): void {
    const at = node.points[0];
    if (!at || !name) return;
    const angle = node.angle ?? 0;
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const place = (p: { x: number; y: number }): [number, number] => [
      at.x + p.x * cos - p.y * sin,
      at.y + p.x * sin + p.y * cos,
    ];

    const definition = catalog?.get(name);
    if (!definition) {
      unresolved.set(name, (unresolved.get(name) ?? 0) + 1);
      const w = node.bounds.right - node.bounds.left;
      const h = node.bounds.bottom - node.bounds.top;
      if (!(w > 0 && h > 0 && w < MAX_STANDIN_SIDE && h < MAX_STANDIN_SIDE)) return;
      // The rect is the turned outline's box, so it is drawn unturned.
      const pts: number[] = [];
      for (const [x, y] of [
        [at.x - w / 2, at.y - h / 2],
        [at.x + w / 2, at.y - h / 2],
        [at.x + w / 2, at.y + h / 2],
        [at.x - w / 2, at.y + h / 2],
      ]) {
        pts.push(x, y);
        extent = extendExtent(extent, x, y);
      }
      primitives.push({
        id: id++,
        nodeId: node.id,
        selectId: node.id,
        type: 'polygon',
        pts,
        color: 0x808080,
        cls: 'RVSegmentRect',
        layer: 'furniture',
        discipline: disciplineFor('furniture', name),
        owner: name,
        penStyle: 1,
      });
      return;
    }

    const stack: Array<{ n: RVNode; depth: number }> = [{ n: definition.node, depth: 0 }];
    while (stack.length) {
      if (primitives.length >= MAX_PRIMITIVES) return;
      const { n, depth } = stack.pop()!;
      if (depth > MAX_DEPTH) continue;
      if (LIBRARY_DRAWABLE.has(n.cls) && n.points.length >= 2) {
        const type = primitiveTypeFor(n)!;
        const source = n.cls === 'RVSegmentArc' && n.points.length >= 4 ? n.points.slice(-4) : n.points;
        const pts: number[] = [];
        for (const p of source) {
          const [x, y] = place(p);
          pts.push(x, y);
          extent = extendExtent(extent, x, y);
        }
        primitives.push({
          id: id++,
          // The definition is not part of this document, so the primitive
          // belongs to the placed shape: that is what an edit addresses.
          nodeId: node.id,
          selectId: node.id,
          type,
          pts,
          color: n.color ?? 0x000000,
          cls: n.cls,
          layer: 'furniture',
          discipline: disciplineFor('furniture', name),
          owner: name,
          ...(n.pen && n.pen.width > 1 ? { penWidth: n.pen.width } : {}),
          ...(n.pen && n.pen.style >= 1 && n.pen.style <= 4 ? { penStyle: n.pen.style } : {}),
          ...(n.pen && (n.color ?? 0) === WHITE ? { paperInk: true } : {}),
        });
      }
      for (let i = n.children.length - 1; i >= 0; i--) stack.push({ n: n.children[i], depth: depth + 1 });
    }
  }

  // Fall back to the room definition's own rect when no wall geometry exists.
  if (!roomExtent) {
    for (const node of walk(doc)) {
      if (node.cls !== 'RVRoomDef' && node.cls !== 'RVRoom') continue;
      const b = node.bounds;
      if (b.right <= b.left || b.bottom <= b.top) continue;
      roomExtent = { minX: b.left, minY: b.top, maxX: b.right, maxY: b.bottom };
      break;
    }
  }

  // The plan's own name, from the named slots of the document trailer. This
  // used to take `trailerStrings[0]`, which was never anything: the last wall
  // segment's span swallowed the trailer, so the array was empty for every file
  // in the corpus and the title always came from the fallback. Now that the
  // trailer is decoded, slot 0 is the *date* — "March 2023" is not a title — so
  // the event is asked for first, then the venue.
  const title =
    doc.trailerStrings[TRAILER_EVENT] ||
    doc.trailerStrings[TRAILER_VENUE] ||
    doc.roots[0]?.labels.find((s) => s.length > 6);

  fileDimensionValues(primitives);

  // Room Viewer paints the room before what stands in it, which is what lets a
  // door's white-pen rectangle open a gap in the wall. The walls sit last in
  // the file, so in file order every door was painted over by its own wall.
  // A stable partition keeps everything else in file order.
  const ordered = [
    ...primitives.filter((p) => p.layer === 'walls'),
    ...primitives.filter((p) => p.layer !== 'walls'),
  ];

  return {
    primitives: ordered,
    extent,
    roomExtent: roomExtent ?? extent,
    counts,
    inventory: [...inventory.entries()]
      .map(([name, count]) => {
        const category = inventoryRole.get(name);
        return category ? { name, count, category } : { name, count };
      })
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    unresolved: [...unresolved.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    title,
  };
}

/** Formats logical units as feet and inches, the unit the app's UI uses. */
export function formatLength(units: number): string {
  const totalInches = units / 10;
  const feet = Math.floor(Math.abs(totalInches) / 12);
  const inches = Math.abs(totalInches) - feet * 12;
  const sign = units < 0 ? '-' : '';
  return `${sign}${feet}' ${inches.toFixed(1).replace(/\.0$/, '')}"`;
}

export { UNITS_PER_FOOT };

/**
 * How far a dimension's value may sit from the middle of its line and still be
 * that dimension's value: six inches. Room Viewer and VenueDraft both put the
 * label exactly on the midpoint (measured across every dimension in the sample
 * plans), so this only allows for rounding and a small nudge.
 */
const DIMENSION_VALUE_REACH = 60;

/**
 * Moves each dimension's value onto the Measurements layer with its line.
 *
 * The format stores the number as an ordinary label beside the line, so on
 * its own it would land with the plan's text. Hiding measurements would then
 * leave every number floating where its line was. A label counts as a value
 * when it sits on a dimension line's midpoint and reads like a length.
 */
function fileDimensionValues(primitives: ScenePrimitive[]): void {
  const mids: Array<{ x: number; y: number }> = [];
  for (const p of primitives) {
    if (p.type !== 'dimension' || p.pts.length < 4) continue;
    const n = p.pts.length;
    mids.push({ x: (p.pts[0] + p.pts[n - 2]) / 2, y: (p.pts[1] + p.pts[n - 1]) / 2 });
  }
  if (!mids.length) return;
  for (const p of primitives) {
    if (p.type !== 'text' || p.discipline !== 'annotation' || !p.text || !/\d/.test(p.text)) continue;
    if (p.text.length > 24 || p.text.includes('\n')) continue;
    const [x, y] = p.pts;
    if (mids.some((m) => Math.hypot(m.x - x, m.y - y) <= DIMENSION_VALUE_REACH)) {
      p.discipline = 'measurements';
    }
  }
}
