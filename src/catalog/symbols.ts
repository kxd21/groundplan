/**
 * Plan symbols drawn from published specifications.
 *
 * The shared catalog carries what a piece of gear *is* — a Barco UDX is 31in
 * wide and throws from a lens on its front face — and that is enough to draw it.
 * So symbols are generated from category and dimensions rather than lifted out
 * of anyone's drawings.
 *
 * That distinction is the whole point. Symbols harvested from a real plan carry
 * that show with them: the room it was drawn in, the labels around it, the
 * client it belonged to. Those stay on the machine that made them and are never
 * published. A generated symbol carries nothing but the product's own
 * dimensions, which are on the manufacturer's data sheet.
 *
 * Precedence when something is placed:
 *
 *   1. a symbol harvested from the user's own plans   (private, never uploaded)
 *   2. this generated symbol                          (public, same for everyone)
 *   3. a plain sized box                              (last resort)
 *
 * So a shop that has drawn its own Barco keeps its drawing, and a shop that has
 * never seen one still places something that reads as a projector.
 */

import { CATALOG_UNITS_PER_INCH, type CatalogProduct } from './model.js';
import { trussSymbol } from './truss-symbols.js';

/** One outline. Points are `[x0, y0, x1, y1, …]` around the insertion point. */
export interface SymbolPath {
  points: number[];
  closed: boolean;
}

export interface GeneratedSymbol {
  paths: SymbolPath[];
  /** Footprint in logical units, for placement and for the size readout. */
  width: number;
  height: number;
  /** Which rule drew it, so a wrong-looking symbol can be traced. */
  basis: string;
}

const INCH = CATALOG_UNITS_PER_INCH;
const FOOT = 12 * INCH;

/** Default footprints, in inches, for products with no published dimensions. */
const FALLBACK_SIZE: Record<string, [number, number]> = {
  projector: [24, 30],
  screen: [120, 6],
  'flat-panel': [48, 4],
  camera: [10, 14],
  'moving-light': [14, 14],
  'par-light': [10, 10],
  ellipsoidal: [10, 22],
  'light-batten': [48, 6],
  'light-tree': [24, 24],
  'lighting-console': [30, 20],
  speaker: [15, 18],
  subwoofer: [24, 24],
  mixer: [40, 24],
  podium: [24, 20],
  riser: [96, 48],
  stairs: [48, 36],
  truss: [120, 12],
  'truss-base': [30, 30],
  drape: [120, 2],
  'drape-upright': [18, 18],
  lift: [60, 30],
  ladder: [24, 60],
  'table-round': [60, 60],
  'table-rect': [72, 30],
  chair: [18, 18],
  desk: [72, 24],
  person: [22, 18],
  'mic-stand': [24, 24],
  'cable-ramp': [36, 17],
  power: [24, 18],
  stagebox: [19, 14],
  'video-switcher': [19, 9],
  case: [48, 24],
  sign: [14, 4],
  laptop: [14, 10],
  carpet: [96, 144],
  'cross-base': [24, 24],
};

const MM = INCH / 25.4;

/** Marshall CV503 body, from its data sheet: 44 mm wide, 47.95 mm deep. */
const MINI_CAMERA_BODY = { width: 44 * MM, depth: 47.95 * MM };

/**
 * A miniature box camera seen from above, lens forward (+y).
 *
 * Square aluminium body, the M12 lens barrel and its hood standing proud of
 * the front face, and the two connector-guard wings on the back panel —
 * which is how a Marshall CV503 actually reads from above.
 */
function miniCamera(hw: number, hd: number): SymbolPath[] {
  const barrelR = hw * 0.36;
  const barrel = hd * 0.36;
  const wing = hw * 0.16;
  return [
    rect(-hw, -hd, hw, hd),
    // Lens barrel and the wider hood at its tip.
    rect(-barrelR, hd, barrelR, hd + barrel * 0.7),
    rect(-barrelR * 1.25, hd + barrel * 0.7, barrelR * 1.25, hd + barrel),
    // Connector guards on the back panel, with the cable between them.
    rect(-hw, -hd - wing, -hw + wing, -hd),
    rect(hw - wing, -hd - wing, hw, -hd),
    line(0, -hd, 0, -hd - wing * 1.6),
    // Front-face bezel, so the facing reads even at small scale.
    line(-hw, hd - hd * 0.18, hw, hd - hd * 0.18),
  ];
}

function rect(x0: number, y0: number, x1: number, y1: number): SymbolPath {
  return { points: [x0, y0, x1, y0, x1, y1, x0, y1], closed: true };
}

function circle(cx: number, cy: number, r: number, segments = 32): SymbolPath {
  const points: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    points.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return { points, closed: true };
}

function line(x0: number, y0: number, x1: number, y1: number): SymbolPath {
  return { points: [x0, y0, x1, y1], closed: false };
}

