/**
 * 3D view: gear recipes build for every kind, footprints and facing read
 * from plan outlines, joined drape becomes one straight run, and screens are
 * cut into it.
 */

import assert from 'node:assert/strict';

import type { Scene, ScenePrimitive } from '../src/format/scene.js';
import * as THREE from 'three';

import { Kit } from '../src/renderer/src/gear3d/kit.js';
import { isMouseWheel, orbitBy, panBy, panGrab, zoomAt } from '../src/renderer/src/plan3d-nav.js';
import { chainDrape, mergeCollinear, minAreaRect, readRoom, throwRatio } from '../src/renderer/src/gear3d/placement.js';
import { buildGear, drapeSection, drapeScreen, gearKind, liftTop, treeBarUnder } from '../src/renderer/src/gear3d/recipes.js';
import { drapeHeight, elevationProfile, lightTreeStyle, materialLiftTop } from '../src/renderer/src/elevation-profiles.js';
import { gearSize } from '../src/format/place.js';
import { findDuplicateItems, fixedCopyName } from '../src/format/fix-show.js';

const IN = 10;
const FT = 12 * IN;

// Every kind builds something sensible and stands within reason.
const names = [
  'Standard 18"x18"',
  'Chiavari chair',
  'Round 60"',
  'Cocktail round 30"',
  '6\' x 30"',
  'Desk',
  'Stage 24\' x 12\' x 24"',
  'Stairs · Stage 24\' x 12\' x 24"',
  'Podium/Lectern',
  'Fast-Fold Screen 9x16',
  'LCD Monitor 65"',
  'JBL Speaker',
  'Subwoofer 18"',
  'Barco LC w/1.2 Lens',
  'Audio Mixer',
  'Lighting Console',
  'Camera',
  'Moving Head Light',
  'Par Can',
  'Ellipsoidal',
  'Light Tree',
  'Truss - 10\'',
  'Pipe and Drape - 12 \'',
  'Genie Lift',
  'Ladder 8\'',
  'Technician',
  'Mystery Crate 30" x 30" x 48"',
  // From Prince's photos (Dec 9).
  'Confidence Monitor 55"',
  'RCF EVOX 12',
  'Kiva II x6',
  'Kiva x8 stacked',
  'QSC K12',
  'Shock Rack 8U',
  'Stage Box 32ch',
  'Mic Stand Boom',
  'Acrylic Podium',
  'White Lounge Chair',
  'Oversize Chair',
  'Bar Stool',
  'Column',
  'Plant/Tree',
];
for (const name of names) {
  const k = new Kit();
  const ok = buildGear(k, { name, w: 0.8, d: 0.6, trim: 16 * 0.3048, outline: [[-0.4, -0.3], [0.4, -0.3], [0.4, 0.3], [-0.4, 0.3]] });
  assert.ok(ok, `${name} builds`);
  const model = k.build();
  assert.ok(model.pieces.length > 0, `${name} has parts`);
  assert.ok(model.box.max.y > 0.05 && model.box.max.y < 8, `${name} height ${model.box.max.y.toFixed(2)} m`);
  assert.ok(model.box.min.y > -0.05, `${name} stands on the floor`);
}
// To scale: gear that stands on its plan footprint fills that footprint
// (within the cloth's fall and a skirt's pleats), and stands as tall as the
// Front/Side views draw it.
{
  const m = (inches: number) => inches * 0.0254;
  const cases: Array<[string, number, number, number]> = [
    // name, plan width and depth (inches), expected height (inches)
    ['Standard 18"x18"', 18, 18, 33],
    ['Round 60"', 60, 60, 30],
    ['6\' x 30"', 72, 30, 30],
    ['Stage 24\' x 12\' x 24"', 288, 144, 24],
    ['Barco LC w/1.2 Lens', 25, 51, 36],
    ['Podium/Lectern', 24, 20, 46],
    ['Subwoofer 18"', 24, 30, 20.4],
  ];
  for (const [name, w, d, h] of cases) {
    const k = new Kit();
    buildGear(k, { name, w: m(w), d: m(d) });
    const b = k.build().box;
    const bw = b.max.x - b.min.x;
    const bd = b.max.z - b.min.z;
    assert.ok(Math.abs(bw - m(w)) < 0.09 && Math.abs(bd - m(d)) < 0.09, `${name}: ${(bw / 0.0254).toFixed(1)}x${(bd / 0.0254).toFixed(1)} in, plan ${w}x${d}`);
    assert.ok(b.max.y >= m(h) - 0.02, `${name}: ${(b.max.y / 0.0254).toFixed(1)} in tall, expected at least ${h}`);
  }
  // The stage deck is exactly the height its name gives.
  const k = new Kit();
  buildGear(k, { name: 'Stage 24\' x 12\' x 32"', w: m(288), d: m(144) });
  assert.ok(Math.abs(k.build().box.max.y - m(32)) < 0.005, 'deck height from the name');
}
assert.equal(gearKind('Standard 18"x18"'), 'chair');
assert.equal(gearKind('Door - Double (In)'), 'door');
assert.equal(buildGear(new Kit(), { name: 'Door - Double (In)', w: 1, d: 0.2 }), false, 'doors open walls, not models');

