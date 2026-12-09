/**
 * A small kit for building gear models out of primitives.
 *
 * Gear in Groundplan has no model files. Each kind of gear is a recipe
 * (recipes.ts) that calls this kit: rounded boxes, cylinders, rods, cushions,
 * extruded outlines, and helpers to group, mirror and repeat them. The kit
 * collects every part in the item's own frame and merges them by material, so
 * a 300-chair ballroom costs a handful of draw calls per chair *kind*, not per
 * chair.
 *
 * Frame: metres, y up, the footprint centred on the origin at floor level.
 * +z is the item's front (the way a chair faces, the side a speaker plays to).
 *
 * The idea of describing gear as code, with materials named "kind:colour",
 * comes from the Office Designer artifact Prince shared. This is our own
 * implementation in TypeScript, not a copy of its minified code.
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** One inch, in metres. Recipes are written in inches and feet like the gear. */
export const IN = 0.0254;
export const FT = 12 * IN;

export type MaterialKind =
  | 'matte' // painted or powder-coated
  | 'satin' // plastic cabinets, laminate
  | 'metal' // aluminium, chrome, steel
  | 'fabric' // linen, velour, upholstery
  | 'carpet' // stage decks
  | 'wood'
  | 'rubber'
  | 'glass'
  | 'screen' // projection surfaces, a touch self-lit
  | 'glow'; // lamps and LEDs

/** "kind:colour", for example "fabric:#f4f1ea" or "metal:silver". */
export type MaterialName = string;

const NAMED: Record<string, string> = {
  black: '#1b1c1e',
  ink: '#0e0f11',
  charcoal: '#2e3033',
  graphite: '#45484d',
  grey: '#8a8f96',
  silver: '#c9ccd1',
  chrome: '#dfe2e6',
  aluminium: '#b9bdc3',
  white: '#f2f2ef',
  linen: '#f3f0e8',
  ivory: '#ece4d2',
  gold: '#c8a25a',
  walnut: '#6b4a32',
  oak: '#b48a5a',
  maple: '#d2b07e',
  velour: '#141416',
  carpet: '#3a3c40',
  screen: '#f7f7f4',
  lamp: '#fff3d6',
  red: '#b3332b',
  amber: '#ffb347',
  skin: '#c99a7a',
  blue: '#3b5f8f',
};

export function colourOf(name: string): string {
  return NAMED[name] ?? name;
}

interface Part {
  geometry: THREE.BufferGeometry;
  material: MaterialName;
}

export interface Placement {
  /** Offset in the current frame, metres. */
  at?: [number, number, number];
  /** Turn in degrees about x, y, z (applied y, then x, then z). */
  rot?: [number, number, number];
  /** Shorthand for a turn about y, degrees. */
  ry?: number;
  mat?: MaterialName;
}

const DEG = Math.PI / 180;

function placementMatrix(p: Placement = {}): THREE.Matrix4 {
  const at = p.at ?? [0, 0, 0];
  const rot = p.rot ?? [0, p.ry ?? 0, 0];
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG, 'YXZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(at[0], at[1], at[2]), q, new THREE.Vector3(1, 1, 1));
}

export class Kit {
  readonly parts: Part[] = [];
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  private material: MaterialName = 'matte:grey';

  private get top(): THREE.Matrix4 {
    return this.stack[this.stack.length - 1]!;
  }

  /** Runs `fn` with a nested frame (offset, turn, default material). */
  group(p: Placement, fn: (k: Kit) => void): this {
    this.stack.push(this.top.clone().multiply(placementMatrix(p)));
    const before = this.material;
    if (p.mat) this.material = p.mat;
    try {
      fn(this);
    } finally {
      this.stack.pop();
      this.material = before;
    }
    return this;
  }

  /** Runs `fn` twice: as is, then mirrored left to right. */
  mirrorX(fn: (k: Kit, side: 1 | -1) => void): this {
    fn(this, 1);
    this.stack.push(this.top.clone().multiply(new THREE.Matrix4().makeScale(-1, 1, 1)));
    try {
      fn(this, -1);
    } finally {
      this.stack.pop();
    }
    return this;
  }

  /** `count` copies spaced by `step`, centred on the current origin. */
  array(count: number, step: [number, number, number], fn: (k: Kit, i: number) => void): this {
    const mid = (count - 1) / 2;
    for (let i = 0; i < count; i++) {
      this.group({ at: [(i - mid) * step[0], (i - mid) * step[1], (i - mid) * step[2]] }, (k) => fn(k, i));
    }
    return this;
  }

