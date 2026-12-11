/** Seat view geometry: clear gaps between shapes and seat order. */
import assert from 'node:assert/strict';
import { closestOnPolygon, gapBetween, insidePolygon, seatOrder, tablePlaces } from '../src/renderer/src/seat-view.js';
import { seatReportHtml } from '../src/renderer/src/seat-report.js';
import { rateSeat, rateSight, ratingLine, type Sight } from '../src/renderer/src/seat-ratings.js';
import * as THREE from 'three';
import type { Room3D } from '../src/renderer/src/gear3d/placement.js';
import { rateSeats } from '../src/renderer/src/seat-sightlines.js';
import { findSavedView, nextViewName, parseSavedViews } from '../src/format/saved-views.js';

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

// Seat ratings: rules of thumb.
const sight = (over: Partial<Sight> = {}): Sight => ({
  target: 'Screen',
  distance: 10,
  picture: 2,
  offAxis: 10,
  up: 8,
  blocked: 'clear',
  ...over,
});
assert.equal(rateSight(sight()).grade, 0); // 5 picture heights, straight on
assert.equal(rateSight(sight({ distance: 14 })).grade, 1); // 7 heights
assert.equal(rateSight(sight({ distance: 20 })).grade, 2); // 10 heights
assert.equal(rateSight(sight({ distance: 2 })).grade, 1); // too close
assert.equal(rateSight(sight({ offAxis: 50 })).grade, 1);
assert.equal(rateSight(sight({ offAxis: 70 })).grade, 2);
assert.equal(rateSight(sight({ up: 35 })).grade, 1);
assert.equal(rateSight(sight({ blocked: 'partly', blocker: 'Truss' })).grade, 1);
const blocked = rateSight(sight({ blocked: 'blocked', blocker: 'Line array' }));
assert.equal(blocked.grade, 2);
assert.equal(blocked.reasons[0], 'Line array blocks the screen');
// The best screen counts; a blocked one does not spoil a clear one.
assert.equal(rateSeat([sight({ blocked: 'blocked' }), sight()])!.grade, 0);
assert.equal(rateSeat([]), null);
assert.equal(ratingLine(rateSeat([sight()])), 'Good view');
assert.equal(ratingLine(rateSeat([sight({ offAxis: 50 })])), 'Fair view: 50° off to the side of the screen');
// Worse seats score higher inside a grade.
assert.ok(rateSight(sight({ distance: 15 })).score > rateSight(sight({ distance: 13 })).score);

// Saved views: damaged entries and repeats are dropped; names are found case-blind.
const views = parseSavedViews([
  { id: 'a', name: 'From FOH', position: [0, 1, 2], target: [0, 1, 0] },
  { id: 'a', name: 'Again', position: [0, 1, 2], target: [0, 1, 0] },
  { id: 'b', name: '', position: [0, 1, 2], target: [0, 1, 0] },
  { id: 'c', name: 'CEO table', position: [0, 1], target: [0, 1, 0] },
  { id: 'd', name: 'Seat 12', position: [1, 1, 1], target: [0, 1, 0], seatId: 12, fov: 58 },
]);
assert.deepEqual(views.map((v) => v.id), ['a', 'd']);
assert.equal(findSavedView(views, 'from foh')?.id, 'a');
assert.equal(findSavedView(views, 'd')?.seatId, 12);
assert.equal(nextViewName(views), 'View 3');

