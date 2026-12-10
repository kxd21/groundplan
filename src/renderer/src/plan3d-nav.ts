/**
 * Getting around the 3D view with a trackpad, a mouse or the keyboard.
 *
 * Trackpad (Mac and Windows precision touchpads):
 *   two-finger scroll  pans the plan
 *   pinch              zooms toward the pointer (browsers send it as ctrl+wheel)
 *   Shift or Option + two-finger scroll   turns (sideways) and tilts (up and down)
 *   click-drag         turns (OrbitControls); right-, middle-, Shift- or
 *                      Space-drag pans, holding the grabbed spot under the pointer
 * Mouse wheel zooms toward the pointer. Keys: arrows pan, Shift+arrows turn
 * and tilt, + and - zoom, 0 fits.
 *
 * OrbitControls still handles dragging and touch; this takes over the wheel
 * so a trackpad scroll moves the plan instead of zooming it.
 */
import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface NavTarget {
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  request: () => void;
  /** Called when a gesture starts and when it ends (for the fast-draw mode). */
  moving?: (on: boolean) => void;
  /** The scene point under a screen point (NDC), for grabbing what is clicked. */
  pick?: (ndc: THREE.Vector2) => THREE.Vector3 | null;
}

/**
 * Pans so that the point on the level plane at `planeY` under `from` (NDC)
 * ends up under `to`: the plan follows the pointer exactly at any zoom.
 * Returns false when either ray misses the plane (looking at the horizon).
 */
export function panGrab(nav: NavTarget, from: THREE.Vector2, to: THREE.Vector2, planeY: number): boolean {
  const { camera, controls } = nav;
  camera.updateMatrixWorld();
  const plane = new THREE.Plane(UP, -planeY);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(from, camera);
  const a = ray.ray.intersectPlane(plane, new THREE.Vector3());
  ray.setFromCamera(to, camera);
  const b = ray.ray.intersectPlane(plane, new THREE.Vector3());
  if (!a || !b) return false;
  const move = a.sub(b);
  move.y = 0;
  // Near the horizon a pixel covers a long way: keep one step sane.
  const dist = camera.position.distanceTo(controls.target);
  const far = Math.max(dist, Math.abs(camera.position.y - planeY)) * 1.5;
  if (move.length() > far) move.setLength(far);
  camera.position.add(move);
  controls.target.add(move);
  return true;
}

const UP = new THREE.Vector3(0, 1, 0);

/** True for a notched mouse wheel rather than a trackpad's smooth deltas. */
export function isMouseWheel(e: Pick<WheelEvent, 'deltaMode' | 'deltaX' | 'deltaY'>): boolean {
  if (e.deltaMode !== 0) return true; // lines or pages: a wheel
  if (e.deltaX !== 0) return false; // sideways motion: a trackpad
  const y = Math.abs(e.deltaY);
  // Wheels send whole steps of 100 or 120 (or 53 on some Linux setups).
  return y >= 50 && Number.isInteger(e.deltaY) && (y % 120 === 0 || y % 100 === 0 || y % 53 === 0);
}

/** Moves camera and target together across the screen by pixels. */
export function panBy(nav: NavTarget, dx: number, dy: number, height: number): void {
  const { camera, controls } = nav;
  const dist = camera.position.distanceTo(controls.target);
  // Pixels to metres at the target's distance, so the plan follows the fingers.
  const perPx = (2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, height);
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
  // Up on screen slides along the floor, so pans stay level and the plan
  // keeps its height. A floor seen at a low angle is foreshortened, so the
  // slide is longer, enough for the plan to stay under the fingers.
  right.y = 0;
  right.normalize();
  const forward = new THREE.Vector3().crossVectors(right, UP).normalize();
  const elevation = Math.abs(new THREE.Vector3().setFromMatrixColumn(camera.matrix, 2).y);
  const move = right.multiplyScalar(-dx * perPx).addScaledVector(forward, (-dy * perPx) / Math.max(elevation, 0.3));
  camera.position.add(move);
  controls.target.add(move);
}

