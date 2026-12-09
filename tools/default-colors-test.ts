/**
 * Settings → Default colours: what new things are drawn in.
 *
 *   npx tsx tools/default-colors-test.ts
 */

import { loadBuffer, walk } from '../src/format/index.js';
import { indexDocument } from '../src/format/edit.js';
import { placeGear } from '../src/format/place.js';
import { verifyWritable } from '../src/format/write.js';
import {
  defaultColor,
  gearColorKind,
  hexToColorRef,
  paintPlacedGear,
  setDefaultColors,
} from '../src/main/default-colors.js';
import { applyPatch, DEFAULT_SETTINGS } from '../src/main/settings.js';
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

console.log('\ndefaults');
check('measurements default to red', DEFAULT_SETTINGS.colors.measurements === '#ff0000');
check('projection screens default to yellow', DEFAULT_SETTINGS.colors.screens === '#ffcc00');
check('text matches the plan unless set', DEFAULT_SETTINGS.colors.text === 'auto');
setDefaultColors(undefined);
check('red as a COLORREF is 0x0000ff', defaultColor('measurements') === 0x0000ff);
check('yellow as a COLORREF is 0x00ccff', defaultColor('screens') === 0x00ccff);
check('auto text leaves the colour alone', defaultColor('text') === undefined);
check('a bad hex is not a colour', hexToColorRef('red') === undefined);

console.log('\nchanging a default');
const patched = applyPatch(DEFAULT_SETTINGS, { colors: { ...DEFAULT_SETTINGS.colors, screens: '#00ff00' } });
check('the patch keeps the other colours', patched.colors.measurements === '#ff0000');
setDefaultColors(patched.colors);
check('a new screen colour is used', defaultColor('screens') === 0x00ff00);
setDefaultColors({ measurements: 'auto' });
check('measurements never go colourless', defaultColor('measurements') === 0x0000ff);
setDefaultColors(undefined);

console.log('\nwhich gear is a screen');
for (const name of ['Projection Screen', 'Fastfold Screen 9x16', 'Da-Lite Fast-Fold 10x17', 'Screen 7.5x10']) {
  check(`${name} is a screen`, gearColorKind(name) === 'screens', String(gearColorKind(name)));
}
for (const name of ['Confidence Monitor', 'LED Screen Wall', '55in TV Screen', 'Chair']) {
  check(`${name} is not`, gearColorKind(name) !== 'screens', String(gearColorKind(name)));
}
check('pipe and drape is drape', gearColorKind('Pipe and Drape 10ft') === 'drape');

console.log('\npainting a placed screen');
{
  const FIXTURE = fixturePlanBuffer();
  const doc = loadBuffer(FIXTURE, 'fixture.rv4').document;
  const placed = placeGear(doc, indexDocument(doc), 'Projection Screen', 0, 0, { width: 120, height: 20 });
  check('a screen is placed', placed.ok, placed.reason);
  paintPlacedGear(doc, placed.created, 'Projection Screen');
  const ids = new Set(placed.created);
  const painted = [...walk(doc)].filter((n) => ids.has(n.id));
  const coloured = [...walk(doc)].filter((n) => n.color === 0x00ccff);
  check('it is yellow', painted.length > 0 && coloured.length > 0, `${coloured.length} yellow nodes`);
  check('the plan still verifies', verifyWritable(doc).ok);

  const chair = placeGear(doc, indexDocument(doc), 'Chair', 500, 0, { width: 20, height: 20 });
  const before = [...walk(doc)].filter((n) => n.color === 0x00ccff).length;
  paintPlacedGear(doc, chair.created, 'Chair');
  check('a chair is left as it was', [...walk(doc)].filter((n) => n.color === 0x00ccff).length === before);
}

console.log(`\n${passed}/${passed + failed} checks passed`);
if (failed) process.exit(1);
