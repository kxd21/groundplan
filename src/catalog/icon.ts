/**
 * Turning a symbol drawn in a real plan into a publishable icon.
 *
 * An icon for a projector is not proprietary — it is a projector-shaped
 * outline, and everyone benefits from having the same one. A *schematic* is a
 * different thing: the room, the seating, the labels, the client whose show it
 * was. The two live in the same file, so extracting one without the other has
 * to be deliberate rather than assumed.
 *
 * What is kept: closed and open outlines belonging to one instance of the
 * shape, translated so the insertion point is the origin and rotated back to
 * zero.
 *
 * What is dropped, unconditionally:
 *
 *   - every text primitive — labels are where show and client names live
 *   - everything on the annotation layer — dimensions, notes, callouts
 *   - everything belonging to any other object in the drawing
 *   - the source file path, the room, and the plan's own extent
 *
 * `sanitiseIcon` is the only supported way to produce a publishable icon, and
 * `containsNoText` exists so the publishing pipeline can assert the property
 * rather than trust it.
 */

import type { Scene, ScenePrimitive } from '../format/scene.js';
import { walk, type RVDocument } from '../format/rv.js';
import type { SymbolPath } from './symbols.js';

export interface CatalogIcon {
  /** Outlines, centred on the insertion point, in logical units. */
  paths: SymbolPath[];
  width: number;
  height: number;
}

export interface SanitiseResult {
  icon?: CatalogIcon;
  /** Primitives left out, so the publisher can report what was stripped. */
  droppedText: number;
  droppedAnnotation: number;
  reason?: string;
}

/**
 * Extracts one instance of a named shape as a publishable icon.
 *
 * The most detailed instance is used: copies near a room edge are often
 * clipped, and a partial outline would be published for everyone.
 */
