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

/**
 * Lift ratings from the makers' spec sheets (checked December 2026).
 * Genie Superlift Advantage capacities are at an 18 in load center; a
 * speaker or truss block hung further out from the forks gets less, so the
 * basis says so. Most specific pattern first.
 */
const LIFTS: Array<{ match: RegExp; ratedLb: number; basis: string }> = [
  { match: /\bsla[-\s]?(5|10)\b/i, ratedLb: 1000, basis: 'Genie Superlift Advantage SLA-5/SLA-10: 1,000 lb at an 18 in load center (Genie spec sheet).' },
  { match: /\bsla[-\s]?15\b/i, ratedLb: 800, basis: 'Genie SLA-15: 800 lb at an 18 in load center, 500 lb at 42 in (Genie spec sheet).' },
  { match: /\bsla[-\s]?20\b/i, ratedLb: 800, basis: 'Genie SLA-20: 800 lb at an 18 in load center, 600 lb at 24 in, 350 lb at 42 in (Genie spec sheet).' },
  { match: /\bsla[-\s]?25\b/i, ratedLb: 650, basis: 'Genie SLA-25: 650 lb at an 18 in load center, 450 lb at 24 in, 250 lb at 42 in (Genie spec sheet).' },
  { match: /\b(st[-\s]?2[45]|super ?tower)\b/i, ratedLb: 650, basis: 'Genie ST-25 Super Tower: 650 lb, lifts to 26 ft 6 in (Genie spec).' },
  { match: /\bsumner\b.*\b2010\b|\b2010\b.*\bsumner\b/i, ratedLb: 1000, basis: 'Sumner 2010: 1,000 lb to 11 ft 7 in (Sumner spec).' },
  { match: /\bsumner\b.*\b20(15|20)\b/i, ratedLb: 800, basis: 'Sumner 2015/2020: 800 lb (Sumner spec).' },
  { match: /\bsumner\b.*\b(2025|2112|2118|2124)\b/i, ratedLb: 650, basis: 'Sumner 2025 and 2100 series: 650 lb (Sumner spec).' },
  { match: /\beventer\s*16\b/i, ratedLb: 500, basis: 'Sumner Eventer 16: 500 lb to 16 ft 11 in (Sumner spec).' },
  { match: /\beventer\s*20\b/i, ratedLb: 800, basis: 'Sumner Eventer 20: 800 lb to 20 ft (Sumner spec).' },
  { match: /\beventer\s*25\b/i, ratedLb: 650, basis: 'Sumner Eventer 25: 650 lb to 25 ft (Sumner spec).' },
  { match: /\bsumner\b/i, ratedLb: 650, basis: 'Sumner material lift, taken as its lowest common rating, 650 lb. Check the model plate (2010: 1,000 lb, 2015/2020: 800 lb).' },
];

const LIFT_GENERIC: Rating = {
  ratedLb: 650,
  basis:
    'Genie lift of unknown model, taken as an SLA-25 / ST-25: 650 lb at an 18 in load center, 450 lb at 24 in (Genie spec). Shorter SLA-5/10 carry 1,000 lb, SLA-15/20 800 lb. Name the model to get its own rating.',
};
const LIFT_SCISSOR: Rating = {
  ratedLb: 500,
  basis: 'Genie GS-1930 class scissor lift: 500 lb on the platform, people included (Genie spec). Check the lift’s plate.',
};

/**
 * Truss: total uniformly distributed load by clear span, from makers' load
 * tables (checked December 2026). Spans in feet, loads in pounds, on top of
 * the truss's own weight. Between rows the lower figure is used.
 */
