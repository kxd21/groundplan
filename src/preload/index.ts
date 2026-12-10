import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

import type {
  OpenResult,
  DirectoryEntry,
  SelectionInfo,
  GearState,
  GearItemPatch,
  InventoryState,
  PlanFolderState,
  RecentFile,
  ReloadShapesResult,
} from '../main/index.js';
import type { ShowBrief as ShowBriefView } from '../format/show-brief.js';
import type { SavedPin, SavedView } from '../format/saved-views.js';
import type { Floor, FloorsInfo } from '../format/floors.js';
import type { ShowLinkState } from '../main/show-project.js';
import type { RecoveryEntry } from '../main/recovery.js';
import type {
  PlanModelView,
  ReportOptions as ReportOptionsView,
  SeatingPreview,
  SeatingRequestView,
} from '../main/plan-model.js';
import type { Allocation as AllocationLine } from '../format/allocation.js';
import type { AllocationSummary as AllocationSummaryView } from '../format/allocation.js';
import type { PlanBackground } from '../format/companion.js';
import type { NewRoomSpec } from '../format/new-room.js';
import type { ColumnGridSpec, ColumnPatch, ColumnSpec } from '../format/columns.js';
import type { ColumnsView } from '../main/columns-view.js';

export interface OverlapHit {
  id: number;
  name: string;
  area: number;
  fraction: number;
}

export interface PlaceMoveOverlapOptions {
  allowOverlap?: boolean;
  nudge?: boolean;
  /**
   * Rotate only: turn about this plan point instead of the item's own middle.
   * A drape section joined at one end swings about that joint.
   */
  pivot?: { x: number; y: number };
  /** Duplicate only: mirror the copy and put its nearest joint on this point. */
  mirrorAt?: { x: number; y: number };
  /** Move only: neighbouring wall corners that follow, so corners stay joined. */
  stretch?: Array<{ nodeId: number; selectId: number; pointIndex: number; x: number; y: number }>;
  /** Move / rotate: tables bring the chairs set around them. */
  withChairs?: boolean;
}

export interface EditReply {
  ok: boolean;
  reason?: string;
  text?: string;
  /** IDs created by duplicate/place/annotation operations. */
  created?: number[];
  doc?: OpenResult;
  /** Set when place/move is blocked by footprint overlap (or echoed after allow). */
  overlaps?: OverlapHit[];
  /** Beside nudge target (insertion / centre), when one clears the blockers. */
  suggested?: { x: number; y: number };
}

export interface LabelStylePatch {
  family?: string;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikeOut?: boolean;
  angleDegrees?: number;
}

export interface PlanClipboardReply extends EditReply {
  count?: number;
  sourceName?: string;
  sourcePath?: string;
}

export interface SaveReply {
  ok: boolean;
  reason?: string;
  warning?: string;
  conflict?: boolean;
  cancelled?: boolean;
  path?: string;
  doc?: OpenResult;
}

export interface PlanFolderReply {
  ok: boolean;
  reason?: string;
  cancelled?: boolean;
  id?: string;
  added?: number;
  removed?: boolean | number | { folders: number; memberships: number };
  changed?: number;
  state?: PlanFolderState;
}

/**
 * The renderer gets a narrow, explicitly enumerated surface — no `fs`, no
 * arbitrary IPC channel names — so a bug in the UI cannot reach the filesystem
 * beyond the operations listed here. Editing is expressed as intents ("move
 * object 42") rather than byte writes; the main process owns the file model.
 */
/** What the update prompt shows. Sent by main (runAppUpdate). */
export interface UpdateOffer {
  id: string;
  version: string;
  currentVersion: string;
  /** ISO time the release was published. */
  released?: string;
  title?: string;
  notes?: string;
  changes?: { kind: 'new' | 'improved' | 'fixed'; text: string }[];
  /** Download size in bytes. */
  bytes?: number;
  /** No Later: Update Now or Quit. */
  required: boolean;
  /** Already downloaded and checked: Restart Now installs it. */
  staged: boolean;
  /** Install now, restart later is possible on this computer. */
  canDefer: boolean;
  /** Names of open plans and gear lists with unsaved changes. */
  unsavedWork: string[];
}

export type UpdateOfferChoice = 'now' | 'on-quit' | 'later' | 'schedule' | 'quit';

export interface UpdateOfferAnswer {
  choice: UpdateOfferChoice;
  /** Save open work before restarting (otherwise it is kept as recovered work). */
  saveWork: boolean;
}

export interface UpdateProgressEvent {
  kind: 'app' | 'catalog';
  /** `ready`: downloaded and checked, installs on the next quit (app only). */
  phase: 'downloading' | 'verifying' | 'installing' | 'ready' | 'done' | 'failed';
  version?: string;
  received?: number;
  total?: number;
  message?: string;
}

export interface ControlSurfaceStatus {
  streamDeckInstalled: boolean;
  /** VenueDraft's plugin is in Stream Deck's Plugins folder. */
  pluginInstalled: boolean;
  /** …and it is the one this VenueDraft ships. */
  pluginCurrent: boolean;
  linksRegistered: boolean;
  /** Loupedeck / Logi Plugin Service software is on this computer. */
  loupedeckInstalled: boolean;
  /** The VenueDraft app profile is there for every Loupedeck CT / Live seen. */
  loupedeckProfileInstalled: boolean;
  /** The app's own name, for button and file names. */
  appName: string;
  platform: string;
}

