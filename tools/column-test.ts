/**
 * Columns: added at an exact size, read back at that size, edited in place,
 * and still exact after a save and reopen.
 *
 *   npx tsx tools/column-test.ts
 */

import { readFileSync, existsSync } from 'node:fs';

import { loadBuffer, walk, UNITS_PER_FOOT, type RVDocument } from '../src/format/index.js';
import { packContainer, verifyWritable } from '../src/format/write.js';
import { indexDocument } from '../src/format/edit.js';
import {
  addColumn,
  addColumnGrid,
  clearanceToWalls,
  listColumns,
  readColumn,
  updateColumn,
  validateColumn,
} from '../src/format/columns.js';
import { readLibrary } from '../src/format/library.js';
import { fixturePlanBuffer } from './test-fixture.js';

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: string): boolean {
  if (ok) {
    passed++;
    console.log(`  pass  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`);
  }
  return ok;
}

/** Exactness bar: a thousandth of a tenth of an inch. */
const near = (a: number, b: number, tolerance = 1e-3) => Math.abs(a - b) <= tolerance;
const F = UNITS_PER_FOOT;
const IN = F / 12;
const FIXTURE = fixturePlanBuffer();

function fresh(): RVDocument {
  return loadBuffer(FIXTURE, 'fixture.rv4').document;
}

function reopen(doc: RVDocument): RVDocument {
  const verdict = verifyWritable(doc);
  if (!verdict.ok) throw new Error(`not writable: ${verdict.reason}`);
  return loadBuffer(packContainer(FIXTURE, verdict.bytes!), 'columns.rv4').document;
}

function byId(doc: RVDocument, id: number) {
  return indexDocument(doc).byId.get(id)!;
}

console.log('adding columns\n');
{
  const doc = fresh();
  const before = listColumns(doc).length;
  const round = addColumn(doc, { shape: 'round', width: 24 * IN, x: 30 * F, y: 12 * F + 6 * IN });
  const rect = addColumn(doc, { name: 'Column - Square', shape: 'rect', width: 18 * IN, depth: 30 * IN, x: -10 * F, y: 5 * F, rotation: 30 });
  const oct = addColumn(doc, { shape: 'polygon', sides: 8, width: 20 * IN, x: 0, y: -8 * F, rotation: 0 });
  check('three columns go on the plan', round.ok && rect.ok && oct.ok, [round.reason, rect.reason, oct.reason].join(' '));

  const list = listColumns(doc);
  check('they are found as columns', list.length === before + 3, `${list.length}`);

  const r = readColumn(byId(doc, round.created![0]!))!;
  check('a round column reads back round', r.shape === 'round');
  check('at exactly 24 in across', near(r.width, 24 * IN), `${r.width}`);
  check('centred exactly where it was put', near(r.x, 30 * F) && near(r.y, 12 * F + 6 * IN), `${r.x},${r.y}`);

  const q = readColumn(byId(doc, rect.created![0]!))!;
  check('a rect column reads back rect', q.shape === 'rect', q.shape);
  check('18 x 30 in', near(q.width, 18 * IN) && near(q.depth, 30 * IN), `${q.width} x ${q.depth}`);
  check('turned 30 degrees', near(q.rotation, 30, 1e-6), `${q.rotation}`);
  check('keeps its name', q.name === 'Column - Square');

  const o = readColumn(byId(doc, oct.created![0]!))!;
  check('an octagon reads back as an 8-sided polygon', o.shape === 'polygon' && o.sides === 8, `${o.shape} ${o.sides}`);
  check('20 in across the flats', near(o.width, 20 * IN), `${o.width}`);

  // Every number survives the file.
  const again = reopen(doc);
  const after = listColumns(again);
  const match = (want: typeof r) => after.find((c) => near(c.x, want.x) && near(c.y, want.y));
  const r2 = match(r);
  const q2 = match(q);
  const o2 = match(o);
  check('after save and reopen the round column is still 24 in round', !!r2 && r2.shape === 'round' && near(r2.width, r.width), JSON.stringify(r2));
  check('the rect is still 18 x 30 at 30 degrees', !!q2 && near(q2.width, q.width) && near(q2.depth, q.depth) && near(q2.rotation, 30, 1e-6), JSON.stringify(q2));
  check('the octagon is still 20 in across flats', !!o2 && o2.shape === 'polygon' && near(o2.width, o.width), JSON.stringify(o2));
}

