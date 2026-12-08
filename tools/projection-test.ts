/**
 * Lens / throw and screen calculator maths.
 *
 *   npx tsx tools/projection-test.ts
 */

import { UNITS_PER_FOOT, UNITS_PER_INCH } from '../src/format/constants.js';
import {
  checkScreen,
  footLamberts,
  imageSize,
  lensFit,
  minimumImageHeight,
  rasterAtDistance,
  rasterWidthFor,
  screenFromRaster,
  shiftNeeded,
  shiftWindow,
  stockScreenWidth,
  throwDistance,
  throwRatioFor,
  viewingRatio,
  zoomReach,
} from '../src/format/projection.js';
import { PROJECTORS, projectorById, shiftFor } from '../src/format/projector-lenses.js';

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
const near = (a: number, b: number, t = 0.01) => Math.abs(a - b) <= t;
const F = UNITS_PER_FOOT;
const IN = UNITS_PER_INCH;

console.log('image size\n');
{
  const hd = imageSize('width', 16 * F, { w: 16, h: 9 });
  check('16 ft wide 16:9 is 9 ft tall', near(hd.height, 9 * F));
  const diag = imageSize('diagonal', 120 * IN, { w: 16, h: 9 });
  check('120 in 16:9 diagonal is 104.6 in wide', near(diag.width / IN, 104.59, 0.01), `${diag.width / IN}`);
  check('and 58.8 in tall', near(diag.height / IN, 58.83, 0.01), `${diag.height / IN}`);
  const byHeight = imageSize('height', 9 * F, { w: 4, h: 3 });
  check('9 ft tall 4:3 is 12 ft wide', near(byHeight.width, 12 * F));
}

console.log('\nthrow\n');
{
  check('1.8:1 on a 16 ft image needs 28.8 ft', near(throwDistance(16 * F, 1.8), 28.8 * F));
  check('ratio from distance and width', near(throwRatioFor(32 * F, 16 * F), 2));
  const reach = zoomReach(16 * F, { min: 1.87, max: 2.56 });
  check('zoom reach near', near(reach.near / F, 29.92));
  check('zoom reach far', near(reach.far / F, 40.96));
  const at = rasterAtDistance(40 * F, { min: 2, max: 2.8 });
  check('largest raster at wide end', near(at.largest / F, 20));
  check('smallest raster at tele end', near(at.smallest / F, 14.2857, 0.001));

  // 16:10 chip on a 16:9 screen fills by width; on a 4:3 screen by height.
  const native = { w: 16, h: 10 };
  check('16:10 chip fills a 16:9 screen by width', near(rasterWidthFor({ width: 16 * F, height: 9 * F }, native), 16 * F));
  check('16:10 chip fills a 4:3 screen by height', near(rasterWidthFor({ width: 12 * F, height: 9 * F }, native), 14.4 * F));
  const back = screenFromRaster(14.4 * F, native, { w: 4, h: 3 });
  check('and the reverse gives the 4:3 image back', near(back.width, 12 * F) && near(back.height, 9 * F));
  const wide = screenFromRaster(16 * F, native, { w: 16, h: 9 });
  check('16:10 raster 16 ft wide makes a 16 x 9 image', near(wide.width, 16 * F) && near(wide.height, 9 * F));

  const fit = lensFit(2.4, { min: 2, max: 2.8 });
  check('a ratio inside the zoom fits', fit.ok && near(fit.zoom, 0.5));
  check('a ratio past the zoom does not', !lensFit(3, { min: 2, max: 2.8 }).ok);
  check('a fixed lens fits its own ratio', lensFit(0.37, { min: 0.37, max: 0.37 }).ok);
  check('a fixed lens refuses another', !lensFit(0.5, { min: 0.37, max: 0.37 }).ok);
}

console.log('\nlens shift and brightness\n');
{
  // 9 ft tall raster, centre at 9.5 ft; 50% up shift lets the lens drop 4.5 ft.
  const win = shiftWindow(9.5 * F, { width: 14.4 * F, height: 9 * F }, { up: 0.5, down: 0.3, side: 0.1 });
  check('lowest lens height', near(win.lensLow / F, 5));
  check('highest lens height', near(win.lensHigh / F, 12.2));
  check('side offset', near(win.lensSide / F, 1.44));
  check('shift needed for a lens on the floor', near(shiftNeeded(5 * F, 9.5 * F, 9 * F), 0.5));
  check('foot-lamberts: 20,000 lm on 144 sq ft', near(footLamberts(20000, { width: 16 * F, height: 9 * F }), 138.89, 0.01));
}

