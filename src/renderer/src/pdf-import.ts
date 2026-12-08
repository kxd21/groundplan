/**
 * Build a show from a PDF floor plan: read a page, find the room, and lay the
 * plan down at true size with the PDF locked underneath.
 *
 * Reading is in ../../format/pdf-vectors.ts (lines and text),
 * ../../format/raster-room.ts (click-a-room on pictures) and
 * ../../format/pdf-foundation.ts (scale, outline, contents). This file is the
 * renderer's half: it renders pages with pdf.js, runs those readers, and then
 * builds the plan through the same window API a click uses, so every step is
 * on Undo and gets the usual round-trip checks.
 *
 * No model, no network: the same page and the same clicks always build the
 * same plan.
 */

import type { PlanBackground } from '../../format/companion.js';
import {
  analyzePdfFoundation,
  type FoundationOptions,
  type PageShape,
  type PdfFoundation,
} from '../../format/pdf-foundation.js';
import { readPdfPageVectors, type PdfPageVectors, type PdfPoint } from '../../format/pdf-vectors.js';
import { pickRasterRoom, type PixelPoint, type RasterRoomResult } from '../../format/raster-room.js';
import { UNITS_PER_FOOT, UNITS_PER_INCH } from '../../format/units.js';
import { filterSeatingAssets, pickPreferredSeatingName, PREFERRED_SEATING_CHAIRS } from './seating-options.js';

/** Longest edge of the picture the room is picked from, pixels. */
const ANALYSIS_EDGE = 2600;
/** Longest edge of the locked background image, pixels. */
export const UNDERLAY_EDGE = 4096;

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let pdfjsPromise: Promise<PdfJs> | null = null;

async function pdfjs(): Promise<PdfJs> {
  pdfjsPromise ??= import('pdfjs-dist/legacy/build/pdf.mjs').then((module) => {
    if (module.GlobalWorkerOptions) {
      module.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).toString();
    }
    return module;
  });
  return pdfjsPromise;
}

export interface RenderedPage {
  page: number;
  pageCount: number;
  /** Page size in points. */
  widthPt: number;
  heightPt: number;
  /** Pixels per point of `image`. */
  pxPerPt: number;
  image: ImageData;
  dataUrl: string;
}

/** pdf.js detaches the buffer it is given, so every call gets its own copy. */
const copy = (bytes: Uint8Array) => bytes.slice();

export async function pdfPageCount(bytes: Uint8Array): Promise<number> {
  const lib = await pdfjs();
  const task = lib.getDocument({ data: copy(bytes), useSystemFonts: true });
  try {
    return (await task.promise).numPages;
  } finally {
    await task.destroy();
  }
}