/** Turns about the target: `yaw` sideways and `pitch` up and down, in radians. */
export function orbitBy(nav: NavTarget, yaw: number, pitch: number): void {
  const { camera, controls } = nav;
  const offset = camera.position.clone().sub(controls.target);
  const s = new THREE.Spherical().setFromVector3(offset);
  s.theta += yaw;
  s.phi = THREE.MathUtils.clamp(s.phi + pitch, Math.max(0.01, controls.minPolarAngle), Math.min(Math.PI - 0.01, controls.maxPolarAngle));
  offset.setFromSpherical(s);
  camera.position.copy(controls.target).add(offset);
  camera.lookAt(controls.target);
}

/**
 * Zooms by `factor` (below 1 moves in) toward a screen point: the spot under
 * the pointer stays under it, as in Maps and Figma.
 */
export function zoomAt(nav: NavTarget, factor: number, ndc: THREE.Vector2 | null): void {
  const { camera, controls } = nav;
  const dist = camera.position.distanceTo(controls.target);
  const next = THREE.MathUtils.clamp(dist * factor, controls.minDistance, controls.maxDistance);
  const k = next / dist;
  let focus = controls.target.clone();
  if (ndc) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const ground = new THREE.Plane(UP, -controls.target.y);
    const hit = ray.ray.intersectPlane(ground, new THREE.Vector3());
    if (hit && hit.distanceTo(camera.position) < dist * 6) focus = hit;
  }
  // Scale camera and target about the focus point.
  camera.position.sub(focus).multiplyScalar(k).add(focus);
  controls.target.sub(focus).multiplyScalar(k).add(focus);
}

