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
 *
 * Edit (E) turns on editing in 3D (plan3d-edit.ts): drag items across the
 * floor with the plan's snapping, turn them with the ring, lift them with the
 * arrow. Every change is the same undoable edit the 2D plan makes.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { releaseContext, softwareRenderer } from './gear3d/software-gl.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { attachNav, orbitBy, presetDirection, zoomAt, type ViewPreset } from './plan3d-nav.js';
import { PLAN_3D_CAMERA_EVENT } from './plan-view.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import type { Scene } from '../../format/scene.js';
import { formatLength, parseLength, UNITS_PER_INCH, type UnitSystem } from '../../format/units.js';
import { COLUMN_SPEAKER, LINE_ARRAY, drapeHeight } from './elevation-profiles.js';
import { castsShadow, FT, IN, Kit, materialFor, type BuiltModel } from './gear3d/kit.js';
import { readRoom, type DrapeRun, type Item3D, type Room3D } from './gear3d/placement.js';
import { buildEdgeRail, buildElevator, buildSlab, buildStair, floors3d, footprintCorners, wallHeightOf, type Floors3D } from './gear3d/floors3d.js';
import type { FloorsInfo } from '../../format/floors.js';
import { buildGear, drapeScreen, drapeSection, heightFromName, liftTop, subwooferHeight, treeBarLength, treeBarUnder, trussSize } from './gear3d/recipes.js';
import { SEAT_START, SeatView, type SeatState } from './seat-view.js';
import { SeatViewHud } from './SeatViewHud.js';
import { WALK_START, WalkView, type WalkState } from './walk-view.js';
import { MAX_SAVED_VIEWS, newViewId, nextViewName, type SavedView } from '../../format/saved-views.js';
import { seatControl } from './seat-control.js';
import { attachPlanEdit, toggleKey, type Hanger, type PlanEdit } from './plan3d-edit.js';
import { snapPlanPoint } from './snap.js';
import { Select } from './ui/Select.js';
import type { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { cableGeometry, cablePickGeometry, cableRadius, cableStroke, routeCable } from './cable3d.js';
import { CABLE_KINDS, type CableKind } from '../../format/cable.js';
import { rateSeats, screenTargets, seatEye, type Moved } from './seat-sightlines.js';
import type { SeatRating } from './seat-ratings.js';
import './plan3d-edit.css';

import { dirToWorld, M, planX, planY, worldZ, yawAlong, yawFacing } from './gear3d/frame.js';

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
  /** Items with an overload or a clash: drawn with a red box. */
  warningIds?: number[];
  /** Editing in 3D: absent or false keeps the view look-only. */
  editable?: boolean;
  units?: UnitSystem;
  snapStep?: number;
  objectSnap?: boolean;
  /** Hand-set heights above floor by item id, plan units. */
  elevations?: ReadonlyMap<number, number>;
  /** Multi-floor plans: floors, the one being edited, and each item's floor. */
  floors?: FloorsInfo;
  /** Walking ended on another floor: make it the one being edited. */
  onFloor?: (id: string) => void;
  /** Where lights are pointed (plan units; z above the floor). Turns them and draws their beams. */
  aims?: ReadonlyMap<number, { x: number; y: number; z: number }>;
  /** Heights along cable runs that leave the floor, by run id (plan units per point). */
  cableRises?: ReadonlyMap<number, readonly number[]>;
  /** Line up or space out the selection (the plan's own arrange commands). */
  onArrange?: (mode: 'align-center' | 'align-middle' | 'distribute-horizontal' | 'distribute-vertical') => void;
  /** Place a cable run drawn in 3D (plan units; z above the floor). */
  onCable?: (kind: CableKind, points: Array<{ x: number; y: number; z: number }>, ends: { from?: string; to?: string }) => Promise<unknown> | void;
  /** The plan's Power run / Signal run tool, used in 3D: draw that kind of run here. */
  cableTool?: CableKind | null;
  /** The 3D cable tool finished or was cancelled. */
  onCableDone?: () => void;
  /** Point lights from the 3D view (plan units). */
  onAim?: (ids: number[], target: { x: number; y: number; z: number } | null) => Promise<unknown> | void;
  onMove?: (dx: number, dy: number) => Promise<unknown>;
  onRotate?: (degrees: number, pivot?: { x: number; y: number }) => Promise<unknown>;
  onLift?: (ids: number[], elevation: number | null) => Promise<unknown>;
  onDuplicate?: () => void;
  /** Option/Alt-drag: place a copy of the selection (and its chairs) this far away, plan units. */
  onCopy?: (dx: number, dy: number) => Promise<unknown> | void;
  onDelete?: () => void;
  /** Gear or inventory dragged in from the library lands where it is dropped on the floor. */
  onDropGear?: (description: string, x: number, y: number) => void;
  onDropItem?: (id: string, x: number, y: number) => void;
  /** The single selected item's own frame, for the size handles (plan units, width-axis angle in degrees). */
  frame?: { id: number; x: number; y: number; width: number; height: number; angle: number } | null;
  onResize?: (id: number, width: number, height: number) => Promise<unknown>;
  /** Items that move with the selection (chairs around a selected table). */
  followIds?: number[];
  /** Glide the camera to these items each time `n` changes (Layers list, select_objects zoom). */
  focusRequest?: { ids: number[]; n: number };
  /** Right-click over the view: the plan's menu for what is under the pointer. */
  onContextMenu?: (info: {
    clientX: number;
    clientY: number;
    planX: number;
    planY: number;
    nodeId: number | null;
    stack: Array<{ id: number; name: string }>;
  }) => void;
}

const EDIT_KEY = 'venuedraft.3d.edit';

/**
 * What is being dragged from a library list. Browsers hide drag data until
 * the drop, so the name is read once when the drag starts (after the list
 * has set it) and kept here for the 3D drop preview.
 */
let dragging: string | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('dragstart', (e) => {
    const t = e.dataTransfer;
    if (!t) return;
    const gear = t.getData('application/x-groundplan-gear');
    const label = t.getData('application/x-groundplan-label');
    dragging = gear || label || (t.types.includes('application/x-groundplan-item') ? t.getData('text/plain') : '') || null;
  });
  document.addEventListener('dragend', () => {
    dragging = null;
  });
}

