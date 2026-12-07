/**
 * Builds the equipment pack a fresh install starts with.
 *
 * Source of truth is the published catalog release: every product already has a
 * sanitised plan icon, so the starter inventory can place real silhouettes
 * without shipping harvested .se4/.rv4 symbol files.
 *
 *   npx tsx tools/build-starter-inventory.ts
 *   npx tsx tools/build-starter-inventory.ts --catalog catalog/releases/1.0.0.json
 *   npx tsx tools/build-starter-inventory.ts --out resources/starter-inventory
 *   npx tsx tools/build-starter-inventory.ts --libraries ~/Downloads/Shapes
 *
 * Room Viewer's own shape libraries are bundled too, and take precedence over
 * a catalog product of the same name. `--libraries <folder>` (re)imports them
 * from a Room Viewer install's Shapes folder: every `.add`, `.stk` and `.lib`,
 * plus `Common/rvtss.mdb` for Room Viewer's categories. The files are stored
 * in the pack's `inventory-assets/` by content hash and listed in
 * `room-viewer-libraries.json`, so later runs without `--libraries` rebuild
 * from what is already bundled.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

import { loadBuffer } from '../src/format/index.js';
import { loadCatalog } from '../src/format/catalog.js';
import { libraryHash, libraryItems, MODERN_GEAR_MAP_REASON } from '../src/inventory/library-pack.js';
import { generateSymbol } from '../src/catalog/symbols.js';
import { normaliseName } from '../src/inventory/model.js';
import { INVENTORY_ASSET_DIRECTORY } from '../src/inventory/store.js';

import type { Catalog, CatalogProduct } from '../src/catalog/model.js';
import { straightenIcon, type CatalogIcon } from '../src/catalog/icon.js';
import { emptyInventory, type InventoryItem } from '../src/inventory/model.js';
import { CATEGORY_LAYER, type Category } from '../src/inventory/classify.js';
import { PACK_FORMAT, PACK_MANIFEST, PACK_VERSION } from '../src/inventory/share.js';
import { INVENTORY_FILENAME } from '../src/inventory/store.js';

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : (process.argv[at + 1] ?? fallback);
}

const catalogPath = arg('catalog', 'catalog/releases/1.0.0.json');
const outDir = arg('out', 'resources/starter-inventory');
const librariesDir = arg('libraries', '');
const modernGearPath = arg('modern-gear', 'resources/modern-gear.json');
const LIBRARY_MANIFEST = 'room-viewer-libraries.json';

interface LibraryManifest {
  /** In precedence order: the first library to define a name wins. */
  libraries: Array<{ fileName: string; hash: string; extension: string }>;
  /** Room Viewer's category per lower-cased shape name, from rvtss.mdb. */
  categories: Record<string, string>;
}

/** Shop-facing department buckets for the starter palette. */
const DEPARTMENT_FOR: Record<string, string> = {
  projector: 'Video',
  screen: 'Video',
  'flat-panel': 'Video',
  camera: 'Video',
  'moving-light': 'Lighting',
  'par-light': 'Lighting',
  ellipsoidal: 'Lighting',
  'light-batten': 'Lighting',
  'light-tree': 'Lighting',
  'lighting-console': 'Lighting',
  speaker: 'Audio',
  subwoofer: 'Audio',
  mixer: 'Audio',
  podium: 'Furniture',
  riser: 'Staging',
  stairs: 'Staging',
  truss: 'Rigging',
  'truss-base': 'Rigging',
  drape: 'Drape',
  'drape-upright': 'Drape',
  lift: 'Staging',
  ladder: 'Staging',
  'table-round': 'Furniture',
  'table-rect': 'Furniture',
  chair: 'Furniture',
  desk: 'Furniture',
  person: 'Crew',
  'not-drawn': 'Unfiled',
};

function shortHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

function productIcon(product: CatalogProduct & { icon?: CatalogIcon }): CatalogIcon | null {
  const icon = product.icon;
  if (!icon?.paths?.length) return null;
  if (!(icon.width > 0) || !(icon.height > 0)) return null;
  return icon;
}

