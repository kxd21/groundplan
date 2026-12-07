/**
 * `electron` for the browser build.
 *
 * The desktop app is split into a main process (files, parsing, editing) and a
 * renderer (the UI) that talk over IPC. In the browser both halves run in one
 * page, so this module plays both ends: `ipcMain.handle` stores each handler and
 * `ipcRenderer.invoke` calls it directly. Windows, dialogs and menus are handed
 * to the web shell (`src/web/shell.ts`), which draws them with the DOM.
 *
 * Nothing in `src/main`, `src/preload` or `src/renderer` changes for the web:
 * the same code that ships in the desktop app runs here.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Listener = (...args: any[]) => unknown;

class Emitter {
  private listeners = new Map<string, Listener[]>();
  on(event: string, fn: Listener): this {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), fn]);
    return this;
  }
  once(event: string, fn: Listener): this {
    const wrapped: Listener = (...args) => {
      this.removeListener(event, wrapped);
      return fn(...args);
    };
    return this.on(event, wrapped);
  }
  removeListener(event: string, fn: Listener): this {
    this.listeners.set(
      event,
      (this.listeners.get(event) ?? []).filter((candidate) => candidate !== fn),
    );
    return this;
  }
  off(event: string, fn: Listener): this {
    return this.removeListener(event, fn);
  }
  removeAllListeners(event?: string): this {
    if (event) this.listeners.delete(event);
    else this.listeners.clear();
    return this;
  }
  emit(event: string, ...args: any[]): boolean {
    const list = this.listeners.get(event) ?? [];
    for (const fn of [...list]) fn(...args);
    return list.length > 0;
  }
  listenerCount(event: string): number {
    return (this.listeners.get(event) ?? []).length;
  }
}

/* ------------------------------------------------------------------ shell hooks */

export interface OpenDialogOptions {
  title?: string;
  defaultPath?: string;
  properties?: string[];
  filters?: Array<{ name: string; extensions: string[] }>;
}
export interface SaveDialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}
export interface MessageBoxOptions {
  type?: string;
  title?: string;
  message: string;
  detail?: string;
  buttons?: string[];
  defaultId?: number;
  cancelId?: number;
  checkboxLabel?: string;
  checkboxChecked?: boolean;
}

/** What the web shell supplies so the desktop code can open dialogs and menus. */
export interface WebShellHooks {
  showOpenDialog(options: OpenDialogOptions): Promise<{ canceled: boolean; filePaths: string[] }>;
  showSaveDialog(options: SaveDialogOptions): Promise<{ canceled: boolean; filePath?: string }>;
  showMessageBox(options: MessageBoxOptions): Promise<{ response: number; checkboxChecked: boolean }>;
  showErrorBox(title: string, content: string): void;
  setApplicationMenu(template: any[] | null): void;
  windowLoaded(win: BrowserWindow): void;
  printHtml(html: string): void;
  titleChanged(title: string): void;
  documentEdited(edited: boolean): void;
  openExternal(url: string): void;
  /** Called after every handled request, with its channel, arguments and result. */
  handled(channel: string, args: unknown[], result: unknown): void | Promise<void>;
}

let hooks: WebShellHooks | null = null;
export function installWebShellHooks(next: WebShellHooks): void {
  hooks = next;
}
function shellHooks(): WebShellHooks {
  if (!hooks) throw new Error('the Groundplan web shell has not started');
  return hooks;
}

/* ------------------------------------------------------------------------ app */

let markReady: () => void = () => undefined;
const ready = new Promise<void>((resolve) => {
  markReady = resolve;
});
let isReady = false;

/** Lets `app.whenReady()` resolve once the web shell has filled the volume. */
export function signalAppReady(): void {
  isReady = true;
  markReady();
}

const PATHS: Record<string, string> = {
  home: '/home',
  appData: '/userData',
  userData: '/userData',
  sessionData: '/userData',
  temp: '/tmp',
  desktop: '/home/Desktop',
  documents: '/home/Documents',
  downloads: '/home/Downloads',
  exe: '/app/Groundplan',
  module: '/app/Groundplan',
  logs: '/userData/logs',
  crashDumps: '/userData/crash',
};

declare const __GROUNDPLAN_VERSION__: string;