  /** `count` copies on a circle of `radius`, each turned to face outwards. */
  ring(count: number, radius: number, fn: (k: Kit, i: number) => void, startDeg = 0): this {
    for (let i = 0; i < count; i++) {
      const a = startDeg + (360 * i) / count;
      this.group({ at: [Math.sin(a * DEG) * radius, 0, Math.cos(a * DEG) * radius], ry: a }, (k) => fn(k, i));
    }
    return this;
  }

  mat(name: MaterialName): this {
    this.material = name;
    return this;
  }

  private add(geometry: THREE.BufferGeometry, p: Placement): this {
    const m = this.top.clone().multiply(placementMatrix(p));
    geometry.applyMatrix4(m);
    // A mirrored frame turns faces inside out; flip them back.
    if (m.determinant() < 0) flipWinding(geometry);
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    this.parts.push({ geometry: geometry.index ? geometry.toNonIndexed() : geometry, material: p.mat ?? this.material });
    return this;
  }

  /** Box standing on y = 0, edges rounded by `r` (auto when omitted). */
  box(w: number, h: number, d: number, p: Placement & { r?: number } = {}): this {
    const small = Math.min(w, h, d);
    const r = Math.min(p.r ?? Math.min(0.012, Math.max(0.002, small * 0.15)), small / 2 - 1e-4);
    const g = r > 0.0008 && small > 0.008 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
    g.translate(0, h / 2, 0);
    return this.add(g, p);
  }

  /** Upright cylinder standing on y = 0; `r2` makes the top a different radius. */
  cyl(r: number, h: number, p: Placement & { r2?: number; seg?: number; open?: boolean } = {}): this {
    const seg = p.seg ?? segmentsFor(Math.max(r, p.r2 ?? r));
    const g = new THREE.CylinderGeometry(p.r2 ?? r, r, h, seg, 1, !!p.open);
    g.translate(0, h / 2, 0);
    return this.add(g, p);
  }

  /** A round bar from point a to point b. */
  rod(a: [number, number, number], b: [number, number, number], r: number, p: Placement = {}): this {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    if (len < 1e-5) return this;
    const g = new THREE.CylinderGeometry(r, r, len, r < 0.01 ? 6 : 10, 1, false);
    const dir = vb.clone().sub(va).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    g.applyQuaternion(q);
    const mid = va.add(vb).multiplyScalar(0.5);
    g.translate(mid.x, mid.y, mid.z);
    return this.add(g, p);
  }

  /** Bars through a list of points. */
  tube(points: Array<[number, number, number]>, r: number, p: Placement = {}): this {
    for (let i = 0; i + 1 < points.length; i++) this.rod(points[i]!, points[i + 1]!, r, p);
    return this;
  }

  sphere(r: number, p: Placement & { squash?: number } = {}): this {
    const g = new THREE.SphereGeometry(r, segmentsFor(r), Math.max(6, Math.ceil(segmentsFor(r) * 0.6)));
    g.scale(1, p.squash ?? 1, 1);
    g.translate(0, r * (p.squash ?? 1), 0);
    return this.add(g, p);
  }

