/**
 * Where things are in space, what they clash with, and what they rest on.
 *
 * Prince (Dec 2026): an AI should be able to put any object anywhere in space,
 * know what each piece of gear is, its size and weight, what it collides
 * with, and when a piece of gear is not rated to carry what sits on it (a
 * projector on a drape upright, three line-array boxes on one Genie lift).
 *
 * This works on boxes: a plan footprint plus a bottom and top height. It is a
 * planning check that points at problems, never a sign-off. Ratings are
 * conservative typical figures for the KIND of thing, stated with their basis,
 * so the answer always says "check the maker's load chart" for the real one.
 * Weights come from the item's definition when it has one; otherwise a
 * typical weight for its kind, marked estimated. Unknown stays unknown rather
 * than counting as zero.
 *
 * Units are the plan's: logical units (tenths of an inch) and pounds.
 */

import type { Category } from '../inventory/classify.js';

const FOOT = 120;
const INCH = 10;

export interface SpatialItem {
  id: number;
  name: string;
  category?: Category;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Underside above the floor. */
  bottom: number;
  /** Top above the floor. */
  top: number;
  /** From the item's definition. */
  weightLb?: number;
}

export interface Rating {
  /** Total it may carry, when one figure makes sense for the kind. */
  ratedLb?: number;
  /** Uniform load per square foot (stage decks). */
  perSqFtLb?: number;
  /** Carries nothing but its own kind (drape pipe carries drape). */
  onlyCarries?: Category[];
  /** Not meant to carry gear at all (a chair). */
  notASupport?: boolean;
  basis: string;
}

const LIFT_GENIE: Rating = {
  ratedLb: 650,
  basis: 'Genie Superlift Advantage class material lift, 650 lb at full height (taller models carry less). Check the lift’s own load chart.',
};
const LIFT_SCISSOR: Rating = {
  ratedLb: 500,
  basis: 'Small electric scissor lift platform (Genie GS-1930 class), 500 lb including people. Check the lift’s plate.',
};

/** What a kind of thing is rated to carry, by name first, then category. */
export function ratingFor(name: string, category?: Category): Rating | null {
  const n = name.toLowerCase();
  if (/scissor|personnel lift|gs-?\d{4}/.test(n)) return LIFT_SCISSOR;
  if (category === 'lift' || /genie|superlift|super tower|material lift|sumner/.test(n)) return LIFT_GENIE;
  if (/\b(tripod|speaker stand|speaker pole|pole mount)\b/.test(n)) {
    return { ratedLb: 110, basis: 'Typical tripod speaker stand, about 110 lb. Check the stand’s rating; sandbag it.' };
  }
  if (category === 'riser' || category === 'stairs') {
    return {
      perSqFtLb: 125,
      basis: 'Portable stage deck, 125 lb per square foot uniform load (common decks are rated 125 to 150). Point loads need spreading.',
    };
  }
  if (category === 'truss' || category === 'truss-base') {
    return {
      basis:
        'Truss capacity depends on its size and span: compare the hung weight with the maker’s span/load table, and with the hoists or lifts holding it.',
    };
  }
  if (category === 'drape' || category === 'drape-upright') {
    return { onlyCarries: ['drape', 'drape-upright'], basis: 'Pipe and drape carries fabric only, never gear.' };
  }
  if (category === 'light-tree') {
    return { ratedLb: 100, basis: 'Typical crank-free light tree, about 100 lb of fixtures. Check the stand’s rating.' };
  }
  if (category === 'table-rect' || category === 'table-round' || category === 'desk') {
    return { ratedLb: 150, basis: 'Folding banquet table, kept to 150 lb of gear as a planning figure. Heavy gear goes on a deck.' };
  }
  if (category === 'chair' || category === 'podium' || category === 'screen' || category === 'door') {
    return { notASupport: true, basis: 'Not made to carry gear.' };
  }
  return null;
}

/** A typical weight for a kind of thing, when its definition has none. */
export function typicalWeightLb(item: Pick<SpatialItem, 'name' | 'category' | 'minX' | 'maxX' | 'minY' | 'maxY'>): number | undefined {
  const n = item.name.toLowerCase();
  const lengthFt = Math.max(item.maxX - item.minX, item.maxY - item.minY) / FOOT;
  switch (item.category) {
    case 'projector':
      return /\b(20k|30k|31k|udx|e2|large venue)\b/.test(n) ? 220 : 60;
    case 'screen':
      return 60;
    case 'flat-panel':
      return 60;
    case 'camera':
      return 25;
    case 'moving-light':
      return 70;
    case 'par-light':
      return 15;
    case 'ellipsoidal':
      return 20;
    case 'light-batten':
      return 30;
    case 'speaker':
      // Published box weights for common line arrays; other speakers about 60 lb.
      if (/\bkiva\b/.test(n)) return 31;
      if (/\bk1\b/.test(n)) return 234;
      if (/\bk2\b/.test(n)) return 123;
      if (/\bk3\b/.test(n)) return 95;
      if (/\bleopard\b/.test(n)) return 79;
      if (/\blyon\b/.test(n)) return 150;
      return 60;
    case 'subwoofer':
      return 130;
    case 'mixer':
    case 'lighting-console':
      return 50;
    case 'podium':
      return 80;
    case 'truss':
      // 12 in box truss is about 6 lb a foot.
      return Math.round(lengthFt * 6);
    case 'person':
      return 180;
    case 'chair':
      return 10;
    case 'table-rect':
    case 'table-round':
      return 40;
    case 'ladder':
      return 40;
    default:
      return undefined;
  }
}

