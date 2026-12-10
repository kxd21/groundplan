/**
 * Seat view: sit in any chair of the 3D plan and look around from it.
 *
 * Presenting a room to a client usually comes down to "what will I see from
 * here?". Seat view answers it: pick a chair (Pick a seat), and the camera
 * glides to a seated eye height over it, turned toward the stage (or the
 * way the chair faces when there is no stage).
 * From there:
 *
 *   drag, or two-finger scroll    look around (the room follows the finger)
 *   pinch, Ctrl+scroll, wheel     zoom (narrows the field of view, the eye stays put)
 *   arrow keys                    look around; R (or double-click) looks at the stage again
 *   [ and ]                       previous and next seat, row by row from the stage
 *   click another chair           sit there
 *   Esc                           back to the overview, where you left it
 *
 * Measuring, in seat view and in the overview, is made for talking a client
 * through the room in a meeting:
 *
 *   M          Measure: click two spots (floor, gear, walls) for the distance
 *              between them. Measurements stay until cleared; Backspace takes
 *              the last one off, a label's × removes that one, Esc stops.
 *   D          Distances: red lines from the seat to each screen (eye to the
 *              middle of the picture), the stage edge and selected items; in
 *              the overview, the clear gap between items selected in turn.
 *              Its menu picks which.
 *   G          Seat ratings: every chair turns green, amber or red by its view
 *              of the screens (distance, angle, anything in the way); see
 *              seat-ratings.ts. "Show worst seat" sits in the worst one.
 *   Full screen  the 3D view fills the screen, with larger labels (F is the app's Present).
 *   ?          the keys, on screen.
 *
 * The 3D view keeps its renderer and scene; this only takes over the camera
 * while seated (OrbitControls is switched off) and adds an overlay group.
 */
import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import { formatLength, type UnitSystem } from '../../format/units.js';
import { IN } from './gear3d/kit.js';
import { M, planY, worldZ } from './gear3d/frame.js';
import type { Item3D, Room3D } from './gear3d/placement.js';
import { seatControl } from './seat-control.js';
import type { SavedPin, SavedView } from '../../format/saved-views.js';
import { GRADE_NAMES, ratingLine, type SeatRating } from './seat-ratings.js';
import { rateSeats, screenTargets } from './seat-sightlines.js';
import { seatReportHtml, type ReportSeat } from './seat-report.js';

/** Plan units (tenths of an inch) to metres. */
// Plan y runs the other way to world z (gear3d/frame.ts).
const wz = (y: number): number => worldZ(y);

/** Seated eye height above the seat's floor (an adult in a banquet chair). */
export const SEATED_EYE = 46 * IN;
const SEAT_FOV = 58;
const GLIDE_MS = 650;
const RED = '#e5484d';

export type SeatMode = 'off' | 'pick' | 'seated';

export interface DistanceKinds {
  screens: boolean;
  stage: boolean;
  selected: boolean;
}

export interface SeatState {
  mode: SeatMode;
  distances: boolean;
  /** Which distances the Distances toggle draws. */
  show: DistanceKinds;
  /** Click-to-measure is on. */
  measuring: boolean;
  /** Measurements kept on screen. */
  pins: number;
  /** The first spot of a measurement is placed; the next click ends it. */
  pending: boolean;
  /** The 3D view fills the screen (meeting mode). */
  presenting: boolean;
  /** The keys card is open. */
  help: boolean;
  /** The saved view last gone to, for stepping through them. */
  viewId: string | null;
  /** 1-based position of the current seat in seat order, 0 when not seated. */
  seat: number;
  seats: number;
  seatName: string;
  /** A short line for the bar (what to do next, or why nothing happened). */
  hint: string;
  /** Chairs are coloured by their view of the screens. */
  ratings: boolean;
  /** Good, fair and poor seats, when rated. */
  ratingCounts: [number, number, number] | null;
  /** The current seat's rating, one line ("Good view"). */
  seatRating: string;
  /** A tour video is being recorded. */
  recording: boolean;
  /** A short message that clears itself (why an export did not work). */
  notice: string;
}

export interface SeatHost {
  canvas: HTMLCanvasElement;
  wrap: HTMLElement;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  request: () => void;
  scene: () => THREE.Scene | null;
  pick: () => THREE.Object3D[];
  /** Walls and other surfaces a measurement can start or end on. */
  surfaces: () => THREE.Object3D[];
  footprints: () => Map<number, THREE.Box3>;
  room: () => Room3D | null;
  units: () => UnitSystem;
  /** The kept measurements changed (to remember them with the plan). */
  onPins?: (pins: SavedPin[]) => void;
  /** Text labels of the plan (plan units), for table numbers. */
  texts?: () => Array<{ x: number; y: number; text: string }>;
  /** Selects as a click in the 3D view would (extend: Shift or Cmd held). */
  select: (id: number | undefined, extend: boolean) => void;
}

interface Pose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  fov: number;
}

interface Glide {
  from: Pose;
  to: Pose;
  start: number;
  done?: () => void;
}

type P = [number, number];

/** A chair as seat view uses it: world position (metres) and facing. */
interface Seat {
  id: number;
  name: string;
  /** "Table 12, seat 4" when the chair is at a numbered table. */
  place?: string;
  x: number;
  z: number;
  floor: number;
  /** World direction the chair faces, on the floor. */
  fx: number;
  fz: number;
}

/**
 * "Table 12, seat 4" for chairs at numbered tables (plan units in, ids out).
 * A table's number is a short text label with a digit inside or just by the
 * table; its seats count clockwise from the one nearest the stage.
 */
export function tablePlaces(
  room: { items: Array<{ id: number; kind: string; x: number; y: number; w: number; d: number }>; stage: [number, number] | null },
  texts: Array<{ x: number; y: number; text: string }>,
): Map<number, string> {
  const out = new Map<number, string>();
  const tables = room.items.filter((it) => it.kind === 'table-round' || it.kind === 'table-rect');
  const labels = texts.map((t) => ({ ...t, text: t.text.trim() })).filter((t) => t.text.length <= 8 && /\d/.test(t.text));
  const named = new Map<number, string>();
  for (const t of tables) {
    const reach = Math.max(t.w, t.d) / 2 + 120;
    let best: { text: string; d: number } | null = null;
    for (const l of labels) {
      const d = Math.hypot(l.x - t.x, l.y - t.y);
      if (d <= reach && (!best || d < best.d)) best = { text: l.text, d };
    }
    if (best) named.set(t.id, /^\d+[a-z]?$/i.test(best.text) ? `Table ${best.text}` : best.text);
  }
  if (!named.size) return out;
  const at = new Map<number, Array<{ id: number; angle: number }>>();
  for (const c of room.items) {
    if (c.kind !== 'chair') continue;
    let best: { id: number; d: number } | null = null;
    for (const t of tables) {
      const d = Math.hypot(c.x - t.x, c.y - t.y);
      if (d <= Math.max(t.w, t.d) / 2 + 360 && (!best || d < best.d)) best = { id: t.id, d };
    }
    if (!best || !named.has(best.id)) continue;
    const t = tables.find((x) => x.id === best!.id)!;
    const list = at.get(t.id) ?? [];
    list.push({ id: c.id, angle: Math.atan2(c.y - t.y, c.x - t.x) });
    at.set(t.id, list);
  }
  for (const [tableId, chairs] of at) {
    const t = tables.find((x) => x.id === tableId)!;
    const start = room.stage ? Math.atan2(room.stage[1] - t.y, room.stage[0] - t.x) : -Math.PI / 2;
    // Clockwise on the plan (+y is up the page), so angles fall.
    const turn = (a: number) => (((start - a) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    chairs.sort((a, b) => turn(a.angle) - turn(b.angle));
    chairs.forEach((c, i) => out.set(c.id, `${named.get(tableId)}, seat ${i + 1}`));
  }
  return out;
}

/** Plan rectangle of an item, in world metres (x, z). */
export function itemPolygon(it: Item3D): P[] {
  const c = Math.cos(it.facing);
  const s = Math.sin(it.facing);
  const hw = it.w / 2;
  const hd = it.d / 2;
  // Along = front axis (facing), across = perpendicular.
  const corners: P[] = [
    [hd, hw],
    [hd, -hw],
    [-hd, -hw],
    [-hd, hw],
  ];
  return corners.map(([a, b]) => [(it.x + a * c - b * s) * M, wz(it.y + a * s + b * c)]);
}

function boxPolygon(b: THREE.Box3): P[] {
  return [
    [b.min.x, b.min.z],
    [b.max.x, b.min.z],
    [b.max.x, b.max.z],
    [b.min.x, b.max.z],
  ];
}

function closestOnSegment(p: P, a: P, b: P): P {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2)) : 0;
  return [a[0] + dx * t, a[1] + dz * t];
}

