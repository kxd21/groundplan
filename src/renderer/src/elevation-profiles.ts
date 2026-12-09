/**
 * Line drawings of gear seen from the front or the side, for the Front and
 * Side elevation views.
 *
 * Each profile is drawn in its own frame: x runs along the elevation axis
 * from 0 to `span` (the item's plan width along that axis), y runs up from
 * the floor. Units are logical (tenths of an inch). Closed shapes are filled
 * with the sheet colour before they are stroked, so gear nearer the viewer
 * hides the lines of gear behind it, the way a CAD elevation reads.
 *
 * The aim is a drafting look, like a studio-desk elevation: chairs with legs
 * and backs, speakers with woofer and tweeter on a tripod, a desk with legs,
 * screens on their frames. Sizes are typical event-gear sizes when the item's
 * name does not give a height.
 */

import { UNITS_PER_INCH } from '../../format/units.js';
import { classify, type Category } from '../../inventory/classify.js';

const IN = UNITS_PER_INCH;
const FT = 12 * IN;

export type ProfileOp =
  /** Closed outline, filled with the sheet colour (or ink) before stroking. */
  | { k: 'shape'; pts: number[]; fill?: 'sheet' | 'ink' }
  /** Open polyline, stroked only. */
  | { k: 'line'; pts: number[]; thin?: boolean }
  | { k: 'circle'; cx: number; cy: number; r: number; fill?: 'sheet' | 'ink'; thin?: boolean };

export interface Profile {
  category: Category | 'generic';
  ops: ProfileOp[];
  /** Bounds of every op, in the profile's own frame. */
  minX: number;
  maxX: number;
  height: number;
}

export interface ProfileInput {
  name: string;
  /** Plan size along the elevation axis. */
  span: number;
  /** Plan size across the elevation axis (the depth seen edge-on). */
  across: number;
  facing: 'front' | 'side';
  /** Height for flown gear (truss) when nothing else says. */
  trimHeight?: number;
}