/** Wires the wheel and keys. Returns a function that removes them. */
export function attachNav(canvas: HTMLCanvasElement, nav: NavTarget, fit: () => void): () => void {
  let idle = 0;
  const touched = () => {
    if (!idle) nav.moving?.(true);
    window.clearTimeout(idle);
    idle = window.setTimeout(() => {
      idle = 0;
      nav.moving?.(false);
    }, 140);
    nav.controls.update();
    nav.request();
  };

  const onWheel = (e: WheelEvent) => {
    // Ours, not OrbitControls' (which would zoom on every trackpad scroll).
    e.preventDefault();
    e.stopImmediatePropagation();
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1;
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    if (e.ctrlKey) {
      // Pinch (and Ctrl+wheel): pinch deltas are small, so scale them up.
      zoomAt(nav, Math.exp(dy * 0.01), ndc);
    } else if (e.shiftKey || e.altKey) {
      // Shift turns the scroll sideways on some systems; take whichever moved.
      const sideways = e.shiftKey && dx === 0 ? dy : dx;
      const updown = e.shiftKey && dx === 0 ? 0 : dy;
      orbitBy(nav, -sideways * 0.005, -updown * 0.005);
    } else if (isMouseWheel(e)) {
      zoomAt(nav, Math.exp(Math.sign(dy) * Math.min(Math.abs(dy), 240) * 0.0018), ndc);
    } else {
      const to = new THREE.Vector2(ndc.x - (2 * dx) / rect.width, ndc.y + (2 * dy) / rect.height);
      if (!panGrab(nav, ndc, to, nav.controls.target.y)) panBy(nav, -dx, -dy, rect.height);
    }
    touched();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey) return;
    const h = canvas.getBoundingClientRect().height;
    const step = e.altKey ? 10 : 60;
    let used = true;
    switch (e.key) {
      case 'ArrowLeft':
        if (e.shiftKey) orbitBy(nav, 0.12, 0);
        else panBy(nav, step, 0, h);
        break;
      case 'ArrowRight':
        if (e.shiftKey) orbitBy(nav, -0.12, 0);
        else panBy(nav, -step, 0, h);
        break;
      case 'ArrowUp':
        if (e.shiftKey) orbitBy(nav, 0, -0.08);
        else panBy(nav, 0, step, h);
        break;
      case 'ArrowDown':
        if (e.shiftKey) orbitBy(nav, 0, 0.08);
        else panBy(nav, 0, -step, h);
        break;
      case '+':
      case '=':
        zoomAt(nav, 0.8, null);
        break;
      case '-':
      case '_':
        zoomAt(nav, 1.25, null);
        break;
      case '0':
        fit();
        return void e.preventDefault();
      default:
        used = false;
    }
    if (used) {
      e.preventDefault();
      touched();
    }
  };

  // Drag panning is ours too, so the grabbed spot stays under the pointer
  // (OrbitControls pans by the distance to its target, which is wrong for
  // anything nearer or farther than that).
  let space = false;
  let drag: { id: number; last: THREE.Vector2; planeY: number } | null = null;
  const ndcOf = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  };
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const pans = e.button === 1 || e.button === 2 || (e.button === 0 && (e.shiftKey || space));
    if (!pans) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const at = ndcOf(e);
    const hit = nav.pick?.(at) ?? null;
    drag = { id: e.pointerId, last: at, planeY: hit ? hit.y : nav.controls.target.y };
    canvas.setPointerCapture(e.pointerId);
    nav.moving?.(true);
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.stopImmediatePropagation();
    const at = ndcOf(e);
    if (!panGrab(nav, drag.last, at, drag.planeY)) {
      const rect = canvas.getBoundingClientRect();
      panBy(nav, ((at.x - drag.last.x) * rect.width) / 2, (-(at.y - drag.last.y) * rect.height) / 2, rect.height);
    }
    drag.last = at;
    nav.controls.update();
    nav.request();
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.stopImmediatePropagation();
    drag = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    nav.moving?.(false);
  };
  const onContext = (e: MouseEvent) => e.preventDefault();
  const onSpace = (e: KeyboardEvent) => {
    if (e.code === 'Space') space = e.type === 'keydown';
  };

  canvas.addEventListener('wheel', onWheel, { passive: false, capture: true });
  canvas.addEventListener('keydown', onKey);
  canvas.addEventListener('pointerdown', onDown, { capture: true });
  canvas.addEventListener('pointermove', onMove, { capture: true });
  canvas.addEventListener('pointerup', onUp, { capture: true });
  canvas.addEventListener('pointercancel', onUp, { capture: true });
  canvas.addEventListener('contextmenu', onContext);
  window.addEventListener('keydown', onSpace);
  window.addEventListener('keyup', onSpace);
  return () => {
    canvas.removeEventListener('wheel', onWheel, { capture: true });
    canvas.removeEventListener('keydown', onKey);
    canvas.removeEventListener('pointerdown', onDown, { capture: true });
    canvas.removeEventListener('pointermove', onMove, { capture: true });
    canvas.removeEventListener('pointerup', onUp, { capture: true });
    canvas.removeEventListener('pointercancel', onUp, { capture: true });
    canvas.removeEventListener('contextmenu', onContext);
    window.removeEventListener('keydown', onSpace);
    window.removeEventListener('keyup', onSpace);
    window.clearTimeout(idle);
  };
}

/** Preset camera directions: from the audience, from above, from each side. */
export type ViewPreset = 'front' | 'top' | 'left' | 'right';

export function presetDirection(preset: ViewPreset, audienceToStage: THREE.Vector2): THREE.Vector3 {
  // `audienceToStage` is the "view from" direction (target to camera, on the floor).
  const back = new THREE.Vector3(audienceToStage.x, 0, audienceToStage.y).normalize();
  const side = new THREE.Vector3().crossVectors(UP, back).normalize();
  switch (preset) {
    case 'top':
      return back.clone().multiplyScalar(0.02).add(UP).normalize();
    case 'left':
      return side.clone().multiplyScalar(-1).add(new THREE.Vector3(0, 0.45, 0)).normalize();
    case 'right':
      return side.clone().add(new THREE.Vector3(0, 0.45, 0)).normalize();
    default:
      return back.clone().add(new THREE.Vector3(0, 0.35, 0)).normalize();
  }
}
