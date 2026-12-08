/**
 * A miniature camera must draw as itself, not as a camera operator.
 *
 *   npx tsx tools/mini-camera-test.ts
 *
 * Prince placed a "Marshall Mini HD Camera" and got Room Viewer's full-size
 * "Video Camera" (operator, tripod, the word TECH). The fix gives mini cameras
 * their own outline at the data-sheet size and stops the symbol matcher from
 * borrowing the big camera for them.
 */
import { isMiniCamera, miniCameraIcon, fixMiniCameras } from '../src/inventory/mini-camera.js';
import { chooseSymbol } from '../src/inventory/match.js';
import { emptyInventory } from '../src/inventory/model.js';
import type { InventoryItem } from '../src/inventory/model.js';

let pass = 0;
let fail = 0;
const ok = (name: string, cond: boolean, detail = '') => {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
};

for (const name of ['Marshall Mini HD Camera', 'Marshall CV503', 'Mini Camera on Tripod', 'POV camera', 'Lipstick cam']) {
  ok(`${name} is a mini camera`, isMiniCamera(name));
}
for (const name of ['Video Camera', 'Camera', 'Camera Platform', 'Mini fridge', 'PTZ Camera']) {
  ok(`${name} is not a mini camera`, !isMiniCamera(name));
}

const body = miniCameraIcon('Marshall Mini HD Camera');
// CV503: 44 mm wide (1.73 in = 17.3 units). The lens and connector guards add
// depth, so the width is the exact data-sheet figure.
ok('body width matches the CV503 data sheet', Math.abs(body.width - 17.32) < 0.05, String(body.width));
ok('drawn as more than a box', body.paths.length >= 5, String(body.paths.length));
const tripod = miniCameraIcon('Mini Camera on Tripod');
ok('tripod spread is 36 in', tripod.width === 360 && tripod.height === 360);

const inventory = emptyInventory();
const videoCamera = {
  id: 'vc', name: 'Video Camera', category: 'camera', width: 259, height: 321, sizeSource: 'symbol',
  timesSeen: 3, legacyTimesSeen: 0, provenanceIds: [], peakQuantity: 0,
  symbolName: 'Video Camera', symbolPath: '/lib/AV.add', mappedBy: 'user',
} as unknown as InventoryItem;
const marshall = {
  id: 'm', name: 'Marshall Mini HD Camera', category: 'camera', width: 259, height: 321, sizeSource: 'symbol',
  timesSeen: 0, legacyTimesSeen: 0, provenanceIds: [], peakQuantity: 0,
  symbolName: 'Video Camera', symbolPath: '/lib/AV.add', mappedBy: 'auto', mapReason: 'camera',
} as unknown as InventoryItem;
const handPicked = {
  id: 'h', name: 'Mini camera rig', category: 'camera', width: 100, height: 100, sizeSource: 'user',
  timesSeen: 0, legacyTimesSeen: 0, provenanceIds: [], peakQuantity: 0,
  symbolName: 'Custom', symbolPath: '/lib/mine.rv4', mappedBy: 'user',
} as unknown as InventoryItem;
inventory.items.push(videoCamera, marshall, handPicked);

ok('matcher no longer borrows the big camera', chooseSymbol(inventory, 'Marshall Mini HD Camera') === null);
ok('a real video camera still maps', chooseSymbol(inventory, 'Sony video camera')?.symbolName === 'Video Camera');

const changed = fixMiniCameras(inventory);
ok('one item fixed', changed === 1, String(changed));
ok('auto symbol removed', !marshall.symbolPath && !marshall.symbolName);
ok('real outline given', (marshall.tracedIcon?.paths.length ?? 0) >= 5);
ok('borrowed size replaced', Math.abs((marshall.width ?? 0) - 17.32) < 0.05, String(marshall.width));
ok('hand-picked symbol left alone', handPicked.symbolPath === '/lib/mine.rv4' && !handPicked.tracedIcon);
ok('second run changes nothing', fixMiniCameras(inventory) === 0);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
