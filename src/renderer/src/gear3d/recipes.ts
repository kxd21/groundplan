/**
 * Recipes: what each kind of gear looks like in 3D.
 *
 * A recipe gets the item's plan footprint (`w` across, `d` front to back, in
 * metres), its name, and a Kit to build with. It builds in the item's own
 * frame: centred on the origin, standing on y = 0, front towards +z.
 *
 * The kinds are the same ones the Front and Side views draw
 * (elevationCategory), so a chair in 3D is a chair in elevation and a riser's
 * deck height comes from the same name parsing ("Stage 24' x 12' x 24\"").
 */

import { UNITS_PER_INCH } from '../../../format/units.js';
import type { Category } from '../../../inventory/classify.js';
import { COLUMN_SPEAKER, GROUND_STACK, LINE_ARRAY, SCISSOR_LIFT, columnSpeakerSize, drapeHeight, elevationCategory, lightTreeStyle, lightTreeTop, lineArrayHang, nameHeight } from '../elevation-profiles.js';
import { FT, IN, Kit } from './kit.js';

const DEG = Math.PI / 180;

export type GearKind = Category | 'confidence-monitor' | 'rack' | 'stage-box' | 'mic-stand' | 'column' | 'plant' | 'scissor-lift' | 'generic';


/** Building columns and posts in old Room Viewer plans (not column speakers). */
const BUILDING_COLUMN = /^\s*(column|post|pillar|pilaster)\b|\b(building|structural|room|square|round)\s+(column|post|pillar)\b/i;
const PLANT = /\bplants?\b|\btree\b(?!.*light)|\bficus\b|\bpalm\b|\bfloral\b|\bgreenery\b|\bfern\b|\btopiary\b/i;

const RACK = /\brack\b|\bamp\s*rack|\bshock\s*(mount|rack)|\bgator\b|\bskb\b/i;
const STAGE_BOX = /\bstage\s*box|\bsnake\b|\bdante\s*box|\bi\/?o\s*box|\brio\d/i;
/** A Room Viewer elevation symbol: side, front or rear view. */
export const VIEW_SYMBOL = /\((sv|fv|rv)\)\s*$/i;

/** Elevation symbols placed on the plan, and windows and outlets drawn on walls: never drawn in 3D. */
export function isPlanOnlySymbol(name: string): boolean {
  return VIEW_SYMBOL.test(name) || /^\s*(window|outlet)\b/i.test(name);
}

const MIC_STAND = /\bmic(rophone)?\s*stand|\bboom\s*stand|\bboom\b|^\s*microphone\s*$|\bsm\s?5[78]\b|\bbeta\s?5[78]/i;

/** Soft seating for stage panels and lounges. */
const LOUNGE = /\bsofa\b|\bcouch\b|love\s*seat|\bsettee\b|\blounge\b|\bclub\s*chair|\barm\s*chair|\boversize\s*chair/i;

/** Downstage / confidence monitors: floor wedges that face the stage. */
const CONFIDENCE = /\bconfidence\b|\bdsm\b|down\s*stage\s*monitor|\bfloor\s*monitor|\bcomfort\s*monitor|\bprompter\s*monitor/i;

export interface RecipeInput {
  name: string;
  /** Footprint across the front, metres. */
  w: number;
  /** Footprint front to back, metres. */
  d: number;
  /** Plan outline in the item's own frame (x across, z front), metres; used by the fallback. */
  outline?: Array<[number, number]>;
  /** Height for flown gear when nothing else says, metres. */
  trim?: number;
  /** Room ceiling, metres: building columns run up to it. */
  ceiling?: number;
  /** Carried on a lift: drawn without its own stand or tripod. */
  mounted?: boolean;
  /** Hung under a truss or pipe: drawn below its origin from a clamp, aimed down at the front. */
  hung?: boolean;
  /** How far a hung light tips down, degrees (45 under truss, 20 on a lighting tree). */
  tilt?: number;
  /** For a line array flown from a lift: the height (m) of the lift's arm. */
  mountTop?: number;
}

/** Height the name gives, in metres, or null. */
export function heightFromName(name: string): number | null {
  const h = nameHeight(name);
  return h == null ? null : (h / UNITS_PER_INCH) * IN;
}

export function gearKind(name: string): GearKind {
  if (CONFIDENCE.test(name)) return 'confidence-monitor';
  if (LOUNGE.test(name)) return 'chair';
  if (SCISSOR_LIFT.test(name)) return 'scissor-lift';
  if (BUILDING_COLUMN.test(name) && !COLUMN_SPEAKER.test(name)) return 'column';
  if (PLANT.test(name) && !/\blight|\btruss\b|\bpipe\b|\bboom\b/i.test(name)) return 'plant';
  if (LINE_ARRAY.test(name) || COLUMN_SPEAKER.test(name)) return 'speaker';
  if (STAGE_BOX.test(name)) return 'stage-box';
  if (MIC_STAND.test(name)) return 'mic-stand';
  if (RACK.test(name)) return 'rack';
  const c = elevationCategory(name);
  return c === 'not-drawn' ? 'generic' : c;
}

/** True when the kind looks the same however it is turned about y. */
export function isRound(kind: GearKind, w: number, d: number): boolean {
  return kind === 'table-round' || (kind === 'generic' && Math.abs(w - d) < 0.02);
}

/** Builds the model for one item. Returns false when nothing should be drawn. */
export function buildGear(k: Kit, input: RecipeInput): boolean {
  const kind = gearKind(input.name);
  const { name } = input;
  const w = Math.max(input.w, 0.05);
  const d = Math.max(input.d, 0.05);
  // Airwalls are venue walls, not gear: full height panels with their joints.
  if (/\bair\s*-?walls?\b|\boperable (wall|partition)/i.test(name)) {
    airwall(k, w, d, name);
    return true;
  }
  // Room Viewer's side/front/rear-view symbols ("Truss (SV)", "S4 Leko (FV)")
  // are elevation drawings placed on the plan, not gear on the floor; windows
  // and outlets are drawn on the walls in plan only.
  if (isPlanOnlySymbol(name)) return false;
  switch (kind) {
    case 'door':
      return false;
    case 'chair':
      chair(k, w, d, name);
      return true;
    case 'table-round':
      roundTable(k, w, d, name);
      return true;
    case 'table-rect':
      rectTable(k, w, d, name);
      return true;
    case 'desk':
      desk(k, w, d);
      return true;
    case 'riser':
      riser(k, w, d, heightFromName(name) ?? 24 * IN);
      return true;
    case 'stairs':
      stairs(k, w, d, heightFromName(name) ?? 24 * IN);
      return true;
    case 'podium':
      podium(k, w, d, name);
      return true;
    case 'screen':
      screen(k, w, d, name);
      return true;
    case 'flat-panel':
      flatPanel(k, w, d);
      return true;
    case 'confidence-monitor':
      confidenceMonitor(k, w, d);
      return true;
    case 'rack':
      rackCase(k, w, d, name);
      return true;
    case 'stage-box':
      stageBox(k, w, d);
      return true;
    case 'mic-stand':
      micStand(k, w, d);
      return true;
    case 'speaker':
      if (LINE_ARRAY.test(name) && input.mounted && input.mountTop) liftedArray(k, w, d, name, input.mountTop);
      else if (LINE_ARRAY.test(name)) lineArray(k, w, d, name, input.trim ?? 16 * FT);
      else if (COLUMN_SPEAKER.test(name)) columnSpeaker(k, w, d, name);
      else if (input.mounted) speakerCabinet(k, w, Math.max(Math.min(w, d) * 1.6, 20 * IN), d);
      // Big boxes are ground-stacked on a low dolly, not put on a tripod.
      else if (GROUND_STACK.test(name) || Math.max(w, d) >= 27 * IN) {
        k.box(w * 0.95, 0.1, d * 0.95, { mat: 'matte:#222', r: 0.01 });
        k.group({ at: [0, 0.1, 0] }, (k) => speakerCabinet(k, w, Math.max(Math.min(w, d) * 1.6, 30 * IN), d));
      } else speaker(k, w, d);
      return true;
    case 'subwoofer':
      subwoofer(k, w, d);
      return true;
    case 'projector':
      projector(k, w, d);
      return true;
    case 'mixer':
    case 'lighting-console':
      console_(k, w, d, kind === 'lighting-console');
      return true;
    case 'camera':
      camera(k, w, d);
      return true;
    case 'moving-light':
      if (input.hung) hungMover(k, w, d);
      else movingLight(k, w, d);
      return true;
    case 'par-light':
    case 'ellipsoidal':
      if (input.hung) hungFixture(k, w, d, kind === 'ellipsoidal', input.tilt ?? 45);
      else if (input.mounted) k.group({ at: [0, -6 * FT, 0] }, (k) => fixtureOnStand(k, w, d, kind === 'ellipsoidal', true));
      else fixtureOnStand(k, w, d, kind === 'ellipsoidal');
      return true;
    case 'light-batten':
      batten(k, w, d);
      return true;
    case 'light-tree':
      lightTree(k, name, w, d, !input.mounted);
      return true;
    case 'truss':
      truss(k, w, d, input.trim ?? 16 * FT, name, input.mounted);
      return true;
    case 'truss-base':
      trussTower(k, w, d, input.trim ?? 16 * FT);
      return true;
    case 'drape':
      pipeAndDrape(k, w, d, (drapeHeight(name) / UNITS_PER_INCH) * IN);
      return true;
    case 'drape-upright':
      upright(k, heightFromName(name) ?? 8 * FT);
      return true;
    case 'lift':
      materialLift(k, w, d, liftTop(name, input.trim ?? 16 * FT), input.mounted);
      return true;
    case 'scissor-lift':
      lift(k, w, d);
      return true;
    case 'ladder':
      ladder(k, w, d, heightFromName(name) ?? 8 * FT);
      return true;
    case 'person':
      person(k);
      return true;
    case 'column':
      buildingColumn(k, input);
      return true;
    case 'plant':
      plant(k, w, d, name);
      return true;
    default:
      generic(k, input);
      return true;
  }
}