// A 1.2 lens reads as 1.2; no lens gives the common 1.5.
assert.equal(throwRatio('Barco LC w/1.2 Lens'), 1.2);
assert.equal(throwRatio('Epson 1.8:1 throw'), 1.8);
assert.equal(throwRatio('Projector'), 1.5);

// Smallest rectangle of a turned box finds the turn and the size.
{
  const a = (30 * Math.PI) / 180;
  const pts: Array<[number, number]> = [
    [-50, -20],
    [50, -20],
    [50, 20],
    [-50, 20],
  ].map(([x, y]) => [100 + x * Math.cos(a) - y * Math.sin(a), 200 + x * Math.sin(a) + y * Math.cos(a)]);
  const r = minAreaRect(pts);
  assert.ok(Math.abs(r.cx - 100) < 1e-6 && Math.abs(r.cy - 200) < 1e-6, 'centre');
  assert.ok(Math.abs(Math.max(r.len, r.wid) - 100) < 1e-6 && Math.abs(Math.min(r.len, r.wid) - 40) < 1e-6, 'size');
}

// Five drape sections joined end to end, wobbling an inch off line, become
// one straight run; a corner splits it in two.
{
  const sections = [0, 1, 2, 3, 4].map((i) => ({
    id: 10 + i,
    name: 'Pipe and Drape - 10\'',
    ends: [
      [i * 10 * FT, i % 2 ? IN : 0],
      [(i + 1) * 10 * FT, i % 2 ? 0 : IN],
    ] as [[number, number], [number, number]],
  }));
  // Shuffle and flip one so chaining has to work for it.
  const shuffled = [sections[3]!, sections[0]!, { ...sections[2]!, ends: [sections[2]!.ends[1], sections[2]!.ends[0]] as typeof sections[0]['ends'] }, sections[4]!, sections[1]!];
  const runs = chainDrape(shuffled);
  assert.equal(runs.length, 1, 'one run');
  assert.equal(runs[0]!.joints.length, 6);
  const [a, b] = [runs[0]!.joints[0]!, runs[0]!.joints[5]!];
  for (const p of runs[0]!.joints) {
    const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    assert.ok(Math.abs(cross) < 1e-6, 'every joint on the line');
  }
  const corner = chainDrape([
    { id: 1, name: 'd', ends: [[0, 0], [10 * FT, 0]] },
    { id: 2, name: 'd', ends: [[10 * FT, 0], [10 * FT, 10 * FT]] },
  ]);
  assert.equal(corner.length, 2, 'a right angle is two legs');
}

