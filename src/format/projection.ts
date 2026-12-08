/**
 * Projector lens and screen arithmetic for the Calculate panel.
 *
 * Everything here is pure maths on logical units (tenths of an inch), so the
 * renderer can import it without dragging in the parser, and the calculators
 * can move into their own window without taking any app state with them.
 *
 * Two families of question:
 *
 * - **Throw**: how far a lens has to be from the screen for a given image, the
 *   reverse (what image a lens makes from a given spot), where in a zoom range
 *   a position lands, and how far lens shift lets the projector sit off the
 *   image centre.
 * - **Screen**: image size from an aspect ratio, how big the image must be for
 *   the furthest seat (the 4-6-8 rule and AVIXA DISCAS), whether the nearest
 *   seat is too close, and whether the bottom edge clears the audience's heads
 *   while the top still fits under the ceiling.
 *
 * The rules are trade guidance, stated as guidance. DISCAS (ANSI/INFOCOMM
 * V202.01:2016) is quoted for its two published acuity factors: 200 for basic
 * decision making, where the viewing ratio is 200 × the element height as a
 * fraction of the image, and 3438 for analytical decision making, where
 * image height = vertical resolution × farthest viewer ÷ 3438.
 */

import { UNITS_PER_FOOT, UNITS_PER_INCH } from './constants.js';

export interface Aspect {
  w: number;
  h: number;
}

export const SCREEN_ASPECTS: Array<{ id: string; label: string; ratio: Aspect }> = [
  { id: '16:9', label: '16:9', ratio: { w: 16, h: 9 } },
  { id: '16:10', label: '16:10', ratio: { w: 16, h: 10 } },
  { id: '4:3', label: '4:3', ratio: { w: 4, h: 3 } },
  { id: '1.85:1', label: '1.85:1', ratio: { w: 1.85, h: 1 } },
  { id: '2.39:1', label: '2.39:1', ratio: { w: 2.39, h: 1 } },
  { id: '1:1', label: '1:1', ratio: { w: 1, h: 1 } },
];

export const ratioOf = (aspect: Aspect): number => aspect.w / aspect.h;

export interface ImageSize {
  width: number;
  height: number;
  diagonal: number;
}

export type SizeBy = 'diagonal' | 'width' | 'height';

/** Image size from one measurement and the aspect ratio. */
export function imageSize(by: SizeBy, value: number, aspect: Aspect): ImageSize {
  const r = ratioOf(aspect);
  let width: number;
  let height: number;
  if (by === 'width') {
    width = value;
    height = value / r;
  } else if (by === 'height') {
    height = value;
    width = value * r;
  } else {
    height = value / Math.sqrt(r * r + 1);
    width = height * r;
  }
  return { width, height, diagonal: Math.hypot(width, height) };
}

// ---------------------------------------------------------------------------
// Throw
// ---------------------------------------------------------------------------

/**
 * Width of the projector's full raster when it fills a screen.
 *
 * Throw ratios are quoted against the native raster. A 16:10 projector filling
 * a 16:9 screen uses its full width (letterboxed top and bottom), so the
 * raster is as wide as the screen. Filling a 4:3 screen it is height-limited
 * (pillarboxed), so the raster is wider than the screen and needs more throw.
 */
export function rasterWidthFor(screen: { width: number; height: number }, native: Aspect): number {
  return Math.max(screen.width, screen.height * ratioOf(native));
}

/** Screen image size a raster of this width gives on a screen of this aspect. */
export function screenFromRaster(rasterWidth: number, native: Aspect, screenAspect: Aspect): { width: number; height: number } {
  const rasterHeight = rasterWidth / ratioOf(native);
  const width = Math.min(rasterWidth, rasterHeight * ratioOf(screenAspect));
  return { width, height: width / ratioOf(screenAspect) };
}

/** Lens-to-screen distance for a throw ratio. */
export const throwDistance = (rasterWidth: number, ratio: number): number => rasterWidth * ratio;

/** Throw ratio a distance and raster width imply. */
export const throwRatioFor = (distance: number, rasterWidth: number): number =>
  rasterWidth > 0 ? distance / rasterWidth : Infinity;

export interface ZoomReach {
  /** Lens-to-screen distance at the widest end of the zoom. */
  near: number;
  /** Lens-to-screen distance at the longest end of the zoom. */
  far: number;
}

export function zoomReach(rasterWidth: number, lens: { min: number; max: number }): ZoomReach {
  return { near: rasterWidth * lens.min, far: rasterWidth * lens.max };
}

/** Raster widths a lens can make from one distance: widest at min throw. */
export function rasterAtDistance(distance: number, lens: { min: number; max: number }): { largest: number; smallest: number } {
  return { largest: distance / lens.min, smallest: distance / lens.max };
}

