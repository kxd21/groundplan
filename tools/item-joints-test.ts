/**
 * Pipe and drape joints: sections lock end to end at their uprights.
 *
 *   npx tsx tools/item-joints-test.ts
 *
 * A run of drape shares its uprights: one section's end circle sits exactly on
 * the next one's. These checks read the joints from Room Viewer's real "Pipe
 * and Drape" symbol, drag one section onto another, swing a joined section
 * about its joint, and make sure the rotate edit keeps that joint fixed.
 */

import { join } from 'node:path';
import { appendChild, orientedExtent, rotateNodeAboutPoint } from '../src/format/edit.js';
import { libraryOutline } from '../src/format/library.js';
import { createPlanDocument } from '../src/format/plan-skeleton.js';
import { parseArchive, walk, type RVDocument, type RVNode } from '../src/format/rv.js';
import { buildScene } from '../src/format/scene.js';
import { createShape } from '../src/format/synthesize.js';
import { serializeArchive } from '../src/format/write.js';
import { bundledLibraryFiles, catalogFromFiles } from '../src/main/shape-libraries.js';
import {
  collectJointItems,
  connectedRun,
  drapePivot,
  isDrapeName,
  joinedJoints,
  nextSectionOffset,
  snapDrapeJoints,
  snapSwing,
  turnAbout,
  type JointItem,
  type JointRule,
  longAxisEnds,
} from '../src/renderer/src/item-joints.js';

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
const near = (a: { x: number; y: number }, b: { x: number; y: number }, tol = 0.01) =>
  Math.hypot(a.x - b.x, a.y - b.y) <= tol;
const fmt = (p?: { x: number; y: number } | null) => (p ? `${p.x.toFixed(2)},${p.y.toFixed(2)}` : 'none');

const DRAPE = 'Pipe and Drape';
const catalog = catalogFromFiles(bundledLibraryFiles(join(process.cwd(), 'resources', 'starter-inventory')));
const definition = catalog.get(DRAPE);

console.log('\nnames');
check('a pipe and drape section is drape', isDrapeName('Pipe and Drape - 12 \''));
check('an upright is drape', isDrapeName("Drape Upright 7'-17' on 18\""));
check('screen run-off drape is not a run', !isDrapeName('Run Off Drape for 6x8 (FV)'));
check('a cart with a skirt is not a run', !isDrapeName('Cart - 30" w/drape (FV)'));
check('a chair is not drape', !isDrapeName('Standard 18"x18"'));

/** A plan with `Pipe and Drape` placed at each spot, as a library shape or with its own outline. */
function drapePlan(spots: Array<{ x: number; y: number; angle: number }>, library: boolean): RVDocument {
  const plan = createPlanDocument({
    identity: { date: '2026-01-01', venue: 'Fixture Hall', event: 'Fixture Event' },
    defaults: { roomName: 'Fixture Room' },
  });
  if (!plan.ok || !plan.doc || !plan.skeleton) throw new Error(`fixture: ${plan.reason}`);
  const doc = plan.doc;
  const outline = libraryOutline({ name: DRAPE, node: definition!.node, category: 0, cls: definition!.node.cls });
  for (const spot of spots) {
    const made = createShape(doc, { name: DRAPE, ...spot, outline });
    if (!made.ok || !made.node) throw new Error(`fixture: ${made.reason}`);
    if (library) {
      made.node.children = [];
      made.node.slots = [{ kind: 'null', node: null }];
    }
    const held = appendChild(doc, plan.skeleton.body, made.node);
    if (!held.ok) throw new Error(`fixture: ${held.reason}`);
  }
  return parseArchive(serializeArchive(doc), doc.archiveStart);
}

function itemsOf(doc: RVDocument): Map<number, JointItem> {
  return collectJointItems(buildScene(doc, { catalog }).primitives);
}

