/**
 * Walk: move through the 3D plan at standing eye height, up and down stairs
 * and between floors in an elevator.
 *
 *   W A S D, arrow keys   walk (Shift walks faster)
 *   drag                  look around
 *   1–9 in an elevator    ride to that stop (or click a floor on the bar)
 *   Esc                   back to the overview
 *
 * The ground under you is the floor you are on, or the stair you are on:
 * walking onto a flight climbs it, so the top of the stairs is the next floor.
 * A step down of more than a stair riser (a mezzanine edge, a stair opening)
 * is not taken, the way a rail would stop you.
 *
 * Like seat view it takes the camera while active (OrbitControls off) and
 * uses capture listeners on the 3D view, so edit drags never move the eye.
 */
import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import type { WalkMap } from './Plan3DView.js';

/** Standing eye height, metres (5′4″). */
export const STANDING_EYE = 1.63;
/** How far past the top step a flight still carries you, metres. */
const STAIR_LANDING = 0.9;
const WALK = 1.4;
const RUN = 3.2;
const STEP_UP = 0.6;
const RIDE_MS = 2200;

export interface WalkState {
  active: boolean;
  /** The floor underfoot. */
  floor: string;
  floorName: string;
  /** Standing in an elevator car: its stops, bottom first. */
  elevator: Array<{ id: string; name: string; here: boolean }> | null;
  riding: boolean;
  hint: string;
}

export const WALK_START: WalkState = { active: false, floor: '', floorName: '', elevator: null, riding: false, hint: '' };

export interface WalkHost {
  canvas: HTMLCanvasElement;
  wrap: HTMLElement;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  request: () => void;
  map: () => WalkMap | null;
}

const KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

type Rect = { minX: number; minZ: number; maxX: number; maxZ: number };

function inRect(r: Rect, x: number, z: number, pad = 0): boolean {
  return x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad;
}

/**
 * The ground at (x, z) for someone whose feet are at `y`: a stair they are
 * on, else the highest floor under them that is not above their knees.
 * Null when there is nothing to stand on within a step.
 */
export function groundAt(map: WalkMap, x: number, z: number, y: number): number | null {
  for (const s of map.stairs) {
    const along = (x - s.x) * s.ux + (z - s.z) * s.uz + s.run / 2;
    const across = -(x - s.x) * s.uz + (z - s.z) * s.ux;
    // The top step doubles as a landing, so a flight drawn a little short of
    // the floor above still lets people off.
    if (along < -0.05 || along > s.run + STAIR_LANDING || Math.abs(across) > s.width / 2) continue;
    const sy = s.y0 + ((s.y1 - s.y0) * Math.max(0, Math.min(s.run, along))) / s.run;
    if (Math.abs(sy - y) <= STEP_UP) return sy;
  }
  let best: number | null = null;
  for (const f of map.floors) {
    if (!inRect(f.rect, x, z)) continue;
    if (f.y > y + 0.3) continue;
    // A stair or elevator opening in this floor is not something to stand on.
    const hole =
      map.stairs.some((s) => Math.abs(s.y1 - f.y) < 0.05 && Math.abs((x - s.x) * s.ux + (z - s.z) * s.uz) < s.run / 2 && Math.abs(-(x - s.x) * s.uz + (z - s.z) * s.ux) < s.width / 2);
    if (hole) continue;
    if (best == null || f.y > best) best = f.y;
  }
  if (best == null || y - best > STEP_UP) return null;
  return best;
}

