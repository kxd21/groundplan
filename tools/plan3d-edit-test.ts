/** Hanging lights in 3D Edit: which truss or tree catches a dragged light, and where it lands. */
import * as THREE from 'three';
import { hangAt, type Hanger } from '../src/renderer/src/plan3d-edit.js';
import { pathLength, routeCable, segmentCrossesRect, snapDirection, stockFor } from '../src/renderer/src/cable3d.js';

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
};

const FT = 120;
// A 20 ft truss along x at y = 0, and a light tree at (0, 30 ft).
const hangers: Hanger[] = [
  { kind: 'truss', x: 0, y: 0, ux: 1, uy: 0, half: 10 * FT, bar: 5, under: true },
  { kind: 'tree', x: 0, y: 30 * FT, ux: 1, uy: 0, half: 0, bar: 2.6, under: false },
];

const a = hangAt(hangers, 4 * FT, 1.5 * FT);
check('a light 18in off the truss snaps onto its line', !!a && a.hanger.kind === 'truss' && a.x === 4 * FT && a.y === 0);
const b = hangAt(hangers, 14 * FT, 0);
check('past the end of the truss nothing catches it', b == null);
const c = hangAt(hangers, 4 * FT, 5 * FT);
check('5 ft off the truss stays on the floor', c == null);
const d = hangAt(hangers, 1 * FT, 29 * FT);
check('near a light tree it goes to the tree centre', !!d && d.hanger.kind === 'tree' && d.x === 0 && d.y === 30 * FT);
const e = hangAt(hangers, 10.3 * FT, 0.5 * FT);
check('just past the end it lands on the end of the truss', !!e && e.x === 10 * FT);

// Cable runs in 3D.
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const route = routeCable([V(0, 0, 0), V(10, 0, 0), V(10, 5, 0)], 0.02);
check('a run up a truss climbs straight up at the truss', route.length === 3 && route[2]!.y === 5 && route[1]!.x === 10 && route[1]!.y === 0.02);
const drop = routeCable([V(0, 5, 0), V(10, 0, 0)], 0.02);
check('a run off a flown light drops first, then runs along the floor', drop.length === 3 && drop[1]!.x === 0 && drop[1]!.y === 0.02);
check('its length counts the climb', Math.abs(pathLength(route) - (10 + 4.98)) < 1e-6);
check('38 ft of run pulls a 50 ft cable', stockFor(38 * 0.3048, false) === "50'");
check('metric runs pull metric stock', stockFor(12, true) === '15 m');
check('a run longer than any stock says so', stockFor(200, false) === null);
const near = snapDirection(V(0, 0, 0), V(10, 0, 0.5), false);
check('nearly square runs snap square', Math.abs(near.z) < 1e-9);
const off = snapDirection(V(0, 0, 0), V(10, 0, 3), false);
check('a run at 17° keeps its angle', off.z === 3);
const strict = snapDirection(V(0, 0, 0), V(10, 0, 3), true);
check('Shift forces 45° steps', Math.abs(strict.z) < 1e-9);
// A door 6 ft wide facing +x at the origin (plan units, 1 unit = 1 cm here).
const door = { x: 0, y: 0, facing: 0, w: 200, d: 100 };
check('a run through a door zone is caught', segmentCrossesRect(V(-3, 0, 0), V(3, 0, 0), door, 0.01));
check('a run beside it is not', !segmentCrossesRect(V(-3, 0, 2), V(3, 0, 2), door, 0.01));

console.log(`${16 - failed} passed, ${failed} failed`);
if (failed) process.exit(1);
