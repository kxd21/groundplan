/**
 * Bundled layout kits keep their stage inside the room and clear of the tables.
 *
 *   npx tsx tools/layout-kit-stage-test.ts
 *
 * A recipe stage's xFt/yFt is its near-left corner (addStage builds from
 * x..x+width and y..y+depth), not its centre. The banquet kit was written as
 * if it were the centre, so the stage landed off to one side and on top of
 * the front row of tables.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isLayoutRecipe, type LayoutRecipe } from '../src/inventory/layout-recipe.js';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
/** Chair depth plus a little push-back room, beyond the table edge. */
const CHAIR_RING_FT = 2.5;

let passed = 0;
let failed = 0;
const check = (label: string, ok: boolean, detail = ''): void => {
  if (ok) { passed++; console.log(`  pass  ${label}`); }
  else { failed++; console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`); }
};

function tableDiameterFt(name: string | undefined): number {
  const inches = /(\d+(?:\.\d+)?)\s*(?:"|in)/i.exec(name ?? '');
  return inches ? Number(inches[1]) / 12 : 5;
}

for (const file of readdirSync(FIXTURES).filter((f) => f.endsWith('-layout-recipe.json')).sort()) {
  const raw = JSON.parse(readFileSync(join(FIXTURES, file), 'utf8'));
  if (!isLayoutRecipe(raw)) continue;
  const recipe = raw as LayoutRecipe;
  const stages = recipe.stage ?? [];
  if (!stages.length || !recipe.room) continue;
  console.log(`\n${file}\n`);

  const halfW = recipe.room.widthFt / 2;
  const halfD = recipe.room.depthFt / 2;
  for (const [i, s] of stages.entries()) {
    const depth = s.depthFt + (s.back?.depthFt ?? 0);
    const box = { minX: s.xFt, maxX: s.xFt + s.widthFt, minY: s.yFt, maxY: s.yFt + depth };
    check(
      `stage ${i + 1} inside the room`,
      box.minX >= -halfW && box.maxX <= halfW && box.minY >= -halfD && box.maxY <= halfD,
      JSON.stringify(box),
    );

    const clashes: string[] = [];
    for (const block of recipe.seating) {
      if ((block as { kind?: string }).kind !== 'round') continue;
      const b = block as { xFt: number; yFt: number; table?: string };
      const r = tableDiameterFt(b.table) / 2 + CHAIR_RING_FT;
      const nx = Math.max(box.minX, Math.min(b.xFt, box.maxX));
      const ny = Math.max(box.minY, Math.min(b.yFt, box.maxY));
      if ((b.xFt - nx) ** 2 + (b.yFt - ny) ** 2 < r * r) clashes.push(`${b.xFt},${b.yFt}`);
    }
    check(`stage ${i + 1} clear of round tables and their chairs`, !clashes.length, clashes.join(' '));
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
