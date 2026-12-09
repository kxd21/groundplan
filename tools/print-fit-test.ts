import { fittingPrintSetup } from '../src/renderer/src/print-fit.js';

const scales = [
  { id: '1/16', inchesPerFoot: 1 / 16 },
  { id: '3/32', inchesPerFoot: 3 / 32 },
  { id: '1/8', inchesPerFoot: 1 / 8 },
  { id: '3/16', inchesPerFoot: 3 / 16 },
  { id: '1/4', inchesPerFoot: 1 / 4 },
  { id: 'fit', inchesPerFoot: 0 },
];
const tabloid = { width: 11, height: 17 };
const ft = (n: number) => n * 120;
let failed = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok ' : 'FAIL'} ${name}${ok ? '' : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};

// 60 × 40 ft fits at 1/8 on landscape tabloid (7.5 × 5 in in a 16 × 9.15 frame): kept.
check('a plan that fits keeps the saved choice',
  fittingPrintSetup({ drawingWidth: ft(60), drawingHeight: ft(40), paper: tabloid, scales, scaleId: '1/8', landscape: true }),
  { scaleId: '1/8', landscape: true });
// The Marriott ballroom with its notes is 137 × 140 ft: 1/8 and 3/32 crop on either sheet,
// 1/16 fits both, and the drawing is a little taller than wide, so portrait.
check('a plan too big for the scale steps down to the largest that fits',
  fittingPrintSetup({ drawingWidth: ft(137), drawingHeight: ft(140), paper: tabloid, scales, scaleId: '1/8', landscape: true }),
  { scaleId: '1/16', landscape: false });
check('a long narrow room turns the sheet at the same scale',
  fittingPrintSetup({ drawingWidth: ft(40), drawingHeight: ft(100), paper: tabloid, scales, scaleId: '1/8', landscape: true }),
  { scaleId: '1/8', landscape: false });
check('nothing fixed fits: Fit to page',
  fittingPrintSetup({ drawingWidth: ft(400), drawingHeight: ft(400), paper: tabloid, scales, scaleId: '1/8', landscape: true }),
  { scaleId: 'fit', landscape: true });
check('Fit to page is left alone',
  fittingPrintSetup({ drawingWidth: ft(400), drawingHeight: ft(40), paper: tabloid, scales, scaleId: 'fit', landscape: false }),
  { scaleId: 'fit', landscape: false });

console.log(failed ? `${failed} failed` : 'all print-fit checks passed');
process.exit(failed ? 1 : 0);