/** Footprint from a name like `Stage 8' x 4'` or `Round 60"`, metres; 3′ square when it says nothing. */
function footprintFromName(name: string): { w: number; d: number } {
  const value = (n: string, unit: string) => Number(n) * (unit === '"' ? IN : FT);
  const pair = name.match(/(\d+(?:\.\d+)?)\s*(['"])\s*[xX×]\s*(\d+(?:\.\d+)?)\s*(['"])/);
  if (pair) return { w: value(pair[1]!, pair[2]!), d: value(pair[3]!, pair[4]!) };
  const one = name.match(/(\d+(?:\.\d+)?)\s*(['"])/);
  if (one && /round|cocktail|high ?top|circle/i.test(name)) {
    const size = value(one[1]!, one[2]!);
    return { w: size, d: size };
  }
  return { w: 3 * FT, d: 3 * FT };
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
  hangers: Hanger[];
  fixtures: Set<number>;
  names: Map<number, string>;
  noClash: Set<number>;
  exits: Array<{ id: number; x: number; y: number; facing: number; w: number; d: number }>;
  /** Placed cable runs by id, for selection. */
  cables: Map<number, THREE.Mesh>;
  /** Floors, stairs and elevators in metres, for walking. */
  walk: WalkMap;
  dispose: () => void;
}

/** Floors, stairs and elevators in world metres, for walking between floors. */
export interface WalkMap {
  floors: Array<{ id: string; name: string; y: number; rect: { minX: number; minZ: number; maxX: number; maxZ: number } }>;
  stairs: Array<{ id: number; x: number; z: number; ux: number; uz: number; run: number; width: number; y0: number; y1: number }>;
  elevators: Array<{ id: number; x: number; z: number; w: number; d: number; facing: number; stops: Array<{ id: string; name: string; y: number }> }>;
}

const LOW_WALL = 3 * FT;

function facingAngle(it: Item3D): number {
  // Turn local +z (the model's front) onto the plan direction.
  return yawFacing(it.facing);
}

/** The same drape run walked from its other end (openings measured from there). */
function reverseRun(run: DrapeRun): DrapeRun {
  const a = run.joints[0];
  const b = run.joints[run.joints.length - 1];
  const len = a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
  return {
    ...run,
    joints: [...run.joints].reverse(),
    sectionIds: [...run.sectionIds].reverse(),
    sectionNames: [...run.sectionNames].reverse(),
    openings: run.openings.map((o) => ({ ...o, at: len - o.at })).sort((p, q) => p.at - q.at),
  };
}

/** How an item is held: on its own stand, on a lift ('m'), hung under truss ('h') or under a lighting tree's crossbar ('t'). */
type Mount = '' | 'm' | 'h' | 't';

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
    hung: mount === 'h' || mount === 't',
    // A tree's lights throw across the room, so they tip down less than truss lights.
    tilt: mount === 't' ? 20 : 45,
    mountTop,
    // Outline in the item's own frame (undo the facing turn).
    outline: it.outline.map(([x, y]) => {
      const wx = x * M;
      const wz = worldZ(y);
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

export function buildScene(room: Room3D, ceilingUnits: number, paper: boolean, hidden?: ReadonlySet<number>, floors?: Floors3D): Built {
  const scene = new THREE.Scene();
  const disposables: Array<{ dispose: () => void }> = [];
  const pick: THREE.Object3D[] = [];
  const footprints = new Map<number, THREE.Box3>();

  const tallest = room.items.reduce((h, it) => Math.max(h, heightFromName(it.name) ?? 0), 0);
  const ceiling = ceilingUnits > 0 ? ceilingUnits * M : Math.max(18 * FT, tallest + 6 * FT);
  const trim = Math.min(16 * FT, ceiling - 2 * FT);
  // Multi-floor plans: each item stands on its floor (metres above the lowest datum).
  const baseOf = (id: number): number => (floors?.base.get(id) ?? 0) * M;
  const sameFloor = (a: number, b: number): boolean => !floors || (floors.floorOf.get(a) ?? '') === (floors.floorOf.get(b) ?? '');
  const shownFloors = floors ? floors.floors.filter((f) => f.elevation <= floors.upTo + 1) : [];

  const minX = room.minX * M;
  const minZ = worldZ(room.maxY);
  const maxX = room.maxX * M;
  const maxZ = worldZ(room.minY);
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const radius = Math.max(4, Math.hypot(maxX - minX, maxZ - minZ) / 2);

  // Floor: the room's carpet, on a wider ground that fades into the sheet.
  // A plan with a basement stands its ground on the lowest floor.
  const groundY = floors ? Math.min(0, floors.floors[0]!.elevation * M) : 0;
  const floorGeo = new THREE.BoxGeometry(maxX - minX + 0.4, 0.02, maxZ - minZ + 0.4);
  floorGeo.translate(cx, groundY - 0.01, cz);
  const floor = new THREE.Mesh(floorGeo, materialFor(paper ? 'carpet:#b7afa3' : 'carpet:#4a4744'));
  floor.receiveShadow = true;
  scene.add(floor);
  disposables.push(floorGeo);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(radius * 12, radius * 12), new THREE.ShadowMaterial({ opacity: paper ? 0.12 : 0.3 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(cx, groundY - 0.021, cz);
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
    const onFloor = !floors ? y0 === 0 : shownFloors.some((f) => Math.abs(f.elevation * M - y0) < 0.01);
    const geo = new THREE.BoxGeometry(len + (onFloor ? t : 0), 1, t);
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
    // A door header starts above its storey's floor; a wall piece starts on it.
    mesh.userData.header = !floors ? y0 > 0 : !shownFloors.some((f) => Math.abs(f.elevation * M - y0) < 0.01);
    scene.add(mesh);
    if (cuttable) {
      const mid = new THREE.Vector3((ax + bx) / 2, 0, (az + bz) / 2);
      // Outward normal: the side the plan shows as outside, else away from
      // the room centre.
      const n = new THREE.Vector3(-(bz - az), 0, bx - ax).normalize();
      if (outside) {
        if (n.x * outside[0] + n.z * -outside[1] < 0) n.negate();
      } else if (n.dot(new THREE.Vector3(mid.x - cx, 0, mid.z - cz)) < 0) n.negate();
      walls.push({ mesh, mid, out: n });
    }
  };
  // One storey of walls; a multi-floor plan stacks one per whole-room floor.
  const wallStorey = (y0: number, height: number, doors: boolean) => {
    for (const w of room.walls) {
      const ax = w.x0 * M;
      const az = worldZ(w.y0);
      const bx = w.x1 * M;
      const bz = worldZ(w.y1);
      const t = w.thickness * M;
      const gaps = doors ? [...w.gaps].sort((a, b) => a[0] - b[0]) : [];
      let from = 0;
      const at = (f: number): [number, number] => [ax + (bx - ax) * f, az + (bz - az) * f];
      const head = Math.min(doorHead, height - 0.2);
      for (const [g0, g1] of gaps) {
        if (g0 > from) addWallPiece(...at(from), ...at(g0), t, y0, y0 + height, true, w.out);
        addWallPiece(...at(g0), ...at(g1), t, y0 + head, y0 + height, true, w.out);
        from = Math.max(from, g1);
      }
      if (from < 1) addWallPiece(...at(from), ...at(1), t, y0, y0 + height, true, w.out);
    }
  };
  if (!floors) wallStorey(0, ceiling, true);
  else {
    const whole = shownFloors.filter((f) => !f.area);
    const lowest = floors.floors[0]!;
    // Floors under the lowest whole one (a sunken area) share its walls.
    // Door openings are drawn on the lowest floor, where the plan's doors are.
    const doorFloor = whole.find((f) => f.elevation === 0) ?? whole[0] ?? lowest;
    for (const f of whole) wallStorey(f.elevation * M, wallHeightOf(f, floors.floors, ceilingUnits || ceiling / M), f.id === doorFloor.id);
    if (!whole.length) wallStorey(0, ceiling, true);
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
      const az = worldZ(p.y0);
      const bx = p.x1 * M;
      const bz = worldZ(p.y1);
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
    for (const [a, b] of room.floorLines) pts.push(a[0] * M, 0.004, worldZ(a[1]), b[0] * M, 0.004, worldZ(b[1]));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({ color: paper ? '#3a3a3a' : '#e6e6e6', transparent: true, opacity: 0.55 });
    scene.add(new THREE.LineSegments(geo, mat));
    disposables.push(geo, mat);
  }

  // Items.
  let visible = room.items.filter(
    (it) => !hidden?.has(it.id) && (!floors || ((floors.base.get(it.id) ?? 0) <= floors.upTo + 1 && !floors.links.has(it.id))),
  );
  const linked = floors ? room.items.filter((it) => floors.links.has(it.id) && !hidden?.has(it.id) && (floors.base.get(it.id) ?? 0) <= floors.upTo + 1) : [];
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
  // on a lighting tree hang under its crossbar. Others stay on their own stands.
  const hung = new Map<number, number>();
  const onTree = new Set<number>();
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
      hung.set(it.id, treeBarUnder(tree.name));
      onTree.add(it.id);
      onLift.delete(it.id);
      dressed.add(tree.id);
    }
  }
  // What a light dragged in Edit mode can hang on, using the same heights as above.
  const hangers: Hanger[] = [
    ...trusses.map((t): Hanger => {
      const long = t.w >= t.d;
      const a = long ? t.facing + Math.PI / 2 : t.facing;
      return {
        kind: 'truss',
        x: t.x,
        y: t.y,
        ux: Math.cos(a),
        uy: Math.sin(a),
        half: (long ? t.w : t.d) / 2,
        bar: trim - trussSize(t.name, t.w * M, t.d * M) + (onLift.get(t.id) ?? 0),
        under: true,
      };
    }),
    ...trees.map((t): Hanger => ({
      kind: 'tree',
      x: t.x,
      y: t.y,
      ux: Math.cos(t.facing + Math.PI / 2),
      uy: Math.sin(t.facing + Math.PI / 2),
      half: (treeBarLength(t.w * M) / M) * 0.45,
      bar: treeBarUnder(t.name),
      under: true,
    })),
  ];
  const fixtures = new Set(visible.filter((it) => FIXTURE.has(it.kind)).map((it) => it.id));
  const names = new Map(visible.map((it) => [it.id, it.name] as const));
  const noClash = new Set(visible.filter((it) => it.kind === 'door' || it.kind === 'drape' || it.kind === 'drape-upright').map((it) => it.id));
  // Keep 3 ft clear all round a door and its swing, so exit paths stay open.
  const clear = 2 * 36 * UNITS_PER_INCH;
  const exits = visible
    .filter((it) => it.kind === 'door')
    .map((it) => ({ id: it.id, x: it.x, y: it.y, facing: it.facing, w: it.w + clear, d: it.d + clear }));
  const mountOf = (it: Item3D): Mount => (onTree.has(it.id) ? 't' : hung.has(it.id) ? 'h' : onLift.has(it.id) || dressed.has(it.id) || flown.has(it.id) || armed.has(it.id) ? 'm' : '');
  const deckUnder = (it: Item3D): number => {
    const hangs = hung.get(it.id);
    if (hangs != null) return hangs;
    const lifted = onLift.get(it.id);
    if (lifted != null) return lifted;
    if (it.kind === 'riser' || it.kind === 'stairs' || it.kind === 'truss' || it.kind === 'truss-base') return 0;
    let top = 0;
    for (const r of risers) {
      if (r.id !== it.id && sameFloor(r.id, it.id) && insideRect(r, it.x, it.y)) top = Math.max(top, heightFromName(r.name) ?? 24 * IN);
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
        mtx.compose(new THREE.Vector3(it.x * M, deckUnder(it) + baseOf(it.id), worldZ(it.y)), q, one);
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
      box.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(it.x * M, deckUnder(it) + baseOf(it.id), worldZ(it.y)), new THREE.Quaternion().setFromAxisAngle(up, phi), one));
      footprints.set(it.id, box);
    }
  }

  // Pipe and drape: each joined run is one straight line; screens are cut in.
  const unit = new THREE.Vector3(1, 1, 1);
  for (const planRun of room.drapes) {
    const runBase = baseOf(planRun.sectionIds[0] ?? -1);
    if (floors && runBase > floors.upTo * M + 0.01) continue;
    // The plan runs each leg with the drape's face on its left (towards the
    // audience). In the 3D world's handedness a run's +z face is on its
    // right, so build the run from its far end.
    const run = reverseRun(planRun);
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
    // Turn the run's local +x onto its direction; +z (drape face) to the audience.
    const turn = yawAlong(Math.atan2(uy, ux));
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
      const origin = new THREE.Vector3(p[0] * M, runBase, worldZ(p[1]));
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
      const centre = new THREE.Vector3((a[0] + ux * (o.at / M)) * M, runBase, worldZ(a[1] + uy * (o.at / M)));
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

  // Floors: slabs with holes for stairs and elevators, mezzanine rails,
  // staircases and elevator shafts.
  // Walking needs the floors; a plain plan is one floor the size of the room.
  let walk: WalkMap = { floors: [{ id: '', name: '', y: 0, rect: { minX, minZ, maxX, maxZ } }], stairs: [], elevators: [] };
  let topY = 0;
  if (floors) {
    const place = (kit: Kit, x: number, y: number, z: number, facing: number, ids: number[]) => {
      const model = kit.build();
      const at = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(Math.cos(facing), Math.sin(facing))), one);
      for (const piece of model.pieces) {
        disposables.push(piece.geometry);
        const mesh = new THREE.Mesh(piece.geometry, materialFor(piece.material));
        mesh.applyMatrix4(at);
        mesh.castShadow = castsShadow(piece.material);
        mesh.receiveShadow = true;
        if (ids.length) {
          mesh.userData.ids = ids;
          pick.push(mesh);
        }
        itemsGroup.add(mesh);
      }
      if (ids.length === 1) footprints.set(ids[0]!, model.box.clone().applyMatrix4(at));
    };
    const level = new Map(floors.floors.map((f) => [f.id, f] as const));
    const rectOf = (f: { area?: { x: number; y: number; width: number; height: number } }) =>
      f.area
        ? { minX: f.area.x * M, minZ: worldZ(f.area.y + f.area.height), maxX: (f.area.x + f.area.width) * M, maxZ: worldZ(f.area.y) }
        : { minX, minZ, maxX, maxZ };
    walk = {
      floors: floors.floors.map((f) => ({ id: f.id, name: f.name, y: f.elevation * M, rect: rectOf(f) })),
      stairs: [],
      elevators: [],
    };
    const holesFor = new Map<string, Array<Array<[number, number]>>>();
    const stairTops = new Map<string, Array<[number, number]>>();
    for (const it of linked) {
      const link = floors.links.get(it.id)!;
      const from = level.get(link.floor);
      const to = level.get(link.toFloor!);
      if (!from || !to) continue;
      const y0 = from.elevation * M;
      const y1 = to.elevation * M;
      // climb is a plan angle; climbW the same direction in the world (frame.ts).
      const climb = link.climb ?? 0;
      const climbW = -climb;
      const pux = Math.cos(climb);
      const puy = Math.sin(climb);
      const [ux, uz] = dirToWorld(pux, puy);
      // Size along and across the direction of travel, from the drawn outline (plan offsets).
      let a0 = Infinity;
      let a1 = -Infinity;
      let c0 = Infinity;
      let c1 = -Infinity;
      for (const [px, py] of it.outline) {
        const along = px * pux + py * puy;
        const across = -px * puy + py * pux;
        a0 = Math.min(a0, along);
        a1 = Math.max(a1, along);
        c0 = Math.min(c0, across);
        c1 = Math.max(c1, across);
      }
      if (!Number.isFinite(a0)) {
        a0 = -it.d / 2;
        a1 = it.d / 2;
        c0 = -it.w / 2;
        c1 = it.w / 2;
      }
      const run = (a1 - a0) * M;
      const width = (c1 - c0) * M;
      const cx = it.x * M;
      const cz = worldZ(it.y);
      if (link.link === 'elevator') {
        // The door faces the drawn door line: local −y of the symbol.
        const facing = -(climb + Math.PI / 2);
        const stops = floors.floors.filter((f) => f.elevation >= from.elevation && f.elevation <= to.elevation && f.elevation <= floors.upTo + 1);
        const topFloor = stops[stops.length - 1] ?? to;
        const top = topFloor.elevation * M + Math.max(9 * FT, Math.min(wallHeightOf(topFloor, floors.floors, ceilingUnits || ceiling / M), 12 * FT)) - y0;
        const car = (level.get(floors.active ?? '')?.elevation ?? from.elevation) * M;
        const carAt = Math.min(Math.max(car, y0), stops.length ? stops[stops.length - 1]!.elevation * M : y1) - y0;
        const kit = new Kit();
        // Local x runs along the symbol's own x (the climb angle), local z across it.
        buildElevator(kit, run, width, stops.map((f) => f.elevation * M - y0), top, carAt);
        place(kit, cx, y0, cz, facing, [it.id]);
        for (const f of stops) if (f.id !== from.id) (holesFor.get(f.id) ?? holesFor.set(f.id, []).get(f.id)!).push(footprintCorners(cx, cz, run + 0.1, width + 0.1, facing));
        walk.elevators.push({ id: it.id, x: cx, z: cz, w: run, d: width, facing, stops: stops.map((f) => ({ id: f.id, name: f.name, y: f.elevation * M })) });
        topY = Math.max(topY, y0 + top);
      } else {
        if (to.elevation > floors.upTo + 1) continue;
        const kit = new Kit();
        const steps = Math.max(1, Math.ceil((y1 - y0) / (7 * IN) - 1e-6));
        buildStair(kit, { width, run, rise: y1 - y0, steps });
        const mid = (a0 + a1) / 2;
        const sx = cx + ux * mid * M;
        const sz = cz + uz * mid * M;
        place(kit, sx, y0, sz, climbW, [it.id]);
        // The opening above the flight: where headroom would hit the floor over it.
        (holesFor.get(to.id) ?? holesFor.set(to.id, []).get(to.id)!).push(footprintCorners(sx, sz, width + 0.1, run + 0.05, climbW));
        (stairTops.get(to.id) ?? stairTops.set(to.id, []).get(to.id)!).push([sx + (ux * run) / 2, sz + (uz * run) / 2]);
        walk.stairs.push({ id: it.id, x: sx, z: sz, ux, uz, run, width, y0, y1 });
      }
    }
    for (const f of shownFloors) {
      const y = f.elevation * M;
      topY = Math.max(topY, y + wallHeightOf(f, floors.floors, ceilingUnits || ceiling / M));
      if (f.id === floors.floors[0]!.id && !f.area) continue;
      const rect = rectOf(f);
      const kit = new Kit();
      buildSlab(kit, rect, holesFor.get(f.id) ?? [], paper);
      if (f.area) buildEdgeRail(kit, rect, stairTops.get(f.id) ?? []);
      place(kit, 0, y, 0, Math.PI / 2, []);
    }
  }

  const bounds = new THREE.Box3(new THREE.Vector3(minX, 0, minZ), new THREE.Vector3(maxX, Math.max(Math.min(ceiling, 6), topY > 0 ? Math.min(topY, 30) : 0), maxZ));

  const viewFrom = new THREE.Vector2(0.28, 1);
  if (room.stage && room.audience) {
    // World (x, z) from the stage to the audience.
    const v = new THREE.Vector2(room.audience[0] - room.stage[0], -(room.audience[1] - room.stage[1]));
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
    hangers,
    fixtures,
    names,
    noClash,
    exits,
    cables: new Map(),
    walk,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

/** A run the cable tool drew ends in its kind's short label: "Power run (PWR)". */
const CABLE_NAME = new RegExp(`\\((${CABLE_KINDS.map((k) => k.shortLabel).join('|')})\\)\\s*$`, 'i');

/** Seat ratings for the room as built, kept until it is rebuilt. */
const baselines = new WeakMap<object, Map<number, SeatRating>>();

/**
 * Which seats lose their view if these items move by `move` (world metres).
 * Only chairs whose line to a screen (or the stage) passes near the items,
 * where they are or where they would go, are rated again, so this is cheap
 * enough to run during a drag.
 */
function sightlineCheck(
  built: Built,
  room: Room3D,
  ids: number[],
  move: Moved,
): { seats: number[]; blocker?: string } | null {
  let base = baselines.get(built);
  if (!base) {
    base = rateSeats({ room, footprints: built.footprints, pick: built.pick });
    baselines.set(built, base);
  }
  if (!base.size) return null;
  const moving = new Set(ids);
  const zone: THREE.Box3[] = [];
  for (const id of ids) {
    const box = built.footprints.get(id);
    if (!box) continue;
    zone.push(box.clone().expandByScalar(0.3));
    zone.push(box.clone().translate(new THREE.Vector3(move.dx, move.dy ?? 0, move.dz)).expandByScalar(0.3));
  }
  if (!zone.length) return null;
  const targets = screenTargets(room, built.footprints).map((t) => t.c);
  if (!targets.length) {
    // No screens: the stage middle, at a standing presenter's head.
    const deck = new THREE.Box3();
    for (const it of room.items) if (it.kind === 'riser') deck.union(built.footprints.get(it.id) ?? new THREE.Box3());
    if (deck.isEmpty()) return null;
    targets.push(deck.getCenter(new THREE.Vector3()).setY(deck.max.y + 1.6));
  }
  const ray = new THREE.Ray();
  const at = new THREE.Vector3();
  const only: number[] = [];
  for (const it of room.items) {
    if (it.kind !== 'chair' || !base.has(it.id)) continue;
    const box = built.footprints.get(it.id);
    if (!box) continue;
    if (moving.has(it.id)) {
      only.push(it.id);
      continue;
    }
    const eye = seatEye(it, Math.max(0, box.min.y));
    const near = targets.some((t) => {
      const far = eye.distanceTo(t);
      ray.set(eye, t.clone().sub(eye).normalize());
      return zone.some((z) => ray.intersectBox(z, at) && at.distanceTo(eye) < far);
    });
    if (near) only.push(it.id);
  }
  if (!only.length) return { seats: [] };
  const moved = new Map<number, Moved>(ids.map((id) => [id, move]));
  const now = rateSeats({ room, footprints: built.footprints, pick: built.pick, moved, only });
  // Only what the moved gear itself does counts: a seat that rates worse for
  // some other reason (a head in front) is not this move's fault.
  const names = room.items
    .filter((it) => moving.has(it.id) && it.kind !== 'chair')
    .map((it) => (it.name.trim().length > 28 ? `${it.name.trim().slice(0, 27)}…` : it.name.trim()))
    .filter(Boolean);
  const seats: number[] = [];
  let blocker: string | undefined;
  for (const id of only) {
    const before = base.get(id);
    const after = now.get(id);
    if (!before || !after || after.grade <= before.grade) continue;
    const why = after.reasons.find((r) => names.some((n) => r.startsWith(n)));
    if (!why && !moving.has(id)) continue;
    seats.push(id);
    blocker ??= why;
  }
  return { seats, blocker };
}

/**
 * Cable runs as real cable: a tube that lies on the floor, climbs straight up
 * where the run rises to a truss or gear, and bends round its corners. Each
 * run can be clicked to select it.
 */
function addCables(
  built: Built,
  planScene: Scene,
  rises: ReadonlyMap<number, readonly number[]> | undefined,
  hidden: ReadonlySet<number> | undefined,
): void {
  const byRun = new Map<number, { owner: string; pts: number[] }>();
  for (const prim of planScene.primitives) {
    const owner = prim.owner ?? '';
    if (!CABLE_NAME.test(owner)) continue;
    const pts = prim.pts as unknown as number[];
    if (!Array.isArray(pts) || pts.length < 4) continue;
    const id = prim.selectId;
    if (id == null || hidden?.has(id)) continue;
    const run = byRun.get(id);
    // A run drawn as several pieces: join them end to end.
    if (run) run.pts.push(...pts);
    else byRun.set(id, { owner, pts: [...pts] });
  }
  if (!byRun.size) return;
  const group = new THREE.Group();
  group.name = 'cables';
  const mats = new Map<string, THREE.MeshStandardMaterial>();
  const sleeveMat = new THREE.MeshBasicMaterial();
  const strokes: Array<ReturnType<typeof cableStroke> & object> = [];
  const tubes: THREE.BufferGeometry[] = [];
  for (const [id, run] of byRun) {
    const short = CABLE_NAME.exec(run.owner)?.[1]?.toUpperCase();
    const spec = CABLE_KINDS.find((k) => k.shortLabel === short) ?? CABLE_KINDS[0]!;
    let mat = mats.get(spec.id);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: spec.stroke, roughness: 0.55, metalness: 0.05 });
      mats.set(spec.id, mat);
    }
    const count = run.pts.length >> 1;
    const z = rises?.get(id);
    const heights = z && z.length === count ? z : null;
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < count; i++) {
      points.push(new THREE.Vector3(run.pts[2 * i]! * M, (heights?.[i] ?? 0) * M, worldZ(run.pts[2 * i + 1]!)));
    }
    const radius = cableRadius(spec.id);
    const path = routeCable(points, radius);
    const geo = cableGeometry(path, radius);
    const pickGeo = cablePickGeometry(path);
    if (!geo || !pickGeo) continue;
    const tube = new THREE.Mesh(geo, mat);
    tube.castShadow = true;
    tube.raycast = () => {};
    group.add(tube);
    // A few pixels wide from afar, where the real-size tube vanishes.
    const stroke = cableStroke(path, spec.stroke, spec.id === 'power' ? 3 : 2.25);
    if (stroke) {
      group.add(stroke);
      strokes.push(stroke);
    }
    // What a click hits: a fat invisible sleeve round the run.
    const mesh = new THREE.Mesh(pickGeo, sleeveMat);
    mesh.visible = false;
    mesh.userData.ids = [id];
    mesh.userData.cable = true;
    mesh.userData.path = path;
    mesh.userData.stroke = spec.stroke;
    group.add(mesh);
    built.pick.push(mesh);
    built.cables.set(id, mesh);
    tubes.push(geo);
  }
  built.scene.add(group);
  const dispose = built.dispose;
  built.dispose = () => {
    dispose();
    for (const m of built.cables.values()) m.geometry.dispose();
    for (const g of tubes) g.dispose();
    for (const l of strokes) {
      l.geometry.dispose();
      l.material.dispose();
    }
    sleeveMat.dispose();
    for (const m of mats.values()) m.dispose();
  };
}

/** Half the beam angle of a drawn beam: a 25° spot, a typical mid-zoom. */
const BEAM_HALF = (12.5 * Math.PI) / 180;

/** A soft cone from each aimed light to its target, so the focus reads at a glance. */
function addBeams(built: Built, aims: ReadonlyMap<number, { x: number; y: number; z: number }> | undefined): void {
  if (!aims?.size) return;
  const mat = new THREE.MeshBasicMaterial({
    color: '#fff1c2',
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const group = new THREE.Group();
  group.name = 'beams';
  const disposables: Array<{ dispose(): void }> = [mat];
  for (const [id, a] of aims) {
    if (!built.fixtures.has(id)) continue;
    const box = built.footprints.get(id);
    if (!box) continue;
    const from = box.getCenter(new THREE.Vector3());
    const to = new THREE.Vector3(a.x * M, a.z * M, worldZ(a.y));
    const length = from.distanceTo(to);
    if (length < 0.2) continue;
    const geo = new THREE.ConeGeometry(Math.tan(BEAM_HALF) * length, length, 28, 1, true);
    // Apex at the light, open end at the target.
    geo.translate(0, -length / 2, 0);
    const cone = new THREE.Mesh(geo, mat);
    cone.position.copy(from);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.clone().sub(from).normalize());
    cone.raycast = () => {};
    cone.renderOrder = 5;
    group.add(cone);
    disposables.push(geo);
  }
  built.scene.add(group);
  const dispose = built.dispose;
  built.dispose = () => {
    for (const d of disposables) d.dispose();
    dispose();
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

export function Plan3DView(props: Props) {
  const { scene: planScene, ceiling, paper, selectedIds, onSelect, hiddenIds, warningIds } = props;
  const warningBoxes = useRef<THREE.Box3Helper[]>([]);
  const units = props.units ?? 'imperial';
  const canEdit = !!props.editable && !!props.onMove;
  const [editOn, setEditOn] = useState(() => {
    try {
      return localStorage.getItem(EDIT_KEY) === '1';
    } catch {
      return false;
    }
  });
  const editing = canEdit && editOn;
  const [readout, setReadout] = useState<{ text?: string; elevation?: number } | null>(null);
  const [cableKind, setCableKind] = useState<CableKind | null>(null);
  const [heightDraft, setHeightDraft] = useState('');
  const [previewTick, setPreviewTick] = useState(0);
  // Read live by the edit layer's handlers, which outlive any one render.
  const live = useRef({ props, editing, units });
  live.current = { props, editing, units };
  // Multi-floor plans: show every floor, or cut away the ones above the floor being edited.
  const [floorCut, setFloorCut] = useState(false);
  const floorsKey = props.floors && props.floors.floors.length > 1 ? JSON.stringify(props.floors) : '';
  const stacked = useMemo(() => {
    const info = props.floors;
    if (!info || info.floors.length < 2) return undefined;
    const active = info.floors.find((f) => f.id === info.active);
    return floors3d(info, floorCut && active ? active.elevation : Infinity);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floorsKey, floorCut]);
  const stackedRef = useRef(stacked);
  stackedRef.current = stacked;
  /** An item's floor height, plan units. */
  const floorBaseOf = (id: number): number => stackedRef.current?.base.get(id) ?? 0;
  // Hand-set heights are above the item's own floor; the 3D scene wants them above the datum.
  const liftsFrom = (elevations: ReadonlyMap<number, number> | undefined): Map<number, number> =>
    new Map([...(elevations ?? [])].map(([id, e]) => [id, e + floorBaseOf(id)] as const));
  const lifts = useRef<Map<number, number>>(liftsFrom(props.elevations));
  const editRef = useRef<PlanEdit | null>(null);
  /** See-through model that follows the pointer while gear is dragged in. */
  const ghostRef = useRef<{ name: string; group: THREE.Group; dispose: () => void } | null>(null);
  const dropGhost = (name: string | null, at: THREE.Vector3 | null) => {
    const st = stateRef.current;
    const built = st?.built;
    let ghost = ghostRef.current;
    if (ghost && (ghost.name !== name || !built || ghost.group.parent !== built.scene)) {
      ghost.group.removeFromParent();
      ghost.dispose();
      ghost = ghostRef.current = null;
    }
    if (!name || !at || !built || !st) {
      st?.request();
      return;
    }
    if (!ghost) {
      const { w, d } = footprintFromName(name);
      const kit = new Kit();
      const group = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: '#0a84ff', transparent: true, opacity: 0.35, depthWrite: false });
      const geos: THREE.BufferGeometry[] = [];
      if (buildGear(kit, { name, w, d, trim: 16 * FT, ceiling: 20 * FT }) && kit.parts.length) {
        for (const piece of kit.build().pieces) {
          geos.push(piece.geometry);
          group.add(new THREE.Mesh(piece.geometry, mat));
        }
      } else {
        const box = new THREE.BoxGeometry(w, heightFromName(name) ?? 3 * FT, d);
        box.translate(0, (heightFromName(name) ?? 3 * FT) / 2, 0);
        geos.push(box);
        group.add(new THREE.Mesh(box, mat));
      }
      group.renderOrder = 20;
      built.scene.add(group);
      ghost = ghostRef.current = {
        name,
        group,
        dispose: () => {
          for (const g of geos) g.dispose();
          mat.dispose();
        },
      };
    }
    ghost.group.position.set(at.x, 0, at.z);
    ghost.group.updateMatrixWorld(true);
    st.request();
  };
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [wallMode, setWallMode] = useState<WallMode>('auto');
  const stateRef = useRef<{
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    env: THREE.Texture;
    built: Built | null;
    /** The room just replaced, freed after the new one first draws (see draw). */
    retired: Built | null;
    room: Room3D | null;
    /** Seat view: sit in a chair, look around, distances (seat-view.ts). */
    seat: SeatView;
    /** Walk through the floors at standing height (walk-view.ts). */
    walk: WalkView;
    selection: Array<THREE.Box3Helper | THREE.Mesh | Line2>;
    request: () => void;
    fit: () => void;
    view: (preset: ViewPreset) => void;
    nudge: (yaw: number, zoom: number) => void;
    frameIds: (ids: number[]) => boolean;
  } | null>(null);
  const wallModeRef = useRef(wallMode);
  wallModeRef.current = wallMode;
  const [failed, setFailed] = useState<string | null>(null);
  /** The ring that pulses round items the camera just glided to. */
  const [pulse, setPulse] = useState<{ n: number; x: number; y: number; d: number } | null>(null);
  useEffect(() => {
    if (!pulse) return;
    const timer = window.setTimeout(() => setPulse((p) => (p === pulse ? null : p)), 1300);
    return () => window.clearTimeout(timer);
  }, [pulse]);
  const [glLost, setGlLost] = useState(false);
  const [glEpoch, setGlEpoch] = useState(0);
  const [seatState, setSeatState] = useState<SeatState>(SEAT_START);
  const [walkState, setWalkState] = useState<WalkState>(WALK_START);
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
    // No graphics card (a remote desktop, a virtual machine, a test box): the
    // computer draws in software, many times slower. Skip the shadows and the
    // sharp-screen resolution there, or one frame can take so long that the
    // browser gives up on graphics and the view goes blank.
    const software = softwareRenderer(renderer);
    renderer.setPixelRatio(software ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = !software;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // The room does not move while you look around it: draw the shadows once
    // per change instead of every frame, which keeps panning smooth.
    renderer.shadowMap.autoUpdate = false;
    const fullRatio = software ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const makeEnv = () => {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
      return texture;
    };
    let env = makeEnv();
    // Graphics can be reset under us (the GPU switches, the Mac wakes, the
    // driver restarts). Keep the context restorable, pause drawing, and
    // rebuild the room when it comes back instead of leaving a blank view.
    let lost = false;
    const onLost = (e: Event) => {
      e.preventDefault();
      lost = true;
      inFlight = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      setGlLost(true);
    };
    const onRestored = () => {
      lost = false;
      env.dispose();
      env = makeEnv();
      const st = stateRef.current;
      if (st) st.env = env;
      renderer.shadowMap.needsUpdate = true;
      setGlLost(false);
      setGlEpoch((n) => n + 1);
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 2000);
    const controls = new OrbitControls(camera, canvas);
    // Easing counts in frames; at a few frames a second it would drift on
    // for a minute, so slow graphics stop where the hand stops.
    controls.enableDamping = !software;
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
    // Keep at most one frame in flight. Without this, a fast hand on slow
    // graphics queues frames faster than they are drawn, until one wait runs
    // so long that the browser resets graphics (a blank view).
    const gl = renderer.getContext() as WebGL2RenderingContext;
    let inFlight: WebGLSync | null = null;
    const draw = () => {
      frame = 0;
      const st = stateRef.current;
      if (!st || !st.built || lost) return;
      if (inFlight) {
        if (gl.getSyncParameter(inFlight, gl.SYNC_STATUS) !== gl.SIGNALED) {
          frame = requestAnimationFrame(draw);
          return;
        }
        gl.deleteSync(inFlight);
        inFlight = null;
      }
      drawing = true;
      // Seated, the eye belongs to seat view and the orbit controls rest.
      const moving = st.walk.takesControl() ? st.walk.tick() : st.seat.takesControl() ? st.seat.tick() : controls.update();
      drawing = false;
      if (updateWalls(st.built, camera, st.seat.seated || st.walk.active ? 'up' : wallModeRef.current)) renderer.shadowMap.needsUpdate = true;
      const t0 = performance.now();
      renderer.render(st.built.scene, camera);
      const took = performance.now() - t0;
      inFlight = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      // Free the old room only now: its shaders are still cached for the new
      // one, so a rebuild does not recompile every material in one frame.
      if (st.retired) {
        st.retired.dispose();
        st.retired = null;
      }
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

    // Take the user to items: keep the angle, glide in until they fill
    // about a third of the view. Seated, the seat owns the eye: leave it.
    let glide = 0;
    const frameIds = (ids: number[]): boolean => {
      const st = stateRef.current;
      if (!st?.built || st.seat.seated) return false;
      const box = new THREE.Box3();
      for (const id of ids) {
        const b = st.built.footprints.get(id);
        if (b) box.union(b);
        const cable = st.built.cables.get(id);
        if (cable) box.expandByObject(cable);
      }
      if (box.isEmpty()) return false;
      const centre = box.getCenter(new THREE.Vector3());
      const r = Math.max(1.5, box.getSize(new THREE.Vector3()).length() / 2);
      const dist = (r / Math.tan((camera.fov * Math.PI) / 360)) * 1.6;
      const dir = camera.position.clone().sub(controls.target).normalize();
      // From too low the item hides behind what stands in front of it.
      if (dir.y < 0.35) {
        dir.y = 0.35;
        dir.normalize();
      }
      const toTarget = centre.clone();
      const toCamera = centre.clone().addScaledVector(dir, dist);
      const fromTarget = controls.target.clone();
      const fromCamera = camera.position.clone();
      if (camera.near > dist / 400) {
        camera.near = Math.max(0.05, dist / 400);
        camera.updateProjectionMatrix();
      }
      cancelAnimationFrame(glide);
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const start = performance.now();
      const step = (now: number) => {
        const t = reduce ? 1 : Math.min(1, (now - start) / 420);
        const e = 1 - Math.pow(1 - t, 3);
        controls.target.lerpVectors(fromTarget, toTarget, e);
        camera.position.lerpVectors(fromCamera, toCamera, e);
        camera.lookAt(controls.target);
        controls.update();
        request();
        if (t < 1) glide = requestAnimationFrame(step);
        else {
          // The items now sit mid-view, sized to about 1/1.6 of its height.
          const h = canvas.clientHeight;
          setPulse((p) => ({ n: (p?.n ?? 0) + 1, x: canvas.clientWidth / 2, y: h / 2, d: Math.max(48, h / 1.6 + 24) }));
        }
      };
      glide = requestAnimationFrame(step);
      return true;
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
    const edit = attachPlanEdit(
      {
        canvas,
        camera,
        controls,
        renderer,
        request,
        built: () => stateRef.current?.built ?? null,
        // Seat view has the pointer while you pick a seat, sit, or measure.
        busy: () => !!stateRef.current?.seat && (stateRef.current.seat.active || stateRef.current.seat.measuring || stateRef.current.walk?.active),
        floorLevel: () => {
          const st = stackedRef.current;
          const f = st?.floors.find((fl) => fl.id === st.active);
          return f ? f.elevation * M : 0;
        },
      },
      {
        M,
        enabled: () => live.current.editing,
        selection: () => live.current.props.selectedIds,
        follow: () => live.current.props.followIds ?? [],
        frame: () => live.current.props.frame ?? null,
        resize: async (id, width, height) => live.current.props.onResize?.(id, width, height),
        select: (ids) => live.current.props.onSelect(ids),
        move: async (dx, dy) => live.current.props.onMove?.(dx, dy),
        copy: async (dx, dy) => live.current.props.onCopy?.(dx, dy),
        rotate: async (degrees, pivot) => live.current.props.onRotate?.(degrees, pivot),
        aim: async (ids, target) => live.current.props.onAim?.(ids, target),
        cable: async (kind, points, ends) => live.current.props.onCable?.(kind, points, ends),
        sightlines: (ids, move) => {
          const st = stateRef.current;
          const room = st?.room;
          if (!st?.built || !room) return null;
          return sightlineCheck(st.built, room, ids, move);
        },
        cableMode: (kind) => {
          setCableKind(kind);
          if (!kind) live.current.props.onCableDone?.();
        },
        aimOf: (id) => live.current.props.aims?.get(id) ?? null,
        lift: async (ids, elevation) => {
          // Stand them at the new height straight away, so the rebuilt room
          // does not drop them to the floor while the height is read back.
          for (const id of ids) {
            if (elevation == null) lifts.current.delete(id);
            else lifts.current.set(id, elevation);
          }
          // Stored above the item's own floor.
          const base = ids.length ? floorBaseOf(ids[0]!) : 0;
          return live.current.props.onLift?.(ids, elevation == null ? null : Math.max(0, elevation - base));
        },
        snap: () => ({ step: live.current.props.snapStep ?? UNITS_PER_INCH, units: live.current.units, objectSnap: live.current.props.objectSnap ?? true }),
        readout: setReadout,
        contextMenu: (info) => live.current.props.onContextMenu?.(info),
      },
      wrap,
    );
    editRef.current = edit;
    const onPreview = () => setPreviewTick((t) => t + 1);
    wrap.addEventListener('plan3d-preview', onPreview);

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
    const walk = new WalkView({ canvas, wrap, camera, controls, request, map: () => stateRef.current?.built?.walk ?? null }, setWalkState);
    walk.exitRequest = () => {
      const floor = walk.exit();
      const info = live.current.props.floors;
      if (floor && info && info.floors.length > 1 && floor !== info.active) live.current.props.onFloor?.(floor);
    };
    stateRef.current = { renderer, camera, controls, env, built: null, retired: null, room: null, seat, walk, selection: [], request, fit, view, nudge, frameIds };
    seatControl.walk = walk;
    // Development builds expose the camera so screenshot scripts can frame a shot.
    if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) (window as unknown as { __plan3d?: unknown }).__plan3d = {
        camera,
        renderer,
        controls,
        request,
        seat,
        walk,
        built: () => stateRef.current?.built,
        sight: (ids: number[], move: Moved) => {
          const st = stateRef.current;
          return st?.built && st.room ? sightlineCheck(st.built, st.room, ids, move) : null;
        },
        idsAt: (x: number, y: number) => {
          const rect = canvas.getBoundingClientRect();
          const ray = new THREE.Raycaster();
          ray.setFromCamera(new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1), camera);
          return ray.intersectObjects(stateRef.current?.built?.pick ?? [], false).map((h) => (h.object.userData.ids as number[] | undefined)?.[h.instanceId ?? 0]);
        },
      };
    resize();
    return () => {
      ro.disconnect();
      wrap.removeEventListener('plan3d-preview', onPreview);
      edit.detach();
      editRef.current = null;
      detachNav();
      seat.dispose();
      walk.dispose();
      if (seatControl.walk === walk) seatControl.walk = null;
      if (frame) cancelAnimationFrame(frame);
      cancelAnimationFrame(glide);
      controls.dispose();
      stateRef.current?.built?.dispose();
      stateRef.current?.retired?.dispose();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      env.dispose();
      renderer.dispose();
      releaseContext(renderer, canvas);
      stateRef.current = null;
    };
  }, []);

  // The user's AI assistant aims the camera (set_view camera / turnDeg / zoom / walls3d).
  useEffect(() => {
    const onCamera = (event: Event) => {
      const detail = ((event as CustomEvent).detail ?? {}) as Record<string, unknown>;
      if (detail.walls3d === 'auto' || detail.walls3d === 'up' || detail.walls3d === 'low') setWallMode(detail.walls3d);
      const st = stateRef.current;
      if (!st) return;
      if (detail.camera === 'fit') st.fit();
      else if (detail.camera === 'front' || detail.camera === 'top' || detail.camera === 'left' || detail.camera === 'right') {
        st.view(detail.camera);
      }
      const turn = Number(detail.turnDeg);
      if (Number.isFinite(turn) && turn) st.nudge((turn * Math.PI) / 180, 0);
      const zoom = Number(detail.zoom);
      if (Number.isFinite(zoom) && zoom > 0 && zoom !== 1) st.nudge(0, 1 / zoom);
    };
    window.addEventListener(PLAN_3D_CAMERA_EVENT, onCamera);
    return () => window.removeEventListener(PLAN_3D_CAMERA_EVENT, onCamera);
  }, []);

  // Build the scene whenever the plan changes.
  const firstBuild = useRef(true);
  const focusSeen = useRef(props.focusRequest?.n ?? 0);
  const pendingFocus = useRef<number[] | null>(null);
  useEffect(() => {
    const st = stateRef.current;
    if (!st) return;
    const room = readRoom(planScene);
    // Cable runs are lines on the plan, not gear: draw them as cables on the floor.
    room.items = room.items.filter((it) => !CABLE_NAME.test(it.name));
    // Aimed items turn to face their target (lights, and speakers an AI aimed).
    const aims = live.current.props.aims;
    if (aims?.size) {
      for (const it of room.items) {
        const a = aims.get(it.id);
        if (a && Math.hypot(a.x - it.x, a.y - it.y) > 1) it.facing = Math.atan2(a.y - it.y, a.x - it.x);
      }
    }
    const built = buildScene(room, ceiling, paper, hiddenIds, stacked);
    built.scene.environment = st.env;
    built.scene.environmentIntensity = 0.35;
    built.scene.background = new THREE.Color(paper ? '#f4f4f2' : '#0b0b0c');
    addLights(built.scene, built.bounds);
    addBeams(built, aims);
    addCables(built, planScene, live.current.props.cableRises, hiddenIds);
    // Nothing in the room moves on its own: skip the per-frame matrix work.
    built.scene.traverse((o) => {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
    built.scene.updateMatrixWorld(true);
    st.renderer.shadowMap.needsUpdate = true;
    st.retired?.dispose();
    st.retired = st.built;
    st.built = built;
    st.room = room;
    st.selection = [];
    st.seat.rebuilt();
    editRef.current?.rebuilt(planScene);
    editRef.current?.setLifts(lifts.current);
    if (firstBuild.current) {
      firstBuild.current = false;
      st.fit();
    }
    if (pendingFocus.current && st.frameIds(pendingFocus.current)) pendingFocus.current = null;
    st.request();
  }, [planScene, ceiling, paper, hiddenIds, props.aims, props.cableRises, glEpoch, stacked]);

  // Layers list / select_objects zoom: glide to the items (after the room is built).
  useEffect(() => {
    const focus = props.focusRequest;
    if (!focus || focus.n === focusSeen.current) return;
    focusSeen.current = focus.n;
    const st = stateRef.current;
    if (st?.built) st.frameIds(focus.ids);
    else pendingFocus.current = focus.ids;
  }, [props.focusRequest]);

  const frameKey = props.frame ? JSON.stringify(props.frame) : '';
  // Selection: a thin accent box around each selected item.
  // Warnings: a red box round each item that is overloaded or runs into another.
  useEffect(() => {
    const st = stateRef.current;
    for (const h of warningBoxes.current) {
      h.removeFromParent();
      h.geometry.dispose();
      (h.material as THREE.Material).dispose();
    }
    warningBoxes.current = [];
    if (!st?.built) return;
    for (const id of warningIds ?? []) {
      const box = st.built.footprints.get(id);
      if (!box) continue;
      const helper = new THREE.Box3Helper(box.clone().expandByScalar(0.06), new THREE.Color('#ff3b30'));
      (helper.material as THREE.LineBasicMaterial).depthTest = false;
      helper.renderOrder = 9;
      st.built.scene.add(helper);
      helper.updateMatrixWorld(true);
      warningBoxes.current.push(helper);
    }
    st.request();
  }, [warningIds, planScene, ceiling, paper, hiddenIds]);
  // Seated, the view is the guest's: the red warning boxes stay in the overview.
  const seatedNow = seatState.mode === 'seated';
  useEffect(() => {
    for (const h of warningBoxes.current) h.visible = !seatedNow;
    stateRef.current?.request();
  }, [seatedNow, warningIds, planScene]);

  useEffect(() => {
    const st = stateRef.current;
    if (!st?.built) return;
    for (const h of st.selection) {
      h.removeFromParent();
      h.geometry.dispose();
      (h.material as THREE.Material).dispose();
    }
    st.selection = [];
    const accent = getComputedStyle(wrapRef.current ?? document.documentElement).getPropertyValue('--gp-accent').trim() || '#0a84ff';
    for (const id of selectedIds) {
      const run = st.built.cables.get(id);
      if (run) {
        // A selected cable glows blue (selected) through whatever is in front.
        const glow = cableStroke(run.userData.path as THREE.Vector3[], '#0a84ff', 6, { overlay: true, opacity: 0.6 });
        if (glow) {
          glow.renderOrder = 10;
          st.built.scene.add(glow);
          glow.updateMatrixWorld(true);
          st.selection.push(glow);
        }
        continue;
      }
      const box = editRef.current?.boxOf(id) ?? st.built.footprints.get(id);
      if (!box) continue;
      const helper = new THREE.Box3Helper(box.clone().expandByScalar(0.03), new THREE.Color(accent));
      (helper.material as THREE.LineBasicMaterial).depthTest = false;
      helper.renderOrder = 10;
      st.built.scene.add(helper);
      helper.updateMatrixWorld(true);
      st.selection.push(helper);
    }
    editRef.current?.refresh();
    st.request();
  }, [selectedIds, planScene, ceiling, paper, hiddenIds, editing, previewTick, props.elevations, frameKey]);

  // Hand-set heights arrive after the plan; stand the items at them.
  useEffect(() => {
    lifts.current = liftsFrom(props.elevations);
    editRef.current?.setLifts(lifts.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.elevations, stacked]);

  // The rail's Power run / Signal run tools draw here when 3D is showing.
  const cableTool = props.cableTool ?? null;
  useEffect(() => {
    if (!cableTool || !canEdit) return;
    if (!editOn) {
      setEditOn(true);
      return;
    }
    editRef.current?.startCable(cableTool);
  }, [cableTool, canEdit, editOn]);
  useEffect(() => {
    if (!cableTool && cableKind) editRef.current?.cancelCable();
    // Only when the rail tool goes off, not when a run starts from the bar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cableTool]);

  useEffect(() => {
    try {
      localStorage.setItem(EDIT_KEY, editOn ? '1' : '0');
    } catch {
      // Private storage off: the mode just does not stick.
    }
    editRef.current?.refresh();
  }, [editOn]);

  // The height field shows the first selected item's height.
  const selectionKey = selectedIds.join(',');
  const currentHeight = useMemo(() => {
    const id = selectedIds[0];
    if (id == null || !editing) return null;
    const lifted = props.elevations?.get(id);
    if (lifted != null) return lifted;
    return Math.max(0, (editRef.current?.baseOf(id) ?? 0) / M - floorBaseOf(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey, editing, props.elevations, planScene]);
  useEffect(() => {
    setHeightDraft(currentHeight == null ? '' : currentHeight > 0.5 ? formatLength(currentHeight, units) : '0');
  }, [currentHeight, units]);

  const commitHeight = () => {
    if (!selectedIds.length || !props.onLift) return;
    const text = heightDraft.trim();
    const parsed = text === '' || text === '0' ? 0 : parseLength(text, units);
    if (parsed == null || parsed < 0) {
      setHeightDraft(currentHeight == null ? '' : formatLength(currentHeight, units));
      return;
    }
    if (currentHeight != null && Math.abs(parsed - currentHeight) < 0.5) return;
    for (const id of selectedIds) lifts.current.set(id, parsed);
    void props.onLift(selectedIds, parsed);
  };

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
      className={`plan-3d${seatState.mode === 'seated' || walkState.active ? ' is-seated' : seatState.mode === 'pick' ? ' is-picking' : ''}${seatState.measuring ? ' is-measuring' : ''}${seatState.presenting ? ' is-presenting' : ''}`}
      ref={wrapRef}
      role="application"
      aria-label="3D view of the plan"
    >
      {pulse && (
        <span
          key={pulse.n}
          className="plan-focus-pulse"
          aria-hidden
          style={{ left: pulse.x, top: pulse.y, width: pulse.d, height: pulse.d }}
        />
      )}
      <canvas
        ref={canvasRef}
        tabIndex={0}
        aria-label={`3D view. Two-finger scroll pans, pinch zooms, Shift or Option scroll turns. Arrow keys pan, Shift+arrows turn, plus and minus zoom, 0 fits.${canEdit ? ' E turns editing on or off.' : ''}`}
        onPointerDown={(e) => {
          (e.target as HTMLCanvasElement).focus({ preventScroll: true });
          down.current = { x: e.clientX, y: e.clientY };
        }}
        onKeyDown={(e) => {
          if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
          // E belongs to Edit here, not to the plan's Ellipse tool.
          if (e.key.toLowerCase() === 'e' && canEdit) {
            e.preventDefault();
            e.stopPropagation();
            setEditOn((on) => !on);
          }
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
          if (e.shiftKey || toggleKey(e)) {
            onSelect(selectedIds.includes(id) ? selectedIds.filter((s) => s !== id) : [...selectedIds, id]);
          } else onSelect([id]);
        }}
        onDoubleClick={() => stateRef.current?.fit()}
        onDragOver={(e) => {
          const types = e.dataTransfer.types;
          const ok =
            (!!props.onDropGear && types.includes('application/x-groundplan-gear')) ||
            (!!props.onDropItem && types.includes('application/x-groundplan-item'));
          if (!ok || !props.editable) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          const st = stateRef.current;
          if (!st || !dragging) return;
          const rect = (e.target as HTMLCanvasElement).getBoundingClientRect();
          const ray = new THREE.Raycaster();
          ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), st.camera);
          const at = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
          if (at) {
            const p = snapPlanPoint({ x: planX(at.x), y: planY(at.z) }, props.snapStep ?? UNITS_PER_INCH, units, { shift: e.shiftKey, alt: e.altKey });
            at.set(p.x * M, 0, worldZ(p.y));
          }
          dropGhost(dragging, at);
        }}
        onDragLeave={() => dropGhost(null, null)}
        onDrop={(e) => {
          dropGhost(null, null);
          const st = stateRef.current;
          const id = e.dataTransfer.getData('application/x-groundplan-item');
          const description = e.dataTransfer.getData('application/x-groundplan-gear');
          if (!st || !props.editable || ((!id || !props.onDropItem) && (!description || !props.onDropGear))) return;
          e.preventDefault();
          // Where the pointer meets the floor.
          const rect = (e.target as HTMLCanvasElement).getBoundingClientRect();
          const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
          const ray = new THREE.Raycaster();
          ray.setFromCamera(ndc, st.camera);
          const at = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
          if (!at) return;
          const p = snapPlanPoint({ x: planX(at.x), y: planY(at.z) }, props.snapStep ?? UNITS_PER_INCH, units, { shift: e.shiftKey, alt: e.altKey });
          if (description && props.onDropGear) props.onDropGear(description, p.x, p.y);
          else if (id && props.onDropItem) props.onDropItem(id, p.x, p.y);
        }}
      />
      {failed ? (
        <div className="plan-3d-note" role="alert">
          3D needs WebGL, which is not available here ({failed}).
        </div>
      ) : null}
      {glLost && !failed ? (
        <div className="plan-3d-note" role="status">
          Graphics reset. Redrawing…
        </div>
      ) : null}
      {canEdit && !failed ? (
        <div className={`plan-3d-hud plan-3d-edit${editing ? ' is-on' : ''}`} role="toolbar" aria-label="Edit in 3D">
          <button
            type="button"
            className={editing ? 'active' : ''}
            aria-pressed={editing}
            title={editing ? 'Stop editing: clicks only select (E)' : 'Edit in 3D: click an item, then drag it to move, turn it with the ring, lift it with the arrow (E)'}
            onClick={() => setEditOn((on) => !on)}
          >
            Edit
          </button>
          {cableKind ? (
            <>
              <span className="plan-3d-sep" aria-hidden="true" />
              <Select
                className="plan-3d-arrange"
                aria-label="Cable type"
                title="What this run carries"
                value={cableKind}
                onChange={(e) => editRef.current?.startCable(e.target.value as CableKind)}
              >
                {CABLE_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </Select>
              <span className="plan-3d-readout" aria-live="polite" title="Shift keeps 45° steps · Alt places exactly · Backspace takes back a point">
                {readout?.text ?? ''}
              </span>
              <button type="button" className="plan-3d-primary" onClick={() => editRef.current?.finishCable()}>
                Place run
              </button>
              <button type="button" onClick={() => editRef.current?.cancelCable()}>
                Cancel
              </button>
            </>
          ) : readout ? (
            <span className="plan-3d-readout" aria-live="polite">
              {readout.elevation != null ? `Height ${readout.elevation > 0.5 ? formatLength(readout.elevation, units) : '0 (floor)'}` : readout.text}
            </span>
          ) : editing && !selectedIds.length ? (
            <>
              <span className="plan-3d-hint">Click an item, then drag it</span>
              {props.onCable && (
                <>
                  <span className="plan-3d-sep" aria-hidden="true" />
                  <Select
                    className="plan-3d-arrange"
                    aria-label="Draw a cable run"
                    title="Draw a cable run: click points on the floor, gear or truss, then press Enter"
                    value=""
                    onChange={(e) => {
                      const kind = e.target.value as CableKind | '';
                      if (kind) editRef.current?.startCable(kind);
                    }}
                  >
                    <option value="">Cable run</option>
                    {CABLE_KINDS.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.label}
                      </option>
                    ))}
                  </Select>
                </>
              )}
            </>
          ) : editing ? (
            <>
              <span className="plan-3d-sep" aria-hidden="true" />
              <button type="button" title="Turn 15° left · Shift-click for 90° · [ turns 90°" aria-label="Turn selection left" onClick={(e) => void props.onRotate?.(e.shiftKey ? -90 : -15)}>
                ↺ 15°
              </button>
              <button type="button" title="Turn 15° right · Shift-click for 90° · ] turns 90°" aria-label="Turn selection right" onClick={(e) => void props.onRotate?.(e.shiftKey ? 90 : 15)}>
                ↻ 15°
              </button>
              <span className="plan-3d-sep" aria-hidden="true" />
              <label className="plan-3d-height" title="Height of the underside above the floor. Empty or 0 puts it on the floor.">
                <span>Height</span>
                <input
                  value={heightDraft}
                  aria-label="Height above floor"
                  onChange={(e) => setHeightDraft(e.target.value)}
                  onBlur={commitHeight}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      commitHeight();
                      (e.target as HTMLInputElement).blur();
                    } else if (e.key === 'Escape') {
                      setHeightDraft(currentHeight == null ? '' : formatLength(currentHeight, units));
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                />
              </label>
              <span className="plan-3d-sep" aria-hidden="true" />
              {selectedIds.length > 1 && props.onArrange && (
                <Select
                  className="plan-3d-arrange"
                  aria-label="Arrange the selection"
                  title="Line up or space out the selection along the plan's axes"
                  value=""
                  onChange={(e) => {
                    const mode = e.target.value as Parameters<NonNullable<Props['onArrange']>>[0] | '';
                    if (mode) props.onArrange?.(mode);
                  }}
                >
                  <option value="">Arrange</option>
                  <option value="align-middle">Line up in a row</option>
                  <option value="align-center">Line up in a column</option>
                  <option value="distribute-horizontal">Space evenly in a row</option>
                  <option value="distribute-vertical">Space evenly in a column</option>
                </Select>
              )}
              {selectedIds.some((id) => props.aims?.has(id)) && (
                <button type="button" title="Point the selected lights back the default way" onClick={() => void props.onAim?.(selectedIds, null)}>
                  Clear aim
                </button>
              )}
              <button type="button" title="Duplicate (⌘D / Ctrl+D)" onClick={() => props.onDuplicate?.()}>
                Duplicate
              </button>
              <button type="button" className="plan-3d-delete" title="Delete (Delete key)" aria-label="Delete selection" onClick={() => props.onDelete?.()}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M2.5 4h11M6.5 4V2.5h3V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v4.5M9.2 6.5v4.5" />
                </svg>
              </button>
            </>
          ) : null}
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
        {stacked ? (
          <>
            <span className="plan-3d-sep" aria-hidden="true" />
            <span>Floors</span>
            <button
              type="button"
              role="radio"
              aria-checked={!floorCut}
              className={!floorCut ? 'active' : ''}
              title="Show every floor"
              onClick={() => setFloorCut(false)}
            >
              All
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={floorCut}
              className={floorCut ? 'active' : ''}
              title="Hide the floors above the one you are editing"
              onClick={() => setFloorCut(true)}
            >
              Up to {props.floors?.floors.find((f) => f.id === props.floors?.active)?.name ?? 'this floor'}
            </button>
          </>
        ) : null}
        <span className="plan-3d-sep" aria-hidden="true" />
        <button
          type="button"
          className={walkState.active ? 'active' : ''}
          aria-pressed={walkState.active}
          title={walkState.active ? 'Stop walking (Esc)' : 'Walk through the plan at standing height, up the stairs and in elevators'}
          onClick={() => {
            const st = stateRef.current;
            if (!st) return;
            if (st.walk.active) {
              st.walk.exitRequest?.();
              return;
            }
            st.seat.exit();
            setFloorCut(false);
            st.walk.enter(props.floors?.active ?? null);
          }}
        >
          Walk
        </button>
      </div>
      {walkState.active ? (
        <div className="plan-3d-walk" role="status" aria-live="polite">
          <strong>{walkState.floorName || 'Walking'}</strong>
          <span>{walkState.riding ? 'Riding the elevator…' : walkState.hint}</span>
          {walkState.elevator ? (
            <div className="plan-3d-walk-stops" role="group" aria-label="Elevator">
              {[...walkState.elevator].reverse().map((stop) => (
                <button
                  key={stop.id}
                  type="button"
                  className={stop.here ? 'active' : ''}
                  disabled={walkState.riding || stop.here}
                  onClick={() => stateRef.current?.walk.rideTo(stop.id)}
                >
                  {stop.name}
                </button>
              ))}
            </div>
          ) : null}
          <button type="button" onClick={() => stateRef.current?.walk.exitRequest?.()}>
            Stop
          </button>
        </div>
      ) : null}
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
    if (w.mesh.userData.header ?? base > 0) {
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