/* ------------------------------------------------------------------ */

function chair(k: Kit, w: number, d: number, name: string): void {
  if (LOUNGE.test(name)) return lounge(k, w, d, name);
  if (/\bstool\b|\bbar\s*chair|\bhigh\s*chair|\bcounter\s*chair/i.test(name)) return stool(k, w, d, name);
  const chiavari = /chiavari/i.test(name);
  const frame = chiavari ? 'metal:gold' : 'metal:chrome';
  const pad = /white/i.test(name) ? 'fabric:ivory' : chiavari ? 'fabric:ivory' : 'fabric:charcoal';
  // The plan footprint is the chair's: seat and frame fill it exactly.
  const cw = w;
  const cd = d;
  const seat = 18 * IN;
  const back = 33 * IN; // same as the Front/Side views
  // Legs, back legs carry on up as the back frame.
  k.mirrorX((k) => {
    k.rod([cw / 2 - 0.03, 0, cd / 2 - 0.04], [cw / 2 - 0.035, seat - 0.03, cd / 2 - 0.05], 0.011, { mat: frame });
    k.rod([cw / 2 - 0.03, 0, -cd / 2 + 0.03], [cw / 2 - 0.035, back, -cd / 2 + 0.07], 0.011, { mat: frame });
    // Side stretcher.
    k.rod([cw / 2 - 0.032, 0.16, cd / 2 - 0.045], [cw / 2 - 0.032, 0.16, -cd / 2 + 0.04], 0.006, { mat: frame });
  });
  k.box(cw - 0.03, 0.025, cd - 0.06, { at: [0, seat - 0.035, 0.005], mat: frame, r: 0.006 });
  k.cushion(cw - 0.04, 0.06, cd - 0.08, { at: [0, seat - 0.02, 0.01], mat: pad, puff: 5 });
  if (chiavari) {
    // Spindles between two back rails.
    k.box(cw - 0.06, 0.03, 0.025, { at: [0, back - 0.05, -cd / 2 + 0.07], mat: frame });
    k.box(cw - 0.06, 0.025, 0.025, { at: [0, seat + 0.14, -cd / 2 + 0.06], mat: frame });
    k.array(4, [(cw - 0.12) / 3, 0, 0], (k) => k.rod([0, seat + 0.16, -cd / 2 + 0.06], [0, back - 0.05, -cd / 2 + 0.07], 0.007, { mat: frame }));
  } else {
    k.group({ at: [0, seat + 0.1, -cd / 2 + 0.06], rot: [-8, 0, 0] }, (k) =>
      k.cushion(cw - 0.06, back - seat - 0.12, 0.05, { mat: pad, puff: 5 }),
    );
  }
}

/**
 * Club chair or sofa, as set on stage for panels: box cushions, low arms and
 * short chrome feet. Light upholstery unless the name says otherwise. The
 * plan footprint is the whole piece; seats are split every 24″ or so.
 */
function lounge(k: Kit, w: number, d: number, name: string): void {
  const dark = /\bblack\b|\bbrown\b|\bleather\b(?!.*white)|\bgr[ae]y\b|\bcharcoal\b/i.test(name) && !/white|ivory|cream/i.test(name);
  const pad = dark ? 'satin:#2a2523' : 'satin:#efece6';
  const feet = 4 * IN;
  const seat = 17 * IN;
  const back = 31 * IN;
  const arm = Math.min(7 * IN, w * 0.18);
  const arms = 24 * IN;
  // Base and frame.
  k.box(w, seat - feet - 0.1, d, { at: [0, feet, 0], mat: pad, r: 0.03 });
  k.mirrorX((k) => {
    k.box(arm, arms - feet, d, { at: [w / 2 - arm / 2, feet, 0], mat: pad, r: 0.04 });
    k.cyl(0.015, feet, { at: [w / 2 - 0.06, 0, d / 2 - 0.06], mat: 'metal:chrome' });
    k.cyl(0.015, feet, { at: [w / 2 - 0.06, 0, -d / 2 + 0.06], mat: 'metal:chrome' });
  });
  k.box(w, back - feet, 7 * IN, { at: [0, feet, -d / 2 + 3.5 * IN], mat: pad, r: 0.04 });
  // Seat cushions.
  const inner = w - 2 * arm;
  const n = Math.max(1, Math.round(inner / (26 * IN)));
  const cw = inner / n;
  k.array(n, [cw, 0, 0], (k) => k.cushion(cw - 0.01, 0.13, d - 7 * IN - 0.02, { at: [0, seat - 0.1, 3.5 * IN], mat: pad, puff: 4 }));
}

/** Bar stool for stage panels: 30″ seat on a chrome frame with a foot ring. */
function stool(k: Kit, w: number, d: number, name: string): void {
  const frame = 'metal:chrome';
  const pad = /white/i.test(name) ? 'satin:#efece6' : 'satin:#1d1d1d';
  const seat = 30 * IN;
  const r = Math.min(w, d) / 2 - 0.02;
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    k.rod([sx * r * 0.9, 0, sz * r * 0.9], [sx * r * 0.55, seat - 0.04, sz * r * 0.55], 0.01, { mat: frame });
  }
  k.box(r * 1.5, 0.012, 0.012, { at: [0, 0.3, r * 0.75], mat: frame });
  k.box(r * 1.5, 0.012, 0.012, { at: [0, 0.3, -r * 0.75], mat: frame });
  k.cushion(r * 1.6, 0.07, r * 1.6, { at: [0, seat - 0.05, 0], mat: pad, puff: 5 });
  k.group({ at: [0, seat + 0.05, -r * 0.7], rot: [-10, 0, 0] }, (k) => k.cushion(r * 1.5, 0.28, 0.05, { mat: pad, puff: 5 }));
}

/** Linen to the floor, as most event rounds are dressed. Cocktail rounds stand at 42″. */
function roundTable(k: Kit, w: number, d: number, name: string): void {
  const r = Math.min(w, d) / 2;
  const cocktail = /cocktail|hi[- ]?top|highboy|high[- ]?boy|bistro/i.test(name) || r < 0.4;
  const top = cocktail ? 42 * IN : 30 * IN;
  if (cocktail) {
    // Stretch cover pinched at the waist.
    k.lathe(
      [
        [0.25, 0],
        [0.22, 0.02],
        [0.12, top * 0.45],
        [0.1, top * 0.6],
        [r * 0.85, top - 0.04],
        [r + 0.01, top - 0.005],
        [r, top],
        [0, top + 0.002],
      ],
      { mat: 'fabric:linen', seg: 40 },
    );
    return;
  }
  // The top is the table's own 60″ (or whatever the plan says); the cloth falls a
  // few millimetres proud of it and puddles a little at the floor.
  k.skirt(r + 0.004, top, { mat: 'fabric:linen', flare: 0.02, depth: 0.012 });
  // Centrepiece: a low vase.
  if (r > 0.6) {
    k.cyl(0.07, 0.012, { at: [0, top, 0], mat: 'metal:silver' });
    k.cyl(0.05, 0.16, { at: [0, top + 0.012, 0], r2: 0.035, mat: 'glass:white' });
    // A loose posy: a few blooms round a centre one.
    k.sphere(0.06, { at: [0, top + 0.16, 0], mat: 'fabric:#efe6da' });
    k.ring(5, 0.07, (k) => k.sphere(0.045, { at: [0, top + 0.15, 0], mat: 'fabric:#e7d3c4' }), 18);
    k.ring(5, 0.1, (k) => k.sphere(0.03, { at: [0, top + 0.12, 0], mat: 'fabric:#8aa37b', squash: 0.6 }), 54);
  }
}

function rectTable(k: Kit, w: number, d: number, name: string): void {
  const top = /cocktail|bar|hi[- ]?top/i.test(name) ? 42 * IN : 30 * IN;
  const linen = !/bare|no linen|work/i.test(name);
  if (linen) {
    k.box(w + 0.02, top, d + 0.02, { mat: 'fabric:linen', r: 0.01 });
    // Pleats on the front skirt.
    k.group({ at: [0, 0, d / 2 + 0.012] }, (k) => k.drape(w, top - 0.02, { mat: 'fabric:linen', depth: 0.02, folds: Math.max(3, Math.round(w / 0.3)) }));
  } else {
    k.box(w, 0.03, d, { at: [0, top - 0.03, 0], mat: 'satin:#d8d4cc' });
    k.legs(w, d, top - 0.03, { mat: 'metal:black', r: 0.013, inset: 0.08 });
  }
}

function desk(k: Kit, w: number, d: number): void {
  k.box(w, 0.03, d, { at: [0, 29 * IN, 0], mat: 'wood:oak' });
  k.mirrorX((k) => k.box(0.03, 29 * IN, d - 0.04, { at: [w / 2 - 0.03, 0, 0], mat: 'matte:black' }));
  k.box(w - 0.1, 0.35, 0.015, { at: [0, 29 * IN - 0.38, -d / 2 + 0.04], mat: 'matte:black' });
}

