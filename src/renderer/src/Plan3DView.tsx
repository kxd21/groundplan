/**
 * 3D view of the plan.
 *
 * The room's walls stand up from the plan's wall lines (doors left open), and
 * each placed item is built from its gear recipe (gear3d/recipes.ts): chairs
 * with legs and padded seats, rounds dressed in linen, risers with skirted
 * decks, speakers on tripods, flown box truss, pipe and drape. Items of the
 * same kind and size share one model, drawn as instances.
 *
 * Lighting is a soft daylight sun with one shadow map sized to the room, sky
 * and floor bounce, and a room-shaped reflection for metal. Walls between the
 * camera and the room drop to a low cut so the room is always visible (Walls:
 * Auto); they can also be kept up or kept low.
 *
 * Drag to orbit, right-drag or two-finger drag to pan, scroll to zoom,
 * double-click to fit, click to select.
 */

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { attachNav, orbitBy, presetDirection, zoomAt, type ViewPreset } from './plan3d-nav.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import type { Scene } from '../../format/scene.js';
import { UNITS_PER_INCH } from '../../format/units.js';
import { COLUMN_SPEAKER, LINE_ARRAY, drapeHeight } from './elevation-profiles.js';
import { castsShadow, FT, IN, Kit, materialFor, type BuiltModel } from './gear3d/kit.js';
import { readRoom, type Item3D, type Room3D } from './gear3d/placement.js';
import { buildGear, drapeScreen, drapeSection, heightFromName, liftTop, subwooferHeight, trussSize } from './gear3d/recipes.js';
import type { UnitSystem } from '../../format/units.js';
import { SEAT_START, SeatView, type SeatState } from './seat-view.js';
import { SeatViewHud } from './SeatViewHud.js';
import { MAX_SAVED_VIEWS, newViewId, nextViewName, type SavedView } from '../../format/saved-views.js';
import { seatControl } from './seat-control.js';

/** Plan units (tenths of an inch) to metres. */
const M = IN / UNITS_PER_INCH;

type WallMode = 'auto' | 'up' | 'low';

interface Props {
  scene: Scene;
  /** Ceiling height in plan units; 0 when the plan does not say. */
  ceiling: number;
  paper: boolean;
  selectedIds: number[];
  onSelect: (ids: number[]) => void;
  /** Hidden layers' items are left out. */
  hiddenIds?: ReadonlySet<number>;
  /** Units for distance labels. */
  units?: UnitSystem;
}

interface Built {
  scene: THREE.Scene;
  items: THREE.Group;
  walls: Array<{ mesh: THREE.Mesh; mid: THREE.Vector3; out: THREE.Vector3 }>;
  pick: THREE.Object3D[];
  bounds: THREE.Box3;
  /** Direction (x, z) the camera looks from: the audience side, towards the stage. */
  viewFrom: THREE.Vector2;
  footprints: Map<number, THREE.Box3>;
  dispose: () => void;
}

const LOW_WALL = 3 * FT;

function facingAngle(it: Item3D): number {
  // Plan direction (cos, sin) maps to world (x, z); turn local +z onto it.
  return Math.atan2(Math.cos(it.facing), Math.sin(it.facing));
}

/** How an item is held: on its own stand, on a lift or tree ('m'), or hung under truss ('h'). */
type Mount = '' | 'm' | 'h';

function modelKey(it: Item3D, mount: Mount): string {
  if (it.kind === 'generic') return `generic#${it.id}`;
  const r = (v: number) => Math.round(v * M * 100);
  return `${it.kind}|${it.name}|${r(it.w)}|${r(it.d)}|${mount}`;
}

/** Light fixtures, which hang from truss they are drawn over. */
const FIXTURE = new Set<string>(['moving-light', 'par-light', 'ellipsoidal']);
/** Gear a material lift can carry on its forks, drawn without its own stand. */
const LIFTABLE = new Set<string>(['speaker', 'moving-light', 'par-light', 'ellipsoidal', 'light-batten', 'generic']);

function buildModel(it: Item3D, trim: number, ceiling: number, mount: Mount = '', mountTop?: number): BuiltModel | null {
  const kit = new Kit();
  const phi = facingAngle(it);
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  const ok = buildGear(kit, {
    name: it.name,
    w: it.w * M,
    d: it.d * M,
    trim,
    ceiling,
    mounted: mount === 'm',
    hung: mount === 'h',
    mountTop,
    // Outline in the item's own frame (undo the facing turn).
    outline: it.outline.map(([x, y]) => {
      const wx = x * M;
      const wz = y * M;
      return [wx * c - wz * s, wx * s + wz * c] as [number, number];
    }),
  });
  if (!ok || !kit.parts.length) return null;
  return kit.build();
}

function insideRect(it: Item3D, px: number, py: number): boolean {
  const c = Math.cos(it.facing);
  const s = Math.sin(it.facing);
  const dx = px - it.x;
  const dy = py - it.y;
  // Front axis along facing; across axis perpendicular.
  const along = dx * c + dy * s;
  const across = -dx * s + dy * c;
  return Math.abs(along) <= it.d / 2 && Math.abs(across) <= it.w / 2;
}

/** Whether two items' footprints overlap or come within `pad`. */
function rectsTouch(a: Item3D, b: Item3D, pad: number): boolean {
  // Separating-axis test on the two rectangles.
  const axes = [a.facing, a.facing + Math.PI / 2, b.facing, b.facing + Math.PI / 2];
  const corners = (it: Item3D) => {
    const c = Math.cos(it.facing);
    const s = Math.sin(it.facing);
    return [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([i, j]) => [it.x + (i! * it.d) / 2 * c - (j! * it.w) / 2 * s, it.y + (i! * it.d) / 2 * s + (j! * it.w) / 2 * c]);
  };
  const ca = corners(a);
  const cb = corners(b);
  for (const ang of axes) {
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    const pa = ca.map(([x, y]) => x! * ux + y! * uy);
    const pb = cb.map(([x, y]) => x! * ux + y! * uy);
    if (Math.max(...pa) + pad < Math.min(...pb) || Math.max(...pb) + pad < Math.min(...pa)) return false;
  }
  return true;
}

