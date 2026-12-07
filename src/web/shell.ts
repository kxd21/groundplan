/**
 * The browser build's stand-in for the operating system: it answers the
 * desktop code's dialogs, draws its menu, moves files between the person's
 * computer and the in-memory disk, and, when Groundplan is embedded in a host
 * page (NIM), passes plans to and from that page.
 *
 * Two modes:
 * - On its own (no `?host=` in the address), plans live in the browser. Saving
 *   keeps them in `/home/Documents/Groundplan`, which survives a reload, and
 *   File > Download plan hands a copy to the browser's downloads.
 * - Embedded (`?host=nim`), the host owns the plans. It sends a plan with an
 *   `open` message, and each save goes back to it as a `saved` message.
 */
import { posix } from 'path';
import {
  app,
  installWebShellHooks,
  sendToRenderer,
  type BrowserWindow,
  type OpenDialogOptions,
  type SaveDialogOptions,
} from './shims/electron.js';
import {
  GROUNDPLAN_HOST_PROTOCOL,
  isHostMessage,
  type EditorMessage,
  type HostMessage,
  type PlanFile,
} from './host-protocol.js';
import { scheduleUserDataSave } from './persist.js';
import {
  askFileName,
  downloadBytes,
  messageBox,
  notice,
  openPrintWindow,
  pickFiles,
  renderMenuBar,
  type MenuItem,
} from './ui.js';
import {
  DOWNLOAD_DIR,
  SHOW_DIR,
  UPLOAD_DIR,
  planBundleFiles,
  readVolumeFile,
  safeFileName,
  volumeHas,
  writeVolumeFile,
} from './volume.js';

export const PLAN_EXTENSIONS = ['.rv4', '.rs4', '.se4', '.ds4', '.rsd'];
/** Where plans saved in the browser go when Groundplan runs on its own. */
export const BROWSER_PLANS_DIR = '/home/Documents/Groundplan';

const isPlanPath = (path: string) => PLAN_EXTENSIONS.includes(posix.extname(path).toLowerCase());

export interface ShellOptions {
  /** The host page's name when embedded, e.g. `nim`; null when on its own. */
  host: string | null;
  version: string;
}

/** Requests that change the files on disk, so `/userData` may need saving. */
const QUIET_CHANNELS = new Set(['app:ping', 'window:title']);