export class WalkView {
  private state: WalkState = WALK_START;
  private yaw = 0;
  private pitch = 0;
  private feet = new THREE.Vector3();
  private held = new Map<string, [number, number]>();
  private fast = false;
  private last = 0;
  private drag: { x: number; y: number; yaw: number; pitch: number } | null = null;
  private ride: { from: number; to: number; start: number; floor: string } | null = null;
  private home: { pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;
  private readonly off: Array<() => void> = [];

  constructor(
    private readonly host: WalkHost,
    private readonly onChange: (s: WalkState) => void,
  ) {}

  get active(): boolean {
    return this.state.active;
  }

  takesControl(): boolean {
    return this.state.active;
  }

  private set(patch: Partial<WalkState>): void {
    this.state = { ...this.state, ...patch };
    this.onChange(this.state);
  }

  /** Starts walking on `floorId` (or the lowest floor), where the overview is looking. */
  enter(floorId?: string | null): void {
    const map = this.host.map();
    if (!map || !map.floors.length) return;
    const { camera, controls } = this.host;
    this.home = { pos: camera.position.clone(), target: controls.target.clone(), fov: camera.fov };
    const floor = map.floors.find((f) => f.id === floorId) ?? map.floors.find((f) => f.y === 0) ?? map.floors[0]!;
    const r = floor.rect;
    const t = controls.target;
    const x = Math.min(r.maxX - 0.5, Math.max(r.minX + 0.5, t.x));
    const z = Math.min(r.maxZ - 0.5, Math.max(r.minZ + 0.5, t.z));
    this.feet.set(x, floor.y, z);
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = 0;
    controls.enabled = false;
    camera.fov = 62;
    camera.updateProjectionMatrix();
    this.attach();
    this.last = performance.now();
    this.set({ active: true, hint: 'W A S D or arrows to walk, drag to look, Esc to stop.' });
    this.update();
    this.host.canvas.focus({ preventScroll: true });
    this.host.request();
  }

  /** Back to the overview. Returns the floor you were on. */
  exit(): string {
    if (!this.state.active) return '';
    const floor = this.state.floor;
    this.detach();
    this.held.clear();
    this.ride = null;
    const { camera, controls } = this.host;
    if (this.home) {
      camera.position.copy(this.home.pos);
      controls.target.copy(this.home.target);
      camera.fov = this.home.fov;
      camera.updateProjectionMatrix();
    }
    this.home = null;
    controls.enabled = true;
    controls.update();
    this.set({ ...WALK_START });
    this.host.request();
    return floor;
  }

  /** Rides the elevator you are standing in to a floor. */
  rideTo(floorId: string): boolean {
    const map = this.host.map();
    const car = map && this.carHere(map);
    const stop = car?.stops.find((s) => s.id === floorId);
    if (!car || !stop || this.ride) return false;
    this.ride = { from: this.feet.y, to: stop.y, start: performance.now(), floor: stop.id };
    this.set({ riding: true });
    this.host.request();
    return true;
  }

  /** Called each frame while active. Returns true while anything moves. */
  tick(): boolean {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const map = this.host.map();
    if (!map) return false;
    let moving = false;
    if (this.ride) {
      const t = Math.min(1, (now - this.ride.start) / RIDE_MS);
      const k = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.feet.y = this.ride.from + (this.ride.to - this.ride.from) * k;
      moving = true;
      if (t >= 1) {
        this.ride = null;
        this.set({ riding: false });
      }
    } else if (this.held.size) {
      let fx = 0;
      let fz = 0;
      for (const [sx, sz] of this.held.values()) {
        fx += sx;
        fz += sz;
      }
      const len = Math.hypot(fx, fz);
      if (len > 0) {
        const speed = (this.fast ? RUN : WALK) * dt;
        // Forward is where you look, flattened; right is a quarter turn of it.
        const fwd = new THREE.Vector2(-Math.sin(this.yaw), -Math.cos(this.yaw));
        const right = new THREE.Vector2(-fwd.y, fwd.x);
        const dx = (fwd.x * fz + right.x * fx) * (speed / len);
        const dz = (fwd.y * fz + right.y * fx) * (speed / len);
        this.step(map, dx, dz);
        moving = true;
      }
    }
    this.update();
    return moving || this.drag != null;
  }

  /** Moves the feet if there is ground there; slides along an edge otherwise. */
  private step(map: WalkMap, dx: number, dz: number): void {
    const tryAt = (x: number, z: number): boolean => {
      const g = groundAt(map, x, z, this.feet.y);
      if (g == null) return false;
      this.feet.set(x, g, z);
      return true;
    };
    if (tryAt(this.feet.x + dx, this.feet.z + dz)) return;
    if (Math.abs(dx) > 1e-6 && tryAt(this.feet.x + dx, this.feet.z)) return;
    if (Math.abs(dz) > 1e-6) tryAt(this.feet.x, this.feet.z + dz);
  }

  private carHere(map: WalkMap): WalkMap['elevators'][number] | null {
    for (const e of map.elevators) {
      const fx = Math.cos(e.facing);
      const fz = Math.sin(e.facing);
      const lx = this.feet.x - e.x;
      const lz = this.feet.z - e.z;
      const along = lx * fx + lz * fz;
      const across = -lx * fz + lz * fx;
      if (Math.abs(along) <= e.d / 2 + 0.3 && Math.abs(across) <= e.w / 2) return e;
    }
    return null;
  }

  private update(): void {
    const { camera } = this.host;
    camera.position.set(this.feet.x, this.feet.y + STANDING_EYE, this.feet.z);
    camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    camera.updateMatrixWorld();
    const map = this.host.map();
    if (!map) return;
    // Which floor is underfoot (the nearest at or below the feet).
    let floor = map.floors[0]!;
    for (const f of map.floors) if (f.y <= this.feet.y + 0.05 && (f.y > floor.y || floor.y > this.feet.y + 0.05)) floor = f;
    const car = this.carHere(map);
    const elevator = car
      ? car.stops.map((s) => ({ id: s.id, name: s.name, here: Math.abs(s.y - this.feet.y) < 0.05 }))
      : null;
    const same =
      floor.id === this.state.floor &&
      JSON.stringify(elevator) === JSON.stringify(this.state.elevator);
    if (!same) this.set({ floor: floor.id, floorName: floor.name, elevator });
  }

  private attach(): void {
    const { wrap } = this.host;
    const down = (e: PointerEvent) => {
      if (e.button !== 0 && e.button !== 2) return;
      e.stopPropagation();
      e.preventDefault();
      this.drag = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch };
      (e.target as Element).setPointerCapture?.(e.pointerId);
      this.host.request();
    };
    const move = (e: PointerEvent) => {
      if (!this.drag) return;
      e.stopPropagation();
      const k = 0.005;
      this.yaw = this.drag.yaw + (e.clientX - this.drag.x) * k;
      this.pitch = Math.max(-1.2, Math.min(1.2, this.drag.pitch + (e.clientY - this.drag.y) * k));
      this.host.request();
    };
    const up = (e: PointerEvent) => {
      if (!this.drag) return;
      e.stopPropagation();
      this.drag = null;
      this.host.request();
    };
    const wheel = (e: WheelEvent) => {
      e.stopPropagation();
      e.preventDefault();
      // Two-finger scroll looks around, like seat view.
      this.yaw += e.deltaX * 0.003;
      this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch + e.deltaY * 0.002));
      this.host.request();
    };
    const keys = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey) return;
      this.fast = e.shiftKey;
      if (e.type === 'keydown' && e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.exitRequest?.();
        return;
      }
      const dir = KEYS[e.code];
      if (dir) {
        e.preventDefault();
        e.stopPropagation();
        if (e.type === 'keydown') this.held.set(e.code, dir);
        else this.held.delete(e.code);
        this.last = performance.now();
        this.host.request();
        return;
      }
      const n = /^Digit([1-9])$/.exec(e.code);
      if (n && e.type === 'keydown' && this.state.elevator) {
        const stop = this.state.elevator[Number(n[1]) - 1];
        if (stop) {
          e.preventDefault();
          e.stopPropagation();
          this.rideTo(stop.id);
        }
      }
    };
    const blur = () => this.held.clear();
    wrap.addEventListener('pointerdown', down, true);
    wrap.addEventListener('pointermove', move, true);
    wrap.addEventListener('pointerup', up, true);
    wrap.addEventListener('wheel', wheel, { capture: true, passive: false });
    window.addEventListener('keydown', keys, true);
    window.addEventListener('keyup', keys, true);
    window.addEventListener('blur', blur);
    this.off.push(() => {
      wrap.removeEventListener('pointerdown', down, true);
      wrap.removeEventListener('pointermove', move, true);
      wrap.removeEventListener('pointerup', up, true);
      wrap.removeEventListener('wheel', wheel, true);
      window.removeEventListener('keydown', keys, true);
      window.removeEventListener('keyup', keys, true);
      window.removeEventListener('blur', blur);
    });
  }

  /** Set by the 3D view: Esc asks it to stop walking (it may switch floors). */
  exitRequest: (() => void) | null = null;

  private detach(): void {
    for (const f of this.off.splice(0)) f();
    this.drag = null;
  }

  /** Where the walker is, for the AI bridge (metres). */
  report(): Record<string, unknown> {
    return {
      walking: this.state.active,
      floor: this.state.floorName,
      x: +this.feet.x.toFixed(2),
      z: +this.feet.z.toFixed(2),
      heightM: +this.feet.y.toFixed(2),
      floorId: this.state.floor,
      elevatorStops: this.state.elevator?.map((s) => s.name) ?? null,
    };
  }

  /** Puts the walker at a plan point (metres) on the floor with that id, facing yaw radians. */
  placeAt(x: number, z: number, floorId?: string): boolean {
    const map = this.host.map();
    if (!map) return false;
    const floor = map.floors.find((f) => f.id === floorId) ?? map.floors.find((f) => Math.abs(f.y - this.feet.y) < 0.05) ?? map.floors[0]!;
    const g = groundAt(map, x, z, floor.y);
    if (g == null) return false;
    this.feet.set(x, g, z);
    this.update();
    this.host.request();
    return true;
  }

  /** Walks a straight line now (no animation): used by the AI bridge to climb stairs. */
  walkTo(x: number, z: number): boolean {
    const map = this.host.map();
    if (!map) return false;
    const dx = x - this.feet.x;
    const dz = z - this.feet.z;
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.1));
    for (let i = 0; i < n; i++) this.step(map, dx / n, dz / n);
    this.update();
    this.host.request();
    return Math.hypot(this.feet.x - x, this.feet.z - z) < 0.2;
  }

  /** Turns the eye: right and up in radians (negative turns left or down). */
  turnBy(right: number, up = 0): void {
    this.yaw -= right;
    this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch + up));
    this.update();
    this.host.request();
  }

  /** True while the elevator car is moving. */
  get riding(): boolean {
    return this.state.riding;
  }

  turnTo(yaw: number): void {
    this.yaw = yaw;
    this.update();
    this.host.request();
  }

  dispose(): void {
    this.detach();
  }
}
