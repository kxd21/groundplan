/**
 * `node:fs` for the browser build: an in-memory volume.
 *
 * Every path the desktop code reads or writes lands here. The web shell fills
 * it with the bundled starter files and the plan being edited, and keeps
 * `/userData` (settings, equipment library, recents) in IndexedDB between visits.
 */
import { fs as memfs, vol } from 'memfs';

export { vol };
export const fs = memfs as unknown as typeof import('node:fs');

export const {
  existsSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  mkdirSync,
  readdirSync,
  statSync,
  lstatSync,
  unlinkSync,
  renameSync,
  rmSync,
  openSync,
  closeSync,
  readSync,
  writeSync,
  fsyncSync,
  appendFileSync,
  realpathSync,
  accessSync,
  createReadStream,
  createWriteStream,
  watch,
  constants,
} = memfs as unknown as typeof import('node:fs');

export const promises = memfs.promises as unknown as typeof import('node:fs/promises');
export default fs;