export interface LensFit {
  ok: boolean;
  /** 0 = full wide, 1 = full tele; outside 0..1 when the lens cannot reach. */
  zoom: number;
  /** Plain reason when it does not fit. */
  reason?: string;
}

/** Where a throw ratio lands in a lens's zoom, and whether it lands at all. */
export function lensFit(ratio: number, lens: { min: number; max: number }): LensFit {
  const span = lens.max - lens.min;
  const zoom = span > 1e-9 ? (ratio - lens.min) / span : Math.abs(ratio - lens.min) < 0.02 * lens.min ? 0 : ratio < lens.min ? -1 : 2;
  // Fixed lenses: allow 2% for the focus range and how the ratio is rounded.
  const tolerance = span > 1e-9 ? 0.005 : 0.02 * lens.min;
  if (ratio < lens.min - tolerance) return { ok: false, zoom, reason: `needs ${ratio.toFixed(2)}:1, lens starts at ${lens.min.toFixed(2)}:1` };
  if (ratio > lens.max + tolerance) return { ok: false, zoom, reason: `needs ${ratio.toFixed(2)}:1, lens stops at ${lens.max.toFixed(2)}:1` };
  return { ok: true, zoom: Math.min(1, Math.max(0, zoom)) };
}

export interface ShiftLimits {
  /** Image may move up by this fraction of the raster height. */
  up: number;
  /** Image may move down by this fraction of the raster height. */
  down: number;
  /** Image may move left or right by this fraction of the raster width. */
  side: number;
}

export interface ShiftWindow {
  /** Lowest and highest the lens centre may be above the floor. */
  lensLow: number;
  lensHigh: number;
  /** How far left or right of the image centre the lens may be. */
  lensSide: number;
  /** The lens centre when the image is centred on the lens (zero shift). */
  centred: number;
}

/**
 * Where the lens may sit for an image, given lens shift.
 *
 * Shift is quoted as a fraction of the raster height (vertical) or width
 * (horizontal) that the image centre moves away from the lens axis. With the
 * image centre at height C and +U up-shift, the lens can sit as low as C − U·H.
 * Using both axes at once reduces the range on most projectors.
 */
export function shiftWindow(imageCentre: number, raster: { width: number; height: number }, shift: ShiftLimits): ShiftWindow {
  return {
    lensLow: imageCentre - shift.up * raster.height,
    lensHigh: imageCentre + shift.down * raster.height,
    lensSide: shift.side * raster.width,
    centred: imageCentre,
  };
}

/** The vertical shift (fraction of raster height) a lens height needs. Positive is image-up. */
export function shiftNeeded(lensHeight: number, imageCentre: number, rasterHeight: number): number {
  return rasterHeight > 0 ? (imageCentre - lensHeight) / rasterHeight : 0;
}

