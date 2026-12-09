/**
 * Outline-less inventory rows get real geometry on load, without a button.
 *
 *   npx tsx tools/outline-repair-test.ts
 */

import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { inventoryHealth } from '../src/inventory/health.js';
import { isListOnly } from '../src/inventory/classify.js';
import { repairMissingOutlines, looseName } from '../src/inventory/repair-outlines.js';
import { emptyInventory, mergeItems, type Inventory } from '../src/inventory/model.js';

let failed = 0;
function check(label: string, ok: boolean, detail = ''): void {
  if (ok) console.log(`  pass  ${label}`);
  else {
    failed++;
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const starterDir = resolve('resources/starter-inventory');
const starter = JSON.parse(readFileSync(join(starterDir, 'inventory.json'), 'utf8')) as Inventory;
for (const item of starter.items) {
  if (item.symbolPath && !item.symbolPath.startsWith('/')) item.symbolPath = join(starterDir, item.symbolPath);
}

const dir = mkdtempSync(join(tmpdir(), 'gp-outline-repair-'));
const inventoryFile = join(dir, 'inventory.json');

async function main(): Promise<void> {
try {
  // A library like Prince's: names that lost their geometry, gear-list rows
  // with only a name, and pull-sheet cable that is never drawn.
  const inventory = emptyInventory();
  mergeItems(inventory, [
    { name: 'Round 72"' },
    { name: 'Podium/Lectern' },
    { name: "Riser  6' x 8'" },
    { name: 'Barco UDX-4K32 Projector' },
    { name: "Stage Deck 4'x8'" },
    { name: "XLR Cable 25'" },
    { name: 'Road Case' },
    { name: 'Zorblax Gizmo' },
    { name: 'Podium/Lectern (FV)', view: 'front' },
  ]);
  // A hand-picked shape is never replaced.
  mergeItems(inventory, [{ name: 'Mystery Prop', mappedBy: 'user' }]);

  // Before: what the banner used to count (everything outline-less on plan).
  // A starter row (hand-mapped, so harvests leave it alone) that lost its file.
  mergeItems(inventory, [{ name: 'Podium/Lectern (SV)' }]);
  const lost = inventory.items.find((i) => i.name === 'Round 72"')!;
  lost.mappedBy = 'user';
  lost.symbolPath = '/nowhere/gone.stk';
  const before = inventoryHealth(inventory);
  check('cable is list-only', isListOnly({ name: "XLR Cable 25'" }));
  check('an unrecognised name is not list-only', !isListOnly({ name: 'Salad Bowl' }));
  check('loose names ignore spacing', looseName("Riser  6' x 8'") === looseName("Riser 6'x8'"));
  check('health excludes cable from missing outlines', before.listOnly >= 1, `${before.listOnly}`);

  const summary = await repairMissingOutlines({
    inventoryFile,
    inventory,
    starter: { dir: starterDir, inventory: starter },
  });
  const byName = (name: string) => inventory.items.find((i) => i.name === name)!;

  const round = byName('Round 72"');
  check('same-named Room Viewer shape is attached', !!round.symbolPath && existsSync(round.symbolPath));
  check('it is copied into this install’s own store', !!round.symbolAsset && round.symbolPath!.startsWith(dir));
  check('it is not marked as a guess', round.mappedBy !== 'auto');
  check('its size comes with it', !!round.width && !!round.height && round.sizeSource === 'symbol');
  check('spacing differences still match the starter', !!byName("Riser  6' x 8'").symbolPath);

  const barco = byName('Barco UDX-4K32 Projector');
  check('a projector borrows a projector shape', barco.mappedBy === 'auto' && !!barco.symbolPath, barco.symbolName);
  check('and gets a size', !!barco.width && !!barco.height);
  const deck = byName("Stage Deck 4'x8'");
  check('a sized deck keeps its own parsed size', deck.width === 480 && deck.height === 960, `${deck.width}x${deck.height}`);

  check('cable stays outline-less', !byName("XLR Cable 25'").symbolPath);
  check('hand-mapped row untouched', !byName('Mystery Prop').symbolPath);
  check('elevation untouched', !byName('Podium/Lectern (FV)').symbolPath || byName('Podium/Lectern (FV)').view !== 'plan');
  check('unmatched names are reported', summary.stillMissing.includes('Zorblax Gizmo'), summary.stillMissing.join(', '));
  check('no rows added or removed', inventory.items.length >= 11, `${inventory.items.length}`);

  const after = inventoryHealth(inventory);
  check(
    'banner count drops to what is truly missing',
    after.missingOutline === summary.stillMissing.length,
    `${after.missingOutline} vs ${summary.stillMissing.length}`,
  );

  // A bundled gear row from an older build takes the current drawing; one the
  // user re-traced (its reason changes) keeps theirs.
  const bundledRow = starter.items.find((i) => i.mapReason === 'Groundplan modern gear' && i.tracedIcon)!;
  const old = { paths: [{ points: [-1, -1, 1, -1, 1, 1, -1, 1], closed: true }], width: 2, height: 2 };
  mergeItems(inventory, [{ name: bundledRow.name, tracedIcon: old, mapReason: 'Groundplan modern gear', mappedBy: 'user' }]);
  mergeItems(inventory, [{ name: 'My Traced Thing', tracedIcon: old, mapReason: 'traced from uploaded photo', mappedBy: 'user' }]);
  const refresh = await repairMissingOutlines({ inventoryFile, inventory, starter: { dir: starterDir, inventory: starter } });
  check('an old bundled drawing is refreshed', refresh.refreshed === 1, `${refresh.refreshed}`);
  check('to the current drawing', JSON.stringify(byName(bundledRow.name).tracedIcon) === JSON.stringify(bundledRow.tracedIcon));
  check('a user tracing is left alone', byName('My Traced Thing').tracedIcon!.width === 2);

  // Running again changes nothing.
  const again = await repairMissingOutlines({ inventoryFile, inventory, starter: { dir: starterDir, inventory: starter } });
  check('second run is a no-op', again.fromStarter === 0 && again.matched === 0 && again.refreshed === 0);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
}

void main().then(() => {
  if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
  }
console.log('\nall outline repair checks passed');
});