export function sanitiseIcon(
  scene: Scene,
  name: string,
  insertion?: { x: number; y: number },
  /**
   * Rotation of each placed shape, radians, keyed by `selectId` — see
   * `shapeAngles`. Without it a shape placed at 30° is published at 30°, with
   * its rotated bounding box as its size, which is how the first catalog came
   * to have tilted chairs and a 6' table 73in by 47in.
   */
  angles?: ReadonlyMap<number, number>,
): SanitiseResult {
  const want = name.trim().toLowerCase();
  const groups = new Map<number, ScenePrimitive[]>();
  let droppedText = 0;
  let droppedAnnotation = 0;

  for (const primitive of scene.primitives) {
    if ((primitive.owner ?? '').trim().toLowerCase() !== want) continue;

    // Both of these are how a client name reaches a published file. The layer
    // is checked first so a dimension — which carries text *and* sits on the
    // annotation layer — is reported as the annotation it is, rather than as a
    // stray label.
    if (primitive.layer === 'annotation') {
      droppedAnnotation++;
      continue;
    }
    if (primitive.text) {
      droppedText++;
      continue;
    }

    const group = groups.get(primitive.selectId);
    if (group) group.push(primitive);
    else groups.set(primitive.selectId, [primitive]);
  }

  // Most detail wins; among equally detailed copies an unrotated one wins, so
  // the outline needs no resampling at all when the plan has one to offer.
  const tilt = (id: number): number => {
    const a = angles?.get(id) ?? 0;
    const turns = Math.abs(a / (2 * Math.PI) - Math.round(a / (2 * Math.PI)));
    return turns < 1e-6 ? 0 : turns;
  };
  let best: ScenePrimitive[] = [];
  let bestId = -1;
  for (const [id, group] of groups) {
    const points = group.reduce((n, p) => n + p.pts.length, 0);
    const bestPoints = best.reduce((n, p) => n + p.pts.length, 0);
    if (points > bestPoints || (points === bestPoints && bestId >= 0 && tilt(id) < tilt(bestId))) {
      best = group;
      bestId = id;
    }
  }

  if (best.length === 0) {
    return { droppedText, droppedAnnotation, reason: `no drawable geometry named "${name}"` };
  }

  // Rotate the chosen copy back to zero about its own centre (or the
  // insertion point), so the icon is the shape as catalogued, not as placed.
  const angle = tilt(bestId) === 0 ? 0 : (angles?.get(bestId) ?? 0);
  if (angle !== 0) {
    let cx = 0;
    let cy = 0;
    if (insertion) {
      cx = insertion.x;
      cy = insertion.y;
    } else {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const primitive of best) {
        for (let i = 0; i < primitive.pts.length; i += 2) {
          x0 = Math.min(x0, primitive.pts[i]);
          x1 = Math.max(x1, primitive.pts[i]);
          y0 = Math.min(y0, primitive.pts[i + 1]);
          y1 = Math.max(y1, primitive.pts[i + 1]);
        }
      }
      cx = (x0 + x1) / 2;
      cy = (y0 + y1) / 2;
    }
    best = best.map((primitive) => ({ ...primitive, pts: rotatePoints(primitive.pts, -angle, cx, cy) }));
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const primitive of best) {
    for (let i = 0; i < primitive.pts.length; i += 2) {
      const x = primitive.pts[i];
      const y = primitive.pts[i + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (!Number.isFinite(minX)) {
    return { droppedText, droppedAnnotation, reason: 'the geometry has no finite extent' };
  }

  // Centre on the insertion point where one is known, so the icon places where
  // it is dropped; otherwise centre on the outline's own middle.
  const originX = insertion?.x ?? (minX + maxX) / 2;
  const originY = insertion?.y ?? (minY + maxY) / 2;

  // A tenth of a logical unit is a hundredth of an inch — finer than anything
  // that was ever drawn, and it keeps binary float noise like 307055220264374
  // out of a file thousands of people download.
  const round = (n: number): number => Math.round(n * 10) / 10;

  const paths: SymbolPath[] = [];
  for (const primitive of best) {
    const points: number[] = [];
    for (let i = 0; i < primitive.pts.length; i += 2) {
      points.push(round(primitive.pts[i] - originX), round(primitive.pts[i + 1] - originY));
    }
    if (points.length >= 4) paths.push({ points, closed: primitive.type === 'polygon' });
  }

  if (paths.length === 0) {
    return { droppedText, droppedAnnotation, reason: 'nothing left after sanitising' };
  }

  return {
    icon: { paths, width: round(maxX - minX), height: round(maxY - minY) },
    droppedText,
    droppedAnnotation,
  };
}

/** Rotates flat `[x, y, …]` points by `angle` radians about `(cx, cy)`, in the scene's y-down frame. */
function rotatePoints(pts: readonly number[], angle: number, cx: number, cy: number): number[] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const out: number[] = new Array(pts.length);
  for (let i = 0; i + 1 < pts.length; i += 2) {
    const dx = pts[i] - cx;
    const dy = pts[i + 1] - cy;
    out[i] = cx + dx * cos - dy * sin;
    out[i + 1] = cy + dx * sin + dy * cos;
  }
  return out;
}

/** Rotation of every placed catalogue shape in a plan, keyed as `ScenePrimitive.selectId`. */
export function shapeAngles(doc: RVDocument): Map<number, number> {
  const angles = new Map<number, number>();
  for (const node of walk(doc)) {
    if (node.cls === 'RVShape' && typeof node.angle === 'number' && Number.isFinite(node.angle)) {
      angles.set(node.id, node.angle);
    }
  }
  return angles;
}

/**
 * Turns an icon that was harvested at an angle back to square.
 *
 * For icons already published or seeded before `sanitiseIcon` knew about
 * rotation, where the plan the shape came from is no longer to hand. Works from
 * the geometry alone: the strongest straight-edge direction is taken as the
 * shape's own axis, and the icon is turned by the smallest angle that squares
 * it — but only when that clearly tightens the bounding box, so round tables,
 * lighting fixtures and other shapes with no dominant edge are left alone.
 *
 * Squaring is only known up to a quarter turn, so a shape that was placed
 * sideways comes back square but may still face sideways.
 *
 * Returns the same object when nothing needed changing.
 */
export function straightenIcon<T extends CatalogIcon>(icon: T): T {
  const bins = new Map<number, number>();
  const edges: Array<{ deg: number; length: number }> = [];
  let total = 0;
  for (const path of icon.paths) {
    const pts = path.points;
    const n = Math.floor(pts.length / 2);
    const last = path.closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const j = (i + 1) % n;
      const dx = pts[j * 2] - pts[i * 2];
      const dy = pts[j * 2 + 1] - pts[i * 2 + 1];
      const length = Math.hypot(dx, dy);
      if (!(length > 0)) continue;
      // Direction folded into a quarter turn, in half-degree bins.
      let deg = ((Math.atan2(dy, dx) * 180) / Math.PI) % 90;
      if (deg < 0) deg += 90;
      const bin = Math.round(deg * 2) % 180;
      bins.set(bin, (bins.get(bin) ?? 0) + length);
      edges.push({ deg, length });
      total += length;
    }
  }
  if (!(total > 0)) return icon;

  // Smooth across neighbouring bins so a hand-drawn edge at 29.5° and 30.5°
  // counts as one direction.
  let bestBin = 0;
  let bestWeight = 0;
  for (let bin = 0; bin < 180; bin++) {
    const w = (bins.get((bin + 179) % 180) ?? 0) + (bins.get(bin) ?? 0) + (bins.get((bin + 1) % 180) ?? 0);
    if (w > bestWeight) {
      bestWeight = w;
      bestBin = bin;
    }
  }
  if (bestWeight / total < 0.35) return icon;

  // Refine to the length-weighted mean of the edges that voted for it, so a
  // shape placed at exactly 30° comes back at exactly 0° rather than 0.4°.
  const centre = bestBin / 2;
  let sum = 0;
  let weight = 0;
  for (const edge of edges) {
    let d = edge.deg - centre;
    if (d > 45) d -= 90;
    if (d < -45) d += 90;
    if (Math.abs(d) <= 1) {
      sum += d * edge.length;
      weight += edge.length;
    }
  }
  let deg = centre + (weight > 0 ? sum / weight : 0);
  if (deg > 45) deg -= 90;
  if (deg <= -45) deg += 90;
  if (Math.abs(deg) < 1) return icon;

  const extent = (paths: SymbolPath[]): { w: number; h: number } => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of paths) {
      for (let i = 0; i + 1 < p.points.length; i += 2) {
        x0 = Math.min(x0, p.points[i]);
        x1 = Math.max(x1, p.points[i]);
        y0 = Math.min(y0, p.points[i + 1]);
        y1 = Math.max(y1, p.points[i + 1]);
      }
    }
    return { w: x1 - x0, h: y1 - y0 };
  };

  const round = (n: number): number => Math.round(n * 10) / 10;
  const angle = (-deg * Math.PI) / 180;
  const paths = icon.paths.map((p) => ({
    ...p,
    points: rotatePoints(p.points, angle, 0, 0).map(round),
  }));
  const before = extent(icon.paths);
  const after = extent(paths);
  if (!(after.w * after.h < 0.95 * before.w * before.h)) return icon;

  return { ...icon, paths, width: round(after.w), height: round(after.h) };
}

