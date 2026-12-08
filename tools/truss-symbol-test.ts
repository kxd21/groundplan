/**
 * The bundled box truss range: right sizes, right names, joints where the
 * truss actually joins.
 *
 *   npx tsx tools/truss-symbol-test.ts
 */

import { readFileSync } from 'node:fs';

import type { CatalogProduct } from '../src/catalog/model.js';
import { generateSymbol } from '../src/catalog/symbols.js';
import { trussJoints } from '../src/catalog/truss-symbols.js';
import { gearGroup } from '../src/inventory/groups.js';

let failed = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`);
}

const gear = JSON.parse(readFileSync('resources/modern-gear.json', 'utf8')) as Array<CatalogProduct & { department?: string }>;
const truss = gear.filter((p) => p.id.startsWith('gp:box-truss:'));
const byName = new Map(truss.map((p) => [p.name, p]));
const near = (a: number, b: number, tol = 0.5): boolean => Math.abs(a - b) <= tol;

for (const size of ['12"', '20.5"']) {
  for (const ft of [2, 4, 5, 8, 10]) {
    const p = byName.get(`${size} Box Truss ${ft} ft`);
    check(`${size} ${ft} ft section exists`, !!p);
    if (!p) continue;
    const s = generateSymbol(p);
    check(`${size} ${ft} ft is ${ft} ft long`, near(s.width, ft * 120), `${s.width}`);
    check(`${size} ${ft} ft is ${size} wide`, near(s.height, parseFloat(size) * 10), `${s.height}`);
  }
  for (const block of ['2-Way Corner', '3-Way Corner', '4-Way Tee', '6-Way Block']) {
    check(`${size} corner block ${block} exists`, byName.has(`${size} Box Truss Corner Block ${block}`));
  }
}

check('names are plain ASCII (RV4 drops an em dash)', truss.every((p) => /^[\x20-\x7e]+$/.test(p.name)));
check('every truss piece files under Rigging & truss', truss.every((p) => gearGroup(p).group === 'Rigging & truss'));
check('catalog footprint matches the drawn symbol', truss.every((p) => {
  const s = generateSymbol(p);
  return near(s.width, p.dimensions!.width!, 0.2) && near(s.height, p.dimensions!.depth!, 0.2);
}));

const ten = byName.get('12" Box Truss 10 ft')!;
const ends = trussJoints(ten);
check('a straight section joins at both ends', ends.length === 2 && near(ends[0].x, -600) && near(ends[1].x, 600) && ends.every((j) => near(j.y, 0)));

const corner = byName.get('12" Box Truss Corner Block 2-Way Corner')!;
check('a 2-way corner joins on two faces', trussJoints(corner).length === 2);
check('a 6-way block joins on all four plan faces', trussJoints(byName.get('20.5" Box Truss Corner Block 6-Way Block')!).length === 4);

const full = byName.get('12" Circle Truss 10 ft Full Circle')!;
const fs = generateSymbol(full);
check('a 10 ft circle is 10 ft across', near(fs.width, 1200) && near(fs.height, 1200), `${fs.width} x ${fs.height}`);
check('a full circle has no free ends', trussJoints(full).length === 0);

const quarter = byName.get('20.5" Circle Truss 10 ft Quarter Arc')!;
const qj = trussJoints(quarter);
const chord = Math.hypot(qj[0].x - qj[1].x, qj[0].y - qj[1].y);
const midR = (1200 - 205) / 2;
check('a quarter arc ends a quarter turn apart on the centre line', near(chord, midR * Math.SQRT2, 1), `${chord.toFixed(1)}`);
const half = generateSymbol(byName.get('12" Circle Truss 10 ft Half Circle')!);
check('a half circle is as wide as the circle and half as deep', near(half.width, 1200) && near(half.height, 600), `${half.width} x ${half.height}`);
check('20.5" circle truss starts at 10 ft', !byName.has('20.5" Circle Truss 5 ft Full Circle') && byName.has('20.5" Circle Truss 10 ft Full Circle'));

if (failed) {
  console.error(`${failed} truss check(s) failed`);
  process.exit(1);
}
console.log('truss symbols ok');