export interface Weighed {
  weightLb?: number;
  estimated: boolean;
}

export function weightOf(item: SpatialItem): Weighed {
  if (item.weightLb != null && item.weightLb > 0) return { weightLb: item.weightLb, estimated: false };
  const typical = typicalWeightLb(item);
  return typical == null ? { estimated: false } : { weightLb: typical, estimated: true };
}

function footprintOverlap(a: SpatialItem, b: SpatialItem): number {
  // Shrink by half an inch so items that only touch do not count.
  const w = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) - INCH / 2;
  const h = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) - INCH / 2;
  return w > 0 && h > 0 ? w * h : 0;
}

/** Front/side/rear drawings of an object are not the object in the room. */
const ELEVATION_SYMBOL = /\((sv|fv|rv)\)\s*$/i;

/**
 * The kind of thing, for ratings and weights. Library rows file some gear as
 * "not drawn" (Room Viewer's own stages and projectors), so the name decides
 * where the classifier could not.
 */
export function kindOf(name: string, category?: Category): Category | undefined {
  if (category && category !== 'not-drawn') return category;
  const n = name.toLowerCase();
  if (/\b(stage|deck|riser|platform)\b/.test(n)) return 'riser';
  if (/\b(projector|overhead|lcd panel|35 ?mm)\b/.test(n)) return 'projector';
  if (/\b(speaker|kiva|line array|sub)\b/.test(n)) return 'speaker';
  if (/\b(screen|fastfold)\b/.test(n)) return 'screen';
  if (/\b(truss)\b/.test(n)) return 'truss';
  return category;
}

/** Pairs that share space on purpose. */
function sharesSpaceOnPurpose(a: SpatialItem, b: SpatialItem): boolean {
  const pair = new Set([a.category, b.category]);
  const both = (x: Category, y: Category) => pair.has(x) && pair.has(y);
  if (pair.size === 1 && (a.category === 'riser' || a.category === 'drape' || a.category === 'truss')) return true;
  return (
    both('chair', 'table-round') ||
    both('chair', 'table-rect') ||
    both('chair', 'desk') ||
    both('drape', 'drape-upright') ||
    both('drape', 'screen') ||
    both('truss', 'truss-base') ||
    both('riser', 'stairs') ||
    a.category === 'door' ||
    b.category === 'door' ||
    ELEVATION_SYMBOL.test(a.name) ||
    ELEVATION_SYMBOL.test(b.name)
  );
}

export type Relation = 'rests-on' | 'hangs-from';

/** Does `upper` sit on, or hang from, `support`? */
export function supportRelation(upper: SpatialItem, support: SpatialItem): Relation | null {
  if (upper.id === support.id || !footprintOverlap(upper, support)) return null;
  const tolerance = 6 * INCH;
  // Gear over a lift rides its forks, whatever height it was given (the 3D view draws it so).
  if (support.category === 'lift' && upper.category !== 'lift') return 'rests-on';
  // Something on a deck, a lift's forks, a table, a stand.
  if (Math.abs(upper.bottom - support.top) <= tolerance && support.top > INCH) return 'rests-on';
  // A fixture or speaker hung under truss.
  if ((support.category === 'truss' || support.category === 'light-batten') && Math.abs(upper.top - support.bottom) <= tolerance) {
    return 'hangs-from';
  }
  return null;
}

export interface Conflict {
  a: number;
  b: number;
  aName: string;
  bName: string;
  /** Overlap in plan, square feet. */
  overlapSqFt: number;
  /** How far their heights overlap, feet. */
  verticalFt: number;
  hint: string;
}

export interface LoadReport {
  id: number;
  name: string;
  carries: Array<{ id: number; name: string; how: Relation; weightLb?: number; estimated?: boolean }>;
  loadLb: number;
  /** Items on it whose weight is unknown. */
  unknownWeights: number;
  ratedLb?: number;
  status: 'ok' | 'over' | 'not-rated-for-this' | 'not-a-support' | 'check-chart' | 'weights-unknown';
  note: string;
}

