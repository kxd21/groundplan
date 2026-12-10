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
import { LINE_ARRAY, mountingOf } from '../../inventory/mounting.js';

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
  /** Carried on a material lift: drawn from its forks, without a stand. */
  mounted?: boolean;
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

/** Tech drape: the short drape (3–5 ft) that masks a tech or FOH table. */
export const TECH_DRAPE = /\btech(nical)?\s*drape\b|\bfoh\s*drape\b|\btech\s*(table\s*)?masking\b|\btable\s*masking\b/i;

/**
 * Height of a drape section from its name, in plan units. Drape is named
 * length by height ("10' x 8' Pipe and Drape"), so a two-part size gives the
 * height second. Tech drape defaults to 4′, other drape to 8′, and no drape
 * stands over 16′.
 */
export function drapeHeight(name: string): number {
  return Math.min(drapeHeightAsNamed(name), DRAPE_MAX);
}

/**
 * What a lighting tree is built from. A crank-up stand (a winch on a square
 * telescoping mast) unless the name says truss, or pipe on a base
 * (Schedule 40, boom).
 */
export type LightTreeStyle = 'crank' | 'truss' | 'pipe';
export function lightTreeStyle(name: string): LightTreeStyle {
  if (/\btruss\b/i.test(name)) return 'truss';
  if (/\bpipe\b|\bsched(ule)?\.?\s*40\b|\bsch\s*40\b|\bboom\b|\bbase\b/i.test(name)) return 'pipe';
  return 'crank';
}

