/**
 * Free curves: drawn through three points or to a typed number, and still on
 * the true circle after a save.
 *
 *   npx tsx tools/arc-draw-test.ts
 */

import { loadBuffer, UNITS_PER_FOOT } from '../src/format/index.js';
import { indexDocument } from '../src/format/edit.js';
import { packContainer, verifyWritable } from '../src/format/write.js';
import { arcMidpoint, bulgeFromEntry, bulgeThroughPoint, describeArc, sideOfChord } from '../src/format/curve.js';
import { drawArc, drawArcThrough } from '../src/format/arc-draw.js';
import { arcOf } from '../src/format/room.js';
import { fixturePlanBuffer } from './test-fixture.js';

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
const near = (a: number, b: number, tolerance = 1e-6) => Math.abs(a - b) <= tolerance;
const F = UNITS_PER_FOOT;
const IN = F / 12;

console.log('the geometry\n');
{
  const a = { x: 0, y: 0 };
  const b = { x: 40 * F, y: 0 };
  // Cursor below the chord (to its right, walking +x).
  const cursor = { x: 20 * F, y: -6 * F };
  const side = sideOfChord(a, b, cursor);
  check('a point below a left-to-right chord is on its right', side === 1);
  const bulge = bulgeFromEntry(a, b, 'radius', 50 * F, side as 1)!;
  const mid = arcMidpoint(a, b, bulge);
  check('a typed radius bows toward the cursor', mid.y < 0, `${mid.y}`);
  check('and the arc through its midpoint has that bulge', near(bulgeThroughPoint(a, mid, b)!, bulge, 1e-9));
  check('its radius reads back as 50 ft', near(describeArc(a, b, bulge).radius!, 50 * F, 1e-6));

  const bow = bulgeFromEntry(a, b, 'sagitta', 5 * F, -1)!;
  check('a typed bow of 5 ft puts the middle 5 ft off the chord', near(arcMidpoint(a, b, bow).y, 5 * F, 1e-6));
  const len = bulgeFromEntry(a, b, 'arc-length', 45 * F, 1)!;
  check('a typed arc length reads back', near(describeArc(a, b, len).length, 45 * F, 1e-4));
  const ang = bulgeFromEntry(a, b, 'angle', 90, 1)!;
  check('a typed 90 degrees reads back', near(Math.abs(describeArc(a, b, ang).angle), 90, 1e-9));
  check('a radius shorter than half the chord is refused', bulgeFromEntry(a, b, 'radius', 10 * F, 1) == null);
}

console.log('\ndrawing and saving\n');
{
  const fixture = fixturePlanBuffer();
  const doc = loadBuffer(fixture, 'fixture.rv4').document;
  const start = { x: -30 * F, y: 10 * F };
  const end = { x: 30 * F, y: 10 * F };
  const through = { x: 0, y: 10 * F + 7 * F + 6 * IN };
  const drawn = drawArcThrough(doc, start, end, through);
  check('an arc through three clicks draws', drawn.ok && drawn.created?.length === 1, drawn.reason);
  check('its readout has a radius', (drawn.readout?.radius ?? 0) > 0);

  const verdict = verifyWritable(doc);
  check('the plan still writes', verdict.ok, verdict.reason);
  const reread = loadBuffer(packContainer(fixture, verdict.bytes!), 'arc.rv4').document;
  // Ids are per parse, so find the curve by where it starts.
  const node = [...indexDocument(reread).byId.values()].find(
    (n) => n.cls === 'RVSegmentPoly' && n.points.length > 10 && near(n.points[0]!.x, start.x) && near(n.points[0]!.y, start.y),
  );
  check('the curve is in the reopened file', !!node);
  if (node) {
    const pts = node.points;
    check('it starts and ends exactly at the clicks', near(pts[0]!.x, start.x) && near(pts.at(-1)!.x, end.x) && near(pts.at(-1)!.y, end.y));
    const arc = arcOf({ id: 'x', start, end, bulge: bulgeThroughPoint(start, through, end)! })!;
    const off = Math.max(...pts.map((p) => Math.abs(Math.hypot(p.x - arc.centre.x, p.y - arc.centre.y) - arc.radius)));
    check('every vertex is on the true circle', off < 1e-6, `${off}`);
    // Mid-chord deviation of each straight piece is the flattening error.
    let worst = 0;
    for (let i = 1; i < pts.length; i++) {
      const m = { x: (pts[i - 1]!.x + pts[i]!.x) / 2, y: (pts[i - 1]!.y + pts[i]!.y) / 2 };
      worst = Math.max(worst, arc.radius - Math.hypot(m.x - arc.centre.x, m.y - arc.centre.y));
    }
    check('and no straight piece strays more than 1/100 in from it', worst <= 0.1 + 1e-9, `${worst}`);
    const top = pts.reduce((best, p) => (p.y > best.y ? p : best));
    check('the bow passes through the third click', near(top.y, through.y, 0.1), `${top.y} vs ${through.y}`);
  }

  const straight = drawArc(doc, start, end, 0);
  check('a zero bulge draws a straight line', straight.ok);
  const same = drawArcThrough(doc, start, start, through);
  check('two ends in the same place are refused', !same.ok);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
