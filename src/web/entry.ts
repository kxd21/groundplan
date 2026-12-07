/// <reference types="vite/client" />
/**
 * Boots the browser build of Groundplan.
 *
 * The order matters, because the desktop code expects Electron's world to exist
 * before it runs:
 * 1. `process`, `Buffer` and `global` (the shim must be the first import).
 * 2. The saved settings and library come back from IndexedDB, and the starter
 *    equipment pack and layout kits are placed where the desktop app keeps its
 *    resources.
 * 3. The web shell installs the dialogs, menu and host bridge.
 * 4. The desktop main process and preload run unchanged.
 * 5. When the main process opens its window, the desktop renderer mounts.
 */
import './shims/process.js';
import { signalAppReady } from './shims/electron.js';
import { restoreUserData, setPersistedRoots } from './persist.js';
import { BROWSER_PLANS_DIR, announceReady, startShell } from './shell.js';
import { installShortcutListener, notice } from './ui.js';
import { USER_DATA_DIR, writeVolumeFile } from './volume.js';
import './web.css';

declare const __GROUNDPLAN_VERSION__: string;

/**
 * The files electron-builder copies into the desktop app's resources folder
 * (`extraResources` in electron-builder.yml), placed at the same paths here:
 * the starter equipment pack and the bundled layout kits that New plan's
 * "Suggested layout" applies.
 */
const STARTER_PREFIX = '../../resources/starter-inventory/';
const starterAssets = import.meta.glob('../../resources/starter-inventory/**/*', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const KITS_PREFIX = '../../tools/fixtures/';
const kitAssets = import.meta.glob('../../tools/fixtures/*-layout-recipe.json', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

async function placeResources(assets: Record<string, string>, prefix: string, target: string): Promise<void> {
  await Promise.all(
    Object.entries(assets).map(async ([key, url]) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`could not load ${key}`);
      writeVolumeFile(`${target}/${key.slice(prefix.length)}`, new Uint8Array(await response.arrayBuffer()));
    }),
  );
}

async function boot(): Promise<void> {
  const host = new URLSearchParams(window.location.search).get('host');
  const version = __GROUNDPLAN_VERSION__;
  document.documentElement.dataset.host = host ?? 'none';

  setPersistedRoots(host ? [USER_DATA_DIR] : [USER_DATA_DIR, BROWSER_PLANS_DIR]);
  await restoreUserData();
  try {
    await placeResources(starterAssets, STARTER_PREFIX, '/app/resources/starter-inventory');
  } catch (error) {
    console.warn('[groundplan-web] starter equipment pack unavailable:', error);
  }
  try {
    await placeResources(kitAssets, KITS_PREFIX, '/app/resources/fixtures');
  } catch (error) {
    console.warn('[groundplan-web] layout kits unavailable:', error);
  }

  const shell = startShell({ host, version });
  installShortcutListener();
  shell.onWindowLoaded((win) => {
    void import('../renderer/src/main.js')
      .then(() => {
        win.markLoaded();
        announceReady(host, version);
      })
      .catch((error) => {
        console.error(error);
        notice(`Groundplan could not start: ${String(error)}`, 'error');
      });
  });

  await import('../preload/index.js');
  await import('../main/index.js');
  signalAppReady();
}

void boot().catch((error) => {
  console.error(error);
  notice(`Groundplan could not start: ${String(error)}`, 'error');
});