/** Foot-lamberts on the screen: lumens × gain ÷ image area in square feet. */
export function footLamberts(lumens: number, image: { width: number; height: number }, gain = 1): number {
  const sqft = (image.width / UNITS_PER_FOOT) * (image.height / UNITS_PER_FOOT);
  return sqft > 0 ? (lumens * gain) / sqft : 0;
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export type ViewingRule = 'rule-4' | 'rule-6' | 'rule-8' | 'discas-bdm' | 'discas-adm';

export const VIEWING_RULES: Array<{ id: ViewingRule; label: string; detail: string }> = [
  { id: 'rule-4', label: '4× · detailed', detail: 'Spreadsheets, CAD, fine text: farthest seat within 4 image heights' },
  { id: 'rule-6', label: '6× · presentation', detail: 'Slides and general content: farthest seat within 6 image heights' },
  { id: 'rule-8', label: '8× · video', detail: 'Video and image magnification: farthest seat within 8 image heights' },
  { id: 'discas-bdm', label: 'DISCAS · basic', detail: 'AVIXA basic decision making: viewing ratio = 200 × element height %' },
  { id: 'discas-adm', label: 'DISCAS · analytical', detail: 'AVIXA analytical decision making: image height = resolution × farthest ÷ 3438' },
];

export interface RuleInputs {
  /** BDM: smallest element as a percentage of image height (3 is typical for slides). */
  elementPercent?: number;
  /** ADM: vertical resolution of the content, in lines. */
  verticalResolution?: number;
}

/** The farthest-viewer ratio (distance ÷ image height) a rule allows. */
export function viewingRatio(rule: ViewingRule, inputs: RuleInputs = {}): number {
  switch (rule) {
    case 'rule-4':
      return 4;
    case 'rule-6':
      return 6;
    case 'rule-8':
      return 8;
    case 'discas-bdm':
      return 200 * ((inputs.elementPercent ?? 3) / 100);
    case 'discas-adm':
      return 3438 / Math.max(1, inputs.verticalResolution ?? 1080);
  }
}

/** Smallest image height that serves the farthest seat under a rule. */
export function minimumImageHeight(farthest: number, rule: ViewingRule, inputs: RuleInputs = {}): number {
  return farthest / viewingRatio(rule, inputs);
}

/** Seated eye height above the floor (AVIXA uses 48 in / 1.22 m). */
export const SEATED_EYE = 48 * UNITS_PER_INCH;
/** Standing eye height above the floor. */
export const STANDING_EYE = 66 * UNITS_PER_INCH;
/** Allowance for the head in front: eye to top of head, plus a little. */
export const HEAD_CLEARANCE = 6 * UNITS_PER_INCH;

export interface ScreenCheckInput {
  image: { width: number; height: number };
  /** Distance from the screen to the nearest and farthest seats. */
  closest: number;
  farthest: number;
  /** Bottom of the image above the floor. */
  bottom: number;
  /** Clear ceiling height (or trim height), 0 when unknown. */
  ceiling: number;
  /** Eye height of the audience. */
  eye?: number;
  /** Tiered (raked) seating, where each row sees over the one in front. */
  tiered?: boolean;
  rule: ViewingRule;
  ruleInputs?: RuleInputs;
}

export interface ScreenCheck {
  /** Farthest seat ÷ image height. */
  farthestRatio: number;
  /** Nearest seat ÷ image height. */
  closestRatio: number;
  /** Ratio the selected rule allows. */
  allowedRatio: number;
  minimumHeight: number;
  /** Farthest seat the current image serves under the rule. */
  servesTo: number;
  /** Angle up from the closest seated eye to the top of the image, in degrees. */
  closestTopAngle: number;
  /** Lowest the bottom edge can be and still clear heads in front of the last row. */
  minimumBottom: number;
  top: number;
  /** Tallest image that fits under the ceiling with this bottom height. */
  maximumHeightForCeiling: number;
  warnings: string[];
}

/**
 * Checks a screen against its audience.
 *
 * Closest seat: AVIXA bounds the viewing area so the top of the image is no
 * more than 35 degrees above a seated eye at the front; many planners also use
 * "no closer than 1.5 image heights". Bottom edge: for a flat floor, the view
 * from the back row has to clear the heads of everyone in front, so the image
 * bottom must sit above eye height plus head clearance. On a flat floor that is
 * the familiar "bottom of the image at least 4 ft (seated) / 6–7 ft (standing)".
 */
export function checkScreen(input: ScreenCheckInput): ScreenCheck {
  const { image, closest, farthest, bottom, ceiling } = input;
  const eye = input.eye ?? SEATED_EYE;
  const allowedRatio = viewingRatio(input.rule, input.ruleInputs);
  const minimumHeight = farthest / allowedRatio;
  const top = bottom + image.height;
  const closestTopAngle = closest > 0 ? (Math.atan2(top - eye, closest) * 180) / Math.PI : 90;

  // Head clearance. On a flat floor people see between staggered heads, and
  // the trade rule is that the image bottom sits above the heads in front:
  // eye height plus head clearance (4 ft 6 in seated, 6 ft standing). On a
  // tiered floor each row sees over the one in front, so the bottom edge can
  // come down to the front row's eye height.
  const minimumBottom = input.tiered ? eye : eye + HEAD_CLEARANCE;

  const maximumHeightForCeiling = ceiling > 0 ? Math.max(0, ceiling - bottom) : Infinity;
  const warnings: string[] = [];
  if (image.height < minimumHeight - 0.5) {
    warnings.push('Too small for the back row: use the recommended size, or add delay screens.');
  }
  if (closest > 0 && closest < 1.5 * image.height) {
    warnings.push('The front row is inside 1.5 image heights and will be craning.');
  }
  if (closestTopAngle > 35) {
    warnings.push(`The front row looks up ${closestTopAngle.toFixed(0)}° to the top of the image; AVIXA suggests no more than 35°.`);
  }
  if (bottom < minimumBottom - 0.5) {
    warnings.push('The bottom of the image is below the heads in front: raise it to the lowest bottom edge.');
  }
  if (ceiling > 0 && top > ceiling) {
    warnings.push('The top of the image is above the ceiling: lower the bottom edge or use a smaller screen.');
  }

  return {
    farthestRatio: image.height > 0 ? farthest / image.height : Infinity,
    closestRatio: image.height > 0 ? closest / image.height : Infinity,
    allowedRatio,
    minimumHeight,
    servesTo: image.height * allowedRatio,
    closestTopAngle,
    minimumBottom,
    top,
    maximumHeightForCeiling,
    warnings,
  };
}

/** Rounds an image width up to a size a screen is actually sold in (whole feet, or 0.5 m). */
export function stockScreenWidth(width: number, metric = false): number {
  if (metric) {
    const half = 0.5 * 393.7007874015748;
    return Math.ceil(width / half - 1e-6) * half;
  }
  return Math.ceil(width / UNITS_PER_FOOT - 1e-6) * UNITS_PER_FOOT;
}
