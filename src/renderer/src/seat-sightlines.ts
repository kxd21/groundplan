/**
 * Seat sightlines: rates every chair's view of the screens (or the stage) in a
 * built 3D room. Pure: reads the room, its footprints and pick meshes, and
 * never touches the scene, so the 3D editor can ask "what if these items
 * moved?" during a drag (see `moved`).
 *
 * The rules themselves are in seat-ratings.ts. Blockers are found box-first
 * (footprints), then by ray casting only the meshes of the boxes hit.
 */
import * as THREE from 'three';

import { UNITS_PER_INCH } from '../../format/units.js';
import { IN } from './gear3d/kit.js';
import type { Room3D } from './gear3d/placement.js';
import { rateSeat, type SeatRating, type Sight } from './seat-ratings.js';

const M = IN / UNITS_PER_INCH;
/** Seated eye height above the seat's floor. */
export const SEATED_EYE_M = 46 * IN;

/** Gear that is never in the way of a seated guest's view (below the eye, or the guests themselves). */
const NEVER_BLOCKS = new Set(['chair', 'table-round', 'table-rect', 'desk', 'person', 'door', 'stairs', 'not-drawn']);

/** A screen picture (world metres). */
export interface ScreenInfo {
  c: THREE.Vector3;
  /** Picture width and height. */
  w: number;
  h: number;
  /** Unit normal on the floor (either face). */
  nx: number;
  nz: number;
  id?: number;
}

/** What-if offset for an item, world metres. */
export interface Moved {
  dx: number;
  dz: number;
  dy?: number;
}

export interface RateSeatsInput {
  room: Room3D;
  footprints: Map<number, THREE.Box3>;
  /** Meshes with userData.ids (instanced meshes: one id per instance). */
  pick: THREE.Object3D[];
  moved?: Map<number, Moved>;
  /** Chair ids to rate; default all. */
  only?: number[];
  /** Count the heads of guests in other chairs as in the way (default true). */
  heads?: boolean;
}

/** A seated head, around the eye: centre a little over it, radius about 4.5 in. */
const HEAD_UP = 0.06;
const HEAD_R = 0.115;

/** Where a seated guest's eye is, for a chair (world metres). */
export function seatEye(it: { x: number; y: number; facing: number }, floor: number): THREE.Vector3 {
  // A few inches behind the seat's centre, where a seated head is.
  const fx = Math.cos(it.facing);
  const fz = Math.sin(it.facing);
  return new THREE.Vector3(it.x * M - fx * 3 * IN, floor + SEATED_EYE_M, it.y * M - fz * 3 * IN);
}

/** Every screen picture: placed screens and panels, and screens cut into drape. */
export function screenTargets(room: Room3D, fp: Map<number, THREE.Box3>): ScreenInfo[] {
  const out: ScreenInfo[] = [];
  for (const it of room.items) {
    if (it.kind !== 'screen' && it.kind !== 'flat-panel') continue;
    const box = fp.get(it.id);
    if (!box) continue;
    // Picture height from its width (16:9), hanging from the top of the frame.
    const w = it.w * M;
    const pic = Math.min((w * 9) / 16, box.max.y - box.min.y);
    out.push({
      c: new THREE.Vector3(it.x * M, box.max.y - pic / 2, it.y * M),
      w,
      h: pic,
      nx: Math.cos(it.facing),
      nz: Math.sin(it.facing),
      id: it.id,
    });
  }
  for (const run of room.drapes) {
    const a = run.joints[0];
    const b = run.joints[run.joints.length - 1];
    if (!a || !b) continue;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1) continue;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    for (const o of run.openings) {
      const t = o.at / len;
      out.push({
        c: new THREE.Vector3((a[0] + (b[0] - a[0]) * t) * M, ((o.bottom + o.top) / 2) * M, (a[1] + (b[1] - a[1]) * t) * M),
        w: o.width * M,
        h: (o.top - o.bottom) * M,
        nx: -uy,
        nz: ux,
      });
    }
  }
  return out;
}

