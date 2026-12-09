/**
 * The app's name, and the bits of the old one that must keep working.
 *
 * VenueDraft was called Groundplan until 1.4. Installed copies update in place,
 * so their data folder, their Documents folder and the app bundle on a Mac
 * still carry the old name. Nothing here moves data: a folder that already
 * exists under the old name keeps being used, so going back a version (or
 * running an older copy beside this one) still finds everything.
 *
 * No Electron imports, so the tests can use this.
 */

import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const APP_NAME = 'VenueDraft';
export const LEGACY_APP_NAME = 'Groundplan';

/**
 * The data folder for an installed copy: `<appData>/VenueDraft`, unless only
 * the 1.3.x `<appData>/Groundplan` folder exists, in which case that one.
 */
export function resolveUserDataDir(appData: string, exists: (path: string) => boolean = existsSync): string {
  const current = join(appData, APP_NAME);
  const legacy = join(appData, LEGACY_APP_NAME);
  if (!exists(current) && exists(legacy)) return legacy;
  return current;
}

/**
 * Where new plans are saved without a dialog: Documents/VenueDraft. Plans
 * already in the old Documents/Groundplan folder stay there and keep opening
 * from Recent; nothing is moved.
 */
export function resolvePlansFolder(documents: string): string {
  return join(documents, APP_NAME);
}

/**
 * The bundle a copy updated from 1.3.x should be renamed to on macOS.
 *
 * The 1.3.x updater swaps the new app into the old bundle's place, so the
 * first VenueDraft launch after the update runs from `Groundplan.app`. Returns
 * the sibling `VenueDraft.app` path, or null when there is nothing to do (the
 * bundle already has the new name, or a VenueDraft.app is already there).
 */
export function legacyBundleRenameTarget(
  bundlePath: string,
  exists: (path: string) => boolean = existsSync,
): string | null {
  if (basename(bundlePath) !== `${LEGACY_APP_NAME}.app`) return null;
  const target = join(dirname(bundlePath), `${APP_NAME}.app`);
  return exists(target) ? null : target;
}

/** VenueDraft's own plan file. Inside it is the same RV4 document Room Viewer writes. */
export const VD_EXTENSION = '.vd';
/** Saved plan names start with this, e.g. "VD.Marriott Ballroom" (file VD.Marriott Ballroom.vd). */
export const VD_NAME_PREFIX = 'VD.';

const PLAN_EXTENSION_PATTERN = /\.(vd|rv4|rs4|se4|ds4|rsd)$/i;

/** A plan's name without its file extension or the VD. prefix. */
export function planBaseName(fileName: string): string {
  let base = basename(fileName).replace(PLAN_EXTENSION_PATTERN, '');
  while (base.slice(0, VD_NAME_PREFIX.length).toUpperCase() === VD_NAME_PREFIX) {
    base = base.slice(VD_NAME_PREFIX.length);
  }
  return base.trim();
}

/** "Marriott Ballroom" (or "Marriott Ballroom.rv4") → "VD.Marriott Ballroom.vd". */
export function vdFileName(name: string): string {
  return `${VD_NAME_PREFIX}${planBaseName(name) || 'Untitled plan'}${VD_EXTENSION}`;
}