/** Renders one page on white, longest edge `maxEdge` pixels. */
export async function renderPdfPage(bytes: Uint8Array, pageNumber: number, maxEdge = ANALYSIS_EDGE): Promise<RenderedPage> {
  const lib = await pdfjs();
  const task = lib.getDocument({ data: copy(bytes), useSystemFonts: true });
  try {
    const doc = await task.promise;
    const n = Math.max(1, Math.min(doc.numPages, Math.round(pageNumber) || 1));
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(6, maxEdge / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('The PDF page could not be drawn.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport, canvas }).promise;
    return {
      page: n,
      pageCount: doc.numPages,
      widthPt: base.width,
      heightPt: base.height,
      pxPerPt: canvas.width / base.width,
      image: context.getImageData(0, 0, canvas.width, canvas.height),
      dataUrl: canvas.toDataURL('image/png'),
    };
  } finally {
    await task.destroy();
  }
}

export async function readPageVectors(bytes: Uint8Array, pageNumber: number): Promise<PdfPageVectors> {
  const lib = await pdfjs();
  return readPdfPageVectors(lib as never, copy(bytes), pageNumber);
}

/** A page with only a picture on it (scans, marketing floor plans). */
export function isPicturePage(vectors: PdfPageVectors): boolean {
  return vectors.paths.length < 12;
}

export interface PageAnalysis {
  foundation: PdfFoundation;
  /** The room picked by clicking, in the rendered picture's pixels. */
  picked: RasterRoomResult | null;
  picture: boolean;
}

/** Pixel (y down) → page point (y up). */
function toPage(rendered: RenderedPage, p: PixelPoint): PdfPoint {
  return { x: p.x / rendered.pxPerPt, y: rendered.heightPt - p.y / rendered.pxPerPt };
}

/**
 * Reads a page. With no clicks, finds the room from the page's own lines;
 * with clicks, the room under them.
 */
export function analyzePage(
  rendered: RenderedPage,
  vectors: PdfPageVectors,
  clicks: PixelPoint[],
  options: { knownRoomWidth?: number; gapPx?: number } = {},
): PageAnalysis {
  const picture = isPicturePage(vectors);
  let picked: RasterRoomResult | null = null;
  const foundationOptions: FoundationOptions = { knownRoomWidth: options.knownRoomWidth };
  if (clicks.length) {
    picked = pickRasterRoom(rendered.image, clicks, { gapPx: options.gapPx });
    if (picked.ok) {
      foundationOptions.room = picked.outline.map((p) => toPage(rendered, p)).reverse();
      foundationOptions.dividers = picked.dividers.map((d) => ({ a: toPage(rendered, d.a), b: toPage(rendered, d.b) }));
      // Furniture from the picture only when the page has no lines to read it from.
      if (picture) {
        foundationOptions.shapes = picked.shapes.map(
          (s): PageShape => ({
            ...toPage(rendered, s),
            w: s.w / rendered.pxPerPt,
            h: s.h / rendered.pxPerPt,
            angle: -s.angle,
            fill: s.fill,
          }),
        );
      }
    }
  }
  const foundation = analyzePdfFoundation(vectors, foundationOptions);
  if (picked && !picked.ok) {
    return { foundation: { ...foundation, ok: false, room: null, reason: picked.reason }, picked, picture };
  }
  return { foundation, picked, picture };
}

// ---------------------------------------------------------------------------
// Building

interface NewPlanReply extends Reply {
  cancelled?: boolean;
}

interface Reply {
  ok: boolean;
  reason?: string;
  created?: number[];
  doc?: unknown;
}

/** The slice of `window.groundplan` the builder uses. */
export interface BuildTarget {
  newPlan(options: { name?: string; room?: { shape: 'rectangle'; width: number; depth: number }; autosave?: boolean }): Promise<NewPlanReply>;
  roomCreatePolygon(points: Array<{ x: number; y: number }>): Promise<Reply>;
  backgroundSet(background: PlanBackground | null): Promise<{ ok: boolean; reason?: string }>;
  draw(tool: 'line', x1: number, y1: number, x2: number, y2: number): Promise<Reply>;
  addSeating(request: unknown): Promise<Reply>;
  placeGear(name: string, x: number, y: number, options?: { allowOverlap?: boolean; nudge?: boolean; rotate?: number }): Promise<Reply>;
  stageAdd(
    x: number,
    y: number,
    width: number,
    depth: number,
    height: number,
    back?: { depth: number; height: number },
    stairs?: Array<'front' | 'back' | 'left' | 'right'>,
  ): Promise<Reply>;
  batch(kind: 'rotate', ids: number[], a?: number): Promise<Reply>;
}

export interface BuildChoices {
  /** Start a new plan (true) or redraw the open plan's room (false). */
  newPlan: boolean;
  name: string;
  room: boolean;
  underlay: boolean;
  dividers: boolean;
  tables: boolean;
  items: boolean;
  stages: boolean;
  screens: boolean;
  /** Catalogue names to use. */
  chair: string;
  roundName: (diameterIn: number) => string;
  /** Stock name for a rectangular table of this size, if the inventory has one close. */
  tableName?: (width: number, depth: number) => string | null;
  underlayDataUrl?: string;
  underlayName?: string;
}

export interface BuildResult {
  ok: boolean;
  reason?: string;
  /** The last document the window should show. */
  doc?: unknown;
  /** Plain lines: what was built and what was skipped. */
  notes: string[];
  newPlan: boolean;
}

const feetText = (units: number) => {
  const inches = Math.round(units / UNITS_PER_INCH);
  const ft = Math.floor(inches / 12);
  const inch = inches - ft * 12;
  return inch ? `${ft}' ${inch}"` : `${ft}'`;
};

/** Rounds a length to the nearest 6 inches, for a stock table name. */
const stockLength = (units: number) => Math.max(6, Math.round(units / UNITS_PER_INCH / 6) * 6);

function tableName(width: number, depth: number): string {
  const w = stockLength(width);
  const d = stockLength(depth);
  const wText = w % 12 === 0 ? `${w / 12}'` : `${w}"`;
  return `Table ${wText} x ${d}"`;
}

/** Builds the plan. Each step is its own Undo, like the same clicks would be. */
export async function buildFoundation(
  api: BuildTarget,
  f: PdfFoundation,
  choices: BuildChoices,
): Promise<BuildResult> {
  const notes: string[] = [];
  let doc: unknown;
  const keep = (reply: Reply) => {
    if (reply.doc) doc = reply.doc;
    return reply;
  };
  if (!f.ok || !f.room) return { ok: false, reason: f.reason ?? 'No room to build.', notes, newPlan: choices.newPlan };

  if (choices.newPlan) {
    const made: NewPlanReply = await api.newPlan({
        name: choices.name,
        room: { shape: 'rectangle', width: Math.round(f.roomWidth), depth: Math.round(f.roomDepth) },
      autosave: true,
    });
    keep(made);
    if (!made.ok) {
      return { ok: false, reason: made.cancelled ? 'cancelled' : made.reason ?? 'The new plan could not be made.', notes, newPlan: true };
    }
    notes.push(`New plan “${choices.name}”.`);
  }

  if (choices.room && (!choices.newPlan || !f.roomIsRectangle)) {
    const reply = keep(await api.roomCreatePolygon(f.room.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))));
    if (!reply.ok) notes.push(`Walls: ${reply.reason ?? 'refused'}.`);
  }
  notes.push(`Room ${feetText(f.roomWidth)} × ${feetText(f.roomDepth)}.`);

  if (choices.underlay && choices.underlayDataUrl && f.underlay) {
    const background: PlanBackground = {
      name: choices.underlayName ?? 'Floor plan PDF',
      dataUrl: choices.underlayDataUrl,
      visible: true,
      opacity: 0.55,
      ...f.underlay,
      rotation: 0,
      flipX: false,
      flipY: false,
      locked: true,
      includeInExport: false,
      blendMode: 'normal', // multiply vanishes on the black dark-mode sheet
      brightness: 1,
      contrast: 1,
      saturation: 1,
      grayscale: 0,
    };
    const set = await api.backgroundSet(background);
    notes.push(set.ok ? 'PDF placed underneath, locked, at true size.' : `Background: ${set.reason ?? 'refused'}.`);
  }

  if (choices.dividers) {
    for (const line of f.dividers) {
      keep(await api.draw('line', Math.round(line.a.x), Math.round(line.a.y), Math.round(line.b.x), Math.round(line.b.y)));
    }
    if (f.dividers.length) notes.push(`${f.dividers.length} airwall line${f.dividers.length === 1 ? '' : 's'}.`);
  }

  if (choices.tables && f.tables.length) {
    let seats = 0;
    let failed = 0;
    for (const t of f.tables) {
      const table = choices.roundName(t.stockDiameterIn);
      const reply = keep(
        t.seats > 0
          ? await api.addSeating({
              kind: 'round',
              x: Math.round(t.x),
              y: Math.round(t.y),
              chair: choices.chair,
              table,
              seats: t.seats,
              // Seating starts its ring at −90°; turn it onto the drawn chairs.
              angle: t.chairAngle + 90,
            })
          : await api.placeGear(table, Math.round(t.x), Math.round(t.y), { allowOverlap: true, nudge: false }),
      );
      if (reply.ok) seats += t.seats;
      else failed++;
    }
    notes.push(`${f.tables.length - failed} round table${f.tables.length - failed === 1 ? '' : 's'}, ${seats} seats.`);
    if (failed) notes.push(`${failed} table${failed === 1 ? '' : 's'} could not be placed.`);
  }

  if (choices.items && f.items.length) {
    let placed = 0;
    for (const item of f.items) {
      const name =
        item.kind === 'chair'
          ? choices.chair
          : choices.tableName?.(item.width, item.depth) ?? tableName(item.width, item.depth);
      const reply = keep(
        await api.placeGear(name, Math.round(item.x), Math.round(item.y), { allowOverlap: true, nudge: false }),
      );
      if (!reply.ok) continue;
      placed++;
      const id = reply.created?.[0];
      // Chairs are drawn facing down the sheet (−y); tables lie along x.
      const turn = item.kind === 'chair' ? item.rotation + 90 : item.rotation;
      const normal = ((Math.round(turn) % 360) + 360) % 360;
      if (id != null && normal !== 0) keep(await api.batch('rotate', [id], normal));
    }
    notes.push(`${placed} chair${placed === 1 ? '' : 's'} and tables from the drawing.`);
  }

  if (choices.stages) {
    for (const stage of f.stages) {
      // Quarter turns are built square to the sheet with the sides swapped;
      // anything else is built level and turned in place. No stairs: the
      // drawing rarely says which side they go, and a stair unit would turn
      // about a different centre from the decks.
      const turn = ((Math.round(stage.rotation) % 180) + 180) % 180;
      const quarter = Math.abs(turn - 90) <= 1;
      const square = turn <= 1 || turn >= 179;
      const width = quarter ? stage.depth : stage.width;
      const depth = quarter ? stage.width : stage.depth;
      // stage-add takes the front-left corner and builds up the sheet.
      const reply = keep(
        await api.stageAdd(
          Math.round(stage.x - width / 2),
          Math.round(stage.y - depth / 2),
          Math.round(width),
          Math.round(depth),
          240,
          undefined,
          [],
        ),
      );
      if (!reply.ok) {
        notes.push(`Stage: ${reply.reason ?? 'refused'}.`);
        continue;
      }
      if (!quarter && !square && reply.created?.length) {
        for (const id of reply.created) keep(await api.batch('rotate', [id], turn));
      }
      notes.push(`Stage ${feetText(stage.width)} × ${feetText(stage.depth)}${stage.label ? ` (${stage.label})` : ''}.`);
    }
  }

  if (choices.screens) {
    for (const screen of f.screens) {
      const name = `Screen ${screen.widthFt}' x 1'`;
      const reply = keep(
        await api.placeGear(name, Math.round(screen.x), Math.round(screen.y), { allowOverlap: true, nudge: false }),
      );
      const id = reply.created?.[0];
      const turn = ((Math.round(screen.rotation) % 360) + 360) % 360;
      if (reply.ok && id != null && turn) keep(await api.batch('rotate', [id], turn));
    }
    if (f.screens.length) notes.push(`${f.screens.length} screen${f.screens.length === 1 ? '' : 's'}.`);
  }

  return { ok: true, doc, notes, newPlan: choices.newPlan };
}

