/// <reference types="vite/client" />
/**
 * Boots the browser build of Groundplan.
 *
 * The order matters, because the desktop code expects Electron's world to exist
 * before it runs:
 * 1. `process`, `Buffer` and `global` (the shim must be the first import).
 * 2. The saved settings and library come back from IndexedDB, and the starter
 *    equipment pack is placed where the desktop app keeps its resources.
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

const STARTER_PREFIX = '../../resources/starter-inventory/';
const starterAssets = import.meta.glob('../../resources/starter-inventory/**/*', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

async function placeStarterInventory(): Promise<void> {
  await Promise.all(
    Object.entries(starterAssets).map(async ([key, url]) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`could not load ${key}`);
      const relative = key.slice(STARTER_PREFIX.length);
      writeVolumeFile(
        `/app/resources/starter-inventory/${relative}`,
        new Uint8Array(await response.arrayBuffer()),
      );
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
    await placeStarterInventory();
  } catch (error) {
    console.warn('[groundplan-web] starter equipment pack unavailable:', error);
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
