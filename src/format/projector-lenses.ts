/**
 * Projectors and the lenses that go on them, for the lens calculator.
 *
 * Throw ratios are projector-specific: Barco names its TLD+ lenses by the
 * ratio on a reference chip (a "2.0–2.8" lens is 1.87–2.56:1 on a 0.96"
 * WUXGA UDX), so every lens here is listed with the ratio it gives on that
 * projector, from the source noted. Lens shift is the typical range for the
 * zoom lenses; the ultra-short and very long lenses usually shift less, which
 * is why the calculator lets the user overwrite it.
 *
 * Dimensions and brightness match resources/modern-gear.json so a projector
 * placed from the calculator has the same footprint as one placed from the
 * gear library.
 */

import type { Aspect, ShiftLimits } from './projection.js';

export interface LensModel {
  id: string;
  name: string;
  partNumber?: string;
  /** Throw ratio range on this projector. Fixed lenses have min === max. */
  min: number;
  max: number;
  /** Overrides the projector's shift range for this lens. */
  shift?: Partial<ShiftLimits>;
}

export interface ProjectorModel {
  id: string;
  /** Matches the gear-library item, so placement finds the real footprint. */
  gearId?: string;
  name: string;
  native: Aspect;
  resolution: string;
  lumens: number;
  /** Footprint in logical units (tenths of an inch). */
  body: { width: number; depth: number };
  shift: ShiftLimits;
  lenses: LensModel[];
  source: string;
}

const TLD_PLUS_ON_WUXGA_UDX: LensModel[] = [
  { id: 'tld-085-124', name: 'TLD+ ultra short zoom', partNumber: 'R9801414', min: 0.85, max: 1.24 },
  { id: 'tld-116-149', name: 'TLD+ short zoom', partNumber: 'R9862005', min: 1.16, max: 1.49 },
  { id: 'tld-139-187', name: 'TLD+ wide zoom', partNumber: 'R9862010', min: 1.39, max: 1.87 },
  { id: 'tld-187-256', name: 'TLD+ standard zoom', partNumber: 'R9862020', min: 1.87, max: 2.56 },
  { id: 'tld-256-417', name: 'TLD+ long zoom', partNumber: 'R9862030', min: 2.56, max: 4.17 },
  { id: 'tld-417-695', name: 'TLD+ extra long zoom', partNumber: 'R9862040', min: 4.17, max: 6.95 },
  { id: 'tld-693-1030', name: 'TLD+ very long zoom', partNumber: 'R9829997', min: 6.93, max: 10.3 },
];

/** Barco's nominal TLD+ ratios, which are what the 0.9" WQXGA UDX-4K chip sees. */
const TLD_PLUS_ON_UDX_4K: LensModel[] = [
  { id: 'tld-037', name: 'TLD+ 0.37 UST fixed', min: 0.37, max: 0.37 },
  { id: 'tld-065-085', name: 'TLD+ 0.65–0.85 zoom', min: 0.65, max: 0.85 },
  { id: 'tld-080-116', name: 'TLD+ 0.8–1.16 zoom', min: 0.8, max: 1.16 },
  { id: 'tld-125-160', name: 'TLD+ 1.25–1.6 zoom', partNumber: 'R9862005', min: 1.25, max: 1.6 },
  { id: 'tld-150-200', name: 'TLD+ 1.5–2.0 zoom', partNumber: 'R9862010', min: 1.5, max: 2.0 },
  { id: 'tld-200-280', name: 'TLD+ 2.0–2.8 zoom', partNumber: 'R9862020', min: 2.0, max: 2.8 },
  { id: 'tld-280-450', name: 'TLD+ 2.8–4.5 zoom', partNumber: 'R9862030', min: 2.8, max: 4.5 },
  { id: 'tld-450-750', name: 'TLD+ 4.5–7.5 zoom', partNumber: 'R9862040', min: 4.5, max: 7.5 },
  { id: 'tld-750-1150', name: 'TLD+ 7.5–11.5 zoom', partNumber: 'R9829997', min: 7.5, max: 11.5 },
];

const UDX_BODY = { width: 259.8, depth: 326.8 };
/** Barco quotes −100%/+130% vertical and ±40% horizontal in half-image units. */
const UDX_SHIFT: ShiftLimits = { up: 0.65, down: 0.5, side: 0.2 };

