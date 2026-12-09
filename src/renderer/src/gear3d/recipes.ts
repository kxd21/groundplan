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
import { elevationCategory, nameHeight } from '../elevation-profiles.js';
import { FT, IN, Kit } from './kit.js';

export type GearKind = Category | 'generic';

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
}

/** Height the name gives, in metres, or null. */
export function heightFromName(name: string): number | null {
  const h = nameHeight(name);
  return h == null ? null : (h / UNITS_PER_INCH) * IN;
}

export function gearKind(name: string): GearKind {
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
      podium(k, w, d);
      return true;
    case 'screen':
      screen(k, w, d, name);
      return true;
    case 'flat-panel':
      flatPanel(k, w, d);
      return true;
    case 'speaker':
      speaker(k, w, d);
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
      movingLight(k, w, d);
      return true;
    case 'par-light':
    case 'ellipsoidal':
      fixtureOnStand(k, w, d, kind === 'ellipsoidal');
      return true;
    case 'light-batten':
      batten(k, w, d);
      return true;
    case 'light-tree':
      lightTree(k, w, d);
      return true;
    case 'truss':
      truss(k, w, d, input.trim ?? 16 * FT, name);
      return true;
    case 'truss-base':
      trussTower(k, w, d, input.trim ?? 16 * FT);
      return true;
    case 'drape':
      pipeAndDrape(k, w, d, heightFromName(name) ?? 8 * FT);
      return true;
    case 'drape-upright':
      upright(k, heightFromName(name) ?? 8 * FT);
      return true;
    case 'lift':
      lift(k, w, d);
      return true;
    case 'ladder':
      ladder(k, w, d, heightFromName(name) ?? 8 * FT);
      return true;
    case 'person':
      person(k);
      return true;
    default:
      generic(k, input);
      return true;
  }
}

/* ------------------------------------------------------------------ */

