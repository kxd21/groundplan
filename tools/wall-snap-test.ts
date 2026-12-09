/**
 * Wall-snap for door placement.
 *
 *   npx tsx tools/wall-snap-test.ts
 */
import { doorFacingTurn, nearestWallSnap, wantsWallSnap, WALL_SNAP_REACH } from '../src/format/wall-snap.js';
import { wall } from '../src/format/room.js';
import { UNITS_PER_FOOT as F } from '../src/format/constants.js';

const checks: Array<[string, boolean, string?]> = [];
const check = (n: string, ok: boolean, d?: string) => checks.push([n, ok, d]);

check('doors want snap', wantsWallSnap('Door - Double (Out)'));
check('chairs do not', !wantsWallSnap('Chair 20.5W X 23.23D'));

const walls = [
  wall({ x: -100 * F, y: -50 * F }, { x: 100 * F, y: -50 * F }),
  wall({ x: 100 * F, y: -50 * F }, { x: 100 * F, y: 50 * F }),
  wall({ x: 100 * F, y: 50 * F }, { x: -100 * F, y: 50 * F }),
  wall({ x: -100 * F, y: 50 * F }, { x: -100 * F, y: -50 * F }),
];

const onSouth = nearestWallSnap(walls, 0, -48 * F);
check('snaps toward south wall', !!onSouth && Math.abs(onSouth!.y - -50 * F) < 1, `${onSouth?.y}`);
check('south wall angle ~0°', !!onSouth && Math.abs(onSouth!.angle) < 0.01, `${onSouth?.angle}`);

const onEast = nearestWallSnap(walls, 97 * F, 0);
check('snaps toward east wall', !!onEast && Math.abs(onEast!.x - 100 * F) < 1, `${onEast?.x}`);
check(
  'east wall angle ~90°',
  !!onEast && Math.abs(Math.abs(onEast!.angle) - Math.PI / 2) < 0.05,
  `${onEast?.angle}`,
);

const far = nearestWallSnap(walls, 0, 0);
check('centre of room does not snap', far == null || far.distance > WALL_SNAP_REACH);

// Room Viewer's door symbols open along their own -y for "(In)" and +y for
// "(Out)", and its plans set that side toward the room. Which way a wall was
// drawn must not decide it.
{
  const facing = (turn: number) => ({ x: Math.sin(turn), y: -Math.cos(turn) });
  const centre = { x: 0, y: 0 };
  for (const [label, a, b, at] of [
    ['west wall drawn down', { x: -100 * F, y: 50 * F }, { x: -100 * F, y: -50 * F }, { x: -99 * F, y: 0 }],
    ['west wall drawn up', { x: -100 * F, y: -50 * F }, { x: -100 * F, y: 50 * F }, { x: -99 * F, y: 0 }],
    ['south wall drawn right', { x: -100 * F, y: -50 * F }, { x: 100 * F, y: -50 * F }, { x: 0, y: -49 * F }],
  ] as const) {
    const snap = nearestWallSnap([wall(a, b)], at.x, at.y)!;
    const inTurn = doorFacingTurn(snap, 'Door - Double (In)', centre);
    const outTurn = doorFacingTurn(snap, 'Door - Double (Out)', centre);
    const inDir = facing(inTurn);
    const outDir = facing(outTurn);
    check(`an (In) door opens toward the room (${label})`, inDir.x * (centre.x - snap.x) + inDir.y * (centre.y - snap.y) > 0);
    check(`an (Out) door is set the other way round (${label})`, outDir.x * (centre.x - snap.x) + outDir.y * (centre.y - snap.y) < 0);
  }
}

let failed = 0;
for (const [name, ok, detail] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? ` — ${detail}` : ''}`);
  if (!ok) failed++;
}
console.log(failed ? `${failed} failed` : `${checks.length}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