export function buildScene(room: Room3D, ceilingUnits: number, paper: boolean, hidden?: ReadonlySet<number>): Built {
  const scene = new THREE.Scene();
  const disposables: Array<{ dispose: () => void }> = [];
  const pick: THREE.Object3D[] = [];
  const footprints = new Map<number, THREE.Box3>();

  const tallest = room.items.reduce((h, it) => Math.max(h, heightFromName(it.name) ?? 0), 0);
  const ceiling = ceilingUnits > 0 ? ceilingUnits * M : Math.max(18 * FT, tallest + 6 * FT);
  const trim = Math.min(16 * FT, ceiling - 2 * FT);

  const minX = room.minX * M;
  const minZ = room.minY * M;
  const maxX = room.maxX * M;
  const maxZ = room.maxY * M;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const radius = Math.max(4, Math.hypot(maxX - minX, maxZ - minZ) / 2);

  // Floor: the room's carpet, on a wider ground that fades into the sheet.
  const floorGeo = new THREE.BoxGeometry(maxX - minX + 0.4, 0.02, maxZ - minZ + 0.4);
  floorGeo.translate(cx, -0.01, cz);
  const floor = new THREE.Mesh(floorGeo, materialFor(paper ? 'carpet:#b7afa3' : 'carpet:#4a4744'));
  floor.receiveShadow = true;
  scene.add(floor);
  disposables.push(floorGeo);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(radius * 12, radius * 12), new THREE.ShadowMaterial({ opacity: paper ? 0.12 : 0.3 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(cx, -0.021, cz);
  ground.receiveShadow = true;
  scene.add(ground);
  disposables.push(ground.geometry, ground.material as THREE.Material);

  // Walls, split around their door gaps, with a header over each door.
  const wallMat = new THREE.MeshStandardMaterial({ color: paper ? '#f1efea' : '#d9d6d0', roughness: 0.92 });
  const capMat = new THREE.MeshStandardMaterial({ color: paper ? '#2b2b2b' : '#1c1c1c', roughness: 0.8 });
  disposables.push(wallMat, capMat);
  const walls: Built['walls'] = [];
  const doorHead = Math.min(8 * FT, ceiling - 0.2);
  const addWallPiece = (ax: number, az: number, bx: number, bz: number, t: number, y0: number, y1: number, cuttable: boolean, outside?: [number, number]) => {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01 || y1 - y0 < 0.01) return;
    const geo = new THREE.BoxGeometry(len + (y0 === 0 ? t : 0), 1, t);
    geo.translate(0, 0.5, 0);
    disposables.push(geo);
    const mesh = new THREE.Mesh(geo, [wallMat, wallMat, capMat, wallMat, wallMat, wallMat]);
    mesh.position.set((ax + bx) / 2, y0, (az + bz) / 2);
    mesh.rotation.y = -Math.atan2(bz - az, bx - ax);
    mesh.scale.y = y1 - y0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.fullHeight = y1 - y0;
    mesh.userData.base = y0;
    scene.add(mesh);
    if (cuttable) {
      const mid = new THREE.Vector3((ax + bx) / 2, 0, (az + bz) / 2);
      // Outward normal: the side the plan shows as outside, else away from
      // the room centre.
      const n = new THREE.Vector3(-(bz - az), 0, bx - ax).normalize();
      if (outside) {
        if (n.x * outside[0] + n.z * outside[1] < 0) n.negate();
      } else if (n.dot(new THREE.Vector3(mid.x - cx, 0, mid.z - cz)) < 0) n.negate();
      walls.push({ mesh, mid, out: n });
    }
  };
  for (const w of room.walls) {
    const ax = w.x0 * M;
    const az = w.y0 * M;
    const bx = w.x1 * M;
    const bz = w.y1 * M;
    const t = w.thickness * M;
    const gaps = [...w.gaps].sort((a, b) => a[0] - b[0]);
    let from = 0;
    const at = (f: number): [number, number] => [ax + (bx - ax) * f, az + (bz - az) * f];
    for (const [g0, g1] of gaps) {
      if (g0 > from) addWallPiece(...at(from), ...at(g0), t, 0, ceiling, true, w.out);
      addWallPiece(...at(g0), ...at(g1), t, doorHead, ceiling, true, w.out);
      from = Math.max(from, g1);
    }
    if (from < 1) addWallPiece(...at(from), ...at(1), t, 0, ceiling, true, w.out);
  }

  // Air walls and partitions from old plans. One that tables, chairs or a
  // stage are set across is open (stacked away): only its ceiling track
  // shows. A closed one is a see-through panel, so it marks where the room
  // divides without hiding what is behind it.
  if (room.partitions.length > 0) {
    const glass = new THREE.MeshStandardMaterial({
      color: paper ? '#9aa4ad' : '#c9d2da',
      roughness: 0.4,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const edge = new THREE.LineBasicMaterial({ color: paper ? '#5b636b' : '#aab3bb' });
    const track = new THREE.MeshStandardMaterial({ color: paper ? '#55595e' : '#8b9096', roughness: 0.6, metalness: 0.3 });
    disposables.push(glass, edge, track);
    const blockers = room.items.filter((it) => it.kind !== 'door' && it.kind !== 'drape' && it.kind !== 'drape-upright');
    const crossed = (p: Room3D['partitions'][number]): boolean => {
      for (let i = 1; i < 20; i++) {
        const t = i / 20;
        const x = p.x0 + (p.x1 - p.x0) * t;
        const y = p.y0 + (p.y1 - p.y0) * t;
        if (blockers.some((it) => insideRect(it, x, y))) return true;
      }
      return false;
    };
    for (const p of room.partitions) {
      const ax = p.x0 * M;
      const az = p.y0 * M;
      const bx = p.x1 * M;
      const bz = p.y1 * M;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const at = new THREE.Vector3((ax + bx) / 2, 0, (az + bz) / 2);
      const turn = -Math.atan2(bz - az, bx - ax);
      // Ceiling track, always.
      const tg = new THREE.BoxGeometry(len, 0.08, 0.12);
      tg.translate(0, ceiling - 0.04, 0);
      const tm = new THREE.Mesh(tg, track);
      tm.position.copy(at);
      tm.rotation.y = turn;
      scene.add(tm);
      disposables.push(tg);
      if (crossed(p)) continue;
      const geo = new THREE.BoxGeometry(len, ceiling - 0.08, Math.max(p.thickness * M, 0.02));
      geo.translate(0, (ceiling - 0.08) / 2, 0);
      const mesh = new THREE.Mesh(geo, glass);
      mesh.position.copy(at);
      mesh.rotation.y = turn;
      mesh.renderOrder = 2;
      scene.add(mesh);
      const eg = new THREE.EdgesGeometry(geo);
      const lines = new THREE.LineSegments(eg, edge);
      lines.position.copy(mesh.position);
      lines.rotation.copy(mesh.rotation);
      scene.add(lines);
      disposables.push(geo, eg);
    }
  }

  // Loose drawing (leader lines, chandelier circles, soffit outlines) stays
  // on the floor as thin lines, like the 2D plan.
  if (room.floorLines.length > 0) {
    const pts: number[] = [];
    for (const [a, b] of room.floorLines) pts.push(a[0] * M, 0.004, a[1] * M, b[0] * M, 0.004, b[1] * M);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({ color: paper ? '#3a3a3a' : '#e6e6e6', transparent: true, opacity: 0.55 });
    scene.add(new THREE.LineSegments(geo, mat));
    disposables.push(geo, mat);
  }

  // Items.
  let visible = room.items.filter((it) => !hidden?.has(it.id));
  const risers = visible.filter((it) => it.kind === 'riser');
  // Gear placed over a material lift (Genie) rides on its forks.
  const lifts = visible.filter((it) => it.kind === 'lift');
  const onLift = new Map<number, number>();
  /** Line arrays flown from a lift's arm (value: the arm's height), and the lifts that carry them. */
  const flown = new Map<number, number>();
  const armed = new Set<number>();
  for (const it of visible) {
    if (it.kind === 'speaker' && LINE_ARRAY.test(it.name)) {
      // A line array over a lift flies from its speaker arm.
      const l = lifts.find((l) => l.id !== it.id && insideRect(l, it.x, it.y));
      if (l) {
        flown.set(it.id, liftTop(l.name, trim));
        armed.add(l.id);
      }
      continue;
    }
    if (!LIFTABLE.has(it.kind)) continue;
    for (const l of lifts) {
      if (l.id !== it.id && insideRect(l, it.x, it.y)) onLift.set(it.id, liftTop(l.name, trim));
    }
  }
  // Ground stacks (Prince, Dec 10): subs drawn over subs stack up, and a
  // speaker drawn over a sub sits on top of the stack instead of a tripod.
  const subs = visible.filter((it) => it.kind === 'subwoofer' && !onLift.has(it.id)).sort((a, b) => a.id - b.id);
  const subTop = new Map<number, number>();
  for (const sb of subs) {
    let base = 0;
    for (const lower of subs) {
      if (lower === sb) break;
      if (insideRect(lower, sb.x, sb.y)) base = Math.max(base, subTop.get(lower.id)!);
    }
    if (base > 0) onLift.set(sb.id, base);
    subTop.set(sb.id, base + subwooferHeight(sb.w * M));
  }
  for (const it of visible) {
    if (it.kind !== 'speaker' || onLift.has(it.id) || flown.has(it.id) || LINE_ARRAY.test(it.name) || COLUMN_SPEAKER.test(it.name)) continue;
    let top = 0;
    for (const sb of subs) if (insideRect(sb, it.x, it.y)) top = Math.max(top, subTop.get(sb.id)!);
    if (top > 0) onLift.set(it.id, top);
  }
  // A flown array hangs from the arm's tip, in front of the mast, and the
  // lift turns so its arm points the way the array faces.
  if (flown.size) {
    const arrayOn = new Map<number, Item3D>();
    for (const it of visible) {
      if (!flown.has(it.id)) continue;
      const l = lifts.find((l) => insideRect(l, it.x, it.y));
      if (l) arrayOn.set(l.id, it);
    }
    const reach = 0.55 / M;
    visible = visible.map((it) => {
      const a = arrayOn.get(it.id);
      if (a) return { ...it, facing: a.facing };
      if (flown.has(it.id)) {
        const l = lifts.find((l) => insideRect(l, it.x, it.y));
        if (l) return { ...it, x: l.x + Math.cos(it.facing) * reach, y: l.y + Math.sin(it.facing) * reach };
      }
      return it;
    });
  }

  // Truss carried by lifts (usually one at each end) sits on their forks
  // instead of hanging at trim, and so does every section joined to it in
  // the same run. Its recipe flies it with its bottom at trim - size, so the
  // value stored here is the shift.
  const trusses = visible.filter((it) => it.kind === 'truss');
  if (lifts.length && trusses.length) {
    const group = trusses.map((_, i) => i);
    const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i]!)));
    for (let i = 0; i < trusses.length; i++) {
      for (let j = i + 1; j < trusses.length; j++) {
        if (rectsTouch(trusses[i]!, trusses[j]!, 6 * UNITS_PER_INCH)) group[root(i)] = root(j);
      }
    }
    const top = new Map<number, number>();
    trusses.forEach((t, i) => {
      for (const l of lifts) {
        if (insideRect(t, l.x, l.y) || insideRect(l, t.x, t.y)) top.set(root(i), Math.max(top.get(root(i)) ?? -Infinity, liftTop(l.name, trim)));
      }
    });
    trusses.forEach((t, i) => {
      const y = top.get(root(i));
      if (y != null) onLift.set(t.id, y - (trim - trussSize(t.name, t.w * M, t.d * M)));
    });
  }
  // Lights drawn over a truss hang under it, aimed down at the stage; lights
  // on a light tree sit on its bar. Others stay on their own stands.
  const hung = new Map<number, number>();
  /** Light trees that carry the plan's own fixtures, so draw none of their own. */
  const dressed = new Set<number>();
  const trees = visible.filter((it) => it.kind === 'light-tree');
  for (const it of visible) {
    if (!FIXTURE.has(it.kind)) continue;
    let bar = -Infinity;
    for (const t of trusses) {
      if (!rectsTouch(t, it, 12 * UNITS_PER_INCH)) continue;
      bar = Math.max(bar, trim - trussSize(t.name, t.w * M, t.d * M) + (onLift.get(t.id) ?? 0));
    }
    if (bar > -Infinity) {
      hung.set(it.id, bar);
      onLift.delete(it.id);
      continue;
    }
    const tree = trees.find((t) => t.id !== it.id && rectsTouch(t, it, 6 * UNITS_PER_INCH));
    if (tree) {
      onLift.set(it.id, 8.5 * FT);
      dressed.add(tree.id);
    }
  }
  const mountOf = (it: Item3D): Mount => (hung.has(it.id) ? 'h' : onLift.has(it.id) || dressed.has(it.id) || flown.has(it.id) || armed.has(it.id) ? 'm' : '');
  const deckUnder = (it: Item3D): number => {
    const hangs = hung.get(it.id);
    if (hangs != null) return hangs;
    const lifted = onLift.get(it.id);
    if (lifted != null) return lifted;
    if (it.kind === 'riser' || it.kind === 'stairs' || it.kind === 'truss' || it.kind === 'truss-base') return 0;
    let top = 0;
    for (const r of risers) {
      if (r.id !== it.id && insideRect(r, it.x, it.y)) top = Math.max(top, heightFromName(r.name) ?? 24 * IN);
    }
    return top;
  };

  const groups = new Map<string, Item3D[]>();
  for (const it of visible) {
    const key = modelKey(it, mountOf(it)) + (flown.has(it.id) ? `@${Math.round(flown.get(it.id)! * 100)}` : '');
    const list = groups.get(key) ?? [];
    list.push(it);
    groups.set(key, list);
  }
  const itemsGroup = new THREE.Group();
  scene.add(itemsGroup);
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  for (const list of groups.values()) {
    const first = list[0]!;
    const model = buildModel(first, trim, ceiling, mountOf(first), flown.get(first.id));
    if (!model) continue;
    for (const piece of model.pieces) {
      disposables.push(piece.geometry);
      const mesh = new THREE.InstancedMesh(piece.geometry, materialFor(piece.material), list.length);
      mesh.castShadow = castsShadow(piece.material);
      mesh.receiveShadow = !piece.material.startsWith('glow:');
      const ids: number[] = [];
      list.forEach((it, i) => {
        q.setFromAxisAngle(up, facingAngle(it));
        mtx.compose(new THREE.Vector3(it.x * M, deckUnder(it), it.y * M), q, one);
        mesh.setMatrixAt(i, mtx);
        ids.push(it.id);
      });
      mesh.userData.ids = ids;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      itemsGroup.add(mesh);
      pick.push(mesh);
    }
    for (const it of list) {
      const box = model.box.clone();
      const phi = facingAngle(it);
      box.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(it.x * M, deckUnder(it), it.y * M), new THREE.Quaternion().setFromAxisAngle(up, phi), one));
      footprints.set(it.id, box);
    }
  }

  // Pipe and drape: each joined run is one straight line; screens are cut in.
  const unit = new THREE.Vector3(1, 1, 1);
  for (const run of room.drapes) {
    const a = run.joints[0]!;
    const b = run.joints[run.joints.length - 1]!;
    const runLen = Math.hypot(b[0] - a[0], b[1] - a[1]) * M;
    if (runLen < 0.1) continue;
    const ux = (b[0] - a[0]) / (runLen / M);
    const uy = (b[1] - a[1]) / (runLen / M);
    // The height the drape's name gives (tech drape 4′, other drape 8′ unless named).
    const named = run.sectionNames.length ? Math.max(...run.sectionNames.map((n) => drapeHeight(n))) * M : 8 * FT;
    const openings = run.openings.map((o) => ({
      at: o.at * M,
      width: o.width * M,
      bottom: o.bottom * M,
      top: o.top * M,
    }));
    const tallestScreen = openings.reduce((t, o) => Math.max(t, o.top), 0);
    // With screens cut in, the drape line stands 12″ over the tallest one so
    // a 12″ valance dresses its top; otherwise the name's height, or 8′.
    // Drape stands 16′ at most (Prince, Dec 9).
    const h = Math.min(tallestScreen > 0 && !run.tech ? tallestScreen + 12 * IN : named, 16 * FT, ceiling - 1 * FT);
    // Turn the run's local +x onto its direction; +z (drape face) to its left.
    const turn = Math.atan2(-uy, ux);
    const rot = new THREE.Quaternion().setFromAxisAngle(up, turn);
    let from = 0;
    run.sectionIds.forEach((id, i) => {
      const p = run.joints[i]!;
      const q = run.joints[i + 1]!;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) * M;
      const cuts = openings
        .map((o) => ({ x0: o.at - o.width / 2 - from, x1: o.at + o.width / 2 - from, bottom: o.bottom, top: o.top }))
        .filter((c) => c.x1 > 0 && c.x0 < len);
      const kit = new Kit();
      // An upright that would stand in front of a screen is left out: the
      // screen's own frame carries the drape there.
      const inScreen = (x: number) => openings.some((o) => Math.abs(x - o.at) < o.width / 2 + 0.05);
      drapeSection(kit, len, h, cuts, {
        start: !inScreen(from),
        end: i === run.sectionIds.length - 1 && !inScreen(from + len),
      });
      const model = kit.build();
      const origin = new THREE.Vector3(p[0] * M, 0, p[1] * M);
      const placeAt = new THREE.Matrix4().compose(origin, rot, unit);
      for (const piece of model.pieces) {
        disposables.push(piece.geometry);
        const mesh = new THREE.Mesh(piece.geometry, materialFor(piece.material));
        mesh.applyMatrix4(placeAt);
        mesh.castShadow = castsShadow(piece.material);
        mesh.receiveShadow = true;
        mesh.userData.ids = [id];
        itemsGroup.add(mesh);
        pick.push(mesh);
      }
      footprints.set(id, model.box.clone().applyMatrix4(placeAt));
      from += len;
    });
    for (const o of openings) {
      const kit = new Kit();
      drapeScreen(kit, o.width, o.bottom, Math.min(o.top, h - 0.05));
      const model = kit.build();
      const centre = new THREE.Vector3((a[0] + ux * (o.at / M)) * M, 0, (a[1] + uy * (o.at / M)) * M);
      const placeAt = new THREE.Matrix4().compose(centre, rot, unit);
      for (const piece of model.pieces) {
        disposables.push(piece.geometry);
        const mesh = new THREE.Mesh(piece.geometry, materialFor(piece.material));
        mesh.applyMatrix4(placeAt);
        mesh.castShadow = castsShadow(piece.material);
        mesh.receiveShadow = true;
        itemsGroup.add(mesh);
      }
    }
  }

  const bounds = new THREE.Box3(new THREE.Vector3(minX, 0, minZ), new THREE.Vector3(maxX, Math.min(ceiling, 6), maxZ));

  const viewFrom = new THREE.Vector2(0.28, 1);
  if (room.stage && room.audience) {
    const v = new THREE.Vector2(room.audience[0] - room.stage[0], room.audience[1] - room.stage[1]);
    if (v.length() > 1) viewFrom.copy(v.normalize()).rotateAround(new THREE.Vector2(), 0.3);
  }
  viewFrom.normalize();

  return {
    scene,
    viewFrom,
    items: itemsGroup,
    walls,
    pick,
    bounds,
    footprints,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

function addLights(scene: THREE.Scene, bounds: THREE.Box3): void {
  const c = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const r = Math.max(4, Math.hypot(size.x, size.z) / 2);
  const hemi = new THREE.HemisphereLight('#eef3fa', '#b9ab96', 0.75);
  const sun = new THREE.DirectionalLight('#fff3e2', 2.1);
  sun.castShadow = true;
  const dir = new THREE.Vector3(-0.55, 1, 0.42).normalize();
  sun.position.copy(c).addScaledVector(dir, r * 2.2 + 8);
  sun.target.position.copy(c);
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3;
  const cam = sun.shadow.camera;
  cam.left = -r * 1.1;
  cam.right = r * 1.1;
  cam.top = r * 1.1;
  cam.bottom = -r * 1.1;
  cam.near = 0.5;
  cam.far = r * 5 + 20;
  cam.updateProjectionMatrix();
  const fill = new THREE.DirectionalLight('#d6e4ff', 0.4);
  fill.position.copy(c).add(new THREE.Vector3(dir.x * -10, 6, dir.z * -10));
  scene.add(hemi, sun, sun.target, fill);
}

export function Plan3DView({ scene: planScene, ceiling, paper, selectedIds, onSelect, hiddenIds, units = 'imperial' }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [wallMode, setWallMode] = useState<WallMode>('auto');
  const stateRef = useRef<{
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    env: THREE.Texture;
    built: Built | null;
    room: Room3D | null;
    /** Seat view: sit in a chair, look around, distances (seat-view.ts). */
    seat: SeatView;
    selection: THREE.Box3Helper[];
    request: () => void;
    fit: () => void;
    view: (preset: ViewPreset) => void;
    nudge: (yaw: number, zoom: number) => void;
  } | null>(null);
  const wallModeRef = useRef(wallMode);
  wallModeRef.current = wallMode;
  const [failed, setFailed] = useState<string | null>(null);
  const [seatState, setSeatState] = useState<SeatState>(SEAT_START);
  // Saved views live with the plan (its sidecar), so undo and reopen keep them.
  const [views, setViews] = useState<SavedView[]>([]);
  const viewsRef = useRef(views);
  viewsRef.current = views;
  // Seat view calls back into the latest props without re-creating the view.
  const pinsTimer = useRef(0);
  const liveRef = useRef({ units, onSelect, selectedIds, planScene });
  liveRef.current = { units, onSelect, selectedIds, planScene };

  // Renderer, camera and controls live as long as the view.
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    } catch (err) {
      setFailed(err instanceof Error ? err.message : String(err));
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // The room does not move while you look around it: draw the shadows once
    // per change instead of every frame, which keeps panning smooth.
    renderer.shadowMap.autoUpdate = false;
    const fullRatio = Math.min(window.devicePixelRatio || 1, 2);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 2000);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.2;
    controls.screenSpacePanning = true;
    controls.rotateSpeed = 0.8;
    controls.panSpeed = 1.2;
    // Right-drag pans, as do Space- and Shift-drag; left-drag turns.
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    controls.keys = { LEFT: '', UP: '', RIGHT: '', BOTTOM: '' };
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 0.6;

    // Draw only when something changed, and keep drawing just long enough
    // for the camera's easing to come to rest.
    let frame = 0;
    let settle = 0;
    let drawing = false;
    // While the view moves, a slow frame drops to 1x resolution; the sharp
    // frame comes back when it rests.
    let gesture = false;
    let slow = false;
    const draw = () => {
      frame = 0;
      const st = stateRef.current;
      if (!st || !st.built) return;
      drawing = true;
      // Seated, the eye belongs to seat view and the orbit controls rest.
      const moving = st.seat.takesControl() ? st.seat.tick() : controls.update();
      drawing = false;
      if (updateWalls(st.built, camera, st.seat.seated ? 'up' : wallModeRef.current)) renderer.shadowMap.needsUpdate = true;
      const t0 = performance.now();
      renderer.render(st.built.scene, camera);
      const took = performance.now() - t0;
      st.seat.afterRender();
      if ((gesture || moving) && took > 14 && !slow && fullRatio > 1) {
        slow = true;
        renderer.setPixelRatio(1);
      }
      if (moving || gesture || settle-- > 0) frame = requestAnimationFrame(draw);
      else if (slow) {
        slow = false;
        renderer.setPixelRatio(fullRatio);
        frame = requestAnimationFrame(draw);
      }
    };
    const request = () => {
      // The controls report their own easing as a change; that must not
      // restart the countdown or the view never rests.
      if (!drawing) settle = 2;
      if (!frame) frame = requestAnimationFrame(draw);
    };
    controls.addEventListener('change', request);
    const moving = (on: boolean) => {
      gesture = on;
      request();
    };
    controls.addEventListener('start', () => moving(true));
    controls.addEventListener('end', () => moving(false));

    const fit = () => {
      const st = stateRef.current;
      if (!st?.built) return;
      const b = st.built.bounds;
      const c = b.getCenter(new THREE.Vector3());
      const size = b.getSize(new THREE.Vector3());
      const r = Math.max(3, Math.hypot(size.x, size.z) / 2);
      const dist = (r / Math.tan((camera.fov * Math.PI) / 360)) * (camera.aspect < 1 ? 1.1 / camera.aspect : 0.82);
      // From the back of the house, raised, looking towards the stage.
      const from = st.built.viewFrom;
      const dir = new THREE.Vector3(from.x, 0.72, from.y).normalize();
      controls.target.set(c.x, 0.6, c.z);
      camera.position.copy(controls.target).addScaledVector(dir, dist);
      camera.near = Math.max(0.05, dist / 400);
      camera.far = dist * 20;
      camera.updateProjectionMatrix();
      controls.update();
      request();
    };

    // Preset views keep the current target and distance.
    const view = (preset: ViewPreset) => {
      const st = stateRef.current;
      if (!st?.built) return;
      const dist = camera.position.distanceTo(controls.target);
      const dir = presetDirection(preset, st.built.viewFrom);
      camera.position.copy(controls.target).addScaledVector(dir, dist);
      camera.lookAt(controls.target);
      controls.update();
      request();
    };
    const nudge = (yaw: number, zoom: number) => {
      if (yaw) orbitBy({ camera, controls, request }, yaw, 0);
      if (zoom) zoomAt({ camera, controls, request }, zoom, null);
      controls.update();
      request();
    };
    // Grab-panning holds the clicked gear (or the floor) under the pointer.
    const pickAt = (ndc: THREE.Vector2): THREE.Vector3 | null => {
      const st = stateRef.current;
      if (!st?.built) return null;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(st.built.pick, false)[0];
      // Pan along the level of what was grabbed, but not above eye height.
      return hit ? new THREE.Vector3(hit.point.x, Math.min(hit.point.y, camera.position.y - 0.3), hit.point.z) : null;
    };
    const detachNav = attachNav(canvas, { camera, controls, request, moving, pick: pickAt }, () => stateRef.current?.fit());

    const resize = () => {
      const w = Math.max(1, wrap.clientWidth);
      const h = Math.max(1, wrap.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      request();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const seat = new SeatView(
      {
        canvas,
        wrap,
        camera,
        controls,
        request,
        scene: () => stateRef.current?.built?.scene ?? null,
        pick: () => stateRef.current?.built?.pick ?? [],
        surfaces: () => stateRef.current?.built?.walls.map((w) => w.mesh) ?? [],
        footprints: () => stateRef.current?.built?.footprints ?? new Map(),
        room: () => stateRef.current?.room ?? null,
        units: () => liveRef.current.units,
        onPins: (pins) => {
          window.clearTimeout(pinsTimer.current);
          pinsTimer.current = window.setTimeout(() => void window.groundplan?.setSeatPins?.(pins).catch(() => undefined), 300);
        },
        texts: () =>
          liveRef.current.planScene.primitives
            .filter((p) => p.type === 'text' && p.text && p.pts.length >= 2)
            .map((p) => ({ x: p.pts[0]!, y: p.pts[1]!, text: p.text! })),
        select: (id, extend) => {
          const { onSelect: select, selectedIds: ids } = liveRef.current;
          if (id == null) select([]);
          else if (extend) select(ids.includes(id) ? ids.filter((s) => s !== id) : [...ids, id]);
          else select([id]);
        },
      },
      setSeatState,
    );
    // Measurements kept with the plan (also put back when another plan opens; see below).
    void window.groundplan
      ?.seatPins?.()
      .then((pins) => {
        if (Array.isArray(pins) && pins.length && stateRef.current?.seat === seat) seat.setPins(pins);
      })
      .catch(() => undefined);
    stateRef.current = { renderer, camera, controls, env, built: null, room: null, seat, selection: [], request, fit, view, nudge };
    // Development builds expose the camera so screenshot scripts can frame a shot.
    if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) (window as unknown as { __plan3d?: unknown }).__plan3d = { camera, controls, request, seat };
    resize();
    return () => {
      ro.disconnect();
      detachNav();
      seat.dispose();
      if (frame) cancelAnimationFrame(frame);
      controls.dispose();
      stateRef.current?.built?.dispose();
      env.dispose();
      renderer.dispose();
      stateRef.current = null;
    };
  }, []);

  // Build the scene whenever the plan changes.
  const firstBuild = useRef(true);
  useEffect(() => {
    const st = stateRef.current;
    if (!st) return;
    const room = readRoom(planScene);
    const built = buildScene(room, ceiling, paper, hiddenIds);
    built.scene.environment = st.env;
    built.scene.environmentIntensity = 0.35;
    built.scene.background = new THREE.Color(paper ? '#f4f4f2' : '#0b0b0c');
    addLights(built.scene, built.bounds);
    // Nothing in the room moves on its own: skip the per-frame matrix work.
    built.scene.traverse((o) => {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
    built.scene.updateMatrixWorld(true);
    st.renderer.shadowMap.needsUpdate = true;
    st.built?.dispose();
    st.built = built;
    st.room = room;
    st.selection = [];
    st.seat.rebuilt();
    if (firstBuild.current) {
      firstBuild.current = false;
      st.fit();
    }
    st.request();
  }, [planScene, ceiling, paper, hiddenIds]);

  // Selection: a thin accent box around each selected item.
  useEffect(() => {
    const st = stateRef.current;
    if (!st?.built) return;
    for (const h of st.selection) {
      h.removeFromParent();
      h.geometry.dispose();
      (h.material as THREE.Material).dispose();
    }
    st.selection = [];
    const accent = getComputedStyle(wrapRef.current ?? document.documentElement).getPropertyValue('--accent').trim() || '#0a84ff';
    for (const id of selectedIds) {
      const box = st.built.footprints.get(id);
      if (!box) continue;
      const helper = new THREE.Box3Helper(box.clone().expandByScalar(0.03), new THREE.Color(accent));
      (helper.material as THREE.LineBasicMaterial).depthTest = false;
      helper.renderOrder = 10;
      st.built.scene.add(helper);
      helper.updateMatrixWorld(true);
      st.selection.push(helper);
    }
    st.request();
  }, [selectedIds, planScene, ceiling, paper, hiddenIds]);

  useEffect(() => {
    stateRef.current?.request();
  }, [wallMode]);

  useEffect(() => {
    stateRef.current?.seat.setSelection(selectedIds);
  }, [selectedIds]);

  // Read the views again whenever the plan changes: undo, redo and the AI can
  // change them too.
  const [viewsToken, setViewsToken] = useState(0);
  useEffect(() => {
    let live = true;
    void window.groundplan
      ?.savedViews?.()
      .then((list) => {
        if (live) setViews(Array.isArray(list) ? list : []);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [planScene, viewsToken]);
  useEffect(() => {
    stateRef.current?.seat.setViews(views);
  }, [views]);
  // Measurements kept with the plan: put back when a plan opens here.
  const pinsFor = useRef<string | null>(null);
  useEffect(() => {
    const key = planScene.title ?? '';
    if (pinsFor.current === key) return;
    pinsFor.current = key;
    void window.groundplan
      ?.seatPins?.()
      .then((pins) => {
        if (pinsFor.current === key && Array.isArray(pins)) stateRef.current?.seat.setPins(pins);
      })
      .catch(() => undefined);
  }, [planScene]);
  const writeViews = async (next: SavedView[]): Promise<boolean> => {
    setViews(next);
    try {
      const reply = await window.groundplan?.setSavedViews?.(next);
      if (reply?.ok && Array.isArray(reply.views)) setViews(reply.views);
      return !!reply?.ok;
    } catch {
      return false;
    }
  };
  const saveView = async (name?: string): Promise<SavedView | null> => {
    const seat = stateRef.current?.seat;
    const list = viewsRef.current;
    if (!seat || list.length >= MAX_SAVED_VIEWS) return null;
    const view: SavedView = { id: newViewId(), name: name?.trim() || nextViewName(list), ...seat.capturePose() };
    return (await writeViews([...list, view])) ? view : null;
  };
  const planName = () => (planScene.title || 'Plan').replace(/\.[^.]+$/, '').replace(/^VD\./, '');
  const shareFailed = (error: unknown) => {
    const seat = stateRef.current?.seat;
    seat?.say(error instanceof Error ? error.message : String(error));
  };
  const sharePicture = async () => {
    const seat = stateRef.current?.seat;
    if (!seat) return;
    try {
      const blob = await seat.snapshot();
      await window.groundplan?.saveSeatFile?.({ kind: 'png', suggestedName: `${planName()} 3D.png`, data: new Uint8Array(await blob.arrayBuffer()) });
    } catch (error) {
      shareFailed(error);
    }
  };
  const shareTour = async () => {
    const seat = stateRef.current?.seat;
    if (!seat) return;
    try {
      const { blob, ext } = await seat.recordTour(viewsRef.current);
      await window.groundplan?.saveSeatFile?.({ kind: ext, suggestedName: `${planName()} views.${ext}`, data: new Uint8Array(await blob.arrayBuffer()) });
    } catch (error) {
      shareFailed(error);
    }
  };
  const shareRatings = async () => {
    const seat = stateRef.current?.seat;
    if (!seat) return;
    try {
      await window.groundplan?.saveSeatFile?.({ kind: 'pdf', suggestedName: `${planName()} seat views.pdf`, html: seat.reportHtml(planName()) });
    } catch (error) {
      shareFailed(error);
    }
  };
  const saveViewRef = useRef(saveView);
  saveViewRef.current = saveView;
  // The window's AI bridge reaches saved views through this.
  useEffect(() => {
    seatControl.views = { save: (name) => saveViewRef.current(name), reload: () => setViewsToken((t) => t + 1), list: () => viewsRef.current };
    return () => {
      seatControl.views = null;
    };
  }, []);

  useEffect(() => {
    stateRef.current?.seat.refreshOverlay();
  }, [units]);

  const down = useRef<{ x: number; y: number } | null>(null);

  return (
    <div
      className={`plan-3d${seatState.mode === 'seated' ? ' is-seated' : seatState.mode === 'pick' ? ' is-picking' : ''}${seatState.measuring ? ' is-measuring' : ''}${seatState.presenting ? ' is-presenting' : ''}`}
      ref={wrapRef}
      role="application"
      aria-label="3D view of the plan"
    >
      <canvas
        ref={canvasRef}
        tabIndex={0}
        aria-label="3D view. Two-finger scroll pans, pinch zooms, Shift or Option scroll turns. Arrow keys pan, Shift+arrows turn, plus and minus zoom, 0 fits."
        onPointerDown={(e) => {
          (e.target as HTMLCanvasElement).focus({ preventScroll: true });
          down.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          const start = down.current;
          down.current = null;
          const st = stateRef.current;
          if (!start || !st?.built || e.button !== 0) return;
          if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return;
          const rect = (e.target as HTMLCanvasElement).getBoundingClientRect();
          const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
          const ray = new THREE.Raycaster();
          ray.setFromCamera(ndc, st.camera);
          const hit = ray.intersectObjects(st.built.pick, false)[0];
          const ids = hit?.object.userData.ids as number[] | undefined;
          const id = hit && ids ? ids[hit.instanceId ?? 0] : undefined;
          // Picking a seat: a chair click sits in it.
          if (st.seat.click(id, e.shiftKey || e.metaKey)) return;
          if (id == null) {
            onSelect([]);
            return;
          }
          if (e.shiftKey || e.metaKey) {
            onSelect(selectedIds.includes(id) ? selectedIds.filter((s) => s !== id) : [...selectedIds, id]);
          } else onSelect([id]);
        }}
        onDoubleClick={() => stateRef.current?.fit()}
      />
      {failed ? (
        <div className="plan-3d-note" role="alert">
          3D needs WebGL, which is not available here ({failed}).
        </div>
      ) : null}
      <div className="plan-3d-hud" role="radiogroup" aria-label="Walls in 3D">
        <span>Walls</span>
        {(
          [
            ['auto', 'Auto'],
            ['up', 'Up'],
            ['low', 'Low'],
          ] as const
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={wallMode === mode}
            className={wallMode === mode ? 'active' : ''}
            title={
              mode === 'auto'
                ? 'Walls between you and the room drop low'
                : mode === 'up'
                  ? 'All walls full height'
                  : 'All walls cut low'
            }
            onClick={() => setWallMode(mode)}
          >
            {label}
          </button>
        ))}
        <button type="button" className="plan-3d-fit" onClick={() => stateRef.current?.fit()} title="Fit the room (double-click, or 0)">
          Fit
        </button>
      </div>
      <div className="plan-3d-hud plan-3d-nav" role="toolbar" aria-label="Move the 3D view">
        <button type="button" title="Turn left (Shift+Left)" aria-label="Turn left" onClick={() => stateRef.current?.nudge(Math.PI / 8, 0)}>
          ⟲
        </button>
        <button type="button" title="Turn right (Shift+Right)" aria-label="Turn right" onClick={() => stateRef.current?.nudge(-Math.PI / 8, 0)}>
          ⟳
        </button>
        <button type="button" title="Zoom out (-)" aria-label="Zoom out" onClick={() => stateRef.current?.nudge(0, 1.25)}>
          −
        </button>
        <button type="button" title="Zoom in (+)" aria-label="Zoom in" onClick={() => stateRef.current?.nudge(0, 0.8)}>
          +
        </button>
        <span className="plan-3d-sep" aria-hidden="true" />
        {(
          [
            ['front', 'Front', 'From the audience'],
            ['top', 'Top', 'Straight down'],
            ['left', 'Left', 'From the left side'],
            ['right', 'Right', 'From the right side'],
          ] as const
        ).map(([preset, label, title]) => (
          <button key={preset} type="button" title={title} onClick={() => stateRef.current?.view(preset)}>
            {label}
          </button>
        ))}
      </div>
      {failed ? null : (
        <SeatViewHud
          state={seatState}
          act={{
            enter: () => stateRef.current?.seat.enter(selectedIds),
            exit: () => stateRef.current?.seat.exit(),
            step: (dir) => stateRef.current?.seat.step(dir),
            lookAhead: () => stateRef.current?.seat.resetLook(),
            distances: (on) => stateRef.current?.seat.setDistances(on),
            show: (patch) => stateRef.current?.seat.setShow(patch),
            measuring: (on) => stateRef.current?.seat.setMeasuring(on),
            undo: () => stateRef.current?.seat.undoMeasurement(),
            clear: () => stateRef.current?.seat.clearMeasurements(),
            present: () => stateRef.current?.seat.togglePresent(),
            help: (on) => stateRef.current?.seat.toggleHelp(on),
            ratings: (on) => stateRef.current?.seat.setRatings(on),
            worst: () => stateRef.current?.seat.sitWorst(),
            picture: () => void sharePicture(),
            tour: () => void shareTour(),
            stopTour: () => stateRef.current?.seat.stopTour(),
            ratingsPdf: () => void shareRatings(),
            saveView: (name) => void saveView(name),
            goView: (id) => {
              const view = viewsRef.current.find((v) => v.id === id);
              if (view) stateRef.current?.seat.goToView(view);
            },
            renameView: (id, name) => void writeViews(viewsRef.current.map((v) => (v.id === id ? { ...v, name } : v))),
            deleteView: (id) => void writeViews(viewsRef.current.filter((v) => v.id !== id)),
          }}
          views={views}
        />
      )}
    </div>
  );
}

/** Raises or lowers walls for the camera. Returns true when any changed. */
function updateWalls(built: Built, camera: THREE.PerspectiveCamera, mode: WallMode): boolean {
  let changed = false;
  for (const w of built.walls) {
    const full = w.mesh.userData.fullHeight as number;
    const base = w.mesh.userData.base as number;
    let low = mode === 'low';
    if (mode === 'auto') {
      const toCam = new THREE.Vector3(camera.position.x - w.mid.x, 0, camera.position.z - w.mid.z);
      low = toCam.dot(w.out) > 0;
    }
    if (base > 0) {
      // A door header: hidden when its wall is cut.
      if (w.mesh.visible === low) {
        w.mesh.visible = !low;
        changed = true;
      }
      continue;
    }
    const y = low ? Math.min(LOW_WALL, full) : full;
    if (w.mesh.scale.y !== y) {
      w.mesh.scale.y = y;
      w.mesh.updateMatrix();
      w.mesh.updateMatrixWorld();
      changed = true;
    }
  }
  return changed;
}
