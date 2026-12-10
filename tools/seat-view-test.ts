/** Seat view geometry: clear gaps between shapes and seat order. */
import assert from 'node:assert/strict';
import { closestOnPolygon, gapBetween, insidePolygon, seatOrder } from '../src/renderer/src/seat-view.js';

type P = [number, number];
const sq = (x: number, z: number, s = 1): P[] => [
  [x, z],
  [x + s, z],
  [x + s, z + s],
  [x, z + s],
];

// Two squares 2 m apart side by side: 2 m clear.
let g = gapBetween(sq(0, 0), sq(3, 0));
assert.ok(Math.abs(g.gap - 2) < 1e-9, `gap ${g.gap}`);
// Diagonal corners: sqrt(2).
g = gapBetween(sq(0, 0), sq(2, 2));
assert.ok(Math.abs(g.gap - Math.SQRT2) < 1e-9);
// Overlap: zero.
assert.equal(gapBetween(sq(0, 0, 2), sq(1, 1)).gap, 0);
// A small square inside a big one: zero.
assert.equal(gapBetween(sq(0, 0, 10), sq(4, 4)).gap, 0);

assert.ok(insidePolygon([0.5, 0.5], sq(0, 0)));
assert.ok(!insidePolygon([1.5, 0.5], sq(0, 0)));
assert.deepEqual(closestOnPolygon([0.5, 3], sq(0, 0)), [0.5, 1]);

// Stage at z = 0, audience toward +z. Two rows of three; looking at the
// stage (toward -z) the audience's right is +x.
const seats = [
  { x: 0, z: 5.1, n: 'b2' },
  { x: 1, z: 4, n: 'a3' },
  { x: -1, z: 4.1, n: 'a1' },
  { x: 0, z: 4, n: 'a2' },
  { x: -1, z: 5, n: 'b1' },
  { x: 1, z: 5, n: 'b3' },
];
const order = seatOrder(seats, [0, 0], [0, 5]).map((s) => s.n);
// Front row first, left to right as the audience sees the stage, then the next row.
assert.deepEqual(order, ['a1', 'a2', 'a3', 'b1', 'b2', 'b3']);

console.log('seat-view-test: ok');
