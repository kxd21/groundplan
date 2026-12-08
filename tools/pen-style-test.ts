/**
 * The pen, brush and rectangle-angle fields every Room Viewer segment carries.
 *
 * Groundplan read a segment's colour from +54, which is the *brush* colour —
 * white on nearly every object — so every line arrived "white", wall thickness
 * was never read, and the door openings Room Viewer cuts with a white-pen
 * rectangle drew as dark boxes over the wall. Rectangles written by Groundplan
 * put their points at +62, where Room Viewer keeps an angle. The byte layouts
 * used below are copied from a real Room Viewer plan (see `rv.ts`); no
 * production file is read.
 *
 *   npx tsx tools/pen-style-test.ts
 */

import { loadBuffer, walk } from '../src/format/index.js';
import type { RVDocument, RVNode } from '../src/format/rv.js';
import { appendChild, recolorNode, rotateNode } from '../src/format/edit.js';
import { planSkeleton } from '../src/format/plan-skeleton.js';
import { buildScene } from '../src/format/scene.js';
import { createSegment } from '../src/format/synthesize.js';
import { packFreshContainer, verifyWritable } from '../src/format/write.js';
import { resolveStyle } from '../src/format/style.js';
import { toSvg } from '../src/renderer/src/svg.js';
import { LAYER_IDS } from '../src/format/layers.js';
import { fixtureDocument } from './test-fixture.js';

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: string): void {
  if (ok) {
    passed++;
    console.log(`  pass  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`);
  }
}

/** +26..+62 of a Room Viewer wall: PS_INSIDEFRAME, 40 wide, black; hollow white brush. */
const RV_WALL = Buffer.from('01000000010006000000280000002800000000000000010000000000ffffff0000000000', 'hex');
/** +26..+62 of a Room Viewer door-opening rect: 1 wide, WHITE pen; white brush. */
const RV_DOOR_MASK = Buffer.from('01000000' + '0100' + '06000000' + '01000000' + '01000000' + 'ffffff00' + '01000000' + '0000' + 'ffffff00' + '00000000', 'hex');
/** +26..+62 of a door leaf line: 1 wide, black pen; silver brush. */
const RV_DOOR_LEAF = Buffer.from('01000000010006000000010000000100000000000000010000000000c0c0c00000000000', 'hex');

function restyle(node: RVNode, style: Buffer): void {
  style.copy(node.headerOverride!, 26);
}

function reparse(doc: RVDocument): RVDocument {
  const verdict = verifyWritable(doc);
  if (!verdict.ok || !verdict.bytes) throw new Error(`does not verify: ${verdict.reason}`);
  return loadBuffer(packFreshContainer(verdict.bytes)).document;
}

function find(doc: RVDocument, test: (n: RVNode) => boolean): RVNode | undefined {
  for (const n of walk(doc)) if (test(n)) return n;
  return undefined;
}

console.log('pen and brush\n');

const doc = fixtureDocument();
const skeleton = planSkeleton(doc)!;

const wallSeg = createSegment(doc, {
  cls: 'RVSegmentLine',
  points: [
    { x: -3000, y: 3000 },
    { x: 3000, y: 3000 },
  ],
}).node!;
restyle(wallSeg, RV_WALL);
appendChild(doc, skeleton.walls, wallSeg);

const leaf = createSegment(doc, {
  cls: 'RVSegmentLine',
  points: [
    { x: -5000, y: 0 },
    { x: -4000, y: 500 },
  ],
}).node!;
restyle(leaf, RV_DOOR_LEAF);
appendChild(doc, skeleton.body, leaf);

const mask = createSegment(doc, {
  cls: 'RVSegmentRect',
  points: [
    { x: -350, y: 2995 },
    { x: 350, y: 2995 },
    { x: 350, y: 3055 },
    { x: -350, y: 3055 },
  ],
}).node!;
restyle(mask, RV_DOOR_MASK);
appendChild(doc, skeleton.body, mask);

const back = reparse(doc);
const wall2 = find(back, (n) => n.cls === 'RVSegmentLine' && n.points[0]?.x === -3000)!;
const leaf2 = find(back, (n) => n.cls === 'RVSegmentLine' && n.points[0]?.x === -5000)!;
const mask2 = find(back, (n) => n.cls === 'RVSegmentRect' && n.points[0]?.x === -350)!;