/**
 * Asserts that an icon carries no text of any kind.
 *
 * An icon is numbers and nothing else, so any string anywhere in the structure
 * means something leaked. Cheap enough to run over every icon in a release, and
 * the publishing pipeline does exactly that.
 */
export function containsNoText(icon: CatalogIcon): boolean {
  for (const path of icon.paths) {
    if (typeof path.closed !== 'boolean') return false;
    for (const value of path.points) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    }
  }
  return true;
}

/**
 * A last check before an icon is published.
 *
 * Rejects the shapes that are not really product icons: an outline the size of
 * a room is a wall or a seating block that happened to share a name, and
 * publishing it would put a piece of somebody's floor plan in the catalog.
 */
export function isPublishable(icon: CatalogIcon): { ok: boolean; reason?: string } {
  const FOOT = 120;
  if (!containsNoText(icon)) return { ok: false, reason: 'the icon contains non-numeric data' };
  if (icon.paths.length === 0) return { ok: false, reason: 'the icon has no outlines' };
  if (icon.width <= 0 || icon.height <= 0) return { ok: false, reason: 'the icon has no size' };
  if (icon.width > 40 * FOOT || icon.height > 40 * FOOT) {
    return { ok: false, reason: 'the outline is room-sized, so it is probably not a product' };
  }
  const points = icon.paths.reduce((n, p) => n + p.points.length / 2, 0);
  if (points > 4000) {
    return { ok: false, reason: 'the outline has too much detail to be a single product' };
  }
  return { ok: true };
}