function riser(k: Kit, w: number, d: number, h: number): void {
  // Deck, grey carpet top, black pleated skirt on all four sides.
  k.box(w, 0.02, d, { at: [0, h - 0.02, 0], mat: 'carpet:carpet', r: 0.004 });
  k.box(w - 0.02, h - 0.02, d - 0.02, { mat: 'matte:ink', r: 0.002 });
  const skirt = 'fabric:velour';
  const sh = h - 0.03;
  k.group({ at: [0, 0, d / 2 + 0.008] }, (k) => k.drape(w, sh, { mat: skirt, depth: 0.025 }));
  k.group({ at: [0, 0, -d / 2 - 0.008], ry: 180 }, (k) => k.drape(w, sh, { mat: skirt, depth: 0.025 }));
  k.group({ at: [w / 2 + 0.008, 0, 0], ry: 90 }, (k) => k.drape(d, sh, { mat: skirt, depth: 0.025 }));
  k.group({ at: [-w / 2 - 0.008, 0, 0], ry: -90 }, (k) => k.drape(d, sh, { mat: skirt, depth: 0.025 }));
  // Silver edge so the deck line reads from a distance.
  k.box(w + 0.004, 0.012, 0.012, { at: [0, h - 0.012, d / 2], mat: 'metal:aluminium', r: 0.002 });
}

function stairs(k: Kit, w: number, d: number, h: number): void {
  const steps = Math.max(1, Math.round(h / (7.5 * IN)));
  const run = d / steps;
  for (let i = 0; i < steps; i++) {
    const top = (h * (i + 1)) / steps;
    // Step i is nearest the front (+z) at the bottom.
    k.box(w, top, run, { at: [0, 0, d / 2 - run * (i + 0.5)], mat: i === steps - 1 ? 'carpet:carpet' : 'matte:ink', r: 0.004 });
    k.box(w, 0.012, 0.015, { at: [0, top - 0.012, d / 2 - run * i], mat: 'metal:aluminium', r: 0.002 });
  }
  // Handrail on one side: a post at each end and a rail 34″ above the nosings.
  const rail = 36 * IN;
  const x = w / 2 - 0.03;
  k.rod([x, 0, d / 2 - 0.05], [x, rail, d / 2 - 0.05], 0.016, { mat: 'metal:silver' });
  k.rod([x, h, -d / 2 + 0.05], [x, h + rail, -d / 2 + 0.05], 0.016, { mat: 'metal:silver' });
  k.rod([x, rail, d / 2 - 0.05], [x, h + rail, -d / 2 + 0.05], 0.016, { mat: 'metal:silver' });
}

function podium(k: Kit, w: number, d: number, name = ''): void {
  const pw = w;
  const pd = d;
  const h = 46 * IN;
  if (/acrylic|plexi|lucite|clear|glass|modern/i.test(name)) {
    // Modern lectern: clear base plate and front panel between two brushed
    // aluminium half-round columns, under an overhanging clear reading top.
    const glass = 'glass:#dfe8ee';
    const colR = Math.min(0.06, pw * 0.09);
    k.box(pw, 0.02, pd, { mat: glass, r: 0.004 });
    // Columns stand mid-depth on the base, as the side view shows.
    k.mirrorX((k) => k.cyl(colR, h - 0.06, { at: [pw / 2 - colR - 0.04, 0.02, 0], mat: 'metal:aluminium' }));
    k.box(pw - 2 * colR - 0.1, h - 0.12, 0.015, { at: [0, 0.04, colR * 0.4], mat: glass });
    k.box(pw - 2 * colR - 0.1, 0.03, 0.03, { at: [0, 0.04, 0], mat: 'metal:aluminium' });
    // Reading top: high edge toward the audience (+z), a lip on the low edge
    // where the speaker stands; it overhangs the columns all round.
    k.group({ at: [0, h - 0.04, 0], rot: [-14, 0, 0] }, (k) => {
      k.box(pw + 0.12, 0.02, pd * 0.8, { mat: glass });
      k.box(pw + 0.12, 0.05, 0.02, { at: [0, 0, -pd * 0.4], mat: glass });
      k.group({ at: [0, 0.02, 0.02], rot: [0, 0, 0] }, (k) => {
        k.box(0.32, 0.015, 0.22, { mat: 'metal:silver', r: 0.004 }); // laptop base
        k.group({ at: [0, 0.01, 0.11], rot: [-15, 0, 0] }, (k) => k.box(0.32, 0.22, 0.008, { mat: 'satin:#3a3c40', r: 0.004 }));
      });
    });
    k.cyl(0.004, 0.35, { at: [0.16, h, -0.04], mat: 'metal:black' });
    return;
  }
  k.box(pw, h - 0.06, pd, { mat: 'wood:walnut', r: 0.01 });
  // Slanted reading top, high edge toward the audience (+z).
  k.group({ at: [0, h - 0.06, 0], rot: [-12, 0, 0] }, (k) => k.box(pw + 0.04, 0.03, pd + 0.06, { mat: 'wood:walnut' }));
  k.box(pw - 0.1, h * 0.55, 0.01, { at: [0, h * 0.25, pd / 2], mat: 'satin:#3b3125' });
  // Gooseneck mic.
  k.tube(
    [
      [0.12, h + 0.02, 0.05],
      [0.12, h + 0.2, 0.0],
      [0.06, h + 0.3, -0.12],
    ],
    0.006,
    { mat: 'metal:black' },
  );
}

function aspectFor(name: string): number {
  if (/4\s*[:x×]\s*3/.test(name)) return 4 / 3;
  if (/16\s*[:x×]\s*10/.test(name)) return 16 / 10;
  return 16 / 9;
}

/** Fast-fold screen: surface on a frame with two legs; bottom at 4′. */
function screen(k: Kit, w: number, _d: number, name: string): void {
  const sw = w;
  const sh = sw / aspectFor(name);
  const bottom = 48 * IN; // as the Front/Side views draw it
  const border = Math.max(0.05, sw * 0.025);
  k.box(sw, sh, 0.03, { at: [0, bottom, 0], mat: 'matte:black', r: 0.005 });
  k.box(sw - border * 2, sh - border * 2, 0.005, { at: [0, bottom + border, 0.016], mat: 'screen:screen', r: 0 });
  k.mirrorX((k) => {
    k.box(0.04, bottom + sh, 0.04, { at: [sw / 2 - 0.02, 0, -0.04], mat: 'metal:aluminium', r: 0.004 });
    // Feet and a brace back to the frame.
    k.box(0.05, 0.03, 1.2, { at: [sw / 2 - 0.02, 0, -0.04], mat: 'metal:aluminium' });
    k.rod([sw / 2 - 0.02, 0.02, -0.6], [sw / 2 - 0.02, bottom + sh * 0.5, -0.06], 0.012, { mat: 'metal:aluminium' });
  });
}

function flatPanel(k: Kit, w: number, d: number): void {
  const pw = Math.max(w, 0.6);
  const ph = (pw * 9) / 16;
  const centre = 48 * IN + ph / 2;
  k.box(pw, ph, 0.06, { at: [0, centre - ph / 2, 0], mat: 'satin:black', r: 0.006 });
  k.box(pw - 0.02, ph - 0.02, 0.004, { at: [0, centre - ph / 2 + 0.01, 0.031], mat: 'screen:#20314a', r: 0 });
  k.cyl(0.03, centre - 0.1, { at: [0, 0, -0.06], mat: 'metal:black' });
  k.box(Math.min(pw * 0.6, 0.8), 0.04, Math.max(d, 0.5), { at: [0, 0, -0.06], mat: 'metal:black' });
}

/**
 * A confidence monitor as crews set them downstage: a flat panel leaned back
 * about 35 degrees from the floor on a low black wedge stand, the cloth-wrapped
 * base hiding the cables. Its screen faces +z (toward the stage). The plan
 * footprint is the panel's width by the wedge's depth.
 */
function confidenceMonitor(k: Kit, w: number, d: number): void {
  const pw = Math.max(w, 0.5);
  const ph = (pw * 9) / 16;
  const tilt = 35; // degrees from the floor
  const rad = (tilt * Math.PI) / 180;
  const lift = 3 * IN; // bottom edge clear of the carpet
  const run = ph * Math.cos(rad); // floor depth the panel covers
  const rise = ph * Math.sin(rad);
  const back = Math.max(d, run + 0.08) / 2;
  // Panel: bottom edge toward the stage (+z), top edge back and up.
  k.group({ at: [0, lift + rise / 2, back - run / 2 - 0.03], rot: [-(90 - tilt), 0, 0] }, (k) => {
    k.box(pw, ph, 0.05, { at: [0, -ph / 2, 0], mat: 'satin:black', r: 0.006 });
    k.box(pw - 0.03, ph - 0.03, 0.004, { at: [0, -ph / 2 + 0.015, 0.026], mat: 'screen:#2a3f63', r: 0 });
  });
  // Wedge stand behind the panel, wrapped in black cloth: a sloped back
  // under the panel and an upright at the rear.
  k.group({ at: [0, lift + rise / 2 - 0.03, back - run / 2 - 0.08], rot: [-(90 - tilt), 0, 0] }, (k) => {
    k.box(pw * 0.86, ph * 0.94, 0.05, { at: [0, -ph * 0.47, 0], mat: 'fabric:#141414', r: 0.01 });
  });
  k.box(pw * 0.86, lift + rise * 0.9, 0.04, { at: [0, 0, back - run - 0.06], mat: 'fabric:#141414', r: 0.008 });
  // Foot rail at the front lip.
  k.box(pw * 0.92, lift, 0.05, { at: [0, 0, back - 0.03], mat: 'metal:black', r: 0.004 });
}