console.log('\nscreen rules\n');
{
  check('6x rule', viewingRatio('rule-6') === 6);
  check('DISCAS BDM at 3% is a 6:1 viewing ratio', near(viewingRatio('discas-bdm', { elementPercent: 3 }), 6));
  check('DISCAS ADM at 1080 lines is 3.18:1', near(viewingRatio('discas-adm', { verticalResolution: 1080 }), 3.183, 0.001));
  check('60 ft back row at 6x needs a 10 ft image', near(minimumImageHeight(60 * F, 'rule-6') / F, 10));
  check('stock width rounds up to whole feet', stockScreenWidth(17.2 * F) === 18 * F);

  const ok = checkScreen({
    image: { width: 16 * F, height: 9 * F },
    closest: 15 * F,
    farthest: 50 * F,
    bottom: 5 * F,
    ceiling: 20 * F,
    rule: 'rule-6',
  });
  check('a sensible ballroom screen passes', ok.warnings.length === 0, ok.warnings.join(' | '));
  check('serves out to 54 ft', near(ok.servesTo / F, 54));
  check('top of image is 14 ft', near(ok.top / F, 14));
  check('seated flat-floor bottom rule is 4 ft 6 in', near(ok.minimumBottom / IN, 54));

  const bad = checkScreen({
    image: { width: 12 * F, height: 6.75 * F },
    closest: 6 * F,
    farthest: 70 * F,
    bottom: 3 * F,
    ceiling: 9 * F,
    rule: 'rule-6',
  });
  check('too small for the back row is flagged', bad.warnings.some((w) => /back row/.test(w)));
  check('front row too close is flagged', bad.warnings.some((w) => /craning|35°/.test(w)));
  check('bottom below heads is flagged', bad.warnings.some((w) => /heads/.test(w)));
  check('top above the ceiling is flagged', bad.warnings.some((w) => /ceiling/.test(w)));

  const raked = checkScreen({
    image: { width: 16 * F, height: 9 * F },
    closest: 12 * F,
    farthest: 48 * F,
    bottom: 4 * F,
    ceiling: 0,
    tiered: true,
    rule: 'rule-6',
  });
  check('tiered seating lets the image come down to eye level', near(raked.minimumBottom, 48 * IN), `${raked.minimumBottom / IN}`);
}

console.log('\nlens catalogue\n');
{
  check('every projector has lenses', PROJECTORS.every((p) => p.lenses.length > 0));
  check('every lens range is ordered', PROJECTORS.every((p) => p.lenses.every((l) => l.min > 0 && l.max >= l.min)));
  check('ids are unique', new Set(PROJECTORS.map((p) => p.id)).size === PROJECTORS.length);
  const udx = projectorById('barco-udx-w22')!;
  const standard = udx.lenses.find((l) => l.partNumber === 'R9862020')!;
  check('UDX-W22 standard zoom is 1.87-2.56:1', standard.min === 1.87 && standard.max === 2.56);
  const pana = projectorById('panasonic-pt-rq35k')!;
  const le6 = pana.lenses.find((l) => l.id === 'et-d75le6')!;
  check('ET-D75LE6 narrows vertical shift to 44%', shiftFor(pana, le6).up === 0.44 && shiftFor(pana, le6).side === 0.2);
  // Worked example: a 20 ft wide 16:9 image on a UDX-4K40 with the 2.0-2.8 lens.
  const k40 = projectorById('barco-udx-4k40')!;
  const lens = k40.lenses.find((l) => l.min === 2 && l.max === 2.8)!;
  const reach = zoomReach(rasterWidthFor({ width: 20 * F, height: 11.25 * F }, k40.native), lens);
  check('20 ft image on a UDX-4K40 2.0-2.8 lens: 40 to 56 ft', near(reach.near / F, 40) && near(reach.far / F, 56));
}

console.log(`\n${passed}/${passed + failed} checks passed`);
if (failed) process.exit(1);