// Sightlines in a tiny room: a 10 ft screen at the front (facing +y), one
// chair 30 ft back, and a speaker cabinet that can stand between them.
{
  const U = 120; // plan units per foot
  const FTM = 0.3048;
  const item = (id: number, kind: string, x: number, y: number, w: number, d: number, facing = Math.PI / 2) =>
    ({ id, name: kind, kind, x: x * U, y: y * U, w: w * U, d: d * U, facing, outline: [] }) as unknown as Room3D['items'][number];
  const room = {
    walls: [],
    partitions: [],
    floorLines: [],
    drapes: [],
    items: [item(1, 'screen', 0, 0, 10, 1), item(2, 'chair', 0, 30, 1.5, 1.5, -Math.PI / 2), item(3, 'speaker', 8, 15, 2, 2)],
    minX: -600,
    minY: -100,
    maxX: 600,
    maxY: 4000,
    stage: null,
    audience: null,
  } as Room3D;
  // World boxes: plan (x, y) feet sit at world (x, -y) (gear3d/frame.ts).
  const box = (x: number, y: number, w: number, d: number, h0: number, h1: number) =>
    new THREE.Box3(new THREE.Vector3((x - w / 2) * FTM, h0 * FTM, -(y + d / 2) * FTM), new THREE.Vector3((x + w / 2) * FTM, h1 * FTM, -(y - d / 2) * FTM));
  const fp = new Map([
    [1, box(0, 0, 10, 1, 4, 12)],
    [2, box(0, 30, 1.5, 1.5, 0, 3)],
    [3, box(8, 15, 2, 2, 0, 12)],
  ]);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2 * FTM, 12 * FTM, 2 * FTM));
  cab.position.set(8 * FTM, 6 * FTM, -15 * FTM);
  cab.updateMatrixWorld(true);
  cab.userData.ids = [3];
  const input = { room, footprints: fp, pick: [cab] };
  assert.equal(rateSeats(input).get(2)?.grade, 0, 'clear view');
  // Moving the cabinet 8 ft left puts it straight in the way.
  const moved = rateSeats({ ...input, moved: new Map([[3, { dx: -8 * FTM, dz: 0 }]]) }).get(2)!;
  assert.equal(moved.grade, 2, 'blocked view');
  assert.equal(moved.reasons[0], 'speaker blocks the screen');
  // only: just the seats asked for.
  assert.equal(rateSeats({ ...input, only: [99] }).size, 0);
  // A guest 3 ft in front, on the same floor: their head hides part of the picture.
  const crowded = {
    ...input,
    room: { ...room, items: [...room.items, item(4, 'chair', 0, 27, 1.5, 1.5, -Math.PI / 2)] },
    footprints: new Map([...fp, [4, box(0, 27, 1.5, 1.5, 0, 3)]]),
  };
  const behind = rateSeats(crowded).get(2)!;
  assert.equal(behind.grade, 1);
  assert.equal(behind.reasons[0], 'The guest in front blocks part of the screen');
  assert.equal(rateSeats({ ...crowded, heads: false }).get(2)!.grade, 0);
  assert.equal(rateSeats(crowded).get(4)!.grade, 0, 'the front guest sees fine');
}

// Table and seat: a numbered round table, chairs counted clockwise from the stage side.
{
  const T = (id: number, kind: string, x: number, y: number, w = 18) => ({ id, kind, x, y, w, d: w });
  const room = {
    stage: [0, -1000] as [number, number],
    items: [T(10, 'table-round', 0, 0, 660), T(11, 'chair', 0, -420), T(12, 'chair', 420, 0), T(13, 'chair', 0, 420), T(14, 'chair', -420, 0), T(20, 'chair', 5000, 5000)],
  };
  const places = tablePlaces(room, [{ x: 10, y: 5, text: '12' }, { x: 3000, y: 0, text: 'Buffet' }]);
  assert.equal(places.get(11), 'Table 12, seat 1'); // toward the stage
  // Then clockwise on the plan (+y up the page): stage side, left, far side, right.
  assert.equal(places.get(14), 'Table 12, seat 2');
  assert.equal(places.get(13), 'Table 12, seat 3');
  assert.equal(places.get(12), 'Table 12, seat 4');
  assert.equal(places.has(20), false); // not at a table
  assert.equal(tablePlaces(room, []).size, 0); // no numbers, no places
}

// The ratings page lists the seats to check, worst first.
{
  const room = { walls: [], partitions: [], floorLines: [], drapes: [], items: [], minX: 0, minY: 0, maxX: 1000, maxY: 1000, stage: null, audience: null } as Room3D;
  const r = (grade: 0 | 1 | 2, reason?: string) => ({ grade, reasons: reason ? [reason] : [], score: grade * 10 });
  const html = seatReportHtml({
    planName: 'Gala <Ballroom>',
    room,
    seats: [
      { id: 1, n: 1, name: 'Table 1, seat 1', x: 100, y: 100, rating: r(0) },
      { id: 2, n: 2, name: 'Table 1, seat 2', x: 200, y: 100, rating: r(1, '7.0 picture heights from the screen') },
      { id: 3, n: 3, name: 'Table 2, seat 1', x: 300, y: 100, rating: r(2, 'Truss blocks the screen') },
    ],
    colors: ['#0a0', '#fa0', '#e00'],
    date: 'December 10, 2026',
  });
  assert.ok(html.includes('Gala &lt;Ballroom&gt;'));
  assert.ok(html.indexOf('Truss blocks') < html.indexOf('7.0 picture'), 'poor seats first');
  assert.ok(html.includes('<b>1</b> good'));
  assert.ok(!html.includes('<script'));
}

console.log('seat-view-test: ok');