function speakerCabinet(k: Kit, w: number, h: number, d: number): void {
  k.box(w, h, d, { mat: 'satin:black', r: 0.012 });
  k.box(w - 0.02, h - 0.02, 0.005, { at: [0, 0.01, d / 2], mat: 'matte:#26282b', r: 0.002 });
  const woofer = Math.min(w * 0.4, h * 0.28);
  k.group({ at: [0, h * 0.36, d / 2 + 0.003], rot: [90, 0, 0] }, (k) => {
    k.cyl(woofer, 0.006, { mat: 'rubber:#111' });
    k.cyl(woofer * 0.3, 0.01, { mat: 'satin:#222' });
  });
  k.box(w * 0.62, h * 0.16, 0.01, { at: [0, h * 0.7, d / 2], mat: 'satin:#111', r: 0.004 });
}

function speaker(k: Kit, w: number, d: number): void {
  // The plan draws the cabinet, so the cabinet takes the plan size.
  const cw = w;
  const cd = d;
  // Heights as the Front/Side views draw them: a cabinet 1.6 times as tall
  // as it is wide (20″ at least), its centre near 5′.
  const ch = Math.max(Math.min(cw, cd) * 1.6, 20 * IN);
  const pole = 60 * IN - ch * 0.3;
  k.tripod(pole, Math.min(1.1, Math.max(cw, cd) * 2.4));
  k.group({ at: [0, pole, 0] }, (k) => speakerCabinet(k, cw, ch, cd));
}

/**
 * Line-array hang (Kiva style): a rigging frame at trim, boxes below it, each
 * turned down a little more than the last so the hang curves into a J. The
 * plan footprint is one box; its front faces +z.
 */
function lineArray(k: Kit, w: number, d: number, name: string, trim: number): void {
  const u = IN / UNITS_PER_INCH;
  const a = lineArrayHang(w / u, d / u, name, trim / u);
  const boxH = a.boxH * u;
  const top = a.top * u;
  if (a.stacked) subwoofer(k, w, d);
  // Frame and pick-up chain.
  k.box(w + 0.04, 0.04, d + 0.04, { at: [0, top, 0], mat: 'metal:black', r: 0.004 });
  if (!a.stacked) k.cyl(0.008, Math.max(0.3, trim + 3 * FT - top), { at: [0, top + 0.04, 0], mat: 'metal:grey' });
  // Each box hangs from the back edge of the one above.
  const hang = (k: Kit, i: number): void => {
    if (i >= a.boxes) return;
    k.group({ rot: [a.splay[i]!, 0, 0] }, (k) => {
      k.box(w, boxH - 0.006, d, { at: [0, -boxH, 0], mat: 'satin:black', r: 0.006 });
      k.box(w - 0.02, boxH - 0.026, 0.004, { at: [0, -boxH + 0.01, d / 2], mat: 'matte:#26282b', r: 0.002 });
      k.mirrorX((k) => k.box(0.012, boxH * 0.9, d * 0.6, { at: [w / 2 + 0.006, -boxH * 0.95, -d * 0.1], mat: 'metal:black' }));
      k.group({ at: [0, -boxH, 0] }, (k) => hang(k, i + 1));
    });
  };
  k.group({ at: [0, top, 0] }, (k) => hang(k, 0));
}

/**
 * Rolling shock-mount rack: moulded shell with rounded corners, rack rails and
 * a few units showing at the front, on casters. Height from the name ("8U",
 * or a height), else about 30″.
 */
function rackCase(k: Kit, w: number, d: number, name: string): void {
  const ru = /(\d{1,2})\s*-?\s*(?:ru|u)\b/i.exec(name);
  const h = heightFromName(name) ?? (ru ? Number(ru[1]) * 1.75 * IN + 9 * IN : 30 * IN);
  const caster = 3.5 * IN;
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    k.cyl(0.03, caster, { at: [sx * (w / 2 - 0.07), 0, sz * (d / 2 - 0.07)], mat: 'rubber:#222' });
  }
  k.box(w, h - caster, d, { at: [0, caster, 0], mat: 'satin:#18191b', r: 0.05 });
  // Front opening, rails and units.
  const fw = Math.min(19 * IN, w - 0.08);
  const fh = h - caster - 0.12;
  k.box(fw + 0.02, fh, 0.01, { at: [0, caster + 0.06, d / 2 - 0.004], mat: 'matte:#0c0c0d', r: 0 });
  const units = Math.max(1, Math.floor(fh / (1.75 * IN * 2)));
  k.array(units, [0, 2 * 1.75 * IN, 0], (k) => k.box(fw - 0.02, 2 * 1.75 * IN - 0.006, 0.006, { at: [0, caster + 0.07, d / 2 + 0.003], mat: 'metal:graphite', r: 0.002 }));
  k.mirrorX((k) => k.box(0.02, 0.05, d * 0.5, { at: [w / 2 + 0.005, h * 0.6, 0], mat: 'rubber:#111', r: 0.008 }));
}

/** Stage box / snake head: a small steel box of connectors on the floor. */
function stageBox(k: Kit, w: number, d: number): void {
  const h = Math.min(Math.max(Math.min(w, d) * 0.6, 4 * IN), 9 * IN);
  k.box(w, h, d, { mat: 'metal:charcoal', r: 0.006 });
  k.box(w - 0.03, h * 0.6, 0.004, { at: [0, h * 0.2, d / 2], mat: 'matte:#111', r: 0.002 });
  k.array(Math.max(2, Math.floor((w - 0.04) / 0.035)), [0.035, 0, 0], (k) => k.cyl(0.011, 0.01, { at: [-(w - 0.06) / 2, h * 0.5, d / 2 + 0.004], rot: [90, 0, 0], mat: 'metal:silver' }));
}

/** Boom mic stand: tripod base, 4′ mast, boom out toward the front. */
function micStand(k: Kit, w: number, d: number): void {
  const mast = 44 * IN;
  k.tripod(mast, Math.min(Math.max(Math.max(w, d), 0.4), 0.7));
  k.cyl(0.02, 0.05, { at: [0, mast - 0.02, 0], mat: 'matte:black' }); // boom clutch
  k.rod([0, mast - 0.06, -0.3], [0, mast + 0.16, 0.5], 0.006, { mat: 'metal:black' });
  k.group({ at: [0, mast + 0.16, 0.5], rot: [110, 0, 0] }, (k) => k.cyl(0.013, 0.17, { mat: 'metal:black' }));
}

/** Column-array PA (EVOX style): the plan footprint is the sub; a spacer pole carries the slim column. */
function columnSpeaker(k: Kit, w: number, d: number, name: string): void {
  const u = IN / UNITS_PER_INCH;
  const c = columnSpeakerSize(w / u, d / u, nameHeight(name));
  const subH = c.subH * u;
  const colW = c.colW * u;
  const colBottom = c.colBottom * u;
  const colTop = c.colTop * u;
  speakerCabinet(k, w, subH, d);
  k.box(0.035, colBottom - subH, 0.035, { at: [0, subH, 0], mat: 'satin:black', r: 0.004 });
  k.group({ at: [0, colBottom, 0] }, (k) => {
    k.box(colW, colTop - colBottom, colW * 1.15, { mat: 'satin:black', r: 0.006 });
    k.box(colW - 0.008, colTop - colBottom - 0.02, 0.004, { at: [0, 0.01, colW * 0.575], mat: 'matte:#26282b', r: 0.002 });
  });
}

/** A subwoofer's height (m) from its width, as the sub recipe draws it. */
export function subwooferHeight(w: number): number {
  return Math.min(Math.max(w * 0.85, 20 * IN), 34 * IN);
}

function subwoofer(k: Kit, w: number, d: number): void {
  const h = subwooferHeight(w);
  k.box(w, h, d, { mat: 'satin:black', r: 0.012 });
  k.group({ at: [0, h / 2, d / 2 + 0.003], rot: [90, 0, 0] }, (k) => {
    k.cyl(Math.min(w, h) * 0.38, 0.008, { mat: 'rubber:#111' });
    k.cyl(Math.min(w, h) * 0.12, 0.012, { mat: 'satin:#222' });
  });
  k.mirrorX((k) => k.box(w * 0.2, 0.04, 0.01, { at: [w * 0.3, 0.05, d / 2], mat: 'matte:ink' }));
}

