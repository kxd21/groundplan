/**
 * Plan symbols for box truss: straight sections, corner blocks and circle truss.
 *
 * Drawn from the section size and chord tube alone, the way a rigger draws it
 * in plan: the two top chords as double lines, the zigzag webbing between them
 * and the end plates. A block shows its four vertical chords as circles in the
 * corners of the frame, with a plate mark on every face that takes truss.
 * Nothing here is traced from anyone's symbol library.
 *
 * Everything is centred on the origin (the insertion point), in catalog units
 * (tenths of an inch). Plan +x is "right", +y is "front".
 */

import { CATALOG_UNITS_PER_INCH, type CatalogProduct, type CatalogTruss } from './model.js';
import type { GeneratedSymbol, SymbolPath } from './symbols.js';

const INCH = CATALOG_UNITS_PER_INCH;

/**
 * A point truss joins at, with the outward direction (radians) of the face.
 * Two pieces mate when their joints meet with opposite directions.
 */
export interface TrussJoint {
  x: number;
  y: number;
  angle: number;
}

function rect(x0: number, y0: number, x1: number, y1: number): SymbolPath {
  return { points: [x0, y0, x1, y0, x1, y1, x0, y1], closed: true };
}

function line(x0: number, y0: number, x1: number, y1: number): SymbolPath {
  return { points: [x0, y0, x1, y1], closed: false };
}

function circle(cx: number, cy: number, r: number, segments = 20): SymbolPath {
  const points: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    points.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return { points, closed: true };
}

/** Plate thickness drawn at each end: enough to read, not to clutter. */
function plateInset(truss: CatalogTruss): number {
  return Math.max(0.5, truss.chord * 0.5) * INCH;
}

function straight(truss: CatalogTruss, length: number): SymbolPath[] {
  const hl = length / 2;
  const hw = (truss.section * INCH) / 2;
  const chord = truss.chord * INCH;
  const plate = plateInset(truss);
  const inner = hw - chord;
  const paths: SymbolPath[] = [rect(-hl, -hw, hl, hw)];
  // Inner edge of each top chord: the chord reads as a tube, not a line.
  paths.push(line(-hl + plate, -inner, hl - plate, -inner));
  paths.push(line(-hl + plate, inner, hl - plate, inner));
  // End plates.
  paths.push(line(-hl + plate, -hw, -hl + plate, hw));
  paths.push(line(hl - plate, -hw, hl - plate, hw));
  // Zigzag webbing between the chords, bays roughly square to the section.
  const run = length - plate * 2;
  if (run > 0) {
    const bays = Math.max(1, Math.round(run / (truss.section * INCH)));
    const points: number[] = [];
    for (let i = 0; i <= bays; i++) {
      points.push(-hl + plate + (run * i) / bays, i % 2 === 0 ? -inner : inner);
    }
    paths.push({ points, closed: false });
  }
  return paths;
}

function block(truss: CatalogTruss): SymbolPath[] {
  const hw = (truss.section * INCH) / 2;
  const chord = truss.chord * INCH;
  const inner = hw - chord;
  const plate = plateInset(truss) * 0.6;
  const ways = new Set(truss.ways ?? ['left', 'right', 'front', 'back', 'up', 'down']);
  const paths: SymbolPath[] = [rect(-hw, -hw, hw, hw), rect(-inner, -inner, inner, inner)];
  // The four vertical chords, seen end on.
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) paths.push(circle(sx * (hw - chord / 2), sy * (hw - chord / 2), chord / 2));
  // A plate line just inside every face that takes truss.
  if (ways.has('left')) paths.push(line(-hw + plate, -inner, -hw + plate, inner));
  if (ways.has('right')) paths.push(line(hw - plate, -inner, hw - plate, inner));
  if (ways.has('back')) paths.push(line(-inner, -hw + plate, inner, -hw + plate));
  if (ways.has('front')) paths.push(line(-inner, hw - plate, inner, hw - plate));
  // Vertical ways: a ring for a leg going down, a cross through it if one
  // also goes up, so a 3-way corner reads differently from a 2-way.
  const r = inner * 0.35;
  if (ways.has('down') || ways.has('up')) paths.push(circle(0, 0, r, 24));
  if (ways.has('up')) {
    const d = r * Math.SQRT1_2;
    paths.push(line(-d, -d, d, d));
    paths.push(line(-d, d, d, -d));
  }
  return paths;
}

interface ArcFrame {
  /** Circle centre relative to the symbol's centre. */
  cx: number;
  cy: number;
  start: number;
  end: number;
  outer: number;
  innerR: number;
  width: number;
  height: number;
}

/**
 * Where an arc sits. A full circle is centred on the origin. An arc is
 * symmetric about the -y axis (it arches towards the back of the plan) and its
 * footprint box is centred on the origin, so it rotates about its middle.
 */
