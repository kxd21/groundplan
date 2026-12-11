/**
 * Two-point background calibrate — click two plan points that match a known
 * real length on the site plan, then scale the underlay about that segment.
 */

import type { PlanBackground } from '../../format/companion.js';

export type PlanPoint = { x: number; y: number };

/** Scale and re-centre a background so the segment A→B becomes `knownLength`. */
export function scaleBackgroundToSegment(
  background: PlanBackground,
  a: PlanPoint,
  b: PlanPoint,
  knownLength: number,
): PlanBackground | { error: string } {
  if (!(knownLength > 0)) return { error: 'Enter a known real length greater than zero.' };
  const measured = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(measured > 1e-6)) return { error: 'Click two distinct points on the drawing.' };
  const factor = knownLength / measured;
  if (!(factor > 0.01 && factor < 100)) {
    return { error: 'That scale is out of range. Check the known length.' };
  }
  // Scale about the midpoint of the measured segment so the clicked wall stays put.
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const scaleAbout = (v: number, origin: number) => origin + (v - origin) * factor;
  return {
    ...background,
    x: scaleAbout(background.x, mx),
    y: scaleAbout(background.y, my),
    width: background.width * factor,
    height: background.height * factor,
  };
}

/** The plan area a trace image is fitted into before it is scaled. */
export type PlanBox = { minX: number; minY: number; maxX: number; maxY: number };

/**
 * A picture to trace over, as a plan background: faded under the drawing and
 * fitted inside `box` keeping its shape. `widthPlan` (plan units) sets its real
 * width instead; `left`/`top` (plan units, top edge = larger y) place its
 * top-left corner instead of centring it.
 */
export function traceBackground(
  image: { name: string; dataUrl: string; width: number; height: number },
  box: PlanBox | null,
  options: { opacity?: number; locked?: boolean; widthPlan?: number; left?: number; top?: number } = {},
): PlanBackground {
  const bounds = box ?? { minX: 0, minY: 0, maxX: 4800, maxY: 3600 };
  const plotWidth = Math.max(120, bounds.maxX - bounds.minX);
  const plotHeight = Math.max(120, bounds.maxY - bounds.minY);
  const ratio = image.width > 0 && image.height > 0 ? image.width / image.height : 1;
  let width: number;
  let height: number;
  if (options.widthPlan && options.widthPlan > 0) {
    width = options.widthPlan;
    height = width / ratio;
  } else if (ratio >= plotWidth / plotHeight) {
    width = plotWidth;
    height = plotWidth / ratio;
  } else {
    height = plotHeight;
    width = plotHeight * ratio;
  }
  const x = options.left ?? bounds.minX + (plotWidth - width) / 2;
  const y = options.top != null ? options.top - height : bounds.minY + (plotHeight - height) / 2;
  const opacity = options.opacity ?? 0.4;
  return {
    name: image.name,
    dataUrl: image.dataUrl,
    visible: true,
    opacity: Math.min(1, Math.max(0.05, opacity)),
    x,
    y,
    width,
    height,
    rotation: 0,
    flipX: false,
    flipY: false,
    locked: options.locked ?? true,
    includeInExport: false,
    blendMode: 'normal',
    brightness: 1,
    contrast: 1,
    saturation: 1,
    grayscale: 0,
  };
}