function projector(k: Kit, w: number, d: number): void {
  const pw = w;
  const pd = d;
  const ph = Math.min(Math.max(pw * 0.22, 7 * IN), 14 * IN);
  const top = 36 * IN;
  // Projector stand / cart.
  k.box(pw, 0.03, pd, { at: [0, top - 0.03, 0], mat: 'matte:black' });
  k.legs(pw, pd, top - 0.03, { mat: 'metal:black', r: 0.015, inset: 0.03 });
  k.box(pw - 0.04, 0.02, pd - 0.04, { at: [0, 0.12, 0], mat: 'matte:black' });
  k.group({ at: [0, top, 0] }, (k) => {
    k.box(pw, ph, pd, { mat: 'satin:#e8e8e6', r: 0.02 });
    k.group({ at: [pw * 0.18, ph / 2, pd / 2], rot: [90, 0, 0] }, (k) => {
      k.cyl(ph * 0.28, 0.08, { at: [0, -0.06, 0], mat: 'satin:black' });
      k.cyl(ph * 0.2, 0.004, { at: [0, -0.062, 0], mat: 'glass:#9fc1e8' });
    });
    k.box(pw * 0.3, 0.004, pd * 0.4, { at: [-pw * 0.2, ph, 0], mat: 'matte:#cfcfcd' });
  });
}

function console_(k: Kit, w: number, d: number, lighting: boolean): void {
  // Desk with the console on it, raked towards the operator at the back (-z).
  const top = 30 * IN;
  k.box(w, 0.03, d, { at: [0, top - 0.03, 0], mat: 'matte:black' });
  k.legs(w, d, top - 0.03, { mat: 'metal:black', r: 0.015 });
  const cw = w * 0.85;
  const cd = d * 0.7;
  k.group({ at: [0, top, 0], rot: [-8, 0, 0] }, (k) => {
    k.box(cw, 0.08, cd, { mat: 'satin:#2a2c30', r: 0.01 });
    // Fader strips.
    const strips = Math.max(4, Math.round(cw / 0.05));
    k.array(strips, [cw / (strips + 1), 0, 0], (k) => {
      k.box(0.01, 0.004, cd * 0.35, { at: [0, 0.08, -cd * 0.18], mat: 'satin:#111' });
      k.box(0.014, 0.02, 0.02, { at: [0, 0.084, -cd * 0.1], mat: 'satin:#d9d9d9' });
    });
    if (lighting) k.box(cw * 0.3, 0.15, 0.01, { at: [0, 0.08, cd * 0.45], mat: 'screen:#20314a' });
  });
}

function camera(k: Kit, w: number, d: number): void {
  const head = 5 * FT;
  k.tripod(head, Math.max(Math.min(w, d), 0.4));
  k.group({ at: [0, head, 0] }, (k) => {
    k.box(0.12, 0.06, 0.12, { mat: 'metal:black' });
    k.box(0.14, 0.16, 0.32, { at: [0, 0.06, 0], mat: 'satin:#2a2b2e', r: 0.015 });
    k.group({ at: [0, 0.14, 0.16], rot: [90, 0, 0] }, (k) => k.cyl(0.045, 0.16, { at: [0, -0.16, 0], mat: 'satin:black' }));
    k.box(0.12, 0.08, 0.01, { at: [0.11, 0.1, -0.05], ry: 30, mat: 'screen:#20314a' });
    // Pan bar.
    k.rod([0.03, 0.05, -0.12], [0.18, -0.05, -0.5], 0.01, { mat: 'metal:black' });
  });
}

function movingLight(k: Kit, w: number, d: number): void {
  const bw = w;
  const bd = d;
  k.box(bw, 0.18, bd, { mat: 'satin:black', r: 0.02 });
  k.mirrorX((k) => k.box(0.04, 0.32, 0.1, { at: [bw / 2 - 0.05, 0.18, 0], mat: 'satin:black', r: 0.01 }));
  k.group({ at: [0, 0.42, 0], rot: [-30, 0, 0] }, (k) => {
    k.group({ rot: [90, 0, 0] }, (k) => k.cyl(0.13, 0.32, { at: [0, -0.16, 0], r2: 0.1, mat: 'satin:black' }));
    k.group({ at: [0, 0, 0.165], rot: [90, 0, 0] }, (k) => k.cyl(0.1, 0.004, { mat: 'glow:lamp' }));
  });
}

/** A C-clamp on the pipe at the origin, with a yoke `drop` long below it. */
function clampAndYoke(k: Kit, drop: number, span: number): void {
  k.box(0.05, 0.07, 0.06, { at: [0, -0.07, 0], mat: 'metal:#2a2a2a', r: 0.005 });
  k.rod([0, -0.07, 0], [0, -0.11, 0], 0.008, { mat: 'metal:#2a2a2a' });
  k.rod([-span / 2, -0.11, 0], [span / 2, -0.11, 0], 0.008, { mat: 'metal:#2a2a2a' });
  k.mirrorX((k) => k.rod([span / 2, -0.11, 0], [span / 2, -0.11 - drop, 0], 0.008, { mat: 'metal:#2a2a2a' }));
}

/** A Source Four-style ellipsoidal along +z, centred: lamp cap, reflector, shutters, lens tube, gel frame. */
function lekoBody(k: Kit, len: number, r: number): void {
  const z0 = -len / 2;
  k.group({ rot: [90, 0, 0] }, (k) => {
    k.cyl(r * 0.5, len * 0.12, { at: [0, z0, 0], mat: 'satin:black' });
    k.cyl(r * 0.7, len * 0.28, { at: [0, z0 + len * 0.12, 0], r2: r, mat: 'satin:black' });
    k.box(r * 1.9, len * 0.12, r * 1.9, { at: [0, z0 + len * 0.4, 0], mat: 'satin:black', r: 0.006 });
    k.cyl(r * 0.72, len * 0.4, { at: [0, z0 + len * 0.52, 0], mat: 'satin:black' });
    k.box(r * 1.6, 0.012, r * 1.6, { at: [0, z0 + len * 0.92, 0], mat: 'metal:#2a2a2a', r: 0.002 });
    k.cyl(r * 0.62, 0.004, { at: [0, len / 2 - 0.004, 0], mat: 'glow:lamp' });
  });
}

/** Leko or par hung under a pipe or truss: clamp, yoke, barrel tilted `tilt`° down to the front. */
function hungFixture(k: Kit, w: number, d: number, leko: boolean, tilt = 45): void {
  const len = Math.max(d, 0.15);
  const r = Math.max(w * (leko ? 0.4 : 0.5), 0.05);
  const a = tilt * DEG;
  // Pivot low enough that the tilted barrel's back stays under the pipe.
  const pivot = 0.13 + (len / 2) * Math.sin(a) + r * Math.cos(a);
  clampAndYoke(k, pivot - 0.11, r * 2 + 0.03);
  k.group({ at: [0, -pivot, 0], rot: [tilt, 0, 0] }, (k) => {
    if (leko) lekoBody(k, len, r);
    else {
      k.group({ rot: [90, 0, 0] }, (k) => k.cyl(r, len, { at: [0, -len / 2, 0], mat: 'satin:black' }));
      k.group({ at: [0, 0, len / 2 + 0.002], rot: [90, 0, 0] }, (k) => k.cyl(r * 0.85, 0.004, { mat: 'glow:lamp' }));
    }
  });
}

/** Moving head hung upside down under a truss: base on top, head below, aimed down to the front. */
function hungMover(k: Kit, w: number, d: number): void {
  k.box(0.06, 0.06, 0.06, { at: [0, -0.06, 0], mat: 'metal:#2a2a2a' }); // clamp
  k.box(w, 0.18, d, { at: [0, -0.24, 0], mat: 'satin:black', r: 0.02 });
  k.mirrorX((k) => k.box(0.04, 0.32, 0.1, { at: [w / 2 - 0.05, -0.56, 0], mat: 'satin:black', r: 0.01 }));
  k.group({ at: [0, -0.5, 0], rot: [45, 0, 0] }, (k) => {
    k.group({ rot: [90, 0, 0] }, (k) => k.cyl(0.13, 0.32, { at: [0, -0.16, 0], r2: 0.1, mat: 'satin:black' }));
    k.group({ at: [0, 0, 0.165], rot: [90, 0, 0] }, (k) => k.cyl(0.1, 0.004, { mat: 'glow:lamp' }));
  });
}

/** The plan draws the fixture body: its length is the barrel, its width the lens. */
function fixtureOnStand(k: Kit, w: number, d: number, leko: boolean, noStand = false): void {
  const top = 6 * FT;
  const len = Math.max(d, 0.15);
  const r = Math.max(w * (leko ? 0.4 : 0.5), 0.05);
  if (!noStand) k.tripod(top, Math.max(0.6, Math.min(0.9, len * 1.6)));
  k.group({ at: [0, top + 0.05, 0], rot: [-20, 0, 0] }, (k) => {
    k.group({ rot: [90, 0, 0] }, (k) => k.cyl(r, len, { at: [0, -len / 2, 0], mat: 'satin:black' }));
    k.group({ at: [0, 0, len / 2 + 0.002], rot: [90, 0, 0] }, (k) => k.cyl(r * 0.85, 0.004, { mat: 'glow:lamp' }));
  });
}

function batten(k: Kit, w: number, d: number): void {
  const long = Math.max(w, d);
  k.box(long, 0.08, 0.1, { at: [0, 0, 0], mat: 'satin:black' });
  const n = Math.max(3, Math.round(long / 0.1));
  k.array(n, [long / n, 0, 0], (k) => k.box(long / n - 0.02, 0.004, 0.04, { at: [0, 0.08, 0.02], mat: 'glow:lamp', r: 0 }));
}

/** Underside of a lighting tree's top crossbar (m), where lights clamp on. */
export function treeBarUnder(name: string): number {
  const top = (lightTreeTop(name) / UNITS_PER_INCH) * IN;
  return top - (lightTreeStyle(name) === 'crank' ? 0.04 : 0.024);
}