function chair(k: Kit, w: number, d: number, name: string): void {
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

function podium(k: Kit, w: number, d: number): void {
  const pw = w;
  const pd = d;
  const h = 46 * IN;
  k.box(pw, h - 0.06, pd, { mat: 'wood:walnut', r: 0.01 });
  // Slanted reading top, high edge at the back.
  k.group({ at: [0, h - 0.06, 0], rot: [12, 0, 0] }, (k) => k.box(pw + 0.04, 0.03, pd + 0.06, { mat: 'wood:walnut' }));
  k.box(pw - 0.1, h * 0.55, 0.01, { at: [0, h * 0.25, pd / 2], mat: 'satin:#3b3125' });
  // Gooseneck mic.
  k.tube(
    [
      [0.12, h + 0.02, -0.05],
      [0.12, h + 0.2, 0.0],
      [0.06, h + 0.3, 0.12],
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

function subwoofer(k: Kit, w: number, d: number): void {
  const h = Math.min(Math.max(w * 0.85, 20 * IN), 34 * IN);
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

/** The plan draws the fixture body: its length is the barrel, its width the lens. */
function fixtureOnStand(k: Kit, w: number, d: number, leko: boolean): void {
  const top = 6 * FT;
  const len = Math.max(d, 0.15);
  const r = Math.max(w * (leko ? 0.4 : 0.5), 0.05);
  k.tripod(top, Math.max(0.6, Math.min(0.9, len * 1.6)));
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

function lightTree(k: Kit, w: number, d: number): void {
  const top = 9 * FT;
  // The plan draws the T-bar (its length across) and the stand's base.
  k.tripod(top, Math.max(Math.min(w, d), 0.5));
  const bar = w;
  k.rod([-bar / 2, top, 0], [bar / 2, top, 0], 0.02, { mat: 'metal:black' });
  k.array(4, [bar / 4, 0, 0], (k) =>
    k.group({ at: [0, top - 0.25, 0.06], rot: [-25, 0, 0] }, (k) => {
      k.group({ rot: [90, 0, 0] }, (k) => k.cyl(0.08, 0.22, { at: [0, -0.11, 0], mat: 'satin:black' }));
      k.group({ at: [0, 0, 0.115], rot: [90, 0, 0] }, (k) => k.cyl(0.07, 0.004, { mat: 'glow:lamp' }));
    }),
  );
}

/** Box truss: four chords with zig-zag webbing, flown along its long side. */
function truss(k: Kit, w: number, d: number, trim: number, name: string): void {
  const along = Math.max(w, d);
  const across = Math.max(Math.min(w, d), 12 * IN);
  const size = /20\.5/.test(name) ? 20.5 * IN : /16/.test(name) ? 16 * IN : Math.min(across, 20.5 * IN);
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
    // Chain hoists at the ends, up towards the ceiling.
    for (const x of [-along / 2 + size, along / 2 - size]) {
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

function lift(k: Kit, w: number, d: number): void {
  const bw = Math.min(w, 0.8);
  const bd = Math.min(d, 1.4);
  k.box(bw, 0.5, bd, { mat: 'matte:#d9822b', r: 0.02 });
  k.box(0.2, 4, 0.2, { at: [0, 0.5, -bd * 0.2], mat: 'metal:aluminium' });
  k.box(0.7, 0.05, 0.7, { at: [0, 4.4, 0], mat: 'matte:#d9822b' });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.rod([sx * 0.33, 4.45, sz * 0.33], [sx * 0.33, 5.5, sz * 0.33], 0.015, { mat: 'metal:#d9822b' });
  k.mirrorX((k) => k.rod([0.33, 5.5, -0.33], [0.33, 5.5, 0.33], 0.015, { mat: 'metal:#d9822b' }));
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

/** Anything else: its plan outline stood up to the height its name gives (30″ otherwise). */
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

function generic(k: Kit, input: RecipeInput): void {
  const h = heightFromName(input.name) ?? 30 * IN;
  const outline = input.outline && input.outline.length >= 3 ? input.outline : null;
  if (outline) k.slab(outline, h, { mat: 'matte:#c9ccd1' });
  else k.box(input.w, h, input.d, { mat: 'matte:#c9ccd1' });
}

/**
 * One section of a pipe-and-drape run, `len` long, in its own frame: x runs
 * along the run from 0 to `len`, the drape faces +z. `cuts` are screen holes
 * (x from and to, bottom and top, metres): the drape stops either side, a
 * short skirt runs under the screen and a header over it.
 */
export function drapeSection(
  k: Kit,
  len: number,
  h: number,
  cuts: Array<{ x0: number; x1: number; bottom: number; top: number }>,
  ends: { start: boolean; end: boolean },
): void {
  if (ends.start) k.group({ at: [0, 0, 0] }, (k) => upright(k, h));
  if (ends.end) k.group({ at: [len, 0, 0] }, (k) => upright(k, h));
  k.rod([0, h - 0.02, 0], [len, h - 0.02, 0], 0.016, { mat: 'metal:silver' });
  const sorted = [...cuts].sort((a, b) => a.x0 - b.x0);
  const panel = (x0: number, x1: number, y0: number, y1: number) => {
    const w = x1 - x0;
    if (w < 0.03 || y1 - y0 < 0.03) return;
    const folds = Math.max(1, Math.round(w / 0.25));
    k.group({ at: [(x0 + x1) / 2, y0, 0] }, (k) => k.drape(w, y1 - y0, { mat: 'fabric:velour', depth: 0.07, folds }));
  };
  let x = 0.02;
  for (const c of sorted) {
    const x0 = Math.max(0, c.x0);
    const x1 = Math.min(len, c.x1);
    if (x1 <= x0) continue;
    panel(x, x0, 0.03, h - 0.04);
    // Under the screen and over it the drape carries on, gathered less.
    panel(x0, x1, 0.03, c.bottom - 0.02);
    if (c.top < h - 0.1) panel(x0, x1, c.top + 0.02, h - 0.04);
    x = x1;
  }
  panel(x, len - 0.02, 0.03, h - 0.04);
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
