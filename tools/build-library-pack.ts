/**
 * Turns Room Viewer shape libraries into a Groundplan inventory pack.
 *
 *   npx tsx tools/build-library-pack.ts --libraries <folder> --out <pack folder>
 *
 * Every `.add`, `.stk`, `.lib` and single-shape `.se4` in the folder becomes
 * placeable inventory (see `src/inventory/library-pack.ts`). The output is an
 * ordinary pack: Inventory → Import pack on any machine. The bundled starter
 * set is built the same way by `build-starter-inventory.ts`.
 */

import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

import { loadBuffer } from '../src/format/index.js';
import { libraryHash, libraryItems } from '../src/inventory/library-pack.js';
import { emptyInventory } from '../src/inventory/model.js';
import { PACK_FORMAT, PACK_MANIFEST, PACK_VERSION } from '../src/inventory/share.js';
import { INVENTORY_ASSET_DIRECTORY, INVENTORY_FILENAME } from '../src/inventory/store.js';

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

if (!arg('libraries') || !arg('out')) {
  console.error('usage: build-library-pack --libraries <folder> --out <pack folder>');
  process.exit(1);
}
const libraries = resolve(arg('libraries')!);
const out = resolve(arg('out')!);

const inventory = emptyInventory();
const assetDir = join(out, INVENTORY_ASSET_DIRECTORY);
mkdirSync(assetDir, { recursive: true });
const at = new Date().toISOString();
const seen = new Set<string>();
let assets = 0;

for (const file of readdirSync(libraries).sort()) {
  const extension = extname(file).toLowerCase();
  if (!['.add', '.stk', '.lib', '.se4'].includes(extension)) continue;
  const bytes = readFileSync(join(libraries, file));
  let document;
  try {
    document = loadBuffer(bytes, file).document;
  } catch (error) {
    console.log(`  ${file}: unreadable (${(error as Error).message})`);
    continue;
  }
  const hash = libraryHash(bytes);
  const { items, duplicates } = libraryItems({ fileName: file, document, hash, extension }, seen, at);
  if (!items.length) {
    console.log(`  ${file}: no shapes, skipped`);
    continue;
  }
  copyFileSync(join(libraries, file), join(assetDir, `${hash}${extension}`));
  assets++;
  inventory.items.push(...items);
  console.log(`  ${file}: ${items.length} shapes${duplicates ? `, ${duplicates} duplicate names skipped` : ''}`);
}

writeFileSync(join(out, INVENTORY_FILENAME), `${JSON.stringify(inventory, null, 2)}\n`, 'utf8');
writeFileSync(
  join(out, PACK_MANIFEST),
  `${JSON.stringify({ format: PACK_FORMAT, version: PACK_VERSION, exportedAt: at, itemCount: inventory.items.length, assetCount: assets, label: 'Room Viewer shape libraries' }, null, 2)}\n`,
  'utf8',
);
console.log(`wrote ${inventory.items.length} shapes from ${assets} libraries to ${out}`);