interface TrussTable {
  label: string;
  match: RegExp;
  rows: Array<[spanFt: number, udlLb: number, centerPointLb: number]>;
  source: string;
}
const TRUSS_TABLES: TrussTable[] = [
  {
    label: '20.5 in box truss',
    match: /\b20(\.5)?\s*("|”|in\b|inch)|\b20\.5\b/i,
    rows: [
      [20, 5741, 2870],
      [30, 3715, 1858],
      [40, 2643, 1322],
      [50, 1911, 957],
    ],
    source: 'James Thomas GP 20.5 x 20.5 load table',
  },
  {
    label: '12 in triangle truss',
    match: /\btriangle\b|\bf[23]3\b/i,
    rows: [
      [6.56, 3300, 1323],
      [13.12, 1456, 915],
      [19.68, 1299, 540],
      [26.24, 987, 452],
      [32.8, 771, 353],
      [39.36, 611, 298],
    ],
    source: 'Global Truss F33 load table',
  },
  {
    label: '12 in box truss',
    match: /.*/,
    rows: [
      [6.56, 5747, 4585],
      [13.12, 3861, 2204],
      [19.68, 2564, 1499],
      [26.24, 2044, 1102],
      [32.8, 1548, 882],
      [39.36, 1326, 705],
    ],
    source: 'Global Truss F34 load table',
  },
];

/** The allowed uniform load for a truss of this name over this clear span. */
export function trussCapacity(name: string, spanFt: number): { udlLb?: number; centerPointLb?: number; basis: string } {
  const table = TRUSS_TABLES.find((t) => t.match.test(name))!;
  const assumed = table.match.source === '.*' && !/\b(12|f34)\b/i.test(name) ? ' (size not in its name, so taken as 12 in box)' : '';
  const last = table.rows[table.rows.length - 1]!;
  if (spanFt > last[0] + 1) {
    return {
      basis: `${table.label}${assumed}: ${spanFt.toFixed(0)} ft is longer than the ${table.source} goes (${last[0]} ft). Add a support or check with the maker.`,
    };
  }
  const row = table.rows.find(([span]) => span >= spanFt - 1) ?? last;
  return {
    udlLb: row[1],
    centerPointLb: row[2],
    basis: `${table.label}${assumed} over a ${spanFt.toFixed(0)} ft span: ${row[1].toLocaleString('en-US')} lb spread evenly, ${row[2].toLocaleString('en-US')} lb at the center (${table.source}, row for ${row[0]} ft). The span is the run's length between supports; hoists or lifts must carry it too.`,
  };
}

/** What a kind of thing is rated to carry, by name first, then category. */
export function ratingFor(name: string, category?: Category): Rating | null {
  const n = name.toLowerCase();
  if (category === 'screen' || category === 'flat-panel') return { notASupport: true, basis: 'Not made to carry gear.' };
  if (/scissor|personnel lift|\bgs[-\s]?\d{4}\b|\bawp\b/.test(n)) return LIFT_SCISSOR;
  const lift = LIFTS.find((l) => l.match.test(name));
  if (lift) return { ratedLb: lift.ratedLb, basis: `${lift.basis} Check the lift’s own load chart.` };
  if (category === 'lift' || /genie|superlift|material lift/.test(n)) return LIFT_GENERIC;
  if (/\b(tripod|speaker stand|speaker pole|pole mount|ultimate stand|ts-?80|ts-?100)\b/.test(n)) {
    return { ratedLb: 150, basis: 'Tripod speaker stand, Ultimate Support TS-80B class: 150 lb (maker’s manual). Sandbag it.' };
  }
  if (category === 'riser' || category === 'stairs') {
    return {
      perSqFtLb: 150,
      basis:
        'Portable stage deck: 150 lb per square foot spread evenly, the building-code minimum for portable stages (Wenger StageTek is rated 200). Heavy point loads need spreading.',
    };
  }
  if (category === 'truss' || category === 'truss-base') {
    return { basis: trussCapacity(name, 10).basis };
  }
  if (category === 'drape' || category === 'drape-upright') {
    return { onlyCarries: ['drape', 'drape-upright'], basis: 'Pipe and drape carries fabric only, never gear.' };
  }
  if (category === 'light-tree') {
    return { ratedLb: 100, basis: 'Light tree with no model named: kept to 100 lb of fixtures. Check the stand’s rating.' };
  }
  if (category === 'table-rect' || category === 'table-round' || category === 'desk') {
    return { ratedLb: 150, basis: 'Folding banquet table: keep gear to about 150 lb as a planning figure. Heavy gear goes on a deck.' };
  }
  if (category === 'chair' || category === 'podium' || category === 'door') {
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
      // Box truss runs 4-9 lb a foot; publishedWeightLb knows the common sizes.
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

/** Truss weight a foot, from makers' sheets. */
const TRUSS_LB_PER_FT: Array<[RegExp, number]> = [
  // James Thomas GP 20.5 box: 88 lb per 10 ft section.
  [/\b20(\.5)?\s*("|in|inch)?\s*(x\s*20(\.5)?\s*("|in)?\s*)?(box\s*|circle\s*)?truss|\bgp\s*20/i, 8.8],
  // Global Truss F34 (12 in box): 12.5 kg per 2 m section.
  [/\bf34\b|\b12\s*("|in|inch)?\s*(box\s*|circle\s*)?truss/i, 4.2],
];

/**
 * Da-Lite Fast-Fold Deluxe 16:9 kits (screen, frame, legs, case) by picture
 * height in inches, from Da-Lite's spec sheet shipping weights.
 */
const FASTFOLD_16_9: Array<[number, number]> = [
  [52, 63],
  [58, 71],
  [65, 75],
  [79, 90],
  [92, 94],
  // Heavy Duty Fast-Fold Deluxe (9' x 16' and up), Da-Lite spec sheet.
  [108, 178],
  [126, 195],
  [135, 212],
  [144, 240],
  [162, 261],
];

const feetInches = (text: string): number | undefined => {
  const m = /(\d+)'\s*(?:(\d+)")?/.exec(text);
  return m ? Number(m[1]) * 12 + Number(m[2] ?? 0) : undefined;
};

/**
 * Weights published by the maker, for gear whose library row has none.
 * Returns undefined when the name is not one we have a sheet for.
 */
export function publishedWeightLb(
  item: Pick<SpatialItem, 'name' | 'category' | 'minX' | 'maxX' | 'minY' | 'maxY'>,
): number | undefined {
  const n = item.name;
  const lower = n.toLowerCase();
  // Global Truss Base Plate 3.3S (36 in steel): 96 lb. A tower or tree is its truss plus that plate.
  if (/\b36\s*("|in|inch)\s*(truss\s*)?base(\s*plate)?\b/i.test(n)) {
    if (/\btower\b/i.test(n) && /\b20(\.5)?\s*("|in)/i.test(n)) return Math.round(8 * 8.8 + 96); // 8 ft of 20.5 in box
    if (!/truss\b.*\b(tower|tree)\b/i.test(n)) return 96;
  }
  const tree = /\b12\s*("|in)\s*box\s*truss\s*light\s*tree\s*(\d+)'/i.exec(n);
  if (tree) return Math.round(Number(tree[2]) * 4.2 + 96);
  // Corner blocks: Global Truss F34 corner box 5.6 kg; DuraTruss GP 20.5 6-way block 35 lb.
  if (/truss/.test(lower) && /\b(corner|block)\b/.test(lower) && !/\b(base|tower|tree|lift)\b/.test(lower)) {
    if (/\b20(\.5)?\s*("|in|inch)/i.test(n) || /\bgp\s*20/i.test(n)) return 35;
    if (/\bf34\b|\b12\s*("|in|inch)/i.test(n)) return 12.3;
    return undefined;
  }
  // Velour drape: 16 oz per linear yard on 54 in goods, so 1 lb per 13.5 sq ft, hung flat.
  if (/velour/i.test(n)) {
    const size = /(\d+)'\s*(?:(\d+)")?\s*H\s*x\s*(\d+)'\s*(?:(\d+)")?\s*W/i.exec(n);
    if (size) {
      const h = Number(size[1]) + Number(size[2] ?? 0) / 12;
      const w = Number(size[3]) + Number(size[4] ?? 0) / 12;
      return Math.round(((h * w) / 13.5) * 10) / 10;
    }
  }
  if (/truss/.test(lower) && !/\b(corner|block|base|tower|tree|plate|lift)\b/.test(lower)) {
    const rate = TRUSS_LB_PER_FT.find(([re]) => re.test(n))?.[1];
    if (!rate) return undefined;
    const circle = /(\d+(?:\.\d+)?)\s*ft\s+(full circle|half circle|quarter arc)/i.exec(n);
    if (circle) {
      const share = /full/i.test(circle[2]) ? 1 : /half/i.test(circle[2]) ? 0.5 : 0.25;
      return Math.round(Math.PI * Number(circle[1]) * share * rate);
    }
    const named = /(\d+(?:\.\d+)?)\s*(?:ft|')(?![\w"])/i.exec(n.replace(/^.*?truss/i, ''));
    const lengthFt = named ? Number(named[1]) : Math.max(item.maxX - item.minX, item.maxY - item.minY) / FOOT;
    return lengthFt > 0 ? Math.round(lengthFt * rate) : undefined;
  }
  if (/fast\s*-?fold/i.test(n) && /16:9/.test(n)) {
    const height = feetInches(n.replace(/^.*16:9/, ''));
    if (height == null) return undefined;
    const row = FASTFOLD_16_9.find(([h]) => Math.abs(h - height) <= 2);
    return row?.[1];
  }
  // Chauvet Freedom Flex H4 IP battery uplight: 8.8 lb (Chauvet spec).
  if (/freedom\s*flex\s*h4/i.test(n)) return 8.8;
  return undefined;
}

export function weightOf(item: SpatialItem): Weighed {
  if (item.weightLb != null && item.weightLb > 0) return { weightLb: item.weightLb, estimated: false };
  const published = publishedWeightLb(item);
  if (published != null) return { weightLb: published, estimated: false };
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
  // Room Viewer's "Tripod 6'x6'" is a tripod screen, not a stand.
  if (/\btripod\s+\d+'\s*x\s*\d+'/.test(n)) return 'screen';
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
  // Banquet chairs tuck into each other's footprint round a table.
  if (pair.size === 1 && a.category === 'chair') return true;
  // Boxes of one model stacked or hung together are a line array, not a clash.
  if (pair.size === 1 && (a.category === 'speaker' || a.category === 'subwoofer') && a.name === b.name) return true;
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
  // Something on a deck, a lift's forks, a table, a stand. Truss only stands
  // on lifts, towers and decks: a light hung under it is not holding it up.
  const trussHolder = support.category === 'lift' || support.category === 'truss-base' || support.category === 'riser';
  if (upper.category === 'truss' && !trussHolder) return null;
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

  // Gear hung from truss is held by the truss, not by a lift it happens to be over.
  const onTruss = new Set<number>();
  for (const support of items) {
    if (support.category !== 'truss') continue;
    for (const { item } of carried.get(support.id) ?? []) onTruss.add(item.id);
  }
  for (const support of items) {
    if (support.category !== 'lift') continue;
    const list = carried.get(support.id);
    if (list) carried.set(support.id, list.filter(({ item }) => !onTruss.has(item.id)));
  }

  // Truss sections that touch form one run: its span is the run's length and
  // everything hung on any section loads the run.
  const trusses = items.filter((item) => item.category === 'truss');
  const parent = new Map<number, number>(trusses.map((t) => [t.id, t.id]));
  const root = (id: number): number => {
    let r = id;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(id, r);
    return r;
  };
  for (let i = 0; i < trusses.length; i++) {
    for (let j = i + 1; j < trusses.length; j++) {
      const a = trusses[i]!;
      const b = trusses[j]!;
      const gap = 2 * INCH;
      const touch = a.minX <= b.maxX + gap && b.minX <= a.maxX + gap && a.minY <= b.maxY + gap && b.minY <= a.maxY + gap;
      if (touch && Math.abs(a.bottom - b.bottom) <= 6 * INCH) parent.set(root(a.id), root(b.id));
    }
  }
  const runs = new Map<number, SpatialItem[]>();
  for (const t of trusses) (runs.get(root(t.id)) ?? runs.set(root(t.id), []).get(root(t.id))!).push(t);

  /** The weight an item puts on whatever holds it: itself, plus what it carries if it is truss. */
  const runLoad = new Map<number, { loadLb: number; supports: number }>();
  const supportsOf = (id: number) => items.filter((other) => carried.get(other.id)?.some(({ item }) => item.id === id)).length;
  for (const [key, members] of runs) {
    let load = 0;
    let holders = 0;
    for (const member of members) {
      load += weightOf(member).weightLb ?? 0;
      for (const { item } of carried.get(member.id) ?? []) load += weightOf(item).weightLb ?? 0;
      holders += supportsOf(member.id);
    }
    runLoad.set(key, { loadLb: load, supports: Math.max(1, holders) });
  }

  const loads: LoadReport[] = [];
  const reportedRuns = new Set<number>();
  for (const support of items) {
    const isTruss = support.category === 'truss';
    const members = isTruss ? runs.get(root(support.id)) ?? [support] : [support];
    if (isTruss && reportedRuns.has(root(support.id))) continue;
    const on = members.flatMap((member) => carried.get(member.id) ?? []);
    if (!on.length) continue;
    if (focus && !members.some((m) => focus.has(m.id)) && !on.some(({ item }) => focus.has(item.id))) continue;
    if (isTruss) reportedRuns.add(root(support.id));
    const rating = ratingFor(support.name, support.category);
    let loadLb = 0;
    let unknownWeights = 0;
    const carries = on.map(({ item, how }) => {
      let w = weightOf(item);
      // Truss resting on a lift or tower brings its share of everything hung on its run.
      if (item.category === 'truss' && !isTruss) {
        const share = runLoad.get(root(item.id));
        if (share) w = { weightLb: Math.round(share.loadLb / share.supports), estimated: true };
      }
      if (w.weightLb == null) unknownWeights++;
      else loadLb += w.weightLb;
      return { id: item.id, name: item.name, how, weightLb: w.weightLb, estimated: w.estimated || undefined };
    });
    let ratedLb = rating?.ratedLb;
    let basis = rating?.basis ?? '';
    if (rating?.perSqFtLb) {
      const area = ((support.maxX - support.minX) * (support.maxY - support.minY)) / (FOOT * FOOT);
      ratedLb = Math.round(rating.perSqFtLb * area);
    }
    let name = support.name;
    if (isTruss) {
      const span =
        Math.max(
          Math.max(...members.map((m) => m.maxX)) - Math.min(...members.map((m) => m.minX)),
          Math.max(...members.map((m) => m.maxY)) - Math.min(...members.map((m) => m.minY)),
        ) / FOOT;
      const capacity = trussCapacity(support.name, span);
      ratedLb = capacity.udlLb;
      basis = capacity.basis;
      if (members.length > 1) name = `${support.name} (run of ${members.length}, ${Math.round(span)} ft)`;
    }
    let status: LoadReport['status'];
    let note: string;
    const wrongKind = rating?.onlyCarries ? on.filter(({ item }) => !rating.onlyCarries!.includes(item.category as Category)) : [];
    if (rating?.notASupport) {
      status = 'not-a-support';
      note = `${support.name} is not made to carry gear: ${on.map(({ item }) => item.name).join(', ')}.`;
    } else if (wrongKind.length) {
      status = 'not-rated-for-this';
      note = `${basis} It has ${wrongKind.map(({ item }) => item.name).join(', ')} on it.`;
    } else if (ratedLb != null && loadLb > ratedLb) {
      status = 'over';
      note = `${Math.round(loadLb)} lb on it, over its ${ratedLb.toLocaleString('en-US')} lb. ${basis}`;
    } else if (ratedLb == null && rating) {
      status = 'check-chart';
      note = `${Math.round(loadLb)} lb on it. ${basis}`;
    } else if (unknownWeights) {
      status = 'weights-unknown';
      note = `${unknownWeights} item(s) on it have no known weight${ratedLb != null ? `; the known ${Math.round(loadLb)} lb is within ${ratedLb} lb` : ''}.`;
    } else {
      status = 'ok';
      note = ratedLb != null ? `${Math.round(loadLb)} lb of ${ratedLb.toLocaleString('en-US')} lb. ${basis}` : `${Math.round(loadLb)} lb on it; no rating known for this kind.`;
    }
    loads.push({ id: support.id, name, carries, loadLb: Math.round(loadLb), unknownWeights, ratedLb, status, note });
  }
  const order = { over: 0, 'not-rated-for-this': 1, 'not-a-support': 2, 'check-chart': 3, 'weights-unknown': 4, ok: 5 };
  loads.sort((p, q) => order[p.status] - order[q.status]);
  return { conflicts, loads };
}

/** One line for the plan's warning list: what's wrong, then the fix. */
export interface SpaceWarning {
  kind: 'load' | 'clash';
  /** Items to select when the user clicks the warning. */
  ids: number[];
  text: string;
}

const list = (names: string[]): string => {
  const unique = [...new Set(names)];
  return unique.length > 2 ? `${unique.slice(0, 2).join(', ')} and ${unique.length - 2} more` : unique.join(' and ');
};

/**
 * Warnings worth showing in the app: overloads, gear on something not made
 * for it, and 3D clashes. Charts to check and unknown weights stay with the
 * AI's check_space, where the detail is.
 */
export function spaceWarnings(report: SpatialReport, limit = 50): SpaceWarning[] {
  const out: SpaceWarning[] = [];
  for (const load of report.loads) {
    const ids = [load.id, ...load.carries.map((c) => c.id)];
    const carried = list(load.carries.map((c) => c.name));
    if (load.status === 'over') {
      out.push({
        kind: 'load',
        ids,
        text: `${load.name} holds ${load.loadLb.toLocaleString('en-US')} lb, over its ${load.ratedLb?.toLocaleString('en-US')} lb rating. Lighten it or use a stronger support.`,
      });
    } else if (load.status === 'not-rated-for-this') {
      out.push({ kind: 'load', ids, text: `${load.name} isn't made to hold ${carried}. Put it on a stand or truss.` });
    } else if (load.status === 'not-a-support') {
      out.push({ kind: 'load', ids, text: `${carried} sits on ${load.name}, which can't hold gear. Give it its own stand.` });
    }
  }
  for (const clash of report.conflicts) {
    out.push({
      kind: 'clash',
      ids: [clash.a, clash.b],
      text: `${clash.aName} runs into ${clash.bName}. Move one, or set a height so one sits on or passes over the other.`,
    });
  }
  return out.slice(0, limit);
}
