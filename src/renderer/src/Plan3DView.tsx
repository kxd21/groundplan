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
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import type { Scene } from '../../format/scene.js';
import { UNITS_PER_INCH } from '../../format/units.js';
import { castsShadow, FT, IN, Kit, materialFor, type BuiltModel } from './gear3d/kit.js';
import { readRoom, type Item3D, type Room3D } from './gear3d/placement.js';
import { buildGear, drapeScreen, drapeSection, heightFromName } from './gear3d/recipes.js';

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

function modelKey(it: Item3D): string {
  if (it.kind === 'generic') return `generic#${it.id}`;
  const r = (v: number) => Math.round(v * M * 100);
  return `${it.kind}|${it.name}|${r(it.w)}|${r(it.d)}`;
}

function buildModel(it: Item3D, trim: number): BuiltModel | null {
  const kit = new Kit();
  const phi = facingAngle(it);
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  const ok = buildGear(kit, {
    name: it.name,
    w: it.w * M,
    d: it.d * M,
    trim,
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

function buildScene(room: Room3D, ceilingUnits: number, paper: boolean, hidden?: ReadonlySet<number>): Built {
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
  const addWallPiece = (ax: number, az: number, bx: number, bz: number, t: number, y0: number, y1: number, cuttable: boolean) => {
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
      // Outward normal: away from the room centre.
      const n = new THREE.Vector3(-(bz - az), 0, bx - ax).normalize();
      if (n.dot(new THREE.Vector3(mid.x - cx, 0, mid.z - cz)) < 0) n.negate();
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
      if (g0 > from) addWallPiece(...at(from), ...at(g0), t, 0, ceiling, true);
      addWallPiece(...at(g0), ...at(g1), t, doorHead, ceiling, true);
      from = Math.max(from, g1);
    }
    if (from < 1) addWallPiece(...at(from), ...at(1), t, 0, ceiling, true);
  }

  // Items.
  const visible = room.items.filter((it) => !hidden?.has(it.id));
  const risers = visible.filter((it) => it.kind === 'riser');
  const deckUnder = (it: Item3D): number => {
    if (it.kind === 'riser' || it.kind === 'stairs' || it.kind === 'truss' || it.kind === 'truss-base') return 0;
    let top = 0;
    for (const r of risers) {
      if (r.id !== it.id && insideRect(r, it.x, it.y)) top = Math.max(top, heightFromName(r.name) ?? 24 * IN);
    }
    return top;
  };

  const groups = new Map<string, Item3D[]>();
  for (const it of visible) {
    const key = modelKey(it);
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
    const model = buildModel(first, trim);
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
    const named = run.sectionNames.map((n) => heightFromName(n)).find((v) => v != null) ?? null;
    const openings = run.openings.map((o) => ({
      at: o.at * M,
      width: o.width * M,
      bottom: o.bottom * M,
      top: o.top * M,
    }));
    const tallestScreen = openings.reduce((t, o) => Math.max(t, o.top), 0);
    const h = Math.min(Math.max(named ?? 8 * FT, tallestScreen + 1 * FT), ceiling - 1 * FT);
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

export function Plan3DView({ scene: planScene, ceiling, paper, selectedIds, onSelect, hiddenIds }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [wallMode, setWallMode] = useState<WallMode>('auto');
  const stateRef = useRef<{
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    env: THREE.Texture;
    built: Built | null;
    selection: THREE.Box3Helper[];
    request: () => void;
    fit: () => void;
  } | null>(null);
  const wallModeRef = useRef(wallMode);
  wallModeRef.current = wallMode;
  const [failed, setFailed] = useState<string | null>(null);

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
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 2000);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.screenSpacePanning = true;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 0.6;

    // Draw only when something changed, and keep drawing just long enough
    // for the camera's easing to come to rest.
    let frame = 0;
    let settle = 0;
    let drawing = false;
    const draw = () => {
      frame = 0;
      const st = stateRef.current;
      if (!st || !st.built) return;
      drawing = true;
      const moving = controls.update();
      drawing = false;
      updateWalls(st.built, camera, wallModeRef.current);
      renderer.render(st.built.scene, camera);
      if (moving || settle-- > 0) frame = requestAnimationFrame(draw);
    };
    const request = () => {
      // The controls report their own easing as a change; that must not
      // restart the countdown or the view never rests.
      if (!drawing) settle = 2;
      if (!frame) frame = requestAnimationFrame(draw);
    };
    controls.addEventListener('change', request);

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

    stateRef.current = { renderer, camera, controls, env, built: null, selection: [], request, fit };
    // Development builds expose the camera so screenshot scripts can frame a shot.
    if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) (window as unknown as { __plan3d?: unknown }).__plan3d = { camera, controls, request };
    resize();
    return () => {
      ro.disconnect();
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
    st.built?.dispose();
    st.built = built;
    st.selection = [];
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
      st.selection.push(helper);
    }
    st.request();
  }, [selectedIds, planScene, ceiling, paper, hiddenIds]);

  useEffect(() => {
    stateRef.current?.request();
  }, [wallMode]);

  const down = useRef<{ x: number; y: number } | null>(null);

  return (
    <div className="plan-3d" ref={wrapRef} role="application" aria-label="3D view of the plan">
      <canvas
        ref={canvasRef}
        onPointerDown={(e) => {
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
        <button type="button" className="plan-3d-fit" onClick={() => stateRef.current?.fit()} title="Fit the room (double-click)">
          Fit
        </button>
      </div>
    </div>
  );
}

function updateWalls(built: Built, camera: THREE.PerspectiveCamera, mode: WallMode): void {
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
      w.mesh.visible = !low;
      continue;
    }
    w.mesh.scale.y = low ? Math.min(LOW_WALL, full) : full;
  }
}