/** Third figure of "Stage 24' x 12' x 24\"", in logical units. */
export function nameHeight(name: string): number | null {
  const match = name.match(
    /\d+(?:\.\d+)?\s*(?:['’]|ft|["”]|in)?\s*[xX×]\s*\d+(?:\.\d+)?\s*(?:['’]|ft|["”]|in)?\s*[xX×]\s*(\d+(?:\.\d+)?)\s*(['’]|ft|feet|["”]|in)?/,
  );
  if (match) {
    const n = Number(match[1]);
    if (n > 0) {
      const unit = match[2];
      return unit === '"' || unit === '”' || unit === 'in' ? n * IN : n * FT;
    }
  }
  // "10' tall", "8ft H", "16' high"
  const tall = name.match(/(\d+(?:\.\d+)?)\s*(['’]|ft|["”]|in)\s*(?:tall|high|h)\b/i);
  if (tall) {
    const n = Number(tall[1]);
    const unit = tall[2];
    if (n > 0) return unit === '"' || unit === '”' || unit === 'in' ? n * IN : n * FT;
  }
  return null;
}

const rect = (x0: number, y0: number, x1: number, y1: number, fill?: 'sheet' | 'ink'): ProfileOp => ({
  k: 'shape',
  pts: [x0, y0, x1, y0, x1, y1, x0, y1],
  fill,
});
const line = (...pts: number[]): ProfileOp => ({ k: 'line', pts });
const thin = (...pts: number[]): ProfileOp => ({ k: 'line', pts, thin: true });
const circle = (cx: number, cy: number, r: number, fill?: 'sheet' | 'ink'): ProfileOp => ({ k: 'circle', cx, cy, r, fill });

/** A tripod stand: centre pole to `top`, three legs splayed `spread` wide. */
function tripod(cx: number, top: number, spread: number, facing: 'front' | 'side'): ProfileOp[] {
  const foot = 30 * IN;
  const half = spread / 2;
  const ops: ProfileOp[] = [
    rect(cx - 0.75 * IN, foot, cx + 0.75 * IN, top, 'sheet'),
    line(cx, foot, cx - half, 0),
    line(cx, foot, cx + half, 0),
    // Collar where the legs meet the pole.
    rect(cx - 1.5 * IN, foot - 2 * IN, cx + 1.5 * IN, foot + 2 * IN, 'sheet'),
  ];
  // The third leg points at the viewer in front, sideways in side view.
  if (facing === 'front') ops.push(line(cx, foot, cx, 0));
  else ops.push(line(cx, foot, cx + half * 0.5, 0));
  // Leg braces.
  ops.push(thin(cx - half * 0.55, foot * 0.45, cx, foot * 0.75, cx + half * 0.55, foot * 0.45));
  return ops;
}

/** A folding table: top at 30″ with legs inset at each end. */
function table(x0: number, x1: number, topY = 30 * IN, round = false): ProfileOp[] {
  const t = 1.5 * IN;
  const ops: ProfileOp[] = [rect(x0, topY - t, x1, topY, 'sheet')];
  if (round) {
    const mid = (x0 + x1) / 2;
    ops.push(rect(mid - 1.5 * IN, 2 * IN, mid + 1.5 * IN, topY - t, 'sheet'));
    ops.push(rect(mid - Math.min(12 * IN, (x1 - x0) * 0.3), 0, mid + Math.min(12 * IN, (x1 - x0) * 0.3), 2 * IN, 'sheet'));
    // Apron under the top.
    ops.push(thin(x0 + 2 * IN, topY - t - 2 * IN, x1 - 2 * IN, topY - t - 2 * IN));
  } else {
    const inset = Math.min(4 * IN, (x1 - x0) * 0.1);
    for (const lx of [x0 + inset, x1 - inset - 1.25 * IN]) {
      ops.push(rect(lx, 0, lx + 1.25 * IN, topY - t, 'sheet'));
    }
    // Folding-leg brace.
    ops.push(thin(x0 + inset + 1.25 * IN, topY - t - 6 * IN, x0 + (x1 - x0) * 0.3, topY - t));
    ops.push(thin(x1 - inset - 1.25 * IN, topY - t - 6 * IN, x1 - (x1 - x0) * 0.3, topY - t));
  }
  return ops;
}

function chair(span: number, facing: 'front' | 'side'): ProfileOp[] {
  const seat = 18 * IN;
  const back = 33 * IN;
  const s = Math.max(span, 14 * IN);
  const x0 = (span - s) / 2;
  const x1 = x0 + s;
  if (facing === 'front') {
    return [
      rect(x0 + 0.5 * IN, seat, x1 - 0.5 * IN, back, 'sheet'), // back, behind the seat
      thin(x0 + 2 * IN, back - 3 * IN, x1 - 2 * IN, back - 3 * IN),
      rect(x0 + 1 * IN, 0, x0 + 2 * IN, seat, 'sheet'),
      rect(x1 - 2 * IN, 0, x1 - 1 * IN, seat, 'sheet'),
      rect(x0, seat - 2 * IN, x1, seat, 'sheet'), // seat edge
      thin(x0 + 2 * IN, 7 * IN, x1 - 2 * IN, 7 * IN), // stretcher
    ];
  }
  // Side: seat front at x0, back at x1 with a slight rake.
  return [
    line(x0 + 1 * IN, 0, x0 + 1.5 * IN, seat - 2 * IN),
    line(x1 - 1.5 * IN, 0, x1 - 1.5 * IN, seat - 2 * IN),
    rect(x0, seat - 2 * IN, x1 - 1 * IN, seat, 'sheet'),
    { k: 'shape', pts: [x1 - 2.5 * IN, seat, x1 - 1 * IN, seat, x1 + 0.5 * IN, back, x1 - 1 * IN, back], fill: 'sheet' },
    thin(x0 + 1.25 * IN, 7 * IN, x1 - 1.5 * IN, 7 * IN),
  ];
}

function person(span: number, facing: 'front' | 'side'): ProfileOp[] {
  const cx = span / 2;
  const h = 69 * IN; // 5'9"
  const headR = 4.5 * IN;
  if (facing === 'front') {
    return [
      {
        k: 'shape',
        fill: 'sheet',
        pts: [
          cx - 3 * IN, 0, cx - 7 * IN, 0, cx - 6.5 * IN, 34 * IN, cx - 9 * IN, 36 * IN,
          cx - 10.5 * IN, 56 * IN, cx - 8 * IN, 58 * IN, cx - 3 * IN, 59.5 * IN,
          cx + 3 * IN, 59.5 * IN, cx + 8 * IN, 58 * IN, cx + 10.5 * IN, 56 * IN,
          cx + 9 * IN, 36 * IN, cx + 6.5 * IN, 34 * IN, cx + 7 * IN, 0, cx + 3 * IN, 0,
          cx + 0.5 * IN, 32 * IN, cx - 0.5 * IN, 32 * IN,
        ],
      },
      circle(cx, h - headR, headR, 'sheet'),
      thin(cx - 9 * IN, 36 * IN, cx - 8 * IN, 52 * IN),
      thin(cx + 9 * IN, 36 * IN, cx + 8 * IN, 52 * IN),
    ];
  }
  return [
    {
      k: 'shape',
      fill: 'sheet',
      pts: [
        cx - 2 * IN, 0, cx + 6 * IN, 0, cx + 5 * IN, 2 * IN, cx + 2 * IN, 3 * IN, cx + 3 * IN, 32 * IN,
        cx + 5 * IN, 40 * IN, cx + 5.5 * IN, 52 * IN, cx + 3 * IN, 59.5 * IN, cx - 3 * IN, 59.5 * IN,
        cx - 5 * IN, 50 * IN, cx - 4.5 * IN, 34 * IN, cx - 3.5 * IN, 32 * IN, cx - 3 * IN, 3 * IN,
      ],
    },
    circle(cx + 0.5 * IN, h - headR, headR, 'sheet'),
    thin(cx, 56 * IN, cx + 1 * IN, 36 * IN, cx + 3 * IN, 34 * IN),
  ];
}

function speakerBox(x0: number, x1: number, y0: number, y1: number, facing: 'front' | 'side', sub = false): ProfileOp[] {
  const w = x1 - x0;
  const h = y1 - y0;
  if (facing === 'side') {
    // Trapezoid cabinet, narrower at the back.
    return [
      { k: 'shape', fill: 'sheet', pts: [x0, y0, x1, y0 + h * (sub ? 0 : 0.08), x1, y1 - h * (sub ? 0 : 0.08), x0, y1] },
      thin(x0 + 1 * IN, y0, x0 + 1 * IN, y1),
      ...(sub ? [] : [rect(x1, y0 + h * 0.75, x1 + 1.5 * IN, y0 + h * 0.85, 'sheet')]), // handle
    ];
  }
  const ops: ProfileOp[] = [
    rect(x0, y0, x1, y1, 'sheet'),
    rect(x0 + 0.75 * IN, y0 + 0.75 * IN, x1 - 0.75 * IN, y1 - 0.75 * IN), // grille edge
  ];
  if (sub) {
    const r = Math.min(w, h) * 0.38;
    ops.push(circle(x0 + w / 2, y0 + h / 2, r, 'sheet'), { k: 'circle', cx: x0 + w / 2, cy: y0 + h / 2, r: r * 0.7, thin: true }, circle(x0 + w / 2, y0 + h / 2, r * 0.22));
    // Port slots.
    ops.push(thin(x0 + 2 * IN, y0 + 2.5 * IN, x0 + w * 0.3, y0 + 2.5 * IN), thin(x1 - w * 0.3, y0 + 2.5 * IN, x1 - 2 * IN, y0 + 2.5 * IN));
    return ops;
  }
  const r = Math.min(w * 0.4, h * 0.3);
  const wy = y0 + h * 0.36;
  ops.push(circle(x0 + w / 2, wy, r, 'sheet'), { k: 'circle', cx: x0 + w / 2, cy: wy, r: r * 0.72, thin: true }, circle(x0 + w / 2, wy, r * 0.25));
  // Horn / tweeter.
  const hw = w * 0.32;
  const hy = y0 + h * 0.78;
  ops.push(
    { k: 'shape', fill: 'sheet', pts: [x0 + w / 2 - hw, hy - h * 0.09, x0 + w / 2 + hw, hy - h * 0.09, x0 + w / 2 + hw, hy + h * 0.09, x0 + w / 2 - hw, hy + h * 0.09] },
    circle(x0 + w / 2, hy, Math.min(hw, h * 0.09) * 0.45),
  );
  return ops;
}

function screenSurface(x0: number, x1: number, bottom: number, aspect: number): { ops: ProfileOp[]; top: number } {
  const w = x1 - x0;
  const h = w / aspect;
  const border = Math.max(2 * IN, w * 0.025);
  return {
    top: bottom + h,
    ops: [
      rect(x0, bottom, x1, bottom + h, 'sheet'),
      rect(x0 + border, bottom + border, x1 - border, bottom + h - border),
    ],
  };
}

function aspectFor(name: string): number {
  if (/4\s*[:x×]\s*3/.test(name)) return 4 / 3;
  if (/16\s*[:x×]\s*10/.test(name)) return 16 / 10;
  return 16 / 9;
}

/**
 * What to draw for a name. Plan shapes carry Room Viewer's own names, which
 * the inventory classifier leaves undrawn ("Standard 18\"x18\"" is a chair,
 * "Stage 24' x 12' x 24\"" a riser), so those get a second look here.
 */
export function elevationCategory(name: string): Category {
  const { category } = classify(name);
  if (category !== 'not-drawn') return category;
  if (/\bstandard\s+18|\bchairs?\b|\bstool\b|\bbanquet chair|\bchiavari/i.test(name)) return 'chair';
  if (/\bstage\b|\briser\b|\bdeck\b|\bplatform\b/i.test(name)) return 'riser';
  if (/projector|\bbarco\b|\bchristie\b|\bpanasonic pt|\bepson\b|\blumens?\b/i.test(name)) return 'projector';
  if (/\bscreen\b|fast.?fold/i.test(name)) return 'screen';
  if (/\b(monitor|tv|display|lcd|led wall)\b/i.test(name)) return 'flat-panel';
  if (/\bsub(woofer)?\b/i.test(name)) return 'subwoofer';
  if (/\bspeaker\b|\bpa\b|\bevox\b|\brcf\b|\bjbl\b|\bqsc\b|\bk1[02]\b|line array|\bwedge\b/i.test(name)) return 'speaker';
  if (/\bcamera\b|camcorder|\bptz\b/i.test(name)) return 'camera';
  if (/\btable\b|\bbuffet\b|\bbar\b/i.test(name)) return 'table-rect';
  return category;
}

/** Column-array PA (RCF EVOX and the like): a sub with a slim column on a spacer pole. */
export const COLUMN_SPEAKER = /\bevox\b|\bcolumn\s*(array|speaker|pa)\b|\bl1\b|\bmaui\b|\bcbt\b|\bstick\s*speaker/i;

/**
 * Sizes of a column-array PA, in plan units (tenths of an inch), from its plan
 * footprint (the sub). Defaults follow an EVOX 12: about 7′ to the top of a
 * 38″ column, sub 26″ tall.
 */
export function columnSpeakerSize(span: number, across: number, given?: number | null): { subH: number; colW: number; colBottom: number; colTop: number } {
  const big = Math.max(span, across);
  const subH = Math.min(Math.max(big * 1.35, 18 * IN), 28 * IN);
  const colW = Math.min(Math.max(Math.min(span, across) * 0.28, 3.5 * IN), 5 * IN);
  const colTop = given ?? 83 * IN;
  const colBottom = Math.max(subH + 10 * IN, colTop - 38 * IN);
  return { subH, colW, colBottom, colTop };
}

/** Line-array PA (L-Acoustics Kiva, K2, Kara, VTX…): a curved hang of flat boxes. */
export const LINE_ARRAY = /\bkiva\b|\bkara\b|\bk[123]\b|\bvtx\b|\bleopard\b|\bhdl\b|line\s*array/i;

/**
 * A line-array hang, in plan units, from its plan footprint (one box) and the
 * name. Box count from "x 8", "(8)" or "8 box"; else 6. Flown with the rigging
 * frame at trim unless the name says it is ground-stacked. Each box splays a
 * little more than the one above, so the hang curves into a J.
 */
export function lineArrayHang(span: number, across: number, name: string, trim: number): { boxes: number; boxH: number; boxD: number; top: number; splay: number[]; stacked: boolean } {
  const m = /(?:\bx\s*|\(|\b)(\d{1,2})\s*(?:\)|\s*(?:box|boxes|cab|cabs|elements?|deep)\b)/i.exec(name) ?? /\bx\s*(\d{1,2})\b/i.exec(name);
  const boxes = m ? Math.min(Math.max(Number(m[1]), 1), 24) : 6;
  const boxD = Math.min(span, across);
  const boxH = Math.max(Math.max(span, across) * 0.42, 8 * IN);
  const stacked = /\bstack(ed)?\b|\bground\b|\bon\s*sub/i.test(name);
  const top = stacked ? 30 * IN + boxes * boxH : Math.max(trim, boxes * boxH + 8 * FT);
  const splay = Array.from({ length: boxes }, (_, i) => Math.min(1 + i * 1.2, 10));
  return { boxes, boxH, boxD, top, splay, stacked };
}

/** Wide and tall line-art of one item. */
export function elevationProfile(input: ProfileInput): Profile {
  const { name, facing } = input;
  const span = Math.max(input.span, 1 * IN);
  const across = Math.max(input.across, 1 * IN);
  const category = elevationCategory(name);
  const given = nameHeight(name);
  const ops: ProfileOp[] = [];
  const mid = span / 2;
  let cat: Profile['category'] = category;

  switch (category) {
    case 'chair':
      ops.push(...chair(span, facing));
      break;
    case 'person':
      ops.push(...person(span, facing));
      break;
    case 'table-rect':
    case 'desk':
      ops.push(...table(0, span, given && given < 50 * IN ? given : 30 * IN));
      break;
    case 'table-round': {
      const isCocktail = /cocktail|hi(gh)?[- ]?top|highboy/i.test(name);
      ops.push(...table(0, span, isCocktail ? 42 * IN : 30 * IN, true));
      break;
    }
    case 'riser': {
      const h = given ?? 24 * IN;
      ops.push(rect(0, 0, span, h, 'sheet'));
      ops.push(line(0, h - 0.75 * IN, span, h - 0.75 * IN)); // deck top
      ops.push(thin(0, h - 4 * IN, span, h - 4 * IN)); // skirt clip line
      // Skirt pleats.
      for (let x = 6 * IN; x < span - 2 * IN; x += 6 * IN) ops.push(thin(x, 1 * IN, x, h - 4 * IN));
      break;
    }
    case 'stairs': {
      const h = given ?? 24 * IN;
      const steps = Math.max(1, Math.round(h / (7.5 * IN)));
      const rise = h / steps;
      if (facing === 'side') {
        const run = span / steps;
        const pts: number[] = [0, 0];
        for (let i = 0; i < steps; i++) pts.push(i * run, (i + 1) * rise, (i + 1) * run, (i + 1) * rise);
        pts.push(span, 0);
        ops.push({ k: 'shape', fill: 'sheet', pts });
      } else {
        ops.push(rect(0, 0, span, h, 'sheet'));
        for (let i = 1; i < steps; i++) ops.push(line(0, i * rise, span, i * rise));
        ops.push(line(0, 36 * IN + h, 0, h), line(span, 36 * IN + h, span, h)); // handrail posts
        ops.push(line(0, 36 * IN + h, span, 36 * IN + h));
      }
      break;
    }
    case 'podium': {
      const h = 46 * IN;
      if (facing === 'front') {
        const t = span * 0.08;
        ops.push({ k: 'shape', fill: 'sheet', pts: [t, 0, span - t, 0, span, h - 3 * IN, 0, h - 3 * IN] });
        ops.push(rect(-1 * IN, h - 3 * IN, span + 1 * IN, h, 'sheet'));
        ops.push({ k: 'shape', pts: [t + 3 * IN, 4 * IN, span - t - 3 * IN, 4 * IN, span - t * 0.4 - 3 * IN, h - 8 * IN, t * 0.4 + 3 * IN, h - 8 * IN] });
        // Gooseneck mic.
        ops.push(thin(mid, h, mid + 2 * IN, h + 10 * IN, mid + 5 * IN, h + 14 * IN), circle(mid + 5.5 * IN, h + 14.5 * IN, 1 * IN));
      } else {
        ops.push({ k: 'shape', fill: 'sheet', pts: [0, 0, span, 0, span, h, 0, h - 5 * IN] });
        ops.push(thin(2 * IN, 3 * IN, span - 2 * IN, 3 * IN));
        ops.push(line(-0.5 * IN, h - 5.5 * IN, 2 * IN, h - 5.2 * IN)); // pencil ledge
      }
      break;
    }
    case 'screen': {
      const aspect = aspectFor(name);
      if (facing === 'front') {
        const bottom = 48 * IN;
        const legW = Math.max(1.5 * IN, span * 0.015);
        const surf = screenSurface(legW, span - legW, bottom, aspect);
        ops.push(rect(0, 0, legW, surf.top + 2 * IN, 'sheet'), rect(span - legW, 0, span, surf.top + 2 * IN, 'sheet'));
        ops.push(line(0, surf.top + 2 * IN, span, surf.top + 2 * IN));
        ops.push(...surf.ops);
        // Feet.
        ops.push(rect(-6 * IN, 0, legW + 6 * IN, 1.5 * IN, 'sheet'), rect(span - legW - 6 * IN, 0, span + 6 * IN, 1.5 * IN, 'sheet'));
      } else {
        // Edge-on: the leg, with a rear brace and a foot.
        const top = 48 * IN + input.across / aspect;
        const leg = mid;
        ops.push(rect(leg - 0.75 * IN, 0, leg + 0.75 * IN, top, 'sheet'));
        ops.push(rect(leg - 1.5 * IN, 48 * IN, leg + 0.75 * IN, top - 1 * IN, 'sheet')); // surface edge
        ops.push(line(leg, top * 0.7, leg + Math.max(span * 0.45, 36 * IN), 0));
        ops.push(rect(leg - 12 * IN, 0, leg + 12 * IN, 1.5 * IN, 'sheet'));
      }
      break;
    }
    case 'flat-panel': {
      const bottom = 48 * IN;
      if (facing === 'front') {
        const h = span / (16 / 9);
        ops.push(rect(mid - 1.5 * IN, 0, mid + 1.5 * IN, bottom + h * 0.6, 'sheet')); // pole
        ops.push(rect(mid - Math.max(15 * IN, span * 0.3), 0, mid + Math.max(15 * IN, span * 0.3), 2 * IN, 'sheet')); // base
        ops.push(rect(0, bottom, span, bottom + h, 'sheet'));
        ops.push(rect(0.6 * IN, bottom + 0.6 * IN, span - 0.6 * IN, bottom + h - 0.6 * IN));
        ops.push(circle(mid, bottom + 1 * IN, 0.25 * IN)); // power LED
      } else {
        const h = across / (16 / 9);
        ops.push(rect(mid - 1.5 * IN, 0, mid + 1.5 * IN, bottom + h * 0.6, 'sheet'));
        ops.push(rect(mid - Math.max(14 * IN, span * 0.45), 0, mid + Math.max(14 * IN, span * 0.45), 2 * IN, 'sheet'));
        ops.push({ k: 'shape', fill: 'sheet', pts: [mid - 4 * IN, bottom, mid - 1.5 * IN, bottom, mid - 1.5 * IN, bottom + h, mid - 4 * IN, bottom + h] });
        ops.push(rect(mid - 1.5 * IN, bottom + h * 0.4, mid + 1.5 * IN, bottom + h * 0.6, 'sheet')); // mount plate
      }
      break;
    }
    case 'speaker': {
      if (LINE_ARRAY.test(name)) {
        const a = lineArrayHang(span, across, name, input.trimHeight ?? 16 * FT);
        let y = a.top;
        if (!a.stacked) ops.push(thin(mid, Math.min(a.top + 3 * FT, (input.trimHeight ?? a.top) + 3 * FT), mid, a.top)); // motor chain
        if (a.stacked) ops.push(...speakerBox(0, span, 0, 30 * IN, facing, true));
        if (facing === 'front') {
          ops.push(rect(mid - span / 2 - 1 * IN, y, mid + span / 2 + 1 * IN, y + 2 * IN, 'sheet')); // rigging frame
          for (let i = 0; i < a.boxes; i++) {
            ops.push(rect(0, y - a.boxH, span, y, 'sheet'), rect(0.75 * IN, y - a.boxH + 0.75 * IN, span - 0.75 * IN, y - 0.75 * IN));
            y -= a.boxH;
          }
        } else {
          // Side: each box turned down a little more, the stack curling back.
          let x = mid;
          let angle = 0;
          ops.push(rect(x - a.boxD / 2 - 1 * IN, y, x + a.boxD / 2 + 1 * IN, y + 2 * IN, 'sheet'));
          for (let i = 0; i < a.boxes; i++) {
            angle += (a.splay[i]! * Math.PI) / 180;
            const c = Math.cos(angle);
            const sn = Math.sin(angle);
            const hx = a.boxD / 2;
            const pts = [
              [x - hx, y],
              [x + hx * 0.85, y],
              [x + hx * 0.85 + a.boxH * sn, y - a.boxH * c],
              [x - hx + a.boxH * sn, y - a.boxH * c],
            ];
            ops.push({ k: 'shape', fill: 'sheet', pts: pts.flat() });
            x += a.boxH * sn;
            y -= a.boxH * c;
          }
        }
        break;
      }
      if (COLUMN_SPEAKER.test(name)) {
        const c = columnSpeakerSize(span, across, given);
        ops.push(...speakerBox(0, span, 0, c.subH, facing, true));
        ops.push(rect(mid - 0.75 * IN, c.subH, mid + 0.75 * IN, c.colBottom, 'sheet')); // spacer pole
        const cw = facing === 'front' ? c.colW : c.colW * 1.2;
        ops.push(rect(mid - cw / 2, c.colBottom, mid + cw / 2, c.colTop, 'sheet'));
        for (let y = c.colBottom + 2 * IN; y < c.colTop - 1 * IN; y += 3 * IN) ops.push(thin(mid - cw / 2 + 0.5 * IN, y, mid + cw / 2 - 0.5 * IN, y));
        break;
      }
      const w = Math.min(span, 24 * IN);
      const h = given ?? Math.max(w * 1.6, 20 * IN);
      const bottom = 60 * IN - h * 0.3;
      ops.push(...tripod(mid, bottom + 1 * IN, 44 * IN, facing));
      ops.push(...speakerBox(mid - w / 2, mid + w / 2, bottom, bottom + h, facing));
      break;
    }
    case 'subwoofer': {
      const h = given ?? Math.min(Math.max(span * 0.85, 20 * IN), 34 * IN);
      ops.push(...speakerBox(0, span, 1.5 * IN, h + 1.5 * IN, facing, true));
      // Casters / feet.
      ops.push(rect(2 * IN, 0, 5 * IN, 1.5 * IN, 'sheet'), rect(span - 5 * IN, 0, span - 2 * IN, 1.5 * IN, 'sheet'));
      break;
    }
    case 'projector': {
      // On a projection cart / table.
      const cart = 36 * IN;
      const body = Math.min(Math.max(span * 0.22, 7 * IN), 14 * IN);
      ops.push(...table(-2 * IN, span + 2 * IN, cart));
      ops.push(rect(0, cart, span, cart + body, 'sheet'));
      if (facing === 'front') {
        const lx = span * 0.25;
        const r = body * 0.36;
        ops.push(circle(lx, cart + body / 2, r, 'sheet'), circle(lx, cart + body / 2, r * 0.65), circle(lx, cart + body / 2, r * 0.3));
        for (let i = 0; i < 5; i++) {
          const x = span * 0.55 + i * span * 0.07;
          ops.push(thin(x, cart + body * 0.25, x, cart + body * 0.75));
        }
      } else {
        ops.push(rect(-4 * IN, cart + body * 0.2, 0, cart + body * 0.8, 'sheet')); // lens barrel
        ops.push(thin(span * 0.2, cart + body * 0.85, span * 0.8, cart + body * 0.85));
      }
      break;
    }
    case 'mixer':
    case 'lighting-console': {
      const desk = 30 * IN;
      const pad = 6 * IN;
      ops.push(...table(-pad, span + pad, desk));
      if (facing === 'front') {
        const h = 7 * IN;
        ops.push(rect(0, desk, span, desk + h, 'sheet'));
        // Fader caps along the front edge, screen at the back.
        const n = Math.max(4, Math.round(span / (1.6 * IN)));
        for (let i = 0; i < n; i++) {
          const x = (i + 0.5) * (span / n);
          ops.push(thin(x, desk + 1 * IN, x, desk + 3 * IN));
        }
        ops.push(rect(span * 0.3, desk + h, span * 0.7, desk + h + 10 * IN, 'sheet'));
        ops.push(rect(span * 0.32, desk + h + 1 * IN, span * 0.68, desk + h + 9 * IN));
      } else {
        // Sloped work surface: low at the operator's side.
        ops.push({ k: 'shape', fill: 'sheet', pts: [0, desk, span, desk, span, desk + 9 * IN, span * 0.4, desk + 6 * IN, 0, desk + 3 * IN] });
        ops.push(thin(1 * IN, desk + 3.5 * IN, span * 0.4, desk + 6.5 * IN));
        ops.push({ k: 'shape', fill: 'sheet', pts: [span * 0.55, desk + 7 * IN, span * 0.7, desk + 7 * IN, span * 0.78, desk + 18 * IN, span * 0.68, desk + 18 * IN] });
      }
      break;
    }
    case 'camera': {
      const top = 54 * IN;
      ops.push(...tripod(mid, top, 40 * IN, facing));
      ops.push(rect(mid - 3 * IN, top, mid + 3 * IN, top + 3 * IN, 'sheet')); // head
      if (facing === 'front') {
        ops.push(rect(mid - 4 * IN, top + 3 * IN, mid + 4 * IN, top + 11 * IN, 'sheet'));
        ops.push(circle(mid, top + 7 * IN, 2.8 * IN, 'sheet'), circle(mid, top + 7 * IN, 1.6 * IN));
      } else {
        ops.push(rect(mid - 7 * IN, top + 3 * IN, mid + 6 * IN, top + 11 * IN, 'sheet'));
        ops.push(rect(mid - 12 * IN, top + 4.5 * IN, mid - 7 * IN, top + 9.5 * IN, 'sheet')); // lens
        ops.push(rect(mid + 2 * IN, top + 11 * IN, mid + 6 * IN, top + 14 * IN, 'sheet')); // viewfinder
        ops.push(line(mid + 3 * IN, top + 1.5 * IN, mid + 18 * IN, top - 6 * IN)); // pan bar
      }
      break;
    }
    case 'moving-light': {
      const base = 7 * IN;
      const w = Math.min(span, 20 * IN);
      const x0 = mid - w / 2;
      ops.push(rect(x0, 0, x0 + w, base, 'sheet'));
      ops.push(thin(x0 + 2 * IN, base * 0.5, x0 + w - 2 * IN, base * 0.5));
      ops.push(rect(x0 + 1 * IN, base, x0 + 3 * IN, base + 17 * IN, 'sheet'), rect(x0 + w - 3 * IN, base, x0 + w - 1 * IN, base + 17 * IN, 'sheet'));
      const cy = base + 12 * IN;
      const r = w * 0.32;
      if (facing === 'front') {
        ops.push(circle(mid, cy, r, 'sheet'), circle(mid, cy, r * 0.75), circle(mid, cy, r * 0.25));
      } else {
        ops.push({ k: 'shape', fill: 'sheet', pts: [mid - r * 1.3, cy - r, mid + r * 1.1, cy - r * 0.8, mid + r * 1.1, cy + r * 0.8, mid - r * 1.3, cy + r] });
        ops.push(thin(mid - r * 1.3 + 2 * IN, cy - r, mid - r * 1.3 + 2 * IN, cy + r));
      }
      break;
    }
    case 'par-light': {
      // Floor uplight.
      const w = Math.min(span, 12 * IN);
      const x0 = mid - w / 2;
      ops.push(rect(x0 - 1 * IN, 0, x0 + w + 1 * IN, 1 * IN, 'sheet'));
      ops.push(line(x0, 1 * IN, x0, 6 * IN), line(x0 + w, 1 * IN, x0 + w, 6 * IN));
      if (facing === 'front') {
        ops.push(rect(x0 + 1 * IN, 2 * IN, x0 + w - 1 * IN, 11 * IN, 'sheet'));
        ops.push(thin(x0 + 2 * IN, 9 * IN, x0 + w - 2 * IN, 9 * IN));
      } else {
        ops.push({ k: 'shape', fill: 'sheet', pts: [x0 + 1 * IN, 3 * IN, x0 + w - 2 * IN, 1.5 * IN, x0 + w, 10 * IN, x0 + 3 * IN, 11.5 * IN] });
      }
      ops.push(circle(x0, 5 * IN, 0.8 * IN), circle(x0 + w, 5 * IN, 0.8 * IN));
      break;
    }
    case 'ellipsoidal': {
      const top = 72 * IN;
      ops.push(...tripod(mid, top, 40 * IN, facing));
      if (facing === 'front') {
        ops.push(circle(mid, top + 6 * IN, 4 * IN, 'sheet'), circle(mid, top + 6 * IN, 2.5 * IN));
        ops.push(line(mid - 5 * IN, top, mid - 5 * IN, top + 7 * IN), line(mid + 5 * IN, top, mid + 5 * IN, top + 7 * IN), line(mid - 5 * IN, top, mid + 5 * IN, top));
      } else {
        ops.push(rect(mid - 9 * IN, top + 3 * IN, mid + 3 * IN, top + 9 * IN, 'sheet')); // barrel
        ops.push({ k: 'shape', fill: 'sheet', pts: [mid + 3 * IN, top + 1 * IN, mid + 10 * IN, top + 2 * IN, mid + 10 * IN, top + 10 * IN, mid + 3 * IN, top + 11 * IN] }); // lamp cap
        ops.push(line(mid, top, mid, top + 6 * IN));
      }
      break;
    }
    case 'light-batten': {
      ops.push(rect(0, 0, span, 1 * IN, 'sheet'), rect(0, 1 * IN, span, 5 * IN, 'sheet'));
      for (let x = 3 * IN; x < span - 1 * IN; x += 3 * IN) ops.push(circle(x, 3 * IN, 1 * IN));
      break;
    }
    case 'light-tree': {
      const h = given ?? 10 * FT;
      ops.push(rect(mid - 18 * IN, 0, mid + 18 * IN, 1.5 * IN, 'sheet'));
      ops.push(rect(mid - 1 * IN, 1.5 * IN, mid + 1 * IN, h, 'sheet'));
      for (const y of [h - 6 * IN, h - 30 * IN]) {
        ops.push(rect(mid - 18 * IN, y - 1 * IN, mid + 18 * IN, y, 'sheet'));
        for (const dx of [-12 * IN, 12 * IN]) ops.push(rect(mid + dx - 4 * IN, y - 9 * IN, mid + dx + 4 * IN, y - 2 * IN, 'sheet'), line(mid + dx, y - 2 * IN, mid + dx, y - 1 * IN));
      }
      break;
    }
    case 'truss':
    case 'truss-base': {
      const tower = /tower|tree|vertical|upright/i.test(name) || category === 'truss-base';
      const face = /20\.5|20\s*1\/2|f44|f54/i.test(name) ? 20.5 * IN : 12 * IN;
      if (tower) {
        const h = given ?? (category === 'truss-base' ? 1 * IN : 12 * FT);
        ops.push(rect(mid - 15 * IN, 0, mid + 15 * IN, 1 * IN, 'sheet'));
        if (h > 2 * IN) ops.push(...trussRun(mid - face / 2, 1 * IN, face, h - 1 * IN, true));
      } else {
        const y = input.trimHeight ?? 16 * FT;
        if (facing === 'front' || span > across) ops.push(...trussRun(0, y, span, face, false));
        else ops.push(rect(mid - face / 2, y, mid + face / 2, y + face, 'sheet'), thin(mid - face / 2, y, mid + face / 2, y + face), thin(mid - face / 2, y + face, mid + face / 2, y));
      }
      break;
    }
    case 'drape': {
      const h = given ?? 10 * FT;
      const foot = 18 * IN;
      if (facing === 'front' || span > across * 2) {
        ops.push(rect(-foot / 2, 0, foot / 2, 0.75 * IN, 'sheet'), rect(span - foot / 2, 0, span + foot / 2, 0.75 * IN, 'sheet'));
        ops.push({ k: 'shape', fill: 'sheet', pts: [1 * IN, 0.75 * IN, span - 1 * IN, 0.75 * IN, span - 1 * IN, h, 1 * IN, h] });
        // Folds.
        for (let x = 4 * IN; x < span - 3 * IN; x += 4 * IN) ops.push(thin(x, 1 * IN, x + (x % 8 === 0 ? 0.6 : -0.6) * IN, h - 1.5 * IN));
        ops.push(line(-0.75 * IN, 0.75 * IN, -0.75 * IN, h + 1 * IN), line(span + 0.75 * IN, 0.75 * IN, span + 0.75 * IN, h + 1 * IN));
        ops.push(rect(-1 * IN, h - 0.5 * IN, span + 1 * IN, h + 1 * IN, 'sheet')); // crossbar
      } else {
        ops.push(rect(mid - foot / 2, 0, mid + foot / 2, 0.75 * IN, 'sheet'));
        ops.push(rect(mid - 0.75 * IN, 0.75 * IN, mid + 0.75 * IN, h + 1 * IN, 'sheet'));
        ops.push(thin(mid + 1 * IN, 1 * IN, mid + 2 * IN, h * 0.5, mid + 1 * IN, h - 1 * IN));
      }
      break;
    }
    case 'drape-upright': {
      const h = given ?? 10 * FT;
      ops.push(rect(mid - 9 * IN, 0, mid + 9 * IN, 0.75 * IN, 'sheet'), rect(mid - 0.75 * IN, 0.75 * IN, mid + 0.75 * IN, h, 'sheet'));
      break;
    }
    case 'lift': {
      const base = 18 * IN;
      const deck = 60 * IN;
      ops.push(rect(0, 4 * IN, span, base, 'sheet'));
      for (const x of [6 * IN, span - 6 * IN]) ops.push(circle(x, 4 * IN, 4 * IN, 'sheet'));
      // Scissor stack.
      const levels = 3;
      const lh = (deck - base) / levels;
      for (let i = 0; i < levels; i++) {
        const y0 = base + i * lh;
        ops.push(line(span * 0.15, y0, span * 0.85, y0 + lh), line(span * 0.85, y0, span * 0.15, y0 + lh));
      }
      ops.push(rect(-2 * IN, deck, span + 2 * IN, deck + 3 * IN, 'sheet'));
      ops.push(line(0, deck + 3 * IN, 0, deck + 42 * IN, span, deck + 42 * IN, span, deck + 3 * IN));
      ops.push(thin(0, deck + 22 * IN, span, deck + 22 * IN));
      break;
    }
    case 'ladder': {
      const h = given ?? 8 * FT;
      ops.push(line(0, 0, mid - 2 * IN, h), line(span, 0, mid + 2 * IN, h));
      for (let y = 12 * IN; y < h - 6 * IN; y += 12 * IN) {
        const t = y / h;
        ops.push(line(t * (mid - 2 * IN), y, span - t * (span - mid - 2 * IN), y));
      }
      ops.push(rect(mid - 4 * IN, h, mid + 4 * IN, h + 2 * IN, 'sheet'));
      break;
    }
    case 'door':
      break;
    default: {
      cat = 'generic';
      const h = given ?? 36 * IN;
      ops.push(rect(0, 0, span, h, 'sheet'));
      ops.push(thin(0, 0, span, h), thin(0, h, span, 0));
      break;
    }
  }

  let minX = 0;
  let maxX = span;
  let height = 0;
  for (const op of ops) {
    if (op.k === 'circle') {
      minX = Math.min(minX, op.cx - op.r);
      maxX = Math.max(maxX, op.cx + op.r);
      height = Math.max(height, op.cy + op.r);
    } else {
      for (let i = 0; i + 1 < op.pts.length; i += 2) {
        minX = Math.min(minX, op.pts[i]!);
        maxX = Math.max(maxX, op.pts[i]!);
        height = Math.max(height, op.pts[i + 1]!);
      }
    }
  }
  return { category: cat, ops, minX, maxX, height };
}

/** Box truss seen from the side: two chords with zig-zag webbing. */
function trussRun(x: number, y: number, w: number, h: number, vertical: boolean): ProfileOp[] {
  const ops: ProfileOp[] = [];
  if (vertical) {
    ops.push(rect(x, y, x + w, y + h, 'sheet'));
    ops.push(line(x + 1 * IN, y, x + 1 * IN, y + h), line(x + w - 1 * IN, y, x + w - 1 * IN, y + h));
    const step = w;
    const pts: number[] = [];
    for (let yy = y, i = 0; yy <= y + h; yy += step, i++) pts.push(i % 2 ? x + w - 1 * IN : x + 1 * IN, Math.min(yy, y + h));
    ops.push(thin(...pts));
    return ops;
  }
  ops.push(rect(x, y, x + w, y + h, 'sheet'));
  ops.push(line(x, y + 1 * IN, x + w, y + 1 * IN), line(x, y + h - 1 * IN, x + w, y + h - 1 * IN));
  const step = h;
  const pts: number[] = [];
  for (let xx = x, i = 0; xx <= x + w; xx += step, i++) pts.push(Math.min(xx, x + w), i % 2 ? y + h - 1 * IN : y + 1 * IN);
  ops.push(thin(...pts));
  // Section joints every 10'.
  for (let xx = x + 10 * FT; xx < x + w - 1 * IN; xx += 10 * FT) ops.push(line(xx, y, xx, y + h));
  return ops;
}