/** A lighting tree's crossbar length (m): the plan's width, within reason. */
export function treeBarLength(w: number): number {
  return Math.min(Math.max(w, 0.9), 2.4);
}

/** Lekos hung in a row under a bar whose underside is at `under`, aimed a little down to the front. */
function lekoRow(k: Kit, n: number, span: number, under: number): void {
  k.array(n, [n > 1 ? span / (n - 1) : 0, 0, 0], (k) => k.group({ at: [0, under, 0] }, (k) => hungFixture(k, 0.24, 0.55, true, 20)));
}

/**
 * A lighting tree, as built on site: a crank-up stand (square telescoping
 * mast, winch and crank, three outriggers), a 12" box truss on a base plate,
 * or Schedule 40 pipe on a round base. A crossbar across the top carries the
 * lights, which hang under it on yokes. With the plan's own lights on it
 * (`heads` false) the tree draws none of its own.
 */
function lightTree(k: Kit, name: string, w: number, d: number, heads = true): void {
  const style = lightTreeStyle(name);
  const top = (lightTreeTop(name) / UNITS_PER_INCH) * IN;
  const under = treeBarUnder(name);
  const bar = treeBarLength(w);
  const lights = Math.max(2, Math.min(4, Math.floor(bar / 0.28)));
  if (style === 'crank') {
    // Three outriggers with screw-jack pads.
    const reach = Math.min(Math.max(Math.min(w, d), 1.5), 2) / 2;
    for (let i = 0; i < 3; i++) {
      const a = (i * 120 + 60) * DEG;
      const foot: [number, number, number] = [Math.sin(a) * reach, 0.07, Math.cos(a) * reach];
      k.rod([0, 0.32, 0], foot, 0.02, { mat: 'satin:black' });
      k.rod([0, 0.62, 0], [foot[0] * 0.5, 0.2, foot[2] * 0.5], 0.012, { mat: 'satin:black' });
      k.cyl(0.008, 0.07, { at: foot, mat: 'metal:silver' });
      k.cyl(0.035, 0.012, { at: [foot[0], 0, foot[2]], mat: 'rubber:black' });
    }
    k.box(0.13, 0.42, 0.13, { at: [0, 0.22, 0], mat: 'satin:black' });
    // Square telescoping mast in three sections, each with a collar.
    const sections: Array<[number, number, number]> = [
      [0.09, 0.6, top * 0.5],
      [0.074, top * 0.46, top * 0.78],
      [0.058, top * 0.74, top - 0.04],
    ];
    for (const [size, y0, y1] of sections) {
      k.box(size, y1 - y0, size, { at: [0, y0, 0], mat: 'metal:aluminium', r: 0.004 });
      k.box(size + 0.02, 0.05, size + 0.02, { at: [0, y1 - 0.05, 0], mat: 'satin:black', r: 0.004 });
    }
    // Winch with drum and crank on the side, and its cable up the mast.
    k.box(0.1, 0.18, 0.16, { at: [0.1, 0.78, 0], mat: 'satin:black' });
    k.group({ at: [0.1, 0.9, 0.0], rot: [0, 0, 90] }, (k) => k.cyl(0.045, 0.12, { at: [0, -0.06, 0], mat: 'metal:silver' }));
    k.rod([0.16, 0.86, 0.05], [0.26, 0.86, 0.05], 0.009, { mat: 'metal:silver' });
    k.rod([0.26, 0.86, 0.05], [0.26, 0.74, 0.12], 0.008, { mat: 'metal:silver' });
    k.group({ at: [0.26, 0.74, 0.12], rot: [0, 0, 90] }, (k) => k.cyl(0.015, 0.08, { at: [0, -0.04, 0], mat: 'rubber:black' }));
    k.rod([0.06, 0.95, 0], [0.04, top * 0.5, 0], 0.003, { mat: 'metal:silver' });
    // Tee on top and a square crossbar.
    k.box(0.08, 0.1, 0.08, { at: [0, top - 0.1, 0], mat: 'satin:black' });
    k.box(bar, 0.04, 0.04, { at: [0, under, 0], mat: 'satin:black', r: 0.004 });
  } else if (style === 'truss') {
    // 12" box truss stood on a steel base plate, a pipe crossbar on top.
    const size = 12 * IN;
    const half = size / 2 - 0.025;
    k.box(0.76, 0.012, 0.76, { mat: 'metal:#3a3d42', r: 0.003 });
    k.box(size + 0.06, 0.012, size + 0.06, { at: [0, top - 0.06, 0], mat: 'metal:#3a3d42', r: 0.003 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.rod([sx * half, 0.012, sz * half], [sx * half, top - 0.06, sz * half], 0.024, { mat: 'metal:aluminium' });
    const bays = Math.max(1, Math.round(top / size));
    for (let i = 0; i < bays; i++) {
      const y0 = 0.012 + ((top - 0.07) * i) / bays;
      const y1 = 0.012 + ((top - 0.07) * (i + 1)) / bays;
      k.rod([-half, y0, half], [half, y1, half], 0.01, { mat: 'metal:aluminium' });
      k.rod([half, y0, -half], [-half, y1, -half], 0.01, { mat: 'metal:aluminium' });
      k.rod([half, y0, half], [half, y1, -half], 0.01, { mat: 'metal:aluminium' });
      k.rod([-half, y0, -half], [-half, y1, half], 0.01, { mat: 'metal:aluminium' });
    }
    k.cyl(0.024, 0.08, { at: [0, top - 0.05, 0], mat: 'metal:silver' });
    k.rod([-bar / 2, top, 0], [bar / 2, top, 0], 0.024, { mat: 'metal:silver' });
    k.box(0.06, 0.06, 0.06, { at: [0, top - 0.03, 0], mat: 'satin:black' });
  } else {
    // Schedule 40 pipe (1.9" outside) on a round steel base, with two crossbars.
    k.cyl(0.3, 0.03, { mat: 'satin:black', seg: 32 });
    k.cyl(0.06, 0.06, { at: [0, 0.03, 0], mat: 'satin:black' });
    k.cyl(0.024, top + 0.06, { at: [0, 0.03, 0], mat: 'metal:silver' });
    for (const y of [top, top - 0.75]) {
      k.rod([-bar / 2, y, 0], [bar / 2, y, 0], 0.024, { mat: 'metal:silver' });
      k.box(0.06, 0.07, 0.07, { at: [0, y - 0.035, 0], mat: 'satin:black' });
    }
  }
  if (!heads) return;
  lekoRow(k, lights, bar * 0.8, under);
  if (style === 'pipe') lekoRow(k, 2, bar * 0.6, under - 0.75);
}

/** Box truss: four chords with zig-zag webbing, flown along its long side. */
/** Box truss section size (m): 12, 16 or 20.5 in. */
export function trussSize(name: string, w: number, d: number): number {
  const across = Math.max(Math.min(w, d), 12 * IN);
  return /20\.5/.test(name) ? 20.5 * IN : /16/.test(name) ? 16 * IN : Math.min(across, 20.5 * IN);
}

function truss(k: Kit, w: number, d: number, trim: number, name: string, mounted = false): void {
  const along = Math.max(w, d);
  const size = trussSize(name, w, d);
  const turn = d > w ? 90 : 0;
  const half = size / 2 - 0.025;
  k.group({ at: [0, trim - size, 0], ry: turn }, (k) => {
    const chords: Array<[number, number]> = [
      [half, half],
      [-half, half],
      [half, -half],
      [-half, -half],
    ];
    for (const [y, z] of chords) k.rod([-along / 2, size / 2 + y, z], [along / 2, size / 2 + y, z], 0.024, { mat: 'metal:aluminium' });
    const bays = Math.max(1, Math.round(along / (size * 1.0)));
    const step = along / bays;
    for (let i = 0; i < bays; i++) {
      const x0 = -along / 2 + i * step;
      const x1 = x0 + step;
      // Webs on all four faces.
      k.rod([x0, size / 2 - half, half], [x1, size / 2 + half, half], 0.01, { mat: 'metal:aluminium' });
      k.rod([x0, size / 2 - half, -half], [x1, size / 2 + half, -half], 0.01, { mat: 'metal:aluminium' });
      k.rod([x0, size / 2 + half, half], [x1, size / 2 + half, -half], 0.01, { mat: 'metal:aluminium' });
      k.rod([x0, size / 2 - half, -half], [x1, size / 2 - half, half], 0.01, { mat: 'metal:aluminium' });
    }
    // Chain hoists at the ends, up towards the ceiling (none when lifts carry it).
    if (!mounted) for (const x of [-along / 2 + size, along / 2 - size]) {
      k.rod([x, size, 0], [x, size + 1.2, 0], 0.005, { mat: 'metal:silver' });
      k.box(0.18, 0.28, 0.2, { at: [x, size + 1.2, 0], mat: 'matte:black', r: 0.02 });
    }
  });
}

function trussTower(k: Kit, w: number, d: number, trim: number): void {
  const size = Math.min(Math.max(Math.min(w, d), 12 * IN), 20.5 * IN);
  const half = size / 2 - 0.025;
  k.box(Math.max(w, 0.6), 0.02, Math.max(d, 0.6), { mat: 'metal:#7d8188' });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.rod([sx * half, 0, sz * half], [sx * half, trim, sz * half], 0.024, { mat: 'metal:aluminium' });
  const bays = Math.max(1, Math.round(trim / size));
  for (let i = 0; i < bays; i++) {
    const y0 = (trim * i) / bays;
    const y1 = (trim * (i + 1)) / bays;
    k.rod([-half, y0, half], [half, y1, half], 0.01, { mat: 'metal:aluminium' });
    k.rod([half, y0, -half], [-half, y1, -half], 0.01, { mat: 'metal:aluminium' });
    k.rod([half, y0, half], [half, y1, -half], 0.01, { mat: 'metal:aluminium' });
    k.rod([-half, y0, -half], [-half, y1, half], 0.01, { mat: 'metal:aluminium' });
  }
}

function upright(k: Kit, h: number): void {
  k.box(0.45, 0.012, 0.45, { mat: 'metal:#6d7178', r: 0.003 });
  k.cyl(0.02, h, { mat: 'metal:silver' });
}

function pipeAndDrape(k: Kit, w: number, d: number, h: number): void {
  const long = Math.max(w, d);
  k.group({ ry: d > w ? 90 : 0 }, (k) => {
    k.mirrorX((k) => k.group({ at: [long / 2, 0, 0] }, (k) => upright(k, h)));
    k.rod([-long / 2, h - 0.02, 0], [long / 2, h - 0.02, 0], 0.016, { mat: 'metal:silver' });
    k.group({ at: [0, 0.03, 0] }, (k) => k.drape(long - 0.04, h - 0.06, { mat: 'fabric:velour', depth: 0.07 }));
  });
}

/** Height of a material lift's forks: the name's height, else a foot under trim (truss sits on them). */
export function liftTop(name: string, trim: number): number {
  // Same rule as the Front/Side views (materialLiftTop), in metres.
  return heightFromName(name) ?? Math.max(trim - 12 * IN, 6 * FT);
}

/**
 * Material lift (Genie Superlift and the like), as in Prince's photos: a black
 * winch mast of nested sections on a small chassis with casters, four
 * outrigger legs with levelling jacks spanning the plan footprint, and forks
 * at `top` that carry truss, a speaker or gear. Forks point to +z.
 */
function materialLift(k: Kit, w: number, d: number, top: number, arm = false): void {
  const reachX = Math.max(w, 1.2) / 2;
  const reachZ = Math.max(d, 1.0) / 2;
  const base = 0.22;
  // Chassis on four casters.
  k.box(0.5, 0.12, 0.42, { at: [0, base - 0.06, 0], mat: 'matte:#6f7378', r: 0.01 });
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    k.cyl(0.045, 0.03, { at: [sx * 0.2, 0.045, sz * 0.16], rot: [0, 0, 90], mat: 'rubber:#222' });
    k.cyl(0.012, base - 0.09, { at: [sx * 0.2, 0.09, sz * 0.16], mat: 'metal:grey' });
  }
  // Outriggers to the footprint corners, each with a jack foot and a caster.
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    const fx = sx * (reachX - 0.05);
    const fz = sz * (reachZ - 0.05);
    k.rod([sx * 0.22, base - 0.04, sz * 0.18], [fx, 0.16, fz], 0.025, { mat: 'metal:#9aa0a6' });
    k.cyl(0.01, 0.3, { at: [fx, 0.02, fz], mat: 'metal:#9aa0a6' });
    k.cyl(0.04, 0.012, { at: [fx, 0, fz], mat: 'metal:#9aa0a6' });
    // Diagonal brace from the mast to the leg, halfway out.
    k.rod([sx * 0.08, base + 0.75, -0.06 + sz * 0.05], [sx * 0.22 + (fx - sx * 0.22) * 0.5, 0.2, sz * 0.18 + (fz - sz * 0.18) * 0.5], 0.012, { mat: 'metal:#9aa0a6' });
  }
  // Mast: an outer black section to about 6 ft, then nested sections to the forks.
  const outer = Math.min(6 * FT, top - 0.2);
  k.box(0.22, outer, 0.14, { at: [0, base, -0.06], mat: 'satin:#151617', r: 0.008 });
  const inner = top - base - outer;
  if (inner > 0.05) {
    const n = Math.max(1, Math.ceil(inner / (5 * FT)));
    for (let i = 0; i < n; i++) {
      const y0 = base + outer + (inner * i) / n - 0.05;
      k.box(0.19 - i * 0.02, inner / n + 0.05, 0.11 - i * 0.012, { at: [0, y0, -0.06], mat: i % 2 ? 'satin:#1d1e20' : 'metal:aluminium', r: 0.006 });
    }
  }
  // Winch and handle on the side.
  k.cyl(0.07, 0.08, { at: [0.15, base + 0.9, -0.06], rot: [0, 0, 90], mat: 'matte:#2b2b2b' });
  k.rod([0.2, base + 0.9, -0.06], [0.24, base + 1.0, 0.06], 0.01, { mat: 'metal:silver' });
  // Carriage and forks at the top.
  k.box(0.5, 0.12, 0.08, { at: [0, top - 0.12, 0.04], mat: 'metal:#9aa0a6', r: 0.006 });
  if (arm) {
    // Speaker bracket: a short arm off the front with a pickup bar, the top
    // mast section run on above it (Genie Super Tower, Sumner).
    k.box(0.08, 0.08, 0.55, { at: [0, top - 0.08, 0.3], mat: 'metal:black', r: 0.004 });
    k.box(0.9, 0.05, 0.06, { at: [0, top - 0.1, 0.55], mat: 'metal:black', r: 0.004 }); // T-bar pickup
    k.box(0.07, 0.5, 0.07, { at: [0, top, -0.01], mat: 'metal:black', r: 0.004 });
  } else k.mirrorX((k) => k.box(0.06, 0.04, 0.75, { at: [0.18, top - 0.04, 0.42], mat: 'metal:#9aa0a6', r: 0.004 }));
}

