/** Hanging lights in 3D Edit: which truss or tree catches a dragged light, and where it lands. */
import { hangAt, type Hanger } from '../src/renderer/src/plan3d-edit.js';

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

console.log(`${5 - failed} passed, ${failed} failed`);
if (failed) process.exit(1);
