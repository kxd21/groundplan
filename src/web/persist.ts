/**
 * Keeps `/userData` (settings, the equipment library, recents, recovery copies)
 * and, when the editor runs on its own, `/home/Documents` (plans saved in the
 * browser) in IndexedDB so the browser build remembers them between visits, the
 * way the desktop app keeps them on disk.
 */
import { listVolumeFiles, readVolumeFile, writeVolumeFile } from './volume.js';

let roots: string[] = [];
/** Which folders survive a reload. Call before `restoreUserData`. */
export function setPersistedRoots(next: string[]): void {
  roots = next;
}
const persisted = (path: string) => roots.some((root) => path.startsWith(`${root}/`));

const DB_NAME = 'groundplan-web';
const STORE = 'files';

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

export async function restoreUserData(): Promise<number> {
  const db = await openDb();
  if (!db) return 0;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readonly');
    const store = tx.objectStore(STORE);
    const keysRequest = store.getAllKeys();
    const valuesRequest = store.getAll();
    tx.oncomplete = () => {
      const keys = keysRequest.result as string[];
      const values = valuesRequest.result as Uint8Array[];
      let restored = 0;
      keys.forEach((key, i) => {
        if (typeof key === 'string' && persisted(key) && values[i]) {
          writeVolumeFile(key, new Uint8Array(values[i]));
          restored += 1;
        }
      });
      db.close();
      resolve(restored);
    };
    tx.onerror = () => {
      db.close();
      resolve(0);
    };
  });
}

let timer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<void> = Promise.resolve();

async function saveNow(): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const files = roots.flatMap((root) => listVolumeFiles(root));
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    store.clear();
    for (const path of files) {
      const bytes = readVolumeFile(path);
      if (bytes) store.put(bytes.slice(), path);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
  db.close();
}

/** Saves soon; repeated calls within a second collapse into one write. */
export function scheduleUserDataSave(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    saving = saving.then(saveNow, saveNow);
  }, 1000);
}

export function flushUserDataSave(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
    saving = saving.then(saveNow, saveNow);
  }
  return saving;
}
