/** `node:fs/promises` for the browser build, backed by the same in-memory volume. */
import { promises } from './fs.js';

export const {
  readFile,
  writeFile,
  readdir,
  stat,
  lstat,
  mkdir,
  unlink,
  rename,
  rm,
  copyFile,
  open,
  access,
  realpath,
  appendFile,
  rmdir,
  utimes,
} = promises;

export default promises;