/**
 * Screens a symbol's name before it is published.
 *
 * The line is between the technology and the client. `Barco LC w/1.2 Lens`,
 * `DLP 15SX - 2.0` and `6' x 30"` all describe equipment and should be shared
 * exactly as they are — that identity is the useful part, and stripping it
 * would leave a catalog of anonymous boxes. `Meridian Bank Podium` or
 * `Grand Ballroom Riser` names a customer or a venue and must not be.
 *
 * A survey of 400 real plans found 83 distinct symbol names and not one client
 * reference, because these names come from the stock shape catalogue rather
 * than from anything typed for a particular show. So this gate is expected to
 * pass nearly everything; it exists for the custom symbol somebody names after
 * the job they drew it for.
 *
 * Suspect names are flagged for a person to look at, never silently rewritten.
 * Quietly renaming someone's equipment would be its own kind of wrong.
 */
export interface NameScreen {
  safe: boolean;
  reasons: string[];
}

/** Places, organisations and event language — never part of a product name. */
const CLIENT_MARKERS: Array<[RegExp, string]> = [
  [/\b(ballroom|salon|foyer|atrium|pavilion|arena|amphitheat|auditorium)\b/i, 'names a venue space'],
  [/\b(convention|conference cent|hotel|marriott|hilton|hyatt|sheraton|westin|omni|ritz)\b/i, 'names a venue'],
  [/\b(inc\.?|llc|ltd|corp\.?|company|partners|holdings|bank|financial|pharma|airlines)\b/i, 'names an organisation'],
  [/\bbofa\b|\bbank of\b/i, 'names a client'],
  [/\b(19|20)\d{2}\b/, 'carries a year, which usually means one specific show'],
  [/\b(gala|keynote|general session|breakout|awards|kickoff|summit|expo|roadshow)\b/i, 'names an event'],
  [/\b(room|rm)\s*\d+\b/i, 'names a specific room'],
  [/\w's\b/, 'possessive, which usually names a customer'],
];

/** Vocabulary that makes a name clearly about equipment rather than a job. */
const TECHNOLOGY = new RegExp(
  [
    // A dimension pair, e.g. 6' x 30", 18"x18", 4'x4'.
    String.raw`\d+\s*['"′″]?\s*[x×]\s*\d+`,
    String.raw`\b(barco|christie|panasonic|sanyo|epson|nec|sony|dlp|lcd|led|laser|xenon)\b`,
    String.raw`\b(martin|mac|glp|chauvet|etc|elation|robe|solaspot|solaframe|source ?four|leko|par|fresnel)\b`,
    String.raw`\b(shure|sennheiser|yamaha|midas|qsc|jbl|meyer|acoustics)\b`,
    String.raw`\b(chair|table|round|serpentine|square|family|riser|deck|stage|step|truss|scaffold|screen|fastfold)\b`,
    String.raw`\b(projector|monitor|plasma|display|camera|speaker|sub|mixer|console|microphone|mic|lectern|podium)\b`,
    String.raw`\b(door|window|wall|column|post|drape|pipe|light|borderlight|tree|lift|genie|ladder|plant|piano)\b`,
    String.raw`\b(technician|operator|dance ?floor|buffet|bar|stool|bench|counter|cart|rack|case|tent|planter)\b`,
    // Added after a survey flagged these real, entirely generic shapes.
    String.raw`\b(steps?|stairs?|control|dimmer|amp|rigging|motor|hoist|chain|shell|skirt|valance)\b`,
  ].join('|'),
  'i',
);

export function screenIconName(name: string): NameScreen {
  const trimmed = name.trim();
  if (!trimmed) return { safe: false, reasons: ['the name is empty'] };

  const reasons: string[] = [];
  for (const [pattern, reason] of CLIENT_MARKERS) {
    if (pattern.test(trimmed)) reasons.push(reason);
  }

  // A name with no recognisable equipment vocabulary is not necessarily a leak,
  // but it is the shape a one-off custom symbol has, so it gets attention.
  if (reasons.length === 0 && !TECHNOLOGY.test(trimmed)) {
    reasons.push('no recognisable equipment vocabulary. Check it is not job-specific');
  }

  return { safe: reasons.length === 0, reasons };
}


/** Plain names to fall back to when nothing publishable survives a strip. */
const GENERIC_BY_CATEGORY: Record<string, string> = {
  projector: 'Projector',
  screen: 'Projection Screen',
  'flat-panel': 'Flat Panel Display',
  camera: 'Camera',
  'moving-light': 'Moving Light',
  'par-light': 'PAR Fixture',
  ellipsoidal: 'Ellipsoidal Fixture',
  'light-batten': 'LED Batten',
  'light-tree': 'Light Tree',
  'lighting-console': 'Lighting Console',
  speaker: 'Loudspeaker',
  subwoofer: 'Subwoofer',
  mixer: 'Mixing Console',
  podium: 'Podium',
  riser: 'Riser',
  stairs: 'Steps',
  truss: 'Truss',
  'truss-base': 'Truss Base',
  drape: 'Drape',
  'drape-upright': 'Drape Upright',
  lift: 'Lift',
  ladder: 'Ladder',
  'table-round': 'Round Table',
  'table-rect': 'Banquet Table',
  chair: 'Chair',
  desk: 'Counter',
  person: 'Crew Position',
};

export interface GenericName {
  name: string;
  /** True when anything was removed, so the change can be shown to the user. */
  changed: boolean;
  removed: string[];
}

/**
 * Rewrites a name so it describes the equipment and nothing else.
 *
 * Reviewing flagged names by hand does not scale — a queue nobody works is
 * worse than no queue, because it looks like a safeguard while doing nothing.
 * So anything tying a symbol to a customer, a venue, a room or a date is
 * removed automatically, and what remains describes the technology:
 *
 *     "Meridian Bank Podium"           -> "Podium"
 *     "Grand Ballroom Riser"  -> "Riser"
 *     "Spring Gala 2026 Stage" -> "Stage"
 *     "Barco LC w/1.2 Lens"   -> unchanged
 *
 * Where stripping leaves nothing useful, the category's plain name is used, so
 * the result is always readable. Names stay editable in the inventory palette
 * afterwards: this decides the starting point, not the final answer.
 */
export function genericiseName(name: string, category?: string): GenericName {
  const original = name.trim().replace(/\s+/g, ' ');

  // An empty name is not "safe", it is missing. Falling through would publish a
  // nameless product.
  if (!original) {
    return {
      name: (category && GENERIC_BY_CATEGORY[category]) || 'Equipment',
      changed: true,
      removed: ['the name was empty'],
    };
  }

  const removed: string[] = [];
  for (const [pattern, reason] of CLIENT_MARKERS) {
    if (pattern.test(original)) removed.push(reason);
  }
  if (removed.length === 0) return { name: original, changed: false, removed: [] };

  // Rebuilt from an allowlist rather than by deleting the parts that looked
  // wrong. Deleting leaves whatever it failed to recognise, so "Spring Gala 2026
  // Stage" kept the client and became "Spring Gala Stage". Keeping only words
  // that are known equipment vocabulary cannot do that: anything unrecognised
  // is dropped by default, which is the correct bias for a privacy control.
  const tokens = original.split(/\s+/);
  const bareOf = (t: string): string => t.replace(/^[^\w'"′″]+|[^\w'"′″]+$/g, '');

  const kept = tokens
    .filter((token, i) => {
      const bare = bareOf(token);
      if (!bare) return false;

      // A dimension describes the product, so it stays — but only when it is
      // actually a dimension. A bare integer is just as likely to be a year or
      // a room number, which is how "Spring Gala 2026 Stage" kept its year and
      // "Room 402 Chair" kept its room.
      if (/^[x×]$/i.test(bare)) return true;
      if (/\d+\s*['"′″]\s*[x×]?\s*\d*/.test(bare) && /['"′″]/.test(bare)) return true;
      if (/^\d+(\.\d+)?$/.test(bare)) {
        const neighbours = [bareOf(tokens[i - 1] ?? ''), bareOf(tokens[i + 1] ?? '')];
        return neighbours.some((n) => /^[x×]$/i.test(n));
      }

      return TECHNOLOGY.test(bare);
    })
    .join(' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (kept.length >= 3 && TECHNOLOGY.test(kept)) {
    return { name: kept, changed: kept !== original, removed };
  }

  const fallback = (category && GENERIC_BY_CATEGORY[category]) || 'Equipment';
  return { name: fallback, changed: true, removed };
}