class App extends Emitter {
  readonly isPackaged = true;
  name = 'Groundplan';
  whenReady(): Promise<void> {
    return ready;
  }
  isReady(): boolean {
    return isReady;
  }
  getPath(name: string): string {
    return PATHS[name] ?? `/home/${name}`;
  }
  setPath(name: string, value: string): void {
    PATHS[name] = value;
  }
  getAppPath(): string {
    return '/app';
  }
  getVersion(): string {
    return typeof __GROUNDPLAN_VERSION__ === 'string' ? __GROUNDPLAN_VERSION__ : '0.0.0';
  }
  getName(): string {
    return this.name;
  }
  setName(name: string): void {
    this.name = name;
  }
  setAppUserModelId(): void {}
  requestSingleInstanceLock(): boolean {
    return true;
  }
  addRecentDocument(): void {}
  clearRecentDocuments(): void {}
  quit(): void {}
  exit(): void {}
  relaunch(): void {}
  focus(): void {}
}

export const app = new App();

/* ---------------------------------------------------------------------- ipc */

type Handler = (event: any, ...args: any[]) => unknown;
const handlers = new Map<string, Handler>();
const mainListeners = new Emitter();
const rendererListeners = new Emitter();

class WebContents extends Emitter {
  readonly id: number;
  private destroyed = false;
  constructor(id: number, private readonly owner: BrowserWindow) {
    super();
    this.id = id;
  }
  send(channel: string, ...args: any[]): void {
    if (this.destroyed || !this.owner.isMain) return;
    // Electron delivers asynchronously; keep that so ordering assumptions hold.
    setTimeout(() => rendererListeners.emit(channel, { sender: ipcRenderer }, ...args), 0);
  }
  isDestroyed(): boolean {
    return this.destroyed;
  }
  destroy(): void {
    this.destroyed = true;
  }
  setWindowOpenHandler(): void {}
  openDevTools(): void {}
  getURL(): string {
    return this.owner.url;
  }
  async printToPDF(): Promise<Uint8Array> {
    shellHooks().printHtml(this.owner.html ?? '');
    throw new Error(
      'The sheet opened in your browser\'s print window. Choose "Save as PDF" there to keep a copy.',
    );
  }
}

let nextWindowId = 1;
const windows: BrowserWindow[] = [];

export class BrowserWindow extends Emitter {
  static getAllWindows(): BrowserWindow[] {
    return windows.filter((win) => !win.isDestroyed());
  }
  static getFocusedWindow(): BrowserWindow | null {
    return BrowserWindow.getAllWindows().find((win) => win.isMain) ?? null;
  }

  readonly id = nextWindowId++;
  readonly webContents: WebContents;
  /** The first window opened is the app window; later ones are offscreen helpers. */
  readonly isMain: boolean;
  url = '';
  html: string | null = null;
  private destroyed = false;

  constructor(options: { webPreferences?: { offscreen?: boolean } } = {}) {
    super();
    this.isMain = !options.webPreferences?.offscreen && !windows.some((win) => win.isMain && !win.isDestroyed());
    this.webContents = new WebContents(this.id, this);
    windows.push(this);
  }
  async loadFile(path: string): Promise<void> {
    this.url = `file://${path}`;
    if (this.isMain) shellHooks().windowLoaded(this);
  }
  async loadURL(url: string): Promise<void> {
    this.url = url;
    if (url.startsWith('data:text/html')) {
      this.html = decodeURIComponent(url.slice(url.indexOf(',') + 1));
      return;
    }
    if (this.isMain) shellHooks().windowLoaded(this);
  }
  /** The web shell calls this once the UI is on screen. */
  markLoaded(): void {
    this.webContents.emit('did-finish-load');
    this.emit('ready-to-show');
  }
  show(): void {}
  hide(): void {}
  focus(): void {}
  restore(): void {}
  isMinimized(): boolean {
    return false;
  }
  isVisible(): boolean {
    return true;
  }
  isDestroyed(): boolean {
    return this.destroyed;
  }
  setTitle(title: string): void {
    if (this.isMain) shellHooks().titleChanged(title);
  }
  setDocumentEdited(edited: boolean): void {
    if (this.isMain) shellHooks().documentEdited(edited);
  }
  setRepresentedFilename(): void {}
  setProgressBar(): void {}
  close(): void {
    let prevented = false;
    this.emit('close', { preventDefault: () => (prevented = true) });
    if (!prevented) this.destroy();
  }
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.webContents.destroy();
    this.emit('closed');
  }
}

/** The app window's sender, or a placeholder before it exists. */
function currentSender(): WebContents | null {
  return BrowserWindow.getAllWindows().find((win) => win.isMain)?.webContents ?? null;
}