export const PROJECTORS: ProjectorModel[] = [
  {
    id: 'barco-udx-4k40',
    gearId: 'gp:projector:barco-udx-4k40',
    name: 'Barco UDX-4K40',
    native: { w: 16, h: 10 },
    resolution: '2560 × 1600 (4K UHD processing)',
    lumens: 37500,
    body: UDX_BODY,
    shift: UDX_SHIFT,
    lenses: TLD_PLUS_ON_UDX_4K,
    source: 'Barco UDX-4K40 manual R5906112, specifications',
  },
  {
    id: 'barco-udx-4k32',
    gearId: 'gp:projector:barco-udx-4k32',
    name: 'Barco UDX-4K32',
    native: { w: 16, h: 10 },
    resolution: '2560 × 1600 (4K UHD processing)',
    lumens: 31000,
    body: UDX_BODY,
    shift: UDX_SHIFT,
    lenses: TLD_PLUS_ON_UDX_4K,
    source: 'Barco UDX manual R5906112; same 0.9" DMD and TLD+ lenses as the 4K40',
  },
  {
    id: 'barco-udx-w22',
    gearId: 'gp:projector:barco-udx-w22',
    name: 'Barco UDX-W22',
    native: { w: 16, h: 10 },
    resolution: '1920 × 1200 (WUXGA)',
    lumens: 21000,
    body: UDX_BODY,
    shift: UDX_SHIFT,
    lenses: TLD_PLUS_ON_WUXGA_UDX,
    source: 'ProjectorCentral UDX-W22 lens list (0.96" WUXGA ratios)',
  },
  {
    id: 'barco-rlm-w14',
    gearId: 'gp:projector:barco-rlm-w14',
    name: 'Barco RLM-W14',
    native: { w: 16, h: 10 },
    resolution: '1920 × 1200 (WUXGA)',
    lumens: 14500,
    body: { width: 248.4, depth: 198.4 },
    // Barco: vertical −70%/+130%, horizontal ±30% (half-image units).
    shift: { up: 0.65, down: 0.35, side: 0.15 },
    lenses: [
      { id: 'tld-067', name: 'TLD+ 0.67 fixed', partNumber: 'R9862000', min: 0.67, max: 0.67 },
      { id: 'tld-117-150', name: 'TLD+ short zoom', partNumber: 'R9862005', min: 1.17, max: 1.5 },
      { id: 'tld-139-189', name: 'TLD+ wide zoom', partNumber: 'R9862010', min: 1.39, max: 1.89 },
      { id: 'tld-189-255', name: 'TLD+ standard zoom', partNumber: 'R9862020', min: 1.89, max: 2.55 },
      { id: 'tld-256-413', name: 'TLD+ long zoom', partNumber: 'R9862030', min: 2.56, max: 4.13 },
      { id: 'tld-417-697', name: 'TLD+ extra long zoom', partNumber: 'R9862040', min: 4.17, max: 6.97 },
      { id: 'tld-692-1021', name: 'TLD+ very long zoom', partNumber: 'R9829997', min: 6.92, max: 10.21 },
    ],
    source: 'Barco RLM-W14 spec sheet; ProjectorCentral lens list',
  },
  {
    id: 'panasonic-pt-rq35k',
    gearId: 'gp:projector:panasonic-pt-rq35k',
    name: 'Panasonic PT-RQ35K',
    native: { w: 16, h: 10 },
    resolution: '3840 × 2400 (quad pixel drive)',
    lumens: 30500,
    body: { width: 235.4, depth: 307.1 },
    shift: { up: 0.55, down: 0.55, side: 0.2 },
    lenses: [
      { id: 'et-d75le95', name: 'ET-D75LE95 UST fixed', partNumber: 'ET-D75LE95', min: 0.364, max: 0.364, shift: { side: 0.12 } },
      { id: 'et-d75le6', name: 'ET-D75LE6 zoom', partNumber: 'ET-D75LE6', min: 0.924, max: 1.1, shift: { up: 0.44, down: 0.44 } },
      { id: 'et-d75le10', name: 'ET-D75LE10 zoom', partNumber: 'ET-D75LE10', min: 1.3, max: 1.67 },
      { id: 'et-d75le20', name: 'ET-D75LE20 zoom', partNumber: 'ET-D75LE20', min: 1.67, max: 2.41 },
      { id: 'et-d75le30', name: 'ET-D75LE30 zoom', partNumber: 'ET-D75LE30', min: 2.4, max: 4.66 },
      { id: 'et-d75le40', name: 'ET-D75LE40 zoom', partNumber: 'ET-D75LE40', min: 4.62, max: 7.38 },
      { id: 'et-d75le8', name: 'ET-D75LE8 zoom', partNumber: 'ET-D75LE8', min: 7.34, max: 13.8 },
    ],
    source: 'Panasonic optional lens guide (4K/WUXGA column) and PT-RQ35K spec page',
  },
];

/** A blank projector the user types a ratio into. */
export const CUSTOM_PROJECTOR_ID = 'custom';

export function projectorById(id: string): ProjectorModel | undefined {
  return PROJECTORS.find((p) => p.id === id);
}

/** The projector's shift limits with any lens-specific override applied. */
export function shiftFor(projector: ProjectorModel, lens?: LensModel): ShiftLimits {
  return { ...projector.shift, ...(lens?.shift ?? {}) };
}