// A room: drape across the back, a projector behind it aimed at the room,
// chairs facing a round table. The projector implies a screen cut in the drape.
{
  let id = 1;
  const prim = (owner: string, type: ScenePrimitive['type'], pts: number[]): ScenePrimitive => ({
    id: id,
    nodeId: id,
    selectId: id,
    type,
    pts,
    color: 0,
    cls: 'RVShape',
    layer: 'furniture',
    discipline: 'Staging',
    owner,
  });
  const prims: ScenePrimitive[] = [];
  const rect = (owner: string, cx: number, cy: number, w: number, d: number) => {
    prims.push(prim(owner, 'polygon', [cx - w / 2, cy - d / 2, cx + w / 2, cy - d / 2, cx + w / 2, cy + d / 2, cx - w / 2, cy + d / 2]));
    id++;
  };
  // Walls.
  for (const [x0, y0, x1, y1] of [
    [0, 0, 600 * IN, 0],
    [600 * IN, 0, 600 * IN, 600 * IN],
    [600 * IN, 600 * IN, 0, 600 * IN],
    [0, 600 * IN, 0, 0],
  ]) {
    prims.push({ ...prim('', 'line', [x0!, y0!, x1!, y1!]), owner: undefined, layer: 'walls', penWidth: 40 });
    id++;
  }
  // Drape: three 10' sections along y = 60', uprights drawn as half circles.
  for (let i = 0; i < 3; i++) {
    const x0 = 150 * IN + i * 10 * FT;
    const x1 = x0 + 10 * FT;
    const y = 60 * FT;
    prims.push(prim('Pipe and Drape - 10\'', 'line', [x0, y - 20, x1, y + 20]));
    for (const x of [x0, x1]) {
      prims.push(prim('Pipe and Drape - 10\'', 'bezier', [x - 20, y, x - 20, y + 26, x + 20, y + 26, x + 20, y]));
      prims.push(prim('Pipe and Drape - 10\'', 'bezier', [x - 20, y, x - 20, y - 26, x + 20, y - 26, x + 20, y]));
    }
    id++;
  }
  // Projector 20' behind the drape, aimed back at the room; chairs and table in front.
  rect('Barco LC w/1.2 Lens', 330 * IN, 80 * FT, 25 * IN, 51 * IN);
  rect('Round 60"', 300 * IN, 20 * FT, 60 * IN, 60 * IN);
  rect('Standard 18"x18"', 300 * IN, 20 * FT - 45 * IN, 18 * IN, 18 * IN);
  rect('Standard 18"x18"', 300 * IN + 45 * IN, 20 * FT, 18 * IN, 18 * IN);
  rect('Stage 24\' x 12\' x 24"', 300 * IN, 52 * FT, 24 * FT, 12 * FT);

  const scene: Scene = {
    primitives: prims,
    extent: { minX: 0, minY: 0, maxX: 600 * IN, maxY: 600 * IN },
    roomExtent: { minX: 0, minY: 0, maxX: 600 * IN, maxY: 600 * IN },
    counts: {},
    inventory: [],
  };
  const room = readRoom(scene);
  assert.equal(room.walls.length, 4);
  assert.equal(room.drapes.length, 1, 'the drape is one run');
  assert.equal(room.drapes[0]!.sectionIds.length, 3);
  assert.ok(!room.items.some((it) => it.kind === 'drape'), 'drape sections are drawn by the run');
  const open = room.drapes[0]!.openings;
  assert.equal(open.length, 1, 'the projector implies one screen');
  assert.ok(open[0]!.implied);
  // 20′ throw at 1.2 is a 16.7′ image, narrowed to leave a foot of drape each side of a 30′ run.
  assert.ok(open[0]!.width > 10 * FT && open[0]!.width <= 28 * FT, `screen width ${open[0]!.width / FT} ft`);
  assert.ok(Math.abs(open[0]!.at - 15 * FT) < 2 * IN, 'screen centred where the beam lands');

  const projector = room.items.find((it) => it.kind === 'projector')!;
  assert.ok(Math.abs(Math.sin(projector.facing) + 1) < 1e-6, 'projector faces the stage (up the plan)');
  const chairs = room.items.filter((it) => it.kind === 'chair');
  for (const c of chairs) {
    const want = Math.atan2(20 * FT - c.y, 300 * IN - c.x);
    assert.ok(Math.abs(Math.atan2(Math.sin(c.facing - want), Math.cos(c.facing - want))) < 1e-6, 'chair faces its table');
  }

  // Prince (Dec 9): the drape line stands 12″ over the screen with a valance
  // there and a skirt below; uprights and pipe stay hidden behind the cloth.
  {
    const k = new Kit();
    drapeSection(k, 4, 3 + 0.3048, [{ x0: 0.5, x1: 3.5, bottom: 1.2, top: 3 }], { start: true, end: true });
    const model = k.build();
    for (const piece of model.pieces) {
      piece.geometry.computeBoundingBox();
      const bb = piece.geometry.boundingBox!;
      if (piece.material.startsWith('metal:')) assert.ok(bb.max.z < -0.02, `${piece.material} hidden behind the drape`);
      if (piece.material.startsWith('fabric:')) assert.ok(Math.abs(bb.max.y - (3 + 0.3048)) < 0.01, 'cloth reaches the drape top');
    }
  }

  // The run and its screen build.
  const k = new Kit();
  drapeSection(k, 3, 4, [{ x0: 0.5, x1: 2.5, bottom: 1.5, top: 3 }], { start: true, end: true });
  drapeScreen(k, 2, 1.5, 3);
  assert.ok(k.build().pieces.length > 2);
}

