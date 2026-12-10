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
  'light-tree': [36, 36],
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
  airwall: [192, 4],
  'airwall-pass-door': [48, 4],
  'airwall-stack': [96, 48],
  'roll-door': [130, 26],
  'sectional-door': [118, 120],
  laptop: [14, 10],
  carpet: [96, 144],
  'cross-base': [24, 24],
  'floor-stand': [50, 20],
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

function roundRect(x0: number, y0: number, x1: number, y1: number, r: number, steps = 4): SymbolPath {
  const rr = Math.max(0, Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2));
  if (rr <= 0) return rect(x0, y0, x1, y1);
  const points: number[] = [];
  const corner = (cx: number, cy: number, from: number) => {
    for (let i = 0; i <= steps; i++) {
      const a = ((from + (90 * i) / steps) * Math.PI) / 180;
      points.push(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
  };
  corner(x1 - rr, y0 + rr, 270);
  corner(x1 - rr, y1 - rr, 0);
  corner(x0 + rr, y1 - rr, 90);
  corner(x0 + rr, y0 + rr, 180);
  return { points, closed: true };
}

/** A row of evenly spaced items across [x0, x1], centred in each cell. */
function spread(count: number, x0: number, x1: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(x0 + ((x1 - x0) * (i + 0.5)) / count);
  return out;
}

/** A grid of small key/pad squares filling a box, with a gap between them. */
function keyGrid(x0: number, y0: number, x1: number, y1: number, cols: number, rows: number, gap = 0.18): SymbolPath[] {
  const out: SymbolPath[] = [];
  const cw = (x1 - x0) / cols;
  const ch = (y1 - y0) / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const gx = cw * gap * 0.5;
      const gy = ch * gap * 0.5;
      out.push(rect(x0 + c * cw + gx, y0 + r * ch + gy, x0 + (c + 1) * cw - gx, y0 + (r + 1) * ch - gy));
    }
  }
  return out;
}

