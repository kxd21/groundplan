/**
 * Walls stay joined when one is dragged, and the Line tool grabs a wall's body.
 *
 *   npx tsx tools/wall-joins-test.ts
 *
 * Prince (2026-12-09): moving a wall left the side walls behind, and with the
 * Line tool still in hand the drag drew a new wall instead of moving it.
 */

import assert from 'node:assert/strict';
import { findJoinedEnds, stretchedPoints, wallBodyUnder, type JoinPrimitive } from '../src/renderer/src/wall-joins.js';

let id = 0;
const line = (selectId: number, ...pts: number[]): JoinPrimitive => ({
  id: ++id,
  nodeId: selectId,
  selectId,
  cls: pts.length > 4 ? 'RVSegmentPoly' : 'RVSegmentLine',
  type: pts.length > 4 ? 'polyline' : 'line',
  pts,
});

// A U of three walls: left (1), bottom (2), right (3), plus a stray line (4)
// and a chair outline (5) whose corner happens to touch the bottom wall.
const left = line(1, 0, 0, 0, 1000);
const bottom = line(2, 0, 1000, 1500, 1000);
const right = line(3, 1500, 1000, 1500, 0);
const stray = line(4, 3000, 3000, 4000, 3000);
const chair: JoinPrimitive = { ...line(5, 1500, 1000, 1600, 1100), owner: 'Chair' };
const rect: JoinPrimitive = { ...line(6, 0, 1000, 0, 1200), cls: 'RVSegmentRect', type: 'polygon' };
const all = [left, bottom, right, stray, chair, rect];

{
  const ends = findJoinedEnds(all, new Set([2]), new Set(), 2);
  assert.deepEqual(
    ends.map((e) => [e.selectId, e.pointIndex]).sort(),
    [
      [1, 1],
      [3, 0],
    ],
    'dragging the bottom wall carries the near end of both side walls, nothing else',
  );
  const leftEnds = ends.filter((e) => e.selectId === 1);
  assert.deepEqual(stretchedPoints(left.pts, leftEnds, 0, 500), [0, 0, 0, 1500], 'the side wall stretches');
}

{
  const ends = findJoinedEnds(all, new Set([2]), new Set([3]), 2);
  assert.deepEqual(ends.map((e) => e.selectId), [1], 'a locked neighbour stays put');
}

{
  const ends = findJoinedEnds(all, new Set([1, 2]), new Set(), 2);
  assert.deepEqual(ends.map((e) => [e.selectId, e.pointIndex]), [[3, 0]], 'a selected neighbour moves whole, not stretched');
}

{
  const ends = findJoinedEnds(all, new Set([5]), new Set(), 2);
  assert.equal(ends.length, 0, 'moving a catalogue item never drags walls along');
}

{
  const nearly = line(7, 0, 1001.5, -800, 1001.5);
  const ends = findJoinedEnds([bottom, nearly], new Set([2]), new Set(), 2);
  assert.equal(ends.length, 1, 'a corner within reach counts as joined');
  assert.equal(findJoinedEnds([bottom, nearly], new Set([2]), new Set(), 1).length, 0, 'beyond reach it does not');
}

{
  // The middle of the bottom wall is its body; its corner is not.
  assert.equal(wallBodyUnder(all, { x: 750, y: 1003 }, 6, 12, new Set()), 2, 'press mid-wall grabs it');
  assert.equal(wallBodyUnder(all, { x: 5, y: 1000 }, 6, 12, new Set()), null, 'press on a corner draws from it');
  assert.equal(wallBodyUnder(all, { x: 750, y: 1003 }, 6, 12, new Set([2])), null, 'locked walls are not grabbed');
  assert.equal(wallBodyUnder(all, { x: 750, y: 1500 }, 6, 12, new Set()), null, 'empty floor draws');
}

console.log('wall-joins: ok');
