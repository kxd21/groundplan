/**
 * Cable runs in 3D: how a run is routed and drawn.
 *
 * A run is a list of clicked points, each with a height. Real cable does not
 * fly through the air between two heights: it runs along the floor (or along
 * the truss) and climbs straight up or down where it has to. Corners are
 * rounded the way a dressed cable bends, and the cable lies on the floor
 * rather than in it.
 *
 * World metres throughout: x and z are the plan, y is height.
 */

import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { CableKind } from '../../format/cable.js';

/** Cable radius by kind, in metres: feeder is thick, data is thin. */
export function cableRadius(kind: CableKind): number {
  return kind === 'power' ? 0.016 : kind === 'audio' ? 0.011 : 0.008;
}

/**
 * The path a cable really takes through the clicked points: level runs at the
 * lower height, then a straight climb at the higher end (or a drop first when
 * it starts high). Points on the floor sit a radius up so the cable lies on it.
 */
export function routeCable(points: readonly THREE.Vector3[], radius: number): THREE.Vector3[] {
  const lift = (p: THREE.Vector3) => p.clone().setY(Math.max(radius, p.y));
  const out: THREE.Vector3[] = [];
  const push = (p: THREE.Vector3) => {
    const last = out[out.length - 1];
    if (!last || last.distanceToSquared(p) > 1e-6) out.push(p);
  };
  for (let i = 0; i < points.length; i++) {
    const p = lift(points[i]!);
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.y - p.y) > 0.05) {
      // Climb where the higher point is; travel at the lower height.
      if (p.y > prev.y) push(new THREE.Vector3(p.x, prev.y, p.z));
      else push(new THREE.Vector3(prev.x, p.y, prev.z));
    }
    push(p);
  }
  return out;
}

/** Total length of a routed path, metres. */
export function pathLength(path: readonly THREE.Vector3[]): number {
  let sum = 0;
  for (let i = 1; i < path.length; i++) sum += path[i]!.distanceTo(path[i - 1]!);
  return sum;
}

/** A tube along the path with each corner bent round a short radius. */
export function cableGeometry(path: readonly THREE.Vector3[], radius: number): THREE.BufferGeometry | null {
  if (path.length < 2) return null;
  const curve = new THREE.CurvePath<THREE.Vector3>();
  const bend = 0.12;
  let from = path[0]!.clone();
  for (let i = 1; i < path.length; i++) {
    const p = path[i]!;
    const next = path[i + 1];
    if (!next) {
      if (from.distanceTo(p) > 1e-4) curve.add(new THREE.LineCurve3(from, p.clone()));
      break;
    }
    const inLen = p.distanceTo(path[i - 1]!);
    const outLen = p.distanceTo(next);
    const r = Math.min(bend, inLen / 2, outLen / 2);
    const a = p.clone().add(path[i - 1]!.clone().sub(p).normalize().multiplyScalar(r));
    const b = p.clone().add(next.clone().sub(p).normalize().multiplyScalar(r));
    if (from.distanceTo(a) > 1e-4) curve.add(new THREE.LineCurve3(from, a));
    if (r > 1e-4) curve.add(new THREE.QuadraticBezierCurve3(a, p.clone(), b));
    from = b;
  }
  if (!curve.curves.length) return null;
  const length = curve.getLength();
  const segments = Math.min(1200, Math.max(8, Math.round(length / 0.05) + path.length * 6));
  return new THREE.TubeGeometry(curve, segments, radius, 8, false);
}

/** Stock cable lengths: feet for imperial shops, metres for metric. */
const STOCK_FT = [10, 15, 25, 50, 75, 100, 150, 200, 250, 300];
const STOCK_M = [3, 5, 10, 15, 20, 30, 50, 75, 100];

/**
 * The stock length to pull for a run, with 10% for dressing it and a little at
 * each end to reach the connector. Null when the run is longer than any stock.
 */
