/**
 * How a piece of gear is held up: standing on the floor (a stack, a stand, a
 * tripod, a Genie lift, a tower) or flown (hung from truss, a bumper or a
 * motor). A crew thinks of a ground-stacked Kiva and a flown Kiva as two
 * different jobs, with different hardware and different people, so the
 * inventory and the Gear tab keep them apart.
 *
 * The name decides, because the name is what reaches the plan: the elevation
 * and 3D views read the same words to draw a stack on the floor or a hang at
 * trim. Where the name says nothing, each kind of gear has the usual answer:
 * line arrays fly and other speakers stand on the floor; fast-folds and
 * tripod screens, displays on stands, cameras, uplights, light trees,
 * pipe-and-drape, lifts and towers stand on the floor; truss flies. Gear
 * that is just as often either (moving lights, lekos, projectors) is left
 * unsaid until its name says.
 */

import { classify, type Category } from './classify.js';

export type Mounting = 'ground' | 'flown';

export const MOUNTING_LABELS: Record<Mounting, string> = {
  ground: 'Ground supported',
  flown: 'Flown',
};

/** Line-array PA (L-Acoustics Kiva, K2, Kara, VTX, LEOPARD…): flown unless the name says otherwise. */
export const LINE_ARRAY = /\bkiva\b|\bkara\b|\bk[123]\b|\bvtx\b|\bleopard\b|\bhdl\b|line\s*array/i;

/** Words that put gear on the floor. */
const GROUND =
  /\bground[\s-]*(stack(ed)?|support(ed)?)?\b|\bstack(ed)?\b|\bfloor\b|\bon\s+(a\s+)?(stand|sticks?|sub(woofer)?s?|tripod|lift|deck|stage)\b|\btripod\b|\bpole[\s-]*mount(ed)?\b|\bspeaker\s*stand\b|\btotem\b|\bgenie\b|\blift\b|\btower\b|\bbase\b/i;

/** Words that hang it. */
const FLOWN =
  /\bon\s+(the\s+|a\s+)?(truss|pipe|grid|batten)\b|\bkabuki\b|\bwall[\s-]*mount(ed)?\b|\bceiling[\s-]*mount(ed)?\b|\bflown\b|\bfly(ing)?\b|\brigged\b|\bhung\b|\bhang(ing)?\b|\btruss[\s-]*mount(ed)?\b|\bc[\s-]*clamp\b|\bclamp(ed)?\b|\byoke[\s-]*mount(ed)?\b|\bbumper\b|\bfly[\s-]*bar\b|\bmotor\b|\bhoist\b|\bbridle\b|\bpipe[\s-]*mount(ed)?\b/i;

/** Gear for which floor versus flown is a real question. */
const APPLIES = new Set<Category>([
  'screen',
  'flat-panel',
  'camera',
  'drape',
  'drape-upright',
  'speaker',
  'subwoofer',
  'moving-light',
  'ellipsoidal',
  'par-light',
  'light-batten',
  'light-tree',
  'projector',
  'truss',
  'truss-base',
  'lift',
]);

/** The usual answer when the name says nothing. */
const DEFAULT: Partial<Record<Category, Mounting>> = {
  // Fast-folds and tripod screens stand on legs; a flown screen says so.
  screen: 'ground',
  'flat-panel': 'ground',
  camera: 'ground',
  drape: 'ground',
  'drape-upright': 'ground',
  'par-light': 'ground',
  subwoofer: 'ground',
  'light-tree': 'ground',
  'truss-base': 'ground',
  lift: 'ground',
  truss: 'flown',
};

/**
 * Ground supported or flown, or null where the question doesn't apply (a
 * chair) or the name doesn't say and either is usual (a moving light).
 */
export function mountingOf(item: { name: string; category?: Category | string | null }): Mounting | null {
  let category = item.category as Category | undefined | null;
  if (!category || category === 'not-drawn') category = classify(item.name).category;
  // A rigging motor or a bumper is itself flying hardware, whatever it is filed as.
  const name = item.name;
  // Room Viewer files tripod screens and projection stands with no drawing category.
  if ((!category || category === 'not-drawn') && /\btripod\b|\bscreen\b|\bprojection\s+stand\b/i.test(name)) category = 'screen';
  if (!category || !APPLIES.has(category)) {
    if (/\b(chain\s*)?motor\b|\bhoist\b|\bbumper\b|\bfly[\s-]*bar\b/i.test(name)) return 'flown';
    return null;
  }
  // "Ground stack" beats "Kiva": the name said so on purpose.
  if (GROUND.test(name) && !/\bflown\b|\brigged\b|\bhung\b/i.test(name)) return 'ground';
  if (FLOWN.test(name)) return 'flown';
  if (category === 'speaker') return LINE_ARRAY.test(name) ? 'flown' : 'ground';
  return DEFAULT[category] ?? null;
}

/** Sort key: ground first (it goes in first), then flown, then unsaid. */
export function mountingRank(mounting: Mounting | null): number {
  return mounting === 'ground' ? 0 : mounting === 'flown' ? 1 : 2;
}