check('a wall reads its pen colour, black — not its white brush', wall2.color === 0, wall2.color?.toString(16));
check('a wall reads its pen width, 40 (four inches)', wall2.pen?.width === 40, JSON.stringify(wall2.pen));
check('PS_INSIDEFRAME is the pen style', wall2.pen?.style === 6, JSON.stringify(wall2.pen));
check('the brush is kept: hollow, white', wall2.fill?.style === 1 && wall2.fill.color === 0xffffff, JSON.stringify(wall2.fill));
check('a door leaf keeps its silver fill colour separately', leaf2.fill?.color === 0xc0c0c0 && leaf2.color === 0, JSON.stringify(leaf2.fill));
check('a door mask reads as a white pen', mask2.color === 0xffffff, mask2.color?.toString(16));

console.log('\nrectangles\n');

check('a new rect in a plan stores its edge angle', mask2.rectAngle === 0, String(mask2.rectAngle));
check(
  'and its points start at +70, where Room Viewer reads them',
  mask2.fields.pointsAt != null && mask2.fields.pointsAt - mask2.span.bodyAt === 70,
  String(mask2.fields.pointsAt! - mask2.span.bodyAt),
);
check('the four corners survive the round trip', mask2.points.length === 4 && mask2.points[2].y === 3055);

const rotated = rotateNode(back, mask2, Math.PI / 2);
check('a rect can be rotated', rotated.ok, rotated.reason);
const turned = reparse(back);
const mask3 = find(turned, (n) => n.cls === 'RVSegmentRect' && n.fields.rectAngleAt != null && Math.abs((n.rectAngle ?? 0) - Math.PI / 2) < 1e-9);
check('rotating it advances the stored angle by the same turn', mask3 != null);
if (mask3) {
  const edge = Math.atan2(mask3.points[1].y - mask3.points[0].y, mask3.points[1].x - mask3.points[0].x);
  check('the stored angle agrees with the first edge', Math.abs(edge - mask3.rectAngle!) < 1e-9, `${edge} vs ${mask3.rectAngle}`);
}

console.log('\nrecolour\n');

const recolourDoc = reparse(doc);
const leaf4 = find(recolourDoc, (n) => n.cls === 'RVSegmentLine' && n.points[0]?.x === -5000)!;
check('recolour succeeds', recolorNode(recolourDoc, leaf4, 0x0000ff).ok);
const recoloured = reparse(recolourDoc);
const leaf5 = find(recoloured, (n) => n.cls === 'RVSegmentLine' && n.points[0]?.x === -5000)!;
check('recolour writes the pen Room Viewer draws with', leaf5.color === 0x0000ff, leaf5.color?.toString(16));
check('and leaves the fill alone', leaf5.fill?.color === 0xc0c0c0, leaf5.fill?.color.toString(16));

console.log('\nnew objects\n');

const blank = fixtureDocument({ walls: false });
const fresh = createSegment(blank, { cls: 'RVSegmentPoly', points: [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }], color: 0x00ff00 }).node!;
check('a new segment carries the colour asked for as its pen', fresh.headerOverride!.readUInt32LE(44) === 0x00ff00);
check('a style with no donor is a Room Viewer hairline, not zeros', fresh.pen?.style === 6 && fresh.fill?.style === 1, JSON.stringify([fresh.pen, fresh.fill]));

console.log('\ndrawing\n');

const drawn = reparse(doc);
const scene = buildScene(drawn);
const wallNode = find(drawn, (n) => n.cls === 'RVSegmentLine' && n.points[0]?.x === -3000)!;
const maskNode = find(drawn, (n) => n.cls === 'RVSegmentRect' && n.points[0]?.x === -350)!;
const wallPrim = scene.primitives.find((p) => p.nodeId === wallNode.id)!;
const maskPrim = scene.primitives.find((p) => p.nodeId === maskNode.id)!;
check('the wall primitive carries its pen width', wallPrim?.penWidth === 40, String(wallPrim?.penWidth));
check('the wall style draws at least four inches wide', resolveStyle(wallPrim).strokeUnits === 40);
check('the door mask is drawn in the paper colour', maskPrim?.paperInk === true);
check(
  'walls are painted before the door that opens them',
  scene.primitives.indexOf(wallPrim) < scene.primitives.indexOf(maskPrim),
);
const svg = toSvg(scene, new Set([...LAYER_IDS, ...scene.primitives.map((p) => p.discipline)]));
check('the SVG paints the mask as a filled white rectangle', /<polygon points="-350,-2995[^"]*" fill="#ffffff"/.test(svg));
check('the SVG wall is 40 units wide', /<polyline points="-3000,-3000 3000,-3000" fill="none" stroke="rgb\(0,0,0\)" stroke-width="40"/.test(svg));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