/** Plan units per foot, re-exported for the dialog's length fields. */
export { UNITS_PER_FOOT };

export interface FurnitureNames {
  chair: string;
  roundName: (diameterIn: number) => string;
  tableName: (width: number, depth: number) => string | null;
}

/** Chairs and tables from the company inventory, chosen as the seating tools choose them. */
export async function loadFurnitureNames(api: {
  inventoryList(query: string, department: string | null): Promise<{ items?: unknown[] }>;
}): Promise<FurnitureNames> {
  let items: Array<{ name: string; category?: string | null; view?: string | null; width?: number; height?: number }> = [];
  try {
    items = ((await api.inventoryList('', null))?.items ?? []) as typeof items;
  } catch {
    items = [];
  }
  const chairs = filterSeatingAssets(items, 'chair').map((item) => item.name);
  const tables = filterSeatingAssets(items, 'table');
  const rounds = tables.map((item) => item.name).filter((n) => /round/i.test(n));
  const rects = tables
    .filter((item) => item.category === 'table-rect' && (item.width ?? 0) > 0 && (item.height ?? 0) > 0)
    .map((item) => ({ name: item.name, long: Math.max(item.width!, item.height!), short: Math.min(item.width!, item.height!) }));
  return {
    chair: pickPreferredSeatingName(chairs, PREFERRED_SEATING_CHAIRS) || 'Banquet Chair',
    roundName: (diameterIn) =>
      rounds.find((n) => /^round\b/i.test(n) && new RegExp(`\\b${diameterIn}\\s*(?:"|″|in)`, 'i').test(n)) ??
      rounds.find((n) => new RegExp(`\\b${diameterIn}\\s*(?:"|″|in)`, 'i').test(n)) ??
      `Round ${diameterIn}"`,
    // The nearest stock banquet table, when one is within about 10% each way.
    tableName: (width, depth) => {
      let best: { name: string; score: number } | null = null;
      for (const t of rects) {
        const dl = Math.abs(t.long - width) / t.long;
        const ds = Math.abs(t.short - depth) / t.short;
        if (dl > 0.12 || ds > 0.2) continue;
        if (!best || dl + ds < best.score) best = { name: t.name, score: dl + ds };
      }
      return best?.name ?? null;
    },
  };
}