console.log('\nreading the joints off the real symbol');
check('the bundled libraries define Pipe and Drape', !!definition);
for (const library of [true, false]) {
  const how = library ? 'library shape' : 'shape with its own outline';
  const doc = drapePlan([{ x: 0, y: 0, angle: 0 }, { x: 5000, y: 3000, angle: 0.7 }], library);
  const items = itemsOf(doc);
  check(`${how}: both sections are found`, items.size === 2, `${items.size}`);
  const [flat, turned] = [...items.values()].sort((a, b) => a.joints[0]!.x - b.joints[0]!.x);
  check(`${how}: a section has two joints`, flat?.joints.length === 2 && turned?.joints.length === 2);
  if (!flat || !turned) continue;
  const span = Math.hypot(flat.joints[0]!.x - flat.joints[1]!.x, flat.joints[0]!.y - flat.joints[1]!.y);
  // The stock symbol's upright circles sit at x = ±590.5 (10ft 1in apart).
  check(`${how}: the joints are the upright circles, 1181 units apart`, Math.abs(span - 1181) < 2, span.toFixed(1));
  const turnedSpan = Math.hypot(turned.joints[0]!.x - turned.joints[1]!.x, turned.joints[0]!.y - turned.joints[1]!.y);
  check(`${how}: a turned section has the same span`, Math.abs(turnedSpan - span) < 0.5, turnedSpan.toFixed(1));
}

console.log('\ndragging one section onto another');
{
  const doc = drapePlan([{ x: 0, y: 0, angle: 0 }, { x: 3000, y: 400, angle: 0.5 }], true);
  const items = itemsOf(doc);
  const [a, b] = [...items.values()].sort((p, q) => p.joints[0]!.x - q.joints[0]!.x);
  const target = a!.joints.reduce((best, j) => (j.x > best.x ? j : best));
  const moving = b!.joints.reduce((best, j) => (j.x < best.x ? j : best));
  // Drop the angled section's near joint 6 units from the first section's far joint.
  const raw = { dx: target.x - moving.x + 4, dy: target.y - moving.y - 4.5 };
  const hit = snapDrapeJoints(items, [b!.id], raw, 1);
  check('a joint dropped near another locks onto it', !!hit);
  check(
    'exactly, at any angle',
    !!hit && near({ x: moving.x + hit.dx, y: moving.y + hit.dy }, target, 1e-9),
    `${fmt(hit && { x: moving.x + hit.dx, y: moving.y + hit.dy })} vs ${fmt(target)}`,
  );
  check('and reports the joint it locked on', !!hit && near(hit.joint, target, 1e-9));
  const far = snapDrapeJoints(items, [b!.id], { dx: raw.dx + 40, dy: raw.dy }, 1);
  check('out of reach, nothing locks', far === null);
  const zoomed = snapDrapeJoints(items, [b!.id], { dx: raw.dx + 40, dy: raw.dy }, 0.2);
  check('reach is in screen pixels, so zoomed out it catches from further', zoomed !== null);
}

/** Hand-made items for the run logic: straight sections along x. */
function section(id: number, x0: number, y0: number, x1: number, y1: number): JointItem {
  return { id, family: 'drape', upright: false, joints: [{ x: x0, y: y0 }, { x: x1, y: y1 }] };
}