// Names from old plans and the photos find their recipes; building columns
// are not column speakers.
{
  const kinds: Array<[string, string]> = [
    ['Confidence Monitor 55"', 'confidence-monitor'],
    ['DSM 65', 'confidence-monitor'],
    ['RCF EVOX 12', 'speaker'],
    ['Kiva II x6', 'speaker'],
    ['Column', 'column'],
    ['Post', 'column'],
    ['Column Array Speaker', 'speaker'],
    ['Plant/Tree', 'plant'],
    ['Oversize Chair', 'chair'],
    ['White Sofa', 'chair'],
    ['Stage Box 32ch', 'stage-box'],
    ['Amp Rack', 'rack'],
    ['Mic Stand Boom', 'mic-stand'],
  ];
  for (const [name, kind] of kinds) assert.equal(gearKind(name), kind, name);
  const m = (inches: number) => inches * 0.0254;
  // EVOX 12 stands about 7′ to the top of its column.
  const evox = new Kit();
  buildGear(evox, { name: 'RCF EVOX 12', w: m(15), d: m(20) });
  assert.ok(Math.abs(evox.build().box.max.y - m(83)) < m(2), 'EVOX column tops out near 83″');
  // A flown Kiva hang tops out at trim, its frame clear of the floor.
  const kiva = new Kit();
  buildGear(kiva, { name: 'Kiva II x6', w: m(21), d: m(13), trim: m(16 * 12) });
  const kb = kiva.build().box;
  assert.ok(kb.min.y > m(8 * 12), 'Kiva hangs above head height');
  // A building column runs to the ceiling.
  const col = new Kit();
  buildGear(col, { name: 'Column', w: m(24), d: m(24), ceiling: m(14 * 12) });
  assert.ok(Math.abs(col.build().box.max.y - m(14 * 12)) < m(1), 'column meets the ceiling');
  // A confidence monitor is a low wedge.
  const dsm = new Kit();
  buildGear(dsm, { name: 'Confidence Monitor', w: m(48), d: m(30) });
  assert.ok(dsm.build().box.max.y < m(24), 'confidence monitor stays low');
}

// Old Room Viewer rooms drawn as plain lines: a closed outline is walls, a line
// across it is an air wall, and a narrow drawn object (a truss leg drawn as
// two rails) stays on the floor.
{
  let id = 1;
  const line = (pts: number[]): ScenePrimitive => ({ id: id++, type: 'line', pts, layer: 'other' }) as unknown as ScenePrimitive;
  const W = 60 * FT;
  const H = 40 * FT;
  const prims: ScenePrimitive[] = [
    line([0, 0, W, 0]),
    line([W, 0, W, H]),
    line([W, H, 0, H]),
    line([0, H, 0, 0]),
    line([30 * FT, 0, 30 * FT, H]), // air wall between two salons
    // A 1′-wide leg drawn inside the room, its rails capped at both ends.
    line([10 * FT, 10 * FT, 10 * FT, 22 * FT]),
    line([11 * FT, 10 * FT, 11 * FT, 22 * FT]),
    line([10 * FT, 10 * FT, 11 * FT, 10 * FT]),
    line([10 * FT, 22 * FT, 11 * FT, 22 * FT]),
  ];
  const scene: Scene = {
    primitives: prims,
    extent: { minX: 0, minY: 0, maxX: W, maxY: H },
    roomExtent: { minX: 0, minY: 0, maxX: W, maxY: H },
    counts: {},
    inventory: [],
  };
  const room = readRoom(scene);
  assert.equal(room.walls.length, 4, `outline is four walls (got ${room.walls.length})`);
  assert.equal(room.partitions.length, 1, 'the air wall is a partition');
  assert.equal(room.floorLines.length, 4, 'the narrow leg stays on the floor');
}