/**
 * Line array flown from a lift's speaker arm: rigging frame just under the
 * arm, boxes curling down in a J, about a metre clear of the floor at most.
 */
function liftedArray(k: Kit, w: number, d: number, name: string, armTop: number): void {
  const u = IN / UNITS_PER_INCH;
  const a = lineArrayHang(w / u, d / u, name, armTop / u);
  const boxH = a.boxH * u;
  const top = armTop - 0.14;
  const boxes = Math.max(1, Math.min(a.boxes, Math.floor((top - 0.9) / boxH)));
  k.box(w + 0.04, 0.04, d + 0.04, { at: [0, top, 0], mat: 'metal:black', r: 0.004 });
  k.rod([0, top + 0.04, 0], [0, armTop - 0.1, 0], 0.01, { mat: 'metal:black' });
  const hang = (k: Kit, i: number): void => {
    if (i >= boxes) return;
    k.group({ rot: [a.splay[i]!, 0, 0] }, (k) => {
      k.box(w, boxH - 0.006, d, { at: [0, -boxH, 0], mat: 'satin:black', r: 0.006 });
      k.box(w - 0.02, boxH - 0.026, 0.004, { at: [0, -boxH + 0.01, d / 2], mat: 'matte:#26282b', r: 0.002 });
      k.group({ at: [0, -boxH, 0] }, (k) => hang(k, i + 1));
    });
  };
  k.group({ at: [0, top, 0] }, (k) => hang(k, 0));
}