export const ipcMain = {
  handle(channel: string, handler: Handler): void {
    handlers.set(channel, handler);
  },
  removeHandler(channel: string): void {
    handlers.delete(channel);
  },
  on(channel: string, fn: Listener) {
    mainListeners.on(channel, fn);
    return ipcMain;
  },
  once(channel: string, fn: Listener) {
    mainListeners.once(channel, fn);
    return ipcMain;
  },
  removeListener(channel: string, fn: Listener) {
    mainListeners.removeListener(channel, fn);
    return ipcMain;
  },
  off(channel: string, fn: Listener) {
    mainListeners.removeListener(channel, fn);
    return ipcMain;
  },
};

/** Structured-clone a reply, as Electron's IPC would, so UI state never aliases main state. */
function cloneReply<T>(value: T): T {
  if (value === undefined || value === null || typeof value !== 'object') return value;
  try {
    return structuredClone(value);
  } catch {
    return value;
  }
}

export const ipcRenderer = {
  async invoke(channel: string, ...args: any[]): Promise<unknown> {
    const handler = handlers.get(channel);
    if (!handler) throw new Error(`No handler registered for '${channel}'`);
    const sentArgs = args.map((arg) => cloneReply(arg));
    const result = await handler({ sender: currentSender(), senderFrame: null }, ...sentArgs);
    await hooks?.handled(channel, sentArgs, result);
    return cloneReply(result);
  },
  send(channel: string, ...args: any[]): void {
    setTimeout(() => mainListeners.emit(channel, { sender: currentSender() }, ...args), 0);
  },
  on(channel: string, fn: Listener) {
    rendererListeners.on(channel, fn);
    return ipcRenderer;
  },
  once(channel: string, fn: Listener) {
    rendererListeners.once(channel, fn);
    return ipcRenderer;
  },
  removeListener(channel: string, fn: Listener) {
    rendererListeners.removeListener(channel, fn);
    return ipcRenderer;
  },
  off(channel: string, fn: Listener) {
    rendererListeners.removeListener(channel, fn);
    return ipcRenderer;
  },
  removeAllListeners(channel?: string) {
    rendererListeners.removeAllListeners(channel);
    return ipcRenderer;
  },
};

/** The web shell sends menu commands the same way the native menu does. */
export function sendToRenderer(channel: string, ...args: unknown[]): void {
  currentSender()?.send(channel, ...args);
}

export const contextBridge = {
  exposeInMainWorld(key: string, api: unknown): void {
    (globalThis as Record<string, unknown>)[key] = api;
  },
};

/* -------------------------------------------------------- dialogs, menus, shell */

export const dialog = {
  showOpenDialog(...args: any[]) {
    const options = (args.length > 1 ? args[1] : args[0]) as OpenDialogOptions;
    return shellHooks().showOpenDialog(options ?? {});
  },
  showSaveDialog(...args: any[]) {
    const options = (args.length > 1 ? args[1] : args[0]) as SaveDialogOptions;
    return shellHooks().showSaveDialog(options ?? {});
  },
  showMessageBox(...args: any[]) {
    const options = (args.length > 1 ? args[1] : args[0]) as MessageBoxOptions;
    return shellHooks().showMessageBox(options);
  },
  showErrorBox(title: string, content: string): void {
    shellHooks().showErrorBox(title, content);
  },
};

export class Menu {
  static buildFromTemplate(template: any[]): Menu {
    return new Menu(template);
  }
  static setApplicationMenu(menu: Menu | null): void {
    shellHooks().setApplicationMenu(menu ? menu.template : null);
  }
  static getApplicationMenu(): Menu | null {
    return null;
  }
  constructor(readonly template: any[]) {}
  popup(): void {}
}

export const shell = {
  async openExternal(url: string): Promise<void> {
    shellHooks().openExternal(url);
  },
  showItemInFolder(): void {},
  async openPath(): Promise<string> {
    return 'opening files is not available in the browser version';
  },
};

export const nativeTheme = Object.assign(new Emitter(), { shouldUseDarkColors: true, themeSource: 'system' });
export const screen = {
  getPrimaryDisplay: () => ({ workAreaSize: { width: window.innerWidth, height: window.innerHeight } }),
};
export const webUtils = { getPathForFile: () => '' };

/** Types the desktop code names; they only exist at compile time there. */
export type IpcRendererEvent = { sender: typeof ipcRenderer };
export type IpcMainInvokeEvent = { sender: WebContents | null };
export type MenuItemConstructorOptions = Record<string, any>;

export default {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  ipcRenderer,
  contextBridge,
  Menu,
  shell,
  nativeTheme,
  screen,
  webUtils,
};
