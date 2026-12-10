/**
 * Edit mode for the 3D view.
 *
 * With Edit on, items in the 3D view can be picked up and moved across the
 * floor, turned with a ring on the floor around the selection, and raised or
 * lowered with an arrow above it. Nothing here writes to the plan itself: a
 * drag only moves the drawn models while the pointer is down, and the release
 * hands one move, turn or height to the app, which makes the same undoable
 * edit the 2D plan makes. The new plan then rebuilds the 3D room.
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
import { collectJointItems, snapDrapeJoints, type JointItem } from './item-joints.js';
import { applySnap, collectSnapSegments, editSnapStep, snapScalar, type Bounds, type SnapFeatures } from './snap.js';

/** One drawn copy of an item: an instance of a shared model, or a mesh of its own. */
interface Drawn {
  mesh: THREE.InstancedMesh | THREE.Mesh;
  /** Instance index; -1 for a mesh of its own. */
  index: number;
  base: THREE.Matrix4;
}

/** What the edit layer needs from the built 3D room. */
export interface EditableBuilt {
  scene: THREE.Scene;
  pick: THREE.Object3D[];
  footprints: Map<number, THREE.Box3>;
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
}

export interface EditActions {
  enabled: () => boolean;
  selection: () => number[];
  select: (ids: number[]) => void;
  /** Move the selection by a plan-unit delta. */
  move: (dx: number, dy: number) => Promise<unknown>;
  /** Turn the selection (plan degrees, +x towards +y). */
  rotate: (degrees: number) => Promise<unknown>;
  /** Set the selection's height above floor in plan units; null clears it. */
  lift: (ids: number[], elevation: number | null) => Promise<unknown>;
  snap: () => { step: number; units: UnitSystem; objectSnap: boolean };
  /** Live readout while dragging (null when the drag ends). */
  readout: (r: { text?: string; elevation?: number } | null) => void;
  /** Plan units to world metres. */
  M: number;
}

type Drag =
  | {
      kind: 'move';
      ids: number[];
      plane: THREE.Plane;
      start: THREE.Vector3;
      dx: number;
      dy: number;
      moved: boolean;
      client: { x: number; y: number };
      hit: number;
      toggle: boolean;
      wasSelected: boolean;
    }
  | { kind: 'turn'; ids: number[]; plane: THREE.Plane; pivot: THREE.Vector3; startAngle: number; degrees: number; moved: boolean }
  | { kind: 'lift'; ids: number[]; plane: THREE.Plane; startY: number; base: number; elevation: number; moved: boolean };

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
  detach: () => void;
}

const TURN_SNAP_DEG = 15;
const HANDLE_COLOR = '#0a84ff';