console.log('\nswinging a joined section');
{
  const items = new Map<number, JointItem>([
    [1, section(1, 0, 0, 1200, 0)],
    [2, section(2, 1200, 0, 2400, 0)],
  ]);
  check('section 2 is joined at one end', joinedJoints(items, 2).length === 1);
  const swing = drapePivot(items, 2, { x: 1800, y: -300 });
  check('it pivots about the shared joint', !!swing && near(swing.pivot, { x: 1200, y: 0 }), fmt(swing?.pivot));
  check('and its free end is the far one', !!swing && near(swing.free!, { x: 2400, y: 0 }), fmt(swing?.free));
  check('an unjoined section turns about its middle', drapePivot(new Map([[1, items.get(1)!]]), 1, { x: 0, y: 0 }) === null);

  // A third section standing where a 90° turn would put section 2's free end.
  // Zoomed out (0.1 px per unit) the 14 px reach is 140 units, about 6.7° at this length.
  items.set(3, section(3, 1200, 1200, 1200, 2400));
  const swung = snapSwing(items, 2, swing!.pivot, swing!.free!, 86, 0.1);
  check('swinging near another joint clicks onto it', Math.abs(swung.degrees - 90) < 1e-9, swung.degrees.toFixed(3));
  check('and names that joint', near(swung.joint!, { x: 1200, y: 1200 }));
  const loose = snapSwing(items, 2, swing!.pivot, swing!.free!, 45, 0.1);
  check('away from joints the swing is untouched', loose.degrees === 45 && loose.joint === null);
  const end = turnAbout({ x: 2400, y: 0 }, { x: 1200, y: 0 }, 90);
  check('turnAbout matches the rotate edit direction', near(end, { x: 1200, y: 1200 }), fmt(end));
}

console.log('\nruns');
{
  const items = new Map<number, JointItem>([
    [1, section(1, 0, 0, 1200, 0)],
    [2, section(2, 1200, 0, 2400, 0)],
    [3, section(3, 2400, 0, 2400, 1200)],
    [4, section(4, 9000, 0, 10200, 0)],
    [5, { id: 5, family: 'truss', upright: false, joints: [{ x: 0, y: 0 }, { x: -1000, y: 0 }] }],
  ]);
  check('a run is every section joined through shared uprights', connectedRun(items, 1).sort().join() === '1,2,3');
  check('a separate run is left out', !connectedRun(items, 1).includes(4));
  check('truss on the same spot is not part of a drape run', !connectedRun(items, 1).includes(5));
  const next = nextSectionOffset(items, 3);
  check('the next section carries on past the free end', !!next && next.dx === 0 && next.dy === 1200, JSON.stringify(next));
  check('a section joined at both ends has no next', nextSectionOffset(items, 2) === null);
  const lone = nextSectionOffset(items, 4);
  check('a lone section carries on in its own direction', !!lone && lone.dx === 1200 && lone.dy === 0);
  const hit = snapDrapeJoints(items, [5], { dx: 1, dy: 1 }, 1);
  check('truss never locks onto drape', hit === null);
}

console.log('\nanother family can plug in');
{
  const truss: JointRule = {
    family: 'truss',
    match: (name) => /\btruss\b/i.test(name),
    joints: (_name, prims) => ({ joints: longAxisEnds(prims), upright: false }),
  };
  const prims = [
    { type: 'polygon', pts: [0, -60, 1200, -60, 1200, 60, 0, 60], selectId: 1, owner: '12in Box Truss 10ft' },
    { type: 'polygon', pts: [1210, -60, 2410, -60, 2410, 60, 1210, 60], selectId: 2, owner: '12in Box Truss 10ft' },
  ];
  const items = collectJointItems(prims, [truss]);
  check('a rectangle gets joints at its short-edge middles', near(items.get(1)!.joints[0]!, { x: 0, y: 0 }) || near(items.get(1)!.joints[1]!, { x: 0, y: 0 }), items.get(1)!.joints.map(fmt).join(' '));
  check('and they lock like drape', snapDrapeJoints(items, [2], { dx: 0, dy: 0 }, 1)?.dx === -10);
}