// ---------------------------------------------------------------------------
// The user's own AI assistant (Settings → AI assistants)

export interface PdfAgentRequest {
  id: string;
  tool: string;
  name: string;
  bytes: Uint8Array;
  args: Record<string, unknown>;
}

const feet = (units: number) => Math.round((units / UNITS_PER_FOOT) * 100) / 100;

/**
 * The foundation as an assistant reads plans: feet from the room's top-left
 * corner on screen, x right, y down (see main/agent-tools.ts).
 */
export function foundationForAssistant(f: PdfFoundation, pageCount: number, picture: boolean) {
  const left = -f.roomWidth / 2;
  const top = f.roomDepth / 2;
  const at = (p: { x: number; y: number }) => ({ xFt: feet(p.x - left), yFt: feet(top - p.y) });
  return {
    pageCount,
    page: picture ? 'picture (no drawn lines): give roomPoints and roomWidthFt' : 'drawn lines',
    found: f.ok,
    reason: f.reason,
    scale: f.scale.unitsPerPoint ? f.scale.note : 'not set',
    roomName: f.roomName,
    statedOnPage: f.statedTotals,
    room: f.room && f.scale.unitsPerPoint
      ? { widthFt: feet(f.roomWidth), depthFt: feet(f.roomDepth), corners: f.room.map(at) }
      : null,
    airwalls: f.dividers.map((d) => ({ from: at(d.a), to: at(d.b) })),
    roundTables: f.tables.map((t) => ({ ...at(t), diameterIn: t.stockDiameterIn, seats: t.seats })),
    tablesAndChairs: f.items.map((i) => ({
      kind: i.kind,
      ...at(i),
      widthFt: feet(i.width),
      depthFt: feet(i.depth),
      rotationDeg: Math.round(i.rotation),
    })),
    stages: f.stages.map((st) => ({
      ...at(st),
      widthFt: feet(st.width),
      depthFt: feet(st.depth),
      rotationDeg: Math.round(st.rotation),
      label: st.label,
    })),
    screens: f.screens.map((sc) => ({ ...at(sc), label: sc.label, rotationDeg: Math.round(sc.rotation) })),
    coordinates: 'feet from the room’s top-left corner on screen; x right, y down',
  };
}

