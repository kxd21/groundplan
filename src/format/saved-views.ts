/**
 * Saved 3D views: named camera angles kept with a plan, for walking a client
 * through the room ("From FOH", "Stage left", "CEO table").
 *
 * They live in the plan's sidecar (companion) and take part in undo with the
 * rest of the plan model. Positions are the 3D view's world metres, so they
 * are only meaningful to that view; the .rv4 never sees them.
 */

export interface SavedView {
  id: string;
  name: string;
  /** Camera position, world metres. */
  position: [number, number, number];
  /** Where the camera looks, world metres. */
  target: [number, number, number];
  /** Vertical field of view, degrees. */
  fov?: number;
  /** When set, the view is from this chair: going to it sits there (seat view). */
  seatId?: number;
  /** Measurements on screen when it was saved; going to the view puts them back. */
  pins?: SavedPin[];
}

/** A kept 3D measurement: two world points, metres. */
export interface SavedPin {
  a: [number, number, number];
  b: [number, number, number];
}

/** Most measurements a plan keeps. */
export const MAX_PINS = 100;

/** Reads a list of measurements, dropping anything damaged. */
export function parsePins(value: unknown): SavedPin[] {
  if (!Array.isArray(value)) return [];
  const out: SavedPin[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const a = triple((raw as Record<string, unknown>).a);
    const b = triple((raw as Record<string, unknown>).b);
    if (a && b) out.push({ a, b });
    if (out.length >= MAX_PINS) break;
  }
  return out;
}

/** Most views a plan keeps; a list longer than this is a slide deck, not a plan. */
export const MAX_SAVED_VIEWS = 50;

const triple = (v: unknown): [number, number, number] | null =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? [v[0], v[1], v[2]] : null;

/** Reads one saved view, or null when it is not one. */
export function parseSavedView(value: unknown): SavedView | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const position = triple(v.position);
  const target = triple(v.target);
  const name = typeof v.name === 'string' ? v.name.trim().slice(0, 80) : '';
  const id = typeof v.id === 'string' && v.id ? v.id.slice(0, 40) : '';
  if (!position || !target || !name || !id) return null;
  return {
    id,
    name,
    position,
    target,
    ...(typeof v.fov === 'number' && Number.isFinite(v.fov) && v.fov > 5 && v.fov < 120 ? { fov: v.fov } : {}),
    ...(typeof v.seatId === 'number' && Number.isSafeInteger(v.seatId) ? { seatId: v.seatId } : {}),
    ...(parsePins(v.pins).length ? { pins: parsePins(v.pins) } : {}),
  };
}

/** Reads a list of saved views, dropping anything damaged and repeated ids. */
export function parseSavedViews(value: unknown): SavedView[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: SavedView[] = [];
  for (const raw of value) {
    const view = parseSavedView(raw);
    if (!view || seen.has(view.id)) continue;
    seen.add(view.id);
    out.push(view);
    if (out.length >= MAX_SAVED_VIEWS) break;
  }
  return out;
}

/** A fresh id for a new view. */
export function newViewId(): string {
  return `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** A view by id, else by name (case ignored). */
export function findSavedView(views: SavedView[], key: string): SavedView | undefined {
  const k = key.trim().toLowerCase();
  return views.find((v) => v.id === key) ?? views.find((v) => v.name.toLowerCase() === k);
}

/** "View 3", or the next free number. */
export function nextViewName(views: SavedView[]): string {
  let n = views.length + 1;
  while (views.some((v) => v.name.toLowerCase() === `view ${n}`)) n++;
  return `View ${n}`;
}