export function attachPlanEdit(host: EditHost, actions: EditActions, wrap: HTMLElement): PlanEdit {
  const { canvas, camera, controls } = host;
  const M = actions.M;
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
  const liftHitGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.9, 8);
  liftHitGeo.translate(0, 0.25, 0);
  const lift = new THREE.Group();
  const shaft = new THREE.Mesh(shaftGeo, handleMat);
  const head = new THREE.Mesh(headGeo, handleMat);
  const tail = new THREE.Mesh(tailGeo, handleMat);
  const liftHit = new THREE.Mesh(liftHitGeo, new THREE.MeshBasicMaterial({ visible: false }));
  liftHit.userData.handle = 'lift';
  lift.add(shaft, head, tail, liftHit);
  handles.add(turn, lift);
  for (const m of [ring, knob, shaft, head, tail]) m.renderOrder = 30;
  const handleHits = [ringHit, knob, liftHit];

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
    for (const hit of ray.intersectObjects(built.pick, false)) {
      const ids = hit.object.userData.ids as number[] | undefined;
      const id = ids ? ids[hit.instanceId ?? 0] : undefined;
      if (id != null) return { id, point: hit.point };
    }
    return null;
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
  const baseOf = (id: number): number => Math.max(0, host.built()?.footprints.get(id)?.min.y ?? 0);

  /** Turn about a world pivot by plan degrees (plan +x towards +y is world +x towards +z). */
  const turnMatrix = (pivot: THREE.Vector3, degrees: number): THREE.Matrix4 => {
    const a = (-degrees * Math.PI) / 180;
    return new THREE.Matrix4()
      .makeTranslation(pivot.x, 0, pivot.z)
      .multiply(new THREE.Matrix4().makeRotationY(a))
      .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, 0, -pivot.z));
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
    lift.position.set(c.x, box.max.y + 0.15 * k, c.z);
    lift.scale.setScalar(k);
    handles.updateMatrixWorld(true);
    // Matrices are frozen elsewhere in the room; keep these live.
    handles.traverse((o) => {
      o.matrixAutoUpdate = true;
    });
  };

  const hot = (which: 'turn' | 'lift' | null) => {
    for (const m of [ring, knob]) m.material = which === 'turn' ? handleHot : handleMat;
    for (const m of [shaft, head, tail]) m.material = which === 'lift' ? handleHot : handleMat;
  };

  const handleAt = (ray: THREE.Raycaster): 'turn' | 'lift' | null => {
    if (!handles.visible) return null;
    const hit = ray.intersectObjects(handleHits, false)[0];
    return (hit?.object.userData.handle as 'turn' | 'lift' | undefined) ?? null;
  };

  const fmtDeg = (d: number) => `${d > 0 ? '+' : ''}${Math.round(d * 10) / 10}°`;

  const onDown = (e: PointerEvent) => {
    if (!actions.enabled() || host.busy?.() || e.button !== 0 || e.shiftKey || space) return;
    const ray = rayOf(e);
    const which = handleAt(ray);
    const ids = actions.selection();
    if (which && ids.length) {
      const box = unionBox(ids)!;
      const c = box.getCenter(new THREE.Vector3());
      if (which === 'turn') {
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(box.min.y + 0.03));
        const at = ray.ray.intersectPlane(plane, new THREE.Vector3());
        if (!at) return;
        const pivot = new THREE.Vector3(c.x, 0, c.z);
        drag = { kind: 'turn', ids, plane, pivot, startAngle: Math.atan2(at.z - c.z, at.x - c.x), degrees: 0, moved: false };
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
      const toggle = e.metaKey || e.ctrlKey;
      const wasSelected = ids.includes(hit.id);
      let moving = ids;
      if (!wasSelected) {
        moving = toggle ? [...ids, hit.id] : [hit.id];
        actions.select(moving);
      }
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -hit.point.y);
      drag = {
        kind: 'move',
        ids: moving,
        plane,
        start: hit.point.clone(),
        dx: 0,
        dy: 0,
        moved: false,
        client: { x: e.clientX, y: e.clientY },
        hit: hit.id,
        toggle,
        wasSelected,
      };
    }
    // The drag is ours: the camera stays put.
    e.preventDefault();
    e.stopImmediatePropagation();
    controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
    canvas.focus({ preventScroll: true });
    canvas.style.cursor = drag?.kind === 'move' ? 'grabbing' : 'pointer';
  };

  const onMove = (e: PointerEvent) => {
    if (!drag) {
      // Hover: show which handle would be taken.
      if (!actions.enabled() || e.buttons) return;
      const ray = rayOf(e);
      const which = handleAt(ray);
      hot(which);
      canvas.style.cursor = which ? 'pointer' : idAt(ray) ? 'move' : '';
      if (which || canvas.style.cursor) host.request();
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    const ray = rayOf(e);
    const at = ray.ray.intersectPlane(drag.plane, new THREE.Vector3());
    if (!at) return;
    const { step, units, objectSnap } = actions.snap();
    if (drag.kind === 'move') {
      if (!drag.moved && Math.hypot(e.clientX - drag.client.x, e.clientY - drag.client.y) < 4) return;
      drag.moved = true;
      // A far-off hit at a grazing angle would throw the item across the room.
      const reach = Math.max(50, camera.position.distanceTo(drag.start) * 4);
      if (at.distanceTo(drag.start) > reach) return;
      const raw = { dx: (at.x - drag.start.x) / M, dy: (at.z - drag.start.z) / M };
      const scale = viewScaleAt(drag.start);
      const free = e.metaKey || e.ctrlKey;
      const joint = objectSnap && !e.altKey && !free ? snapDrapeJoints(joints, drag.ids, raw, scale) : null;
      const snapped = joint
        ? { dx: joint.dx, dy: joint.dy }
        : applySnap(bounds, drag.ids, raw, step, scale, objectSnap, units, { shift: e.shiftKey, alt: e.altKey, smartOff: free }, features);
      drag.dx = snapped.dx;
      drag.dy = snapped.dy;
      setPreview(drag.ids, new THREE.Matrix4().makeTranslation(drag.dx * M, 0, drag.dy * M));
      actions.readout(joint ? { text: 'Locked to drape joint' } : null);
    } else if (drag.kind === 'turn') {
      let deg = ((Math.atan2(at.z - drag.pivot.z, at.x - drag.pivot.x) - drag.startAngle) * 180) / Math.PI;
      while (deg > 180) deg -= 360;
      while (deg < -180) deg += 360;
      if (!e.altKey) deg = snapScalar(deg, e.shiftKey ? 1 : TURN_SNAP_DEG);
      drag.degrees = deg;
      drag.moved = drag.moved || Math.abs(deg) > 0.01;
      setPreview(drag.ids, turnMatrix(drag.pivot, deg));
      actions.readout({ text: `Turn ${fmtDeg(deg)}` });
    } else {
      const rise = (at.y - drag.startY) / M;
      const stepUnits = editSnapStep(step, units, { shift: e.shiftKey, alt: e.altKey });
      const elevation = Math.max(0, snapScalar(drag.base / M + rise, stepUnits));
      drag.elevation = elevation;
      drag.moved = drag.moved || Math.abs(elevation - drag.base / M) > 0.01;
      // Each item rises by the same amount it would end at.
      const dy = elevation * M - drag.base;
      setPreview(drag.ids, new THREE.Matrix4().makeTranslation(0, dy, 0));
      actions.readout({ elevation });
    }
  };

  const finish = async (e: PointerEvent, cancel: boolean) => {
    const d = drag;
    if (!d) return;
    drag = null;
    e.preventDefault();
    e.stopImmediatePropagation();
    controls.enabled = true;
    canvas.style.cursor = '';
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    actions.readout(null);
    if (cancel || !d.moved) {
      setPreview([], null);
      // A click (no drag) on an item already picked: Command/Control takes it
      // out of the selection; a plain click picks it alone.
      if (!cancel && d.kind === 'move' && d.wasSelected) {
        const ids = actions.selection();
        if (d.toggle) actions.select(ids.filter((id) => id !== d.hit));
        else if (ids.length > 1) actions.select([d.hit]);
      }
      return;
    }
    const before = host.built();
    try {
      if (d.kind === 'move') {
        if (Math.abs(d.dx) >= 0.5 || Math.abs(d.dy) >= 0.5) await actions.move(d.dx, d.dy);
      } else if (d.kind === 'turn') {
        if (Math.abs(d.degrees) >= 0.05) await actions.rotate(d.degrees);
      } else {
        await actions.lift(d.ids, d.elevation);
      }
    } finally {
      // The new plan rebuilds the room; if nothing changed (refused, or
      // no-op), put the models back where they were.
      if (host.built() === before && preview) setPreview([], null);
    }
  };

  const onUp = (e: PointerEvent) => void finish(e, false);
  const onCancel = (e: PointerEvent) => void finish(e, true);
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Space') space = e.type === 'keydown';
    if (e.type === 'keydown' && e.key === 'Escape' && drag) {
      drag = null;
      controls.enabled = true;
      setPreview([], null);
      actions.readout(null);
    }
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
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  controls.addEventListener('change', onCamera);

  return {
    rebuilt(planScene) {
      drag = null;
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
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      controls.removeEventListener('change', onCamera);
      handles.removeFromParent();
      for (const g of [ringGeo, ringHitGeo, knobGeo, shaftGeo, headGeo, tailGeo, liftHitGeo]) g.dispose();
      handleMat.dispose();
      handleHot.dispose();
      (ringHit.material as THREE.Material).dispose();
      (liftHit.material as THREE.Material).dispose();
    },
  };
}
