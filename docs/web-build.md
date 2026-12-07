# Groundplan in the browser

`npm run build:web` builds the editor as a web page in `dist-web/`. It is the same
code as the desktop app: the main process, preload and renderer in `src/main`,
`src/preload` and `src/renderer` are bundled into one page and run unchanged.
`npm run dev:web` serves it with live reload.

## How it works

The desktop app splits into a main process (files, parsing, editing) and a
renderer (the UI) that talk over Electron IPC. In the browser both run in one
page, and `src/web` supplies what Electron and Node would:

| File | Stands in for |
| --- | --- |
| `src/web/shims/electron.ts` | `app`, `BrowserWindow`, `ipcMain`/`ipcRenderer` (a direct call instead of IPC), `dialog`, `Menu`, `shell`. Dialogs and the menu are handed to the web shell. |
| `src/web/shims/fs.ts`, `fs-promises.ts` | `node:fs` on an in-memory disk (memfs). |
| `src/web/shims/process.ts`, `process-module.ts` | `process`, `Buffer` and `global`. |
| `src/web/shims/crypto.ts` | `createHash('sha256')`, `randomUUID`, `randomBytes`. Signature checks (updates) are not available. |
| `src/web/shims/url.ts` | `pathToFileURL`, `fileURLToPath`. |
| `src/web/shims/unavailable.ts` | `http`, `https`, `child_process`: updates and external tools report that they are not available. |

`vite.web.config.ts` swaps each Node or Electron import for its shim.

The rest of `src/web`:

- `entry.ts` boots in order: process shim, saved data from IndexedDB, the
  starter equipment pack, the shell, then the desktop preload and main process.
  When the main process opens its window, the desktop renderer mounts.
- `shell.ts` answers dialogs, draws the menu and moves files between the
  person's computer and the in-memory disk.
- `ui.ts` draws the menu bar, message boxes, the file-name prompt, file
  pickers and notices.
- `persist.ts` keeps `/userData` (settings, equipment library, recents) and,
  when running on its own, plans saved in the browser, in IndexedDB.
- `volume.ts` has helpers for the in-memory disk.
- `host-protocol.ts` is the message format for embedding (below).

## On its own

Open `dist-web/index.html` from any static host. Plans you open are read from
your computer. Saving keeps them in this browser (`/home/Documents/Groundplan`
on the in-memory disk, stored in IndexedDB), and **Browser > Download plan**
downloads the plan and its sidecar files. Exports such as CSV or PDF go to the
browser's downloads. Printing opens the browser's print window.

## Embedded in a host page

Load `index.html?host=<name>` in a same-origin iframe. The editor and host talk
with `window.postMessage`, and each side checks that the other is the same
origin. The format is in `src/web/host-protocol.ts`; NIM keeps a copy at
`src/lib/groundplan/host-protocol.ts`.

- Editor to host: `ready`, `opened`, `dirty`, and `saved` with the plan and its
  sidecars as files after every save (and after creating a new plan).
- Host to editor: `open` with a plan's files, `new` to start the New plan
  dialog, and `save-result` to confirm or refuse a save.

In this mode plans are not kept in the browser: the host owns them.

## Not available in the browser

App updates, the catalog download, the USB update, external tools and signature
checks. Each reports this plainly when used.