/** With no screens: a standing presenter's head over the middle of the stage. */
function stageTarget(room: Room3D, fp: Map<number, THREE.Box3>): ScreenInfo | null {
  const risers = room.items.filter((it) => it.kind === 'riser' && fp.has(it.id));
  if (!risers.length) return null;
  let ax = 0;
  let az = 0;
  let area = 0;
  let top = 0;
  for (const r of risers) {
    const a = Math.max(r.w * r.d, 1);
    ax += r.x * a;
    az += r.y * a;
    area += a;
    top = Math.max(top, fp.get(r.id)!.max.y);
  }
  return { c: new THREE.Vector3((ax / area) * M, top + 1.6, (az / area) * M), w: 0, h: 0, nx: 0, nz: 1 };
}

/**
 * Rates chairs by their view. Returns ratings by chair id; empty when there is
 * nothing to look at (no screens and no stage). Items in `moved` are judged
 * where they would be after the move (screens move too).
 */
export function rateSeats(input: RateSeatsInput): Map<number, SeatRating> {
  const { room, footprints: fp, pick, moved } = input;
  const out = new Map<number, SeatRating>();
  const byId = new Map(room.items.map((it) => [it.id, it]));
  const shift = (id: number | undefined) => (id == null ? undefined : moved?.get(id));

  let targets = screenTargets(room, fp).map((t) => {
    const m = shift(t.id);
    return m ? { ...t, c: t.c.clone().add(new THREE.Vector3(m.dx, m.dy ?? 0, m.dz)) } : t;
  });
  let target = 'Screen';
  if (!targets.length) {
    const stage = stageTarget(room, fp);
    if (stage) targets = [stage];
    target = 'Stage';
  }
  if (!targets.length) return out;

  // What can be in the way: gear, by its box first (cheap), then its mesh.
  const boxes: Array<{ id: number; box: THREE.Box3; off?: THREE.Vector3 }> = [];
  for (const [id, box] of fp) {
    const it = byId.get(id);
    if (it && NEVER_BLOCKS.has(it.kind)) continue;
    const m = shift(id);
    const off = m ? new THREE.Vector3(m.dx, m.dy ?? 0, m.dz) : undefined;
    boxes.push({ id, box: off ? box.clone().translate(off) : box, off });
  }
  const offOf = new Map(boxes.filter((b) => b.off).map((b) => [b.id, b.off!]));
  const meshesOf = new Map<number, THREE.Object3D[]>();
  for (const obj of pick) {
    for (const id of (obj.userData.ids as number[] | undefined) ?? []) {
      const list = meshesOf.get(id);
      if (!list) meshesOf.set(id, [obj]);
      else if (list[list.length - 1] !== obj) list.push(obj);
    }
  }
  const ray = new THREE.Ray();
  const caster = new THREE.Raycaster();
  const hitAt = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const from = new THREE.Vector3();
  /** The id of what blocks the line from eye to point, if anything. */
  const blockerOf = (eye: THREE.Vector3, point: THREE.Vector3, skip?: number): number | null => {
    dir.subVectors(point, eye);
    // Stop short of the picture, so its own frame and drape are not "in the way".
    const far = dir.length() - 0.25;
    if (far <= 0) return null;
    dir.normalize();
    ray.set(eye, dir);
    const near = new Set<number>();
    for (const b of boxes) {
      if (b.id === skip) continue;
      if (ray.intersectBox(b.box, hitAt) && hitAt.distanceTo(eye) < far) near.add(b.id);
    }
    if (!near.size) return null;
    caster.far = far;
    // Unmoved items: one cast against all their meshes. Moved ones: cast in
    // their own frame (the ray shifted back by the move), one item at a time.
    const still = [...near].filter((id) => !offOf.has(id));
    if (still.length) {
      const meshes = new Set<THREE.Object3D>();
      for (const id of still) for (const m of meshesOf.get(id) ?? []) meshes.add(m);
      caster.set(eye, dir);
      for (const hit of caster.intersectObjects([...meshes], false)) {
        const ids = hit.object.userData.ids as number[] | undefined;
        const id = ids?.[hit.instanceId ?? 0] ?? ids?.[0];
        if (id != null && near.has(id) && !offOf.has(id)) return id;
      }
    }
    for (const id of near) {
      const off = offOf.get(id);
      if (!off) continue;
      caster.set(from.copy(eye).sub(off), dir);
      for (const hit of caster.intersectObjects(meshesOf.get(id) ?? [], false)) {
        const ids = hit.object.userData.ids as number[] | undefined;
        if ((ids?.[hit.instanceId ?? 0] ?? ids?.[0]) === id) return id;
      }
    }
    return null;
  };
  // Guests' heads: a sphere over every other chair's eye.
  const heads: Array<{ id: number; c: THREE.Vector3 }> = [];
  if (input.heads !== false) {
    for (const it of room.items) {
      if (it.kind !== 'chair') continue;
      const box = fp.get(it.id);
      if (!box) continue;
      const m = shift(it.id);
      const c = seatEye(it, Math.max(0, box.min.y) + (m?.dy ?? 0));
      if (m) c.add(new THREE.Vector3(m.dx, 0, m.dz));
      c.y += HEAD_UP;
      heads.push({ id: it.id, c });
    }
  }
  const toHead = new THREE.Vector3();
  /** True when a guest's head (not this seat's own) is on the line from eye to point. */
  const headIn = (seatId: number, eye: THREE.Vector3, point: THREE.Vector3): boolean => {
    dir.subVectors(point, eye);
    const len = dir.length();
    dir.divideScalar(len);
    for (const h of heads) {
      if (h.id === seatId) continue;
      toHead.subVectors(h.c, eye);
      const t = toHead.dot(dir);
      if (t <= 0.2 || t >= len) continue;
      if (toHead.lengthSq() - t * t < HEAD_R * HEAD_R) return true;
    }
    return false;
  };
  const nameOf = (id: number) => {
    const n = byId.get(id)?.name?.trim();
    return n ? (n.length > 28 ? `${n.slice(0, 27)}…` : n) : 'Gear';
  };

  const only = input.only ? new Set(input.only) : null;
  const corner = new THREE.Vector3();
  for (const it of room.items) {
    if (it.kind !== 'chair' || (only && !only.has(it.id))) continue;
    const box = fp.get(it.id);
    if (!box) continue;
    const m = shift(it.id);
    const eye = seatEye(it, Math.max(0, box.min.y) + (m?.dy ?? 0));
    if (m) eye.add(new THREE.Vector3(m.dx, 0, m.dz));
    const sights: Sight[] = [];
    const nearest = targets
      .map((t) => ({ t, d: t.c.distanceTo(eye) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
    for (const { t, d } of nearest) {
      const hx = eye.x - t.c.x;
      const hz = eye.z - t.c.z;
      const flat = Math.hypot(hx, hz) || 1e-6;
      const offAxis = t.w > 0 ? (Math.acos(Math.min(1, Math.abs((hx * t.nx + hz * t.nz) / flat))) * 180) / Math.PI : 0;
      const up = (Math.atan2(t.c.y - eye.y, flat) * 180) / Math.PI;
      let blocked: Sight['blocked'] = 'clear';
      let blocker: number | null = blockerOf(eye, t.c, t.id);
      let byHead = false;
      if (blocker != null) blocked = 'blocked';
      else if (t.w > 0) {
        // The corners, a little in, for a view that is only partly cut off.
        for (const [sx, sy] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ] as const) {
          corner.set(t.c.x - t.nz * sx * t.w * 0.4, t.c.y + sy * t.h * 0.4, t.c.z + t.nx * sx * t.w * 0.4);
          blocker = blockerOf(eye, corner, t.id);
          if (blocker != null) {
            blocked = 'partly';
            break;
          }
        }
      }
      // A head in front hides part of the picture at most: people lean.
      if (blocked === 'clear' && heads.length) {
        const pts = [t.c];
        if (t.w > 0) {
          // The bottom corners, where heads get in the way.
          for (const sx of [-1, 1]) pts.push(new THREE.Vector3(t.c.x - t.nz * sx * t.w * 0.4, t.c.y - t.h * 0.4, t.c.z + t.nx * sx * t.w * 0.4));
        }
        byHead = pts.some((p) => headIn(it.id, eye, p));
        if (byHead) blocked = 'partly';
      }
      const who = blocker != null ? nameOf(blocker) : byHead ? 'The guest in front' : undefined;
      sights.push({ target, distance: d, picture: t.h, offAxis, up, blocked, ...(who ? { blocker: who } : {}) });
    }
    const r = rateSeat(sights);
    if (r) out.set(it.id, r);
  }
  return out;
}