// Panel chairs on a riser face the audience; a confidence monitor faces the stage.
{
  let id = 1;
  const prims: ScenePrimitive[] = [];
  const rect = (owner: string, cx: number, cy: number, w: number, d: number) =>
    prims.push({
      id: id,
      nodeId: id,
      selectId: id++,
      type: 'polygon',
      pts: [cx - w / 2, cy - d / 2, cx + w / 2, cy - d / 2, cx + w / 2, cy + d / 2, cx - w / 2, cy + d / 2],
      color: 0,
      cls: 'RVShape',
      layer: 'furniture',
      discipline: 'Staging',
      owner,
    } as ScenePrimitive);
  rect('Stage 24\' x 8\' x 24"', 30 * FT, 10 * FT, 24 * FT, 8 * FT);
  rect('White Lounge Chair', 28 * FT, 10 * FT, 32 * IN, 32 * IN);
  rect('Confidence Monitor', 30 * FT, 16 * FT, 48 * IN, 30 * IN);
  for (let i = 0; i < 6; i++) rect('Standard 18"x18"', (24 + 2 * i) * FT, 30 * FT, 18 * IN, 18 * IN);
  const scene: Scene = {
    primitives: prims,
    extent: { minX: 0, minY: 0, maxX: 60 * FT, maxY: 40 * FT },
    roomExtent: { minX: 0, minY: 0, maxX: 60 * FT, maxY: 40 * FT },
    counts: {},
    inventory: [],
  };
  const room = readRoom(scene);
  const lounge = room.items.find((it) => it.name === 'White Lounge Chair')!;
  assert.ok(Math.sin(lounge.facing) > 0.99, 'panel chair faces the audience (down the plan)');
  const dsm = room.items.find((it) => it.kind === 'confidence-monitor')!;
  assert.ok(Math.sin(dsm.facing) < -0.99, 'confidence monitor faces the stage (up the plan)');
  for (const c of room.items.filter((it) => it.name.startsWith('Standard'))) assert.ok(Math.sin(c.facing) < -0.9, 'audience chairs face the stage');
}

// 3D navigation: trackpad scrolls are told apart from wheel notches, and
// zooming keeps the spot under the pointer where it was.
{
  assert.ok(isMouseWheel({ deltaMode: 0, deltaX: 0, deltaY: 100 }), 'wheel notch of 100');
  assert.ok(isMouseWheel({ deltaMode: 1, deltaX: 0, deltaY: 3 }), 'wheel in lines');
  assert.ok(!isMouseWheel({ deltaMode: 0, deltaX: 0, deltaY: 4.5 }), 'trackpad scroll');
  assert.ok(!isMouseWheel({ deltaMode: 0, deltaX: 12, deltaY: 100 }), 'trackpad diagonal');

  const camera = new THREE.PerspectiveCamera(40, 1.6, 0.05, 2000);
  camera.position.set(0, 10, 12);
  const controls = { target: new THREE.Vector3(0, 0, 0), minDistance: 0.6, maxDistance: Infinity, minPolarAngle: 0, maxPolarAngle: Math.PI * 0.495 };
  camera.lookAt(controls.target);
  camera.updateMatrixWorld();
  const nav = { camera, controls: controls as never, request: () => {} };
  const ndc = new THREE.Vector2(0.4, -0.3);
  const ground = (c: THREE.PerspectiveCamera) => {
    c.updateMatrixWorld();
    const r = new THREE.Raycaster();
    r.setFromCamera(ndc, c);
    return r.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())!;
  };
  const before = ground(camera);
  const d0 = camera.position.distanceTo(controls.target);
  zoomAt(nav, 0.7, ndc);
  assert.ok(Math.abs(camera.position.distanceTo(controls.target) - d0 * 0.7) < 1e-6, 'zoomed in by the factor');
  assert.ok(ground(camera).distanceTo(before) < 1e-6, 'the spot under the pointer stays put');
  // A pan moves camera and target together.
  const off = camera.position.clone().sub(controls.target);
  panBy(nav, 120, 0, 800);
  assert.ok(camera.position.clone().sub(controls.target).distanceTo(off) < 1e-9, 'pan keeps the angle');
  assert.ok(controls.target.length() > 0.1, 'pan moved the target');
  // Turning keeps the distance and stays above the floor.
  orbitBy(nav, 1, 2);
  assert.ok(Math.abs(camera.position.distanceTo(controls.target) - d0 * 0.7) < 1e-6);
  assert.ok(camera.position.y > controls.target.y);
}

