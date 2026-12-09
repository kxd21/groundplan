/**
 * Dry run of the on-launch outline repair against a real inventory, without
 * touching it: what gets a shape, from where, and what is still missing.
 *
 *   npx tsx tools/outline-repair-report.ts <inventory-pack-folder-or-inventory.json> [report.json]
 */

import { cpSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { classify, isListOnly } from '../src/inventory/classify.js';
import { inventoryHealth } from '../src/inventory/health.js';
import { repairMissingOutlines } from '../src/inventory/repair-outlines.js';
import { loadInventory } from '../src/inventory/store.js';

async function main(): Promise<void> {
  const arg = resolve(process.argv[2] ?? '');
  const sourceDir = statSync(arg).isDirectory() ? arg : dirname(arg);
  const work = mkdtempSync(join(tmpdir(), 'gp-outline-report-'));
  try {
    cpSync(sourceDir, work, { recursive: true });
    const inventoryFile = join(work, 'inventory.json');
    const inventory = await loadInventory(inventoryFile);
    const before = inventoryHealth(inventory);
    const starterDir = resolve(process.argv[4] ?? 'resources/starter-inventory');
    const starter = { dir: starterDir, inventory: await loadInventory(join(starterDir, 'inventory.json')) };
    const missingBefore = inventory.items
      .filter((i) => (i.view ?? classify(i.name).view) === 'plan' && !i.symbolPath && !i.tracedIcon?.paths?.length)
      .map((i) => i.name);
    const summary = await repairMissingOutlines({ inventoryFile, inventory, starter });
    const after = inventoryHealth(inventory);
    const fixed = inventory.items
      .filter((i) => missingBefore.includes(i.name) && (i.symbolPath || i.tracedIcon?.paths?.length))
      .map((i) => ({ name: i.name, shape: i.symbolName ?? '(traced)', how: i.mappedBy === 'auto' ? 'same kind' : 'same name', size: i.width && i.height ? `${i.width}x${i.height}` : null }));
    const listOnly = missingBefore.filter((n) => isListOnly({ name: n }));
    const report = {
      before: { total: before.total, missingOutline: missingBefore.length },
      after: { missingOutline: after.missingOutline, listOnly: after.listOnly },
      summary: { fromStarter: summary.fromStarter, matched: summary.matched, sized: summary.sized },
      fixed,
      listOnly,
      stillMissing: summary.stillMissing.map((name) => ({ name, reason: classify(name).reason, category: classify(name).category })),
    };
    console.log(JSON.stringify({ before: report.before, after: report.after, summary: report.summary }, null, 1));
    if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(report, null, 1));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

void main();
