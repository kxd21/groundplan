/**
 * Truss joins end to end: straight sections at their ends, corner blocks on
 * the faces that take truss, circle-truss arcs at the ends of their centre
 * line. Read off the real placed geometry, turned as well as square.
 *
 *   npx tsx tools/truss-joints-test.ts
 */

import { readFileSync } from 'node:fs';

import type { CatalogProduct } from '../src/catalog/model.js';
import { generateSymbol } from '../src/catalog/symbols.js';
import { trussJoints as catalogJoints } from '../src/catalog/truss-symbols.js';
import { appendChild, rotateNodeAboutPoint } from '../src/format/edit.js';
import { outlineFromTracedPaths } from '../src/format/place.js';
import { createPlanDocument } from '../src/format/plan-skeleton.js';
import { parseArchive } from '../src/format/rv.js';
import { buildScene } from '../src/format/scene.js';
import { createShape } from '../src/format/synthesize.js';
import { serializeArchive } from '../src/format/write.js';
import { collectJointItems, isDrapeName, isTrussName, snapDrapeJoints } from '../src/renderer/src/item-joints.js';

let failed = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`);
}
const fmt = (ps: Array<{ x: number; y: number }>) => ps.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

const gear = JSON.parse(readFileSync('resources/modern-gear.json', 'utf8')) as CatalogProduct[];
const product = (name: string): CatalogProduct => {
  const p = gear.find((g) => g.name === name);
  if (!p) throw new Error(`no ${name}`);
  return p;
};

function plan(spots: Array<{ name: string; x: number; y: number; angle: number }>) {
  const made = createPlanDocument({
    identity: { date: '2026-01-01', venue: 'Fixture Hall', event: 'Fixture Event' },
    defaults: { roomName: 'Fixture Room' },
  });
  if (!made.ok || !made.doc || !made.skeleton) throw new Error(`fixture: ${made.reason}`);
  const doc = made.doc;
  for (const spot of spots) {
    const outline = outlineFromTracedPaths(generateSymbol(product(spot.name)).paths);
    const shape = createShape(doc, { name: spot.name, x: spot.x, y: spot.y, outline });
    if (!shape.ok || !shape.node) throw new Error(`fixture: ${shape.reason}`);
    appendChild(doc, made.skeleton.body, shape.node);
    // Turned the way the app turns a placed item.
    if (spot.angle) rotateNodeAboutPoint(doc, shape.node, spot.angle, { x: spot.x, y: spot.y });
  }
  const reread = parseArchive(serializeArchive(doc), doc.archiveStart);
  const items = [...collectJointItems(buildScene(reread).primitives).values()];
  return items.sort((a, b) => a.id - b.id);
}

/** Where a catalog joint lands once the piece sits at (x, y) turned by angle. */
function expected(name: string, x: number, y: number, angle: number) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return catalogJoints(product(name)).map((j) => ({ x: x + j.x * c - j.y * s, y: y + j.x * s + j.y * c }));
}
function sameSet(a: Array<{ x: number; y: number }>, b: Array<{ x: number; y: number }>, tol = 1.5): boolean {
  return a.length === b.length && b.every((q) => a.some((p) => Math.hypot(p.x - q.x, p.y - q.y) <= tol));
}

console.log('names');
check('a 12" section is truss', isTrussName('12" Box Truss 10 ft'));
check('a corner block is truss', isTrussName('20.5" Box Truss Corner Block 3-Way Corner'));
check('circle truss is truss', isTrussName('12" Circle Truss 10 ft Quarter Arc'));
check('Room Viewer truss is truss', isTrussName("Truss - 10'"));
check('a truss tower is not a run', !isTrussName('20.5" Box Truss Tower with 36" Base'));
check('a side view is not a run', !isTrussName('Triangle Truss (SV)'));
check('truss is not drape', !isDrapeName('12" Box Truss 10 ft'));

for (const angle of [0, 0.6]) {
  const turned = angle ? ' (turned)' : '';
  console.log(`\npieces${turned}`);
  const cases: Array<[string, number]> = [
    ['12" Box Truss 10 ft', 2],
    ['20.5" Box Truss 4 ft', 2],
    ['12" Box Truss Corner Block 2-Way Corner', 2],
    ['20.5" Box Truss Corner Block 4-Way Tee', 3],
    ['12" Box Truss Corner Block 6-Way Block', 4],
    ['12" Circle Truss 10 ft Quarter Arc', 2],
    ['20.5" Circle Truss 30 ft Half Circle', 2],
  ];
  for (const [name, count] of cases) {
    const [item] = plan([{ name, x: 500, y: -300, angle }]);
    const want = expected(name, 500, -300, angle);
    check(`${name}${turned}: ${count} joints where the truss joins`, !!item && item.family === 'truss' && sameSet(item.joints, want) && want.length === count, item ? `${fmt(item.joints)} vs ${fmt(want)}` : 'none');
  }
  const [full] = plan([{ name: '12" Circle Truss 10 ft Full Circle', x: 0, y: 0, angle }]);
  check(`a full circle has no free ends${turned}`, !full);
}

console.log('\nlocking');
{
  // A 10 ft section 0.8" short of a 2-way corner's face locks flush to it.
  const items = plan([
    { name: '12" Box Truss Corner Block 2-Way Corner', x: 0, y: 0, angle: 0 },
    { name: '12" Box Truss 10 ft', x: 60 + 600 + 8, y: 0, angle: 0 },
  ]);
  const map = new Map(items.map((i) => [i.id, i]));
  const hit = snapDrapeJoints(map, [items[1]!.id], { dx: 0, dy: 0 }, 1);
  check('a section locks onto the corner block', !!hit && Math.abs(hit.dx + 8) < 1 && Math.abs(hit.dy) < 1, JSON.stringify(hit));
}

if (failed) {
  console.error(`\n${failed} truss joint check(s) failed`);
  process.exit(1);
}
console.log('\ntruss joints ok');