// Tech drape (Prince, Dec 9): the short 3–5 ft drape that masks a tech table.
{
  assert.equal(drapeHeight("10' x 8' Pipe and Drape"), 8 * FT, 'drape named length by height');
  assert.equal(drapeHeight("8' x 4' Tech Drape"), 4 * FT);
  assert.equal(drapeHeight('Tech Drape'), 4 * FT, 'tech drape defaults to 4 ft');
  assert.equal(drapeHeight('Pipe and Drape'), 8 * FT);
  assert.equal(drapeHeight("Tech Drape 3' tall"), 3 * FT);
  assert.equal(drapeHeight("10' x 20' Pipe and Drape"), 16 * FT, 'drape stands 16 ft at most');
  assert.equal(gearKind("8' x 4' Tech Drape"), 'drape');
  const placed = gearSize("10' x 4' Tech Drape");
  assert.equal(placed.width, 10 * FT, 'placed as a 10 ft section');
  assert.equal(placed.height, 18 * IN, 'as deep as an upright base, not 4 ft');
  assert.equal(gearSize("10' x 8' Pipe and Drape").height, 18 * IN);
  assert.equal(gearSize('Tech Drape').width, 10 * FT, 'an unsized drape section is 10 ft wide');
  assert.equal(gearSize('Pipe and Drape').width, 10 * FT);
  const k = new Kit();
  buildGear(k, { name: "8' x 4' Tech Drape", w: 8 * 0.3048, d: 0.45 });
  assert.ok(Math.abs(k.build().box.max.y - 4 * 0.3048) < 0.03, 'tech drape stands 4 ft');
}

// A Genie lift is a material lift (mast on outriggers that carries truss,
// speakers or gear); scissor and personnel lifts stay their own thing.
{
  for (const n of ['Genie Lift', 'Genie Superlift', 'Sumner Lift', 'Material Lift']) assert.equal(gearKind(n), 'lift', n);
  for (const n of ['Scissor Lift', 'Genie GS-1930', 'Personnel Lift', 'Boom Lift']) assert.equal(gearKind(n), 'scissor-lift', n);
  const trim = 16 * 0.3048;
  assert.ok(Math.abs(liftTop('Genie Lift', trim) - 15 * 0.3048) < 1e-6, 'forks sit a foot under trim');
  assert.ok(Math.abs(liftTop("Genie Lift 12' high", trim) - 12 * 0.3048) < 1e-6, 'a height in the name wins');
  assert.equal(materialLiftTop('Genie Lift', 16 * FT), 15 * FT, 'same rule in Front/Side');
  const k = new Kit();
  buildGear(k, { name: 'Genie Lift', w: 83 * 0.0254, d: 46 * 0.0254, trim });
  const box = k.build().box;
  assert.ok(Math.abs(box.max.y - 15 * 0.3048) < 0.1, `mast reaches the forks (${box.max.y})`);
  assert.ok(box.max.x - box.min.x > 1.8, 'outriggers reach the footprint');
  const s = new Kit();
  buildGear(s, { name: 'Scissor Lift', w: 1.8, d: 0.8 });
  assert.ok(s.build().box.max.y < 3, 'a scissor lift stays a low platform');
  // A speaker on a lift has no tripod of its own.
  const free = new Kit();
  buildGear(free, { name: 'JBL Speaker', w: 0.5, d: 0.4 });
  const mounted = new Kit();
  buildGear(mounted, { name: 'JBL Speaker', w: 0.5, d: 0.4, mounted: true });
  assert.ok(mounted.build().box.min.y > -0.01 && mounted.build().box.max.y < free.build().box.max.y - 0.5, 'mounted speaker drops its stand');
  // Front view: material lift is tall, scissor lift is short.
  const genie = elevationProfile({ name: 'Genie Lift', span: 83 * IN, across: 46 * IN, facing: 'front', trimHeight: 16 * FT });
  assert.ok(genie.height >= 15 * FT - 1 && genie.height < 16 * FT, `genie elevation reaches the forks (${genie.height})`);
  const scissor = elevationProfile({ name: 'Scissor Lift', span: 70 * IN, across: 30 * IN, facing: 'front', trimHeight: 16 * FT });
  assert.ok(scissor.height < 10 * FT);
}