/** Rack chassis seen from above: ears, body, front connector row, top vents. */
function rackChassis(hw: number, hd: number, opts: { connectors: number; vents?: boolean; screen?: boolean }): SymbolPath[] {
  const out: SymbolPath[] = [];
  const ear = hw * 0.045;
  // Rack ears stand out at the front edge only, like a real 19in unit.
  out.push(rect(-hw + ear, -hd, hw - ear, hd));
  out.push(rect(-hw, hd - hd * 0.16, -hw + ear, hd));
  out.push(rect(hw - ear, hd - hd * 0.16, hw, hd));
  // Front panel.
  const panel = hd - Math.min(hd * 0.22, hw * 0.08);
  out.push(line(-hw + ear, panel, hw - ear, panel));
  const r = Math.min((hd - panel) * 0.32, (hw * 1.6) / opts.connectors / 2.6);
  for (const x of spread(opts.connectors, -hw * 0.78, hw * (opts.screen ? 0.35 : 0.78))) {
    out.push(circle(x, (panel + hd) / 2, r, 10));
  }
  if (opts.screen) out.push(rect(hw * 0.45, panel + (hd - panel) * 0.2, hw * 0.8, hd - (hd - panel) * 0.2));
  if (opts.vents !== false) {
    for (const y of spread(5, -hd * 0.8, -hd * 0.2)) out.push(line(-hw * 0.5, y, hw * 0.5, y));
  }
  return out;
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
      // Chassis with rounded corners, lens barrel with its focus rings
      // standing proud of the front face, side intake slots, the rear
      // control panel, levelling feet, and a throw arrow. Which way a
      // projector faces is the single most useful thing a plan says about it.
      const corner = Math.min(hw, hd) * 0.12;
      paths.push(roundRect(-hw, -hd, hw, hd, corner));
      const barrelR = Math.min(hw * 0.22, hd * 0.18);
      const barrelLength = depth * 0.12;
      const lensX = -hw * 0.25;
      paths.push(rect(lensX - barrelR, hd, lensX + barrelR, hd + barrelLength));
      paths.push(line(lensX - barrelR, hd + barrelLength * 0.4, lensX + barrelR, hd + barrelLength * 0.4));
      paths.push(line(lensX - barrelR, hd + barrelLength * 0.7, lensX + barrelR, hd + barrelLength * 0.7));
      paths.push(circle(lensX, hd - barrelR * 1.3, barrelR * 1.15, 24));
      // Intake slots down both sides.
      for (const y of spread(6, -hd * 0.7, hd * 0.5)) {
        paths.push(line(-hw * 0.94, y, -hw * 0.78, y));
        paths.push(line(hw * 0.78, y, hw * 0.94, y));
      }
      // Rear control panel and exhaust grille.
      paths.push(rect(hw * 0.2, -hd * 0.92, hw * 0.65, -hd * 0.72));
      for (const x of spread(5, -hw * 0.65, hw * 0.05)) paths.push(line(x, -hd * 0.92, x, -hd * 0.6));
      // Levelling feet.
      const foot = Math.min(hw, hd) * 0.06;
      for (const [x, y] of [[-hw * 0.82, -hd * 0.82], [hw * 0.82, -hd * 0.82], [-hw * 0.82, hd * 0.82], [hw * 0.82, hd * 0.82]]) {
        paths.push(circle(x, y, foot, 10));
      }
      const tip = hd + barrelLength + depth * 0.35;
      paths.push(line(lensX, hd + barrelLength, lensX, tip));
      paths.push(line(lensX - barrelR, tip - barrelR * 1.4, lensX, tip));
      paths.push(line(lensX + barrelR, tip - barrelR * 1.4, lensX, tip));
      break;
    }

    case 'screen': {
      // Viewing surface along the front, frame depth behind it, and the
      // legs and rear braces a fast-fold stands on.
      paths.push(rect(-hw, -hd, hw, hd));
      paths.push(line(-hw, hd * 0.6, hw, hd * 0.6));
      const leg = Math.min(hd * 0.9, hw * 0.06);
      for (const x of [-hw + leg, hw - leg]) {
        paths.push(circle(x, 0, leg * 0.5, 10));
        paths.push(line(x, 0, x, -hd));
      }
      if (width > 6 * FOOT) paths.push(line(0, hd * 0.6, 0, -hd));
      break;
    }

    case 'flat-panel': {
      // Thin panel, the VESA mount behind it, and the stand's foot.
      const panel = Math.min(hd * 0.45, 3 * INCH);
      paths.push(roundRect(-hw, hd - panel * 2, hw, hd, panel * 0.4));
      paths.push(rect(-hw * 0.18, hd - panel * 2 - panel, hw * 0.18, hd - panel * 2));
      paths.push(rect(-hw * 0.35, -hd, hw * 0.35, -hd + Math.min(hd * 0.5, 6 * INCH)));
      paths.push(line(0, -hd + Math.min(hd * 0.5, 6 * INCH), 0, hd - panel * 3));
      break;
    }

    case 'speaker':
    case 'subwoofer': {
      if (category === 'subwoofer') {
        // Square box, inner cabinet wall, front ports and the pole socket.
        paths.push(roundRect(-hw, -hd, hw, hd, Math.min(hw, hd) * 0.06));
        const wall = Math.min(hw, hd) * 0.1;
        paths.push(rect(-hw + wall, -hd + wall, hw - wall, hd - wall));
        for (const x of [-hw * 0.6, hw * 0.6]) paths.push(rect(x - hw * 0.15, hd - wall * 2.2, x + hw * 0.15, hd - wall));
        paths.push(circle(0, 0, Math.min(hw, hd) * 0.12, 16));
        break;
      }
      const speakerLabel = `${product.name ?? ''} ${product.model ?? ''}`;
      if (/\bevox\b|column (array|speaker|system)|\bmaui\b|\bl1 pro\b/i.test(speakerLabel)) {
        // Column system from above: the sub as the footprint, its grille at
        // the front (+y) and hand-holds at the sides, the slim column on its
        // pole above it, with the column's own grille line.
        const r = Math.min(hw, hd) * 0.08;
        paths.push(roundRect(-hw, -hd, hw, hd, r));
        paths.push(line(-hw * 0.9, hd * 0.86, hw * 0.9, hd * 0.86));
        for (const x of [-hw, hw * 0.9]) paths.push(rect(x, -hd * 0.25, x + hw * 0.1, hd * 0.05));
        const cw = Math.min(hw * 0.45, hd * 0.4);
        paths.push(roundRect(-cw, -cw * 0.5, cw, cw * 1.1, cw * 0.15));
        paths.push(line(-cw * 0.85, cw * 0.95, cw * 0.85, cw * 0.95));
        paths.push(circle(0, cw * 0.25, cw * 0.28, 12));
        break;
      }
      if (/\bkiva\b|\bkara\b|\bk[123]\b|line ?array|\bla-?\d|\bleopard\b|\bvera\b/i.test(speakerLabel)) {
        // Line-array cabinet from above: trapezoid box (wide at the grille,
        // +y), rigging rails down each side, the grille and the two woofers
        // either side of the central waveguide.
        const back = hw * 0.78;
        paths.push({ points: [-back, -hd, back, -hd, hw, hd, -hw, hd], closed: true });
        paths.push(line(-hw * 0.95, hd * 0.86, hw * 0.95, hd * 0.86));
        for (const sx of [-1, 1]) {
          paths.push({ points: [sx * back * 0.98, -hd, sx * back * 0.9, -hd, sx * hw * 0.92, hd * 0.8, sx * hw * 0.99, hd * 0.8], closed: true });
          paths.push(circle(sx * hw * 0.5, hd * 0.45, Math.min(hw * 0.22, hd * 0.3), 16));
        }
        paths.push(rect(-hw * 0.08, -hd * 0.2, hw * 0.08, hd * 0.86));
        break;
      }
      // Splayed towards coverage, the standard plan convention for a box,
      // with the inner wall, grille line and side handles.
      const front = hw * 0.62;
      paths.push({ points: [-hw, -hd, hw, -hd, front, hd, -front, hd], closed: true });
      const k = 0.86;
      paths.push({ points: [-hw * k, -hd * k, hw * k, -hd * k, front * k, hd * 0.8, -front * k, hd * 0.8], closed: true });
      paths.push(line(-front * 0.95, hd * 0.9, front * 0.95, hd * 0.9));
      const hx = (hw + front) / 2;
      paths.push(rect(-hx - hw * 0.02, -hd * 0.15, -hx + hw * 0.1, hd * 0.15));
      paths.push(rect(hx - hw * 0.1, -hd * 0.15, hx + hw * 0.02, hd * 0.15));
      paths.push(circle(0, -hd * 0.2, Math.min(hw, hd) * 0.1, 12));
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
      const r = Math.min(hw, hd);
      paths.push(circle(0, 0, r * 0.88));
      paths.push(circle(0, 0, r * 0.7));
      // LED array.
      paths.push(circle(0, 0, r * 0.1, 10));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        paths.push(circle(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42, r * 0.1, 10));
      }
      // Yoke arms and their knobs, which is how a fixture is told from a circle.
      paths.push(rect(-hw, -hd * 0.12, -hw * 0.88, hd * 0.12));
      paths.push(rect(hw * 0.88, -hd * 0.12, hw, hd * 0.12));
      break;
    }

    case 'ellipsoidal': {
      // Lamp cap, reflector body, shutter assembly with its four handles,
      // gel frame slot, then the lens tube pointing forward.
      paths.push(roundRect(-hw * 0.7, -hd, hw * 0.7, -hd * 0.55, hw * 0.2));
      paths.push(rect(-hw * 0.85, -hd * 0.55, hw * 0.85, hd * 0.1));
      paths.push(rect(-hw, -hd * 0.25, -hw * 0.85, -hd * 0.12));
      paths.push(rect(hw * 0.85, -hd * 0.25, hw, -hd * 0.12));
      paths.push(rect(-hw, -hd * 0.05, -hw * 0.85, hd * 0.06));
      paths.push(rect(hw * 0.85, -hd * 0.05, hw, hd * 0.06));
      paths.push(rect(-hw * 0.55, hd * 0.1, hw * 0.55, hd));
      paths.push(line(-hw * 0.7, hd * 0.82, hw * 0.7, hd * 0.82));
      paths.push(line(-hw * 0.55, hd * 0.45, hw * 0.55, hd * 0.45));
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
      // Frame rail inside the deck and the leg sockets at each corner, which
      // is how a stage deck reads on a plan.
      const rail = Math.min(width, depth) * 0.04;
      paths.push(rect(-hw + rail, -hd + rail, hw - rail, hd - rail));
      const leg = Math.min(width, depth) * 0.05;
      const inset = rail + leg;
      for (const [x, y] of [[-hw + inset, -hd + inset], [hw - inset, -hd + inset], [-hw + inset, hd - inset], [hw - inset, hd - inset]]) {
        paths.push(rect(x - leg / 2, y - leg / 2, x + leg / 2, y + leg / 2));
      }
      if (Math.max(width, depth) >= 6 * FOOT) {
        // Centre support on long decks.
        if (width >= depth) paths.push(line(0, -hd + rail, 0, hd - rail));
        else paths.push(line(-hw + rail, 0, hw - rail, 0));
      }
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
      // Seat with rounded front edge, back rest, and the legs.
      paths.push(roundRect(-hw * 0.9, -hd, hw * 0.9, hd * 0.6, Math.min(hw, hd) * 0.25));
      paths.push(roundRect(-hw, hd * 0.6, hw, hd, Math.min(hw, hd) * 0.12));
      const leg = Math.min(hw, hd) * 0.07;
      for (const [x, y] of [[-hw * 0.75, -hd * 0.85], [hw * 0.75, -hd * 0.85], [-hw * 0.75, hd * 0.5], [hw * 0.75, hd * 0.5]]) {
        paths.push(circle(x, y, leg, 8));
      }
      break;
    }

    case 'podium': {
      if (/acrylic|clear|glass|plexi|lucite|\bmodern\b/i.test(`${product.name ?? ''} ${product.model ?? ''}`)) {
        // Modern clear lectern from above: the acrylic reading shelf (lip
        // at the presenter, +y), the two aluminium columns and the clear
        // panel between them seen through it, the base plate edge and a
        // laptop on the shelf.
        paths.push(rect(-hw, -hd, hw, hd)); // shelf
        paths.push(line(-hw, hd * 0.9, hw, hd * 0.9)); // lip
        const col = hw * 0.18;
        for (const sx of [-1, 1]) {
          const cx = sx * hw * 0.62;
          paths.push(rect(cx - col / 2, -hd * 0.3, cx + col / 2, hd * 0.05));
          paths.push(circle(cx, -hd * 0.3, col / 2, 12));
        }
        paths.push(line(-hw * 0.62 + col / 2, -hd * 0.3, hw * 0.62 - col / 2, -hd * 0.3)); // front panel
        paths.push(rect(-hw * 0.95, -hd * 0.95, hw * 0.95, hd * 0.6)); // base plate edge, seen through
        paths.push(rect(-hw * 0.32, -hd * 0.1, hw * 0.32, hd * 0.55)); // laptop
        paths.push(rect(-hw * 0.26, hd * 0.05, hw * 0.26, hd * 0.38));
        break;
      }
      // Cabinet, angled reading surface with its lip, and the mic gooseneck.
      paths.push(roundRect(-hw, -hd, hw, hd, Math.min(hw, hd) * 0.06));
      paths.push(rect(-hw * 0.88, -hd * 0.4, hw * 0.88, hd * 0.75));
      paths.push(line(-hw * 0.88, hd * 0.6, hw * 0.88, hd * 0.6));
      paths.push(circle(hw * 0.6, -hd * 0.7, Math.min(hw, hd) * 0.06, 10));
      paths.push(line(hw * 0.6, -hd * 0.7, hw * 0.3, -hd * 0.55));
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
      // Body, viewfinder on the operator side, top handle, and the lens with
      // its zoom and focus rings and the hood.
      paths.push(roundRect(-hw * 0.55, -hd, hw * 0.55, hd * 0.25, hw * 0.12));
      paths.push(rect(-hw, -hd * 0.65, -hw * 0.55, -hd * 0.2));
      paths.push(rect(-hw * 0.2, -hd * 0.8, hw * 0.2, -hd * 0.05));
      const lensR = Math.min(hw * 0.38, hd * 0.2);
      paths.push(rect(-lensR, hd * 0.25, lensR, hd * 0.8));
      paths.push(line(-lensR, hd * 0.45, lensR, hd * 0.45));
      paths.push(line(-lensR, hd * 0.62, lensR, hd * 0.62));
      paths.push({ points: [-lensR, hd * 0.8, lensR, hd * 0.8, lensR * 1.35, hd, -lensR * 1.35, hd], closed: true });
      break;
    }

    case 'mixer':
    case 'lighting-console': {
      // Chassis, meter bridge or screens at the back, a knob section, and a
      // bank of fader strips along the operator edge.
      paths.push(roundRect(-hw, -hd, hw, hd, Math.min(hw, hd) * 0.06));
      const bridge = -hd + depth * 0.22;
      paths.push(line(-hw, bridge, hw, bridge));
      const screens = category === 'lighting-console' ? 2 : 1;
      const sw = (width * 0.5) / screens;
      for (const x of spread(screens, -hw * 0.5, hw * 0.5)) {
        paths.push(rect(x - sw * 0.45, -hd + depth * 0.04, x + sw * 0.45, bridge - depth * 0.03));
      }
      const strips = Math.max(4, Math.min(24, Math.round(width / (1.6 * INCH))));
      const knobRows = 3;
      const faderTop = hd - depth * 0.4;
      const xs = spread(strips, -hw * 0.92, hw * 0.92);
      const pitch = (width * 0.92 * 2) / 2 / strips;
      const knobR = Math.min(pitch * 0.3, depth * 0.035);
      for (const x of xs) {
        for (const y of spread(knobRows, bridge + depth * 0.02, faderTop - depth * 0.04)) paths.push(circle(x, y, knobR, 8));
        paths.push(line(x, faderTop, x, hd - depth * 0.06));
        const capY = faderTop + (hd - depth * 0.06 - faderTop) * (0.35 + 0.3 * Math.sin(x));
        paths.push(rect(x - pitch * 0.3, capY - depth * 0.02, x + pitch * 0.3, capY + depth * 0.02));
      }
      break;
    }

    case 'lift': {
      if (!/\bscissor\b|\bgs[-\s]?\d{4}\b|\bpersonnel\s*lift|\bboom\s*lift|\baerial/i.test(product.name ?? '')) {
        // Crank-up material lift (Genie Superlift, Super Tower, Sumner): an X
        // of outriggers with jack pads, the mast square in the middle, and
        // the forks or speaker arm pointing to the front (+y).
        const pad = Math.min(hw, hd) * 0.12;
        for (const [x, y] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]] as const) {
          paths.push(line(x * 0.12, y * 0.12, x * 0.92, y * 0.92));
          paths.push(circle(x * 0.92, y * 0.92, pad, 10));
        }
        const m = Math.min(hw, hd) * 0.14;
        paths.push(rect(-m, -m, m, m));
        paths.push(line(-m * 0.6, m, -m * 0.6, hd * 0.85), line(m * 0.6, m, m * 0.6, hd * 0.85));
        break;
      }
      // Scissor lift: chassis with wheels, the platform and its guard rail, and the
      // outriggers, which is the footprint that matters on a plan.
      paths.push(rect(-hw, -hd, hw, hd));
      paths.push(rect(-hw * 0.6, -hd * 0.6, hw * 0.6, hd * 0.6));
      paths.push(rect(-hw * 0.52, -hd * 0.52, hw * 0.52, hd * 0.52));
      const wheel = Math.min(hw, hd) * 0.08;
      for (const [x, y] of [[-hw * 0.6, -hd * 0.6], [hw * 0.6, -hd * 0.6], [-hw * 0.6, hd * 0.6], [hw * 0.6, hd * 0.6]]) {
        paths.push(rect(x - wheel, y - wheel * 0.5, x + wheel, y + wheel * 0.5));
      }
      for (const [x0, y0, x1, y1] of [[-hw * 0.6, -hd * 0.6, -hw, -hd], [hw * 0.6, -hd * 0.6, hw, -hd], [-hw * 0.6, hd * 0.6, -hw, hd], [hw * 0.6, hd * 0.6, hw, hd]]) {
        paths.push(line(x0, y0, x1, y1));
        paths.push(circle(x1 * 0.94, y1 * 0.94, wheel * 0.6, 8));
      }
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

    case 'truss-base': {
      // Base plate with the truss standing on it.
      paths.push(rect(-hw, -hd, hw, hd));
      const mast = Math.min(hw, hd) * 0.57;
      paths.push(rect(-mast, -mast, mast, mast));
      paths.push(line(-mast, -mast, mast, mast));
      paths.push(line(-mast, mast, mast, -mast));
      break;
    }

    case 'light-tree': {
      // Seen from above: the base (crank-stand outriggers, a truss base
      // plate, or a round pipe base), the crossbar across the width, and
      // the lights hung under it, lenses to the front (+y).
      const name = product.name ?? '';
      const r = Math.min(hw, hd);
      if (/\btruss\b/i.test(name)) {
        paths.push(rect(-r, -r, r, r));
        const m = r * 0.45;
        paths.push(rect(-m, -m, m, m), line(-m, -m, m, m), line(-m, m, m, -m));
      } else if (/\bpipe\b|\bsch(ed(ule)?)?\.?\s*40\b|\bboom\b|\bbase\b/i.test(name)) {
        paths.push(circle(0, 0, r * 0.9), circle(0, 0, r * 0.12, 16));
      } else {
        for (const deg of [60, 180, 300]) {
          const a = (deg * Math.PI) / 180;
          const fx = Math.sin(a) * r * 0.95;
          const fy = Math.cos(a) * r * 0.95;
          paths.push(line(0, 0, fx, fy), circle(fx, fy, r * 0.07, 12));
        }
        const m = r * 0.12;
        paths.push(rect(-m, -m, m, m));
      }
      paths.push(rect(-hw, -r * 0.04, hw, r * 0.04));
      const n = Math.max(2, Math.min(4, Math.floor(width / (12 * INCH))));
      const step = n > 1 ? (width * 0.8) / (n - 1) : 0;
      const lw = Math.min(3 * INCH, step * 0.35 || 3 * INCH);
      for (let i = 0; i < n; i++) {
        const x = -width * 0.4 + i * step;
        paths.push(rect(x - lw, -hd * 0.35, x + lw, hd * 0.55), rect(x - lw * 0.7, hd * 0.55, x + lw * 0.7, hd * 0.95));
      }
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
      // Road-case distro: handles at the ends, the cam-lock input row, a
      // breaker panel, output receptacles, and the power mark.
      paths.push(roundRect(-hw, -hd, hw, hd, Math.min(hw, hd) * 0.06));
      const handle = Math.min(hw * 0.08, 3 * INCH);
      paths.push(rect(-hw + handle * 0.3, -hd * 0.3, -hw + handle, hd * 0.3));
      paths.push(rect(hw - handle, -hd * 0.3, hw - handle * 0.3, hd * 0.3));
      const inner = hw - handle * 1.4;
      const camR = Math.min(hd * 0.08, (inner * 2) / 5 / 2.6);
      for (const x of spread(5, -inner, inner * 0.2)) paths.push(circle(x, -hd * 0.7, camR, 12));
      paths.push(...keyGrid(-inner, -hd * 0.45, inner * 0.2, hd * 0.05, 6, 2, 0.3));
      for (const x of spread(4, -inner, inner * 0.2)) paths.push(roundRect(x - camR, hd * 0.35, x + camR, hd * 0.75, camR * 0.4));
      paths.push({
        points: [inner * 0.62, -hd * 0.6, inner * 0.42, hd * 0.02, inner * 0.62, -hd * 0.02, inner * 0.48, hd * 0.6],
        closed: false,
      });
      break;
    }

    case 'stagebox':
    case 'video-switcher': {
      // A 19in rack unit seen from above.
      const label = `${product.name ?? ''} ${product.model ?? ''}`;
      const screen = /constellation|switcher|p20|pixelhue|atem/i.test(label);
      const connectors = category === 'stagebox' ? 12 : /videohub|router/i.test(label) ? 16 : 8;
      paths.push(...rackChassis(hw, hd, { connectors, screen }));
      break;
    }

    case 'desktop-device': {
      // A key pad: housing and its grid of keys (Stream Deck XL is 8 x 4).
      paths.push(roundRect(-hw, -hd, hw, hd, Math.min(hw, hd) * 0.1));
      const cols = width > depth * 1.4 ? 8 : 5;
      const rows = width > depth * 1.4 ? 4 : 3;
      paths.push(...keyGrid(-hw * 0.88, -hd * 0.8, hw * 0.88, hd * 0.8, cols, rows, 0.25));
      break;
    }

    case 'laptop': {
      // Open lid seen from above: hinge and screen edge at the back, the
      // keyboard and the trackpad.
      paths.push(roundRect(-hw, -hd, hw, hd, Math.min(hw, hd) * 0.06));
      paths.push(line(-hw, -hd * 0.82, hw, -hd * 0.82));
      paths.push(...keyGrid(-hw * 0.86, -hd * 0.66, hw * 0.86, hd * 0.12, 14, 6, 0.22));
      paths.push(roundRect(-hw * 0.3, hd * 0.28, hw * 0.3, hd * 0.86, hw * 0.03));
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

    case 'floor-stand': {
      // Low wooden floor stand with a flat panel leaning back toward the
      // presenter (+y is the screen side), set as a confidence monitor.
      // From above: the base runner, the front lip, the tilted panel
      // foreshortened with its screen, and the back brace.
      paths.push(roundRect(-hw, -hd, hw, hd, Math.min(hw, hd) * 0.06)); // base
      paths.push(line(-hw * 0.95, -hd * 0.75, hw * 0.95, -hd * 0.7)); // grain, behind the panel
      paths.push(rect(-hw, hd * 0.78, hw, hd)); // front lip
      const p0 = -hd * 0.45;
      const p1 = hd * 0.78;
      paths.push(rect(-hw * 0.98, p0, hw * 0.98, p1)); // panel
      paths.push(rect(-hw * 0.93, p0 + (p1 - p0) * 0.08, hw * 0.93, p1 - (p1 - p0) * 0.06)); // screen
      for (const x of [-hw * 0.55, hw * 0.55]) paths.push(rect(x - hw * 0.04, -hd, x + hw * 0.04, p0)); // braces
      break;
    }

    case 'case': {
      // Road case: rounded corners, lid line, latches, handles, casters.
      const corner = Math.min(hw, hd) * 0.08;
      paths.push(roundRect(-hw, -hd, hw, hd, corner));
      paths.push(rect(-hw + corner, -hd + corner, hw - corner, hd - corner));
      for (const x of spread(2, -hw * 0.6, hw * 0.6)) {
        paths.push(rect(x - hw * 0.06, hd - corner, x + hw * 0.06, hd));
        paths.push(rect(x - hw * 0.06, -hd, x + hw * 0.06, -hd + corner));
      }
      paths.push(rect(-hw, -hd * 0.15, -hw + corner, hd * 0.15));
      paths.push(rect(hw - corner, -hd * 0.15, hw, hd * 0.15));
      for (const [x, y] of [[-hw + corner * 2, -hd + corner * 2], [hw - corner * 2, -hd + corner * 2], [-hw + corner * 2, hd - corner * 2], [hw - corner * 2, hd - corner * 2]]) {
        paths.push(circle(x, y, corner * 0.8, 10));
      }
      break;
    }

    case 'airwall': {
      // Operable wall: both panel faces, a joint every 4 ft, as hotel plans draw it.
      paths.push(rect(-hw, -hd, hw, hd));
      const panels = Math.max(1, Math.round(width / (48 * INCH)));
      for (let i = 1; i < panels; i++) {
        const x = -hw + (width * i) / panels;
        paths.push(line(x, -hd, x, hd));
      }
      break;
    }

    case 'airwall-pass-door': {
      // One airwall panel with a pass door in it, swing shown on the +y side.
      const t = Math.min(depth, 5 * INCH) / 2;
      paths.push(rect(-hw, -t, hw, t));
      const leaf = Math.min(width * 0.75, 36 * INCH);
      const hinge = -leaf / 2;
      paths.push(line(hinge, t, hinge, t + leaf));
      const arc: number[] = [];
      for (let i = 0; i <= 16; i++) {
        const a = (Math.PI / 2) * (i / 16);
        arc.push(hinge + Math.sin(a) * leaf, t + Math.cos(a) * leaf);
      }
      paths.push({ points: arc, closed: false });
      break;
    }

    case 'airwall-stack': {
      // Stored panels in their pocket: an outline with the panels side by side.
      paths.push(rect(-hw, -hd, hw, hd));
      const step = 5 * INCH;
      for (let x = -hw + step; x < hw - 1; x += step) paths.push(line(x, -hd * 0.85, x, hd * 0.85));
      break;
    }

    case 'roll-door':
    case 'sectional-door': {
      // Overhead door in its wall: guides at each jamb and the curtain across
      // the opening. What hangs overhead (the coil hood, or a sectional door's
      // tracks) is dashed, as overhead items are drawn on a plan.
      const guide = Math.min(6 * INCH, hw * 0.2);
      const wall = Math.min(6 * INCH, depth * 0.3);
      paths.push(rect(-hw, -hd, -hw + guide, -hd + wall));
      paths.push(rect(hw - guide, -hd, hw, -hd + wall));
      paths.push(line(-hw + guide, -hd + wall / 2, hw - guide, -hd + wall / 2));
      const dash = (x0: number, y0: number, x1: number, y1: number): void => {
        const len = Math.hypot(x1 - x0, y1 - y0);
        const n = Math.max(1, Math.floor(len / (8 * INCH)));
        for (let i = 0; i < n; i++) {
          const a = i / n;
          const b = (i + 0.55) / n;
          paths.push(line(x0 + (x1 - x0) * a, y0 + (y1 - y0) * a, x0 + (x1 - x0) * b, y0 + (y1 - y0) * b));
        }
      };
      if (category === 'roll-door') {
        dash(-hw, -hd + wall, -hw, hd);
        dash(-hw, hd, hw, hd);
        dash(hw, hd, hw, -hd + wall);
      } else {
        dash(-hw + guide / 2, -hd + wall, -hw + guide / 2, hd);
        dash(hw - guide / 2, -hd + wall, hw - guide / 2, hd);
      }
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