  /**
   * A padded block: a box whose faces bulge like an upholstered seat.
   * `puff` near 2 is a pillow, near 8 a firm cushion.
   */
  cushion(w: number, h: number, d: number, p: Placement & { puff?: number } = {}): this {
    const n = p.puff ?? 4;
    const g = new THREE.BoxGeometry(2, 2, 2, 8, 4, 8);
    const pos = g.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const len = Math.pow(Math.abs(x) ** n + Math.abs(y) ** n + Math.abs(z) ** n, 1 / n) || 1;
      pos.setXYZ(i, ((x / len) * w) / 2, ((y / len) * h) / 2 + h / 2, ((z / len) * d) / 2);
    }
    g.deleteAttribute('normal');
    g.computeVertexNormals();
    return this.add(g, p);
  }

  /**
   * An outline in the floor plane (x, z), extruded upwards by `h`.
   * Holes are outlines too.
   */
  slab(outline: Array<[number, number]>, h: number, p: Placement & { holes?: Array<Array<[number, number]>> } = {}): this {
    const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
    for (const hole of p.holes ?? []) shape.holes.push(new THREE.Path(hole.map(([x, z]) => new THREE.Vector2(x, -z))));
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 12 });
    g.rotateX(-Math.PI / 2);
    return this.add(g, p);
  }

  /** A shape of revolution from [radius, height] pairs. */
  lathe(profile: Array<[number, number]>, p: Placement & { seg?: number } = {}): this {
    const g = new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(Math.max(1e-4, r), y)),
      p.seg ?? segmentsFor(Math.max(...profile.map(([r]) => r))),
    );
    return this.add(g, p);
  }

  /**
   * A hanging cloth: a sheet `w` wide and `h` tall in the x/y plane, its
   * bottom at y = 0, gathered into `folds` soft pleats `depth` deep.
   */
  drape(w: number, h: number, p: Placement & { folds?: number; depth?: number } = {}): this {
    const folds = p.folds ?? Math.max(2, Math.round(w / 0.25));
    const depth = p.depth ?? 0.05;
    const cols = folds * 8;
    const g = new THREE.PlaneGeometry(w, h, cols, 2);
    const pos = g.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setZ(i, Math.sin(((x + w / 2) / w) * folds * Math.PI * 2) * depth * 0.5);
    }
    g.translate(0, h / 2, 0);
    g.computeVertexNormals();
    return this.add(g, p);
  }

  /**
   * A round cloth falling from a table top: radius `r` at the top edge, `h`
   * tall, flaring a little and gathering into `folds` soft pleats towards
   * the floor. Closed by a flat top.
   */
  skirt(r: number, h: number, p: Placement & { folds?: number; depth?: number; flare?: number } = {}): this {
    const folds = p.folds ?? Math.max(12, Math.round((Math.PI * 2 * r) / 0.22));
    const depth = p.depth ?? 0.018;
    const flare = p.flare ?? 0.03;
    const seg = folds * 6;
    const rows = 10;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= rows; j++) {
      const t = j / rows; // 0 at the floor, 1 at the top edge
      const y = t * h;
      // Pleats fade out towards the top, where the cloth is pulled flat.
      const amp = depth * Math.pow(1 - t, 0.8);
      const rr = r + flare * Math.pow(1 - t, 1.5);
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const wave = Math.sin(a * folds) * amp;
        pos.push(Math.sin(a) * (rr + wave), y, Math.cos(a) * (rr + wave));
      }
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < seg; i++) {
        const a = j * (seg + 1) + i;
        const b = a + seg + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.add(g, p);
    // Rolled edge and flat top.
    this.cyl(r + 0.004, 0.012, { ...p, at: addAt(p.at, [0, h - 0.012, 0]), seg: 64 });
    return this;
  }

  /** Four legs under a top `w` by `d`, `h` tall, inset from the corners. */
  legs(w: number, d: number, h: number, p: Placement & { r?: number; inset?: number; square?: boolean } = {}): this {
    const inset = p.inset ?? 0.04;
    const r = p.r ?? 0.015;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const at: [number, number, number] = [sx * (w / 2 - inset), 0, sz * (d / 2 - inset)];
        if (p.square) this.box(r * 2, h, r * 2, { ...p, at, r: 0.002 });
        else this.cyl(r, h, { ...p, at, seg: 10 });
      }
    }
    return this;
  }

  /** A three-legged stand to `top`, legs spread `spread` across. */
  tripod(top: number, spread: number, p: Placement = {}): this {
    return this.group(p, (k) => {
      const collar = Math.min(top * 0.42, 0.8);
      k.cyl(0.018, top, { mat: 'metal:black' });
      k.cyl(0.03, 0.08, { at: [0, collar - 0.04, 0], mat: 'matte:black' });
      for (let i = 0; i < 3; i++) {
        const a = (i * 120 + 60) * DEG;
        const foot: [number, number, number] = [Math.sin(a) * spread / 2, 0, Math.cos(a) * spread / 2];
        k.rod([0, collar, 0], foot, 0.012, { mat: 'metal:black' });
        k.rod([0, collar * 0.6, 0], [foot[0] * 0.45, collar * 0.15, foot[2] * 0.45], 0.007, { mat: 'metal:black' });
        k.cyl(0.02, 0.012, { at: foot, mat: 'rubber:black' });
      }
    });
  }

  /** Merges the parts by material into one geometry each. */
  build(): BuiltModel {
    const byMat = new Map<MaterialName, THREE.BufferGeometry[]>();
    const box = new THREE.Box3();
    for (const part of this.parts) {
      for (const name of ['uv', 'uv1', 'uv2'] as const) if (part.geometry.attributes[name]) part.geometry.deleteAttribute(name);
      part.geometry.computeBoundingBox();
      box.union(part.geometry.boundingBox!);
      const list = byMat.get(part.material) ?? [];
      list.push(part.geometry);
      byMat.set(part.material, list);
    }
    const pieces: BuiltModel['pieces'] = [];
    for (const [material, list] of byMat) {
      const merged = list.length === 1 ? list[0]! : mergeGeometries(list, false);
      if (!merged) continue;
      if (list.length > 1) list.forEach((g) => g.dispose());
      merged.computeBoundingSphere();
      pieces.push({ material, geometry: merged });
    }
    return { pieces, box };
  }
}

export interface BuiltModel {
  pieces: Array<{ material: MaterialName; geometry: THREE.BufferGeometry }>;
  /** Bounds in the item's own frame. */
  box: THREE.Box3;
}