/** Height of a lighting tree's top crossbar (plan units): the name's height, else 12′ (10′ for pipe). */
export function lightTreeTop(name: string): number {
  // A tree has one size worth naming: "Light Tree 16'" is its height.
  const lone = name.match(/(\d+(?:\.\d+)?)\s*(?:['’]|ft|feet)(?!\s*[xX×])/);
  const named = nameHeight(name) ?? (lone ? Number(lone[1]) * FT : null);
  if (named != null && named >= 5 * FT && named <= 25 * FT) return named;
  return lightTreeStyle(name) === 'pipe' ? 10 * FT : 12 * FT;
}

/** Drape stands at most 16′: uprights go no higher. */
export const DRAPE_MAX = 16 * FT;
/** A drape section is 10′ wide. */
export const DRAPE_SECTION = 10 * FT;

function drapeHeightAsNamed(name: string): number {
  const full = nameHeight(name);
  if (full != null) return full;
  const two = name.match(/\d+(?:\.\d+)?\s*(?:['’]|ft)?\s*[xX×]\s*(\d+(?:\.\d+)?)\s*(['’]|ft|feet|["”]|in)/);
  if (two) {
    const n = Number(two[1]);
    if (n > 0) return two[2] === '"' || two[2] === '”' || two[2] === 'in' ? n * IN : n * FT;
  }
  return TECH_DRAPE.test(name) ? 4 * FT : 8 * FT;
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
  // Speaker models the inventory calls plain speakers. Subs by model: EAW SB,
  // Meyer 650/700/500/600 HP/R2, EAW BH bass horns.
  if (SUB_MODEL.test(name)) return 'subwoofer';
  // A countdown timer for presenters, not a loudspeaker.
  if (/\btimer\b|\bclock\b/i.test(name)) return 'flat-panel';
  const { category } = classify(name);
  if (category !== 'not-drawn') return category;
  if (/\bstandard\s+18|\bchairs?\b|\bstool\b|\bbanquet chair|\bchiavari/i.test(name)) return 'chair';
  // "P&D 12'" (pipe and drape), as Scott's plans name it; RV text can carry "&amp;".
  if (/\bp\s*(&|&amp;|and|n)\s*d\b|\bpipe\s*(&|&amp;|and|n)\s*drape/i.test(name)) return 'drape';
  if (/\bstage\b|\briser\b|\bdeck\b|\bplatform\b/i.test(name)) return 'riser';
  // Scott's bare "4' x 4'" and "3' x 3'" (and "(P)") are stage decks (Prince, Dec 10).
  const deck = /^\s*(\d+(?:\.\d+)?)\s*['’]\s*x\s*(\d+(?:\.\d+)?)\s*['’]\s*(?:\(p\))?\s*$/i.exec(name);
  if (deck && Number(deck[1]) <= 8 && Number(deck[2]) <= 8) return 'riser';
  if (/projector|\bbarco\b|\bchristie\b|\bpanasonic pt|\bepson\b|\blumens?\b|\bdlp\b|\bsanyo\b|\beiki\b|\bplc-/i.test(name)) return 'projector';
  // Old Room Viewer lighting names.
  if (/cyberlight|\bvl\s?\d|\bmac\s?\d{3}/i.test(name)) return 'moving-light';
  if (/follow\s*-?spot|\bspot\s*light\b/i.test(name)) return 'ellipsoidal';
  if (/borde?r?\s*light/i.test(name)) return 'light-batten';
  if (/\btripod\s+\d/i.test(name)) return 'screen'; // tripod screen "Tripod 8'x8'"
  if (/\boval\b/i.test(name)) return 'table-round';
  if (/\bscreen\b|fast.?fold/i.test(name)) return 'screen';
  if (/\b(monitor|tv|display|lcd|led wall)\b/i.test(name)) return 'flat-panel';
  if (/\bsub(woofer)?\b/i.test(name)) return 'subwoofer';
  if (/\bspeaker\b|\bpa\b|\bevox\b|\brcf\b|\bjbl\b|\bqsc\b|\bk1[02]\b|line array|\bwedge\b/i.test(name)) return 'speaker';
  if (/\bcamera\b|camcorder|\bptz\b/i.test(name)) return 'camera';
  if (/\btable\b|\bbuffet\b|\bbar\b/i.test(name)) return 'table-rect';
  return category;
}

export const SUB_MODEL = /\bsb\s?-?\d{3,4}|\bbh\s?-?\d{3}|\b[5-7][05]0-?(r2|hp|p)\b|\b1100-?lfc\b|\bsub\s?-?\d{2,3}\b|\bsubwoofer\b/i;

/**
 * Large-format boxes (EAW KF850, Meyer MSL-4, big footprints) are stacked on
 * the floor or a sub, never on a tripod.
 */
export const GROUND_STACK = /\bkf\s?-?[789]\d{2}|\bmsl-?[456]\b|\bcqe?-?[12]\b|\bkf\s?-?\d{3}/i;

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

/**
 * Scissor and personnel lifts carry people. Everything else Room Viewer files
 * call a lift ("Genie Lift", Superlift, Sumner, material lift) is a material
 * lift: a winch mast on four outriggers that holds truss, speakers or gear.
 */
export const SCISSOR_LIFT = /\bscissor\b|\bgs[-\s]?\d{4}\b|\bpersonnel\s*lift|\baerial\s*(work\s*)?platform|\bawp\b|\bman\s*lift|\bboom\s*lift|\bcherry\s*picker/i;

/** How high a material lift's forks sit: from the name, else just under trim. */
export function materialLiftTop(name: string, trim: number): number {
  return nameHeight(name) ?? Math.max(trim - 12 * IN, 6 * FT);
}

/** Line-array PA (L-Acoustics Kiva, K2, Kara, VTX…): a curved hang of flat boxes. */
export { LINE_ARRAY } from '../../inventory/mounting.js';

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
  // Same rule the inventory uses to file it under Ground supported or Flown.
  const stacked = mountingOf({ name, category: 'speaker' }) === 'ground';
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

  if (/\bevox\b|column (array|speaker|system)|\bmaui\b|\bl1 pro\b/i.test(name)) {
    // Column PA: sub on the floor, spacer pole, slim column of small
    // drivers on top (RCF EVOX style).
    const subH = 23 * IN;
    const poleTop = 45 * IN;
    const colH = given && given > poleTop ? given - poleTop : 38 * IN;
    const sw = Math.min(span, 16 * IN);
    const s0 = mid - sw / 2;
    ops.push(rect(s0, 0.5 * IN, s0 + sw, subH, 'sheet'));
    ops.push(rect(s0 + 0.5 * IN, 0, s0 + 2 * IN, 0.5 * IN, 'sheet'), rect(s0 + sw - 2 * IN, 0, s0 + sw - 0.5 * IN, 0.5 * IN, 'sheet'));
    if (facing === 'front') {
      ops.push(rect(s0 + 1 * IN, 1.5 * IN, s0 + sw - 1 * IN, subH - 1 * IN));
      ops.push({ k: 'circle', cx: mid, cy: subH * 0.5, r: sw * 0.36, thin: true });
    } else {
      ops.push(thin(s0 + 1 * IN, 1.5 * IN, s0 + 1 * IN, subH - 1 * IN));
      ops.push(rect(s0 + sw * 0.4, subH * 0.6, s0 + sw * 0.6, subH * 0.75)); // hand-hold
    }
    ops.push(rect(mid - 0.75 * IN, subH, mid + 0.75 * IN, poleTop, 'sheet'));
    const cw = facing === 'front' ? 3.5 * IN : 5 * IN;
    ops.push(rect(mid - cw / 2, poleTop, mid + cw / 2, poleTop + colH, 'sheet'));
    if (facing === 'front') {
      const n = 8;
      for (let i = 0; i < n; i++) ops.push(circle(mid, poleTop + (colH * (i + 0.5)) / n, 1.2 * IN));
    } else {
      ops.push(thin(mid - cw / 2 + 0.6 * IN, poleTop + 1 * IN, mid - cw / 2 + 0.6 * IN, poleTop + colH - 1 * IN));
    }
    cat = 'speaker';
  } else if (/\bkiva\b|\bkara\b|\bk[123]\b|line ?array|\bla-?\d|\bleopard\b|\bvera\b/i.test(name)) {
    // Ground-stacked line array: bumper on the floor, a column of cabinets
    // splayed progressively (L-Acoustics Kiva style).
    const count = Number(name.match(/\bx\s*(\d{1,2})\b|\((\d{1,2})\)/i)?.slice(1).find(Boolean) ?? 6);
    const boxH = /\bk[12]\b/i.test(name) ? 14 * IN : 6.6 * IN;
    const bumper = 3 * IN;
    if (facing === 'front') {
      const w = Math.min(span, 21 * IN);
      const x0 = mid - w / 2;
      ops.push(rect(x0 - 1 * IN, 0, x0 + w + 1 * IN, bumper, 'sheet'));
      for (let i = 0; i < count; i++) {
        const y = bumper + i * boxH;
        ops.push(rect(x0, y, x0 + w, y + boxH, 'sheet'));
        ops.push(rect(x0 + 0.6 * IN, y + 0.6 * IN, x0 + w - 0.6 * IN, y + boxH - 0.6 * IN));
        const r = Math.min(boxH * 0.32, w * 0.14);
        ops.push({ k: 'circle', cx: x0 + w * 0.22, cy: y + boxH / 2, r, thin: true }, { k: 'circle', cx: x0 + w * 0.78, cy: y + boxH / 2, r, thin: true });
        ops.push(thin(mid - 0.6 * IN, y + 1 * IN, mid - 0.6 * IN, y + boxH - 1 * IN), thin(mid + 0.6 * IN, y + 1 * IN, mid + 0.6 * IN, y + boxH - 1 * IN));
      }
    } else {
      const d = Math.min(Math.max(span, 12 * IN), 24 * IN);
      const x0 = mid - d / 2;
      ops.push(rect(x0 - 1 * IN, 0, x0 + d + 1 * IN, bumper, 'sheet'));
      // Each cabinet hinges on the front rigging of the one below and tips
      // back a little more than the last.
      let hx = x0;
      let hy = bumper;
      let angle = 0;
      for (let i = 0; i < count; i++) {
        angle += i === 0 ? 0 : (0.5 + i * 0.6) * (Math.PI / 180);
        const c = Math.cos(angle);
        const sn = Math.sin(angle);
        // Trapezoid: full height at the grille, 70% at the back.
        const local = [0, 0, d, boxH * 0.15, d, boxH * 0.85, 0, boxH];
        const pts: number[] = [];
        for (let j = 0; j < local.length; j += 2) {
          const lx = local[j]!;
          const ly = local[j + 1]!;
          pts.push(hx + lx * c + ly * sn, hy - lx * sn + ly * c);
        }
        ops.push({ k: 'shape', fill: 'sheet', pts });
        ops.push(thin(pts[0]! + 0.8 * IN * c, pts[1]! - 0.8 * IN * sn, pts[6]! + 0.8 * IN * c, pts[7]! - 0.8 * IN * sn)); // grille
        hx = pts[6]!;
        hy = pts[7]!;
      }
    }
    cat = 'speaker';
  } else if (/\bmic(rophone)?\s*stands?\b|\bboom stand\b|\bboom\b.*\bmic\b/i.test(name)) {
    // Tripod mic stand with a boom arm and the mic clip at the end.
    const top = 42 * IN;
    const half = Math.min(Math.max(span, 20 * IN), 26 * IN) / 2;
    ops.push(line(mid, 0, mid, top), line(mid, 10 * IN, mid - half, 0), line(mid, 10 * IN, mid + half, 0));
    ops.push(rect(mid - 0.8 * IN, top - 3 * IN, mid + 0.8 * IN, top, 'sheet')); // clutch
    const bx = facing === 'front' ? 14 * IN : 18 * IN;
    ops.push(line(mid - bx * 0.35, top - 5 * IN, mid + bx, top + 14 * IN)); // boom with counterweight end
    ops.push(rect(mid - bx * 0.35 - 1 * IN, top - 6.5 * IN, mid - bx * 0.35 + 1 * IN, top - 3.5 * IN, 'sheet'));
    ops.push({ k: 'shape', fill: 'sheet', pts: [mid + bx, top + 14 * IN, mid + bx + 6 * IN, top + 11 * IN, mid + bx + 6.3 * IN, top + 12 * IN, mid + bx + 0.3 * IN, top + 15 * IN] });
    ops.push(circle(mid + bx + 6.6 * IN, top + 11.3 * IN, 1 * IN, 'sheet'));
    cat = 'generic';
  } else if (/\bstage ?box\b|\brio\s*\d|\brack\b|\bshock ?mount\b|\b\d{1,2}\s*u\b/i.test(name)) {
    // Rack case (stage box, amp rack): rotomolded shell with rack ears
    // and units on the front, side handles, sitting on the floor.
    const units = Number(name.match(/\b(\d{1,2})\s*u\b/i)?.[1] ?? 4);
    const inner = units * 1.75 * IN;
    const shell = 3 * IN;
    const h = inner + shell * 2;
    if (facing === 'front') {
      const w = Math.max(span, 23 * IN);
      const x0 = mid - w / 2;
      ops.push({ k: 'shape', fill: 'sheet', pts: [x0 + 2 * IN, 0, x0 + w - 2 * IN, 0, x0 + w, 2 * IN, x0 + w, h - 2 * IN, x0 + w - 2 * IN, h, x0 + 2 * IN, h, x0, h - 2 * IN, x0, 2 * IN] });
      const r0 = mid - 9.5 * IN;
      const r1 = mid + 9.5 * IN;
      ops.push(rect(r0, shell, r1, shell + inner));
      for (let i = 1; i < units; i++) ops.push(thin(r0, shell + i * 1.75 * IN, r1, shell + i * 1.75 * IN));
      for (let i = 0; i < units; i++) {
        const y = shell + (i + 0.5) * 1.75 * IN;
        ops.push(circle(r0 + 0.6 * IN, y, 0.2 * IN), circle(r1 - 0.6 * IN, y, 0.2 * IN));
        for (let k = 0; k < 8; k++) ops.push(circle(r0 + 3 * IN + k * 1.4 * IN, y, 0.35 * IN));
      }
      ops.push(thin(x0 + 0.6 * IN, h * 0.35, x0 + 0.6 * IN, h * 0.65), thin(x0 + w - 0.6 * IN, h * 0.35, x0 + w - 0.6 * IN, h * 0.65));
    } else {
      const d = Math.max(span, 18 * IN);
      const x0 = mid - d / 2;
      ops.push({ k: 'shape', fill: 'sheet', pts: [x0 + 2 * IN, 0, x0 + d - 2 * IN, 0, x0 + d, 2 * IN, x0 + d, h - 2 * IN, x0 + d - 2 * IN, h, x0 + 2 * IN, h, x0, h - 2 * IN, x0, 2 * IN] });
      ops.push(thin(x0 + 2.5 * IN, 1 * IN, x0 + 2.5 * IN, h - 1 * IN), thin(x0 + d - 2.5 * IN, 1 * IN, x0 + d - 2.5 * IN, h - 1 * IN)); // lid seams
      ops.push(rect(mid - 4 * IN, h * 0.45, mid + 4 * IN, h * 0.6)); // handle
    }
    cat = 'generic';
  } else if (/\b(lounge|club|arm)\s*chairs?\b|\barmchair|\bsofa\b|\bloveseat\b|\bcouch\b|\bsettee\b/i.test(name)) {
    // Upholstered lounge chair or sofa, as set on a talk-show stage: low
    // seat cushion, padded arms, a back cushion and short metal feet.
    const seat = 17 * IN;
    const arm = 25 * IN;
    const back = 32 * IN;
    const feet = 4 * IN;
    if (facing === 'front') {
      const a = Math.min(6 * IN, span * 0.18);
      ops.push(rect(a, feet, span - a, back, 'sheet')); // back
      ops.push(rect(a, feet, span - a, seat, 'sheet')); // seat base
      ops.push(thin(a + 1 * IN, seat - 4 * IN, span - a - 1 * IN, seat - 4 * IN)); // cushion seam
      const n = Math.max(1, Math.round((span - 2 * a) / (24 * IN)));
      for (let i = 1; i < n; i++) ops.push(thin(a + ((span - 2 * a) * i) / n, seat - 4 * IN, a + ((span - 2 * a) * i) / n, back - 2 * IN));
      ops.push(rect(0, feet, a, arm, 'sheet'), rect(span - a, feet, span, arm, 'sheet')); // arms
      ops.push(line(2 * IN, 0, 2 * IN, feet), line(span - 2 * IN, 0, span - 2 * IN, feet));
    } else {
      ops.push({ k: 'shape', fill: 'sheet', pts: [span * 0.78, feet, span, feet, span, back, span * 0.82, back] }); // back
      ops.push(rect(0, feet, span, arm, 'sheet')); // arm in profile
      ops.push(thin(1.5 * IN, seat, span * 0.8, seat)); // seat line behind the arm
      ops.push(line(2 * IN, 0, 2 * IN, feet), line(span - 2 * IN, 0, span - 2 * IN, feet));
    }
    cat = 'chair';
  } else if (/\b(bar|counter)\s*stools?\b|\bhigh[- ]?(top )?chairs?\b|\bstools?\b/i.test(name)) {
    // Bar stool: seat at 30in, low back, footrest ring, slender legs.
    const seat = 30 * IN;
    const s0 = Math.max(0, mid - 8 * IN);
    const s1 = Math.min(span, mid + 8 * IN);
    ops.push(rect(s0, seat - 2 * IN, s1, seat, 'sheet'));
    ops.push(line(s0 + 1 * IN, seat - 2 * IN, s0 - 1 * IN, 0), line(s1 - 1 * IN, seat - 2 * IN, s1 + 1 * IN, 0));
    ops.push(line(s0 - 0.2 * IN, 10 * IN, s1 + 0.2 * IN, 10 * IN)); // footrest
    if (!/backless/i.test(name)) ops.push(rect(facing === 'front' ? s0 + 1 * IN : s1 - 2 * IN, seat, facing === 'front' ? s1 - 1 * IN : s1 - 1 * IN, seat + 12 * IN, 'sheet'));
    cat = 'chair';
  } else if (/\bfloor stands?\b/i.test(name)) {
    // Low wooden stand: a ledge on the floor holding a flat panel in
    // landscape, leaning back ~30° toward the presenter, braced from behind.
    // Set in a row along the stage edge as confidence monitors.
    const ledge = 3 * IN;
    const tilt = (30 * Math.PI) / 180;
    if (facing === 'front') {
      const m = Math.max(span - 1 * IN, 12 * IN);
      const rise = (m * 9) / 16 * Math.cos(tilt);
      ops.push(rect(0, 0, span, ledge, 'sheet'));
      ops.push(thin(1 * IN, ledge * 0.5, span - 1 * IN, ledge * 0.55));
      ops.push(rect(mid - m / 2, ledge - 1 * IN, mid + m / 2, ledge - 1 * IN + rise, 'sheet'));
      ops.push(rect(mid - m / 2 + 0.75 * IN, ledge, mid + m / 2 - 0.75 * IN, ledge - 1.75 * IN + rise));
    } else {
      const m = Math.max(input.across - 1 * IN, 12 * IN);
      const panelH = (m * 9) / 16;
      const rise = panelH * Math.cos(tilt);
      const run = panelH * Math.sin(tilt);
      const x0 = Math.max(0.5 * IN, mid - run / 2 - 1 * IN);
      ops.push(rect(0, 0, span, 1 * IN, 'sheet')); // wooden base runner
      ops.push({ k: 'shape', fill: 'sheet', pts: [x0 - 1.5 * IN, 1 * IN, x0 + 0.5 * IN, 1 * IN, x0 + 0.5 * IN, ledge + 1 * IN, x0 - 1.5 * IN, ledge + 1 * IN] }); // lip
      ops.push({ k: 'shape', fill: 'sheet', pts: [x0, 1 * IN, x0 + 2 * IN, 1 * IN, x0 + 2 * IN + run, 1 * IN + rise, x0 + run, 1 * IN + rise] });
      ops.push(line(x0 + 2 * IN + run * 0.7, 1 * IN + rise * 0.7, Math.min(span, x0 + run + 8 * IN), 1 * IN)); // back brace
    }
    cat = 'generic';
  } else switch (category) {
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
      const clear = /acrylic|clear|glass|plexi|lucite/i.test(name);
      if (clear || /\bmodern\b/i.test(name)) {
        // Modern clear lectern: acrylic base plate, two aluminium columns,
        // a clear front panel between them and a sloped acrylic reading
        // shelf with a lip, a laptop on it.
        const plate = 1 * IN;
        const low = 41 * IN;
        if (facing === 'front') {
          const col = Math.min(4.5 * IN, span * 0.16);
          const c0 = span * 0.08;
          const c1 = span - span * 0.08;
          ops.push(rect(-1 * IN, 0, span + 1 * IN, plate, 'sheet'));
          ops.push({ k: 'shape', pts: [c0 + col, plate + 2 * IN, c1 - col, plate + 2 * IN, c1 - col, low - 2 * IN, c0 + col, low - 2 * IN] }); // clear panel
          ops.push(thin(c0 + col + 1 * IN, plate + 3 * IN, c0 + col + 1 * IN, low - 3 * IN));
          ops.push(rect(c0, plate, c0 + col, low, 'sheet'), rect(c1 - col, plate, c1, low, 'sheet'));
          ops.push(thin(c0 + col * 0.35, plate + 1 * IN, c0 + col * 0.35, low - 1 * IN), thin(c1 - col * 0.35, plate + 1 * IN, c1 - col * 0.35, low - 1 * IN));
          ops.push({ k: 'shape', pts: [-2 * IN, low, span + 2 * IN, low, span + 2 * IN, h, -2 * IN, h] }); // shelf, seen edge-on and sloped
          ops.push(rect(span * 0.25, h, span * 0.75, h + 9 * IN, 'sheet')); // laptop lid from behind
        } else {
          const col = Math.min(4.5 * IN, span * 0.3);
          ops.push({ k: 'shape', pts: [0, 0, span, 0, span, plate, 0, plate] });
          ops.push(rect(mid - col / 2, plate, mid + col / 2, low + 1 * IN, 'sheet'));
          ops.push(thin(mid - col * 0.15, plate + 1 * IN, mid - col * 0.15, low));
          // Sloped shelf: low at the presenter (x = 0), lip at the low edge.
          const s0 = -2 * IN;
          const s1 = span + 2 * IN;
          ops.push({ k: 'shape', pts: [s0, low, s1, h, s1, h + 1 * IN, s0, low + 1 * IN] });
          ops.push({ k: 'shape', pts: [s0, low, s0 + 0.75 * IN, low, s0 + 0.75 * IN, low + 2.5 * IN, s0, low + 2.5 * IN] });
          // Laptop: base on the shelf, lid up.
          const lx = mid - 2 * IN;
          const ly = low + ((lx - s0) / (s1 - s0)) * (h - low) + 1 * IN;
          ops.push(line(lx - 6 * IN, ly - 6 * IN * ((h - low) / (s1 - s0)), lx + 3 * IN, ly + 3 * IN * ((h - low) / (s1 - s0))));
          ops.push(line(lx + 3 * IN, ly + 3 * IN * ((h - low) / (s1 - s0)), lx + 5 * IN, ly + 12 * IN));
        }
        break;
      }
      if (facing === 'front') {
        const t = span * 0.08;
        ops.push({ k: 'shape', fill: clear ? undefined : 'sheet', pts: [t, 0, span - t, 0, span, h - 3 * IN, 0, h - 3 * IN] });
        ops.push(rect(-1 * IN, h - 3 * IN, span + 1 * IN, h, 'sheet'));
        if (clear) ops.push(circle(mid, h * 0.62, Math.min(span * 0.3, 9 * IN), 'sheet'), thin(t + 1 * IN, 2 * IN, t + 4 * IN, h * 0.45)); // logo disc, glare
        else ops.push({ k: 'shape', pts: [t + 3 * IN, 4 * IN, span - t - 3 * IN, 4 * IN, span - t * 0.4 - 3 * IN, h - 8 * IN, t * 0.4 + 3 * IN, h - 8 * IN] });
        // Gooseneck mic.
        ops.push(thin(mid, h, mid + 2 * IN, h + 10 * IN, mid + 5 * IN, h + 14 * IN), circle(mid + 5.5 * IN, h + 14.5 * IN, 1 * IN));
      } else {
        ops.push({ k: 'shape', fill: clear ? undefined : 'sheet', pts: [0, 0, span, 0, span, h, 0, h - 5 * IN] });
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
      if (input.mounted) {
        ops.push(...speakerBox(mid - w / 2, mid + w / 2, 0, h, facing));
        break;
      }
      if (GROUND_STACK.test(name) || Math.max(span, across) >= 27 * IN) {
        const bh = given ?? Math.max(Math.min(span, across) * 1.6, 30 * IN);
        ops.push(rect(mid - w / 2, 0, mid + w / 2, 4 * IN, 'sheet')); // dolly
        ops.push(...speakerBox(mid - w / 2, mid + w / 2, 4 * IN, 4 * IN + bh, facing));
        break;
      }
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
      const style = lightTreeStyle(name);
      const h = lightTreeTop(name);
      const bar = Math.min(Math.max(span, 36 * IN), 96 * IN);
      if (style === 'crank') {
        // Outriggers, square telescoping mast, winch and crank.
        for (const dx of [-30 * IN, 30 * IN]) ops.push(line(mid, 14 * IN, mid + dx, 3 * IN), rect(mid + dx - 2 * IN, 0, mid + dx + 2 * IN, 1 * IN, 'sheet'), line(mid + dx, 1 * IN, mid + dx, 3 * IN));
        ops.push(rect(mid - 2.5 * IN, 0, mid + 2.5 * IN, 16 * IN, 'sheet'));
        ops.push(rect(mid - 1.75 * IN, 16 * IN, mid + 1.75 * IN, h * 0.5, 'sheet'));
        ops.push(rect(mid - 1.45 * IN, h * 0.5, mid + 1.45 * IN, h * 0.78, 'sheet'));
        ops.push(rect(mid - 1.15 * IN, h * 0.78, mid + 1.15 * IN, h - 1.5 * IN, 'sheet'));
        for (const y of [h * 0.5, h * 0.78]) ops.push(rect(mid - 2.2 * IN, y - 2 * IN, mid + 2.2 * IN, y, 'sheet'));
        ops.push(rect(mid + 2 * IN, 30 * IN, mid + 6 * IN, 37 * IN, 'sheet'), line(mid + 6 * IN, 34 * IN, mid + 10 * IN, 34 * IN, mid + 10 * IN, 29 * IN));
      } else if (style === 'truss') {
        ops.push(rect(mid - 15 * IN, 0, mid + 15 * IN, 0.5 * IN, 'sheet'));
        ops.push(...trussRun(mid - 6 * IN, 0.5 * IN, 12 * IN, h - 3 * IN, true));
      } else {
        ops.push(rect(mid - 12 * IN, 0, mid + 12 * IN, 1.25 * IN, 'sheet'), rect(mid - 2.5 * IN, 1.25 * IN, mid + 2.5 * IN, 3.5 * IN, 'sheet'));
        ops.push(rect(mid - 0.95 * IN, 3.5 * IN, mid + 0.95 * IN, h + 2 * IN, 'sheet'));
      }
      // Crossbars with lights hung under them on yokes.
      const bars: Array<[number, number]> = [[h, Math.max(2, Math.min(4, Math.floor(bar / (11 * IN))))]];
      if (style === 'pipe') bars.push([h - 30 * IN, 2]);
      for (const [y, n] of bars) {
        if (facing === 'front') {
          ops.push(rect(mid - bar / 2, y - 1 * IN, mid + bar / 2, y + 1 * IN, 'sheet'));
          const step = n > 1 ? (bar * 0.8) / (n - 1) : 0;
          for (let i = 0; i < n; i++) {
            const x = mid - (bar * 0.8) / 2 + i * step;
            ops.push(line(x, y - 1 * IN, x, y - 3 * IN), line(x - 5 * IN, y - 3 * IN, x + 5 * IN, y - 3 * IN), line(x - 5 * IN, y - 3 * IN, x - 5 * IN, y - 10 * IN), line(x + 5 * IN, y - 3 * IN, x + 5 * IN, y - 10 * IN));
            ops.push(circle(x, y - 10 * IN, 4 * IN, 'sheet'), circle(x, y - 10 * IN, 2.5 * IN));
          }
        } else {
          ops.push(circle(mid, y, 1 * IN, 'sheet'));
          // One leko seen from the side, tipped 20° down toward the front (left).
          const t = (20 * Math.PI) / 180;
          const c = Math.cos(t);
          const sn = Math.sin(t);
          const at = (u: number, v: number): [number, number] => [mid + u * c - v * sn, y - 10 * IN + u * sn + v * c];
          const body = [at(-11 * IN, -3 * IN), at(3 * IN, -4 * IN), at(10 * IN, -2 * IN), at(10 * IN, 2 * IN), at(3 * IN, 4 * IN), at(-11 * IN, 3 * IN)];
          ops.push({ k: 'shape', fill: 'sheet', pts: body.flat() });
          ops.push(line(mid, y - 1 * IN, mid, y - 10 * IN));
        }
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
      const h = drapeHeight(name);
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
      if (!SCISSOR_LIFT.test(name)) {
        // Material lift (Genie Superlift): outriggers with jacks, a nested
        // mast, winch, and forks or a mount at the lift top.
        const top = materialLiftTop(name, input.trimHeight ?? 16 * FT);
        const cw = Math.min(span * 0.35, 18 * IN);
        const c0 = mid - cw / 2;
        ops.push(rect(c0, 4 * IN, c0 + cw, 14 * IN, 'sheet')); // chassis
        for (const x of [c0 + 3 * IN, c0 + cw - 3 * IN]) ops.push(circle(x, 2 * IN, 2 * IN, 'sheet'));
        // Outriggers out to the footprint edges, each with a screw jack and pad.
        for (const x of [1 * IN, span - 1 * IN]) {
          ops.push(line(x < mid ? c0 : c0 + cw, 10 * IN, x, 6 * IN));
          ops.push(thin(x, 6 * IN, x, 1 * IN));
          ops.push(rect(x - 2 * IN, 0, x + 2 * IN, 1 * IN, 'sheet'));
        }
        // Mast: wide outer section, slimmer nested sections up to the top.
        const mastW = 5 * IN;
        const outer = Math.min(6 * FT, top - 6 * IN);
        ops.push(rect(mid - mastW / 2, 14 * IN, mid + mastW / 2, outer, 'sheet'));
        let y = outer - 6 * IN;
        let w = mastW - 1 * IN;
        while (y < top - 4 * IN) {
          const y1 = Math.min(y + 5 * FT, top);
          ops.push(rect(mid - w / 2, y, mid + w / 2, y1));
          if (y1 >= top) break;
          y = y1 - 6 * IN;
          w = Math.max(w - 0.6 * IN, 2 * IN);
        }
        ops.push(rect(mid + mastW / 2, 24 * IN, mid + mastW / 2 + 5 * IN, 34 * IN, 'sheet')); // winch
        ops.push({ k: 'circle', cx: mid + mastW / 2 + 2.5 * IN, cy: 29 * IN, r: 3.5 * IN, thin: true });
        // Carriage and forks.
        ops.push(rect(mid - 6 * IN, top - 6 * IN, mid + 6 * IN, top, 'sheet'));
        if (facing === 'front') ops.push(rect(mid - 10 * IN, top - 1.5 * IN, mid - 6 * IN, top), rect(mid + 6 * IN, top - 1.5 * IN, mid + 10 * IN, top));
        else ops.push(rect(mid, top - 1.5 * IN, Math.min(mid + 30 * IN, span + 12 * IN), top, 'sheet'));
        break;
      }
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
    case 'door': {
      // Seen square-on (a door in the far wall): frame, leaves, push bars.
      // Edge-on (a door in a side wall) there is nothing to draw.
      if (span < 24 * IN) break;
      const h = 84 * IN;
      const trim = 2 * IN;
      ops.push(rect(-trim, 0, span + trim, h + trim, 'sheet'));
      ops.push(rect(0, 0, span, h));
      const leaves = span > 50 * IN ? 2 : 1;
      const lw = span / leaves;
      for (let i = 0; i < leaves; i++) {
        const x0 = i * lw;
        ops.push(thin(x0 + 1 * IN, 1 * IN, x0 + lw - 1 * IN, 1 * IN, x0 + lw - 1 * IN, h - 1 * IN, x0 + 1 * IN, h - 1 * IN, x0 + 1 * IN, 1 * IN));
        ops.push(thin(x0 + lw * 0.12, 40 * IN, x0 + lw * 0.88, 40 * IN)); // push bar
      }
      if (leaves === 2) ops.push(line(span / 2, 0, span / 2, h));
      break;
    }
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