/** Reads (and, for build_from_pdf, builds) the way the dialog does. */
export async function runPdfAgentRequest(
  request: PdfAgentRequest,
  api: BuildTarget & { inventoryList(query: string, department: string | null): Promise<{ items?: unknown[] }> },
): Promise<{ ok: boolean; reason?: string; result?: unknown; doc?: unknown; newPlan?: boolean }> {
  const args = request.args ?? {};
  const pageNumber = typeof args.page === 'number' && args.page >= 1 ? Math.floor(args.page) : 1;
  const rendered = await renderPdfPage(request.bytes, pageNumber);
  const vectors = await readPageVectors(request.bytes, rendered.page);
  const points = Array.isArray(args.roomPoints) ? (args.roomPoints as Array<Record<string, unknown>>) : [];
  const clicks = points
    .filter((p) => typeof p.xPct === 'number' && typeof p.yPct === 'number')
    .map((p) => ({
      x: (Number(p.xPct) / 100) * rendered.image.width,
      y: (Number(p.yPct) / 100) * rendered.image.height,
    }));
  const widthFt = typeof args.roomWidthFt === 'number' && args.roomWidthFt > 0 ? args.roomWidthFt : undefined;
  const analysis = analyzePage(rendered, vectors, clicks, {
    knownRoomWidth: widthFt ? widthFt * UNITS_PER_FOOT : undefined,
  });
  const summary = foundationForAssistant(analysis.foundation, rendered.pageCount, analysis.picture);
  if (request.tool === 'read_pdf_plan') return { ok: true, result: summary };

  const f = analysis.foundation;
  if (!f.ok || !f.room || !f.scale.unitsPerPoint) {
    return { ok: false, reason: f.reason ?? 'the room or its scale was not found; give roomPoints and roomWidthFt' };
  }
  const names = await loadFurnitureNames(api);
  const underlay = args.underlay === false ? null : await renderPdfPage(request.bytes, rendered.page, UNDERLAY_EDGE);
  const furniture = args.furniture !== false;
  const built = await buildFoundation(api, f, {
    newPlan: args.intoOpenPlan !== true,
    name:
      (typeof args.name === 'string' && args.name.trim()) ||
      f.roomName ||
      request.name.replace(/\.pdf$/i, ''),
    room: true,
    underlay: !!underlay,
    dividers: true,
    tables: furniture,
    items: furniture,
    stages: furniture,
    screens: args.screens === true,
    chair: names.chair,
    roundName: names.roundName,
    tableName: names.tableName,
    underlayDataUrl: underlay?.dataUrl,
    underlayName: `${request.name} · page ${rendered.page}`,
  });
  if (!built.ok) return { ok: false, reason: built.reason };
  return { ok: true, result: { built: built.notes, plan: summary }, doc: built.doc, newPlan: built.newPlan };
}
