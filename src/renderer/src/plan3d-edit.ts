/**
 * Edit mode for the 3D view.
 *
 * With Edit on, selected items in the 3D view can be picked up and moved
 * across the floor (click to select, then drag; a drag that starts on an
 * unselected item turns the camera, so orbiting never moves gear), turned with a ring on the floor around the selection, and raised or
 * lowered with an arrow above it. Nothing here writes to the plan itself: a
 * drag only moves the drawn models while the pointer is down, and the release
 * hands one move, turn or height to the app, which makes the same undoable
 * edit the 2D plan makes. The new plan then rebuilds the 3D room.
 *
 * Selecting works the same with Edit on or off: Alt (Option) clicking the
 * same spot again picks the next item down in a stack (a monitor on a road
 * case, a chair on a riser); Command (Mac) or Control (Windows) dragging on
 * the floor draws a box that selects everything whose footprint centre is
 * inside it (Shift adds to the selection); a right-click, a two-finger click
 * on a trackpad, or Control-click on a Mac opens the plan's right-click menu
 * for what is under the pointer, with "Select item here" for stacks.
 *
 * Snapping is the 2D plan's: drape locks joint to joint first, then edges and
 * centres catch on other items and walls, then the grid. Alt (Option) drags
 * free of the grid; Command (Mac) or Control (Windows) drags past other items
 * without catching on them, as on the plan.
 */

import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import type { Scene } from '../../format/scene.js';
import type { UnitSystem } from '../../format/units.js';
import { collectJointItems, connectedRun, drapePivot, snapDrapeJoints, snapSwing, type JointItem } from './item-joints.js';
import { applySnap, collectSnapSegments, editSnapStep, snapScalar, type Bounds, type SnapFeatures, type SnapGuides } from './snap.js';
import { formatLength, parseLength } from '../../format/units.js';
import { cableSpec, type CableKind } from '../../format/cable.js';
import type { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { cableGeometry, cableRadius, cableStroke, pathLength, routeCable, segmentCrossesRect, snapDirection, stockFor } from './cable3d.js';

/** One drawn copy of an item: an instance of a shared model, or a mesh of its own. */
interface Drawn {
  mesh: THREE.InstancedMesh | THREE.Mesh;
  /** Instance index; -1 for a mesh of its own. */
  index: number;
  base: THREE.Matrix4;
}

/** What the edit layer needs from the built 3D room. */
/** Something a light can hang on: a truss (along its length) or a light tree (at its middle). Plan units. */
export interface Hanger {
  kind: 'truss' | 'tree';
  x: number;
  y: number;
  /** Unit direction of the long axis. */
  ux: number;
  uy: number;
  /** Half the length along that axis (0 for a tree). */
  half: number;
  /** World height of the bar the light hangs from or sits on (metres). */
  bar: number;
  /** Truss lights hang under the bar; tree lights sit on it. */
  under: boolean;
}

export interface EditableBuilt {
  scene: THREE.Scene;
  pick: THREE.Object3D[];
  footprints: Map<number, THREE.Box3>;
  hangers?: Hanger[];
  /** Ids of lighting fixtures, which hang on truss and trees. */
  fixtures?: Set<number>;
  /** Item names, for warnings. */
  names?: Map<number, string>;
  /** Items a drag may cross without a warning (drape, doors). */
  noClash?: Set<number>;
  /** Space kept clear in front of and behind each door (plan units, rotated rects). */
  exits?: Array<{ id: number; x: number; y: number; facing: number; w: number; d: number }>;
  /** Placed cable runs, which a new run passes over rather than plugging into. */
  cables?: Map<number, THREE.Object3D>;
}

/** Whether a plan-axis box overlaps a rotated rect (separating axes). */
function boxHitsRect(
  b: { x0: number; y0: number; x1: number; y1: number },
  r: { x: number; y: number; facing: number; w: number; d: number },
): boolean {
  const c = Math.cos(r.facing);
  const s = Math.sin(r.facing);
  const rc = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => [r.x + ((i! * r.d) / 2) * c - ((j! * r.w) / 2) * s, r.y + ((i! * r.d) / 2) * s + ((j! * r.w) / 2) * c] as const);
  const bc = [
    [b.x0, b.y0],
    [b.x1, b.y0],
    [b.x1, b.y1],
    [b.x0, b.y1],
  ] as const;
  for (const [ax, ay] of [
    [1, 0],
    [0, 1],
    [c, s],
    [-s, c],
  ] as const) {
    const p = (pts: ReadonlyArray<readonly [number, number]>) => pts.map(([x, y]) => x * ax + y * ay);
    const a = p(bc);
    const q = p(rc);
    if (Math.max(...a) < Math.min(...q) || Math.max(...q) < Math.min(...a)) return false;
  }
  return true;
}

/** How far off a truss or tree a dragged light is still caught (plan units). */
const HANG_REACH = 24 * 10;

/** The nearest truss or tree that catches a light centred at (x, y), and where it lands. */
export function hangAt(hangers: readonly Hanger[], x: number, y: number): { hanger: Hanger; x: number; y: number } | null {
  let best: { hanger: Hanger; x: number; y: number; d: number } | null = null;
  for (const h of hangers) {
    const rx = x - h.x;
    const ry = y - h.y;
    const along = rx * h.ux + ry * h.uy;
    const perp = -rx * h.uy + ry * h.ux;
    if (h.kind === 'truss' && Math.abs(along) > h.half + 60) continue;
    const d = h.kind === 'tree' ? Math.hypot(rx, ry) : Math.abs(perp);
    if (d > HANG_REACH) continue;
    const t = Math.max(-h.half, Math.min(h.half, along));
    if (!best || d < best.d) best = { hanger: h, x: h.x + h.ux * t, y: h.y + h.uy * t, d };
  }
  return best && { hanger: best.hanger, x: best.x, y: best.y };
}

export interface EditHost {
  canvas: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  renderer: THREE.WebGLRenderer;
  request: () => void;
  built: () => EditableBuilt | null;
  /** Another mode (seat view) has the pointer. */
  busy?: () => boolean;
  /** Height of the floor being edited, metres (multi-floor plans); the ground floor is 0. */
  floorLevel?: () => number;
}

export interface EditActions {
  enabled: () => boolean;
  selection: () => number[];
  /** Items that travel with the selection on a move or turn (chairs round a table). */
  follow?: () => number[];
  select: (ids: number[]) => void;
  /** Move the selection by a plan-unit delta. */
  move: (dx: number, dy: number) => Promise<unknown>;
  /** Place a copy of the selection (and its chairs) a plan-unit delta away. */
  copy?: (dx: number, dy: number) => Promise<unknown>;
  /** Point lights at a plan point and height (plan units). */
  aim?: (ids: number[], target: { x: number; y: number; z: number }) => Promise<unknown>;
  /** Draw a cable run through these plan points (z above the floor, all plan units). */
  cable?: (kind: CableKind, points: Array<{ x: number; y: number; z: number }>, ends: { from?: string; to?: string }) => Promise<unknown>;
  /**
   * Seats whose view of the screens (or stage) gets worse if these items move
   * by this much (world metres), with the main reason. Null when there is
   * nothing to rate.
   */
  sightlines?: (ids: number[], move: { dx: number; dz: number; dy?: number }) => { seats: number[]; blocker?: string } | null;
  /** The cable tool turned on (with its kind) or off. */
  cableMode?: (kind: CableKind | null) => void;
  /** Where a light points now (plan units), if it has been aimed. */
  aimOf?: (id: number) => { x: number; y: number; z: number } | null;
  /** Turn the selection (plan degrees, +x towards +y); a pivot turns one drape section about its joint. */
  rotate: (degrees: number, pivot?: { x: number; y: number }) => Promise<unknown>;
  /** The one selected item's own frame (plan units, angle of its width axis in degrees), for size handles. */
  frame?: () => { id: number; x: number; y: number; width: number; height: number; angle: number } | null;
  /** Set one item's own width and depth (plan units), like the plan's resize handles. */
  resize?: (id: number, width: number, height: number) => Promise<unknown>;
  /** Set the selection's height above floor in plan units; null clears it. */
  lift: (ids: number[], elevation: number | null) => Promise<unknown>;
  snap: () => { step: number; units: UnitSystem; objectSnap: boolean };
  /** Live readout while dragging (null when the drag ends). */
  readout: (r: { text?: string; elevation?: number } | null) => void;
  /** Plan units to world metres. */
  M: number;
  /** Right-click (or Control-click on a Mac) over the view. */
  contextMenu?: (info: {
    clientX: number;
    clientY: number;
    planX: number;
    planY: number;
    nodeId: number | null;
    stack: Array<{ id: number; name: string }>;
  }) => void;
}

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

/** Command on a Mac, Control elsewhere: add to or take from the selection. */
export function toggleKey(e: { metaKey: boolean; ctrlKey: boolean }): boolean {
  return IS_MAC ? e.metaKey : e.ctrlKey;
}

/** Every item under a ray, nearest first, once each. */
export function stackAt(ray: THREE.Raycaster, pick: THREE.Object3D[]): Array<{ id: number; point: THREE.Vector3 }> {
  const out: Array<{ id: number; point: THREE.Vector3 }> = [];
  const seen = new Set<number>();
  for (const hit of ray.intersectObjects(pick, false)) {
    const ids = hit.object.userData.ids as number[] | undefined;
    const id = ids ? ids[hit.instanceId ?? 0] : undefined;
    if (id == null || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, point: hit.point });
  }
  return out;
}

type Drag =
  | {
      kind: 'move';
      ids: number[];
      plane: THREE.Plane;
      start: THREE.Vector3;
      /** The selection plus what follows it, for the live preview. */
      shown: number[];
      targets: Map<number, Bounds>;
      dx: number;
      dy: number;
      moved: boolean;
      client: { x: number; y: number };
      hit: number;
      toggle: boolean;
      wasSelected: boolean;
      /** The whole drape run, picked up once the drag really starts. */
      run: number[];
      /** Option/Alt-drag: place a copy and leave the original. */
      copy?: boolean;
      /** A distance typed while dragging ("4'6"), and the direction the pointer gave it. */
      typed?: string;
      aim?: { dx: number; dy: number };
      /** Option/Alt-click without a drag still steps through a stack. */
      cycle?: () => void;
    }
  | {
      kind: 'turn';
      ids: number[];
      plane: THREE.Plane;
      pivot: THREE.Vector3;
      startAngle: number;
      degrees: number;
      moved: boolean;
      /** A drape section joined at one end swings about that joint (plan units). */
      joint?: { pivot: { x: number; y: number }; free: { x: number; y: number } | null };
    }
  | { kind: 'lift'; ids: number[]; plane: THREE.Plane; startY: number; base: number; elevation: number; moved: boolean }
  | {
      kind: 'size';
      id: number;
      plane: THREE.Plane;
      centre: THREE.Vector3;
      axis: THREE.Vector3;
      which: 'w' | 'h';
      sign: number;
      width: number;
      height: number;
      start: { width: number; height: number };
      angle: number;
      /** Pointer distance from the edge at press (metres), so the side doesn't jump. */
      grab: number;
      moved: boolean;
    }
  | { kind: 'aim'; id: number; from: THREE.Vector3; target: THREE.Vector3; moved: boolean }
  | { kind: 'box'; x0: number; y0: number; x1: number; y1: number; add: boolean; moved: boolean }
  | { kind: 'menu'; client: { x: number; y: number } };