export function startShell(options: ShellOptions): { onWindowLoaded: (cb: (win: BrowserWindow) => void) => void } {
  const embedded = options.host !== null;
  /** Files written through a save dialog that should reach the person's downloads. */
  const pendingDownloads = new Set<string>();
  /** The plan open in the editor, by its path on the in-memory disk. */
  let openPlan: string | null = null;
  let readOnly = false;
  let dirty = false;
  let windowLoadedCallback: ((win: BrowserWindow) => void) | null = null;
  let lastTemplate: MenuItem[] | null = null;

  function post(message: Omit<EditorMessage, 'source' | 'protocol'>): void {
    if (!embedded || window.parent === window) return;
    window.parent.postMessage(
      { ...message, source: 'groundplan', protocol: GROUNDPLAN_HOST_PROTOCOL },
      window.location.origin,
    );
  }

  /* ------------------------------------------------------------ dialogs */

  async function showOpenDialog(dialogOptions: OpenDialogOptions) {
    const files = await pickFiles(dialogOptions);
    if (!files) return { canceled: true, filePaths: [] };
    const folder = posix.join(UPLOAD_DIR, String(Date.now()));
    const paths: string[] = [];
    for (const file of files) {
      // A folder pick keeps its relative layout so the editor can walk it.
      const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const parts = relative.split('/').map((part) => safeFileName(part, 'file'));
      const path = posix.join(folder, ...parts);
      writeVolumeFile(path, new Uint8Array(await file.arrayBuffer()));
      paths.push(path);
    }
    const directory = dialogOptions.properties?.includes('openDirectory');
    if (directory) {
      const first = paths[0]?.slice(folder.length + 1).split('/')[0];
      return { canceled: false, filePaths: [first ? posix.join(folder, first) : folder] };
    }
    return { canceled: false, filePaths: paths };
  }

  async function showSaveDialog(dialogOptions: SaveDialogOptions) {
    const suggested = safeFileName(posix.basename(dialogOptions.defaultPath ?? ''), 'Untitled');
    const extension = dialogOptions.filters?.[0]?.extensions?.find((ext) => ext !== '*');
    const plan = extension ? PLAN_EXTENSIONS.includes(`.${extension}`) : isPlanPath(suggested);
    const hint = plan
      ? embedded
        ? 'The plan is saved to this show.'
        : 'Plans are kept in this browser. Use File > Download plan for a copy on your computer.'
      : 'The file goes to your browser’s downloads.';
    const picked = await askFileName(dialogOptions.title || 'Save', suggested, hint);
    if (!picked) return { canceled: true };
    let name = safeFileName(picked, suggested);
    if (extension && !name.toLowerCase().endsWith(`.${extension.toLowerCase()}`)) name = `${name}.${extension}`;
    if (plan) {
      const dir = embedded ? SHOW_DIR : BROWSER_PLANS_DIR;
      return { canceled: false, filePath: posix.join(dir, name) };
    }
    const path = posix.join(DOWNLOAD_DIR, name);
    pendingDownloads.add(path);
    return { canceled: false, filePath: path };
  }

  /* ------------------------------------------------------------ saving */

  function deliverPendingDownloads(): void {
    for (const path of [...pendingDownloads]) {
      const bytes = readVolumeFile(path);
      if (!bytes) continue;
      pendingDownloads.delete(path);
      downloadBytes(posix.basename(path), bytes);
    }
  }

  function downloadOpenPlan(): void {
    if (!openPlan || !volumeHas(openPlan)) {
      notice('Open or save a plan first, then download it.', 'error');
      return;
    }
    for (const file of planBundleFiles(openPlan)) downloadBytes(file.name, file.bytes);
  }

  function sendPlanToHost(planPath: string): void {
    if (readOnly) {
      notice('This plan is view only here, so the change was not saved to the show.', 'error');
      return;
    }
    const files: PlanFile[] = planBundleFiles(planPath).map((file) => ({
      name: file.name,
      bytes: file.bytes.slice().buffer,
    }));
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    notice('Saving to the show…');
    post({ type: 'saved', requestId, planName: posix.basename(planPath), files } as Omit<EditorMessage, 'source' | 'protocol'>);
  }

  function trackPlan(result: unknown): string | null {
    if (!result || typeof result !== 'object') return null;
    const record = result as { ok?: boolean; path?: unknown; doc?: { path?: unknown } };
    if (record.ok === false) return null;
    const path = typeof record.path === 'string' ? record.path : typeof record.doc?.path === 'string' ? record.doc.path : null;
    return path && isPlanPath(path) ? path : null;
  }

  async function handled(channel: string, _args: unknown[], result: unknown): Promise<void> {
    if (channel === 'file:save' || channel === 'file:new') {
      const path = trackPlan(result);
      if (path) {
        openPlan = path;
        if (embedded && path.startsWith(`${SHOW_DIR}/`)) sendPlanToHost(path);
        else if (channel === 'file:save') notice(`Saved ${posix.basename(path)} in this browser.`);
      }
    } else {
      const path = trackPlan(result);
      if (path && path !== openPlan) {
        openPlan = path;
        post({ type: 'opened', planName: posix.basename(path) } as Omit<EditorMessage, 'source' | 'protocol'>);
      }
    }
    deliverPendingDownloads();
    if (!QUIET_CHANNELS.has(channel)) scheduleUserDataSave();
  }

  /* ------------------------------------------------------------ menu */

  function shellMenus(): MenuItem[] {
    if (embedded) return [];
    return [
      {
        label: 'Browser',
        submenu: [
          { label: 'Download plan', click: () => downloadOpenPlan() },
          {
            label: 'About the browser version',
            click: () =>
              void messageBox({
                title: 'Groundplan in the browser',
                message: `Groundplan ${options.version}`,
                detail:
                  'This is the same editor as the desktop app. Plans you save stay in this browser until you clear its data, so download a copy of anything you want to keep. Printing opens your browser’s print window, where “Save as PDF” makes a PDF.',
              }),
          },
        ],
      },
    ];
  }

  /* ------------------------------------------------------------ host */

  function openFromHost(message: Extract<HostMessage, { type: 'open' }>): void {
    readOnly = Boolean(message.readOnly);
    const planName = safeFileName(message.planName);
    if (!isPlanPath(planName)) {
      notice('That file is not a plan Groundplan can open.', 'error');
      return;
    }
    const folder = SHOW_DIR;
    for (const file of message.files) {
      const name = safeFileName(file.name, '');
      // Only the plan and its own sidecars belong beside it.
      if (!name || (name !== planName && !name.startsWith(`${planName}.`))) continue;
      writeVolumeFile(posix.join(folder, name), new Uint8Array(file.bytes));
    }
    const planPath = posix.join(folder, planName);
    if (!volumeHas(planPath)) {
      notice('The show sent no plan file.', 'error');
      return;
    }
    app.emit('open-file', { preventDefault() {} }, planPath);
  }

  function onHostMessage(event: MessageEvent): void {
    if (!embedded || event.source !== window.parent || event.origin !== window.location.origin) return;
    if (!isHostMessage(event.data) || event.data.protocol !== GROUNDPLAN_HOST_PROTOCOL) return;
    const message = event.data;
    switch (message.type) {
      case 'open':
        openFromHost(message);
        break;
      case 'new':
        readOnly = Boolean(message.readOnly);
        sendToRenderer('menu:new');
        break;
      case 'save-result':
        if (message.ok) notice('Saved to the show.');
        else notice(message.message || 'The show did not accept that save. Try again.', 'error');
        break;
    }
  }
  window.addEventListener('message', onHostMessage);

  /* ------------------------------------------------------------ hooks */

  installWebShellHooks({
    showOpenDialog,
    showSaveDialog,
    showMessageBox: (box) => messageBox(box),
    showErrorBox: (title, content) => void messageBox({ type: 'error', title, message: content }),
    setApplicationMenu: (template) => {
      lastTemplate = template as MenuItem[] | null;
      renderMenuBar(lastTemplate, shellMenus());
    },
    windowLoaded: (win) => windowLoadedCallback?.(win),
    printHtml: (html) => openPrintWindow(html),
    titleChanged: (title) => {
      document.title = title;
    },
    documentEdited: (edited) => {
      dirty = edited;
      post({ type: 'dirty', dirty: edited } as Omit<EditorMessage, 'source' | 'protocol'>);
    },
    openExternal: (url) => {
      try {
        const protocol = new URL(url).protocol;
        if (protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:') {
          window.open(url, '_blank', 'noopener,noreferrer');
        }
      } catch {
        // Malformed links stay closed, as in the desktop app.
      }
    },
    handled,
  });

  window.addEventListener('beforeunload', (event) => {
    if (!embedded && dirty) event.preventDefault();
  });

  return {
    onWindowLoaded(cb) {
      windowLoadedCallback = cb;
    },
  };
}

/** Tells the host the editor is listening. */
export function announceReady(host: string | null, version: string): void {
  if (!host || window.parent === window) return;
  window.parent.postMessage(
    { source: 'groundplan', protocol: GROUNDPLAN_HOST_PROTOCOL, type: 'ready', version },
    window.location.origin,
  );
}
