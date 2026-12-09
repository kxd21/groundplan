/**
 * External drives: USB sticks, SanDisk SSDs, card readers, network shares.
 *
 * Show files often live on a drive that is not always plugged in. VenueDraft
 * used to treat "I can't stat that file" as "that file is gone", so a recent
 * plan on an unplugged drive fell out of Recents for good, and "Clean up
 * missing" in Plan folders removed it. Nothing told the user the drive was the
 * problem, and nothing changed when the drive came back.
 *
 * This module answers three questions without touching the plan code:
 *   - which drive a path lives on (`volumeOf`),
 *   - why a path can't be read right now (`unavailableReason`), and
 *   - when drives come and go (`watchVolumes`), so lists refresh by themselves.
 */

import { existsSync, readdirSync, watch, type FSWatcher } from 'node:fs';
import { posix, win32 } from 'node:path';

/** Why a remembered file can't be opened right now. */
export type Unavailable =
  /** Its drive is not connected (or a network share is not mounted). */
  | 'offline'
  /** The OS refused access, e.g. macOS removable-volume privacy. */
  | 'blocked'
  /** The drive is here but the file is not: moved, renamed or deleted. */
  | 'missing';

export interface VolumeInfo {
  /** Mount point: `/Volumes/SanDisk`, `E:\`, `\\server\share`, `/media/me/USB`. */
  root: string;
  /** Short name for the UI: `SanDisk`, `E:`, `share`. */
  name: string;
}

/**
 * The external drive a path is on, or null for the startup disk.
 *
 * `platform` is a parameter so the rules for every OS can be tested anywhere.
 */
export function volumeOf(path: string, platform: NodeJS.Platform = process.platform): VolumeInfo | null {
  if (!path) return null;
  if (platform === 'win32') {
    const p = win32.normalize(path);
    const unc = /^\\\\([^\\]+)\\([^\\]+)/.exec(p);
    if (unc) return { root: `\\\\${unc[1]}\\${unc[2]}\\`, name: unc[2]! };
    const drive = /^([a-zA-Z]):/.exec(p);
    if (!drive) return null;
    const letter = drive[1]!.toUpperCase();
    // The system drive is never "unplugged"; treating it as one would hide
    // real deletions behind a "not connected" label.
    const systemDrive = (process.env.SystemDrive || 'C:').slice(0, 1).toUpperCase();
    if (letter === systemDrive) return null;
    return { root: `${letter}:\\`, name: `${letter}:` };
  }
  const p = posix.normalize(path);
  if (platform === 'darwin') {
    const m = /^\/Volumes\/([^/]+)/.exec(p);
    return m ? { root: `/Volumes/${m[1]}`, name: m[1]! } : null;
  }
  // Linux and friends: the usual automount places.
  const m =
    /^(\/run\/media\/[^/]+\/([^/]+))/.exec(p) ??
    /^(\/media\/[^/]+\/([^/]+))/.exec(p) ??
    /^(\/mnt\/([^/]+))/.exec(p);
  return m ? { root: m[1]!, name: m[2]! } : null;
}

/** True when the path's drive is plugged in (always true on the startup disk). */
export function volumeOnline(path: string): boolean {
  const volume = volumeOf(path);
  return !volume || existsSync(volume.root);
}

/**
 * Classifies a failed read of `path`.
 *
 * The order matters: an unplugged drive also produces ENOENT, so the drive
 * check comes first and only a missing file on a connected drive counts as
 * really gone.
 */
export function unavailableReason(path: string, error: unknown): Unavailable {
  if (!volumeOnline(path)) return 'offline';
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'EPERM' || code === 'EACCES') return 'blocked';
  // A drive that is mid-eject, or a share that dropped, answers with these.
  if (code === 'EIO' || code === 'ENXIO' || code === 'ENODEV' || code === 'EHOSTDOWN' || code === 'ETIMEDOUT') {
    return 'offline';
  }
  return 'missing';
}

/** Short, plain-language text for the UI. */
export function unavailableMessage(path: string, reason: Unavailable): string {
  const name = volumeOf(path)?.name;
  switch (reason) {
    case 'offline':
      return name ? `Connect ${name} to open this plan` : 'Its drive is not connected';
    case 'blocked':
      return process.platform === 'darwin'
        ? `macOS is blocking VenueDraft from ${name ?? 'this location'}. Allow it in System Settings > Privacy & Security > Files & Folders.`
        : `VenueDraft is not allowed to read ${name ?? 'this location'}.`;
    default:
      return 'Original file missing';
  }
}

/** The drives present now, as one comparable string. */
function volumeSignature(): string {
  try {
    if (process.platform === 'darwin') return readdirSync('/Volumes').sort().join('\n');
    if (process.platform === 'win32') {
      let present = '';
      // C: is the system drive; A:/B: are floppies and can stall on old PCs.
      for (let code = 68; code <= 90; code++) {
        const letter = String.fromCharCode(code);
        if (existsSync(`${letter}:\\`)) present += letter;
      }
      return present;
    }
    const user = process.env.USER ?? '';
    const lists = [`/media/${user}`, `/run/media/${user}`, '/media', '/mnt'].map((dir) => {
      try {
        return readdirSync(dir).sort().join(',');
      } catch {
        return '';
      }
    });
    return lists.join('\n');
  } catch {
    return '';
  }
}

/**
 * Calls `onChange` whenever a drive is plugged in or ejected.
 *
 * macOS gets an immediate signal from watching /Volumes; every OS also polls
 * every few seconds, because Windows has no cheap drive-arrival event in Node
 * and a watch on /Volumes can miss a network share. Returns a stop function.
 */
export function watchVolumes(onChange: () => void, intervalMs = 3000): () => void {
  let last = volumeSignature();
  let pending: ReturnType<typeof setTimeout> | null = null;
  const check = () => {
    const next = volumeSignature();
    if (next === last) return;
    last = next;
    onChange();
  };
  // A mount lands in /Volumes a beat before its files are readable.
  const soon = () => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => {
      pending = null;
      check();
    }, 400);
  };
  const timer = setInterval(check, intervalMs);
  timer.unref?.();
  let watcher: FSWatcher | null = null;
  if (process.platform === 'darwin') {
    try {
      watcher = watch('/Volumes', soon);
      watcher.on('error', () => undefined);
    } catch {
      watcher = null;
    }
  }
  return () => {
    clearInterval(timer);
    if (pending) clearTimeout(pending);
    watcher?.close();
  };
}