export interface SpatialReport {
  conflicts: Conflict[];
  loads: LoadReport[];
}

const ft = (units: number) => Math.round((units / FOOT) * 100) / 100;

/**
 * Clashes in 3D and loads on supports. Give `focus` to report only on those
 * items (and what touches them); the rest of the plan is still looked at.
 */
export function spatialCheck(items: SpatialItem[], focus?: Set<number>): SpatialReport {
  const conflicts: Conflict[] = [];
  const carried = new Map<number, Array<{ item: SpatialItem; how: Relation }>>();
  const involved = (x: SpatialItem, y: SpatialItem) => !focus || focus.has(x.id) || focus.has(y.id);
  const sorted = [...items].sort((p, q) => p.minX - q.minX);

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j]!;
      if (b.minX >= a.maxX) break;
      const area = footprintOverlap(a, b);
      if (!area) continue;
      const aOnB = supportRelation(a, b);
      const bOnA = supportRelation(b, a);
      if (aOnB) (carried.get(b.id) ?? carried.set(b.id, []).get(b.id)!).push({ item: a, how: aOnB });
      if (bOnA) (carried.get(a.id) ?? carried.set(a.id, []).get(a.id)!).push({ item: b, how: bOnA });
      if (aOnB || bOnA || sharesSpaceOnPurpose(a, b) || !involved(a, b)) continue;
      const vertical = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
      if (vertical <= 2 * INCH) continue;
      const [lower, upper] = a.bottom <= b.bottom ? [a, b] : [b, a];
      const deck = lower.category === 'riser' || lower.category === 'table-rect' || lower.category === 'table-round' || lower.category === 'lift';
      conflicts.push({
        a: a.id,
        b: b.id,
        aName: a.name,
        bName: b.name,
        overlapSqFt: Math.round((area / (FOOT * FOOT)) * 10) / 10,
        verticalFt: ft(vertical),
        hint: deck
          ? `${upper.name} is inside ${lower.name}. If it sits on it, set its height to ${ft(lower.top)} ft (set_elevation).`
          : `Move one of them, or set a height so they pass over each other.`,
      });
    }
  }

  const loads: LoadReport[] = [];
  for (const support of items) {
    const on = carried.get(support.id);
    if (!on?.length) continue;
    if (focus && !focus.has(support.id) && !on.some(({ item }) => focus.has(item.id))) continue;
    const rating = ratingFor(support.name, support.category);
    let loadLb = 0;
    let unknownWeights = 0;
    const carries = on.map(({ item, how }) => {
      const w = weightOf(item);
      if (w.weightLb == null) unknownWeights++;
      else loadLb += w.weightLb;
      return { id: item.id, name: item.name, how, weightLb: w.weightLb, estimated: w.estimated || undefined };
    });
    let ratedLb = rating?.ratedLb;
    if (rating?.perSqFtLb) {
      const area = ((support.maxX - support.minX) * (support.maxY - support.minY)) / (FOOT * FOOT);
      ratedLb = Math.round(rating.perSqFtLb * area);
    }
    let status: LoadReport['status'];
    let note: string;
    const wrongKind = rating?.onlyCarries ? on.filter(({ item }) => !rating.onlyCarries!.includes(item.category as Category)) : [];
    if (rating?.notASupport) {
      status = 'not-a-support';
      note = `${support.name} is not made to carry gear: ${on.map(({ item }) => item.name).join(', ')}.`;
    } else if (wrongKind.length) {
      status = 'not-rated-for-this';
      note = `${rating!.basis} It has ${wrongKind.map(({ item }) => item.name).join(', ')} on it.`;
    } else if (ratedLb != null && loadLb > ratedLb) {
      status = 'over';
      note = `${Math.round(loadLb)} lb on it, over its ${ratedLb} lb. ${rating!.basis}`;
    } else if (ratedLb == null && rating) {
      status = 'check-chart';
      note = `${Math.round(loadLb)} lb on it. ${rating.basis}`;
    } else if (unknownWeights) {
      status = 'weights-unknown';
      note = `${unknownWeights} item(s) on it have no known weight${ratedLb != null ? `; the known ${Math.round(loadLb)} lb is within ${ratedLb} lb` : ''}.`;
    } else {
      status = 'ok';
      note = ratedLb != null ? `${Math.round(loadLb)} lb of ${ratedLb} lb.` : `${Math.round(loadLb)} lb on it; no rating known for this kind.`;
    }
    loads.push({ id: support.id, name: support.name, carries, loadLb: Math.round(loadLb), unknownWeights, ratedLb, status, note });
  }
  const order = { over: 0, 'not-rated-for-this': 1, 'not-a-support': 2, 'check-chart': 3, 'weights-unknown': 4, ok: 5 };
  loads.sort((p, q) => order[p.status] - order[q.status]);
  return { conflicts, loads };
}