export function stockFor(lengthMetres: number, metric: boolean): string | null {
  const need = lengthMetres * 1.1 + 0.6;
  if (metric) {
    const m = STOCK_M.find((s) => s >= need);
    return m ? `${m} m` : null;
  }
  const ft = need / 0.3048;
  const s = STOCK_FT.find((n) => n >= ft);
  return s ? `${s}'` : null;
}

/**
 * Snap the direction from a to b onto 45° steps of the room. `strict` always
 * snaps (Shift); otherwise only when within a few degrees, so a run can still
 * go off at any angle on purpose.
 */
export function snapDirection(a: THREE.Vector3, b: THREE.Vector3, strict: boolean): THREE.Vector3 {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-3) return b;
  const ang = Math.atan2(dz, dx);
  const step = Math.PI / 4;
  const snapped = Math.round(ang / step) * step;
  if (!strict && Math.abs(snapped - ang) > (5 * Math.PI) / 180) return b;
  return new THREE.Vector3(a.x + Math.cos(snapped) * len, b.y, a.z + Math.sin(snapped) * len);
}

/** Does the floor segment a→b (world metres) cross a plan rectangle turned by `facing`? Rect in plan units. */
export function segmentCrossesRect(
  a: THREE.Vector3,
  b: THREE.Vector3,
  rect: { x: number; y: number; facing: number; w: number; d: number },
  metresPerUnit: number,
): boolean {
  const c = Math.cos(-rect.facing);
  const s = Math.sin(-rect.facing);
  const local = (p: THREE.Vector3) => {
    const x = p.x / metresPerUnit - rect.x;
    const y = -p.z / metresPerUnit - rect.y; // world z is plan -y
    return { x: x * c - y * s, y: x * s + y * c };
  };
  const p = local(a);
  const q = local(b);
  // Along the facing the rect spans d, across it w (as boxHitsRect reads exits).
  const hw = rect.d / 2;
  const hd = rect.w / 2;
  // Liang–Barsky clip against the box.
  let t0 = 0;
  let t1 = 1;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  for (const [pp, qq] of [
    [-dx, p.x + hw],
    [dx, hw - p.x],
    [-dy, p.y + hd],
    [dy, hd - p.y],
  ] as const) {
    if (pp === 0) {
      if (qq < 0) return false;
      continue;
    }
    const t = qq / pp;
    if (pp < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * The run as a line a few pixels wide, so it still reads from across the room
 * where the real-size tube is thinner than a pixel. Dispose its geometry and
 * material with the scene.
 */
export function cableStroke(path: readonly THREE.Vector3[], color: THREE.ColorRepresentation, pixels: number, opts?: { overlay?: boolean; opacity?: number }): Line2 | null {
  if (path.length < 2) return null;
  const geo = new LineGeometry();
  geo.setPositions(path.flatMap((p) => [p.x, p.y + 0.004, p.z]));
  const mat = new LineMaterial({
    color: new THREE.Color(color).getHex(),
    linewidth: pixels,
    worldUnits: false,
    transparent: opts?.opacity != null && opts.opacity < 1,
    opacity: opts?.opacity ?? 1,
    depthTest: !opts?.overlay,
  });
  const line = new Line2(geo, mat);
  line.computeLineDistances();
  line.raycast = () => {};
  const size = new THREE.Vector2();
  line.onBeforeRender = (renderer) => {
    renderer.getSize(size);
    mat.resolution.set(size.x, size.y);
  };
  return line;
}

/** A fat invisible tube along the run, so a thin cable is easy to click. */
export function cablePickGeometry(path: readonly THREE.Vector3[]): THREE.BufferGeometry | null {
  if (path.length < 2) return null;
  const curve = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 1; i < path.length; i++) if (path[i]!.distanceTo(path[i - 1]!) > 1e-4) curve.add(new THREE.LineCurve3(path[i - 1]!.clone(), path[i]!.clone()));
  if (!curve.curves.length) return null;
  return new THREE.TubeGeometry(curve, Math.max(2, curve.curves.length * 2), 0.12, 6, false);
}