/**
 * Draws a product's plan symbol.
 *
 * Every shape is centred on the origin, because that is where a placement's
 * insertion point sits. Conventions follow how this trade already draws: a
 * projector shows its throw direction, a speaker is splayed towards its
 * coverage, a truss shows its bracing.
 */
export function generateSymbol(product: CatalogProduct): GeneratedSymbol {
  // Box truss with known section geometry draws its real chords and webbing.
  const truss = trussSymbol(product);
  if (truss) return truss;

  const category = product.category;
  const fallback = FALLBACK_SIZE[category] ?? [24, 24];

  const width = product.dimensions?.width ?? fallback[0] * INCH;
  const depth = product.dimensions?.depth ?? fallback[1] * INCH;
  const hw = width / 2;
  const hd = depth / 2;

  const paths: SymbolPath[] = [];
  let basis = category;

  switch (category) {
    case 'projector': {
      // Chassis, lens barrel standing proud of the front face, rear vent
      // grille, and a throw arrow. Which way a projector faces is the single
      // most useful thing a plan can say about it; the barrel says where the
      // image leaves from, which is what throw distance is measured to.
      paths.push(rect(-hw, -hd, hw, hd));
      const barrelR = Math.min(hw * 0.22, hd * 0.18);
      const barrelLength = depth * 0.12;
      paths.push(rect(-barrelR, hd, barrelR, hd + barrelLength));
      paths.push(circle(0, hd - barrelR * 1.3, barrelR * 1.15, 24));
      for (let i = 1; i <= 4; i++) {
        const y = -hd + (depth * 0.18 * i) / 5;
        paths.push(line(-hw * 0.6, y, hw * 0.6, y));
      }
      const tip = hd + barrelLength + depth * 0.35;
      paths.push(line(0, hd + barrelLength, 0, tip));
      paths.push(line(-barrelR, tip - barrelR * 1.4, 0, tip));
      paths.push(line(barrelR, tip - barrelR * 1.4, 0, tip));
      break;
    }

    case 'screen': {
      // A screen in plan is its face plus the frame depth behind it.
      paths.push(rect(-hw, -hd, hw, hd));
      paths.push(line(-hw, -hd, hw, -hd));
      break;
    }

    case 'flat-panel': {
      paths.push(rect(-hw, -hd, hw, hd));
      // Stand foot, so it is not confused with a flown panel.
      paths.push(line(-hw * 0.3, hd, hw * 0.3, hd));
      break;
    }

    case 'speaker':
    case 'subwoofer': {
      // Splayed towards coverage — the standard plan convention for a box.
      const front = hw * (category === 'speaker' ? 0.62 : 0.85);
      paths.push({
        points: [-hw, -hd, hw, -hd, front, hd, -front, hd],
        closed: true,
      });
      break;
    }

    case 'moving-light': {
      // Seen from above at home position: the base, the yoke arms at the
      // full width, the head between them, and its front lens.
      paths.push(rect(-hw * 0.72, -hd, hw * 0.72, hd));
      paths.push(rect(-hw, -hd * 0.55, -hw * 0.84, hd * 0.55));
      paths.push(rect(hw * 0.84, -hd * 0.55, hw, hd * 0.55));
      paths.push(rect(-hw * 0.8, -hd * 0.82, hw * 0.8, hd * 0.82));
      paths.push(circle(0, 0, Math.min(hw * 0.5, hd * 0.62), 32));
      paths.push(circle(0, 0, Math.min(hw * 0.3, hd * 0.38), 24));
      break;
    }

    case 'par-light': {
      paths.push(circle(0, 0, Math.min(hw, hd)));
      // Yoke arms, which is how a fixture is told from a plain circle.
      paths.push(line(-hw, -hd * 0.5, -hw, hd * 0.5));
      paths.push(line(hw, -hd * 0.5, hw, hd * 0.5));
      break;
    }

    case 'ellipsoidal': {
      // Barrel plus lens tube: longer than it is wide, pointing forward.
      paths.push(rect(-hw, -hd, hw, hd * 0.2));
      paths.push(rect(-hw * 0.55, hd * 0.2, hw * 0.55, hd));
      break;
    }

    case 'light-batten': {
      paths.push(rect(-hw, -hd, hw, hd));
      const cells = Math.max(2, Math.min(12, Math.round(width / (6 * INCH))));
      for (let i = 1; i < cells; i++) {
        const x = -hw + (width * i) / cells;
        paths.push(line(x, -hd, x, hd));
      }
      break;
    }

    case 'truss': {
      // Chords with X bracing between, at roughly bay spacing.
      paths.push(rect(-hw, -hd, hw, hd));
      const bays = Math.max(1, Math.min(16, Math.round(width / (2 * FOOT))));
      for (let i = 0; i < bays; i++) {
        const x0 = -hw + (width * i) / bays;
        const x1 = -hw + (width * (i + 1)) / bays;
        paths.push(line(x0, -hd, x1, hd));
        paths.push(line(x0, hd, x1, -hd));
      }
      break;
    }

    case 'riser': {
      paths.push(rect(-hw, -hd, hw, hd));
      // Corner ticks read as a deck rather than a plain rectangle.
      const t = Math.min(width, depth) * 0.12;
      paths.push(line(-hw, -hd + t, -hw + t, -hd));
      paths.push(line(hw - t, -hd, hw, -hd + t));
      paths.push(line(-hw, hd - t, -hw + t, hd));
      paths.push(line(hw - t, hd, hw, hd - t));
      break;
    }

    case 'stairs': {
      paths.push(rect(-hw, -hd, hw, hd));
      const treads = Math.max(2, Math.min(10, Math.round(depth / (10 * INCH))));
      for (let i = 1; i < treads; i++) {
        const y = -hd + (depth * i) / treads;
        paths.push(line(-hw, y, hw, y));
      }
      break;
    }

    case 'table-round': {
      paths.push(circle(0, 0, Math.max(hw, hd)));
      break;
    }

    case 'chair': {
      paths.push(rect(-hw, -hd, hw, hd * 0.55));
      // Back rail.
      paths.push(line(-hw, hd * 0.55, hw, hd * 0.55));
      paths.push(rect(-hw, hd * 0.55, hw, hd));
      break;
    }

    case 'podium': {
      paths.push(rect(-hw, -hd, hw, hd));
      // Angled reading surface.
      paths.push(line(-hw, hd * 0.35, hw, hd * 0.35));
      break;
    }

    case 'camera': {
      const label = `${product.name ?? ''} ${product.model ?? ''}`;
      if (/\btripod\b/i.test(label) && Math.min(width, depth) >= 12 * INCH) {
        // A miniature camera on a tripod: what takes floor space is the leg
        // spread, so draw the three legs at full reach, the hub, and the
        // camera itself at its real size with its lens pointing forward.
        const reach = Math.min(hw, hd);
        paths.push(circle(0, 0, reach * 0.07, 16));
        for (const angle of [90, 210, 330]) {
          const a = (angle * Math.PI) / 180;
          const x = Math.cos(a) * reach;
          const y = -Math.sin(a) * reach;
          paths.push(line(0, 0, x, y));
          // Rubber foot at the end of each leg.
          paths.push(circle(x, y, reach * 0.035, 10));
        }
        paths.push(...miniCamera(MINI_CAMERA_BODY.width / 2, MINI_CAMERA_BODY.depth / 2));
        basis = 'camera (mini camera on tripod)';
        break;
      }
      if (Math.max(width, depth) <= 6 * INCH) {
        // A miniature box camera (Marshall CV-series and similar).
        paths.push(...miniCamera(hw, hd));
        basis = 'camera (miniature box camera)';
        break;
      }
      paths.push(rect(-hw, -hd, hw, hd * 0.4));
      paths.push(circle(0, hd * 0.65, Math.min(hw, hd) * 0.35));
      break;
    }

    case 'mixer':
    case 'lighting-console': {
      paths.push(rect(-hw, -hd, hw, hd));
      // Fader bank along the operator edge.
      paths.push(line(-hw * 0.85, hd * 0.45, hw * 0.85, hd * 0.45));
      break;
    }

    case 'lift': {
      paths.push(rect(-hw * 0.6, -hd * 0.6, hw * 0.6, hd * 0.6));
      // Outriggers, which is the footprint that actually matters on a plan.
      paths.push(rect(-hw, -hd, hw, hd));
      break;
    }

    case 'drape':
    case 'drape-upright': {
      if (category === 'drape-upright') {
        paths.push(circle(0, 0, Math.min(hw, hd)));
      } else {
        // A run of drape reads as a wave, the way it is drawn by hand.
        const waves = Math.max(4, Math.min(40, Math.round(width / (INCH * 12))));
        const points: number[] = [];
        for (let i = 0; i <= waves * 4; i++) {
          const t = i / (waves * 4);
          points.push(-hw + width * t, Math.sin(t * waves * Math.PI * 2) * hd);
        }
        paths.push({ points, closed: false });
      }
      break;
    }

    case 'truss-base':
    case 'light-tree': {
      // Base plate with the truss (or tree mast) standing on it.
      paths.push(rect(-hw, -hd, hw, hd));
      const mast = Math.min(hw, hd) * (category === 'light-tree' ? 0.33 : 0.57);
      paths.push(rect(-mast, -mast, mast, mast));
      paths.push(line(-mast, -mast, mast, mast));
      paths.push(line(-mast, mast, mast, -mast));
      break;
    }

    case 'ladder': {
      // Two rails with rungs, as an open step ladder reads from above.
      paths.push(rect(-hw, -hd, hw, hd));
      const rungs = Math.max(3, Math.min(12, Math.round(depth / (INCH * 12))));
      for (let i = 1; i < rungs; i++) {
        const y = -hd + (depth * i) / rungs;
        paths.push(line(-hw, y, hw, y));
      }
      break;
    }

    case 'mic-stand': {
      // Tripod base with the boom arm swung out.
      const radius = Math.min(hw, hd);
      paths.push(circle(0, 0, radius * 0.12, 16));
      for (const angle of [90, 210, 330]) {
        const a = (angle * Math.PI) / 180;
        paths.push(line(0, 0, Math.cos(a) * radius, Math.sin(a) * radius));
      }
      paths.push(line(0, 0, 0, -radius));
      paths.push(circle(0, -radius, radius * 0.08, 12));
      break;
    }

    case 'cable-ramp': {
      // Ramp edges either side of the cable channels.
      paths.push(rect(-hw, -hd, hw, hd));
      paths.push(line(-hw, -hd * 0.5, hw, -hd * 0.5));
      paths.push(line(-hw, hd * 0.5, hw, hd * 0.5));
      for (const x of [-hw * 0.5, 0, hw * 0.5]) paths.push(line(x, -hd * 0.5, x, hd * 0.5));
      break;
    }

    case 'power': {
      // Box with a lightning stroke, the usual power-drop mark.
      paths.push(rect(-hw, -hd, hw, hd));
      paths.push({
        points: [hw * 0.15, -hd * 0.7, -hw * 0.25, hd * 0.05, hw * 0.2, -hd * 0.05, -hw * 0.15, hd * 0.7],
        closed: false,
      });
      break;
    }

    case 'stagebox':
    case 'video-switcher': {
      // Rack unit: front panel along the bottom edge.
      paths.push(rect(-hw, -hd, hw, hd));
      paths.push(line(-hw, hd * 0.75, hw, hd * 0.75));
      break;
    }

    case 'laptop': {
      // Open lid seen from above: the keyboard deck, the hinge line at the
      // back, and the trackpad.
      paths.push(rect(-hw, -hd, hw, hd));
      paths.push(line(-hw, -hd * 0.82, hw, -hd * 0.82));
      paths.push(rect(-hw * 0.86, -hd * 0.62, hw * 0.86, hd * 0.12));
      paths.push(rect(-hw * 0.3, hd * 0.3, hw * 0.3, hd * 0.86));
      break;
    }

    case 'carpet': {
      // Bound edge: an inset border at about 2in, the binding tape.
      paths.push(rect(-hw, -hd, hw, hd));
      const bind = Math.min(2 * INCH, hw * 0.2, hd * 0.2);
      paths.push(rect(-hw + bind, -hd + bind, hw - bind, hd - bind));
      break;
    }

    case 'cross-base': {
      // Four legs in an X with the upright socket at the centre.
      paths.push(line(-hw, -hd, hw, hd));
      paths.push(line(-hw, hd, hw, -hd));
      paths.push(circle(0, 0, Math.min(hw, hd) * 0.12, 16));
      for (const [x, y] of [
        [-hw, -hd],
        [hw, -hd],
        [hw, hd],
        [-hw, hd],
      ] as const) {
        paths.push(circle(x * 0.92, y * 0.92, Math.min(hw, hd) * 0.07, 12));
      }
      break;
    }

    case 'case': {
      paths.push(rect(-hw, -hd, hw, hd));
      paths.push(line(-hw, -hd, hw, hd));
      paths.push(line(-hw, hd, hw, -hd));
      break;
    }

    case 'sign': {
      paths.push(rect(-hw, -hd, hw, hd));
      // Arrow, so its facing is clear.
      paths.push(line(-hw * 0.6, 0, hw * 0.6, 0));
      paths.push({ points: [hw * 0.3, -hd * 0.6, hw * 0.6, 0, hw * 0.3, hd * 0.6], closed: false });
      break;
    }

    case 'person': {
      paths.push(circle(0, hd * 0.4, Math.min(hw, hd) * 0.45));
      paths.push({
        points: [-hw, -hd, hw, -hd, hw * 0.7, hd * 0.1, -hw * 0.7, hd * 0.1],
        closed: true,
      });
      break;
    }

    default: {
      paths.push(rect(-hw, -hd, hw, hd));
      basis = `${category} (generic outline)`;
      break;
    }
  }

  return { paths, width, height: depth, basis };
}

/**
 * Whether a product can be drawn from what the catalog knows.
 *
 * Used to show, in the catalog browser, which products will place as a real
 * shape and which will fall back to a box.
 */
export function canGenerate(product: CatalogProduct): boolean {
  return Boolean(product.dimensions?.width && product.dimensions?.depth) || product.category in FALLBACK_SIZE;
}
