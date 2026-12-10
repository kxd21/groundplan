/**
 * Show health and the old-show fixes, on a plan laid out like Scott's
 * CP-Dallas show (his file stays on Prince's Mac; this is a stand-in with the
 * same measurements). It runs in `npm test`, so a change that brings back
 * floating drape, mismatched screens or backward chairs fails the build.
 */
import assert from 'node:assert/strict';

import type { Scene, ScenePrimitive } from '../src/format/scene.js';
import { findDuplicateItems } from '../src/format/fix-show.js';
import { readRoom } from '../src/renderer/src/gear3d/placement.js';
import { showHealth } from '../src/renderer/src/gear3d/show-health.js';

const IN = 10;
const FT = 120;

function scene(build: (rect: (owner: string, cx: number, cy: number, w: number, d: number) => number, poly: (owner: string, pts: number[]) => number) => void): Scene {
  let id = 1;
  const prims: ScenePrimitive[] = [];
  const prim = (owner: string, pts: number[], nodeId: number): ScenePrimitive => ({
    id: prims.length + 1,
    nodeId,
    selectId: nodeId,
    type: 'polygon',
    pts,
    color: 0,
    cls: 'RVShape',
    layer: 'furniture',
    discipline: 'Staging',
    owner,
  });
  const poly = (owner: string, pts: number[]) => {
    prims.push(prim(owner, pts, id));
    return id++;
  };
  const rect = (owner: string, cx: number, cy: number, w: number, d: number) =>
    poly(owner, [cx - w / 2, cy - d / 2, cx + w / 2, cy - d / 2, cx + w / 2, cy + d / 2, cx - w / 2, cy + d / 2]);
  build(rect, poly);
  const S = 2000 * IN;
  return { primitives: prims, extent: { minX: -S, minY: -S, maxX: S, maxY: S }, roomExtent: { minX: -S, minY: -S, maxX: S, maxY: S }, counts: {}, inventory: [] };
}

// CP-Dallas: the back line is 6.5 ft panels (778 units) on a 10 ft pitch, so
// 42″ gaps, with square polyline uprights and no circles. The line stops 89
// units (9″) short of a 15' screen at each end, and two
// more of the same screen sit downstage, drawn as front-view squares.
{
  let stackedChair = 0;
  const plan = scene((rect, poly) => {
    const y = 0;
    for (let x0 = -9211; x0 <= 8789; x0 += 1200) {
      const x1 = x0 + 778;
      // The panel and its two square uprights, as one item.
      poly("P&D 8'", [x0 - 16, y - 34, x0 + 16, y - 34, x0 + 16, y - 10, x1 - 16, y - 10, x1 - 16, y - 34, x1 + 16, y - 34, x1 + 16, y + 34, x1 - 16, y + 34, x1 - 16, y + 10, x0 + 16, y + 10, x0 + 16, y + 34, x0 - 16, y + 34]);
    }
    const W = 15 * FT;
    rect("Fastfold 15' x 15' Screen", -(9300 + W / 2), y, W, 28);
    rect("Fastfold 15' x 15' Screen", 9656 + W / 2, y, W, 28);
    rect("Fastfold 15' x 15' Screen", -4000, 3000, 240, 240);
    rect("Fastfold 15' x 15' Screen", 4000, 3000, 240, 240);
    // Rounds of chairs in the audience; one chair turned away, one drawn twice.
    for (let k = 0; k < 4; k++) {
      const tx = -3000 + k * 2000;
      const ty = 9000;
      rect('Round 72"', tx, ty, 720, 720);
      rect('Standard 18"x18"', tx, ty - 500, 180, 180);
      rect('Standard 18"x18"', tx, ty + 500, 180, 180);
    }
    stackedChair = rect('Standard 18"x18"', -3000, 8500, 180, 180);
  });

  const room = readRoom(plan);
  const back = room.drapes.filter((r) => !r.tech);
  assert.equal(back.length, 1, `the back line is one run (${back.length})`);
  const run = back[0]!;
  const xs = run.joints.map((j) => j[0]);
  assert.ok(Math.min(...xs) <= -9299 && Math.max(...xs) >= 9655, `drape meets both screens (${Math.min(...xs)}..${Math.max(...xs)})`);

  const screens = room.items.filter((it) => it.kind === 'screen');
  assert.equal(screens.length, 4);
  for (const s of screens) {
    assert.ok(Math.abs(s.w - 15 * FT) < 1, `screen ${s.id} is 15' wide (${s.w})`);
    assert.ok(s.d <= 30, `screen ${s.id} is thin (${s.d})`);
  }
  const f0 = screens[0]!.facing;
  for (const s of screens) assert.ok(Math.abs(Math.sin(s.facing - f0)) < 1e-6, `screen ${s.id} faces the same way`);

  const stacked = findDuplicateItems(plan);
  assert.deepEqual(stacked.map((s) => s.id), [stackedChair]);
  const health = showHealth(room, stacked);
  const by = (c: string) => health.issues.filter((i) => i.check === c);
  assert.equal(by('drape').length, 0, 'no lone drape');
  assert.equal(by('stacked').length, 1);
  assert.ok(health.score < 100 && health.score > 50, `score ${health.score}`);
}

// A tidy plan scores 100 with nothing to look at; a lone section is listed.
{
  const plan = scene((rect) => {
    rect('Round 72"', 0, 0, 720, 720);
    rect('Standard 18"x18"', 0, -500, 180, 180);
    rect("Window - 5'", 3000, 0, 600, 40);
  });
  const health = showHealth(readRoom(plan), findDuplicateItems(plan));
  assert.equal(health.score, 100);
  assert.deepEqual(health.issues, []);

  const lone = scene((rect) => {
    rect("Pipe and Drape - 10'", 0, 0, 1200, 30);
  });
  const h2 = showHealth(readRoom(lone));
  assert.equal(h2.issues.length, 1);
  assert.equal(h2.issues[0]!.check, 'drape');
}

console.log('show health tests passed');