// Grab-pan: the floor point under the pointer stays under it, near or far.
{
  for (const [dist, height] of [[30, 12], [2, 0.8]] as const) {
    const camera = new THREE.PerspectiveCamera(40, 1.5, 0.05, 2000);
    camera.position.set(0, height, dist);
    const controls = { target: new THREE.Vector3(0, 0, 0) };
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
    const nav = { camera, controls: controls as never, request: () => {} };
    const from = new THREE.Vector2(0.1, -0.3);
    const to = new THREE.Vector2(0.35, -0.1);
    const ray = new THREE.Raycaster();
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    ray.setFromCamera(from, camera);
    const grabbed = ray.ray.intersectPlane(floor, new THREE.Vector3())!;
    assert.ok(panGrab(nav, from, to, 0));
    camera.updateMatrixWorld();
    ray.setFromCamera(to, camera);
    const now = ray.ray.intersectPlane(floor, new THREE.Vector3())!;
    assert.ok(now.distanceTo(grabbed) < 1e-6, `grabbed point stays under the pointer at ${dist} m`);
  }
}

// Loose drape on one line (PMDE Amelia Island): overlapping sections and a
// screen between them join into one run; a section drawn twice is dropped.
{
  const sec = (id: number, x0: number, x1: number, y = 2580) => ({ joints: [[x0, y], [x1, y + 10]] as Array<[number, number]>, ids: [id], names: ["P&D 12'"] });
  const runs = mergeCollinear(
    [sec(157, -2821, -1696), sec(187, -1948, -767), sec(201, 408, 1589), sec(215, 997, 2178), sec(172, 1872, 2997), sec(999, 1000, 1500)],
    [{ x: -38, y: 2610, w: 1198 }],
  );
  assert.equal(runs.length, 1, 'one drape line');
  assert.deepEqual(runs[0]!.ids, [157, 187, 201, 215, 172], 'in order, the duplicate dropped');
  const j = runs[0]!.joints;
  assert.equal(j.length, 6);
  for (let i = 1; i < j.length; i++) assert.ok(j[i]![0] > j[i - 1]![0], 'joints run one way');
  // CP-Dallas: 778-long sections on a 1200 pitch (42″ gaps) make one line.
  assert.equal(mergeCollinear([sec(1, 9211, 9989), sec(2, 10411, 11189), sec(3, 11611, 12389)], []).length, 1, '42-inch gaps join');
  // Side-wall pieces 2400 apart stay separate.
  assert.equal(mergeCollinear([sec(1, 0, 778), sec(2, 2400, 3178)], []).length, 2);
  // Far apart with nothing between: separate lines.
  assert.equal(mergeCollinear([sec(1, 0, 1200), sec(2, 3000, 4200)], []).length, 2);
  // Parallel but a few feet apart: separate.
  assert.equal(mergeCollinear([sec(1, 0, 1200), sec(2, 1300, 2500, 2580 + 600)], []).length, 2);
}

// Old Room Viewer names get the right models.
{
  const want: Array<[string, string]> = [
    ['Speaker - EAW SB330e', 'subwoofer'],
    ['Speaker - Meyer 650-R2', 'subwoofer'],
    ['Speaker - EAW BH853F', 'subwoofer'],
    ['Speaker - EAW KF850EF', 'speaker'],
    ['Speaker - Single', 'speaker'],
    ['Speaker Timer', 'flat-panel'],
    ['Cyberlight', 'moving-light'],
    ['Mac 600', 'moving-light'],
    ['Follow Spot', 'ellipsoidal'],
    ['Borderlight', 'light-batten'],
    ['Bordelight', 'light-batten'],
    ['Light Tree', 'light-tree'],
    ['DLP 15SX - 2.0', 'projector'],
    ['Sanyo 9000', 'projector'],
    ['Microphone', 'mic-stand'],
    ['SM 57', 'mic-stand'],
    ["Tripod 8'x8'", 'screen'],
    ["Oval 6'x5'", 'table-round'],
    ['Genie Lift', 'lift'],
    ["4' x 4'", 'riser'],
    ["3' x 3' (P)", 'riser'],
    ['6\' x 30"', 'table-rect'],
    ["P&D 12'", 'drape'],
    ["P&amp;D 12'", 'drape'],
  ];
  for (const [n, k] of want) assert.equal(gearKind(n), k, n);
  // Elevation symbols, windows and outlets are not gear on the floor.
  for (const n of ['Truss (SV)', 'S4 Leko (FV)', 'Box Truss (RV)', "Window - 5'", 'Outlet - Electric']) {
    assert.equal(buildGear(new Kit(), { name: n, w: 0.5, d: 0.5 }), false, n);
  }
  // A KF850 stands on the floor, not raised on a tripod.
  const kf = new Kit();
  buildGear(kf, { name: 'Speaker - EAW KF850EF', w: 0.76, d: 0.66 });
  assert.ok(kf.build().box.max.y < 1.4, 'ground-stacked');
  // A hung leko sits below its clamp and aims down at the front.
  const hung = new Kit();
  buildGear(hung, { name: 'Leko Light', w: 0.43, d: 0.66, hung: true });
  const hb = hung.build().box;
  assert.ok(hb.max.y <= 0.001 && hb.min.y > -1, 'hangs under the pipe');
}

