/**
 * External drives: which drive a path is on, and "unplugged" vs "deleted".
 *
 *   npx tsx tools/volumes-test.ts
 */

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { unavailableReason, volumeOf, volumeOnline, watchVolumes } from '../src/main/volumes.js';

// --- which drive ------------------------------------------------------------
assert.deepEqual(volumeOf('/Volumes/SanDisk/Shows/Gala.rv4', 'darwin'), { root: '/Volumes/SanDisk', name: 'SanDisk' });
assert.deepEqual(volumeOf('/Volumes/My Passport/a.rv4', 'darwin'), { root: '/Volumes/My Passport', name: 'My Passport' });
assert.equal(volumeOf('/Users/prince/Documents/a.rv4', 'darwin'), null);
assert.deepEqual(volumeOf('E:\\Shows\\Gala.rv4', 'win32'), { root: 'E:\\', name: 'E:' });
assert.deepEqual(volumeOf('e:/Shows/Gala.rv4', 'win32'), { root: 'E:\\', name: 'E:' });
assert.equal(volumeOf('C:\\Users\\prince\\a.rv4', 'win32'), null, 'system drive is never "unplugged"');
assert.deepEqual(volumeOf('\\\\nas\\shows\\Gala.rv4', 'win32'), { root: '\\\\nas\\shows\\', name: 'shows' });
assert.deepEqual(volumeOf('/media/prince/USB/a.rv4', 'linux'), { root: '/media/prince/USB', name: 'USB' });
assert.deepEqual(volumeOf('/run/media/prince/USB/a.rv4', 'linux'), { root: '/run/media/prince/USB', name: 'USB' });
assert.equal(volumeOf('/home/prince/a.rv4', 'linux'), null);
console.log('ok  volumeOf: macOS, Windows, UNC and Linux mount points');

// --- unplugged vs deleted ----------------------------------------------------
const enoent = Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
const eperm = Object.assign(new Error('EPERM'), { code: 'EPERM' });
const unplugged =
  process.platform === 'darwin'
    ? '/Volumes/Groundplan-test-not-plugged-in/Gala.rv4'
    : process.platform === 'win32'
      ? '\\\\groundplan-test-nowhere\\share\\Gala.rv4'
      : '/mnt/groundplan-test-not-plugged-in/Gala.rv4';
assert.equal(volumeOnline(unplugged), false);
assert.equal(unavailableReason(unplugged, enoent), 'offline', 'a show on an unplugged drive is not deleted');

const home = mkdtempSync(join(tmpdir(), 'gp-volumes-'));
try {
  const gone = join(home, 'deleted.rv4');
  assert.equal(volumeOnline(gone), true);
  assert.equal(unavailableReason(gone, enoent), 'missing');
  assert.equal(unavailableReason(gone, eperm), 'blocked');
} finally {
  rmSync(home, { recursive: true, force: true });
}
console.log('ok  unavailableReason: offline, missing and blocked');

// --- watcher starts and stops cleanly ----------------------------------------
const stop = watchVolumes(() => undefined, 50);
setTimeout(() => {
  stop();
  console.log('ok  watchVolumes starts and stops');
}, 120);
