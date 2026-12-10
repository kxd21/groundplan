/**
 * Interface size: how big text, buttons and spacing are drawn, as a page
 * zoom on the window.
 *
 * Every size in the stylesheets is in CSS pixels, so on a large monitor
 * (a 27" at 2560 × 1440, a 1080p screen across the room) the whole UI reads
 * small next to the plan, and on a laptop it is about right. "Auto" picks a
 * zoom from the size of the display the window is on, so text and buttons
 * keep the same proportions to the screen. A fixed size is there for anyone
 * who wants one.
 *
 * Page zoom scales text, padding, borders and hit areas together, which is
 * why it is used instead of re-tuning hundreds of pixel values.
 */

export type UiScaleMode = 'auto' | 90 | 100 | 110 | 125 | 140;

export const UI_SCALE_MODES: UiScaleMode[] = ['auto', 90, 100, 110, 125, 140];

/** Reference work area the stylesheets were tuned on (a 15–16" laptop). */
const BASE_WIDTH = 1600;
const BASE_HEIGHT = 1000;
const AUTO_MIN = 1;
const AUTO_MAX = 1.3;

/**
 * Zoom for a display's work area, in device-independent pixels. Never shrinks
 * below 100% (11 pt is already the smallest text), grows in 5% steps, and
 * follows the shorter side so an ultrawide doesn't blow the UI up.
 */
export function autoUiScale(workWidth: number, workHeight: number): number {
  if (!(workWidth > 0) || !(workHeight > 0)) return 1;
  const raw = Math.min(workWidth / BASE_WIDTH, workHeight / BASE_HEIGHT);
  const stepped = Math.round(raw * 20) / 20;
  return Math.min(AUTO_MAX, Math.max(AUTO_MIN, stepped));
}

export function parseUiScaleMode(value: unknown): UiScaleMode {
  if (value === 'auto') return 'auto';
  const n = typeof value === 'number' ? value : Number(value);
  return (UI_SCALE_MODES as unknown[]).includes(n) ? (n as UiScaleMode) : 'auto';
}

/** Narrowest the layout should get, in CSS pixels, before Auto stops growing. */
export const MIN_LAYOUT_WIDTH = 1280;
export const MIN_LAYOUT_HEIGHT = 760;

/**
 * Zoom for a mode. Auto also respects the window: a small window on a big
 * screen keeps enough room for the toolbar instead of pushing Export off the
 * edge. A fixed size is taken as asked.
 */
export function uiZoomFor(
  mode: UiScaleMode,
  workWidth: number,
  workHeight: number,
  windowWidth = Infinity,
  windowHeight = Infinity,
): number {
  if (mode !== 'auto') return mode / 100;
  const display = autoUiScale(workWidth, workHeight);
  const room = Math.min(windowWidth / MIN_LAYOUT_WIDTH, windowHeight / MIN_LAYOUT_HEIGHT);
  const fit = Math.floor(room * 20) / 20;
  return Math.max(1, Math.min(display, fit));
}