function arcFrame(truss: CatalogTruss): ArcFrame {
  const outer = ((truss.diameter ?? 120) * INCH) / 2;
  const innerR = outer - truss.section * INCH;
  const sweep = Math.min(360, Math.max(1, truss.sweep ?? 360));
  if (sweep >= 360) {
    return { cx: 0, cy: 0, start: 0, end: Math.PI * 2, outer, innerR, width: outer * 2, height: outer * 2 };
  }
  const mid = -Math.PI / 2;
  const half = (sweep * Math.PI) / 360;
  const start = mid - half;
  const end = mid + half;
  // Bounding box of the annular sector about the circle centre.
  const xs: number[] = [];
  const ys: number[] = [];
  const add = (a: number): void => {
    for (const r of [outer, innerR]) {
      xs.push(Math.cos(a) * r);
      ys.push(Math.sin(a) * r);
    }
  };
  add(start);
  add(end);
  for (let k = -4; k <= 4; k++) {
    const a = (k * Math.PI) / 2;
    if (a > start && a < end) {
      xs.push(Math.cos(a) * outer);
      ys.push(Math.sin(a) * outer);
    }
  }
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    cx: -(minX + maxX) / 2,
    cy: -(minY + maxY) / 2,
    start,
    end,
    outer,
    innerR,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function arcPolyline(f: ArcFrame, r: number, a0: number, a1: number): SymbolPath {
  const steps = Math.max(4, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 72)));
  const points: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    points.push(f.cx + Math.cos(a) * r, f.cy + Math.sin(a) * r);
  }
  return { points, closed: false };
}

function radial(f: ArcFrame, a: number, r0: number, r1: number): SymbolPath {
  return line(f.cx + Math.cos(a) * r0, f.cy + Math.sin(a) * r0, f.cx + Math.cos(a) * r1, f.cy + Math.sin(a) * r1);
}

function arc(truss: CatalogTruss): { paths: SymbolPath[]; frame: ArcFrame } {
  const f = arcFrame(truss);
  const chord = truss.chord * INCH;
  const full = f.end - f.start >= Math.PI * 2 - 1e-9;
  const paths: SymbolPath[] = [];
  const ring = (r: number): SymbolPath => {
    const p = arcPolyline(f, r, f.start, f.end);
    if (full) {
      p.points.splice(-2, 2);
      p.closed = true;
    }
    return p;
  };
  paths.push(ring(f.outer), ring(f.innerR), ring(f.outer - chord), ring(f.innerR + chord));

  // Joints: the two ends of an arc, or the segment joins of a full circle.
  const pieces = full ? Math.max(1, truss.segments ?? 4) : 1;
  const plateA = plateInset(truss) / ((f.outer + f.innerR) / 2);
  const span = (f.end - f.start) / pieces;
  for (let p = 0; p < pieces; p++) {
    const a0 = f.start + span * p;
    const a1 = a0 + span;
    if (!full || pieces > 1) {
      paths.push(radial(f, a0, f.innerR, f.outer));
      paths.push(radial(f, a0 + plateA, f.innerR, f.outer));
      paths.push(radial(f, a1 - plateA, f.innerR, f.outer));
      if (!full) paths.push(radial(f, a1, f.innerR, f.outer));
    }
    // Zigzag webbing, bays about as long as the section is wide.
    const web0 = full && pieces === 1 ? a0 : a0 + plateA;
    const web1 = full && pieces === 1 ? a1 : a1 - plateA;
    const midR = (f.outer + f.innerR) / 2;
    const bays = Math.max(2, Math.round(((web1 - web0) * midR) / (truss.section * INCH)));
    const points: number[] = [];
    for (let i = 0; i <= bays; i++) {
      const a = web0 + ((web1 - web0) * i) / bays;
      const r = i % 2 === 0 ? f.innerR + chord : f.outer - chord;
      points.push(f.cx + Math.cos(a) * r, f.cy + Math.sin(a) * r);
    }
    paths.push({ points, closed: false });
  }
  return { paths, frame: f };
}

/** The plan symbol for a truss product, or null when it is not truss. */
export function trussSymbol(product: CatalogProduct): GeneratedSymbol | null {
  const truss = product.truss;
  if (!truss) return null;
  const section = truss.section * INCH;
  if (truss.kind === 'block') {
    return { paths: block(truss), width: section, height: section, basis: 'truss block' };
  }
  if (truss.kind === 'arc') {
    const { paths, frame } = arc(truss);
    return { paths, width: frame.width, height: frame.height, basis: 'circle truss' };
  }
  const length = product.dimensions?.width ?? 120 * INCH;
  return { paths: straight(truss, length), width: length, height: section, basis: 'box truss section' };
}

/** Where a truss piece joins other truss, in symbol space. */
export function trussJoints(product: CatalogProduct): TrussJoint[] {
  const truss = product.truss;
  if (!truss) return [];
  if (truss.kind === 'block') {
    const hw = (truss.section * INCH) / 2;
    const ways = new Set(truss.ways ?? ['left', 'right', 'front', 'back']);
    const joints: TrussJoint[] = [];
    if (ways.has('right')) joints.push({ x: hw, y: 0, angle: 0 });
    if (ways.has('front')) joints.push({ x: 0, y: hw, angle: Math.PI / 2 });
    if (ways.has('left')) joints.push({ x: -hw, y: 0, angle: Math.PI });
    if (ways.has('back')) joints.push({ x: 0, y: -hw, angle: -Math.PI / 2 });
    return joints;
  }
  if (truss.kind === 'arc') {
    const f = arcFrame(truss);
    if (f.end - f.start >= Math.PI * 2 - 1e-9) return [];
    const r = (f.outer + f.innerR) / 2;
    // Outward along the tangent at each end.
    return [
      { x: f.cx + Math.cos(f.start) * r, y: f.cy + Math.sin(f.start) * r, angle: f.start - Math.PI / 2 },
      { x: f.cx + Math.cos(f.end) * r, y: f.cy + Math.sin(f.end) * r, angle: f.end + Math.PI / 2 },
    ];
  }
  const hl = (product.dimensions?.width ?? 120 * INCH) / 2;
  return [
    { x: -hl, y: 0, angle: Math.PI },
    { x: hl, y: 0, angle: 0 },
  ];
}