const catalog = JSON.parse(readFileSync(catalogPath, 'utf8')) as Catalog & {
  products: Array<CatalogProduct & { icon?: CatalogIcon }>;
};

if (catalog.format !== 'groundplan-catalog') {
  console.error(`not a catalog: ${catalogPath}`);
  process.exit(1);
}

const addedAt = catalog.meta.released || new Date().toISOString();
const inventory = emptyInventory();
let withIcon = 0;
let skipped = 0;

for (const product of catalog.products) {
  if (product.deprecated) {
    skipped++;
    continue;
  }
  const published = productIcon(product);
  if (!published) {
    skipped++;
    continue;
  }
  // Catalog 1.0.0 and 1.1.0 carry some icons exactly as they were placed in
  // their source plan, at an angle. Square them so the starter set places
  // straight.
  const icon = straightenIcon(published);

  // The starter item places its icon, so the icon's footprint is the size that
  // lands on the plan and the size the palette should show. The seeded
  // catalog dimensions were read from each shape's bounds in its source plan,
  // which include its label and, when placed at an angle, the tilt — a Mac 600
  // listed as 4' x 4'2" draws 16in x 19in.
  const category = product.category as Category;
  const width = icon.width;
  const height = icon.height;
  const item: InventoryItem = {
    id: `li_seed_${shortHash(product.id)}`,
    name: product.name,
    department: DEPARTMENT_FOR[category] ?? 'Equipment',
    category,
    width,
    height,
    sizeSource: 'symbol',
    timesSeen: 1,
    legacyTimesSeen: 1,
    provenanceIds: [],
    peakQuantity: 1,
    notes: `Starter shape from equipment catalog ${catalog.meta.version}.`,
    tracedIcon: {
      paths: icon.paths.map((path) => ({
        points: [...path.points],
        closed: path.closed,
      })),
      width: icon.width,
      height: icon.height,
    },
    mappedBy: 'user',
    mapReason: 'bundled starter catalog icon',
    addedAt,
  };

  // Sanity: category layer should exist for known categories.
  void CATEGORY_LAYER[category];
  inventory.items.push(item);
  withIcon++;
}

// Room Viewer's own libraries. Stock shapes first so the plain names
// (`Round 60"`, `6' x 30"`) resolve to the stock definition, as in Room Viewer.
const assetDir = join(outDir, INVENTORY_ASSET_DIRECTORY);
const manifestPath = join(outDir, LIBRARY_MANIFEST);
let manifest: LibraryManifest | null = existsSync(manifestPath)
  ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as LibraryManifest)
  : null;

