/**
 * New plan → "Trace over a floor plan image?": the picture is fitted, faded
 * and locked under the drawing, then scaled from two points and a length.
 */
import { scaleBackgroundToSegment, traceBackground } from '../src/renderer/src/background-calibrate.js';

let passed = 0;
let failed = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? '  ok ' : ' FAIL'} ${name}${ok || detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
};
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

const image = { name: 'plan.pdf', dataUrl: 'data:image/jpeg;base64,', width: 850, height: 1100 };
const box = { minX: -3600, minY: -2400, maxX: 3600, maxY: 2400 };

const fitted = traceBackground(image, box);
check('a tall page fits the working height', near(fitted.height, 4800) && near(fitted.width, 4800 * 850 / 1100), fitted);
check('it is centred in the working area', near(fitted.x + fitted.width / 2, 0) && near(fitted.y + fitted.height / 2, 0));
check('faded, locked, left off prints by default', fitted.opacity === 0.4 && fitted.locked && !fitted.includeInExport && fitted.visible);

const placed = traceBackground(image, box, { widthPlan: 1200, left: 100, top: 500, opacity: 2 });
check('widthPlan sets the real width and keeps the shape', near(placed.width, 1200) && near(placed.height, 1200 * 1100 / 850));
check('left/top place the top-left corner', near(placed.x, 100) && near(placed.y + placed.height, 500));
check('opacity is clamped', placed.opacity === 1);

const scaled = scaleBackgroundToSegment(fitted, { x: 0, y: 0 }, { x: 120, y: 0 }, 480);
check('two points and a length scale the image', !('error' in scaled) && near(scaled.width, fitted.width * 4), scaled);
check('a zero-length pick is refused', 'error' in scaleBackgroundToSegment(fitted, { x: 5, y: 5 }, { x: 5, y: 5 }, 100));

console.log(`\ntrace image: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
