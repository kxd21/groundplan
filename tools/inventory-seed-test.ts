/**
 * First-launch starter inventory — shapes ready to place out of the box.
 *
 *   npx tsx tools/inventory-seed-test.ts
 */

import { mkdtempSync, rmSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { emptyInventory } from '../src/inventory/model.js';
import { inventoryPath, loadInventory, migrateInventory } from '../src/inventory/store.js';
import { straightenIcon } from '../src/catalog/icon.js';
import {
  findStarterInventoryDir,
  seedStarterInventory,
  topUpStarterLibraries,
} from '../src/inventory/seed.js';
import { isLibrary, readLibrary } from '../src/format/library.js';
import { placeFromLibrary } from '../src/format/place.js';
import { libraryThumbnail } from '../src/format/thumbnail.js';
import { outlineFromTracedPaths, placeTracedIcon } from '../src/format/place.js';
import { createBlankPlan } from '../src/format/blank.js';
import { indexDocument, resizeNode, rotateNode } from '../src/format/edit.js';
import { walk } from '../src/format/rv.js';
import { verifyWritable } from '../src/format/write.js';
import { loadBuffer } from '../src/format/index.js';

let failed = 0;
function check(label: string, ok: boolean, detail = ''): void {
  if (ok) console.log(`  pass  ${label}`);
  else {
    failed++;
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const repoStarter = findStarterInventoryDir({ appPath: process.cwd() });
check('starter pack is in the repo', repoStarter != null, repoStarter ?? 'missing');

if (repoStarter) {
  const pack = JSON.parse(readFileSync(join(repoStarter, 'inventory.json'), 'utf8')) as {
    items: Array<{
      name: string;
      symbolName?: string;
      symbolAsset?: { relativePath: string };
      tracedIcon?: { paths: unknown[] };
    }>;
  };
  check('starter pack has a full set of items', pack.items.length >= 50, `${pack.items.length}`);
  // Each item either carries its own outline or names a bundled Room Viewer
  // library that defines it.
  const libraries = new Map<string, Set<string>>();
  const unplaceable = pack.items.filter((item) => {
    if ((item.tracedIcon?.paths?.length ?? 0) > 0) return false;
    if (!item.symbolAsset) return true;
    let names = libraries.get(item.symbolAsset.relativePath);
    if (!names) {
      const path = join(repoStarter, item.symbolAsset.relativePath);
      if (!existsSync(path)) return true;
      const doc = loadBuffer(readFileSync(path), path).document;
      names = new Set(isLibrary(doc) ? readLibrary(doc).map((e) => e.name.trim().toLowerCase()) : []);
      libraries.set(item.symbolAsset.relativePath, names);
    }
    return !names.has((item.symbolName ?? item.name).trim().toLowerCase());
  });
  check(
    'every starter item carries a placeable outline or a bundled library shape',
    unplaceable.length === 0,
    unplaceable.slice(0, 5).map((i) => i.name).join(', '),
  );
}

const root = mkdtempSync(join(tmpdir(), 'groundplan-inv-seed-'));
const userData = join(root, 'user');
mkdirSync(userData, { recursive: true });
const file = inventoryPath(userData);

async function main(): Promise<void> {
  const first = emptyInventory();
  const seeded = await seedStarterInventory({
    inventoryFile: file,
    inventory: first,
    appPath: process.cwd(),
  });
  check('first launch seeds the inventory', seeded.ok && seeded.seeded, seeded.reason ?? '');
  check('seeded item count matches the pack', seeded.items >= 50, `${seeded.items}`);
  check('inventory file was written', existsSync(file));

  const loaded = await loadInventory(file);
  check('reloaded inventory keeps the shapes', loaded.items.length === seeded.items);
  check(
    'reloaded items still have an outline or a managed library file',
    loaded.items.every(
      (item) => (item.tracedIcon?.paths?.length ?? 0) > 0 || (!!item.symbolPath && existsSync(item.symbolPath)),
    ),
  );

  // An empty file with no import history (older builds) still gets the pack.
  const emptyFile = inventoryPath(join(root, 'empty-user'));
  mkdirSync(join(root, 'empty-user'), { recursive: true });
  writeFileSync(emptyFile, `${JSON.stringify(emptyInventory(), null, 2)}\n`, 'utf8');
  const fromEmptyFile = emptyInventory();
  const rescued = await seedStarterInventory({
    inventoryFile: emptyFile,
    inventory: fromEmptyFile,
    appPath: process.cwd(),
  });
  check('empty unused inventory.json is seeded too', rescued.ok && rescued.seeded, rescued.reason ?? '');

  // After a real seed, do not full-refill on the next launch.
  const second = await loadInventory(file);
  const before = second.items.length;
  const skipped = await seedStarterInventory({
    inventoryFile: file,
    inventory: second,
    appPath: process.cwd(),
  });
  check('a library that already has items is left alone by seed', skipped.ok && !skipped.seeded);
  check('skipped seed did not change item count', second.items.length === before);

  // User cleared every row but the import ledger remains — still their library.
  const cleared = await loadInventory(file);
  cleared.items = [];
  const notRefilled = await seedStarterInventory({
    inventoryFile: file,
    inventory: cleared,
    appPath: process.cwd(),
  });
  check('cleared library with import history is not refilled by seed', notRefilled.ok && !notRefilled.seeded);
  check('cleared library stays empty', cleared.items.length === 0);

  // Gear-only library (Windows upgrade path): no chairs → top-up seating shapes.
  const { ensureStarterInventory, hasPlaceableSeatingFurniture } = await import(
    '../src/inventory/seed.js'
  );
  const gearOnlyFile = inventoryPath(join(root, 'gear-only'));
  mkdirSync(join(root, 'gear-only'), { recursive: true });
  const gearOnly = emptyInventory();
  gearOnly.items.push({
    id: 'li_projector',
    name: 'LCD Projector',
    category: 'projector',
    view: 'plan',
    sizeSource: 'unknown',
    timesSeen: 1,
    legacyTimesSeen: 1,
    provenanceIds: ['gear-job:demo'],
    peakQuantity: 1,
    addedAt: new Date().toISOString(),
  });
  gearOnly.imports = [
    {
      id: 'gear-job:demo',
      type: 'gear-pdf',
      firstImportedAt: new Date().toISOString(),
      lastImportedAt: new Date().toISOString(),
    },
  ];
  writeFileSync(gearOnlyFile, `${JSON.stringify(gearOnly, null, 2)}\n`, 'utf8');
  check('gear-only library lacks seating furniture', !hasPlaceableSeatingFurniture(gearOnly));
  const topped = await ensureStarterInventory({
    inventoryFile: gearOnlyFile,
    inventory: gearOnly,
    appPath: process.cwd(),
  });
  check('gear-only library receives seating top-up', (topped.toppedUp ?? 0) > 0, String(topped.toppedUp));
  check('top-up adds placeable seating furniture', hasPlaceableSeatingFurniture(gearOnly));
  check('top-up keeps the projector row', gearOnly.items.some((item) => /projector/i.test(item.name)));

  const sample = loaded.items.find((item) => item.tracedIcon) ?? {
    name: 'Traced chair',
    tracedIcon: {
      paths: [{ points: [-102.5, -116.2, 102.5, -116.2, 102.5, 116.2, -102.5, 116.2], closed: true }],
      width: 205,
      height: 232.4,
    },
  };
  const outline = outlineFromTracedPaths(sample.tracedIcon!.paths);
  check('traced paths convert to outline runs', outline.length > 0 && outline[0].length >= 2);

  const blank = createBlankPlan({ room: { width: 600, depth: 400 } });
  check('blank plan for placement is writable', blank.ok && !!blank.file, blank.reason ?? '');
  const doc = loadBuffer(blank.file!, 'seed-place.rv4').document;
  const placed = placeTracedIcon(
    doc,
    indexDocument(doc),
    sample.name,
    100,
    200,
    sample.tracedIcon!,
  );
  check('traced icon places onto a blank plan', placed.ok, placed.ok ? '' : placed.reason);
  check('placement created a shape id', (placed.created?.length ?? 0) > 0);

  // Every seeded library shape places from its managed copy of the library.
  {
    const target = loadBuffer(createBlankPlan({ room: { width: 6000, depth: 4000 } }).file!, 'lib-place.rv4').document;
    const cache = new Map<string, ReturnType<typeof loadBuffer>['document']>();
    const failures: string[] = [];
    let placedFromLibrary = 0;
    for (const item of loaded.items) {
      if (!item.symbolPath || !existsSync(item.symbolPath)) continue;
      let library = cache.get(item.symbolPath);
      if (!library) {
        library = loadBuffer(readFileSync(item.symbolPath), item.symbolPath).document;
        cache.set(item.symbolPath, library);
      }
      if (!isLibrary(library)) continue;
      const result = placeFromLibrary(target, library, item.symbolName ?? item.name, 1000, 1000);
      if (!libraryThumbnail(library, item.symbolName ?? item.name)) failures.push(`${item.name}: no preview`);
      if (result.ok) placedFromLibrary++;
      else failures.push(`${item.name}: ${result.reason}`);
    }
    // Placed shapes are ordinary objects: they resize and rotate like anything
    // else, and the plan still saves.
    const placedIds = new Set<number>();
    for (const node of walk(target)) if (node.cls === 'RVShape') placedIds.add(node.id);
    let manipulated = 0;
    const stuck: string[] = [];
    for (const node of walk(target)) {
      if (!placedIds.has(node.id)) continue;
      const resized = resizeNode(target, node, 1.5, 0.75);
      const rotated = rotateNode(target, node, Math.PI / 6);
      if (resized.ok && rotated.ok) manipulated++;
      else stuck.push(`${node.labels?.[0] ?? node.id}: ${resized.reason ?? rotated.reason}`);
      if (manipulated + stuck.length >= 200) break;
    }
    check('placed library shapes resize and rotate', stuck.length === 0 && manipulated > 0, `${manipulated} ok; ${stuck.slice(0, 3).join('; ')}`);
    check('and the plan still saves', verifyWritable(target).ok);
    check(
      'every Room Viewer library shape previews and places from the seeded inventory',
      failures.length === 0 && placedFromLibrary > 0,
      `${placedFromLibrary} placed; ${failures.slice(0, 3).join('; ')}`,
    );
  }

  // Installs seeded before the libraries were bundled get them once.
  {
    const dir = join(root, 'older-user');
    mkdirSync(dir, { recursive: true });
    const olderFile = inventoryPath(dir);
    const older = emptyInventory();
    older.items.push({
      id: 'li_old_1',
      name: `6' x 18"`,
      width: 728.6,
      height: 467.4,
      sizeSource: 'symbol',
      timesSeen: 1,
      legacyTimesSeen: 1,
      provenanceIds: [],
      peakQuantity: 1,
      notes: 'kept as the user had it',
      mapReason: 'bundled starter catalog icon',
      addedAt: new Date(0).toISOString(),
    } as never);
    const topUp = await topUpStarterLibraries({ inventoryFile: olderFile, inventory: older, appPath: process.cwd() });
    check('an older install gets the library shapes it is missing', topUp.added > 100, `${topUp.added}`);
    const kept = older.items.find((item) => item.id === 'li_old_1');
    check('an existing item of the same name is left as the user had it', kept?.notes === 'kept as the user had it');
    const count = older.items.length;
    const victim = older.items.find((item) => item.id !== 'li_old_1')!;
    older.items = older.items.filter((item) => item !== victim);
    const again = await topUpStarterLibraries({ inventoryFile: olderFile, inventory: older, appPath: process.cwd() });
    check('the top-up runs once, so a deleted shape stays deleted', again.added === 0 && older.items.length === count - 1);
  }

  // Starter icons are shipped square, and older installs are squared on load.
  if (repoStarter) {
    const pack = JSON.parse(readFileSync(join(repoStarter, 'inventory.json'), 'utf8')) as {
      items: Array<{ name: string; tracedIcon: { paths: Array<{ points: number[]; closed: boolean }>; width: number; height: number } }>;
    };
    const tilted = pack.items.filter((item) => item.tracedIcon && straightenIcon(item.tracedIcon) !== item.tracedIcon);
    check('no starter icon is shipped at an angle', tilted.length === 0, tilted.map((i) => i.name).join(', '));
  }
  {
    const a = (30 * Math.PI) / 180;
    const rect = [-102.5, -116.2, 102.5, -116.2, 102.5, 116.2, -102.5, 116.2];
    const turned: number[] = [];
    for (let i = 0; i < rect.length; i += 2) {
      turned.push(
        Math.round((rect[i] * Math.cos(a) - rect[i + 1] * Math.sin(a)) * 10) / 10,
        Math.round((rect[i] * Math.sin(a) + rect[i + 1] * Math.cos(a)) * 10) / 10,
      );
    }
    const icon = { paths: [{ points: turned, closed: true }], width: 303.7, height: 293.7 };
    const base = { width: 303.7, height: 293.7, sizeSource: 'symbol', timesSeen: 1, legacyTimesSeen: 1, provenanceIds: [] };
    const { inventory, report } = migrateInventory({
      format: 'groundplan-inventory',
      version: 3,
      imports: [],
      items: [
        { ...base, id: 'a', name: 'Starter chair', mapReason: 'bundled starter catalog icon', tracedIcon: structuredClone(icon) },
        { ...base, id: 'b', name: 'My own trace', mapReason: 'traced from photo', tracedIcon: structuredClone(icon) },
      ],
    });
    const [starter, own] = inventory.items;
    check('an old tilted starter icon is squared on load', Math.round(starter.tracedIcon!.width) === 232 || Math.round(starter.tracedIcon!.width) === 205);
    check('its tilted footprint size is corrected too', (starter.width ?? 0) < 240);
    check('a user\'s own trace is left as drawn', own.tracedIcon!.width === 303.7 && own.width === 303.7);
    check('the migration reports the repair', report.straightenedIcons === 1 && report.changed);
  }

  rmSync(root, { recursive: true, force: true });
  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nall inventory seed checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