// A line array on a lift hangs from the arm and stays a metre clear of the floor.
{
  const k = new Kit();
  buildGear(k, { name: 'Kiva II x8', w: 0.53, d: 0.33, mounted: true, mountTop: 15 * 0.3048 });
  const b = k.build().box;
  assert.ok(b.max.y <= 15 * 0.3048 && b.min.y >= 0.8, `flown from the arm (${b.min.y.toFixed(2)}..${b.max.y.toFixed(2)})`);
}

// Fix this show: an item drawn twice on the same spot is found; the copy keeps its folder.
{
  const sq = (id: number, owner: string, x: number, y: number, w = 180) =>
    ({ id, nodeId: id, selectId: id, type: 'polygon', pts: [x, y, x + w, y, x + w, y + w, x, y + w], color: 0, cls: 'RVShape', layer: 'furniture', discipline: 'Staging', owner }) as ScenePrimitive;
  const scene: Scene = {
    primitives: [sq(1, 'Standard 18"x18"', 0, 0), sq(2, 'Standard 18"x18"', 2, 1), sq(3, 'Standard 18"x18"', 400, 0), sq(4, 'Round 72"', 0, 0)],
    extent: { minX: 0, minY: 0, maxX: 600, maxY: 600 },
    roomExtent: { minX: 0, minY: 0, maxX: 600, maxY: 600 },
    counts: {},
    inventory: [],
  };
  const fixes = findDuplicateItems(scene);
  assert.deepEqual(fixes.map((f) => [f.id, f.keeps]), [[2, 1]]);
  assert.equal(fixedCopyName('/a/b/Show.rv4'), '/a/b/Show (fixed).rv4');
  assert.equal(fixedCopyName('/a/b.c/VD.Show.vd'), '/a/b.c/VD.Show (fixed).vd');
}

// Lighting trees: a crank-up stand unless the name says truss or pipe. The
// crossbar sits at 12 ft (pipe 10 ft) or the named height, and lights hang under it.
{
  assert.equal(lightTreeStyle('Light Tree'), 'crank');
  assert.equal(lightTreeStyle('Truss Light Tree'), 'truss');
  assert.equal(lightTreeStyle('Pipe Light Tree'), 'pipe');
  assert.equal(lightTreeStyle('Sched 40 Light Tree w/ Base'), 'pipe');
  assert.equal(gearKind('Truss Tree'), 'light-tree', 'a truss tree is a lighting tree, not a plant');
  for (const [name, top] of [['Light Tree', 12], ['Truss Light Tree', 12], ['Pipe Light Tree', 10], ["Light Tree 16'", 16]] as const) {
    const k = new Kit();
    buildGear(k, { name, w: 0.9, d: 0.9 });
    const b = k.build().box;
    assert.ok(Math.abs(b.max.y - top * 0.3048) < 0.1, `${name} reaches ${top} ft (${(b.max.y / 0.3048).toFixed(2)})`);
    assert.ok(treeBarUnder(name) < top * 0.3048 && treeBarUnder(name) > top * 0.3048 - 0.1, `${name} crossbar`);
    const bare = new Kit();
    buildGear(bare, { name, w: 0.9, d: 0.9, mounted: true });
    assert.ok(bare.parts.length < k.parts.length, `${name} with the plan's own lights draws none of its own`);
  }
  // A leko hung on a tree tips down less than one under truss.
  const tree = new Kit();
  buildGear(tree, { name: 'Leko Light', w: 0.43, d: 0.66, hung: true, tilt: 20 });
  const truss = new Kit();
  buildGear(truss, { name: 'Leko Light', w: 0.43, d: 0.66, hung: true });
  assert.ok(tree.build().box.min.y > truss.build().box.min.y, 'tree lights hang shallower');
}

console.log('gear3d tests passed');
