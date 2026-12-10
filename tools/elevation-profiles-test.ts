/**
 * Front/Side view line art: every kind of gear draws something sensible.
 */
import assert from 'node:assert/strict';

import { elevationCategory, elevationProfile, nameHeight } from '../src/renderer/src/elevation-profiles.js';

const IN = 10;
const FT = 120;

// Room Viewer's own names that the inventory classifier leaves undrawn.
assert.equal(elevationCategory('Standard 18"x18"'), 'chair');
assert.equal(elevationCategory('Stage 24\' x 12\' x 24"'), 'riser');
assert.equal(elevationCategory('Barco LC w/1.2 Lens'), 'projector');
assert.equal(elevationCategory('RCF EVOX 12'), 'speaker');

assert.equal(nameHeight('Stage 24\' x 12\' x 24"'), 24 * IN);
assert.equal(nameHeight('Pipe and Drape 10\' tall'), 10 * FT);
assert.equal(nameHeight('Round 60"'), null);

const cases: [string, number, number, number, number][] = [
  // name, span, across, min height, max height
  ['Standard 18"x18"', 18 * IN, 18 * IN, 30 * IN, 36 * IN],
  ['6\' x 30"', 72 * IN, 30 * IN, 29 * IN, 31 * IN],
  ['Podium/Lectern', 24 * IN, 20 * IN, 46 * IN, 66 * IN],
  ['Technician', 20 * IN, 12 * IN, 66 * IN, 72 * IN],
  ['RCF EVOX 12', 14 * IN, 16 * IN, 60 * IN, 96 * IN],
  ['Stage 24\' x 12\' x 24"', 24 * FT, 12 * FT, 24 * IN, 24 * IN],
  ['Light Tree', 36 * IN, 36 * IN, 12 * FT, 12 * FT + 1 * IN],
  ['Pipe Light Tree', 36 * IN, 36 * IN, 10 * FT, 10 * FT + 2 * IN],
  ['Truss Light Tree', 36 * IN, 36 * IN, 12 * FT, 12 * FT + 1 * IN],
  ['Truss - 10\'', 10 * FT, 12 * IN, 16 * FT, 18 * FT],
  ['Wooden Floor Stands', 50 * IN, 20 * IN, 20 * IN, 28 * IN],
  ['White Lounge Chair', 32 * IN, 30 * IN, 32 * IN, 32 * IN],
  ['Bar Stool', 18 * IN, 18 * IN, 42 * IN, 42 * IN],
  ['RCF EVOX 12 Array System', 16 * IN, 22 * IN, 80 * IN, 88 * IN],
  ['L-Acoustics Kiva II', 20.5 * IN, 15.7 * IN, 40 * IN, 44 * IN],
  ['Modern Acrylic Podium', 30 * IN, 16 * IN, 46 * IN, 56 * IN],
  ['Microphone Stand with Boom', 24 * IN, 24 * IN, 55 * IN, 60 * IN],
  ['Yamaha Rio1608-D2 Stage Box 6U', 24 * IN, 20 * IN, 16 * IN, 17 * IN],
  ['Mystery crate', 30 * IN, 30 * IN, 36 * IN, 36 * IN],
];
for (const [name, span, across, lo, hi] of cases) {
  for (const facing of ['front', 'side'] as const) {
    const p = elevationProfile({ name, span: facing === 'front' ? span : across, across: facing === 'front' ? across : span, facing });
    assert.ok(p.ops.length > 0, `${name} ${facing}: draws something`);
    assert.ok(p.height >= lo - 1 && p.height <= hi + 1, `${name} ${facing}: height ${p.height / IN}" not in ${lo / IN}–${hi / IN}"`);
    for (const op of p.ops) {
      const nums = op.k === 'circle' ? [op.cx, op.cy, op.r] : op.pts;
      assert.ok(nums.every(Number.isFinite), `${name} ${facing}: finite geometry`);
    }
  }
}

// Flown truss follows the trim height it is given.
assert.equal(elevationProfile({ name: 'Truss - 10\'', span: 10 * FT, across: 12 * IN, facing: 'front', trimHeight: 11 * FT }).height, 12 * FT);

console.log('elevation profiles: ok');
