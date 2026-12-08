/**
 * Importing symbol libraries (Vectorworks and other CAD) from DXF blocks.
 *
 *   npx tsx tools/dxf-symbols-test.ts
 */

import { createBlankPlan } from '../src/format/blank.js';
import { indexDocument, resizeNode, rotateNode } from '../src/format/edit.js';
import { loadBuffer } from '../src/format/index.js';
import { placeTracedIcon } from '../src/format/place.js';
import { verifyWritable } from '../src/format/write.js';
import { dxfSymbolItems, readDxfSymbols } from '../src/inventory/dxf-symbols.js';

let failed = 0;
function check(label: string, ok: boolean, detail = ''): void {
  if (ok) console.log(`  pass  ${label}`);
  else {
    failed++;
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const dxf = (rows: Array<[number, string | number]>): string => rows.map(([c, v]) => `${c}\n${v}`).join('\n') + '\n';

// A small library in the shape Vectorworks writes: inch units, a projector
// symbol whose base point is its centre, a nested lens block, an arc, a bulged
// polyline, a label that must be ignored, and the anonymous model space block.
const library = dxf([
  [0, 'SECTION'], [2, 'HEADER'], [9, '$INSUNITS'], [70, 1], [0, 'ENDSEC'],
  [0, 'SECTION'], [2, 'BLOCKS'],
  [0, 'BLOCK'], [2, '*Model_Space'], [10, 0], [20, 0], [0, 'ENDBLK'],
  [0, 'BLOCK'], [2, 'Lens'], [10, 0], [20, 0],
  [0, 'CIRCLE'], [10, 0], [20, 0], [40, 2],
  [0, 'ENDBLK'],
  [0, 'BLOCK'], [2, 'LCD Projector'], [10, 100], [20, 100],
  [0, 'LWPOLYLINE'], [90, 4], [70, 1],
  [10, 87], [20, 83.5], [10, 113], [20, 83.5], [10, 113], [20, 116.5], [10, 87], [20, 116.5],
  [0, 'INSERT'], [2, 'Lens'], [10, 100], [20, 90], [41, 1.5], [42, 1.5], [50, 0],
  [0, 'TEXT'], [10, 100], [20, 100], [1, 'Client Name Gala'],
  [0, 'ENDBLK'],
  [0, 'BLOCK'], [2, 'Round 60"'], [10, 0], [20, 0],
  [0, 'ARC'], [10, 0], [20, 0], [40, 30], [50, 0], [51, 180],
  [0, 'LWPOLYLINE'], [90, 2], [70, 0], [10, -30], [20, 0], [42, 1], [10, 30], [20, 0],
  [0, 'ENDBLK'],
  [0, 'BLOCK'], [2, 'Empty'], [10, 0], [20, 0], [0, 'ENDBLK'],
  [0, 'ENDSEC'], [0, 'EOF'],
]);

const read = readDxfSymbols(library);
check('a DXF symbol library reads', read.ok, read.reason ?? '');
const names = read.symbols.map((s) => s.name);
check('named blocks become symbols', names.includes('LCD Projector') && names.includes('Round 60"'), names.join(', '));
check('anonymous, empty and part-only blocks are skipped', !names.includes('*Model_Space') && !names.includes('Empty') && !names.includes('Lens'));
const projector = read.symbols.find((s) => s.name === 'LCD Projector')!;
check('inches become logical units at true size', projector.width === 260 && projector.height === 330, `${projector.width} x ${projector.height}`);
check('nested blocks are flattened in', projector.paths.length === 2);
check('text is not part of the outline', !JSON.stringify(projector).includes('Client'));
const lens = projector.paths[1].points;
const lensY = lens.filter((_, i) => i % 2 === 1);
check('y is flipped to the plan frame and scaled', Math.round(Math.min(...lensY)) === 70 && Math.round(Math.max(...lensY)) === 130, `${Math.min(...lensY)}..${Math.max(...lensY)}`);
const round = read.symbols.find((s) => s.name === 'Round 60"')!;
check('arcs and bulges become curves', round.width === 600 && round.height === 600, `${round.width} x ${round.height}`);

check('millimetre libraries scale', (() => {
  const mm = readDxfSymbols(dxf([
    [0, 'SECTION'], [2, 'HEADER'], [9, '$INSUNITS'], [70, 4], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'BLOCKS'],
    [0, 'BLOCK'], [2, 'Box'], [10, 0], [20, 0],
    [0, 'LINE'], [10, 0], [20, 0], [11, 254], [21, 0],
    [0, 'ENDBLK'], [0, 'ENDSEC'], [0, 'EOF'],
  ]));
  return mm.ok && mm.symbols[0].width === 100;
})());

check('DWG is refused with a reason', !readDxfSymbols(Buffer.from('AC1032 rest')).ok);
check('binary DXF is refused with a reason', !readDxfSymbols(Buffer.from('AutoCAD Binary DXF\r\n\x1a\0')).ok);
check('a file with no blocks is refused', !readDxfSymbols('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n').ok);

const { items, duplicates } = dxfSymbolItems(read.symbols, 'Spotlight AV.dxf', ['round 60"']);
check('items skip names the inventory already has', items.length === 1 && duplicates === 1, `${items.length} items, ${duplicates} duplicates`);
check('an imported item carries its outline and source', !!items[0].tracedIcon && items[0].notes === 'Imported from Spotlight AV.dxf.');
check('an imported projector is classified', items[0].category === 'projector', String(items[0].category));

// Imported gear is ordinary gear once placed.
const blank = createBlankPlan({ room: { width: 600, depth: 400 } });
const doc = loadBuffer(blank.file!, 'dxf.rv4').document;
const placed = placeTracedIcon(doc, indexDocument(doc), items[0].name, 1000, 1000, items[0].tracedIcon!);
check('an imported symbol places', placed.ok, placed.reason ?? '');
const node = indexDocument(doc).byId.get(placed.created![0]);
check('and can be resized', !!node && resizeNode(doc, node, 2, 1).ok);
check('and rotated', !!node && rotateNode(doc, node, 0.5).ok);
check('and the plan still saves', verifyWritable(doc).ok);

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log('\nall DXF symbol import checks passed');
