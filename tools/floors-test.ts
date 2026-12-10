/** Floors: parsing, which items show on which floor, stair sizes, walking and elevation profiles. */
import assert from 'node:assert/strict';
import {
  findFloor,
  floorBases,
  floorHeight,
  floorsByHeight,
  itemFloors,
  nextFloorElevation,
  otherFloorIds,
  parseFloors,
  stairPlan,
  type FloorsInfo,
} from '../src/format/floors.js';
import { COMPANION_FORMAT, COMPANION_VERSION, parseCompanion } from '../src/format/companion.js';
import { groundAt } from '../src/renderer/src/walk-view.js';
import type { WalkMap } from '../src/renderer/src/Plan3DView.js';
import { floorLinkProfile } from '../src/renderer/src/ElevationCanvas.js';

const FT = 120;
const IN = 10;

// Parsing drops junk and duplicate ids, keeps areas.
const floors = parseFloors([
  { id: 'floor-1', name: 'Ballroom', elevation: 0 },
  { id: 'floor-2', name: 'Balcony', elevation: 14 * FT, area: { x: 0, y: 0, width: 40 * FT, height: 12 * FT } },
  { id: 'floor-2', name: 'Copy', elevation: 1 },
  { id: 'floor-3', name: 'Pit', elevation: -3 * FT },
  { name: 'no id', elevation: 5 },
  'junk',
]);
assert.deepEqual(
  floors.map((f) => f.id),
  ['floor-1', 'floor-2', 'floor-3'],
);
assert.ok(floors[1]!.area && floors[1]!.area.width === 40 * FT);
assert.deepEqual(
  floorsByHeight(floors).map((f) => f.name),
  ['Pit', 'Ballroom', 'Balcony'],
);

// Floors are found by id, name or number (lowest first).
assert.equal(findFloor(floors, 'balcony')?.id, 'floor-2');
assert.equal(findFloor(floors, 1)?.name, 'Pit');
assert.equal(findFloor(floors, '3')?.name, 'Balcony');
assert.equal(findFloor(floors, 'attic'), null);

// The next floor goes one storey above the top one.
assert.ok(nextFloorElevation(floors, 20 * FT) > 14 * FT);
// A whole floor reaches up to the next whole floor; an area floor does not cap it.
assert.equal(floorHeight(floors[2]!, floors, 20 * FT), 3 * FT);
// A balcony at 14 ft under a 20 ft ceiling has 6 ft over it; a storey above the ceiling gets a default height.
assert.equal(floorHeight(floors[1]!, floors, 20 * FT), 6 * FT);
assert.equal(floorHeight({ id: 'x', name: 'Roof', elevation: 30 * FT }, [], 20 * FT), 14 * FT);

// Stairs: 7" risers at most, 11" treads.
const stair = stairPlan(14 * FT);
assert.equal(stair.steps, 24);
assert.ok(stair.riser <= 7 * IN + 1e-9);
assert.equal(stair.run, 23 * 11 * IN);

// Items: a stair shows on both its floors, an elevator on every floor it passes.
const info: FloorsInfo = {
  floors: floorsByHeight(floors),
  active: 'floor-1',
  items: [
    { id: 1, floor: 'floor-1' },
    { id: 2, floor: 'floor-2' },
    { id: 3, floor: 'floor-1', toFloor: 'floor-2', link: 'stair', climb: 0 },
    { id: 4, floor: 'floor-3', toFloor: 'floor-2', link: 'elevator', climb: 0 },
    { id: 5, floor: 'floor-3' },
  ],
};
assert.deepEqual([...itemFloors(info.items[3]!, info.floors)].sort(), ['floor-1', 'floor-2', 'floor-3']);
assert.deepEqual(otherFloorIds(info).sort(), [2, 5]);
assert.deepEqual(otherFloorIds(info, 'floor-2').sort(), [1, 5]);
const bases = floorBases(info);
assert.equal(bases.get(2), 14 * FT);
assert.equal(bases.get(5), -3 * FT);
assert.equal(bases.get(1) ?? 0, 0);
// One floor: nothing fades.
assert.deepEqual(otherFloorIds({ ...info, floors: [info.floors[1]!] }), []);

// The companion file keeps floors and per-item floor links.
const companion = parseCompanion({
  format: COMPANION_FORMAT,
  version: COMPANION_VERSION,
  plan: { digest: 'a'.repeat(64), bytes: 1 },
  floors: [{ id: 'floor-1', name: 'Floor 1', elevation: 0 }],
  overrides: [{ key: 'Stair@1,2', floor: 'floor-1', toFloor: 'floor-2', link: 'stair' }],
});
assert.equal(companion?.floors?.length, 1);
assert.equal(companion?.overrides[0]?.toFloor, 'floor-2');
assert.equal(companion?.overrides[0]?.link, 'stair');

// Walking: a stair along +x from y 0 to 3 m, a floor at 0 and a floor at 3 m beyond it.
const map: WalkMap = {
  floors: [
    { id: 'a', name: 'A', y: 0, rect: { minX: -10, minZ: -10, maxX: 20, maxZ: 10 } },
    { id: 'b', name: 'B', y: 3, rect: { minX: 6, minZ: -10, maxX: 20, maxZ: 10 } },
  ],
  stairs: [{ id: 9, x: 3, z: 0, ux: 1, uz: 0, run: 6, width: 1.2, y0: 0, y1: 3 }],
  elevators: [],
};
assert.equal(groundAt(map, -5, 0, 0), 0);
const half = groundAt(map, 3, 0, 1.4);
assert.ok(half != null && Math.abs(half - 1.5) < 0.3, `half way up: ${half}`);
assert.equal(groundAt(map, 10, 0, 3), 3);
// The top step is a landing: a flight drawn short of the floor above still gets you there.
assert.equal(groundAt({ ...map, floors: [map.floors[0]!, { ...map.floors[1]!, rect: { ...map.floors[1]!.rect, minX: 6.5 } }] }, 6.3, 0, 3), 3);
// Off the edge of the upper floor beside the stair: a drop, so no step.
assert.equal(groundAt(map, 10, 0, 0), 0);

// Elevation views: a stair seen side on climbs; an elevator draws a shaft to the top stop.
const sorted = floorsByHeight(floors);
const side = floorLinkProfile(info.items[2]!, sorted, stair.run, 'front');
assert.ok(side && side.height >= 14 * FT - 1, `stair profile height ${side?.height}`);
const lift = floorLinkProfile(info.items[3]!, sorted, 7 * FT, 'side');
assert.ok(lift && lift.height >= 17 * FT - 1, `elevator profile height ${lift?.height}`);

console.log('floors: ok');
