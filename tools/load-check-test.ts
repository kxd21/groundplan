/**
 * 3D clashes and load ratings for the AI's check_space (src/format/load-check.ts).
 *
 *   npx tsx tools/load-check-test.ts
 */
import { publishedWeightLb, ratingFor, spatialCheck, trussCapacity, weightOf, type SpatialItem } from '../src/format/load-check.js';

let passed = 0;
let failed = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? '  ok ' : ' FAIL'} ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ''}`);
};

const FT = 120;
let next = 1;
const box = (name: string, category: SpatialItem['category'], x: number, y: number, w: number, d: number, bottom: number, top: number, weightLb?: number): SpatialItem => ({
  id: next++,
  name,
  category,
  minX: x * FT,
  minY: y * FT,
  maxX: (x + w) * FT,
  maxY: (y + d) * FT,
  bottom: bottom * FT,
  top: top * FT,
  weightLb,
});

// A stage with a speaker sunk into it, and a podium standing on it.
const stage = box('Stage 8x4', 'riser', 0, 0, 8, 4, 0, 2);
const sunk = box('Speaker', 'speaker', 1, 1, 1.5, 1.5, 0, 3);
const podium = box('Podium', 'podium', 5, 1, 2, 2, 2, 6);
let report = spatialCheck([stage, sunk, podium]);
check('a speaker inside a deck is a clash', report.conflicts.some((c) => [c.a, c.b].includes(sunk.id) && c.hint.includes('2 ft')), report.conflicts);
check('a podium on the deck is not a clash', !report.conflicts.some((c) => [c.a, c.b].includes(podium.id)));
const deckLoad = report.loads.find((l) => l.id === stage.id);
check('the deck carries the podium against 150 lb/sq ft', deckLoad?.ratedLb === 4800 && deckLoad.status === 'ok', deckLoad);

// Three line-array boxes on one Genie lift: over 650 lb.
const lift = box('Genie Lift', 'lift', 20, 20, 7, 4, 0, 20);
const boxes = [0, 1, 2].map((i) => box('Kiva II', 'speaker', 21 + i * 2, 21, 2, 1.5, 0, 1, 250));
report = spatialCheck([lift, ...boxes]);
const liftLoad = report.loads.find((l) => l.id === lift.id);
check('gear over a lift rides it', liftLoad?.carries.length === 3, liftLoad);
check('750 lb on a Genie lift is over its 650 lb', liftLoad?.status === 'over' && liftLoad.loadLb === 750, liftLoad);
check('riding a lift is not a clash', report.conflicts.length === 0, report.conflicts);

// A projector set on a drape upright.
const upright = box('Drape Upright', 'drape-upright', 40, 0, 1.5, 1.5, 0, 8);
const projector = box('Projector', 'projector', 40, 0, 1.5, 1.5, 8, 9);
report = spatialCheck([upright, projector]);
check('drape is not rated for a projector', report.loads[0]?.status === 'not-rated-for-this', report.loads);
check('the projector weight is estimated when unknown', weightOf(projector).estimated && weightOf(projector).weightLb === 60);

// Chairs at a table, and a projector flown over seating.
const table = box('Round 72"', 'table-round', 60, 0, 6, 6, 0, 2.5);
const chair = box('Banquet Chair', 'chair', 59.5, 2, 1.5, 1.5, 0, 3);
const flown = box('Projector', 'projector', 60, 0, 1.5, 1.5, 14, 15);
report = spatialCheck([table, chair, flown]);
check('chairs tucked under a table are not a clash', report.conflicts.length === 0, report.conflicts);

// Two speakers in the same spot clash; focus limits the report.
const s1 = box('Speaker A', 'speaker', 80, 0, 2, 2, 0, 4);
const s2 = box('Speaker B', 'speaker', 81, 0, 2, 2, 0, 4);
const far = box('Speaker C', 'speaker', 90, 0, 2, 2, 0, 4);
const s3 = box('Speaker D', 'speaker', 90.5, 0, 2, 2, 0, 4);
check('two speakers in one place clash', spatialCheck([s1, s2]).conflicts.length === 1);
check('ids limit the report to those items', spatialCheck([s1, s2, far, s3], new Set([s1.id])).conflicts.length === 1);

// Named models get their maker's rating.
check('an SLA-10 carries 1,000 lb', ratingFor('Genie SLA-10', 'lift')?.ratedLb === 1000);
check('a Sumner 2020 carries 800 lb', ratingFor('Sumner 2020 Lift', 'lift')?.ratedLb === 800);
check('a GS-1930 scissor lift carries 500 lb', ratingFor('Genie GS-1930', 'lift')?.ratedLb === 500);
check('a tripod screen is not a stand', ratingFor("Tripod 6'x6'", 'screen')?.notASupport === true);
check('F34 at 40 ft allows 1,326 lb', trussCapacity('Global Truss F34 12"', 39)?.udlLb === 1326);
check('20.5 in box at 30 ft allows 3,715 lb', trussCapacity('Box Truss 20.5" 10\'', 30)?.udlLb === 3715);
check('past the table there is no figure', trussCapacity('Global Truss F34 12"', 60).udlLb === undefined);

// Four 10 ft sections make one 40 ft run; 1,600 lb of lights on it is over 1,326 lb.
const run = [0, 1, 2, 3].map((i) => box('Global Truss F34 12" 10\'', 'truss', 100 + i * 10, 50, 10, 1, 20, 21));
const lights = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => box('Moving head', 'moving-light', 101 + i * 5, 50, 1, 1, 18, 20, 200));
report = spatialCheck([...run, ...lights]);
const runLoad = report.loads.find((l) => l.name.includes('run of 4'));
check('touching truss sections are one run with one span', !!runLoad && runLoad.ratedLb === 1326, report.loads);
check('1,600 lb hung on a 40 ft F34 run is over', runLoad?.status === 'over', runLoad);

// That run on two lifts: each lift carries half the run and its lights.
const liftL = box('Genie SLA-25', 'lift', 99, 49, 3, 3, 0, 20);
const liftR = box('Genie SLA-25', 'lift', 138, 49, 3, 3, 0, 20);
report = spatialCheck([...run, ...lights, liftL, liftR]);
const left = report.loads.find((l) => l.id === liftL.id);
check('a lift under a truss run carries its share of the lights', !!left && left.loadLb > 800 && left.status === 'over', left);

// Makers' weights: JTE GP 20.5 88 lb / 10 ft, Global Truss F34 12.5 kg / 2 m, Da-Lite Fast-Fold 16:9.
const w20 = weightOf(box('20.5" Box Truss 10 ft', 'truss', 0, 0, 10, 2, 0, 2));
check('a 10 ft 20.5" box truss weighs 88 lb from the sheet', w20.weightLb === 88 && !w20.estimated, w20);
check('a 10 ft 12" box truss weighs 42 lb', publishedWeightLb(box('12" Box Truss 10 ft', 'truss', 0, 0, 10, 1, 0, 1)) === 42);
check('a 10 ft 12" circle truss is weighed by its arc', publishedWeightLb(box('12" Circle Truss 10 ft Full Circle', 'truss', 0, 0, 10, 10, 0, 1)) === 132);
check('a 7\'8" x 13\'8" Fast-Fold kit weighs 94 lb', publishedWeightLb(box('Fastfold 16:9 7\'8" x 13\'8"', 'screen', 0, 0, 14, 1, 0, 9)) === 94);
check('a plain truss name keeps the typical estimate', weightOf(box('Truss 10\'', 'truss', 0, 0, 10, 1, 0, 1)).estimated);

// Packed banquet chairs and a hang of one speaker model are meant to touch.
report = spatialCheck([box('Chair', 'chair', 0, 0, 1.7, 1.9, 0, 3), box('Chair', 'chair', 1.5, 0, 1.7, 1.9, 0, 3)]);
check('banquet chairs that tuck together are not a clash', report.conflicts.length === 0, report.conflicts);
report = spatialCheck([box('L-Acoustics K2', 'speaker', 0, 0, 4.4, 1.7, 10, 12), box('L-Acoustics K2', 'speaker', 0, 0, 4.4, 1.7, 11, 13)]);
check('boxes of one line array are not a clash', report.conflicts.length === 0, report.conflicts);

check('a 12" box corner block weighs 12.3 lb (F34 corner box)', publishedWeightLb(box('12" Box Truss Corner Block 2-Way Corner', 'truss', 0, 0, 1, 1, 0, 1)) === 12.3);
check('a 20.5" corner block weighs 35 lb', publishedWeightLb(box('20.5" Box Truss Corner Block 6-Way Block', 'truss', 0, 0, 2, 2, 0, 2)) === 35);
check('a 16 x 14\'6" velour panel weighs about 17 lb', publishedWeightLb(box('Velour Drape 16\'H x 14\'6"W', 'drape', 0, 0, 14.5, 0.2, 0, 16)) === 17.2);

check('a 9 x 16 Heavy Duty Fast-Fold weighs 178 lb', publishedWeightLb(box("Fastfold 16:9 9' x 16'", 'screen', 0, 0, 17, 1, 0, 10)) === 178);
check('a 20.5" truss tower on a 36" base weighs 166 lb', publishedWeightLb(box('20.5" Box Truss Tower with 36" Base', 'truss', 0, 0, 3, 3, 0, 8)) === 166);
check('a 14 ft 12" light tree on its base weighs 155 lb', publishedWeightLb(box('12" Box Truss Light Tree 14\'', 'light-tree', 0, 0, 3, 3, 0, 14)) === 155);
check('a 36" truss base plate weighs 96 lb', publishedWeightLb(box('36" Truss Base Plate', 'truss-base', 0, 0, 3, 3, 0, 0.1)) === 96);
check('a Freedom Flex H4 IP weighs 8.8 lb', publishedWeightLb(box('Chauvet Freedom Flex H4 IP', 'par-light', 0, 0, 1, 1, 0, 1)) === 8.8);

console.log(`\nload check: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
