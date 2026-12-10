/**
 * One piece of inventory in 3D, built from the same gear recipe the plan's 3D
 * view uses, on a small floor you can turn and zoom.
 *
 * Lazy-loaded (three.js is large) by ItemViews.
 */

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { releaseContext, softwareRenderer } from './gear3d/software-gl.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import { UNITS_PER_INCH } from '../../format/constants.js';
import { IN, Kit, materialFor } from './gear3d/kit.js';
import { buildGear } from './gear3d/recipes.js';

const M = IN / UNITS_PER_INCH;

interface Props {
  name: string;
  /** Footprint across the front, logical units. */
  width: number;
  /** Footprint front to back, logical units. */
  depth: number;
  outline?: Array<[number, number]>;
  dark: boolean;
}

export function ItemPreview3D({ name, width, depth, outline, dark }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // Bumped when graphics come back after a reset, to build the preview again.
  const [glEpoch, setGlEpoch] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    } catch (err) {
      setFailed(err instanceof Error ? err.message : String(err));
      return;
    }
    const software = softwareRenderer(renderer);
    renderer.setPixelRatio(software ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = !software;
    const onLost = (e: Event) => e.preventDefault();
    const onRestored = () => setGlEpoch((n) => n + 1);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(dark ? '#141416' : '#f4f4f5');
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.environment = env;

    const disposables: Array<{ dispose: () => void }> = [env];
    const kit = new Kit();
    const w = Math.max(width, UNITS_PER_INCH) * M;
    const d = Math.max(depth, UNITS_PER_INCH) * M;
    const ok = buildGear(kit, { name, w, d, outline: outline?.map(([x, y]) => [x * M, -y * M] as [number, number]) });
    const box = new THREE.Box3();
    if (ok && kit.parts.length) {
      const model = kit.build();
      box.copy(model.box);
      for (const piece of model.pieces) {
        const mesh = new THREE.Mesh(piece.geometry, materialFor(piece.material));
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        scene.add(mesh);
        disposables.push(piece.geometry);
      }
    } else {
      // Nothing in the recipes: a plain block the size of the footprint.
      const g = new THREE.BoxGeometry(w, Math.min(w, d, 0.9), d);
      g.translate(0, Math.min(w, d, 0.9) / 2, 0);
      const mesh = new THREE.Mesh(g, materialFor('matte:grey'));
      mesh.castShadow = true;
      scene.add(mesh);
      g.computeBoundingBox();
      box.copy(g.boundingBox!);
      disposables.push(g);
    }

    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const r = Math.max(0.4, size.length() / 2);

    const floorG = new THREE.CircleGeometry(r * 14, 64);
    floorG.rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(
      floorG,
      new THREE.MeshStandardMaterial({ color: dark ? '#202024' : '#e6e6e8', roughness: 0.95 }),
    );
    floor.receiveShadow = true;
    scene.add(floor);
    disposables.push(floorG, floor.material as THREE.Material);

    const hemi = new THREE.HemisphereLight('#eef3fa', '#b9ab96', 0.7);
    const sun = new THREE.DirectionalLight('#fff3e2', 2);
    sun.castShadow = true;
    sun.position.set(centre.x - r * 2, centre.y + r * 4, centre.z + r * 2.5);
    sun.target.position.copy(centre);
    sun.shadow.mapSize.set(1024, 1024);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -r * 2;
    cam.right = cam.top = r * 2;
    cam.near = 0.1;
    cam.far = r * 12;
    scene.add(hemi, sun, sun.target);

    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 200);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !software;
    controls.target.copy(centre);
    controls.maxPolarAngle = Math.PI * 0.495;
    const dist = r / Math.tan((35 * Math.PI) / 360) * 1.25;
    // Three-quarter view from the front left, a little above.
    camera.position.copy(centre).add(new THREE.Vector3(-0.55, 0.45, 0.7).normalize().multiplyScalar(dist));
    controls.minDistance = r * 0.6;
    controls.maxDistance = dist * 4;

    let frame = 0;
    let settle = 0;
    const draw = () => {
      frame = 0;
      const moving = controls.update();
      renderer.render(scene, camera);
      if (moving || settle-- > 0) frame = requestAnimationFrame(draw);
    };
    const request = () => {
      settle = 2;
      if (!frame) frame = requestAnimationFrame(draw);
    };
    controls.addEventListener('change', request);

    const resize = () => {
      const { clientWidth, clientHeight } = canvas;
      if (!clientWidth || !clientHeight) return;
      renderer.setSize(clientWidth, clientHeight, false);
      camera.aspect = clientWidth / clientHeight;
      camera.updateProjectionMatrix();
      request();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      controls.dispose();
      for (const d of disposables) d.dispose();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      renderer.dispose();
      releaseContext(renderer, canvas);
    };
  }, [name, width, depth, outline, dark, glEpoch]);

  if (failed) return <p className="hint item-view-empty">3D is not available here: {failed}</p>;
  return <canvas ref={canvasRef} className="item-view-3d" aria-label={`3D view of ${name}. Drag to turn, scroll to zoom.`} />;
}

export default ItemPreview3D;