if (librariesDir) {
  const order = (name: string): number => {
    const ext = extname(name).toLowerCase();
    return ext === '.stk' ? 0 : ext === '.add' ? 1 : 2;
  };
  const files = readdirSync(librariesDir)
    .filter((name) => ['.add', '.stk', '.lib'].includes(extname(name).toLowerCase()))
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  const categories: Record<string, string> = {};
  const mdb = ['Common/rvtss.mdb', 'rvtss.mdb'].map((p) => join(librariesDir, p)).find(existsSync);
  if (mdb) {
    for (const [key, entry] of loadCatalog(mdb).entries) {
      if (entry.category) categories[key] = entry.category;
    }
  }
  // Drop library assets from an earlier import; catalog-built items carry none.
  if (manifest) {
    for (const lib of manifest.libraries) rmSync(join(assetDir, `${lib.hash}${lib.extension}`), { force: true });
  }
  mkdirSync(assetDir, { recursive: true });
  manifest = { libraries: [], categories };
  for (const fileName of files) {
    const bytes = readFileSync(join(librariesDir, fileName));
    const hash = libraryHash(bytes);
    const extension = extname(fileName).toLowerCase();
    copyFileSync(join(librariesDir, fileName), join(assetDir, `${hash}${extension}`));
    manifest.libraries.push({ fileName, hash, extension });
  }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

let libraryCount = 0;
let assetCount = 0;
if (manifest) {
  const categories = new Map(Object.entries(manifest.categories));
  const seen = new Set<string>();
  const libraryItemsAll: InventoryItem[] = [];
  for (const lib of manifest.libraries) {
    const path = join(assetDir, `${lib.hash}${lib.extension}`);
    const bytes = readFileSync(path);
    if (libraryHash(bytes) !== lib.hash) {
      console.error(`bundled library ${lib.fileName} does not match its hash`);
      process.exit(1);
    }
    const document = loadBuffer(bytes, lib.fileName).document;
    const { items, duplicates } = libraryItems({ ...lib, document, categories }, seen, addedAt);
    libraryItemsAll.push(...items);
    assetCount++;
    console.log(`  ${lib.fileName}: ${items.length} shapes${duplicates ? ` (${duplicates} duplicate names skipped)` : ''}`);
  }
  // A Room Viewer definition replaces a catalog icon of the same name.
  const libraryNames = new Set(libraryItemsAll.map((item) => normaliseName(item.name)));
  const replaced = inventory.items.filter((item) => libraryNames.has(normaliseName(item.name))).length;
  inventory.items = inventory.items.filter((item) => !libraryNames.has(normaliseName(item.name)));
  inventory.items.push(...libraryItemsAll);
  libraryCount = libraryItemsAll.length;
  console.log(`  ${libraryCount} library shapes, replacing ${replaced} catalog items of the same name`);
}

// Current production gear Room Viewer never had: researched dimensions, drawn
// by generateSymbol so every item shares one drawing convention.
let modernCount = 0;
if (existsSync(modernGearPath)) {
  const products = JSON.parse(readFileSync(modernGearPath, 'utf8')) as Array<CatalogProduct & { icon?: CatalogIcon }>;
  const taken = new Set(inventory.items.map((item) => normaliseName(item.name)));
  for (const product of products) {
    if (taken.has(normaliseName(product.name))) continue;
    const icon = generateSymbol(product);
    if (!icon.paths.length) continue;
    const category = product.category as Category;
    const specs = Object.entries(product.specifications ?? {})
      .filter(([key]) => key !== 'Dimensions source')
      .map(([key, value]) => `${key}: ${value}`);
    const source = product.specifications?.['Dimensions source'];
    inventory.items.push({
      id: `li_gear_${shortHash(product.id)}`,
      name: product.name,
      department: DEPARTMENT_FOR[category] ?? 'Equipment',
      category,
      width: icon.width,
      height: icon.height,
      sizeSource: 'symbol',
      timesSeen: 0,
      legacyTimesSeen: 0,
      provenanceIds: [],
      peakQuantity: 0,
      notes: [
        `${product.manufacturer} ${product.model}.`,
        ...specs,
        product.weightLb ? `Weight: ${product.weightLb} lb` : '',
        source ? `Dimensions: ${source}` : '',
      ]
        .filter(Boolean)
        .join(' '),
      tracedIcon: {
        paths: icon.paths.map((path) => ({ points: path.points.map((n) => Math.round(n * 10) / 10), closed: path.closed })),
        width: Math.round(icon.width * 10) / 10,
        height: Math.round(icon.height * 10) / 10,
      },
      mappedBy: 'user',
      mapReason: MODERN_GEAR_MAP_REASON,
      addedAt,
    });
    taken.add(normaliseName(product.name));
    modernCount++;
  }
  console.log(`  ${modernCount} modern gear items from ${modernGearPath}`);
}

inventory.items.sort((a, b) => a.name.localeCompare(b.name));

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, INVENTORY_FILENAME), `${JSON.stringify(inventory, null, 2)}\n`, 'utf8');
writeFileSync(
  join(outDir, PACK_MANIFEST),
  `${JSON.stringify(
    {
      format: PACK_FORMAT,
      version: PACK_VERSION,
      exportedAt: addedAt,
      itemCount: inventory.items.length,
      assetCount,
      label: `Groundplan starter equipment (${catalog.meta.version})`,
    },
    null,
    2,
  )}\n`,
  'utf8',
);

console.log(
  `wrote ${inventory.items.length} items to ${outDir} (skipped ${skipped}, catalog icons ${withIcon}, Room Viewer shapes ${libraryCount}, modern gear ${modernCount})`,
);