/** Scissor lift (Genie GS-1930 style): wheeled base, scissor stack, railed deck. */
function lift(k: Kit, w: number, d: number): void {
  const bw = Math.min(Math.max(w, 0.7), 0.9);
  const bd = Math.min(Math.max(d, 1.4), 2.5);
  const deckY = 1.5;
  k.box(bw, 0.35, bd, { at: [0, 0.1, 0], mat: 'matte:#d9822b', r: 0.02 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.cyl(0.13, 0.12, { at: [sx * (bw / 2 - 0.02), 0, sz * (bd / 2 - 0.2)], mat: 'matte:#202020' });
  // Scissor arms, two crossings each side.
  const levels = 2;
  const lh = (deckY - 0.45) / levels;
  for (const sx of [-1, 1]) {
    for (let i = 0; i < levels; i++) {
      const y0 = 0.45 + i * lh;
      k.rod([sx * (bw / 2 - 0.05), y0, -bd * 0.4], [sx * (bw / 2 - 0.05), y0 + lh, bd * 0.4], 0.03, { mat: 'metal:#3a3a3a' });
      k.rod([sx * (bw / 2 - 0.05), y0, bd * 0.4], [sx * (bw / 2 - 0.05), y0 + lh, -bd * 0.4], 0.03, { mat: 'metal:#3a3a3a' });
    }
  }
  k.box(bw + 0.04, 0.08, bd + 0.04, { at: [0, deckY, 0], mat: 'matte:#d9822b' });
  // Guard rails: posts, mid rail and top rail.
  const rx = bw / 2;
  const rz = bd / 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.rod([sx * rx, deckY + 0.08, sz * rz], [sx * rx, deckY + 1.1, sz * rz], 0.02, { mat: 'metal:#d9822b' });
  for (const y of [deckY + 0.6, deckY + 1.1]) {
    k.mirrorX((k) => k.rod([rx, y, -rz], [rx, y, rz], 0.018, { mat: 'metal:#d9822b' }));
    for (const sz of [-1, 1]) k.rod([-rx, y, sz * rz], [rx, y, sz * rz], 0.018, { mat: 'metal:#d9822b' });
  }
}

function ladder(k: Kit, w: number, _d: number, h: number): void {
  const lw = Math.min(Math.max(w, 0.45), 0.7);
  const splay = h * 0.18;
  for (const side of [1, -1]) {
    k.mirrorX((k) => k.rod([lw / 2, 0, side * splay], [lw / 2 - 0.05, h, 0], 0.02, { mat: 'matte:#e0b030' }));
  }
  const rungs = Math.round(h / 0.3);
  for (let i = 1; i < rungs; i++) {
    const t = i / rungs;
    k.rod([-(lw / 2 - 0.025 * t * 2), h * t, splay * (1 - t)], [lw / 2 - 0.025 * t * 2, h * t, splay * (1 - t)], 0.015, { mat: 'metal:aluminium' });
  }
}

function person(k: Kit): void {
  k.mirrorX((k) => k.cyl(0.07, 0.85, { at: [0.1, 0, 0], r2: 0.08, mat: 'fabric:#2f3540' }));
  k.cushion(0.4, 0.62, 0.24, { at: [0, 0.82, 0], mat: 'fabric:#4a5568', puff: 3 });
  k.sphere(0.11, { at: [0, 1.5, 0], mat: 'matte:skin' });
}

/** A building column: its plan outline (square or round) runs to the ceiling, with a base and capital. */
function buildingColumn(k: Kit, input: RecipeInput): void {
  const h = heightFromName(input.name) ?? input.ceiling ?? 14 * FT;
  const outline = input.outline && input.outline.length >= 3 ? input.outline : null;
  const round = outline ? isRoundOutline(outline) : false;
  const r = Math.min(input.w, input.d) / 2;
  if (round) {
    k.cyl(r + 0.015, 0.12, { mat: 'matte:#d9d6d0' });
    k.cyl(r, h, { mat: 'matte:#ece9e3' });
    k.cyl(r + 0.02, 0.1, { at: [0, h - 0.1, 0], mat: 'matte:#d9d6d0' });
  } else {
    if (outline) k.slab(outline, h, { mat: 'matte:#ece9e3' });
    else k.box(input.w, h, input.d, { mat: 'matte:#ece9e3', r: 0.004 });
    k.box(input.w + 0.03, 0.12, input.d + 0.03, { mat: 'matte:#d9d6d0', r: 0.004 });
    k.box(input.w + 0.04, 0.1, input.d + 0.04, { at: [0, h - 0.1, 0], mat: 'matte:#d9d6d0', r: 0.004 });
  }
}

function isRoundOutline(outline: Array<[number, number]>): boolean {
  if (outline.length < 8) return false;
  const cx = outline.reduce((a, p) => a + p[0], 0) / outline.length;
  const cz = outline.reduce((a, p) => a + p[1], 0) / outline.length;
  const rs = outline.map(([x, z]) => Math.hypot(x - cx, z - cz));
  const mean = rs.reduce((a, b) => a + b, 0) / rs.length;
  return rs.every((x) => Math.abs(x - mean) < mean * 0.08);
}

/** Potted plant: a planter and a leafy crown sized to the plan footprint; about 5′ unless the name says. */
function plant(k: Kit, w: number, d: number, name: string): void {
  const span = Math.max(Math.min(w, d), 0.3);
  const h = heightFromName(name) ?? (/\btree\b|\bficus\b|\bpalm\b/i.test(name) ? 6 * FT : 4 * FT);
  const pot = Math.min(span * 0.55, 0.45);
  const potH = Math.min(pot * 1.1, 0.5);
  k.lathe([[0.001, 0], [pot * 0.42, 0], [pot * 0.5, potH], [pot * 0.46, potH], [0.001, potH - 0.02]], { mat: 'satin:#2b2b2b' });
  k.rod([0, potH - 0.02, 0], [0, h * 0.55, 0], 0.02, { mat: 'wood:walnut' });
  const crown = span / 2;
  const leaf = 'matte:#3d6b3a';
  const blobs: Array<[number, number, number, number]> = [
    [0, h - crown * 0.8, 0, crown * 0.8],
    [crown * 0.45, h - crown * 1.3, crown * 0.2, crown * 0.6],
    [-crown * 0.4, h - crown * 1.2, -crown * 0.25, crown * 0.65],
    [crown * 0.1, h - crown * 1.5, -crown * 0.45, crown * 0.55],
    [-crown * 0.2, h - crown * 1.6, crown * 0.45, crown * 0.5],
  ];
  for (const [x, y, z, r] of blobs) k.sphere(r, { at: [x, Math.max(y, potH + r * 0.6) - r, z], mat: leaf, squash: 0.85 });
}

function airwall(k: Kit, w: number, d: number, name: string): void {
  if (/\bstack\b/i.test(name)) {
    // Panels stored in their pocket.
    const count = Math.max(2, Math.round(w / (5 * IN)));
    const h = heightFromName(name) ?? 16 * FT;
    k.array(count, [w / count, 0, 0], (p) => p.box((w / count) * 0.8, h, d * 0.95, { at: [-w / 2 + w / count / 2, 0, 0], mat: 'matte:#d8d2c6' }));
    return;
  }
  const h = heightFromName(name) ?? 16 * FT;
  const t = Math.min(d, 5 * IN);
  const panels = Math.max(1, Math.round(w / (4 * FT)));
  const pw = w / panels;
  k.array(panels, [pw, 0, 0], (p) => p.box(pw - 0.004, h, t, { at: [-w / 2 + pw / 2, 0, 0], mat: 'matte:#d8d2c6' }));
  // Top track.
  k.box(w, 3 * IN, t * 1.2, { at: [0, h, 0], mat: 'metal:aluminium' });
}

/** Anything else: its plan outline stood up to the height its name gives (30″ otherwise). */
function generic(k: Kit, input: RecipeInput): void {
  const h = heightFromName(input.name) ?? 30 * IN;
  const outline = input.outline && input.outline.length >= 3 ? input.outline : null;
  if (outline) k.slab(outline, h, { mat: 'matte:#c9ccd1' });
  else k.box(input.w, h, input.d, { mat: 'matte:#c9ccd1' });
}

/**
 * One section of a pipe-and-drape run, `len` long, in its own frame: x runs
 * along the run from 0 to `len`, the drape faces +z. The uprights, bases and
 * top pipe stand behind the cloth, hidden, as a dressed drape line looks.
 * `cuts` are screen holes (x from and to, bottom and top, metres): the drape
 * stops either side, a pleated valance dresses the screen from its top edge
 * up to the drape top, and a pleated skirt runs from its bottom edge to the
 * floor.
 */
export function drapeSection(
  k: Kit,
  len: number,
  h: number,
  cuts: Array<{ x0: number; x1: number; bottom: number; top: number }>,
  ends: { start: boolean; end: boolean },
): void {
  const behind = -0.1; // hardware sits this far behind the cloth
  const hardware = (x: number) =>
    k.group({ at: [x, 0, behind] }, (k) => {
      k.box(0.45, 0.012, 0.3, { at: [0, 0, -0.12], mat: 'metal:#6d7178', r: 0.003 });
      k.cyl(0.02, h - 0.05, { mat: 'metal:silver' });
    });
  if (ends.start) hardware(0);
  if (ends.end) hardware(len);
  k.rod([0, h - 0.07, behind], [len, h - 0.07, behind], 0.016, { mat: 'metal:silver' });
  const sorted = [...cuts].sort((a, b) => a.x0 - b.x0);
  const panel = (x0: number, x1: number, y0: number, y1: number, dress = false) => {
    const w = x1 - x0;
    if (w < 0.03 || y1 - y0 < 0.03) return;
    // Valances and skirts are gathered tighter and hang just proud of the drape.
    const folds = Math.max(1, Math.round(w / (dress ? 0.12 : 0.25)));
    k.group({ at: [(x0 + x1) / 2, y0, dress ? 0.04 : 0] }, (k) =>
      k.drape(w, y1 - y0, { mat: 'fabric:velour', depth: dress ? 0.05 : 0.07, folds }),
    );
  };
  const lap = 2 * IN; // valance and skirt overlap the drape either side
  let x = 0.02;
  for (const c of sorted) {
    const x0 = Math.max(0, c.x0);
    const x1 = Math.min(len, c.x1);
    if (x1 <= x0) continue;
    panel(x, x0, 0.01, h);
    panel(Math.max(0, x0 - lap), Math.min(len, x1 + lap), 0.01, c.bottom - 0.01, true); // skirt
    if (c.top < h - 0.03) panel(Math.max(0, x0 - lap), Math.min(len, x1 + lap), c.top + 0.01, h, true); // valance
    x = x1;
  }
  panel(x, len - 0.02, 0.01, h);
}

/** A screen set into a drape line: surface, black border, the frame behind. */
export function drapeScreen(k: Kit, w: number, bottom: number, top: number): void {
  const h = top - bottom;
  const border = Math.max(0.05, w * 0.02);
  k.box(w, h, 0.04, { at: [0, bottom, -0.02], mat: 'matte:black', r: 0.004 });
  k.box(w - border * 2, h - border * 2, 0.005, { at: [0, bottom + border, 0.002], mat: 'screen:screen', r: 0 });
  // Fast-fold legs behind, down to the floor.
  k.mirrorX((k) => {
    k.box(0.04, top, 0.04, { at: [w / 2 - 0.03, 0, -0.08], mat: 'metal:aluminium', r: 0.004 });
    k.box(0.05, 0.03, 1.0, { at: [w / 2 - 0.03, 0, -0.5], mat: 'metal:aluminium' });
  });
}