function addAt(at: [number, number, number] | undefined, d: [number, number, number]): [number, number, number] {
  const a = at ?? [0, 0, 0];
  return [a[0] + d[0], a[1] + d[1], a[2] + d[2]];
}

function segmentsFor(r: number): number {
  return Math.max(10, Math.min(40, Math.round(r * 120)));
}

function flipWinding(g: THREE.BufferGeometry): void {
  const index = g.index;
  if (index) {
    const a = index.array as Uint16Array | Uint32Array;
    for (let i = 0; i + 2 < a.length; i += 3) {
      const t = a[i + 1]!;
      a[i + 1] = a[i + 2]!;
      a[i + 2] = t;
    }
    index.needsUpdate = true;
  } else {
    const pos = g.attributes.position!;
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const x = pos.getX(i + 1);
      const y = pos.getY(i + 1);
      const z = pos.getZ(i + 1);
      pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
      pos.setXYZ(i + 2, x, y, z);
    }
  }
  if (g.attributes.normal) {
    g.deleteAttribute('normal');
  }
  g.computeVertexNormals();
}

/* ------------------------------------------------------------------ */
/* Materials                                                            */
/* ------------------------------------------------------------------ */

const NOISE_GLSL = /* glsl */ `
varying vec3 vGearPos;
float gearHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float gearNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(gearHash(i + vec3(0,0,0)), gearHash(i + vec3(1,0,0)), f.x),
                 mix(gearHash(i + vec3(0,1,0)), gearHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(gearHash(i + vec3(0,0,1)), gearHash(i + vec3(1,0,1)), f.x),
                 mix(gearHash(i + vec3(0,1,1)), gearHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

const DETAIL: Partial<Record<MaterialKind, string>> = {
  // Weave: fine cross-hatch plus slow blotches, so linen and velour read as cloth.
  fabric: `float n1 = gearNoise(vGearPos * 420.0); float n2 = gearNoise(vGearPos * 9.0);
    diffuseColor.rgb *= 0.93 + 0.06 * n1 + 0.05 * n2;`,
  carpet: `float n1 = gearNoise(vGearPos * 260.0); float n2 = gearNoise(vGearPos * 3.0);
    diffuseColor.rgb *= 0.9 + 0.12 * n1 + 0.06 * n2;`,
  // Grain: stretched noise along x.
  wood: `float g = gearNoise(vec3(vGearPos.x * 6.0, vGearPos.y * 90.0, vGearPos.z * 90.0));
    float r = sin((vGearPos.y + vGearPos.z) * 140.0 + g * 6.0) * 0.5 + 0.5;
    diffuseColor.rgb *= 0.86 + 0.1 * g + 0.06 * r;`,
  matte: `float n1 = gearNoise(vGearPos * 300.0); diffuseColor.rgb *= 0.975 + 0.04 * n1;`,
};

function withDetail(m: THREE.MeshStandardMaterial, kind: MaterialKind): THREE.MeshStandardMaterial {
  const detail = DETAIL[kind];
  if (!detail) return m;
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGearPos;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvGearPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#ifdef USE_INSTANCING\nvGearPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#endif',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${NOISE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${detail}`);
  };
  m.customProgramCacheKey = () => `gear-${kind}`;
  return m;
}

const cache = new Map<MaterialName, THREE.Material>();

/** The shared material for "kind:colour". */
export function materialFor(name: MaterialName): THREE.Material {
  const hit = cache.get(name);
  if (hit) return hit;
  const [rawKind, rawColour] = name.split(':');
  const kind = (rawKind || 'matte') as MaterialKind;
  const color = new THREE.Color(colourOf(rawColour || 'grey'));
  let m: THREE.Material;
  switch (kind) {
    case 'metal':
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.9, envMapIntensity: 1.2 });
      break;
    case 'satin':
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0 });
      break;
    case 'fabric':
      m = withDetail(new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0, side: THREE.DoubleSide }), kind);
      break;
    case 'carpet':
      m = withDetail(new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0 }), kind);
      break;
    case 'wood':
      m = withDetail(new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0 }), kind);
      break;
    case 'rubber':
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0 });
      break;
    case 'glass':
      m = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.05,
        metalness: 0,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        envMapIntensity: 1.5,
      });
      break;
    case 'screen':
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, emissive: color, emissiveIntensity: 0.12 });
      break;
    case 'glow':
      m = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(1.3), toneMapped: false });
      break;
    default:
      m = withDetail(new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0 }), 'matte');
  }
  m.name = name;
  cache.set(name, m);
  return m;
}

/** True for parts that should not cast shadows (lamps, glass). */
export function castsShadow(name: MaterialName): boolean {
  return !/^(glow|glass):/.test(name);
}