export function insidePolygon(p: P, poly: P[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

const d2 = (a: P, b: P) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

/** Nearest point of a polygon's edge to `p`. */
export function closestOnPolygon(p: P, poly: P[]): P {
  let best: P = poly[0]!;
  let bd = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const q = closestOnSegment(p, poly[i]!, poly[(i + 1) % poly.length]!);
    const d = d2(p, q);
    if (d < bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}

/**
 * Clear distance between two plan shapes and the two nearest points. Zero
 * (with both points at the overlap) when they touch or overlap.
 */
export function gapBetween(a: P[], b: P[]): { gap: number; from: P; to: P } {
  for (const p of a) if (insidePolygon(p, b)) return { gap: 0, from: p, to: p };
  for (const p of b) if (insidePolygon(p, a)) return { gap: 0, from: p, to: p };
  let best = { gap: Infinity, from: a[0]!, to: b[0]! };
  const tryPair = (from: P, to: P) => {
    const g = Math.sqrt(d2(from, to));
    if (g < best.gap) best = { gap: g, from, to };
  };
  for (const p of a) tryPair(p, closestOnPolygon(p, b));
  for (const p of b) tryPair(closestOnPolygon(p, a), p);
  return best;
}

/** Orders seats row by row from the stage, left to right as the audience sees it. */
export function seatOrder<T extends { x: number; z: number }>(seats: T[], stage: P | null, audience: P | null): T[] {
  let back: P = [0, 1];
  if (stage && audience) {
    const v: P = [audience[0] - stage[0], audience[1] - stage[1]];
    const l = Math.hypot(v[0], v[1]);
    if (l > 1e-6) back = [v[0] / l, v[1] / l];
  }
  // Looking at the stage (along -back), the audience's right is back turned 90°.
  const right: P = [back[1], -back[0]];
  const row = 0.6; // seats within 60 cm front to back share a row
  const keyed = seats.map((s) => ({
    s,
    along: s.x * back[0] + s.z * back[1],
    across: s.x * right[0] + s.z * right[1],
  }));
  keyed.sort((a, b) => a.along - b.along);
  // Group into rows by gaps in distance from the stage, then left to right.
  const rows: (typeof keyed)[] = [];
  for (const k of keyed) {
    const last = rows[rows.length - 1];
    if (last && k.along - last[last.length - 1]!.along < row) last.push(k);
    else rows.push([k]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.across - b.across).map((k) => k.s));
}

/** One distance line as the bridge reports it. */
export interface SeatMeasure {
  label: string;
  metres: number;
}

/** Seat view before anything happens. */
export const SEAT_START: SeatState = {
  mode: 'off',
  distances: false,
  show: { screens: true, stage: true, selected: true },
  measuring: false,
  pins: 0,
  pending: false,
  presenting: false,
  help: false,
  viewId: null,
  seat: 0,
  seats: 0,
  seatName: '',
  hint: '',
  ratings: false,
  ratingCounts: null,
  seatRating: '',
  recording: false,
  notice: '',
};

/** Seat rating colours: good, fair, poor. */
export const GRADE_COLORS = ['#30a46c', '#f5a524', RED] as const;


function ease(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

export class SeatView {
  private host: SeatHost;
  private onChange: (s: SeatState) => void;
  private state: SeatState = { ...SEAT_START, show: { ...SEAT_START.show } };
  private seats: Seat[] = [];
  private current: Seat | null = null;
  private yaw = 0;
  private pitch = 0;
  private home: {
    pos: THREE.Vector3;
    target: THREE.Vector3;
    fov: number;
  } | null = null;
  private glide: Glide | null = null;
  private selection: number[] = [];
  private overlay = new THREE.Group();
  private hover: THREE.Box3Helper | null = null;
  private labels: Array<{ el: HTMLDivElement; at: THREE.Vector3 }> = [];
  private layer: HTMLDivElement;
  private drag: {
    id: number;
    x: number;
    y: number;
    x0: number;
    y0: number;
  } | null = null;
  private hoverFrame = 0;
  private detach: () => void;
  /** Kept measurements: two world points each. */
  private pins: Array<{ a: THREE.Vector3; b: THREE.Vector3 }> = [];
  /** First spot of the measurement being made. */
  private first: THREE.Vector3 | null = null;
  /** The live line from the first spot to the pointer. */
  private rubber: { line: THREE.Line; el: HTMLDivElement; at: THREE.Vector3 } | null = null;
  private rubberFrame = 0;
  /** A press in the overview while measuring: a click if it does not move. */
  private press: { id: number; x: number; y: number } | null = null;
  private measures: SeatMeasure[] = [];
  /** Called after each render while a picture or video is being taken. */
  private onFrame: (() => void) | null = null;
  private glideMs = GLIDE_MS;
  private tourStop = false;
  /** Ratings by chair id, while ratings are on. */
  private rated = new Map<number, SeatRating>();
  private ratingMesh: THREE.InstancedMesh | null = null;
  private ratingTimer = 0;

  constructor(host: SeatHost, onChange: (s: SeatState) => void) {
    this.host = host;
    this.onChange = onChange;
    this.overlay.name = 'seat-view-overlay';
    this.overlay.renderOrder = 20;
    this.layer = document.createElement('div');
    this.layer.className = 'seat-measure-layer';
    this.layer.setAttribute('aria-hidden', 'true');
    host.wrap.appendChild(this.layer);
    this.detach = this.listen();
    seatControl.current = this;
  }

  get mode(): SeatMode {
    return this.state.mode;
  }

  /** True when seat view owns the pointer (picking a seat or seated). */
  get active(): boolean {
    return this.state.mode !== 'off';
  }

  /** True while Measure has the clicks (the 3D editor must not drag then). */
  get measuring(): boolean {
    return this.state.measuring;
  }

  get seated(): boolean {
    return this.state.mode === 'seated';
  }

  /** True while the camera belongs to seat view (seated, or gliding back). */
  takesControl(): boolean {
    return this.seated || this.glide != null;
  }

  // --- Modes ---------------------------------------------------------------

  /** Enters seat view: sits in the selected chair if one is selected, else asks for one. */
  enter(selected: number[] = this.selection): void {
    this.collectSeats();
    if (!this.seats.length) {
      this.set({ mode: 'off', hint: 'This plan has no chairs yet, so add seating first.' });
      return;
    }
    const chosen = selected.map((id) => this.seats.find((s) => s.id === id)).find(Boolean);
    if (chosen) this.sit(chosen);
    else this.set({ mode: 'pick', hint: 'Click a chair to sit in it.' });
    this.host.canvas.focus({ preventScroll: true });
  }

  /** Back to the overview, where the camera was before seat view. */
  exit(): void {
    this.clearHover();
    if (this.state.mode === 'off') return;
    const wasSeated = this.seated;
    this.current = null;
    this.set({ mode: 'off', seat: 0, seatName: '', hint: '' });
    const { camera, controls } = this.host;
    if (wasSeated && this.home) {
      const home = this.home;
      const to = this.poseLookingAt(home.pos, home.target, home.fov);
      this.startGlide(to, () => {
        controls.target.copy(home.target);
        camera.position.copy(home.pos);
        this.restoreControls();
      });
    } else {
      this.restoreControls();
    }
    this.home = null;
    this.refreshOverlay();
  }

  /** Steps to the previous (-1) or next (+1) seat in seat order. */
  step(dir: 1 | -1): void {
    if (!this.seats.length) this.collectSeats();
    if (!this.seats.length) return;
    const i = this.current ? this.seats.findIndex((s) => s.id === this.current!.id) : -1;
    const next = this.seats[(i + dir + this.seats.length) % this.seats.length]!;
    this.sit(next);
  }

  setDistances(on: boolean): void {
    this.set({ distances: on });
    this.refreshOverlay();
  }

  /** Chooses which distances the Distances toggle draws. */
  setShow(patch: Partial<DistanceKinds>): void {
    this.set({ show: { ...this.state.show, ...patch } });
    this.refreshOverlay();
  }

  /** Click-to-measure on or off. Turning it off keeps the measurements. */
  setMeasuring(on: boolean): void {
    this.first = null;
    this.clearRubber();
    this.set({ measuring: on, pending: false });
    if (on) this.host.canvas.focus({ preventScroll: true });
    this.refreshOverlay();
  }

  /** Removes every measurement. */
  clearMeasurements(): void {
    this.pins = [];
    this.first = null;
    this.clearRubber();
    this.set({ pins: 0, pending: false });
    this.pinsChanged();
  }

  /** The kept measurements, as stored with the plan and in saved views. */
  savedPins(): SavedPin[] {
    const t = (v: THREE.Vector3): [number, number, number] => [Math.round(v.x * 1000) / 1000, Math.round(v.y * 1000) / 1000, Math.round(v.z * 1000) / 1000];
    return this.pins.map((p) => ({ a: t(p.a), b: t(p.b) }));
  }

  /** Puts back measurements kept with the plan or a saved view (does not report them as changed). */
  setPins(pins: SavedPin[]): void {
    this.pins = pins.map((p) => ({ a: new THREE.Vector3(...p.a), b: new THREE.Vector3(...p.b) }));
    this.set({ pins: this.pins.length });
    this.refreshOverlay();
  }

  private pinsChanged(): void {
    this.set({ pins: this.pins.length });
    this.refreshOverlay();
    this.host.onPins?.(this.savedPins());
  }

  /** Takes off the last measurement (or the half-made one). */
  undoMeasurement(): void {
    if (this.first) {
      this.first = null;
      this.clearRubber();
      this.set({ pending: false });
      this.refreshOverlay();
      return;
    }
    this.pins.pop();
    this.pinsChanged();
  }

  /** Adds a measurement between two world points. Returns its length in metres. */
  addMeasurement(a: THREE.Vector3, b: THREE.Vector3): number {
    this.pins.push({ a: a.clone(), b: b.clone() });
    this.pinsChanged();
    return Math.hypot(b.x - a.x, b.z - a.z);
  }

  /** Measures the clear gap between two objects on the floor (AI bridge). */
  measureObjects(a: number, b: number): number | null {
    const pa = this.shapeOf(a);
    const pb = this.shapeOf(b);
    if (!pa || !pb) return null;
    const g = gapBetween(pa, pb);
    return this.addMeasurement(new THREE.Vector3(g.from[0], 0.03, g.from[1]), new THREE.Vector3(g.to[0], 0.03, g.to[1]));
  }

  /** Measures between two plan points (plan units), on the floor (AI bridge). */
  measurePlanPoints(a: { x: number; y: number }, b: { x: number; y: number }): number {
    return this.addMeasurement(new THREE.Vector3(a.x * M, 0.03, wz(a.y)), new THREE.Vector3(b.x * M, 0.03, wz(b.y)));
  }

  /** Meeting mode: the 3D view fills the screen. */
  togglePresent(): void {
    const wrap = this.host.wrap;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void wrap.requestFullscreen?.().catch(() => this.set({ hint: 'Full screen is off here, so resize the window instead.' }));
  }

  toggleHelp(on = !this.state.help): void {
    this.set({ help: on });
  }

  private shapeOf(id: number): P[] | null {
    const it = this.host.room()?.items.find((i) => i.id === id);
    if (it) return itemPolygon(it);
    const b = this.host.footprints().get(id);
    return b ? boxPolygon(b) : null;
  }

  /** The spot under a screen point: gear, a wall, else the floor. */
  pointAt(clientX: number, clientY: number): THREE.Vector3 | null {
    const { canvas, camera } = this.host;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects([...this.host.pick(), ...this.host.surfaces()], false)[0];
    if (hit) return hit.point.clone();
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
  }

  /** A click while measuring: first spot, then the second ends the measurement. */
  private measureClick(clientX: number, clientY: number): void {
    const p = this.pointAt(clientX, clientY);
    if (!p) return;
    if (!this.first) {
      this.first = p;
      this.set({ pending: true });
      this.updateRubber(clientX, clientY);
      return;
    }
    const a = this.first;
    this.first = null;
    this.clearRubber();
    this.set({ pending: false });
    this.addMeasurement(a, p);
  }

  private label(a: THREE.Vector3, b: THREE.Vector3): string {
    const fmt = (m: number) => formatLength(m / M, this.host.units(), { precision: 0 });
    const flat = Math.hypot(b.x - a.x, b.z - a.z);
    const rise = Math.abs(b.y - a.y);
    // Floor plans are about distance across the floor; a big change in
    // height (to a screen, up a truss) is said too.
    return rise > 0.3 && flat > 0.05 ? `${fmt(flat)} · ${fmt(rise)} up` : rise > 0.3 ? `${fmt(rise)} up` : fmt(flat);
  }

  private updateRubber(clientX: number, clientY: number): void {
    const a = this.first;
    const scene = this.host.scene();
    if (!a || !scene) return;
    const b = this.pointAt(clientX, clientY) ?? a;
    if (!this.rubber) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: RED, depthTest: false, transparent: true, opacity: 0.7 }));
      line.renderOrder = 22;
      line.frustumCulled = false;
      scene.add(line);
      const el = document.createElement('div');
      el.className = 'seat-measure-label is-live';
      this.layer.appendChild(el);
      this.rubber = { line, el, at: new THREE.Vector3() };
      this.labels.push({ el, at: this.rubber.at });
    }
    const pos = this.rubber.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, a.x, a.y, a.z);
    pos.setXYZ(1, b.x, b.y, b.z);
    pos.needsUpdate = true;
    this.rubber.line.updateMatrixWorld(true);
    this.rubber.at.copy(a).lerp(b, 0.5);
    this.rubber.el.textContent = this.label(a, b);
    this.host.request();
  }

  private clearRubber(): void {
    window.cancelAnimationFrame(this.rubberFrame);
    if (!this.rubber) return;
    this.rubber.line.removeFromParent();
    this.rubber.line.geometry.dispose();
    (this.rubber.line.material as THREE.Material).dispose();
    this.rubber.el.remove();
    this.labels = this.labels.filter((l) => l.el !== this.rubber!.el);
    this.rubber = null;
    this.host.request();
  }

  /** Looks at the stage from the seat again, at the normal field of view. */
  resetLook(): void {
    if (!this.current) return;
    this.aim(this.current);
    this.startGlide(this.seatPose(this.current, SEAT_FOV));
  }

  /**
   * Points the eye where a guest watches from this seat: the stage when the
   * plan has one (guests at rounds turn their chairs to it), else the way the
   * chair faces. A chair on the stage itself faces the way it is set.
   */
  private aim(seat: Seat): void {
    this.yaw = Math.atan2(-seat.fx, -seat.fz);
    this.pitch = -0.06; // a touch down, as people sit
    const room = this.host.room();
    if (!room) return;
    const risers = room.items.filter((it) => it.kind === 'riser');
    if (risers.some((it) => insidePolygon([seat.x, seat.z], itemPolygon(it)))) return;
    // The middle of the show: the stage decks, else the screens, else the
    // stage the room reader found.
    const screens = this.screens(room, this.host.footprints());
    let focus: P | null = null;
    if (risers.length) {
      const area = (it: Item3D) => Math.max(1, it.w * it.d);
      const total = risers.reduce((a, it) => a + area(it), 0);
      focus = [risers.reduce((a, it) => a + it.x * area(it), 0) * (M / total), wz(risers.reduce((a, it) => a + it.y * area(it), 0) / total)];
    } else if (screens.length) {
      focus = [screens.reduce((a, c) => a + c.x, 0) / screens.length, screens.reduce((a, c) => a + c.z, 0) / screens.length];
    } else if (room.stage) focus = [room.stage[0] * M, wz(room.stage[1])];
    if (!focus) return;
    const sx = focus[0] - seat.x;
    const sz = focus[1] - seat.z;
    if (Math.hypot(sx, sz) < 0.5) return;
    this.yaw = Math.atan2(-sx, -sz);
    // Eye level drops a little toward a stage deck.
    this.pitch = -0.03;
  }

  // --- Saved views ---------------------------------------------------------

  private views: SavedView[] = [];

  /** The plan's saved views, for PageUp / PageDown (and a presenter's clicker). */
  setViews(views: SavedView[]): void {
    this.views = views;
    if (this.state.viewId && !views.some((v) => v.id === this.state.viewId)) this.set({ viewId: null });
  }

  /** Where the camera is now, as a saved view would keep it (seated: the chair too). */
  capturePose(): Omit<SavedView, 'id' | 'name'> {
    const { camera, controls } = this.host;
    const r = (n: number) => Math.round(n * 1000) / 1000;
    const pos = camera.position;
    let target = controls.target;
    if (this.seated || this.glide) {
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      target = pos.clone().addScaledVector(dir, 3);
    }
    return {
      position: [r(pos.x), r(pos.y), r(pos.z)],
      target: [r(target.x), r(target.y), r(target.z)],
      fov: r(camera.fov),
      ...(this.seated && this.current ? { seatId: this.current.id } : {}),
      ...(this.pins.length ? { pins: this.savedPins() } : {}),
    };
  }

  /** Goes to a saved view: sits in its chair, or glides the overview camera there. */
  goToView(view: SavedView): void {
    this.clearHover();
    // A view saved with measurements shows them again (and they stay kept).
    if (view.pins?.length) {
      this.first = null;
      this.clearRubber();
      this.pins = view.pins.map((p) => ({ a: new THREE.Vector3(...p.a), b: new THREE.Vector3(...p.b) }));
      this.pinsChanged();
    }
    const target = new THREE.Vector3(...view.target);
    const fov = view.fov ?? (view.seatId != null ? SEAT_FOV : 40);
    if (view.seatId != null) {
      if (!this.seats.length) this.collectSeats();
      const seat = this.seats.find((s) => s.id === view.seatId);
      if (seat) {
        this.sit(seat);
        const d = target.clone().sub(this.eye(seat));
        this.yaw = Math.atan2(-d.x, -d.z);
        this.pitch = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -1.35, 1.35);
        this.startGlide(this.seatPose(seat, fov));
        this.set({ viewId: view.id });
        return;
      }
    }
    // An orbit view: leave seat view where we are (no trip home) and glide.
    const { camera, controls } = this.host;
    if (this.state.mode !== 'off') {
      this.current = null;
      this.home = null;
      this.set({ mode: 'off', seat: 0, seatName: '', hint: '' });
    }
    controls.enabled = false;
    const pos = new THREE.Vector3(...view.position);
    this.startGlide(this.poseLookingAt(pos, target, fov), () => {
      camera.position.copy(pos);
      controls.target.copy(target);
      this.restoreControls();
    });
    this.set({ viewId: view.id });
    this.refreshOverlay();
  }

  /** Steps to the next (+1) or previous (-1) saved view. */
  stepView(dir: 1 | -1): boolean {
    if (!this.views.length) return false;
    const i = this.views.findIndex((v) => v.id === this.state.viewId);
    const next = this.views[i < 0 ? (dir > 0 ? 0 : this.views.length - 1) : (i + dir + this.views.length) % this.views.length]!;
    this.goToView(next);
    return true;
  }

  /** Seat view as the AI bridge reports it. */
  report(): Record<string, unknown> {
    const s = this.state;
    return {
      mode: s.mode,
      seat: s.seat || null,
      seats: s.seats,
      seatId: this.current?.id ?? null,
      seatName: s.seatName || null,
      distances: s.distances,
      measuring: s.measuring,
      measurements: this.measures.map((m) => ({ label: m.label, metres: m.metres })),
      ...(s.ratings ? this.ratingsReport() : {}),
    };
  }

  // --- Pictures, tour video, ratings page ------------------------------------

  /** The 3D view as a PNG, with the measurement labels drawn in. */
  snapshot(): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const out = document.createElement('canvas');
      this.onFrame = () => {
        this.onFrame = null;
        this.composite(out, 3840);
        out.toBlob((b) => (b ? resolve(b) : reject(new Error('the picture could not be made'))), 'image/png');
      };
      this.host.request();
    });
  }

  /**
   * Records a video gliding through saved views, holding on each. The kind is
   * MP4 where this computer can make it, else WebM.
   */
  async recordTour(views: SavedView[], holdMs = 2500): Promise<{ blob: Blob; ext: 'mp4' | 'webm' }> {
    if (!views.length) throw new Error('save a view or two first');
    if (this.state.recording) throw new Error('a video is already being made');
    const type = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) throw new Error('this computer cannot record video');
    const out = document.createElement('canvas');
    this.composite(out, 1920, true);
    const rec = new MediaRecorder(out.captureStream(30), { mimeType: type, videoBitsPerSecond: 10_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    const stopped = new Promise<void>((r) => (rec.onstop = () => r()));
    this.tourStop = false;
    this.set({ recording: true });
    this.onFrame = () => this.composite(out, 1920);
    let live = true;
    const pump = () => {
      if (!live) return;
      this.host.request();
      requestAnimationFrame(pump);
    };
    pump();
    this.glideMs = 1800;
    rec.start(500);
    try {
      for (const view of views) {
        if (this.tourStop) break;
        this.goToView(view);
        const until = performance.now() + this.glideMs + holdMs;
        while (performance.now() < until && !this.tourStop) await new Promise((r) => setTimeout(r, 100));
      }
    } finally {
      live = false;
      this.glideMs = GLIDE_MS;
      this.onFrame = null;
      // One last frame, so a slow computer's video still runs to the end of the hold.
      this.composite(out, 1920);
      await new Promise((r) => setTimeout(r, 200));
      rec.stop();
      await stopped;
      this.set({ recording: false });
    }
    return { blob: new Blob(chunks, { type: type.split(';')[0] }), ext: type.startsWith('video/mp4') ? 'mp4' : 'webm' };
  }

  /** Ends a tour video early (what was recorded is kept). */
  stopTour(): void {
    this.tourStop = true;
  }

  /**
   * Draws the 3D picture and its measurement labels onto a plain canvas, at
   * most maxWidth wide. `size` only sizes the canvas (video needs a fixed size).
   */
  private composite(out: HTMLCanvasElement, maxWidth: number, size = false): void {
    const src = this.host.canvas;
    const rect = src.getBoundingClientRect();
    if (!out.width || size || !this.state.recording) {
      const scale = Math.min(1, maxWidth / src.width);
      // Video encoders want even sizes.
      out.width = Math.max(2, Math.round((src.width * scale) / 2) * 2);
      out.height = Math.max(2, Math.round((src.height * scale) / 2) * 2);
    }
    if (size) return;
    const g = out.getContext('2d');
    if (!g || !rect.width) return;
    g.drawImage(src, 0, 0, out.width, out.height);
    const k = out.width / rect.width;
    for (const l of this.labels) {
      if (l.el.style.display === 'none') continue;
      const r = l.el.getBoundingClientRect();
      if (!r.width) continue;
      const cs = getComputedStyle(l.el);
      const x = (r.left - rect.left) * k;
      const y = (r.top - rect.top) * k;
      g.fillStyle = cs.backgroundColor;
      g.beginPath();
      g.roundRect(x, y, r.width * k, r.height * k, (parseFloat(cs.borderTopLeftRadius) || 4) * k);
      g.fill();
      g.fillStyle = cs.color;
      g.font = `${cs.fontWeight} ${parseFloat(cs.fontSize) * k}px ${cs.fontFamily}`;
      g.textBaseline = 'middle';
      g.textAlign = 'left';
      g.fillText(l.el.childNodes[0]?.textContent ?? '', x + (parseFloat(cs.paddingLeft) || 6) * k, y + (r.height * k) / 2);
    }
  }

  /** Every seat with its rating, for the seat ratings page (plan units). */
  reportSeats(): ReportSeat[] {
    if (!this.seats.length) this.collectSeats();
    const room = this.host.room();
    let rated = this.rated;
    if (!rated.size && room) rated = rateSeats({ room, footprints: this.host.footprints(), pick: this.host.pick() });
    return this.seats.map((seat, i) => ({
      id: seat.id,
      n: i + 1,
      name: seat.place ?? seat.name,
      x: seat.x / M,
      y: planY(seat.z),
      rating: rated.get(seat.id),
    }));
  }

  /** The seat ratings page (HTML, printed to PDF by the main process). */
  reportHtml(planName: string): string {
    const room = this.host.room();
    if (!room) throw new Error('the 3D view is not ready');
    const seats = this.reportSeats();
    if (!seats.length) throw new Error('this plan has no chairs yet');
    if (!seats.some((s) => s.rating)) throw new Error('add a screen or a stage to rate the seats');
    const date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    return seatReportHtml({ planName, room, seats, colors: GRADE_COLORS, date });
  }

  // --- Seat ratings ------------------------------------------------------------

  /** Colours every chair by its view (G). */
  setRatings(on: boolean): void {
    if (on === this.state.ratings) return;
    if (!on) {
      this.clearRatings();
      this.set({ ratings: false, ratingCounts: null, seatRating: '' });
      return;
    }
    this.set({ ratings: true });
    this.computeRatings();
  }

  /** Sits in the worst-rated seat. Returns false when nothing is rated. */
  sitWorst(): boolean {
    if (!this.state.ratings) this.setRatings(true);
    let worst: Seat | null = null;
    let score = -Infinity;
    for (const seat of this.seats) {
      const r = this.rated.get(seat.id);
      if (r && r.score > score) {
        score = r.score;
        worst = seat;
      }
    }
    if (!worst) return false;
    this.sit(worst);
    return true;
  }

  /** Ratings for the AI bridge: counts, the current seat, and the worst few. */
  private ratingsReport(): Record<string, unknown> {
    const c = this.state.ratingCounts;
    const one = (seat: Seat) => {
      const r = this.rated.get(seat.id);
      return r
        ? { seat: this.seats.indexOf(seat) + 1, id: seat.id, name: seat.place ?? seat.name, rating: GRADE_NAMES[r.grade].toLowerCase(), reasons: r.reasons }
        : null;
    };
    const worst = this.seats
      .filter((seat) => (this.rated.get(seat.id)?.grade ?? 0) > 0)
      .sort((a, b) => this.rated.get(b.id)!.score - this.rated.get(a.id)!.score)
      .slice(0, 5)
      .map(one);
    return {
      ratings: c ? { good: c[0], fair: c[1], poor: c[2] } : null,
      currentRating: this.current ? one(this.current) : null,
      worstSeats: worst,
    };
  }

  private computeRatings(): void {
    window.clearTimeout(this.ratingTimer);
    this.clearRatings();
    if (!this.seats.length) this.collectSeats();
    const room = this.host.room();
    if (!room || !this.host.scene()) return;
    this.rated = rateSeats({ room, footprints: this.host.footprints(), pick: this.host.pick() });
    if (!this.rated.size) {
      this.set({ ratingCounts: null, seatRating: '', hint: 'Add a screen or a stage to rate the seats.' });
      return;
    }
    const counts: [number, number, number] = [0, 0, 0];
    for (const r of this.rated.values()) counts[r.grade]++;
    this.drawRatings();
    this.set({ ratingCounts: counts, seatRating: this.current ? ratingLine(this.rated.get(this.current.id) ?? null) : '' });
  }

  /** A coloured disc on the floor under each rated chair. */
  private drawRatings(): void {
    this.clearRatings(false);
    const scene = this.host.scene();
    const seats = this.seats.filter((s) => this.rated.has(s.id));
    if (!scene || !seats.length) return;
    const geo = new THREE.CircleGeometry(0.34, 28).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, seats.length);
    mesh.name = 'seat-ratings';
    const colors = GRADE_COLORS.map((c) => new THREE.Color(c));
    const m = new THREE.Matrix4();
    seats.forEach((seat, i) => {
      m.makeTranslation(seat.x, seat.floor + 0.012, seat.z);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, colors[this.rated.get(seat.id)!.grade]!);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.renderOrder = 1;
    mesh.raycast = () => undefined;
    scene.add(mesh);
    this.ratingMesh = mesh;
    this.host.request();
  }

  private clearRatings(forget = true): void {
    if (forget) this.rated.clear();
    const mesh = this.ratingMesh;
    if (!mesh) return;
    mesh.removeFromParent();
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
    mesh.dispose();
    this.ratingMesh = null;
    this.host.request();
  }

  /** True once the room is read and its chairs are known. */
  ready(): boolean {
    if (!this.host.room()) return false;
    if (!this.seats.length) this.collectSeats();
    return true;
  }

  /**
   * Sits by chair id, by seat number (1-based, seat order), or in the chair
   * nearest a plan point (plan units). Returns false when there is no such chair.
   */
  sitBy(target: { id?: number; number?: number; x?: number; y?: number }): boolean {
    if (!this.seats.length) this.collectSeats();
    let seat: Seat | undefined;
    if (target.id != null) seat = this.seats.find((s) => s.id === target.id);
    else if (target.number != null) seat = this.seats[Math.round(target.number) - 1];
    else if (target.x != null && target.y != null) {
      const p: P = [target.x * M, wz(target.y)];
      let best = Infinity;
      for (const s of this.seats) {
        const d = d2(p, [s.x, s.z]);
        if (d < best) {
          best = d;
          seat = s;
        }
      }
    }
    if (!seat) return false;
    this.sit(seat);
    return true;
  }

  /** Turns the eye from where it looks: degrees to the right (positive) and up. */
  turn(rightDeg: number, upDeg: number): void {
    if (!this.seated || !this.current) return;
    this.yaw -= (rightDeg * Math.PI) / 180;
    this.pitch = THREE.MathUtils.clamp(this.pitch + (upDeg * Math.PI) / 180, -1.35, 1.35);
    if (this.glide) this.startGlide(this.seatPose(this.current, this.glide.to.fov));
    this.host.request();
  }

  setSelection(ids: number[]): void {
    this.selection = ids;
    this.refreshOverlay();
  }

  /**
   * A click on the 3D view. Returns true when seat view used it (sitting in
   * a chair), false to let the view select as usual.
   */
  click(id: number | undefined, extend: boolean): boolean {
    // Measuring took this click already (see listen()).
    if (this.state.measuring) return true;
    if (this.state.mode === 'off' || extend) return false;
    const seat = id == null ? undefined : this.seats.find((s) => s.id === id);
    if (seat) {
      this.sit(seat);
      return true;
    }
    if (this.state.mode === 'pick') {
      this.set({
        hint: id == null ? 'Click a chair to sit in it.' : 'That is not a chair, so click a chair instead.',
      });
      return true;
    }
    return false;
  }

  /** Called after the scene was rebuilt (the plan changed). */
  rebuilt(): void {
    this.clearHover();
    // The live line lived in the old scene.
    this.first = null;
    this.clearRubber();
    if (this.state.pending) this.set({ pending: false });
    this.collectSeats();
    if (this.current) {
      const again = this.seats.find((s) => s.id === this.current!.id);
      if (again) this.current = again;
      this.set({
        seats: this.seats.length,
        seat: again ? this.seats.indexOf(again) + 1 : this.state.seat,
      });
    }
    this.refreshOverlay();
    if (this.state.ratings) {
      // The plan changed: rate again once edits settle.
      this.clearRatings();
      window.clearTimeout(this.ratingTimer);
      this.ratingTimer = window.setTimeout(() => this.computeRatings(), 300);
    }
  }

  /** Moves the camera for this frame. Returns true while it is still gliding. */
  tick(): boolean {
    const { camera } = this.host;
    const g = this.glide;
    if (g) {
      const t = Math.min(1, (performance.now() - g.start) / this.glideMs);
      const k = ease(t);
      camera.position.lerpVectors(g.from.pos, g.to.pos, k);
      camera.quaternion.slerpQuaternions(g.from.quat, g.to.quat, k);
      const fov = g.from.fov + (g.to.fov - g.from.fov) * k;
      if (camera.fov !== fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      if (t >= 1) {
        this.glide = null;
        g.done?.();
        return false;
      }
      return true;
    }
    if (this.seated) this.applyLook();
    return false;
  }

  /** Keeps the distance labels on their lines. Call after each render. */
  afterRender(): void {
    this.placeLabels();
    this.onFrame?.();
  }

  private placeLabels(): void {
    if (!this.labels.length) return;
    const { camera, canvas } = this.host;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const v = new THREE.Vector3();
    for (const l of this.labels) {
      v.copy(l.at).project(camera);
      const behind = v.z > 1 || v.z < -1;
      l.el.style.display = behind ? 'none' : '';
      if (!behind) l.el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -50%)`;
    }
  }

  dispose(): void {
    if (seatControl.current === this) seatControl.current = null;
    this.detach();
    this.clearHover();
    this.clearOverlay();
    window.clearTimeout(this.ratingTimer);
    this.clearRatings();
    this.layer.remove();
    window.cancelAnimationFrame(this.hoverFrame);
  }

  // --- Seats and camera ------------------------------------------------------

  private collectSeats(): void {
    const room = this.host.room();
    const fp = this.host.footprints();
    if (!room) {
      this.seats = [];
      return;
    }
    const chairs: Seat[] = room.items
      .filter((it) => it.kind === 'chair' && fp.has(it.id))
      .map((it) => ({
        id: it.id,
        name: it.name,
        x: it.x * M,
        z: wz(it.y),
        floor: Math.max(0, fp.get(it.id)!.min.y),
        fx: Math.cos(it.facing),
        fz: -Math.sin(it.facing),
      }));
    const toWorld = (p: P | null): P | null => (p ? [p[0] * M, wz(p[1])] : null);
    this.seats = seatOrder(chairs, toWorld(room.stage), toWorld(room.audience));
    const places = tablePlaces(room, this.host.texts?.() ?? []);
    for (const s of this.seats) s.place = places.get(s.id);
    if (this.state.seats !== this.seats.length) this.set({ seats: this.seats.length });
  }

  private sit(seat: Seat): void {
    this.clearHover();
    const { camera, controls } = this.host;
    if (!this.home) {
      this.home = {
        pos: camera.position.clone(),
        target: controls.target.clone(),
        fov: camera.fov,
      };
    }
    controls.enabled = false;
    this.current = seat;
    this.aim(seat);
    this.set({
      mode: 'seated',
      seat: this.seats.indexOf(seat) + 1,
      seatName: seat.place ?? seat.name,
      hint: 'Drag to look around, or click another chair to move.',
      seatRating: this.state.ratings ? ratingLine(this.rated.get(seat.id) ?? null) : '',
    });
    this.startGlide(this.seatPose(seat, SEAT_FOV));
    this.refreshOverlay();
  }

  private eye(seat: Seat): THREE.Vector3 {
    // A few inches behind the seat's centre, where a seated head is.
    return new THREE.Vector3(seat.x - seat.fx * 3 * IN, seat.floor + SEATED_EYE, seat.z - seat.fz * 3 * IN);
  }

  private seatPose(seat: Seat, fov: number): Pose {
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    return { pos: this.eye(seat), quat, fov };
  }

  private poseLookingAt(pos: THREE.Vector3, target: THREE.Vector3, fov: number): Pose {
    const m = new THREE.Matrix4().lookAt(pos, target, new THREE.Vector3(0, 1, 0));
    return {
      pos: pos.clone(),
      quat: new THREE.Quaternion().setFromRotationMatrix(m),
      fov,
    };
  }

  private startGlide(to: Pose, done?: () => void): void {
    const { camera } = this.host;
    this.glide = {
      from: {
        pos: camera.position.clone(),
        quat: camera.quaternion.clone(),
        fov: camera.fov,
      },
      to,
      start: performance.now(),
      done,
    };
    const pump = () => {
      this.host.request();
      if (this.glide) requestAnimationFrame(pump);
    };
    pump();
  }

  private applyLook(): void {
    const { camera } = this.host;
    camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
  }

  private look(dYaw: number, dPitch: number): void {
    if (!this.seated || this.glide) return;
    this.yaw += dYaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dPitch, -1.35, 1.35);
    this.host.request();
  }

  private zoom(factor: number): void {
    if (!this.seated || this.glide) return;
    const { camera } = this.host;
    camera.fov = THREE.MathUtils.clamp(camera.fov * factor, 18, 95);
    camera.updateProjectionMatrix();
    this.host.request();
  }

  private restoreControls(): void {
    const { camera, controls } = this.host;
    controls.enabled = true;
    camera.lookAt(controls.target);
    controls.update();
    this.host.request();
  }

  // --- Input -------------------------------------------------------------

  private listen(): () => void {
    const { wrap, canvas } = this.host;
    // Radians per pixel: the room moves with the finger at the current zoom.
    const perPx = () => (this.host.camera.fov * Math.PI) / 180 / Math.max(1, canvas.clientHeight);

    const onWheel = (e: WheelEvent) => {
      if (!this.seated || e.target !== canvas) return;
      // Seat view's, not the orbit navigation's.
      e.preventDefault();
      e.stopPropagation();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      if (e.ctrlKey) this.zoom(Math.exp(dy * 0.01));
      else if (isWheel(e)) this.zoom(Math.exp(Math.sign(dy) * Math.min(Math.abs(dy), 240) * 0.0015));
      // Two-finger scroll moves the room like a drag would.
      else this.look(-dx * perPx(), -dy * perPx());
    };

    // While seated, every pointer event on the canvas is seat view's: the
    // orbit controls and the view's own pan drags must not move the eye.
    const ours = (e: Event) => this.seated && e.target === canvas;
    const onDown = (e: PointerEvent) => {
      // Measuring in the overview: orbit drags still work, a still click measures.
      if (!this.seated && this.state.measuring && e.target === canvas && e.button === 0) {
        this.press = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }
      if (!ours(e)) return;
      e.stopPropagation();
      canvas.focus({ preventScroll: true });
      if (e.button !== 0) return;
      this.drag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        x0: e.clientX,
        y0: e.clientY,
      };
      canvas.setPointerCapture?.(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (this.drag && e.pointerId === this.drag.id) {
        e.stopPropagation();
        const k = perPx();
        this.look((e.clientX - this.drag.x) * k, (e.clientY - this.drag.y) * k);
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
        return;
      }
      if (ours(e)) e.stopPropagation();
      if (this.first && e.target === canvas && e.buttons === 0) {
        const x = e.clientX;
        const y = e.clientY;
        window.cancelAnimationFrame(this.rubberFrame);
        this.rubberFrame = window.requestAnimationFrame(() => this.updateRubber(x, y));
        return;
      }
      if (this.active && !this.state.measuring && e.target === canvas && e.buttons === 0) this.queueHover(e.clientX, e.clientY);
    };
    const onUp = (e: PointerEvent) => {
      const pr = this.press;
      if (pr && e.pointerId === pr.id) {
        this.press = null;
        if (e.type === 'pointerup' && this.state.measuring && Math.hypot(e.clientX - pr.x, e.clientY - pr.y) <= 4) {
          // The event goes on, so the orbit controls see their drag end;
          // click() tells the view's own click handler not to select.
          this.measureClick(e.clientX, e.clientY);
          return;
        }
      }
      const d = this.drag;
      if (!ours(e) && !(d && e.pointerId === d.id)) return;
      e.stopPropagation();
      if (!d || e.pointerId !== d.id) return;
      this.drag = null;
      if (e.type !== 'pointerup' || Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 4) return;
      if (this.state.measuring) return this.measureClick(e.clientX, e.clientY);
      const id = this.itemAt(e.clientX, e.clientY);
      const extend = e.shiftKey || e.metaKey;
      if (!this.click(id, extend)) this.host.select(id, extend);
    };
    const onDouble = (e: MouseEvent) => {
      // Double-click fits the room in the overview; seated it looks ahead.
      if (!ours(e)) return;
      e.stopPropagation();
      this.resetLook();
    };
    const onLeave = () => this.clearHover();

    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const st = this.state;
      let used = true;
      // Keys that work in the overview as in seat view.
      switch (e.key) {
        case 'm':
        case 'M':
          this.setMeasuring(!st.measuring);
          break;
        case 'd':
        case 'D':
          this.setDistances(!st.distances);
          break;
        // F is the app's Present (panels hidden); the bar's Full screen button fills the screen.
        case 'g':
        case 'G':
          this.setRatings(!st.ratings);
          break;
        case '?':
          this.toggleHelp();
          break;
        case 'PageDown':
          // Presenter clickers send PageDown / PageUp: next and previous view.
          used = this.stepView(1);
          break;
        case 'PageUp':
          used = this.stepView(-1);
          break;
        case 'Backspace':
        case 'Delete':
          if (st.measuring && (this.first || this.pins.length)) this.undoMeasurement();
          else used = false;
          break;
        case 'Escape':
          // One thing at a time: the keys card, the half-made measurement,
          // measuring, then seat view.
          if (st.help) this.toggleHelp(false);
          else if (this.first) this.undoMeasurement();
          else if (st.measuring) this.setMeasuring(false);
          else if (this.active) this.exit();
          else used = false;
          break;
        default:
          used = false;
      }
      if (!used && this.seated) {
        const turn = e.shiftKey ? 0.35 : 0.1;
        used = true;
        switch (e.key) {
          case 'ArrowLeft':
            this.look(turn, 0);
            break;
          case 'ArrowRight':
            this.look(-turn, 0);
            break;
          case 'ArrowUp':
            this.look(0, turn * 0.7);
            break;
          case 'ArrowDown':
            this.look(0, -turn * 0.7);
            break;
          case ']':
            this.step(1);
            break;
          case '[':
            this.step(-1);
            break;
          case 'r':
          case 'R':
            this.resetLook();
            break;
          case '+':
          case '=':
            this.zoom(0.85);
            break;
          case '-':
          case '_':
            this.zoom(1 / 0.85);
            break;
          default:
            used = false;
        }
      }
      if (used) {
        // Keep the orbit keys and the app's shortcuts (Escape deselects) out of it.
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onFullscreen = () => {
      this.set({ presenting: document.fullscreenElement === wrap });
      // Labels follow the new size on the next frame.
      this.host.request();
    };

    // Capture on the wrapper runs before the canvas's own listeners.
    wrap.addEventListener('wheel', onWheel, { capture: true, passive: false });
    wrap.addEventListener('keydown', onKey, { capture: true });
    wrap.addEventListener('pointerdown', onDown, { capture: true });
    wrap.addEventListener('pointermove', onMove, { capture: true });
    wrap.addEventListener('pointerup', onUp, { capture: true });
    wrap.addEventListener('pointercancel', onUp, { capture: true });
    wrap.addEventListener('dblclick', onDouble, { capture: true });
    document.addEventListener('fullscreenchange', onFullscreen);
    canvas.addEventListener('pointerleave', onLeave);
    return () => {
      wrap.removeEventListener('wheel', onWheel, { capture: true });
      wrap.removeEventListener('keydown', onKey, { capture: true });
      wrap.removeEventListener('pointerdown', onDown, { capture: true });
      wrap.removeEventListener('pointermove', onMove, { capture: true });
      wrap.removeEventListener('pointerup', onUp, { capture: true });
      wrap.removeEventListener('pointercancel', onUp, { capture: true });
      wrap.removeEventListener('dblclick', onDouble, { capture: true });
      document.removeEventListener('fullscreenchange', onFullscreen);
      canvas.removeEventListener('pointerleave', onLeave);
    };
  }

  /** Which item is under a screen point. */
  itemAt(clientX: number, clientY: number): number | undefined {
    const { canvas, camera } = this.host;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(this.host.pick(), false)[0];
    const ids = hit?.object.userData.ids as number[] | undefined;
    return hit && ids ? ids[hit.instanceId ?? 0] : undefined;
  }

  private queueHover(x: number, y: number): void {
    window.cancelAnimationFrame(this.hoverFrame);
    this.hoverFrame = window.requestAnimationFrame(() => {
      const id = this.itemAt(x, y);
      const seat = id == null ? undefined : this.seats.find((s) => s.id === id);
      if (seat && seat.id === this.current?.id) return this.clearHover();
      if (!seat) return this.clearHover();
      if (this.hover?.userData.id === seat.id) return;
      this.clearHover();
      const box = this.host.footprints().get(seat.id);
      const scene = this.host.scene();
      if (!box || !scene) return;
      const helper = new THREE.Box3Helper(box.clone().expandByScalar(0.04), new THREE.Color(RED));
      (helper.material as THREE.LineBasicMaterial).depthTest = false;
      helper.renderOrder = 11;
      helper.userData.id = seat.id;
      scene.add(helper);
      helper.updateMatrixWorld(true);
      this.hover = helper;
      this.host.canvas.style.cursor = 'pointer';
      this.host.canvas.title = `Sit here: ${seat.name}`;
      this.host.request();
    });
  }

  private clearHover(): void {
    if (!this.hover) return;
    this.hover.removeFromParent();
    this.hover.geometry.dispose();
    (this.hover.material as THREE.Material).dispose();
    this.hover = null;
    this.host.canvas.style.cursor = '';
    this.host.canvas.title = '';
    this.host.request();
  }

  // --- Distances -----------------------------------------------------------

  private clearOverlay(): void {
    this.overlay.removeFromParent();
    for (const o of this.overlay.children) {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    }
    this.overlay.clear();
    // The live measuring line keeps its label.
    const live = this.rubber?.el;
    for (const l of this.labels) if (l.el !== live) l.el.remove();
    this.labels = this.labels.filter((l) => l.el === live);
    this.measures = [];
  }

  /** Redraws the distance lines for the current seat and selection. */
  refreshOverlay(): void {
    this.clearOverlay();
    const scene = this.host.scene();
    const room = this.host.room();
    if (!scene || !room || (!this.state.distances && !this.pins.length)) {
      this.set({ hint: this.seated ? this.state.hint : '' });
      this.host.request();
      return;
    }
    const show = this.state.distances ? this.state.show : { screens: false, stage: false, selected: false };
    const units = this.host.units();
    const fmt = (m: number) => formatLength(m / M, units, { precision: 0 });
    // `label` is where along the line its label sits: lines from the seat
    // start under the eye, so theirs go out toward the far end.
    const segs: Array<{ a: THREE.Vector3; b: THREE.Vector3; text: string; metres: number; label?: number; pin?: number }> = [];
    const fp = this.host.footprints();
    const byId = new Map(room.items.map((it) => [it.id, it]));
    const shapeOf = (id: number): P[] | null => {
      const it = byId.get(id);
      if (it) return itemPolygon(it);
      const b = fp.get(id);
      return b ? boxPolygon(b) : null;
    };
    const short = (name: string) => (name.length > 22 ? `${name.slice(0, 21)}…` : name);
    const lift = 0.03;

    if (this.current) {
      const seat = this.current;
      const eye = this.eye(seat);
      const at: P = [seat.x, seat.z];
      const floorY = seat.floor + lift;
      // Screens: eye to the middle of each picture, nearest three.
      const screens = this.screens(room, fp)
        .map((c) => ({ c, d: c.distanceTo(eye) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 3);
      if (show.screens) for (const s of screens) segs.push({ a: eye, b: s.c, text: `Screen ${fmt(s.d)}`, metres: s.d, label: 0.85 });
      // Stage edge: the nearest edge of any riser, along the floor.
      let stage: { p: P; d: number; top: number } | null = null;
      for (const it of room.items) {
        if (it.kind !== 'riser') continue;
        const poly = itemPolygon(it);
        if (insidePolygon(at, poly)) {
          stage = null;
          break;
        }
        const p = closestOnPolygon(at, poly);
        const d = Math.sqrt(d2(at, p));
        if (!stage || d < stage.d) stage = { p, d, top: fp.get(it.id)?.max.y ?? 0 };
      }
      if (stage && show.stage) {
        segs.push({
          a: new THREE.Vector3(at[0], floorY, at[1]),
          b: new THREE.Vector3(stage.p[0], lift, stage.p[1]),
          text: `Stage edge ${fmt(stage.d)}`,
          metres: stage.d,
          label: 0.75,
        });
      }
      // Anything selected: seat to its nearest edge.
      for (const id of show.selected ? this.selection : []) {
        if (id === seat.id) continue;
        const poly = shapeOf(id);
        if (!poly) continue;
        const p = insidePolygon(at, poly) ? at : closestOnPolygon(at, poly);
        const d = Math.sqrt(d2(at, p));
        const name = byId.get(id)?.name ?? 'Item';
        segs.push({
          a: new THREE.Vector3(at[0], floorY, at[1]),
          b: new THREE.Vector3(p[0], lift, p[1]),
          text: `${short(name)} ${fmt(d)}`,
          metres: d,
          label: 0.75,
        });
      }
    } else {
      // Between items selected in turn: the clear gap on the floor.
      for (let i = 1; show.selected && i < this.selection.length; i++) {
        const a = shapeOf(this.selection[i - 1]!);
        const b = shapeOf(this.selection[i]!);
        if (!a || !b) continue;
        const g = gapBetween(a, b);
        if (g.gap === 0) {
          const c = new THREE.Vector3(g.from[0], lift, g.from[1]);
          segs.push({ a: c, b: c.clone(), text: 'Touching', metres: 0 });
          continue;
        }
        segs.push({
          a: new THREE.Vector3(g.from[0], lift, g.from[1]),
          b: new THREE.Vector3(g.to[0], lift, g.to[1]),
          text: `${fmt(g.gap)} clear`,
          metres: g.gap,
        });
      }
    }

    // Kept measurements, numbered so the client can be told "measurement 2".
    this.pins.forEach((pin, i) => {
      segs.push({ a: pin.a, b: pin.b, text: this.label(pin.a, pin.b), metres: Math.hypot(pin.b.x - pin.a.x, pin.b.z - pin.a.z), pin: i });
    });
    this.measures = segs.map((sg) => ({ label: sg.text, metres: sg.metres }));
    if (segs.length) {
      const pts: number[] = [];
      const ends: number[] = [];
      for (const s of segs) {
        pts.push(s.a.x, s.a.y, s.a.z, s.b.x, s.b.y, s.b.z);
        ends.push(s.a.x, s.a.y, s.a.z, s.b.x, s.b.y, s.b.z);
      }
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const lines = new THREE.LineSegments(
        lg,
        new THREE.LineBasicMaterial({
          color: RED,
          depthTest: false,
          transparent: true,
        }),
      );
      lines.renderOrder = 20;
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', new THREE.Float32BufferAttribute(ends, 3));
      const dots = new THREE.Points(
        pg,
        new THREE.PointsMaterial({
          color: RED,
          size: 7,
          sizeAttenuation: false,
          depthTest: false,
          transparent: true,
        }),
      );
      dots.renderOrder = 21;
      this.overlay.add(lines, dots);
      for (const s of segs) {
        const el = document.createElement('div');
        el.className = 'seat-measure-label';
        el.textContent = s.text;
        if (s.pin != null) {
          const pin = s.pin;
          el.classList.add('is-pin');
          const x = document.createElement('button');
          x.type = 'button';
          x.className = 'seat-measure-remove';
          x.textContent = '×';
          x.title = 'Remove this measurement';
          x.setAttribute('aria-label', `Remove measurement ${s.text}`);
          x.addEventListener('click', (ev) => {
            ev.stopPropagation();
            this.pins.splice(pin, 1);
            this.pinsChanged();
          });
          el.appendChild(x);
        }
        this.layer.appendChild(el);
        this.labels.push({ el, at: s.a.clone().lerp(s.b, s.label ?? 0.5) });
      }
      scene.add(this.overlay);
      this.overlay.updateMatrixWorld(true);
    }
    this.set({
      hint:
        this.seated || !this.state.distances || !show.selected || this.selection.length >= 2
          ? this.seated
            ? this.state.hint
            : ''
          : 'Shift-click two items to see the gap between them.',
    });
    this.host.request();
    // Labels need a frame to find their places.
    requestAnimationFrame(() => this.afterRender());
  }

  /** Middles of every screen picture: placed screens and panels, and screens cut into drape. */
  private screens(room: Room3D, fp: Map<number, THREE.Box3>): THREE.Vector3[] {
    return screenTargets(room, fp).map((s) => s.c);
  }

  /** Shows a short message for a few seconds. */
  say(text: string): void {
    window.clearTimeout(this.noticeTimer);
    this.set({ notice: text });
    this.noticeTimer = window.setTimeout(() => this.set({ notice: '' }), 6000);
  }
  private noticeTimer = 0;

  private set(patch: Partial<SeatState>): void {
    this.state = { ...this.state, ...patch };
    this.onChange(this.state);
  }
}

function isWheel(e: WheelEvent): boolean {
  if (e.deltaMode !== 0) return true;
  if (e.deltaX !== 0) return false;
  const y = Math.abs(e.deltaY);
  return y >= 50 && Number.isInteger(e.deltaY) && (y % 120 === 0 || y % 100 === 0 || y % 53 === 0);
}
