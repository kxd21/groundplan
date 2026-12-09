/**
 * Turning the plan view: the screen/frame mapping, readable labels and
 * arrow-key nudges.
 *
 *   npx tsx tools/view-rotation-test.ts
 */

import {
  formatViewAngle,
  frameToScreen,
  nearestQuarterTurn,
  normalizeDegrees,
  nudgeForView,
  readableDegrees,
  readsUpsideDown,
  screenToFrame,
  snapDegrees,
  visibleFrameBox,
  settleTwist,
  twoFingerView,
  bearingDegrees,
} from '../src/renderer/src/view-rotation.js';

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) {
    passed++;
    console.log(`  pass  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;

// Angles wrap into (-180, 180].
check('normalize 270 → -90', normalizeDegrees(270) === -90);
check('normalize -180 → 180', normalizeDegrees(-180) === 180);
check('normalize 360 → 0', normalizeDegrees(360) === 0 && !Object.is(normalizeDegrees(-360), -0));
check('normalize NaN → 0', normalizeDegrees(Number.NaN) === 0);

// Screen ↔ frame round trip at awkward angles, about an off-origin pivot.
const pivot = { x: 400, y: 300 };
for (const deg of [0, 90, -90, 180, 33.3, -147]) {
  const s = { x: 123.4, y: 567.8 };
  const back = frameToScreen(screenToFrame(s, pivot, deg), pivot, deg);
  check(`round trip at ${deg}°`, near(back.x, s.x) && near(back.y, s.y), JSON.stringify(back));
}
// The pivot itself never moves.
{
  const f = screenToFrame(pivot, pivot, 71);
  check('pivot is fixed', near(f.x, pivot.x) && near(f.y, pivot.y));
}
// Turning the view 90° clockwise puts what was to the right of centre below it.
{
  const s = frameToScreen({ x: 500, y: 300 }, pivot, 90);
  check('90° clockwise: right goes down', near(s.x, 400) && near(s.y, 400), JSON.stringify(s));
}

// The visible part of the frame grows when turned so the corners are covered.
{
  const box = visibleFrameBox(800, 600, pivot, 90);
  check('90° box swaps width and height', near(box.width, 600) && near(box.height, 800));
  const box45 = visibleFrameBox(800, 600, pivot, 45);
  check('45° box covers the corners', box45.width > 800 && box45.height > 600);
  const flat = visibleFrameBox(800, 600, pivot, 0);
  check('upright box is the canvas', flat.x === 0 && flat.y === 0 && flat.width === 800 && flat.height === 600);
}

// Labels never read upside down; a quarter turn keeps its direction.
check('0° reads fine', !readsUpsideDown(0));
check('90° reads fine', !readsUpsideDown(90));
check('-90° flips to 90°', readsUpsideDown(-90) && readableDegrees(-90) === 90);
check('180° flips to 0°', readableDegrees(180) === 0);
check('135° flips to -45°', readableDegrees(135) === -45);
check('-60° stays', readableDegrees(-60) === -60);
check('a label turned by the view and its own angle stays readable', !readsUpsideDown(readableDegrees(90 + 120)));

// Quarter turns and snapping.
check('nearest quarter of 44° is 0', nearestQuarterTurn(44) === 0);
check('nearest quarter of 46° is 90', nearestQuarterTurn(46) === 90);
check('nearest quarter of -170° is 180', nearestQuarterTurn(-170) === 180);
check('snap 22° to 15° steps', snapDegrees(22, 15) === 15 && snapDegrees(23, 15) === 30);
check('no snap keeps the angle', snapDegrees(22.4, 0) === 22.4);

// Arrow keys move the selection that way on screen, whichever way the view is turned.
{
  // Up arrow, screen vector (0,-1). Viewed 90° clockwise, plan +x points
  // down the screen, so "up on screen" is plan -x, which is screen-frame -x.
  const up90 = nudgeForView({ x: 0, y: -1 }, 90);
  check('up arrow at 90° runs along -x', near(up90.x, -1) && near(up90.y, 0), JSON.stringify(up90));
  const up0 = nudgeForView({ x: 0, y: -1 }, 0);
  check('up arrow upright is unchanged', up0.x === 0 && up0.y === -1);
  const right30 = nudgeForView({ x: 1, y: 0 }, 30);
  check('a free 30° view nudges along the nearest plan axis', right30.x === 1 && right30.y === 0);
  const left180 = nudgeForView({ x: -1, y: 0 }, 180);
  check('left arrow at 180° runs along +x', near(left180.x, 1) && near(left180.y, 0));
}

check('formats angles', formatViewAngle(-37.54) === '-37.5°' && formatViewAngle(-0.01) === '0°');

// A twist that ends near a right angle settles on it; elsewhere it stays put.
check('twist ending at 87° settles at 90°', settleTwist(87) === 90);
check('twist ending at -176° settles at 180°', settleTwist(-176) === 180);
check('twist ending at 30° stays', settleTwist(30) === 30);

// Two fingers: what was under their midpoint stays under it.
{
  const start = { scale: 0.05, offsetX: 400, offsetY: 300, rotation: 0 };
  const from = { a: { x: 300, y: 300 }, b: { x: 500, y: 300 } };
  // Spread to twice the distance, turn 90° clockwise, and slide right 50px.
  const to = { a: { x: 450, y: 100 }, b: { x: 450, y: 500 } };
  const pivot = { x: 400, y: 300 };
  const turn = bearingDegrees(to.a, to.b) - bearingDegrees(from.a, from.b);
  check('bearing change is a quarter turn', near(turn, 90));
  const next = twoFingerView(start, from, to, pivot, turn);
  check('spread doubles the scale', near(next.scale, 0.1));
  check('twist turns the view', near(next.rotation, 90));
  // The plan point under the first midpoint (400,300) was plan (0,0).
  const f = frameToScreen({ x: 0 * next.scale + next.offsetX, y: -0 * next.scale + next.offsetY }, pivot, next.rotation);
  check('the point under the fingers follows them', near(f.x, 450) && near(f.y, 300), JSON.stringify(f));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