console.log('\nthe rotate edit keeps the joint fixed');
for (const library of [true, false]) {
  const how = library ? 'library shape' : 'shape with its own outline';
  const doc = drapePlan([{ x: 700, y: -300, angle: 0.2 }], library);
  const shape = [...walk(doc)].find((n: RVNode) => n.cls === 'RVShape')!;
  const before = [...itemsOf(doc).values()][0]!;
  const pivot = before.joints[0]!;
  const turned = rotateNodeAboutPoint(doc, shape, (35 * Math.PI) / 180, pivot);
  check(`${how}: the rotate succeeds`, turned.ok, turned.reason);
  const after = [...itemsOf(doc).values()][0]!;
  const kept = after.joints.find((j) => near(j, pivot, 0.05));
  check(`${how}: the pivot joint has not moved`, !!kept, `${after.joints.map(fmt).join(' ')} vs ${fmt(pivot)}`);
  const other = after.joints.find((j) => !near(j, pivot, 0.05));
  const want = turnAbout(before.joints[1]!, pivot, 35);
  check(`${how}: the free end swung 35° about it`, !!other && near(other, want, 0.05), `${fmt(other)} vs ${fmt(want)}`);
}

console.log('\na turned section keeps its own size');
{
  const doc = drapePlan([{ x: 0, y: 0, angle: 0 }], false);
  const shape = [...walk(doc)].find((n: RVNode) => n.cls === 'RVShape')!;
  const flat = orientedExtent(shape);
  check('unturned, it reads 0°', !!flat && Math.abs(flat.angleRadians) < 1e-9, String(flat?.angleRadians));
  // The symbol is 10ft 3in long (circle edge to circle edge) and about 1ft deep.
  check('and measures the drawn symbol, not the arcs\' construction points', !!flat && Math.abs(flat.width - 1231) < 2 && flat.height < 130, `${flat?.width} x ${flat?.height}`);
  rotateNodeAboutPoint(doc, shape, (35 * Math.PI) / 180, { x: 590.5, y: -24 });
  const turned = orientedExtent(shape);
  check('turned 35°, it reads 35°', !!turned && Math.abs((turned.angleRadians * 180) / Math.PI - 35) < 0.01, String(turned && (turned.angleRadians * 180) / Math.PI));
  check(
    'and keeps its length rather than swelling to its box',
    !!turned && !!flat && Math.abs(turned.width - flat.width) < 1 && Math.abs(turned.height - flat.height) < 1,
    `${turned?.width.toFixed(1)} x ${turned?.height.toFixed(1)} vs ${flat?.width.toFixed(1)} x ${flat?.height.toFixed(1)}`,
  );
}

{
  // Room Viewer's drape: a zigzag with its upright circles at a low point at
  // one end and a high point at the other (90 units apart over 1224). Copied
  // joint to joint unchanged the run climbs; the next section is mirrored.
  const circle = (x: number, y: number) => [
    { type: 'bezier', pts: [x - 17, y, x - 17, y + 23, x + 17, y + 23, x + 17, y] },
    { type: 'bezier', pts: [x - 17, y, x - 17, y - 23, x + 17, y - 23, x + 17, y] },
  ];
  const zig: Array<{ type: string; pts: number[] }> = [];
  for (let i = 0; i < 8; i++) {
    const x0 = -612 + i * 153;
    const up = i % 2 === 0;
    zig.push({ type: 'line', pts: [x0, up ? 68 : -68, x0 + 153, up ? -68 : 68] });
  }
  const prims = [...zig, ...circle(-612, 45), ...circle(612, -45)].map((p) => ({
    ...p,
    selectId: 9,
    owner: "Pipe and Drape - 12 '",
  }));
  const items = collectJointItems(prims);
  check('a zigzag drape with uprights either side of its axis is staggered', items.get(9)?.staggered === true);
  const next = nextSectionOffset(items, 9);
  check(
    'its next section is mirrored onto the far upright',
    !!next?.mirrorAt && Math.abs(next.mirrorAt.x - 612) < 1 && Math.abs(next.mirrorAt.y + 45) < 1,
    JSON.stringify(next),
  );
  const level = [...zig, ...circle(-612, 0), ...circle(612, 0)].map((p) => ({ ...p, selectId: 9, owner: "Pipe and Drape - 12 '" }));
  check('a level drape is not staggered', !collectJointItems(level).get(9)?.staggered);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