const api = {
  openFileDialog: (): Promise<OpenResult | null> => ipcRenderer.invoke('dialog:open-file'),
  /** Creates a plan, optionally autosaves to Documents/VenueDraft, and opens it. */
  newPlan: (options: {
    name?: string;
    width?: number;
    depth?: number;
    /** Ceiling / clear height in logical units. */
    ceilingHeight?: number;
    room?: NewRoomSpec;
    /** Empty-sheet fit bounds for custom room tracing (no walls drawn). */
    sheetSize?: { width: number; depth: number };
    autoDimensions?: boolean;
    /** Skip the Save dialog and write under Documents/VenueDraft. */
    autosave?: boolean;
    identity?: { date?: string; venue?: string; event?: string; contact?: string };
  }): Promise<{ ok: boolean; cancelled?: boolean; reason?: string; doc?: OpenResult }> =>
    ipcRenderer.invoke('file:new', options),
  /** Close and delete an empty new plan that never got a room outline. */
  discardEmptyPlan: (): Promise<{ ok: boolean; cancelled?: boolean; reason?: string }> =>
    ipcRenderer.invoke('file:discard-empty-plan'),
  roomPresets: (): Promise<Array<{ label: string; width: number; depth: number; ceilingFt?: number }>> =>
    ipcRenderer.invoke('plan:room-presets'),
  openFolderDialog: (): Promise<string | null> => ipcRenderer.invoke('dialog:open-folder'),
  openPath: (path: string): Promise<OpenResult | null> => ipcRenderer.invoke('file:open', path),
  closePlan: (): Promise<boolean> => ipcRenderer.invoke('file:close-plan'),
  listDirectory: (path: string): Promise<DirectoryEntry[]> => ipcRenderer.invoke('dir:list', path),
  recentFiles: (): Promise<RecentFile[]> => ipcRenderer.invoke('app:recent'),
  recentRemove: (path: string): Promise<boolean> => ipcRenderer.invoke('app:recent-remove', path),
  /** Interface size: 'auto' or a percentage. Answers the zoom now in use and what Auto would pick here. */
  setUiScale: (mode: 'auto' | number): Promise<{ mode: 'auto' | number; zoom: number; auto: number }> =>
    ipcRenderer.invoke('ui:scale', mode),
  planFoldersList: (): Promise<PlanFolderState> => ipcRenderer.invoke('plan-folders:list'),
  planFolderCreate: (name: string, parentId: string | null): Promise<PlanFolderReply> =>
    ipcRenderer.invoke('plan-folders:create', name, parentId),
  planFolderRename: (id: string, name: string): Promise<PlanFolderReply> =>
    ipcRenderer.invoke('plan-folders:rename', id, name),
  planFolderUpdate: (
    id: string,
    patch: { name?: string; description?: string; color?: string; favorite?: boolean },
  ): Promise<PlanFolderReply> => ipcRenderer.invoke('plan-folders:update', id, patch),
  planFolderMove: (id: string, parentId: string | null): Promise<PlanFolderReply> =>
    ipcRenderer.invoke('plan-folders:move', id, parentId),
  planFolderRemove: (id: string): Promise<PlanFolderReply> =>
    ipcRenderer.invoke('plan-folders:remove', id),
  planFolderAddFiles: (folderId: string): Promise<PlanFolderReply> =>
    ipcRenderer.invoke('plan-folders:add-files', folderId),
  planFolderAddCurrent: (folderId: string): Promise<PlanFolderReply> =>
    ipcRenderer.invoke('plan-folders:add-current', folderId),
  planFolderRemovePlan: (folderId: string, path: string): Promise<PlanFolderReply> =>
    ipcRenderer.invoke('plan-folders:remove-plan', folderId, path),
  planFolderTransferPlans: (
    sourceFolderId: string,
    targetFolderId: string,
    paths: string[],
    mode: 'copy' | 'move',
  ): Promise<PlanFolderReply> =>
    ipcRenderer.invoke('plan-folders:transfer-plans', sourceFolderId, targetFolderId, paths, mode),
  planFolderUpdatePlan: (
    folderId: string,
    path: string,
    patch: { status?: 'active' | 'review' | 'approved' | 'archived'; starred?: boolean; note?: string },
  ): Promise<PlanFolderReply> => ipcRenderer.invoke('plan-folders:update-plan', folderId, path, patch),
  planFolderCleanupMissing: (folderId: string | null): Promise<PlanFolderReply> =>
    ipcRenderer.invoke('plan-folders:cleanup-missing', folderId),
  exportSvg: (suggestedName: string, svg: string): Promise<string | null> =>
    ipcRenderer.invoke('export:svg', { suggestedName, svg }),
  scheduleBuild: (): Promise<unknown | null> => ipcRenderer.invoke('schedule:build'),
  scheduleSetField: (key: string, field: string, value: string): Promise<{ ok: boolean; reason?: string; schedule?: unknown }> =>
    ipcRenderer.invoke('schedule:set-field', key, field, value),
  scheduleKey: (name: string, x: number, y: number): Promise<string> =>
    ipcRenderer.invoke('schedule:key', name, x, y),
  scheduleExport: (summary: boolean): Promise<string | null> => ipcRenderer.invoke('schedule:export', summary),
  spaceWarnings: (): Promise<Array<{ kind: 'load' | 'clash'; ids: number[]; text: string }>> =>
    ipcRenderer.invoke('plan:space-warnings'),
  pullSheetExport: (
    owned: Array<{ name: string; quantity: number }>,
  ): Promise<{ ok: boolean; cancelled?: boolean; reason?: string; path?: string }> =>
    ipcRenderer.invoke('plan:pull-sheet-export', owned),
  exportDxf: (
    layers?: string[],
    includeSchedule?: boolean,
  ): Promise<{
    ok: boolean;
    cancelled?: boolean;
    reason?: string;
    path?: string;
    blocks?: number;
    inserts?: number;
    loose?: number;
  }> => ipcRenderer.invoke('export:dxf', layers, includeSchedule),
  printScales: (): Promise<Array<{ id: string; label: string }>> => ipcRenderer.invoke('print:scales'),
  printPdf: (payload: {
    svg: string;
    title: string;
    subtitle?: string;
    venue?: string;
    event?: string;
    contact?: string;
    /** Who drew the sheet, for the title block. */
    drawnBy?: string;
    /** Which revision this issue is, for the title block. */
    revision?: string;
    roomWidth?: number;
    /** Floor-plan depth (Y extent), not ceiling. */
    roomHeight?: number;
    /** Clear / ceiling height when known. */
    ceilingHeight?: number;
    scale: string;
    paper: string;
    landscape: boolean;
    tilePages?: boolean;
    suggestedName: string;
  }): Promise<{
    ok: boolean;
    cancelled?: boolean;
    reason?: string;
    path?: string;
    /** False when a fixed scale makes the drawing larger than the sheet. */
    fits?: boolean;
    overBy?: number;
    pages?: number;
  }> => ipcRenderer.invoke('print:pdf', payload),
  checkAppUpdate: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('app:check-update'),
  /** Installs a release from a folder on a USB stick, signature checked. */
  updateFromUsb: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('app:update-from-usb'),
  /** Whether the last update can still be undone, and to what. */
  revertInfo: (): Promise<
    { available: false } | { available: true; from: string; to: string; at: string }
  > => ipcRenderer.invoke('app:revert-info'),
  revertAppUpdate: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('app:revert-update'),
  settingsGet: (): Promise<unknown> => ipcRenderer.invoke('settings:get'),
  settingsPatch: (patch: unknown): Promise<{ ok: boolean; settings?: unknown }> =>
    ipcRenderer.invoke('settings:patch', patch),
  revealInFolder: (path: string): Promise<void> => ipcRenderer.invoke('shell:reveal', path),
  confirm: (options: {
    title: string;
    message: string;
    detail?: string;
    confirmLabel?: string;
    danger?: boolean;
  }): Promise<boolean> => ipcRenderer.invoke('app:confirm', options),
  setDocumentState: (state: { path?: string; name?: string; dirty?: boolean }): Promise<void> =>
    ipcRenderer.invoke('app:set-document-state', state),
  recoveryList: (): Promise<RecoveryEntry[]> => ipcRenderer.invoke('recovery:list'),
  recoveryOpen: (
    id: string,
  ): Promise<{ kind: 'plan'; doc: OpenResult } | { kind: 'gear'; gear: GearState } | null> =>
    ipcRenderer.invoke('recovery:open', id),
  recoveryDismiss: (id: string): Promise<{ ok: boolean; reason?: string }> =>
    ipcRenderer.invoke('recovery:dismiss', id),
  /** Download / verify / install steps of an app or catalog update. */
  onUpdateProgress: (fn: (progress: UpdateProgressEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: UpdateProgressEvent) => fn(progress);
    ipcRenderer.on('app:update-progress', handler);
    return () => ipcRenderer.removeListener('app:update-progress', handler);
  },
  /** A USB stick, external drive or network share was connected or ejected. */
  onVolumesChanged: (fn: () => void): (() => void) => {
    const handler = () => fn();
    ipcRenderer.on('volumes:changed', handler);
    return () => ipcRenderer.removeListener('volumes:changed', handler);
  },
  onRecoveryChanged: (fn: () => void): (() => void) => {
    const handler = () => fn();
    ipcRenderer.on('recovery:changed', handler);
    return () => ipcRenderer.removeListener('recovery:changed', handler);
  },
  /**
   * Main asks the renderer to put the unsaved-changes prompt on screen.
   *
   * This used to be `dialog.showMessageBox`, a native sheet. Two problems with
   * that: UI automation cannot click a native sheet at all (the main process
   * carried a test-only auto-discard branch to work around it), and on the
   * paths that open a file it could end up behind the window, where it silently
   * blocked everything — the app shipped a "look for a Save or Discard dialog
   * behind this window" message because of it. In-app, it is always visible,
   * always operable, and looks like the rest of the product.
   */
  onConfirmDiscard: (
    fn: (request: { id: string; work: string }) => void,
  ): (() => void) => {
    const handler = (_event: unknown, request: { id: string; work: string }) => fn(request);
    ipcRenderer.on('dialog:confirm-discard', handler);
    return () => ipcRenderer.removeListener('dialog:confirm-discard', handler);
  },
  /**
   * Sent once the prompt is actually painted. Main waits a few seconds for this
   * and only falls back to the native sheet if it never arrives — i.e. the
   * renderer is wedged or gone. Without an ack, main could only guess with a
   * timeout, and a user who took longer than the timeout to answer got the
   * in-app prompt AND a native sheet on top of it.
   */
  ackConfirmDiscard: (id: string): void => {
    ipcRenderer.send('dialog:confirm-discard-ack', id);
  },
  resolveConfirmDiscard: (id: string, choice: 'cancel' | 'save' | 'discard'): void => {
    ipcRenderer.send('dialog:confirm-discard-result', id, choice);
  },
  /**
   * Main asks the window to show the update prompt (UpdateOfferDialog). Same
   * ack-then-answer handshake as the unsaved-changes prompt: no ack within a
   * few seconds and main shows the system dialog instead.
   */
  onUpdateOffer: (fn: (offer: UpdateOffer) => void): (() => void) => {
    const handler = (_event: unknown, offer: UpdateOffer) => fn(offer);
    ipcRenderer.on('dialog:update-offer', handler);
    return () => ipcRenderer.removeListener('dialog:update-offer', handler);
  },
  ackUpdateOffer: (id: string): void => {
    ipcRenderer.send('dialog:update-offer-ack', id);
  },
  resolveUpdateOffer: (id: string, answer: UpdateOfferAnswer): void => {
    ipcRenderer.send('dialog:update-offer-result', id, answer);
  },
  /** Install a downloaded update now (the update card's Restart now). */
  restartToUpdate: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('app:restart-to-update'),
  /** The running version, for Help → What's New. */
  appVersion: (): Promise<string> => ipcRenderer.invoke('app:version'),
  /** Whether to show the one-time banner after an update, and for which version. */
  whatsNewBanner: (): Promise<{ show: boolean; version: string }> => ipcRenderer.invoke('app:whats-new-banner'),
  markWhatsNewSeen: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('app:whats-new-seen'),
  platform: process.platform,

  move: (
    nodeId: number,
    dx: number,
    dy: number,
    options?: PlaceMoveOverlapOptions,
  ): Promise<EditReply> => ipcRenderer.invoke('edit:move', nodeId, dx, dy, options),
  /** Absolute placement. A null axis leaves that coordinate where it is. */
  moveTo: (
    nodeId: number,
    x: number | null,
    y: number | null,
    options?: PlaceMoveOverlapOptions,
  ): Promise<EditReply> => ipcRenderer.invoke('edit:move-to', nodeId, x, y, options),
  remove: (nodeId: number): Promise<EditReply> => ipcRenderer.invoke('edit:delete', nodeId),
  duplicate: (nodeId: number, dx: number, dy: number): Promise<EditReply> =>
    ipcRenderer.invoke('edit:duplicate', nodeId, dx, dy),
  recolor: (nodeId: number, color: number): Promise<EditReply> =>
    ipcRenderer.invoke('edit:recolor', nodeId, color),
  relabel: (nodeId: number, text: string): Promise<EditReply> =>
    ipcRenderer.invoke('edit:relabel', nodeId, text),
  setTextStyle: (nodeId: number, patch: LabelStylePatch): Promise<EditReply> =>
    ipcRenderer.invoke('edit:text-style', nodeId, patch),
  batch: (
    kind:
      | 'move'
      | 'delete'
      | 'duplicate'
      | 'rotate'
      | 'rotate-each'
      | 'orient'
      | 'recolor'
      | 'flip-horizontal'
      | 'flip-vertical'
      | 'bring-to-front'
      | 'send-to-back',
    ids: number[],
    a?: number,
    b?: number,
    options?: PlaceMoveOverlapOptions,
  ): Promise<EditReply> => ipcRenderer.invoke('edit:batch', kind, ids, a, b, options),
  repeatAcross: (
    nodeId: number,
    count: number,
    direction?: 'right' | 'left' | 'down' | 'up',
  ): Promise<EditReply> => ipcRenderer.invoke('edit:repeat-across', nodeId, count, direction ?? 'right'),
  arrayGrid: (
    nodeId: number,
    columns: number,
    rows: number,
    gapX?: number | null,
    gapY?: number | null,
  ): Promise<EditReply> => ipcRenderer.invoke('edit:array-grid', nodeId, columns, rows, gapX, gapY),
  setbackFromWall: (
    ids: number[],
    distance: number,
    options?: { mode?: 'each' | 'group'; faceWall?: boolean },
  ): Promise<EditReply> => ipcRenderer.invoke('edit:setback-from-wall', ids, distance, options ?? {}),
  arrange: (
    mode:
      | 'align-left'
      | 'align-center'
      | 'align-right'
      | 'align-top'
      | 'align-middle'
      | 'align-bottom'
      | 'distribute-horizontal'
      | 'distribute-vertical',
    ids: number[],
  ): Promise<EditReply> => ipcRenderer.invoke('edit:arrange', mode, ids),
  copyPlanObjects: (ids: number[]): Promise<PlanClipboardReply> =>
    ipcRenderer.invoke('edit:clipboard-copy', ids),
  planClipboardStatus: (): Promise<PlanClipboardReply> => ipcRenderer.invoke('edit:clipboard-status'),
  /** With `at` (plan units), the copied items land centred on that point. */
  pastePlanObjects: (at?: { x: number; y: number }): Promise<EditReply> =>
    at ? ipcRenderer.invoke('edit:clipboard-paste', at) : ipcRenderer.invoke('edit:clipboard-paste'),
  /** Another window copied plan items; Paste here will insert them. */
  onPlanClipboardChanged: (fn: (status: { count: number; sourceName: string }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, status: { count: number; sourceName: string }) => fn(status);
    ipcRenderer.on('plan-clipboard:changed', listener);
    return () => ipcRenderer.removeListener('plan-clipboard:changed', listener);
  },

  /**
   * Opens a second plan window beside this one, each with its own editable
   * plan. 'open' with no path shows the Open dialog.
   */
  openBeside: (
    kind: 'open' | 'new' | 'empty',
    path?: string,
  ): Promise<{ ok: boolean; reason?: string; cancelled?: boolean; windowId?: number }> =>
    path ? ipcRenderer.invoke('window:open-beside', kind, path) : ipcRenderer.invoke('window:open-beside', kind),
  planWindows: (): Promise<
    Array<{ windowId: number; primary: boolean; current: boolean; path: string | null; name: string | null; dirty: boolean }>
  > => ipcRenderer.invoke('window:list'),
  focusPlanWindow: (windowId: number): Promise<{ ok: boolean; reason?: string }> =>
    ipcRenderer.invoke('window:focus', windowId),
  /** A selection was dragged out of this window and let go at a screen point. */
  dropSelectionOnWindow: (
    ids: number[],
    screenX: number,
    screenY: number,
  ): Promise<{ ok: boolean; reason?: string; count?: number; target?: string }> =>
    ipcRenderer.invoke('window:drop-selection', ids, screenX, screenY),
  /**
   * A two-finger twist on a Mac trackpad, in degrees since the last report
   * (anticlockwise positive, as macOS reports it). Turns the plan view.
   */
  onRotateGesture: (fn: (degrees: number) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, degrees: number) => fn(degrees);
    ipcRenderer.on('view:rotate-gesture', listener);
    return () => ipcRenderer.removeListener('view:rotate-gesture', listener);
  },
  /** Another plan window dropped copied items here, at a point in this window. */
  onPlanDropObjects: (
    fn: (drop: { clientX: number; clientY: number; count: number; sourceName: string }) => void,
  ): (() => void) => {
    const listener = (
      _event: IpcRendererEvent,
      drop: { clientX: number; clientY: number; count: number; sourceName: string },
    ) => fn(drop);
    ipcRenderer.on('plan:drop-objects', listener);
    return () => ipcRenderer.removeListener('plan:drop-objects', listener);
  },
  /** Tells a Stream Deck what the person is doing, so it can show the matching buttons. */
  reportControlContext: (context: 'main' | 'item' | 'wall' | 'view' | 'numbers'): void =>
    ipcRenderer.send('control-surface:context', context),
  /** Moves the calculator into its own window; `query` carries units and room size. */
  popOutCalculator: (query: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('window:calculator', query),
  /** The calculator window was asked to show a different room. */
  onCalculatorUpdate: (fn: (query: string) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, query: string) => fn(query);
    ipcRenderer.on('calculator:update', listener);
    return () => ipcRenderer.removeListener('calculator:update', listener);
  },
  groupPlanObjects: (ids: number[]): Promise<EditReply> => ipcRenderer.invoke('edit:group', ids),
  ungroupPlanObjects: (ids: number[]): Promise<EditReply> => ipcRenderer.invoke('edit:ungroup', ids),
  attachStairs: (stageId: number, stairsId: number): Promise<EditReply> =>
    ipcRenderer.invoke('edit:attach-stairs', stageId, stairsId),
  attachStack: (parentId: number, childId: number): Promise<EditReply> =>
    ipcRenderer.invoke('edit:attach-stack', parentId, childId),
  detachStack: (ids: number[]): Promise<EditReply> => ipcRenderer.invoke('edit:detach-stack', ids),
  undo: (): Promise<OpenResult | null> => ipcRenderer.invoke('edit:undo'),
  /**
   * Reads Room Viewer's shape libraries again and redraws the plan. With
   * `redrawOnly`, redraws from the libraries already loaded (another window
   * just reloaded them).
   */
  reloadShapes: (options?: { redrawOnly?: boolean }): Promise<ReloadShapesResult> =>
    ipcRenderer.invoke('plan:reload-shapes', options ?? {}),
  /** Another window reloaded the shape libraries: redraw this one too. */
  onShapesReloaded: (handler: () => void): (() => void) => {
    const listener = (): void => handler();
    ipcRenderer.on('plan:shapes-reloaded', listener);
    return () => ipcRenderer.removeListener('plan:shapes-reloaded', listener);
  },
  redo: (): Promise<OpenResult | null> => ipcRenderer.invoke('edit:redo'),
  selectionInfo: (nodeId: number): Promise<SelectionInfo | null> =>
    ipcRenderer.invoke('edit:selection', nodeId),
  movePoint: (
    ownerId: number,
    pathNodeId: number,
    pointIndex: number,
    x: number,
    y: number,
  ): Promise<EditReply> => ipcRenderer.invoke('edit:point-move', ownerId, pathNodeId, pointIndex, x, y),
  setPointPathKind: (
    ownerId: number,
    pathNodeId: number,
    kind: 'line' | 'curve',
  ): Promise<EditReply> => ipcRenderer.invoke('edit:point-kind', ownerId, pathNodeId, kind),
  save: (saveAs: boolean): Promise<SaveReply> => ipcRenderer.invoke('file:save', saveAs),

  placeGear: (
    description: string,
    x: number,
    y: number,
    options?: PlaceMoveOverlapOptions,
  ): Promise<EditReply & { method?: string }> =>
    ipcRenderer.invoke('plan:place-gear', description, x, y, options),
  rotate: (nodeId: number, degrees: number): Promise<EditReply> =>
    ipcRenderer.invoke('plan:rotate', nodeId, degrees),
  resize: (nodeId: number, width: number, height: number): Promise<EditReply> =>
    ipcRenderer.invoke('plan:resize', nodeId, width, height),
  addLabel: (text: string, x: number, y: number, color?: number): Promise<EditReply> =>
    ipcRenderer.invoke('plan:add-label', text, x, y, color),
  addDimension: (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    startNodeId?: number,
    endNodeId?: number,
  ): Promise<EditReply & { text?: string }> =>
    ipcRenderer.invoke(
      'plan:add-dimension',
      x1,
      y1,
      x2,
      y2,
      startNodeId,
      endNodeId,
    ),
  setDimensionProps: (
    nodeId: number,
    length: number,
    angleDegrees: number,
  ): Promise<EditReply> => ipcRenderer.invoke('edit:dimension-props', nodeId, length, angleDegrees),
  fixShow: (): Promise<{ ok: boolean; cancelled?: boolean; reason?: string; changes?: string[]; doc?: unknown; path?: string; warning?: string }> =>
    ipcRenderer.invoke('plan:fix-show'),
  scaleToDimension: (nodeId: number, knownLength: number): Promise<EditReply> =>
    ipcRenderer.invoke('edit:scale-to-dimension', nodeId, knownLength),
  addSeating: (request: unknown): Promise<EditReply & { placed?: number; tableIds?: number[] }> =>
    ipcRenderer.invoke('plan:add-seating', request),
  setTableSeats: (request: {
    tableIds: number[];
    seats: number;
    chair?: string;
    standoff?: number;
  }): Promise<EditReply & { seats?: number; chairIds?: number[] }> =>
    ipcRenderer.invoke('plan:set-table-seats', request),
  autoNumberTables: (request: {
    tableIds: number[];
    start?: number;
    order?: 'left-right' | 'top-bottom' | 'right-left' | 'bottom-top';
    prefix?: string;
    suffix?: string;
    padWidth?: number;
  }): Promise<EditReply & { numbered?: number; labelIds?: number[] }> =>
    ipcRenderer.invoke('plan:auto-number-tables', request),
  spaceTables: (request: {
    tableIds: number[];
    spacingX: number;
    spacingY: number;
    order?: 'left-right' | 'top-bottom' | 'right-left' | 'bottom-top';
  }): Promise<EditReply> => ipcRenderer.invoke('plan:space-tables', request),
  previewGear: (description: string): Promise<{ width: number; height: number; source: string }> =>
    ipcRenderer.invoke('plan:preview-gear', description),

  /**
   * The plan model: the room, what it seats, what is built on it.
   *
   * `planModel` and the two preview calls are reads and change nothing, so the
   * panel can call them freely as values are typed. Everything else is an edit
   * and comes back as an `EditReply` with a refreshed document.
   */
  planModel: (): Promise<PlanModelView | null> => ipcRenderer.invoke('plan:model'),
  backgroundSet: (
    background: PlanBackground | null,
  ): Promise<{ ok: boolean; reason?: string; background?: PlanBackground | null }> =>
    ipcRenderer.invoke('plan:background-set', background),
  roomCreate: (width: number, height: number): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-create', width, height),
  roomCreateCircle: (diameter: number): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-create-circle', diameter),
  roomCreateFromSpec: (room: NewRoomSpec): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-create-from-spec', room),
  roomCreatePolygon: (points: Array<{ x: number; y: number }>): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-create-polygon', points),
  roomCornerMove: (index: number, x: number, y: number): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-corner-move', index, x, y),
  roomCornerAdd: (wallIndex: number): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-corner-add', wallIndex),
  roomCornerRemove: (index: number): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-corner-remove', index),
  roomCornerRound: (index: number, radius: number): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-corner-round', index, radius),
  roomCornersRoundAll: (radius: number): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-corners-round-all', radius),
  roomReshape: (
    op: 'union' | 'difference',
    x: number,
    y: number,
    width: number,
    height: number,
  ): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-reshape', op, x, y, width, height),
  roomCurve: (
    wallIndex: number,
    value: number,
    options?: boolean | { major?: boolean; method?: 'radius' | 'sagitta' | 'angle' | 'arc-length'; outward?: boolean },
  ): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-curve', wallIndex, value, options),
  roomCurveThrough: (
    wallIndex: number,
    through: { x: number; y: number },
  ): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-curve-through', wallIndex, through),
  roomWallLength: (wallIndex: number, length: number): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-wall-length', wallIndex, length),
  roomWallOffset: (wallIndex: number, distance: number): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-wall-offset', wallIndex, distance),
  roomDimension: (options?: { corners?: boolean }): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:room-dimension', options ?? {}),
  /** What the plan weighs and what it draws, by production layer. */
  loadSummary: (): Promise<{
    lines: Array<{ layer: string; counted: number; unknown: number; weightLb: number; powerW: number }>;
    totalWeightLb: number;
    totalPowerW: number;
    unknown: number;
    ampsAt120V: number;
  } | null> => ipcRenderer.invoke('plan:load-summary'),
  /** Calls out one wall as a radius, diameter, arc length, length or corner angle. */
  wallDimension: (
    index: number,
    kind: 'radius' | 'diameter' | 'arc' | 'length' | 'angle',
  ): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:wall-dimension', index, kind),
  roomMeta: (patch: {
    name?: string;
    ceilingHeight?: number;
  }): Promise<{ ok: boolean; reason?: string; note?: string; doc?: OpenResult }> => ipcRenderer.invoke('plan:room-meta', patch),
  identitySet: (
    patch: { date?: string; venue?: string; event?: string; contact?: string },
  ): Promise<EditReply & { text?: string }> => ipcRenderer.invoke('plan:identity-set', patch),
  avSummary: (): Promise<{
    screens: number;
    seatsGraded: number;
    clear: number;
    blocked: number;
    tooFar: number;
    tooClose: number;
    offAxis: number;
    notes: string[];
    recommendWidthText: string;
  } | null> => ipcRenderer.invoke('plan:av-summary'),

  seatingPreview: (request: SeatingRequestView): Promise<SeatingPreview | null> =>
    ipcRenderer.invoke('plan:seating-preview', request),
  seatingApply: (
    request: SeatingRequestView,
    chair: string,
    table?: string,
  ): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:seating-apply', request, chair, table),

  listLayoutKits: (): Promise<
    Array<{
      id: string;
      name: string;
      source: 'bundled' | 'user';
      chairs: number;
      banks: number;
      gear: number;
      event?: string;
      venue?: string;
    }>
  > => ipcRenderer.invoke('plan:list-layout-kits'),
  loadLayoutKit: (
    kitId: string,
  ): Promise<{ ok: boolean; reason?: string; recipe?: unknown }> =>
    ipcRenderer.invoke('plan:load-layout-kit', kitId),
  applyLayoutRecipe: (
    recipeOrKitId: unknown,
    options?: {
      replaceExistingSeating?: boolean;
      replaceExistingGear?: boolean;
      kitId?: string;
      fitToExistingRoom?: boolean;
      includeStage?: boolean;
      includeSeating?: boolean;
      includeGear?: boolean;
      includeAnnotations?: boolean;
    },
  ): Promise<EditReply & { placed?: number }> =>
    ipcRenderer.invoke('plan:apply-layout-recipe', recipeOrKitId, options),
  saveLayoutKit: (
    recipe: unknown,
    fileName?: string,
  ): Promise<{ ok: boolean; reason?: string; path?: string; id?: string }> =>
    ipcRenderer.invoke('plan:save-layout-kit', recipe, fileName),
  saveOpenPlanAsKit: (
    fileName?: string,
  ): Promise<{ ok: boolean; reason?: string; path?: string; id?: string }> =>
    ipcRenderer.invoke('plan:save-open-as-kit', fileName),
  clearFurniture: (
    kind?: 'seating' | 'gear' | 'all',
  ): Promise<EditReply & { placed?: number }> =>
    ipcRenderer.invoke('plan:clear-furniture', kind ?? 'seating'),
  duplicatePlanPath: (
    path: string,
  ): Promise<{ ok: boolean; reason?: string; doc?: unknown; path?: string }> =>
    ipcRenderer.invoke('file:duplicate-path', path),
  importLayoutKit: (): Promise<{
    ok: boolean;
    cancelled?: boolean;
    reason?: string;
    path?: string;
    id?: string;
  }> => ipcRenderer.invoke('plan:import-layout-kit'),
  exportLayoutRecipe: (): Promise<{
    ok: boolean;
    cancelled?: boolean;
    reason?: string;
    path?: string;
    kitId?: string;
    recipe?: unknown;
  }> => ipcRenderer.invoke('plan:export-layout-recipe'),
  listBankPresets: (): Promise<
    Array<{
      id: string;
      name: string;
      savedAt: string;
      block: Record<string, unknown>;
    }>
  > => ipcRenderer.invoke('plan:list-bank-presets'),
  saveBankPreset: (preset: {
    name: string;
    block: unknown;
    id?: string;
  }): Promise<{ ok: boolean; reason?: string; preset?: unknown }> =>
    ipcRenderer.invoke('plan:save-bank-preset', preset),
  deleteBankPreset: (id: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('plan:delete-bank-preset', id),

  stageAdd: (
    x: number,
    y: number,
    width: number,
    depth: number,
    height: number,
    back?: { depth: number; height: number },
    stairs?: Array<'front' | 'back' | 'left' | 'right'>,
    /** Everything a house riser has that a single deck does not. */
    more?: {
      /** Every level front to back. Supersedes depth/height/back when given. */
      levels?: Array<{ depth: number; height: number; label?: string }>;
      ramps?: Array<'front' | 'back' | 'left' | 'right'>;
      rails?: Array<'front' | 'back' | 'left' | 'right'>;
      /** A stock deck label, e.g. "4' x 8'". */
      deckSize?: string;
      skirted?: boolean;
      replace?: boolean;
    },
  ): Promise<
    EditReply & {
      note?: string;
      buildList?: Array<{ item: string; quantity: number; detail?: string }>;
      warnings?: string[];
    }
  > => ipcRenderer.invoke('plan:stage-add', x, y, width, depth, height, back, stairs, more),
  stageClear: (): Promise<{ ok: boolean; text?: string; doc?: unknown }> =>
    ipcRenderer.invoke('plan:stage-clear'),

  /** Draws a line, rectangle or ellipse between two plan points. */
  draw: (
    tool: 'line' | 'rect' | 'ellipse',
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): Promise<EditReply> => ipcRenderer.invoke('plan:draw', tool, x1, y1, x2, y2),

  /** A free curve: through a third point, or with an exact bulge from a typed size. */
  drawArc: (
    start: { x: number; y: number },
    end: { x: number; y: number },
    through: { x: number; y: number } | null,
    bulge?: number | null,
  ): Promise<EditReply> => ipcRenderer.invoke('plan:draw-arc', start, end, through, bulge ?? null),

  columns: (): Promise<ColumnsView> => ipcRenderer.invoke('plan:columns'),
  columnAdd: (spec: ColumnSpec): Promise<EditReply> => ipcRenderer.invoke('plan:column-add', spec),
  columnGrid: (grid: ColumnGridSpec): Promise<EditReply> => ipcRenderer.invoke('plan:column-grid', grid),
  columnUpdate: (ids: number[], patch: ColumnPatch): Promise<EditReply> =>
    ipcRenderer.invoke('plan:column-update', ids, patch),
  columnDelete: (ids: number[]): Promise<EditReply> => ipcRenderer.invoke('plan:column-delete', ids),

  placeCablePath: (
    name: string,
    /** z is height above the floor, so rises count in the length. */
    points: Array<{ x: number; y: number; z?: number }>,
    /** Omit to read the kind out of the run's name. */
    kind?: 'power' | 'audio' | 'video' | 'network' | 'fiber' | 'dmx',
  ): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:add-cable-path', name, points, kind),

  /**
   * Builds an LED wall from a panel type and a panel count.
   *
   * Drawn as its individual cabinets, and answered with the numbers that follow
   * — resolution, aspect, weight, draw, and what to order.
   */
  ledWall: (
    x: number,
    y: number,
    request: { panel: string; columns: number; rows: number; name?: string },
  ): Promise<
    EditReply & {
      note?: string;
      warnings?: string[];
      buildList?: Array<{ item: string; quantity: number; detail?: string }>;
      wall?: {
        panels: number;
        pixelsWide: number;
        pixelsHigh: number;
        pixels: number;
        aspectLabel: string;
        weightLb: number;
        powerW: number;
        ampsAt208V: number;
        widthMm: number;
        heightMm: number;
      };
    }
  > => ipcRenderer.invoke('plan:led-wall', x, y, request),

  /* ── Named versions ─────────────────────────────────────────────────────
   * Undo is bounded and dies with the session; recovery restores what you were
   * doing. Neither is a record of what you agreed to. These are. */

  versionList: (): Promise<
    Array<{ id: string; name: string; savedAt: string; size: number; digest: string }>
  > => ipcRenderer.invoke('versions:list'),

  /** Snapshots the plan as it stands, including unsaved edits. */
  versionSave: (
    name: string,
  ): Promise<
    | { ok: true; version: { id: string; name: string; savedAt: string; size: number } }
    | { ok: false; reason: string }
  > => ipcRenderer.invoke('versions:save', name),

  /** Restores a version as an undoable edit, not a file swap. */
  versionRestore: (id: string): Promise<EditReply> => ipcRenderer.invoke('versions:restore', id),

  /** What changed between a version and the plan as it stands. */
  versionCompare: (
    id: string,
  ): Promise<{
    added: Array<{ name: string; x: number; y: number }>;
    removed: Array<{ name: string; x: number; y: number }>;
    moved: Array<{ name: string; x: number; y: number; fromX?: number; fromY?: number; distance?: number }>;
    changed: Array<{ name: string; x: number; y: number; detail?: string }>;
    summary: string;
    identical: boolean;
  } | null> => ipcRenderer.invoke('versions:compare', id),

  versionRename: (id: string, name: string): Promise<boolean> =>
    ipcRenderer.invoke('versions:rename', id, name),

  versionDelete: (id: string): Promise<boolean> => ipcRenderer.invoke('versions:delete', id),

  /* ── The show brief ─────────────────────────────────────────────────────
   * What the show is meant to be, kept in the companion sidecar. The legacy
   * .rv4 is untouched; its four trailer fields are kept in step from here so
   * title blocks and the original Room Viewer keep working. */

  showBrief: (): Promise<ShowBriefView | null> => ipcRenderer.invoke('plan:show-brief'),

  /** Patches the brief. Omitted keys are left alone; empty ones are cleared. */
  showBriefSet: (
    patch: Partial<ShowBriefView>,
  ): Promise<EditReply & { brief?: ShowBriefView | null }> =>
    ipcRenderer.invoke('plan:show-brief-set', patch),

  /** The plan's saved 3D views. */
  savedViews: (): Promise<SavedView[]> => ipcRenderer.invoke('plan:saved-views'),

  /** Replaces the plan's saved 3D views (one undo step). */
  setSavedViews: (views: SavedView[]): Promise<EditReply & { views?: SavedView[] }> => ipcRenderer.invoke('plan:set-saved-views', views),

  /** Saves the 3D view's picture or tour video (bytes) or seat ratings page (HTML, printed to PDF), asking where. */
  saveSeatFile: (payload: { kind: 'png' | 'mp4' | 'webm' | 'pdf'; suggestedName: string; data?: Uint8Array; html?: string }): Promise<string | null> =>
    ipcRenderer.invoke('export:seat-file', payload),

  /** Measurements kept in the 3D view. */
  seatPins: (): Promise<SavedPin[]> => ipcRenderer.invoke('plan:seat-pins'),

  /** Remembers the 3D view's measurements with the plan (written to the sidecar now). */
  setSeatPins: (pins: SavedPin[]): Promise<{ ok: boolean; pins?: SavedPin[]; reason?: string }> => ipcRenderer.invoke('plan:set-seat-pins', pins),

  /** Cable footage by type, drawn and rounded to stock lengths. */
  cableSchedule: (): Promise<{
    lines: Array<{ kind: string; label: string; runs: number; feet: number; orderFeet: number }>;
    totalFeet: number;
    totalOrderFeet: number;
  } | null> => ipcRenderer.invoke('plan:cable-schedule'),

  placeAvPair: (x: number, y: number): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:place-av-pair', x, y),

  /** Lens calculator: a projector at a computed throw in front of a screen. */
  placeProjection: (request: {
    screenNodeId?: number | null;
    projectorName: string;
    body: { width: number; depth: number };
    throwDistance: number;
    screenWidth: number;
    screenHeight: number;
    aspectLabel?: string;
  }): Promise<EditReply & { note?: string; primary?: number[] }> => ipcRenderer.invoke('plan:place-projection', request),

  setElevation: (
    key: string,
    elevation: number | null,
  ): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:set-elevation', key, elevation),

  /** One height above floor for several items, in one undo step (null clears). */
  setElevations: (
    ids: number[],
    elevation: number | null,
  ): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:set-elevations', ids, elevation),

  /** Chairs that travel with the selected tables (move and turn bring them). */
  chairsOfTables: (ids: number[]): Promise<number[]> => ipcRenderer.invoke('plan:chairs-of-tables', ids),
  checkClearance: (ids?: number[]): Promise<Array<{ id: number; name: string; overlaps: string[]; blocksExit: string | null }>> =>
    ipcRenderer.invoke('plan:check-clearance', ids),

  /** Hand-set heights by item id, for the 3D view. */
  elevationOverrides: (): Promise<Array<{ id: number; elevation: number }>> =>
    ipcRenderer.invoke('plan:elevation-overrides'),
  /** Floors of a multi-level plan, the one being edited, and which floor each item is on. */
  floors: (): Promise<FloorsInfo> => ipcRenderer.invoke('plan:floors'),
  /** Add, change or remove a floor (plan units). One undo step. */
  editFloors: (edit: {
    op: 'add' | 'update' | 'remove';
    floor?: string | number;
    name?: string;
    elevation?: number;
    height?: number;
    area?: { x: number; y: number; width: number; height: number } | null;
  }): Promise<EditReply & { note?: string; floor?: Floor }> => ipcRenderer.invoke('plan:floors-edit', edit),
  setActiveFloor: (floor: string | number): Promise<{ ok: boolean; reason?: string; active?: string; note?: string }> =>
    ipcRenderer.invoke('plan:floor-active', floor),
  assignFloor: (ids: number[], floor: string | number): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:floor-assign', ids, floor),
  /** Draw stairs or an elevator joining two floors (plan units; rotation clockwise on screen). */
  addFloorLink: (spec: {
    kind: 'stair' | 'elevator';
    from?: string | number;
    to?: string | number;
    x: number;
    y: number;
    width?: number;
    length?: number;
    rotationDeg?: number;
  }): Promise<EditReply & { note?: string; created?: number[] }> => ipcRenderer.invoke('plan:floor-link-add', spec),
  linkFloors: (id: number, kind: 'stair' | 'elevator', from: string | number, to: string | number | null): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:floor-link', id, kind, from, to),
  /** Where lights are pointed (plan units; z above the floor). */
  aims: (): Promise<Array<{ id: number; x: number; y: number; z: number }>> => ipcRenderer.invoke('plan:aims'),
  cableRises: (): Promise<Array<{ id: number; z: number[] }>> => ipcRenderer.invoke('plan:cable-rises'),
  setAim: (ids: number[], target: { x: number; y: number; z: number } | null): Promise<EditReply & { note?: string }> =>
    ipcRenderer.invoke('plan:set-aim', ids, target),

  selectionElevation: (
    nodeId: number,
  ): Promise<{ key: string; elevation: number; inferred: boolean } | null> =>
    ipcRenderer.invoke('plan:selection-elevation', nodeId),

  selectionElevations: (
    ids: number[],
  ): Promise<Array<{ id: number; key: string; elevation: number; inferred: boolean }>> =>
    ipcRenderer.invoke('plan:selection-elevations', ids),

  linkedSet: (
    ids: number[],
  ): Promise<Array<{ id: number; name: string; elevation: number; kind: string }>> =>
    ipcRenderer.invoke('plan:linked-set', ids),

  sightlineMarkers: (): Promise<
    Array<{ x: number; y: number; verdict: string }>
  > => ipcRenderer.invoke('plan:sightline-markers'),

  allocation: (
    owned: Array<{ name: string; quantity: number }>,
  ): Promise<{ lines: AllocationLine[]; summary: AllocationSummaryView } | null> =>
    ipcRenderer.invoke('plan:allocation', owned),

  reportExport: (
    options: ReportOptionsView,
  ): Promise<{ ok: boolean; cancelled?: boolean; reason?: string; path?: string }> =>
    ipcRenderer.invoke('plan:report-export', options),

  hangPlotExport: (): Promise<{
    ok: boolean;
    cancelled?: boolean;
    reason?: string;
    path?: string;
  }> => ipcRenderer.invoke('plan:hang-plot-export'),

  inventoryList: (
    query: string,
    department: string | null,
    category?: string | null,
  ): Promise<InventoryState> =>
    ipcRenderer.invoke('inventory:list', query, department, category ?? null),
  inventoryHealth: (): Promise<{
    total: number;
    placeable: number;
    missingOutline: number;
    listOnly: number;
    deadSymbolPaths: number;
    elevations: number;
    boxLikeOutlines: number;
    seatingReady: boolean;
    insertMatched: number;
    insertTotal: number;
    insertMissing: string[];
    issues: string[];
    ok: boolean;
  }> => ipcRenderer.invoke('inventory:health'),
  inventoryMergeStarter: (): Promise<{
    ok: boolean;
    reason?: string;
    seeded?: boolean;
    toppedUp?: number;
    items?: number;
  }> => ipcRenderer.invoke('inventory:merge-starter'),
  inventoryGetPhoto: (id: string): Promise<{ ok: boolean; reason?: string; photoDataUrl?: string | null }> =>
    ipcRenderer.invoke('inventory:get-photo', id),
  inventoryMapSymbols: (): Promise<{
    ok: boolean;
    reason?: string;
    mapped: number;
    alreadyHad: number;
    noSymbol: number;
    notDrawn: number;
    examples: Array<{ item: string; symbol: string; reason: string }>;
  }> => ipcRenderer.invoke('inventory:map-symbols'),
  inventoryImport: (): Promise<{
    ok: boolean;
    reason?: string;
    added: number;
    updated: number;
    files: number;
    inventoryName?: string;
    inventoryNames?: string[];
  } | null> => ipcRenderer.invoke('inventory:import'),
  inventoryAbsorbGear: (): Promise<{
    ok: boolean;
    reason?: string;
    added?: number;
    updated?: number;
  }> => ipcRenderer.invoke('inventory:absorb-gear'),
  inventoryExportPack: (): Promise<{
    ok: boolean;
    reason?: string;
    cancelled?: boolean;
    path?: string;
    items?: number;
    assets?: number;
  }> => ipcRenderer.invoke('inventory:export-pack'),
  inventoryImportPack: (): Promise<{
    ok: boolean;
    reason?: string;
    cancelled?: boolean;
    added?: number;
    updated?: number;
    assets?: number;
    items?: number;
  }> => ipcRenderer.invoke('inventory:import-pack'),
  inventoryAdd: (
    name: string,
    department?: string,
  ): Promise<{ ok: boolean; reason?: string; id?: string }> =>
    ipcRenderer.invoke('inventory:add', name, department),
  inventoryUpdate: (
    id: string,
    patch: {
      name?: string;
      department?: string;
      width?: number;
      height?: number;
      notes?: string;
      quantityOwned?: number | null;
      tracedIcon?: {
        paths: Array<{ points: number[]; closed: boolean }>;
        width: number;
        height: number;
      } | null;
      photoDataUrl?: string | null;
    },
  ): Promise<{ ok: boolean; reason?: string; changed?: boolean; id?: string }> =>
    ipcRenderer.invoke('inventory:update', id, patch),
  inventoryDuplicate: (
    id: string,
    name?: string,
  ): Promise<{ ok: boolean; reason?: string; id?: string }> =>
    ipcRenderer.invoke('inventory:duplicate', id, name),
  inventoryThumbnails: (
    ids: string[],
  ): Promise<Record<string, { paths: string[]; closed: boolean[]; width: number; height: number } | null>> =>
    ipcRenderer.invoke('inventory:thumbnails', ids),
  inventoryAddTraced: (payload: {
    name: string;
    width: number;
    height: number;
    paths: Array<{ points: number[]; closed: boolean }>;
    category?: string;
    notes?: string;
    department?: string;
  }): Promise<{ ok: boolean; reason?: string; id?: string }> =>
    ipcRenderer.invoke('inventory:add-traced', payload),
  inventoryRemove: (id: string): Promise<{
    ok: boolean;
    reason?: string;
    undoAvailable?: boolean;
  }> => ipcRenderer.invoke('inventory:remove', id),
  inventoryRestoreLast: (): Promise<{
    ok: boolean;
    reason?: string;
    restoredId?: string;
  }> => ipcRenderer.invoke('inventory:restore-last'),
  inventoryHarvest: (): Promise<{
    ok: boolean;
    reason?: string;
    added: number;
    updated: number;
    scanned: number;
    processed?: number;
    failed: number;
    cancelled?: boolean;
    plans: number;
    inventory: unknown;
  } | null> => ipcRenderer.invoke('inventory:harvest'),
  cancelInventoryHarvest: (): Promise<{ ok: boolean; reason?: string }> =>
    ipcRenderer.invoke('inventory:cancel-harvest'),
  onHarvestProgress: (
    fn: (p: {
      scanned: number;
      processed?: number;
      total: number;
      added: number;
      failed?: number;
      cancelled?: boolean;
    }) => void,
  ): (() => void) => {
    const handler = (
      _e: unknown,
      payload: {
        scanned: number;
        processed?: number;
        total: number;
        added: number;
        failed?: number;
        cancelled?: boolean;
      },
    ) => fn(payload);
    ipcRenderer.on('inventory:harvest-progress', handler);
    return () => ipcRenderer.removeListener('inventory:harvest-progress', handler);
  },

  inventoryPlace: (
    id: string,
    x: number,
    y: number,
    options?: PlaceMoveOverlapOptions,
  ): Promise<EditReply> => ipcRenderer.invoke('inventory:place', id, x, y, options),

  gearImport: (): Promise<GearState | null> => ipcRenderer.invoke('gear:import'),
  gearOpen: (): Promise<GearState | null> => ipcRenderer.invoke('gear:open'),
  gearNew: (): Promise<GearState | null> => ipcRenderer.invoke('gear:new'),
  gearImportPath: (path: string): Promise<GearState | null> => ipcRenderer.invoke('gear:import-path', path),
  gearOpenPath: (path: string): Promise<GearState | null> => ipcRenderer.invoke('gear:open-path', path),
  gearSave: (saveAs: boolean): Promise<{ ok: boolean; reason?: string; cancelled?: boolean; path?: string; gear?: GearState }> =>
    ipcRenderer.invoke('gear:save', saveAs),
  showGet: (): Promise<ShowLinkState> => ipcRenderer.invoke('show:get'),
  showLinkCurrent: (
    listIndex: number,
  ): Promise<{ ok: boolean; reason?: string; show?: ShowLinkState }> =>
    ipcRenderer.invoke('show:link-current', listIndex),
  gearReconcile: (listIndex: number): Promise<unknown | null> => ipcRenderer.invoke('gear:reconcile', listIndex),
  gearExportCsv: (listIndex: number): Promise<string | null> => ipcRenderer.invoke('gear:export-csv', listIndex),
  gearUpdate: (
    listIndex: number,
    itemId: string,
    patch: GearItemPatch,
  ): Promise<{ ok: boolean; reason?: string; gear?: GearState; changed?: boolean; undoAvailable?: boolean }> =>
    ipcRenderer.invoke('gear:update', listIndex, itemId, patch),
  gearRestoreLast: (): Promise<{
    ok: boolean;
    reason?: string;
    gear?: GearState;
    restoredId?: string;
  }> => ipcRenderer.invoke('gear:restore-last'),
  gearAdd: (
    listIndex: number,
    departmentId: string,
    parentId: string | null,
    description: string,
    quantity?: number,
  ): Promise<{ ok: boolean; reason?: string; gear?: GearState; createdId?: string }> =>
    ipcRenderer.invoke('gear:add', listIndex, departmentId, parentId, description, quantity ?? 1),
  gearDuplicate: (
    listIndex: number,
    itemId: string,
  ): Promise<{ ok: boolean; reason?: string; gear?: GearState; createdId?: string }> =>
    ipcRenderer.invoke('gear:duplicate', listIndex, itemId),
  gearAddDepartment: (
    listIndex: number,
    name: string,
  ): Promise<{ ok: boolean; reason?: string; gear?: GearState; createdId?: string }> =>
    ipcRenderer.invoke('gear:add-department', listIndex, name),

  onMenu: (handler: (command: string, arg?: string) => void): (() => void) => {
    const channels = [
      'menu:new',
      'menu:open',
      'menu:import-pdf',
      'menu:open-folder',
      'menu:fit',
      'menu:rotate-left',
      'menu:rotate-right',
      'menu:rotate-reset',
      'menu:labels-level',
      'menu:export-svg',
      'menu:export-dxf',
      'menu:select-all',
      'menu:settings',
      'menu:open-path',
      'menu:save',
      'menu:save-as',
      'menu:print',
      'menu:undo',
      'menu:redo',
      'menu:insert',
      'menu:insert-leaf',
      'menu:shape-wizard',
      'menu:build-stage',
      'menu:edit-walls',
      'menu:group',
      'menu:ungroup',
      'menu:palette',
      'menu:shortcuts',
      'menu:whats-new',
      'menu:guide',
      'menu:ai-draw',
      'menu:mode-browse',
      'menu:mode-place',
      'menu:mode-inspect',
      'menu:mode-setup',
      'menu:mode-draw',
      'menu:open-beside',
      'menu:new-beside',
      'menu:reload-gear',
      'menu:panels-reset',
    ];
    const listeners = channels.map((channel) => {
      const listener = (_event: IpcRendererEvent, arg?: string) => handler(channel, arg);
      ipcRenderer.on(channel, listener);
      return () => ipcRenderer.removeListener(channel, listener);
    });
    return () => listeners.forEach((off) => off());
  },

  /** Settings → AI assistants: whether the local bridge is on, and the MCP config to copy. */
  agentStatus: (): Promise<unknown> => ipcRenderer.invoke('agent:status'),
  agentPairing: (): Promise<unknown> => ipcRenderer.invoke('agent:pairing'),
  agentConnectApp: (id: string): Promise<unknown> => ipcRenderer.invoke('agent:connect-app', id),
  agentDisconnectApp: (id: string): Promise<unknown> => ipcRenderer.invoke('agent:disconnect-app', id),
  /** A user's own AI assistant changed the plan; show what it returned. */
  /** The user's assistant asked to read or build from a PDF; the window does the work. */
  onPdfAgentRequest: (
    fn: (request: { id: string; tool: string; name: string; bytes: Uint8Array; args: Record<string, unknown> }) => void,
  ): (() => void) => {
    const listener = (
      _event: IpcRendererEvent,
      request: { id: string; tool: string; name: string; bytes: Uint8Array; args: Record<string, unknown> },
    ) => fn(request);
    ipcRenderer.on('pdf:agent-request', listener);
    return () => ipcRenderer.removeListener('pdf:agent-request', listener);
  },
  pdfAgentReply: (id: string, reply: { ok: boolean; reason?: string; result?: unknown }): Promise<boolean> =>
    ipcRenderer.invoke('pdf:agent-reply', id, reply),

  /** The user's assistant asked about window state (layers, selection, view, the sheet). */
  onAgentUiRequest: (
    fn: (request: { id: string; op: string; args: Record<string, unknown> }) => void,
  ): (() => void) => {
    const listener = (_event: IpcRendererEvent, request: { id: string; op: string; args: Record<string, unknown> }) =>
      fn(request);
    ipcRenderer.on('agent:ui-request', listener);
    return () => ipcRenderer.removeListener('agent:ui-request', listener);
  },
  agentUiReply: (id: string, reply: { ok: boolean; reason?: string; result?: unknown }): void => {
    ipcRenderer.send('agent:ui-reply', id, reply);
  },

  onAgentDoc: (fn: (payload: { doc: unknown; opened: boolean }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, payload: { doc: unknown; opened: boolean }) => fn(payload);
    ipcRenderer.on('agent:doc', listener);
    return () => ipcRenderer.removeListener('agent:doc', listener);
  },

  /** Stable command catalog for agents and automation. */
  commandsList: (): Promise<
    Array<{ id: string; title: string; section: string; shortcut?: string }>
  > => ipcRenderer.invoke('command:list'),

  /** Run a structured command ID (same path as ⌘K). */
  commandsRun: (
    id: string,
  ): Promise<{ ok: boolean; id?: string; reason?: string }> =>
    ipcRenderer.invoke('command:run', id),

  /** Renderer listens for main-forwarded command invocations. */
  onCommandRun: (
    handler: (payload: { id: string; requestId: string }) => void,
  ): (() => void) => {
    const listener = (
      _event: IpcRendererEvent,
      payload: { id?: string; requestId?: string },
    ) => {
      if (!payload?.id || !payload?.requestId) return;
      handler({ id: payload.id, requestId: payload.requestId });
    };
    ipcRenderer.on('command:run', listener);
    // Lets main run a Stream Deck press that arrived while this window loaded.
    ipcRenderer.send('command:listening');
    return () => ipcRenderer.removeListener('command:run', listener);
  },

  /** Settings → Stream Deck & Loupedeck. */
  controlSurfaceStatus: (): Promise<ControlSurfaceStatus> => ipcRenderer.invoke('control-surface:status'),
  /** Whether to show the one-time "Groundplan is now VenueDraft" screen. */
  renameNotice: (): Promise<{ show: boolean }> => ipcRenderer.invoke('app:rename-notice'),

  /** Copies the VenueDraft plugin into Stream Deck and restarts Stream Deck. */
  installStreamDeckButtons: (): Promise<{
    ok: boolean;
    restarted?: boolean;
    file?: string;
    reason?: string;
    status?: ControlSurfaceStatus;
  }> => ipcRenderer.invoke('control-surface:install-stream-deck'),

  /** Saves the Loupedeck profile (.lp5) into Downloads and shows it. */
  saveLoupedeckProfile: (): Promise<{
    ok: boolean;
    files?: string[];
    reason?: string;
    status?: ControlSurfaceStatus;
  }> => ipcRenderer.invoke('control-surface:save-loupedeck-profile'),

  /** Saves every deck profile into Downloads/VenueDraft deck profiles and opens that folder. */
  saveDeckProfiles: (): Promise<{
    ok: boolean;
    folder?: string;
    streamDeck?: string[];
    loupedeck?: string[];
    reason?: string;
  }> => ipcRenderer.invoke('control-surface:save-deck-profiles'),

  /** Shows the Stream Deck plugin file in Finder / Explorer. */
  revealStreamDeckPlugin: (): Promise<{ ok: boolean; file?: string }> =>
    ipcRenderer.invoke('control-surface:reveal-stream-deck'),

  replyCommandRun: (result: {
    requestId: string;
    ok: boolean;
    id?: string;
    reason?: string;
  }): void => {
    ipcRenderer.send('command:run-result', result);
  },
};

contextBridge.exposeInMainWorld('groundplan', api);

export type GroundplanApi = typeof api;
