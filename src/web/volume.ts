/**
 * The in-memory disk the browser build runs on, and the helpers the web shell
 * uses to move files in and out of it.
 */
import { dirname, posix } from 'path';
import { vol } from './shims/fs.js';

export const SHOW_DIR = '/show';
export const UPLOAD_DIR = '/uploads';
export const DOWNLOAD_DIR = '/home/Downloads';
export const USER_DATA_DIR = '/userData';

export function writeVolumeFile(path: string, bytes: Uint8Array | string): void {
  vol.mkdirSync(dirname(path), { recursive: true });
  vol.writeFileSync(path, bytes);
}

export function readVolumeFile(path: string): Uint8Array | null {
  try {
    const data = vol.readFileSync(path) as Uint8Array;
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  } catch {
    return null;
  }
}

export function volumeHas(path: string): boolean {
  return vol.existsSync(path);
}

/** Every file under `root`, depth first. */
export function listVolumeFiles(root: string): string[] {
  if (!vol.existsSync(root)) return [];
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of vol.readdirSync(dir) as string[]) {
      const full = posix.join(dir, name);
      if (vol.statSync(full).isDirectory()) walk(full);
      else out.push(full);
    }
  };
  walk(root);
  return out;
}

/** Strips anything that would make a file name escape its folder or confuse the editor. */
export function safeFileName(name: string, fallback = 'Untitled.rv4'): string {
  const base = posix.basename(String(name ?? '').replace(/\\/g, '/')).replace(/[\u0000-\u001f<>:"|?*]/g, '-').trim();
  return base && base !== '.' && base !== '..' ? base.slice(0, 180) : fallback;
}

/**
 * A plan plus the sidecars the editor keeps beside it (`Plan.rv4.groundplan.json`,
 * dimension links, schedule data). Backups (`.bak`) stay behind.
 */
export function planBundleFiles(planPath: string): Array<{ name: string; bytes: Uint8Array }> {
  const dir = dirname(planPath);
  const planName = posix.basename(planPath);
  const out: Array<{ name: string; bytes: Uint8Array }> = [];
  for (const full of listVolumeFiles(dir)) {
    if (dirname(full) !== dir) continue;
    const name = posix.basename(full);
    if (name !== planName && !name.startsWith(`${planName}.`)) continue;
    if (name.endsWith('.bak') || name.endsWith('.tmp')) continue;
    const bytes = readVolumeFile(full);
    if (bytes) out.push({ name, bytes });
  }
  // The plan itself first, so a reader that only wants one file finds it.
  out.sort((a, b) => (a.name === planName ? -1 : b.name === planName ? 1 : a.name.localeCompare(b.name)));
  return out;
}