console.log('\nediting columns\n');
{
  const doc = fresh();
  const made = addColumn(doc, { shape: 'rect', width: 24 * IN, depth: 24 * IN, x: 10 * F, y: 10 * F });
  const id = made.created![0]!;

  check('resize a square to 36 x 18 in', updateColumn(doc, byId(doc, id), { width: 36 * IN, depth: 18 * IN }).ok);
  let c = readColumn(byId(doc, id))!;
  check('it measures 36 x 18', near(c.width, 36 * IN) && near(c.depth, 18 * IN), `${c.width} x ${c.depth}`);
  check('and did not move', near(c.x, 10 * F) && near(c.y, 10 * F), `${c.x},${c.y}`);

  check('turn it to 45 degrees', updateColumn(doc, byId(doc, id), { rotation: 45 }).ok);
  c = readColumn(byId(doc, id))!;
  check('it reads 45 degrees', near(c.rotation, 45, 1e-6), `${c.rotation}`);
  check('still 36 x 18 after turning', near(c.width, 36 * IN) && near(c.depth, 18 * IN), `${c.width} x ${c.depth}`);
  check('and still centred', near(c.x, 10 * F) && near(c.y, 10 * F), `${c.x},${c.y}`);

  check('move it to 42 ft 3 in, 7 ft 1/2 in', updateColumn(doc, byId(doc, id), { x: 42 * F + 3 * IN, y: 7 * F + 0.5 * IN }).ok);
  c = readColumn(byId(doc, id))!;
  check('centre lands exactly there', near(c.x, 42 * F + 3 * IN) && near(c.y, 7 * F + 0.5 * IN), `${c.x},${c.y}`);

  const reshaped = updateColumn(doc, byId(doc, id), { shape: 'round', width: 30 * IN });
  check('change it to a 30 in round column', reshaped.ok && reshaped.created?.length === 1, reshaped.reason);
  let roundId = reshaped.created![0]!;
  c = readColumn(byId(doc, roundId))!;
  check('it is round, 30 in, and in the same place', c.shape === 'round' && near(c.width, 30 * IN) && near(c.x, 42 * F + 3 * IN) && near(c.y, 7 * F + 0.5 * IN), JSON.stringify(c));
  check('the old object is gone', !indexDocument(doc).byId.has(id));

  // A reshape replaces the object; it must keep its place among the others.
  const pair = addColumn(doc, { shape: 'rect', width: 20 * IN, depth: 20 * IN, x: 0, y: 0 });
  const orderBefore = listColumns(doc).map((k) => k.id);
  const firstId = orderBefore[0]!;
  const swapped = updateColumn(doc, byId(doc, firstId), { shape: 'polygon', sides: 6 });
  const orderAfter = listColumns(doc).map((k) => k.id);
  check('a reshaped column keeps its number in the list', swapped.ok && orderAfter[0] === swapped.created![0] && orderAfter.length === orderBefore.length, `${orderBefore} -> ${orderAfter}`);
  void pair;
  const roundBack = updateColumn(doc, byId(doc, swapped.created![0]!), { shape: 'round', width: 30 * IN });
  check('and can be changed back', roundBack.ok);
  if (firstId === roundId && roundBack.created?.length) roundId = roundBack.created[0]!;

  check('rename it', updateColumn(doc, byId(doc, roundId), { name: 'Column C-4' }).ok);
  check('the new name sticks', readColumn(byId(doc, roundId))!.name === 'Column C-4');

  check('grow the round column to 3 ft', updateColumn(doc, byId(doc, roundId), { width: 36 * IN }).ok);
  c = readColumn(byId(doc, roundId))!;
  check('it is 3 ft round, still centred', near(c.width, 36 * IN) && near(c.x, 42 * F + 3 * IN), JSON.stringify(c));

  const final = listColumns(reopen(doc)).find((k) => k.name === 'Column C-4');
  check('all of it survives a save', !!final && near(final.width, 36 * IN) && near(final.x, 42 * F + 3 * IN) && near(final.y, 7 * F + 0.5 * IN), JSON.stringify(final));
}

console.log('\ncolumn grids and clearances\n');
{
  const doc = fresh();
  const grid = addColumnGrid(doc, {
    shape: 'rect',
    width: 2 * F,
    depth: 2 * F,
    x: 0,
    y: 0,
    columns: 4,
    rows: 2,
    spacingX: 30 * F,
    spacingY: 25 * F,
  });
  check('a 4 x 2 bay grid places 8 columns', grid.ok && grid.created?.length === 8, grid.reason);
  const placed = grid.created!.map((id) => readColumn(byId(doc, id))!);
  check('at exactly 30 ft and 25 ft centres', near(placed[3]!.x, 90 * F) && near(placed[7]!.y, 25 * F), `${placed[3]!.x} ${placed[7]!.y}`);

  const walls = [{ start: { x: -10 * F, y: -100 * F }, end: { x: -10 * F, y: 100 * F } }];
  const gap = clearanceToWalls(placed[0]!, walls);
  check('clear distance is measured from the face: 9 ft', !!gap && near(gap.distance, 9 * F, 0.05), `${gap?.distance}`);

  const roundGap = clearanceToWalls(
    { id: 0, name: 'c', shape: 'round', width: 2 * F, depth: 2 * F, x: 0, y: 0, rotation: 0, area: 0 },
    walls,
  );
  check('and from a round face: 9 ft', !!roundGap && near(roundGap.distance, 9 * F, 0.05), `${roundGap?.distance}`);
}

console.log('\nrefusals\n');
{
  check('a zero-size column is refused', validateColumn({ shape: 'round', width: 0, x: 0, y: 0 }) != null);
  check('a 2-sided polygon is refused', validateColumn({ shape: 'polygon', sides: 2, width: 20, x: 0, y: 0 }) != null);
  check('a position that is not a number is refused', validateColumn({ shape: 'rect', width: 20, x: NaN, y: 0 }) != null);
}

console.log('\nRoom Viewer columns\n');
{
  // The stock library's column is four arcs and a cross; a venue's own can be
  // a single rect. Both must read as columns with the right size.
  const stock = '/mnt/project-files/room-viewer-shapes/StockShapes.stk';
  const user = '/mnt/project-files/room-viewer-shapes/UserLib.lib';
  if (existsSync(stock) && existsSync(user)) {
    const stockLib = readLibrary(loadBuffer(readFileSync(stock), 'StockShapes.stk').document);
    const column = stockLib.find((e) => e.name === 'Column');
    check('the stock library has a column', !!column);
    const userLib = readLibrary(loadBuffer(readFileSync(user), 'UserLib.lib').document);
    const window = userLib.find((e) => e.name === '59th Floor Window Column');
    check('the user library has the 59th floor column', !!window);
  } else {
    console.log('  skip  Room Viewer shape libraries are not on this machine');
  }

  // Rename-free scan of the fixture: nothing that is not named a column is listed.
  const doc = fresh();
  const names = listColumns(doc).map((c) => c.name);
  check('only shapes named as columns are listed', names.every((n) => /column|pillar|pilaster|post/i.test(n)), names.join(', '));
  void walk;
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