export interface PlanEdit {
  /** Call after the room is rebuilt: indexes the new models and clears any preview. */
  rebuilt: (planScene: Scene) => void;
  /** Stand items at their hand-set heights (plan units); others go back to where the room put them. */
  setLifts: (lifts: ReadonlyMap<number, number>) => void;
  /** Call when the selection or Edit mode changes. */
  refresh: () => void;
  /** Where each item stands now (world metres), for the height field. */
  baseOf: (id: number) => number;
  /** Selection boxes after any preview transform. */
  boxOf: (id: number) => THREE.Box3 | null;
  /** Start drawing a cable run: click points on the floor, gear or truss; Enter or double-click finishes. */
  startCable: (kind: CableKind) => void;
  /** Place the run drawn so far (two points or more). */
  finishCable: () => void;
  /** Stop drawing without placing anything. */
  cancelCable: () => void;
  detach: () => void;
}

const TURN_SNAP_DEG = 15;
/** Camera pointing within about 20° of straight down: no lift arrow. */
const STEEP_VIEW = 0.94;
const HANDLE_COLOR = '#0a84ff';

export function attachPlanEdit(host: EditHost, actions: EditActions, wrap: HTMLElement): PlanEdit {
  const { canvas, camera, controls } = host;
  const M = actions.M;
  // Plan y runs the other way to world z (see gear3d/frame.ts).
  const wz = (y: number): number => -y * M;
  const py = (z: number): number => -z / M;
  let drawn = new Map<number, Drawn[]>();
  let bounds = new Map<number, Bounds>();
  let features: SnapFeatures = { segments: [] };
  let joints = new Map<number, JointItem>();
  let builtRef: EditableBuilt | null = null;
  /** Each item's underside as the room built it, before any hand-set height. */
  let origin = new Map<number, number>();
  let drag: Drag | null = null;
  /** The preview transform applied to the dragged ids. */
  let preview: { ids: number[]; matrix: THREE.Matrix4 } | null = null;
  let space = false;

  // Handles: a ring on the floor to turn, an arrow above to lift.
  const handles = new THREE.Group();
  handles.name = 'edit-handles';
  handles.renderOrder = 30;
  const handleMat = new THREE.MeshBasicMaterial({ color: HANDLE_COLOR, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false });
  const handleHot = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 1, depthTest: false, depthWrite: false });
  const ringGeo = new THREE.TorusGeometry(1, 0.018, 8, 96);
  ringGeo.rotateX(Math.PI / 2);
  // A wider invisible band makes the ring easy to catch.
  const ringHitGeo = new THREE.TorusGeometry(1, 0.07, 6, 48);
  ringHitGeo.rotateX(Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, handleMat);
  const ringHit = new THREE.Mesh(ringHitGeo, new THREE.MeshBasicMaterial({ visible: false }));
  ringHit.userData.handle = 'turn';
  const knobGeo = new THREE.SphereGeometry(0.07, 16, 12);
  const knob = new THREE.Mesh(knobGeo, handleMat);
  knob.userData.handle = 'turn';
  const turn = new THREE.Group();
  turn.add(ring, ringHit, knob);
  const shaftGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.5, 10);
  shaftGeo.translate(0, 0.25, 0);
  const headGeo = new THREE.ConeGeometry(0.08, 0.18, 18);
  headGeo.translate(0, 0.59, 0);
  const tailGeo = new THREE.ConeGeometry(0.08, 0.18, 18);
  tailGeo.rotateX(Math.PI);
  tailGeo.translate(0, -0.09, 0);
  // The catch area stops at the tail so it never covers the item below.
  const liftHitGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.86, 8);
  liftHitGeo.translate(0, 0.25, 0);
  const lift = new THREE.Group();
  const shaft = new THREE.Mesh(shaftGeo, handleMat);
  const head = new THREE.Mesh(headGeo, handleMat);
  const tail = new THREE.Mesh(tailGeo, handleMat);
  const liftHit = new THREE.Mesh(liftHitGeo, new THREE.MeshBasicMaterial({ visible: false }));
  liftHit.userData.handle = 'lift';
  lift.add(shaft, head, tail, liftHit);
  // Size handles: a small square at the middle of each side, on the item's own axes.
  const sizeGeo = new THREE.BoxGeometry(0.13, 0.03, 0.13);
  // Flat, so from a raised camera it never reaches over the item itself.
  const sizeHitGeo = new THREE.BoxGeometry(0.22, 0.04, 0.22);
  const sizeGroup = new THREE.Group();
  const sizeKnobs: THREE.Mesh[] = [];
  const sizeHits: THREE.Mesh[] = [];
  for (const [which, sign] of [['w', 1], ['w', -1], ['h', 1], ['h', -1]] as const) {
    const knobMesh = new THREE.Mesh(sizeGeo, handleMat);
    knobMesh.renderOrder = 30;
    const hitMesh = new THREE.Mesh(sizeHitGeo, new THREE.MeshBasicMaterial({ visible: false }));
    hitMesh.userData.handle = 'size';
    hitMesh.userData.side = { which, sign };
    knobMesh.userData.side = { which, sign };
    sizeKnobs.push(knobMesh);
    sizeHits.push(hitMesh);
    sizeGroup.add(knobMesh, hitMesh);
  }
  // Aim: a target on the floor or stage for one selected light, tied to it by a line.
  const aimGeo = new THREE.TorusGeometry(0.16, 0.025, 8, 40);
  aimGeo.rotateX(Math.PI / 2);
  const aimDotGeo = new THREE.SphereGeometry(0.05, 12, 8);
  const aimHitGeo = new THREE.SphereGeometry(0.26, 10, 8);
  const aimRing = new THREE.Mesh(aimGeo, handleMat);
  const aimDot = new THREE.Mesh(aimDotGeo, handleMat);
  const aimHit = new THREE.Mesh(aimHitGeo, new THREE.MeshBasicMaterial({ visible: false }));
  aimHit.userData.handle = 'aim';
  const aimLineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const aimLineMat = new THREE.LineDashedMaterial({ color: HANDLE_COLOR, dashSize: 0.15, gapSize: 0.1, depthTest: false, transparent: true });
  const aimLine = new THREE.Line(aimLineGeo, aimLineMat);
  const aimGroup = new THREE.Group();
  aimGroup.add(aimRing, aimDot, aimHit);
  for (const m of [aimRing, aimDot, aimLine]) m.renderOrder = 30;
  handles.add(turn, lift, sizeGroup, aimGroup, aimLine);
  for (const m of [ring, knob, shaft, head, tail]) m.renderOrder = 30;
  const handleHits = [...sizeHits, ringHit, knob, liftHit, aimHit];

  const ndcOf = (e: { clientX: number; clientY: number }): THREE.Vector2 => {
    const r = canvas.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  const rayOf = (e: { clientX: number; clientY: number }): THREE.Raycaster => {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndcOf(e), camera);
    return ray;
  };

  const idAt = (ray: THREE.Raycaster): { id: number; point: THREE.Vector3 } | null => {
    const built = host.built();
    if (!built) return null;
    return stackAt(ray, built.pick)[0] ?? null;
  };

  // A box being dragged out on the floor, drawn as a plain DOM rectangle.
  const band = document.createElement('div');
  band.className = 'plan-3d-band';
  band.hidden = true;
  wrap.appendChild(band);
  const drawBand = (d: { x0: number; y0: number; x1: number; y1: number } | null) => {
    band.hidden = !d;
    if (!d) return;
    const r = wrap.getBoundingClientRect();
    band.style.left = `${Math.min(d.x0, d.x1) - r.left}px`;
    band.style.top = `${Math.min(d.y0, d.y1) - r.top}px`;
    band.style.width = `${Math.abs(d.x1 - d.x0)}px`;
    band.style.height = `${Math.abs(d.y1 - d.y0)}px`;
  };

  // Smart guides on the floor while a drag snaps: blue lines where edges or
  // centres line up, and live distances to the nearest neighbours.
  const guideMat = new THREE.LineBasicMaterial({ color: '#0a84ff', transparent: true, opacity: 0.95, depthTest: false });
  const gapMat = new THREE.LineDashedMaterial({ color: '#0a84ff', dashSize: 0.12, gapSize: 0.08, depthTest: false });
  const guideGeo = new THREE.BufferGeometry();
  const gapGeo = new THREE.BufferGeometry();
  const guideLines = new THREE.LineSegments(guideGeo, guideMat);
  const gapLines = new THREE.LineSegments(gapGeo, gapMat);
  guideLines.renderOrder = 25;
  gapLines.renderOrder = 25;
  guideLines.frustumCulled = false;
  gapLines.frustumCulled = false;
  const labels = document.createElement('div');
  labels.className = 'plan-3d-guides';
  wrap.appendChild(labels);
  const clearGuides = () => {
    guideLines.visible = false;
    gapLines.visible = false;
    labels.replaceChildren();
  };
  clearGuides();
  const showGuides = (g: SnapGuides | null, y: number) => {
    const built = host.built();
    if (!g || !built) {
      clearGuides();
      return;
    }
    for (const o of [guideLines, gapLines]) if (o.parent !== built.scene) built.scene.add(o);
    const lift = y + 0.01;
    const line: number[] = [];
    for (const l of g.lines ?? []) {
      if (l.axis === 'x') line.push(l.at * M, lift, wz(l.from), l.at * M, lift, wz(l.to));
      else line.push(l.from * M, lift, wz(l.at), l.to * M, lift, wz(l.at));
    }
    for (const j of [...(g.joints ?? []), ...(g.points ?? [])]) {
      // A small cross marks a point that caught.
      const r = 0.12;
      line.push(j.x * M - r, lift, wz(j.y), j.x * M + r, lift, wz(j.y), j.x * M, lift, wz(j.y) - r, j.x * M, lift, wz(j.y) + r);
    }
    guideGeo.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
    guideLines.visible = line.length > 0;
    const gaps: number[] = [];
    const tags: Array<{ at: THREE.Vector3; text: string }> = [];
    const units = actions.snap().units;
    for (const gm of g.gaps ?? []) {
      if (!(gm.distance > 0.5)) continue;
      const a = gm.axis === 'x' ? new THREE.Vector3(gm.from * M, lift, wz(gm.across)) : new THREE.Vector3(gm.across * M, lift, wz(gm.from));
      const b = gm.axis === 'x' ? new THREE.Vector3(gm.to * M, lift, wz(gm.across)) : new THREE.Vector3(gm.across * M, lift, wz(gm.to));
      gaps.push(a.x, a.y, a.z, b.x, b.y, b.z);
      tags.push({ at: a.clone().add(b).multiplyScalar(0.5), text: formatLength(gm.distance, units) });
    }
    gapGeo.setAttribute('position', new THREE.Float32BufferAttribute(gaps, 3));
    gapLines.computeLineDistances();
    gapLines.visible = gaps.length > 0;
    const r = canvas.getBoundingClientRect();
    const w = wrap.getBoundingClientRect();
    labels.replaceChildren(
      ...tags.slice(0, 6).map((t) => {
        const v = t.at.clone().project(camera);
        const el = document.createElement('span');
        el.textContent = t.text;
        el.style.left = `${((v.x + 1) / 2) * r.width + r.left - w.left}px`;
        el.style.top = `${((1 - v.y) / 2) * r.height + r.top - w.top}px`;
        return el;
      }),
    );
  };

  // What the pointer is over: a faint box, so the item a click will take is
  // clear before you press (small chairs, crowded tables, a trackpad).
  const hoverMat = new THREE.LineBasicMaterial({ color: '#9aa0a6', transparent: true, opacity: 0.85, depthTest: false });
  const hoverBox = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color('#9aa0a6'));
  (hoverBox.material as THREE.Material).dispose();
  hoverBox.material = hoverMat;
  hoverBox.renderOrder = 9;
  hoverBox.visible = false;
  let hoverId: number | null = null;
  const setHover = (id: number | null) => {
    if (id === hoverId) return;
    hoverId = id;
    const built = host.built();
    if (!built) return;
    if (hoverBox.parent !== built.scene) built.scene.add(hoverBox);
    const box = id != null && !actions.selection().includes(id) ? boxOf(id) : null;
    hoverBox.visible = !!box;
    if (box) {
      hoverBox.box.copy(box).expandByScalar(0.02);
      hoverBox.updateMatrixWorld(true);
    }
    host.request();
  };

  /** The floor point under the pointer, in plan units. */
  const planAt = (ray: THREE.Raycaster): { x: number; y: number } => {
    const at = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(host.floorLevel?.() ?? 0)), new THREE.Vector3());
    return at ? { x: at.x / M, y: py(at.z) } : { x: 0, y: 0 };
  };

  const openMenu = (e: { clientX: number; clientY: number }) => {
    if (!actions.contextMenu) return;
    const built = host.built();
    const ray = rayOf(e);
    const stack = built ? stackAt(ray, built.pick) : [];
    const p = planAt(ray);
    actions.contextMenu({
      clientX: e.clientX,
      clientY: e.clientY,
      planX: p.x,
      planY: p.y,
      nodeId: stack[0]?.id ?? null,
      // Names come from the plan in the menu; it labels by the item's own name.
      stack: stack.map((h) => ({ id: h.id, name: '' })),
    });
  };

  /** Pixels per plan unit at a point, for snap reach that feels the same at any distance. */
  const viewScaleAt = (p: THREE.Vector3): number => {
    const d = Math.max(0.1, camera.position.distanceTo(p));
    const px = canvas.clientHeight / (2 * d * Math.tan((camera.fov * Math.PI) / 360));
    return px * M;
  };

  const unionBox = (ids: number[]): THREE.Box3 | null => {
    const built = host.built();
    if (!built) return null;
    const box = new THREE.Box3();
    for (const id of ids) {
      const b = built.footprints.get(id);
      if (b) box.union(b);
    }
    return box.isEmpty() ? null : box;
  };

  const applyMatrix = (ids: number[], m: THREE.Matrix4 | null) => {
    const touched = new Set<THREE.InstancedMesh>();
    const tmp = new THREE.Matrix4();
    for (const id of ids) {
      for (const d of drawn.get(id) ?? []) {
        tmp.copy(d.base);
        if (m) tmp.premultiply(m);
        if (d.index >= 0) {
          (d.mesh as THREE.InstancedMesh).setMatrixAt(d.index, tmp);
          touched.add(d.mesh as THREE.InstancedMesh);
        } else {
          d.mesh.matrix.copy(tmp);
          d.mesh.matrixWorld.copy(tmp);
        }
      }
    }
    for (const mesh of touched) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    host.renderer.shadowMap.needsUpdate = true;
  };

  const setPreview = (ids: number[], m: THREE.Matrix4 | null) => {
    if (preview) applyMatrix(preview.ids, null);
    preview = m ? { ids, matrix: m.clone() } : null;
    if (m) applyMatrix(ids, m);
    placeHandles();
    wrap.dispatchEvent(new CustomEvent('plan3d-preview'));
    host.request();
  };

  const boxOf = (id: number): THREE.Box3 | null => {
    const b = host.built()?.footprints.get(id);
    if (!b) return null;
    if (preview && preview.ids.includes(id)) return b.clone().applyMatrix4(preview.matrix);
    return b.clone();
  };

  /** The item's underside above the floor now, world metres. */
  // Red outlines on what a drag would run into.
  const clashMat = new THREE.LineBasicMaterial({ color: '#d93025', transparent: true, opacity: 0.95, depthTest: false });
  const clashGroup = new THREE.Group();
  clashGroup.renderOrder = 31;
  const clearClash = () => {
    for (const c of [...clashGroup.children]) {
      clashGroup.remove(c);
      (c as THREE.Box3Helper).geometry.dispose();
    }
    if (clashGroup.parent) clashGroup.parent.remove(clashGroup);
  };
  // Seats a move would cost their view: amber boxes, found a beat after the pointer stops.
  const sightMat = new THREE.LineBasicMaterial({ color: '#ff9f0a', transparent: true, opacity: 0.95, depthTest: false });
  const sightGroup = new THREE.Group();
  sightGroup.renderOrder = 31;
  let sight: { key: string; seats: number[]; blocker?: string } | null = null;
  let sightTimer = 0;
  /** Whether the move readout is showing something more urgent (a clash, a hang). */
  let moveNote = false;
  const clearSight = () => {
    window.clearTimeout(sightTimer);
    sight = null;
    for (const c of [...sightGroup.children]) {
      sightGroup.remove(c);
      (c as THREE.Box3Helper).geometry.dispose();
    }
    sightGroup.removeFromParent();
  };
  const sightText = (seats: number[], blocker?: string) =>
    `⚠ Blocks the view from ${seats.length === 1 ? '1 seat' : `${seats.length} seats`}${blocker ? ` · ${blocker}` : ''}`;
  const sightKey = (ids: number[], dx: number, dy: number, rise: number) => `${ids.join(',')}|${Math.round(dx)}|${Math.round(dy)}|${Math.round(rise * 100)}`;
  /** Rate the seats this move could affect, once the pointer rests for a moment. */
  const checkSight = (ids: number[], dx: number, dy: number, rise: number) => {
    if (!actions.sightlines) return;
    const key = sightKey(ids, dx, dy, rise);
    if (sight?.key === key) return;
    window.clearTimeout(sightTimer);
    sightTimer = window.setTimeout(() => {
      if (drag?.kind !== 'move' && drag?.kind !== 'lift') return;
      const r = actions.sightlines?.(ids, { dx: dx * M, dz: wz(dy), dy: rise });
      for (const c of [...sightGroup.children]) {
        sightGroup.remove(c);
        (c as THREE.Box3Helper).geometry.dispose();
      }
      sight = { key, seats: r?.seats ?? [], blocker: r?.blocker };
      const built = host.built();
      if (built && sight.seats.length) {
        for (const id of sight.seats) {
          const b = built.footprints.get(id);
          if (!b) continue;
          const h = new THREE.Box3Helper(b.clone().expandByScalar(0.02), new THREE.Color('#ff9f0a'));
          h.material = sightMat;
          h.renderOrder = 31;
          sightGroup.add(h);
        }
        built.scene.add(sightGroup);
        sightGroup.updateMatrixWorld(true);
      } else sightGroup.removeFromParent();
      if (drag.kind === 'lift') {
        const { units } = actions.snap();
        const h = drag.elevation > 0.5 ? formatLength(drag.elevation, units) : '0 (floor)';
        actions.readout(sight.seats.length ? { text: `Height ${h} · ${sightText(sight.seats, sight.blocker)}` } : { elevation: drag.elevation });
      } else if (!moveNote) actions.readout(sight.seats.length ? { text: sightText(sight.seats, sight.blocker) } : null);
      host.request();
    }, 140);
  };
  const clashBox = (b: THREE.Box3) => {
    const h = new THREE.Box3Helper(b, new THREE.Color('#d93025'));
    h.material = clashMat;
    h.renderOrder = 31;
    clashGroup.add(h);
  };
  /**
   * What the moved items would run into: other gear they overlap (at the same
   * height, so a light over a table is fine) and the clear space at doors.
   * Returns a short warning, or null when the spot is clear.
   */
  const checkClash = (shown: number[], dx: number, dy: number, rise: number): string | null => {
    clearClash();
    const built = host.built();
    if (!built) return null;
    const moving = new Set(shown);
    const moved: THREE.Box3[] = [];
    for (const id of shown) {
      if (built.noClash?.has(id)) continue;
      const b = built.footprints.get(id);
      if (b) moved.push(b.clone().translate(new THREE.Vector3(dx * M, rise, wz(dy))).expandByScalar(-0.03));
    }
    if (!moved.length) return null;
    const hits: Array<{ id: number; box: THREE.Box3 }> = [];
    for (const [id, b] of built.footprints) {
      if (moving.has(id) || built.noClash?.has(id)) continue;
      for (const m of moved) {
        const yOverlap = Math.min(m.max.y, b.max.y) - Math.max(m.min.y, b.min.y);
        if (yOverlap > 0.05 && m.min.x < b.max.x && m.max.x > b.min.x && m.min.z < b.max.z && m.max.z > b.min.z) {
          hits.push({ id, box: b });
          break;
        }
      }
    }
    let exit: number | null = null;
    for (const z of built.exits ?? []) {
      if (moving.has(z.id)) continue;
      if (moved.some((m) => m.min.y < 2 && boxHitsRect({ x0: m.min.x / M, y0: py(m.max.z), x1: m.max.x / M, y1: py(m.min.z) }, z))) {
        exit = z.id;
        break;
      }
    }
    if (!hits.length && exit == null) return null;
    for (const h of hits.slice(0, 8)) clashBox(h.box);
    for (const m of moved) clashBox(m);
    host.built()?.scene.add(clashGroup);
    const name = (id: number) => built.names?.get(id) || 'another item';
    if (exit != null) return `Blocks the exit at ${name(exit)}`;
    return hits.length === 1 ? `Overlaps ${name(hits[0]!.id)}` : `Overlaps ${hits.length} items`;
  };

  /** A typed distance moves the drag exactly that far, the way the pointer points (to the nearest 15°). */
  const applyTyped = (d: Extract<Drag, { kind: 'move' }>) => {
    const { units } = actions.snap();
    const length = d.typed ? parseLength(d.typed, units) : null;
    const aim = d.aim ?? { dx: 0, dy: 0 };
    if (length != null && length > 0 && Math.hypot(aim.dx, aim.dy) > 0.5) {
      const a = Math.round(Math.atan2(aim.dy, aim.dx) / (Math.PI / 12)) * (Math.PI / 12);
      d.dx = Math.round(Math.cos(a) * length * 10) / 10;
      d.dy = Math.round(Math.sin(a) * length * 10) / 10;
    }
    clearGuides();
    setPreview(d.shown, new THREE.Matrix4().makeTranslation(d.dx * M, 0, wz(d.dy)));
    const clash = checkClash(d.copy ? d.ids : d.shown, d.dx, d.dy, 0);
    actions.readout({ text: `${d.typed || '…'} · Enter to place${clash ? ` · ⚠ ${clash}` : ''}` });
  };

  /** Hang or unhang one dragged light: where it lands and how far it rises (metres). */
  const hangPreview = (
    dragIds: number[],
    dx: number,
    dy: number,
    off: boolean,
    ray?: THREE.Raycaster,
  ): { snap: { dx: number; dy: number } | null; rise: number; text: string } | null => {
    const built = host.built();
    if (dragIds.length !== 1 || !built?.hangers?.length || !built.fixtures?.has(dragIds[0]!)) return null;
    const id = dragIds[0]!;
    const box = built.footprints.get(id);
    if (!box) return null;
    const c = box.getCenter(new THREE.Vector3());
    const x0 = c.x / M;
    const y0 = py(c.z);
    const was = hangAt(built.hangers, x0, y0);
    // Pointing at the truss itself counts, not only the floor below it: from a
    // raised camera the floor under the pointer lies well past the truss.
    let now = off ? null : hangAt(built.hangers, x0 + dx, y0 + dy);
    if (!off && !now && ray) {
      let best = Infinity;
      for (const h of built.hangers) {
        const at = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -h.bar), new THREE.Vector3());
        if (!at) continue;
        const caught = hangAt([h], at.x / M, py(at.z));
        const d = at.distanceTo(ray.ray.origin);
        if (caught && d < best) {
          best = d;
          now = caught;
        }
      }
    }
    const tall = box.max.y - box.min.y;
    if (now) {
      const target = now.hanger.under ? now.hanger.bar - tall : now.hanger.bar;
      return {
        snap: { dx: now.x - x0, dy: now.y - y0 },
        rise: target - box.min.y,
        text: now.hanger.kind === 'tree' ? 'On the light tree' : 'Hangs on the truss',
      };
    }
    if (was && box.min.y > 0.3) return { snap: null, rise: -box.min.y, text: was.hanger.kind === 'tree' ? 'Off the tree · stands on the floor' : 'Off the truss · stands on the floor' };
    return null;
  };

  const baseOf = (id: number): number => Math.max(0, host.built()?.footprints.get(id)?.min.y ?? 0);

  /** Turn about a world pivot by plan degrees (plan +x towards +y is a world yaw of +degrees). */
  const turnMatrix = (pivot: THREE.Vector3, degrees: number): THREE.Matrix4 => {
    const a = (degrees * Math.PI) / 180;
    return new THREE.Matrix4()
      .makeTranslation(pivot.x, 0, pivot.z)
      .multiply(new THREE.Matrix4().makeRotationY(a))
      .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, 0, -pivot.z));
  };

  /** A light's aim point in the world: its saved aim, or the floor 2 m out from under it toward the room's middle. */
  const aimWorld = (id: number, from: THREE.Vector3): THREE.Vector3 => {
    const a = actions.aimOf?.(id);
    if (a) return new THREE.Vector3(a.x * M, a.z * M, wz(a.y));
    const built = host.built();
    const mid = new THREE.Vector3();
    if (built) {
      const all = new THREE.Box3();
      for (const b of built.footprints.values()) all.union(b);
      if (!all.isEmpty()) all.getCenter(mid);
    }
    const dir = new THREE.Vector3(mid.x - from.x, 0, mid.z - from.z);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
    dir.normalize().multiplyScalar(2);
    return new THREE.Vector3(from.x + dir.x, 0.01, from.z + dir.z);
  };

  const placeHandles = () => {
    const built = host.built();
    if (!built) return;
    if (handles.parent !== built.scene) built.scene.add(handles);
    const ids = actions.selection();
    const show = actions.enabled() && ids.length > 0 && !host.busy?.();
    const box = show ? (() => {
      const b = new THREE.Box3();
      for (const id of ids) {
        const one = boxOf(id);
        if (one) b.union(one);
      }
      return b.isEmpty() ? null : b;
    })() : null;
    handles.visible = !!box;
    if (!box) {
      handles.updateMatrixWorld(true);
      return;
    }
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const r = Math.max(0.35, Math.hypot(size.x, size.z) / 2 + 0.2);
    // Handles keep a steady size on screen, but the ring hugs the item.
    const k = Math.max(0.6, Math.min(4, camera.position.distanceTo(c) / 10));
    turn.position.set(c.x, box.min.y + 0.03, c.z);
    ring.scale.set(r, k, r);
    ringHit.scale.set(r, k, r);
    knob.position.set(r, 0, 0);
    knob.scale.setScalar(k);
    // Float well clear of the item so a press on the item moves it, not lifts it.
    lift.position.set(c.x, box.max.y + 0.45 * k, c.z);
    lift.scale.setScalar(k);
    // Looking almost straight down, the arrow sits right over the item and a
    // height can't be read: a press there meant to move the item lifted it
    // tens of feet instead. Heights are set from a side-on view (or the field).
    lift.visible = Math.abs(camera.getWorldDirection(new THREE.Vector3()).y) < STEEP_VIEW;
    // Size handles for one item with a known frame, following any preview.
    const f = ids.length === 1 ? actions.frame?.() : null;
    sizeGroup.visible = !!f && f.id === ids[0] && !!actions.resize;
    if (f && sizeGroup.visible) {
      const a = (f.angle * Math.PI) / 180;
      // The plan's width and depth axes, in the world.
      const u = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
      const v = new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a));
      const fc = new THREE.Vector3(f.x * M, box.min.y + 0.03, wz(f.y));
      const m = preview && preview.ids.includes(f.id) ? preview.matrix : null;
      sizeKnobs.forEach((knobMesh, i) => {
        const { which, sign } = knobMesh.userData.side as { which: 'w' | 'h'; sign: number };
        // Sit just outside the edge, so a press on the item itself still moves it.
        const p = fc.clone().addScaledVector(which === 'w' ? u : v, sign * (((which === 'w' ? f.width : f.height) * M) / 2 + 0.12 * k));
        if (m) p.applyMatrix4(m);
        knobMesh.position.copy(p).sub(sizeGroup.position);
        knobMesh.rotation.set(0, a, 0);
        knobMesh.scale.setScalar(k);
        sizeHits[i]!.position.copy(knobMesh.position);
        sizeHits[i]!.rotation.copy(knobMesh.rotation);
        sizeHits[i]!.scale.setScalar(k);
      });
    }
    // Aim target for one light: where it points, or a spot on the floor below it.
    const light = ids.length === 1 && !!actions.aim && host.built()?.fixtures?.has(ids[0]!) ? ids[0]! : null;
    aimGroup.visible = aimLine.visible = light != null;
    if (light != null) {
      const from = new THREE.Vector3(c.x, (box.min.y + box.max.y) / 2, c.z);
      const t = drag?.kind === 'aim' ? drag.target : aimWorld(light, from);
      aimGroup.position.copy(t);
      aimGroup.scale.setScalar(k);
      aimLine.geometry.setFromPoints([from, t]);
      aimLine.computeLineDistances();
      // The light's own handles would clutter its beam: keep only the aim and lift.
      turn.visible = false;
      sizeGroup.visible = false;
    } else {
      turn.visible = true;
    }
    handles.updateMatrixWorld(true);
    // Matrices are frozen elsewhere in the room; keep these live.
    handles.traverse((o) => {
      o.matrixAutoUpdate = true;
    });
  };

  const hot = (which: 'turn' | 'lift' | 'size' | 'aim' | null) => {
    for (const m of sizeKnobs) m.material = which === 'size' ? handleHot : handleMat;
    for (const m of [ring, knob]) m.material = which === 'turn' ? handleHot : handleMat;
    for (const m of [shaft, head, tail]) m.material = which === 'lift' ? handleHot : handleMat;
    for (const m of [aimRing, aimDot]) m.material = which === 'aim' ? handleHot : handleMat;
  };

  let sizeSide: { which: 'w' | 'h'; sign: number } | null = null;
  const handleAt = (ray: THREE.Raycaster): 'turn' | 'lift' | 'size' | 'aim' | null => {
    if (!handles.visible) return null;
    const hit = ray.intersectObjects(
      handleHits.filter((h) => (h.parent !== sizeGroup || sizeGroup.visible) && (h.parent !== lift || lift.visible)),
      false,
    )[0];
    // Handles draw on top of everything, but one that sits behind the
    // selected item (the ring and side knobs on the floor, seen past a table
    // top) loses to it: a press on the item moves it.
    if (hit) {
      const built = host.built();
      const top = built ? stackAt(ray, built.pick)[0] : undefined;
      if (top && actions.selection().includes(top.id) && top.point.distanceTo(ray.ray.origin) < hit.distance) return null;
    }
    sizeSide = (hit?.object.userData.side as typeof sizeSide) ?? null;
    return (hit?.object.userData.handle as 'turn' | 'lift' | 'size' | 'aim' | undefined) ?? null;
  };

  const fmtDeg = (d: number) => `${d > 0 ? '+' : ''}${Math.round(d * 10) / 10}°`;

  const claim = (e: PointerEvent) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
    canvas.focus({ preventScroll: true });
  };

  let rightDown: { x: number; y: number } | null = null;

  // Cable drawing: points placed by clicks, a live cable to the pointer.
  type CablePt = { p: THREE.Vector3; name?: string; on?: 'gear' | 'truss' | 'deck' };
  let cable: { kind: CableKind; pts: CablePt[]; hover: CablePt | null; down: { x: number; y: number; button: number } | null } | null = null;
  const cableMat = new THREE.MeshStandardMaterial({ color: '#b3453a', roughness: 0.55, transparent: true, opacity: 0.95 });
  const cableMesh = new THREE.Mesh(new THREE.BufferGeometry(), cableMat);
  cableMesh.renderOrder = 31;
  // Strokes a few pixels wide: one in the room, one faintly through whatever stands in front.
  let cableColor = '#b3453a';
  const cableStrokes = new THREE.Group();
  cableStrokes.renderOrder = 32;
  const cableDotGeo = new THREE.SphereGeometry(0.035, 12, 8);
  const cableDotMat = new THREE.MeshBasicMaterial({ color: '#b3453a', depthTest: false, transparent: true });
  const cableSnapGeo = new THREE.TorusGeometry(0.12, 0.012, 6, 32).rotateX(Math.PI / 2);
  const cableSnapMat = new THREE.MeshBasicMaterial({ color: HANDLE_COLOR, depthTest: false, transparent: true });
  const cableDots = new THREE.Group();
  cableDots.renderOrder = 32;
  const cableParts = [cableMesh, cableStrokes, cableDots];
  /** Gear names a run never plugs into: furniture, scenery and the room. */
  const NOT_GEAR = /chair|table|standard \d|drape|door|wall|window|stage|riser|deck|stair|column|people|person|audience|technician|crew|operator|presenter|figure|lectern|podium|plant|bar\b|\bround\b|^\s*\d+(\.\d+)?\s*('|"|in|ft)?\s*x\s*\d/i;
  /**
   * Gear or truss near the pointer on screen, for runs that end at thin things
   * (a light tree's pole, a speaker on a stand) a ray would slip past.
   */
  const nearGear = (e: { clientX: number; clientY: number }): CablePt | null => {
    const built = host.built();
    if (!built) return null;
    const rect = canvas.getBoundingClientRect();
    const screen = (v: THREE.Vector3) => {
      const p = v.clone().project(camera);
      return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height, ok: p.z < 1 };
    };
    let best: CablePt | null = null;
    let bestD = 22;
    // Hidden behind something else (a drape, other gear): not a target.
    const hidden = (at: THREE.Vector3, id: number) => {
      const dir = at.clone().sub(camera.position);
      const far = dir.length();
      const ray = new THREE.Raycaster(camera.position.clone(), dir.normalize(), 0, far);
      const first = stackAt(ray, built.pick).find((h) => !built.cables?.has(h.id));
      return !!first && first.id !== id && first.point.distanceTo(camera.position) < far - 0.3;
    };
    for (const [id, box] of built.footprints) {
      if (built.cables?.has(id)) continue;
      const name = built.names?.get(id) ?? '';
      if (!name || NOT_GEAR.test(name)) continue;
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      const long = Math.max(size.x, size.z);
      if (box.min.y > 1.2 && long > 1.5 && Math.min(size.x, size.z) < 0.9) {
        // Truss: distance to its centre line, underneath.
        const alongX = size.x >= size.z;
        const a = alongX ? new THREE.Vector3(box.min.x, box.min.y, centre.z) : new THREE.Vector3(centre.x, box.min.y, box.min.z);
        const b = alongX ? new THREE.Vector3(box.max.x, box.min.y, centre.z) : new THREE.Vector3(centre.x, box.min.y, box.max.z);
        const sa = screen(a);
        const sb = screen(b);
        if (!sa.ok || !sb.ok) continue;
        const vx = sb.x - sa.x;
        const vy = sb.y - sa.y;
        const t = Math.max(0, Math.min(1, ((e.clientX - sa.x) * vx + (e.clientY - sa.y) * vy) / (vx * vx + vy * vy || 1)));
        const d = Math.hypot(sa.x + vx * t - e.clientX, sa.y + vy * t - e.clientY);
        const at = a.clone().lerp(b, t);
        if (d < bestD && !hidden(at, id)) {
          bestD = d;
          best = { p: at, name, on: 'truss' };
        }
        continue;
      }
      if (long > 2.5) continue;
      const plug = new THREE.Vector3(centre.x, box.min.y > 0.3 ? box.min.y : 0, centre.z);
      for (const at of [plug, centre]) {
        const sp = screen(at);
        if (!sp.ok) continue;
        const d = Math.hypot(sp.x - e.clientX, sp.y - e.clientY);
        if (d < bestD && !hidden(at, id)) {
          bestD = d;
          best = { p: plug, name, on: 'gear' };
        }
      }
    }
    return best;
  };
  /**
   * Where a click lands. Small gear catches the run at its middle (at the floor,
   * or under it when it is flown); truss catches it along its underside; a
   * stage deck takes it across its top. On the floor the run keeps to 45° steps
   * of the room when it is close (Shift: always). Alt places it exactly.
   */
  const cablePoint = (e: { clientX: number; clientY: number; shiftKey?: boolean; altKey?: boolean }): CablePt | null => {
    const ray = rayOf(e);
    const built = host.built();
    const free = !!e.altKey;
    const near = free ? null : nearGear(e);
    if (near) return near;
    const hit = built && !free ? stackAt(ray, built.pick).find((h) => !built.cables?.has(h.id)) : undefined;
    const box = hit && built?.footprints.get(hit.id);
    if (hit && box && built) {
      const name = built.names?.get(hit.id) || undefined;
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      const long = Math.max(size.x, size.z);
      if (box.min.y > 1.2 && long > 1.5 && Math.min(size.x, size.z) < 0.9) {
        // Truss: along its centre line, tied under it.
        const p = hit.point.clone();
        if (size.x >= size.z) p.z = centre.z;
        else p.x = centre.x;
        p.x = Math.min(box.max.x, Math.max(box.min.x, p.x));
        p.z = Math.min(box.max.z, Math.max(box.min.z, p.z));
        p.y = box.min.y;
        return { p, name, on: 'truss' };
      }
      if (long > 2.5 && box.max.y < 1.5) return { p: hit.point.clone().setY(box.max.y), name, on: 'deck' };
      if (long <= 2.5 && !NOT_GEAR.test(name ?? '')) return { p: new THREE.Vector3(centre.x, box.min.y > 0.3 ? box.min.y : 0, centre.z), name, on: 'gear' };
    }
    const floor = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(host.floorLevel?.() ?? 0)), new THREE.Vector3());
    if (!floor) return null;
    const last = cable?.pts[cable.pts.length - 1];
    return { p: last && !free ? snapDirection(last.p, floor, !!e.shiftKey) : floor };
  };
  /** First exit the run crosses on the floor, by name. */
  const exitCrossed = (path: THREE.Vector3[]): string | null => {
    const built = host.built();
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      if (a.y > 0.3 || b.y > 0.3) continue;
      for (const z of built?.exits ?? []) {
        if (segmentCrossesRect(a, b, z, M)) return built?.names?.get(z.id) || 'a door';
      }
    }
    return null;
  };
  const drawCable = () => {
    const built = host.built();
    if (!cable || !built) {
      for (const o of cableParts) o.removeFromParent();
      return;
    }
    if (cableMesh.parent !== built.scene) built.scene.add(...cableParts);
    const pts = cable.hover ? [...cable.pts, cable.hover] : cable.pts;
    const radius = cableRadius(cable.kind);
    const path = routeCable(
      pts.map((q) => q.p),
      radius,
    );
    cableMesh.geometry.dispose();
    cableMesh.geometry = cableGeometry(path, radius) ?? new THREE.BufferGeometry();
    for (const l of [...cableStrokes.children] as Line2[]) {
      l.removeFromParent();
      l.geometry.dispose();
      l.material.dispose();
    }
    const solid = cableStroke(path, cableColor, cable.kind === 'power' ? 3 : 2.25);
    const ghost = cableStroke(path, cableColor, 2, { overlay: true, opacity: 0.35 });
    if (solid) cableStrokes.add(solid);
    if (ghost) {
      ghost.renderOrder = 32;
      cableStrokes.add(ghost);
    }
    for (const c of [...cableDots.children]) cableDots.remove(c);
    const scaleAt = (p: THREE.Vector3) => Math.max(0.6, Math.min(4, camera.position.distanceTo(p) / 10));
    for (const q of cable.pts) {
      const dot = new THREE.Mesh(cableDotGeo, cableDotMat);
      dot.position.copy(q.p);
      dot.scale.setScalar(scaleAt(q.p));
      cableDots.add(dot);
    }
    if (cable.hover?.on && cable.hover.on !== 'deck') {
      // A blue ring says the run will plug into this gear or tie to this truss.
      const ring = new THREE.Mesh(cableSnapGeo, cableSnapMat);
      ring.position.copy(cable.hover.p).setY(cable.hover.p.y + 0.01);
      ring.scale.setScalar(scaleAt(cable.hover.p));
      cableDots.add(ring);
    }
    for (const o of [...cableParts, ...cableDots.children]) {
      o.matrixAutoUpdate = true;
      o.updateMatrixWorld(true);
    }
    const spec = cableSpec(cable.kind);
    const { units } = actions.snap();
    const length = pathLength(path);
    const parts: string[] = [spec.label];
    if (pts.length >= 2) {
      parts.push(formatLength(length / M, units));
      const stock = stockFor(length, units === 'metric');
      parts.push(stock ? `pull a ${stock}` : 'longer than stock: split it');
    }
    const from = cable.pts[0]?.name;
    const to = cable.hover?.name;
    if (from && to && from !== to) parts.push(`${from} to ${to}`);
    else if (to) parts.push(cable.pts.length ? `to ${to}` : `from ${to}`);
    else if (from) parts.push(`from ${from}`);
    const exit = exitCrossed(path);
    if (exit) parts.push(`Crosses the ${exit} exit: route around it or add a ramp`);
    else parts.push(cable.pts.length < 1 ? 'Click the start' : cable.pts.length < 2 ? 'Click the next point' : 'Enter or right-click to finish');
    actions.readout({ text: parts.join(' · ') });
    actions.cableMode?.(cable.kind);
    host.request();
  };
  const endCable = async (place: boolean) => {
    const c = cable;
    const placing = place && !!c && c.pts.length >= 2;
    // Placing a run keeps the tool on for the next one; Esc or Cancel ends it.
    cable = placing && c ? { kind: c.kind, pts: [], hover: null, down: null } : null;
    if (!cable) {
      canvas.style.cursor = '';
      actions.readout(null);
      actions.cableMode?.(null);
    }
    drawCable();
    if (placing && c && actions.cable) {
      const from = c.pts[0]!.name;
      const to = c.pts[c.pts.length - 1]!.name;
      await actions.cable(
        c.kind,
        c.pts.map((q) => ({ x: q.p.x / M, y: py(q.p.z), z: Math.max(0, q.p.y / M) })),
        { from, to },
      );
    }
  };
  const onCableDown = (e: PointerEvent) => {
    if (!cable) return false;
    cable.down = { x: e.clientX, y: e.clientY, button: e.button };
    // Leave a drag to the camera; a click (no drag) places a point on release.
    return true;
  };
  const onCableUp = (e: PointerEvent) => {
    if (!cable?.down) return false;
    const down = cable.down;
    cable.down = null;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    if (moved > 4 || down.button !== e.button) return true;
    if (e.button === 2) {
      // Right-click finishes the run (with the point under the pointer, if new).
      const p = cablePoint(e);
      const last = cable.pts[cable.pts.length - 1];
      if (p && cable.pts.length >= 1 && (!last || last.p.distanceTo(p.p) > 0.05)) cable.pts.push(p);
      void endCable(cable.pts.length >= 2);
      return true;
    }
    if (e.button !== 0) return true;
    const p = cablePoint(e);
    if (!p) return true;
    const last = cable.pts[cable.pts.length - 1];
    // A second click on the last point (a double-click) finishes the run.
    if (last && last.p.distanceTo(p.p) < 0.05) {
      if (cable.pts.length >= 2) void endCable(true);
      return true;
    }
    cable.pts.push(p);
    cable.hover = null;
    drawCable();
    return true;
  };

  const onDown = (e: PointerEvent) => {
    if (host.busy?.() || space) return;
    if (onCableDown(e)) return;
    if (e.button === 2) {
      // Right-drag pans; a right-click without a drag opens the menu on release.
      rightDown = { x: e.clientX, y: e.clientY };
      return;
    }
    if (e.button !== 0) return;
    if (IS_MAC && e.ctrlKey && !e.metaKey) {
      // Control-click is the Mac's right-click.
      drag = { kind: 'menu', client: { x: e.clientX, y: e.clientY } };
      claim(e);
      return;
    }
    const editing = actions.enabled();
    const ray = rayOf(e);
    const ids = actions.selection();
    if (e.shiftKey && !e.altKey) return;
    let altCycle: (() => void) | null = null;
    const which = editing ? handleAt(ray) : null;
    if (!which) {
      const built = host.built();
      const stack = built ? stackAt(ray, built.pick) : [];
      if (!stack.length) {
        if (!toggleKey(e)) return;
        // Command/Control-drag on the floor: select with a box.
        drag = { kind: 'box', x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, add: e.shiftKey, moved: false };
        claim(e);
        canvas.style.cursor = 'crosshair';
        return;
      }
      if (e.altKey) {
        // Alt-click again on the same spot steps down through what is stacked there.
        const cycle = () => {
          const at = ids.length === 1 ? stack.findIndex((h) => h.id === ids[0]) : -1;
          const next = stack[(at + 1) % stack.length]!;
          actions.select([next.id]);
          if (stack.length > 1) actions.readout({ text: `${at + 2 > stack.length ? 1 : at + 2} of ${stack.length} here · Alt-click for the next` });
        };
        // Option/Alt-drag on the selection places a copy; a plain Alt-click still cycles.
        if (!(editing && actions.copy && ids.includes(stack[0]!.id))) {
          cycle();
          drag = { kind: 'menu', client: { x: NaN, y: NaN } };
          claim(e);
          return;
        }
        altCycle = cycle;
      }
      if (!editing) return;
    }
    if (which && ids.length) {
      const box = unionBox(ids)!;
      const c = box.getCenter(new THREE.Vector3());
      const f = which === 'size' ? actions.frame?.() : null;
      if (which === 'aim') {
        const id = ids[0]!;
        const from = new THREE.Vector3(c.x, (box.min.y + box.max.y) / 2, c.z);
        drag = { kind: 'aim', id, from, target: aimWorld(id, from), moved: false };
      } else if (which === 'size') {
        if (!f || !sizeSide) return;
        const a = (f.angle * Math.PI) / 180;
        const axis =
          sizeSide.which === 'w' ? new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)) : new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a));
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(box.min.y + 0.03));
        const centre = new THREE.Vector3(f.x * M, 0, wz(f.y));
        const hitAt = ray.ray.intersectPlane(plane, new THREE.Vector3());
        const edge = ((sizeSide.which === 'w' ? f.width : f.height) * M) / 2;
        const grab = hitAt ? new THREE.Vector3().subVectors(hitAt, centre).setY(0).dot(axis) * sizeSide.sign - edge : 0;
        drag = {
          kind: 'size',
          id: f.id,
          plane,
          centre,
          grab,
          axis,
          which: sizeSide.which,
          sign: sizeSide.sign,
          width: f.width,
          height: f.height,
          start: { width: f.width, height: f.height },
          angle: a,
          moved: false,
        };
      } else if (which === 'turn') {
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(box.min.y + 0.03));
        const at = ray.ray.intersectPlane(plane, new THREE.Vector3());
        if (!at) return;
        // One drape section joined at an end swings about that joint, as on the plan.
        const swing = ids.length === 1 && !e.altKey ? drapePivot(joints, ids[0]!, { x: at.x / M, y: py(at.z) }) : null;
        const pivot = swing ? new THREE.Vector3(swing.pivot.x * M, 0, wz(swing.pivot.y)) : new THREE.Vector3(c.x, 0, c.z);
        drag = {
          kind: 'turn',
          ids,
          plane,
          pivot,
          // Plan angle (counter-clockwise on the page): world z runs the other way.
          startAngle: Math.atan2(pivot.z - at.z, at.x - pivot.x),
          degrees: 0,
          moved: false,
          ...(swing ? { joint: swing } : {}),
        };
      } else {
        // A vertical plane through the arrow, square to the camera.
        const n = new THREE.Vector3().subVectors(camera.position, c).setY(0);
        if (n.lengthSq() < 1e-6) n.set(0, 0, 1);
        n.normalize();
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, c);
        const at = ray.ray.intersectPlane(plane, new THREE.Vector3());
        if (!at) return;
        const base = Math.min(...ids.map(baseOf));
        drag = { kind: 'lift', ids, plane, startY: at.y, base, elevation: base / M, moved: false };
      }
    } else {
      const hit = idAt(ray);
      if (!hit) return;
      // Only what is already selected picks up on a drag. A drag that starts
      // on anything else turns the camera, so orbiting a crowded room never
      // shoves a chair by accident; a click still selects it.
      if (!ids.includes(hit.id)) return;
      const toggle = toggleKey(e);
      const wasSelected = ids.includes(hit.id);
      let moving = ids;
      // One drape (or truss) section drags its whole run: the 3D view draws
      // the run as one straight line. Select two or more to move them alone.
      const copy = !!altCycle;
      const run = ids.length === 1 && !toggle && !copy ? connectedRun(joints, hit.id) : [];
      if (!wasSelected) {
        moving = toggle ? [...ids, hit.id] : [hit.id];
        actions.select(moving);
      }
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -hit.point.y);
      const followers = actions.follow?.() ?? [];
      const targets = followers.length ? new Map([...bounds].filter(([id]) => !followers.includes(id))) : bounds;
      drag = {
        kind: 'move',
        ids: moving,
        shown: [...new Set([...moving, ...followers])],
        targets,
        plane,
        start: hit.point.clone(),
        dx: 0,
        dy: 0,
        moved: false,
        client: { x: e.clientX, y: e.clientY },
        hit: hit.id,
        toggle,
        wasSelected,
        run: run.length > 1 ? run : [],
        copy,
        cycle: altCycle ?? undefined,
      };
    }
    // The drag is ours: the camera stays put.
    claim(e);
    canvas.style.cursor = drag?.kind === 'move' ? 'grabbing' : 'pointer';
  };

  const onMove = (e: PointerEvent) => {
    if (cable && !drag) {
      if (!e.buttons) {
        cable.hover = cablePoint(e);
        canvas.style.cursor = cable.hover?.on ? 'copy' : 'crosshair';
        drawCable();
      }
      return;
    }
    if (!drag) {
      if (e.buttons || host.busy?.()) {
        setHover(null);
        return;
      }
      // Hover: show which item a click takes, and which handle.
      const ray = rayOf(e);
      const which = actions.enabled() ? handleAt(ray) : null;
      const over = which ? null : idAt(ray);
      setHover(over?.id ?? null);
      if (actions.enabled()) {
        hot(which);
        canvas.style.cursor = which ? 'pointer' : over ? (actions.selection().includes(over.id) ? 'move' : 'pointer') : '';
        host.request();
      } else canvas.style.cursor = over ? 'pointer' : '';
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (drag.kind === 'menu') return;
    if (drag.kind === 'box') {
      drag.x1 = e.clientX;
      drag.y1 = e.clientY;
      drag.moved = drag.moved || Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0) > 4;
      drawBand(drag.moved ? drag : null);
      return;
    }
    if (drag.kind === 'aim') {
      // The target lands on whatever is under the pointer (a stage deck, a
      // table) other than the light itself, else on the floor.
      const ray = rayOf(e);
      const { units } = actions.snap();
      const built = host.built();
      const id = drag.id;
      const hit = built ? stackAt(ray, built.pick).find((h) => h.id !== id) : undefined;
      const onFloor = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(host.floorLevel?.() ?? 0)), new THREE.Vector3());
      const p = hit?.point ?? onFloor;
      if (!p) return;
      drag.target.copy(p).setY(p.y + 0.01);
      drag.moved = true;
      placeHandles();
      host.request();
      const throwM = drag.from.distanceTo(drag.target);
      actions.readout({ text: `Aim · ${formatLength(throwM / M, units)} throw` });
      return;
    }
    const ray = rayOf(e);
    const at = ray.ray.intersectPlane(drag.plane, new THREE.Vector3());
    if (!at) return;
    const { step, units, objectSnap } = actions.snap();
    if (drag.kind === 'move') {
      if (!drag.moved && Math.hypot(e.clientX - drag.client.x, e.clientY - drag.client.y) < 4) return;
      if (!drag.moved && drag.run.length) {
        drag.ids = drag.run;
        drag.shown = [...new Set([...drag.run, ...drag.shown])];
        actions.select(drag.run);
      }
      drag.moved = true;
      // A far-off hit at a grazing angle would throw the item across the room.
      const reach = Math.max(50, camera.position.distanceTo(drag.start) * 4);
      if (at.distanceTo(drag.start) > reach) return;
      const raw = { dx: (at.x - drag.start.x) / M, dy: py(at.z - drag.start.z) };
      const scale = viewScaleAt(drag.start);
      const free = e.metaKey || e.ctrlKey;
      // Alt starts a copy-drag, so it doesn't also turn the grid off then.
      const alt = e.altKey && !drag.copy;
      const joint = objectSnap && !alt && !free ? snapDrapeJoints(joints, drag.ids, raw, scale) : null;
      const snapped: { dx: number; dy: number; guides: SnapGuides } = joint
        ? { dx: joint.dx, dy: joint.dy, guides: { joints: [joint.joint] } }
        : applySnap(drag.targets, drag.ids, raw, step, scale, objectSnap, units, { shift: e.shiftKey, alt, smartOff: free }, features);
      drag.dx = snapped.dx;
      drag.dy = snapped.dy;
      drag.aim = { dx: drag.dx, dy: drag.dy };
      if (drag.typed) {
        applyTyped(drag);
        return;
      }
      // A light dragged onto a truss or light tree snaps onto it and goes up;
      // pulled off one, it comes back down to the floor.
      const hang = hangPreview(drag.ids, drag.dx, drag.dy, free || alt, ray);
      if (hang?.snap) {
        drag.dx = hang.snap.dx;
        drag.dy = hang.snap.dy;
      }
      setPreview(drag.shown, new THREE.Matrix4().makeTranslation(drag.dx * M, hang?.rise ?? 0, wz(drag.dy)));
      const clash = drag.copy ? checkClash(drag.ids, drag.dx, drag.dy, hang?.rise ?? 0) : checkClash(drag.shown, drag.dx, drag.dy, hang?.rise ?? 0);
      if (hang?.snap) clearGuides();
      else showGuides(snapped.guides, Math.max(0, Math.min(...drag.ids.map(baseOf))));
      moveNote = !!(hang || clash);
      const rated = drag.copy ? drag.ids : drag.shown;
      const seatsHurt = sight?.key === sightKey(rated, drag.dx, drag.dy, hang?.rise ?? 0) ? sight.seats : null;
      checkSight(rated, drag.dx, drag.dy, hang?.rise ?? 0);
      actions.readout(
        hang
          ? { text: hang.text }
          : clash
            ? { text: `⚠ ${clash}` }
          : seatsHurt?.length
            ? { text: sightText(seatsHurt, sight?.blocker) }
          : drag.copy
            ? { text: 'Copy · release to place it' }
            : joint
            ? { text: 'Locked to drape joint' }
            : drag.run.length
              ? { text: `Whole run · ${drag.run.length} sections` }
              : null,
      );
    } else if (drag.kind === 'size') {
      // The side follows the pointer; the item grows evenly about its middle.
      const half = new THREE.Vector3().subVectors(at, drag.centre).setY(0).dot(drag.axis) * drag.sign - drag.grab;
      const stepUnits = editSnapStep(step, units, { shift: false, alt: e.altKey });
      // Never thinner than 6 in, so a drag across the middle can't make it vanish.
      const size = Math.max(60, stepUnits || 1, snapScalar((half * 2) / M, stepUnits));
      if (drag.which === 'w') drag.width = size;
      else drag.height = size;
      drag.moved = drag.moved || Math.abs(drag.width - drag.start.width) + Math.abs(drag.height - drag.start.height) > 0.5;
      const sx = drag.width / drag.start.width;
      const sz = drag.height / drag.start.height;
      // Scale on the item's own axes about its middle.
      const r = new THREE.Matrix4().makeRotationY(drag.angle);
      const m = new THREE.Matrix4()
        .makeTranslation(drag.centre.x, 0, drag.centre.z)
        .multiply(r)
        .multiply(new THREE.Matrix4().makeScale(sx, 1, sz))
        .multiply(r.clone().invert())
        .multiply(new THREE.Matrix4().makeTranslation(-drag.centre.x, 0, -drag.centre.z));
      setPreview([drag.id], m);
      actions.readout({ text: `${formatLength(drag.width, units)} × ${formatLength(drag.height, units)}` });
    } else if (drag.kind === 'turn') {
      let deg = ((Math.atan2(drag.pivot.z - at.z, at.x - drag.pivot.x) - drag.startAngle) * 180) / Math.PI;
      while (deg > 180) deg -= 360;
      while (deg < -180) deg += 360;
      if (!e.altKey) deg = snapScalar(deg, e.shiftKey ? 1 : TURN_SNAP_DEG);
      let caught = false;
      const { objectSnap } = actions.snap();
      if (drag.joint?.free && objectSnap && !e.metaKey && !e.ctrlKey) {
        // The free end clicks onto a joint it swings past, closing a corner.
        const swung = snapSwing(joints, drag.ids[0]!, drag.joint.pivot, drag.joint.free, deg, viewScaleAt(drag.pivot));
        deg = swung.degrees;
        caught = !!swung.joint;
      }
      drag.degrees = deg;
      drag.moved = drag.moved || Math.abs(deg) > 0.01;
      setPreview([...new Set([...drag.ids, ...(actions.follow?.() ?? [])])], turnMatrix(drag.pivot, deg));
      actions.readout({ text: `Turn ${fmtDeg(deg)}${drag.joint ? (caught ? ' · locked to joint' : ' · about the joint') : ''}` });
    } else {
      const rise = (at.y - drag.startY) / M;
      const stepUnits = editSnapStep(step, units, { shift: e.shiftKey, alt: e.altKey });
      const elevation = Math.max(0, snapScalar(drag.base / M + rise, stepUnits));
      drag.elevation = elevation;
      drag.moved = drag.moved || Math.abs(elevation - drag.base / M) > 0.01;
      // Each item rises by the same amount it would end at.
      const dy = elevation * M - drag.base;
      setPreview(drag.ids, new THREE.Matrix4().makeTranslation(0, dy, 0));
      const hurt = sight?.key === sightKey(drag.ids, 0, 0, dy) ? sight.seats : null;
      const { units: u } = actions.snap();
      actions.readout(hurt?.length ? { text: `Height ${elevation > 0.5 ? formatLength(elevation, u) : '0 (floor)'} · ${sightText(hurt, sight?.blocker)}` } : { elevation });
      checkSight(drag.ids, 0, 0, dy);
    }
  };

  const finish = async (e: PointerEvent, cancel: boolean) => {
    const d = drag;
    if (!d) return;
    drag = null;
    clearGuides();
    clearClash();
    clearSight();
    e.preventDefault();
    e.stopImmediatePropagation();
    controls.enabled = true;
    canvas.style.cursor = '';
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    if (d.kind === 'menu') {
      if (!cancel && Number.isFinite(d.client.x)) openMenu(e);
      else if (!Number.isFinite(d.client.x)) window.setTimeout(() => actions.readout(null), 1600);
      return;
    }
    actions.readout(null);
    if (d.kind === 'box') {
      drawBand(null);
      if (cancel || !d.moved) return;
      const built = host.built();
      if (!built) return;
      const r = canvas.getBoundingClientRect();
      const x0 = Math.min(d.x0, d.x1) - r.left;
      const x1 = Math.max(d.x0, d.x1) - r.left;
      const y0 = Math.min(d.y0, d.y1) - r.top;
      const y1 = Math.max(d.y0, d.y1) - r.top;
      const picked: number[] = [];
      const v = new THREE.Vector3();
      for (const [id, box] of built.footprints) {
        if (!drawn.has(id)) continue;
        box.getCenter(v).setY(box.min.y).project(camera);
        if (v.z > 1) continue;
        const sx = ((v.x + 1) / 2) * r.width;
        const sy = ((1 - v.y) / 2) * r.height;
        if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) picked.push(id);
      }
      const base = d.add ? actions.selection() : [];
      actions.select([...new Set([...base, ...picked])]);
      if (picked.length) actions.readout({ text: `${picked.length} selected` });
      window.setTimeout(() => actions.readout(null), 1400);
      return;
    }
    if (cancel || !d.moved) {
      setPreview([], null);
      // A click (no drag) on an item already picked: Command/Control takes it
      // out of the selection; a plain click picks it alone.
      if (!cancel && d.kind === 'move' && d.cycle) {
        d.cycle();
        return;
      }
      if (!cancel && d.kind === 'move' && d.wasSelected) {
        const ids = actions.selection();
        if (d.toggle) actions.select(ids.filter((id) => id !== d.hit));
        else if (ids.length > 1) actions.select([d.hit]);
      }
      return;
    }
    const before = host.built();
    try {
      if (d.kind === 'aim') {
        await actions.aim?.([d.id], { x: d.target.x / M, y: py(d.target.z), z: Math.max(0, d.target.y / M) });
      } else if (d.kind === 'size') {
        await actions.resize?.(d.id, d.width, d.height);
      } else if (d.kind === 'move') {
        if (Math.abs(d.dx) < 0.5 && Math.abs(d.dy) < 0.5) {
          // Dropped back where it started: nothing to do.
        } else if (d.copy && actions.copy) await actions.copy(d.dx, d.dy);
        else await actions.move(d.dx, d.dy);
      } else if (d.kind === 'turn') {
        if (Math.abs(d.degrees) >= 0.05) await actions.rotate(d.degrees, d.joint?.pivot);
      } else {
        await actions.lift(d.ids, d.elevation);
      }
    } finally {
      // The new plan rebuilds the room; if nothing changed (refused, or
      // no-op), put the models back where they were.
      if (host.built() === before && preview) setPreview([], null);
    }
  };

  const onUp = (e: PointerEvent) => {
    if (onCableUp(e)) return;
    if (e.button === 2 && rightDown) {
      const moved = Math.hypot(e.clientX - rightDown.x, e.clientY - rightDown.y);
      rightDown = null;
      if (moved <= 4 && !drag) openMenu(e);
      return;
    }
    void finish(e, false);
  };
  // The browser's own menu never opens over the view.
  const onNativeMenu = (e: Event) => e.preventDefault();
  const onLeave = () => setHover(null);
  const onCancel = (e: PointerEvent) => void finish(e, true);
  /** While dragging, digits and ' " . / m c type an exact distance; Enter places it. */
  const onTypeDistance = (e: KeyboardEvent) => {
    const d = drag;
    if (!d || d.kind !== 'move' || !d.moved || e.metaKey || e.ctrlKey) return;
    let typed = d.typed ?? '';
    if (e.key === 'Enter') {
      if (!typed) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      applyTyped(d);
      void finish({ preventDefault() {}, stopImmediatePropagation() {}, pointerId: -1 } as unknown as PointerEvent, false);
      return;
    }
    if (e.key === 'Backspace') typed = typed.slice(0, -1);
    else if (/^[0-9.'"/ mc-]$/i.test(e.key)) typed += e.key;
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
    d.typed = typed;
    if (!typed) {
      d.dx = d.aim?.dx ?? d.dx;
      d.dy = d.aim?.dy ?? d.dy;
    }
    applyTyped(d);
  };
  /** Enter finishes a cable run, Escape drops it, Backspace takes back the last point. */
  const onCableKey = (e: KeyboardEvent) => {
    if (cable) {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        void endCable(true);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        void endCable(false);
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        e.stopImmediatePropagation();
        cable.pts.pop();
        drawCable();
        return;
      }
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Space') space = e.type === 'keydown';
    if (e.type === 'keydown' && e.key === 'Escape' && drag) {
      drag = null;
      drawBand(null);
      clearGuides();
      clearClash();
      clearSight();
      controls.enabled = true;
      setPreview([], null);
      actions.readout(null);
    }
  };
  /**
   * Arrow keys in Edit mode nudge the selection the way the arrow points on
   * screen, along whichever plan axis is closest: 1″ a press (1 cm metric),
   * Shift for a fine step, Alt (Option) for a foot. Without Edit, or with
   * nothing selected, they move the camera as before.
   */
  const onArrow = (e: KeyboardEvent) => {
    const dir = ({ ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[e.key];
    if (!dir || e.metaKey || e.ctrlKey) return;
    if (!actions.enabled() || !actions.selection().length || host.busy?.()) return;
    if (e.target !== canvas) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.shiftKey && e.altKey) return;
    const { step, units } = actions.snap();
    // Plan units are tenths of an inch: a foot is 120, 10 cm is about 39.4.
    const size = e.altKey ? (units === 'metric' ? 39.37 : 120) : editSnapStep(step, units, { shift: e.shiftKey, alt: false });
    // Screen up is the camera's forward along the floor; snap it to a plan axis.
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    fwd.setY(0);
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).setY(0);
    fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const v = right.multiplyScalar(dir[0]).add(fwd.multiplyScalar(dir[1]));
    // World +z is plan −y.
    const [dx, dy] = Math.abs(v.x) >= Math.abs(v.z) ? [Math.sign(v.x), 0] : [0, -Math.sign(v.z)];
    void actions.move(dx * size, dy * size);
  };

  // Arrows the camera used (Edit off, or nothing selected) stop here, so the
  // plan's own arrow nudge does not also move the selection behind the view.
  const onArrowAfter = (e: KeyboardEvent) => {
    if (e.target === canvas && /^Arrow/.test(e.key) && !e.metaKey && !e.ctrlKey) e.stopPropagation();
  };

  const onCamera = () => {
    if (handles.visible) placeHandles();
  };

  // Capture on the wrapper runs before OrbitControls and the view's own
  // navigation see the press, so a drag on an item never turns the camera.
  wrap.addEventListener('pointerdown', onDown, true);
  wrap.addEventListener('pointermove', onMove, true);
  wrap.addEventListener('pointerup', onUp, true);
  wrap.addEventListener('pointercancel', onCancel, true);
  window.addEventListener('keydown', onTypeDistance, true);
  window.addEventListener('keydown', onCableKey, true);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  controls.addEventListener('change', onCamera);
  canvas.addEventListener('contextmenu', onNativeMenu);
  wrap.addEventListener('keydown', onArrow, true);
  wrap.addEventListener('keydown', onArrowAfter);
  canvas.addEventListener('pointerleave', onLeave);

  return {
    rebuilt(planScene) {
      drag = null;
      clearGuides();
      hoverId = null;
      hoverBox.visible = false;
      preview = null;
      controls.enabled = true;
      const built = host.built();
      builtRef = built;
      drawn = new Map();
      origin = new Map();
      if (built) for (const [id, box] of built.footprints) origin.set(id, box.min.y);
      if (built) {
        const tmp = new THREE.Matrix4();
        for (const obj of built.pick) {
          const ids = obj.userData.ids as number[] | undefined;
          if (!ids) continue;
          if ((obj as THREE.InstancedMesh).isInstancedMesh) {
            const mesh = obj as THREE.InstancedMesh;
            ids.forEach((id, i) => {
              mesh.getMatrixAt(i, tmp);
              const list = drawn.get(id) ?? [];
              list.push({ mesh, index: i, base: tmp.clone() });
              drawn.set(id, list);
            });
          } else if ((obj as THREE.Mesh).isMesh && ids[0] != null) {
            const list = drawn.get(ids[0]) ?? [];
            list.push({ mesh: obj as THREE.Mesh, index: -1, base: obj.matrix.clone() });
            drawn.set(ids[0], list);
          }
        }
      }
      // Snap targets, the same as the 2D plan's.
      bounds = new Map();
      for (const p of planScene.primitives) {
        if (!p.selectId || p.pts.length < 2) continue;
        let b = bounds.get(p.selectId);
        if (!b) {
          b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
          bounds.set(p.selectId, b);
        }
        for (let i = 0; i + 1 < p.pts.length; i += 2) {
          const x = p.pts[i]!;
          const y = p.pts[i + 1]!;
          if (x < b.minX) b.minX = x;
          if (x > b.maxX) b.maxX = x;
          if (y < b.minY) b.minY = y;
          if (y > b.maxY) b.maxY = y;
        }
      }
      features = {
        segments: collectSnapSegments(
          planScene.primitives.map((p) => ({ type: p.type, pts: p.pts, selectId: p.selectId, layer: p.layer, owner: p.owner, penWidth: p.penWidth, visible: true })),
        ),
      };
      joints = collectJointItems(planScene.primitives.map((p) => ({ type: p.type, pts: p.pts, selectId: p.selectId, owner: p.owner, visible: true })));
      placeHandles();
    },
    startCable(kind) {
      if (cable) cable.kind = kind;
      else cable = { kind, pts: [], hover: null, down: null };
      const color = cableSpec(kind).stroke;
      cableMat.color.set(color);
      cableColor = color;
      cableDotMat.color.set(color);
      canvas.style.cursor = 'crosshair';
      drawCable();
    },
    finishCable() {
      if (cable) void endCable(cable.pts.length >= 2);
    },
    cancelCable() {
      if (cable) void endCable(false);
    },
    setLifts(lifts) {
      const built = host.built();
      if (!built) return;
      const touched = new Set<THREE.InstancedMesh>();
      for (const [id, list] of drawn) {
        const box = built.footprints.get(id);
        if (!list.length || !box) continue;
        // A hand-set height is where the underside goes; flown gear that the
        // room already hangs at trim moves by the difference.
        const want = lifts.has(id) ? lifts.get(id)! * M : origin.get(id) ?? box.min.y;
        const dy = want - box.min.y;
        if (Math.abs(dy) < 1e-5) continue;
        const up = new THREE.Matrix4().makeTranslation(0, dy, 0);
        for (const d of list) {
          d.base.premultiply(up);
          if (d.index >= 0) {
            (d.mesh as THREE.InstancedMesh).setMatrixAt(d.index, d.base);
            touched.add(d.mesh as THREE.InstancedMesh);
          } else {
            d.mesh.matrix.copy(d.base);
            d.mesh.matrixWorld.copy(d.base);
          }
        }
        box.translate(new THREE.Vector3(0, dy, 0));
      }
      for (const mesh of touched) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
      if (touched.size || lifts.size) host.renderer.shadowMap.needsUpdate = true;
      if (preview) applyMatrix(preview.ids, preview.matrix);
      placeHandles();
      host.request();
    },
    refresh() {
      if (builtRef !== host.built()) return;
      if (hoverId != null && actions.selection().includes(hoverId)) {
        hoverBox.visible = false;
      }
      placeHandles();
      host.request();
    },
    baseOf,
    boxOf,
    detach() {
      wrap.removeEventListener('pointerdown', onDown, true);
      wrap.removeEventListener('pointermove', onMove, true);
      wrap.removeEventListener('pointerup', onUp, true);
      wrap.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('keydown', onTypeDistance, true);
      window.removeEventListener('keydown', onCableKey, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      controls.removeEventListener('change', onCamera);
      canvas.removeEventListener('contextmenu', onNativeMenu);
      wrap.removeEventListener('keydown', onArrow, true);
      wrap.removeEventListener('keydown', onArrowAfter);
      canvas.removeEventListener('pointerleave', onLeave);
      band.remove();
      labels.remove();
      guideLines.removeFromParent();
      gapLines.removeFromParent();
      guideGeo.dispose();
      gapGeo.dispose();
      guideMat.dispose();
      gapMat.dispose();
      hoverBox.removeFromParent();
      hoverBox.geometry.dispose();
      hoverMat.dispose();
      clearClash();
      clearSight();
      clashMat.dispose();
      sightMat.dispose();
      handles.removeFromParent();
      for (const g of [ringGeo, ringHitGeo, knobGeo, shaftGeo, headGeo, tailGeo, liftHitGeo, sizeGeo, sizeHitGeo, aimGeo, aimDotGeo, aimHitGeo, aimLineGeo]) g.dispose();
      aimLineMat.dispose();
      cableMesh.geometry.dispose();
      cableMat.dispose();
      for (const l of [...cableStrokes.children] as Line2[]) {
        l.geometry.dispose();
        l.material.dispose();
      }
      cableDotGeo.dispose();
      cableDotMat.dispose();
      cableSnapGeo.dispose();
      cableSnapMat.dispose();
      (aimHit.material as THREE.Material).dispose();
      for (const h of sizeHits) (h.material as THREE.Material).dispose();
      handleMat.dispose();
      handleHot.dispose();
      (ringHit.material as THREE.Material).dispose();
      (liftHit.material as THREE.Material).dispose();
    },
  };
}
