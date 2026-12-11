/**
 * Electron main process.
 *
 * All file parsing happens here, in Node, and only the flattened scene crosses
 * the IPC boundary — a large ballroom plan is tens of thousands of objects, and
 * shipping the raw object tree to the renderer would cost far more than the
 * draw list it turns into.
 */

import { isBrokenPipe } from './ignore-epipe.js';
import type { CableKind } from '../format/cable.js';
import {
  deleteVersion,
  listVersions,
  readVersion,
  renameVersion,
  saveVersion,
} from './version-store.js';
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, screen, shell, Menu, type MenuItemConstructorOptions } from 'electron';
import { autoUiScale, parseUiScaleMode, uiZoomFor, type UiScaleMode } from './ui-scale.js';
import { join, dirname, basename, extname, isAbsolute } from 'node:path';
import { readdir, readFile, stat, mkdir, unlink } from 'node:fs/promises';
import { existsSync, readFileSync, writeFileSync, copyFileSync, statSync, renameSync, unlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { COMMAND_LIST, isCommandId, type CommandId } from '../shell/command-ids.js';
import {
  CONTROL_URL_SCHEME,
  CONTROL_URL_SCHEMES,
  controlUrlFromArgv,
  parseControlUrl,
  type ControlContext,
  type ControlKeystroke,
  type ControlSurfaceAction,
  CONTROL_CONTEXTS,
} from '../shell/control-surface.js';
import {
  buildStreamDeckPlugin,
  installedStreamDeckPluginVersion,
  installStreamDeckPluginFolder,
  restartStreamDeck,
  saveStreamDeckProfiles,
  streamDeckRunning,
  streamDeckInstalled,
  streamDeckVersion,
  writeStreamDeckContext,
} from './stream-deck.js';
import {
  LOUPEDECK_APP_NAME,
  loadLoupedeckTiles,
  loupedeckInstalled,
  setLoupedeckTiles,
  loupedeckProfileInstalled,
  refreshLoupedeckProfiles,
  saveLoupedeckPackages,
} from './loupedeck.js';

// Electron shows a modal for every main-process uncaughtException. EPIPE from a
// closed stdout/stderr is harmless — hide that dialog if one still slips through.
{
  const showErrorBox = dialog.showErrorBox.bind(dialog);
  dialog.showErrorBox = (title, content) => {
    if (/\bEPIPE\b/.test(content) || /\bEPIPE\b/.test(title)) return;
    showErrorBox(title, content);
  };
  process.on('uncaughtException', (err) => {
    if (isBrokenPipe(err)) return;
  });
}

import { buildScene, type Scene } from '../format/scene.js';
import { collectJointItems } from '../renderer/src/item-joints.js';
import {
  claudeCodeCommand,
  connectApp,
  disconnectApp,
  FIRST_PROMPT,
  pairingStates,
  repairStalePairings,
  SERVER_NAME as PAIRING_SERVER_NAME,
  setupInstructions,
  type PairingTargetId,
} from './agent-pairing.js';
import { libraryThumbnail, symbolThumbnail, type Thumbnail } from '../format/thumbnail.js';
import { toDxf } from '../format/dxf.js';
import { applyPatch, loadSettings, saveSettings, type Settings } from './settings.js';
import { defaultColor, paintPlacedGear, setDefaultColors } from './default-colors.js';
import {
  checkForAppUpdate,
  cleanStaging,
  installAppUpdate,
  stageAppUpdate,
  stagedArchiveIntact,
  type AppUpdatePlan,
  type StagedUpdate,
} from '../update/app-update.js';
import {
  clearPendingUpdate,
  loadPendingUpdate,
  pendingStillApplies,
  savePendingUpdate,
  type PendingUpdate,
} from '../update/pending.js';
import { whatsNewBanner } from '../update/changelog.js';
import {
  applyUpdate,
  checkForUpdate,
  loadPreferences,
  savePreferences,
  shouldCheck,
  shouldInstallSilently,
  type CatalogPreferences,
} from '../catalog/service.js';
import { catalogPaths } from '../catalog/install.js';
import {
  findReleaseFolder,
  planUsbUpdate,
  readUsbSource,
  stageUsbUpdate,
} from '../update/usb-update.js';
import {
  clearReminder,
  formatReminderTime,
  loadReminder,
  msUntilReminder,
  reminderAfterLater,
  reminderAfterSchedule,
  saveReminder,
  scheduleOptions,
  shouldOfferUpdate,
} from '../update/reminder.js';
import {
  canRevert,
  clearRollback,
  loadRollback,
  planRevert,
  saveRollback,
} from '../update/rollback.js';
import { loadBuffer } from '../format/index.js';
import { findCatalogPath, loadCatalog, lookup, type Catalog } from '../format/catalog.js';
import {
  moveNode,
  deleteNode,
  duplicateNode,
  indexDocument,
  recolorNode,
  renameNode,
  rotateNode,
  rotateNodeAbout,
  rotateNodeAboutPoint,
  shapeFacing,
  nodeCentre,
  resizeNode,
  measureNode,
  orientedExtent,
  setPoints,
  flipNode,
  setLabelStyle,
  reorderChild,
  scalePlanUniform,
  type LabelStylePatch,
} from '../format/edit.js';
import { convertSegmentKind, type EditableSegmentKind } from '../format/path-edit.js';
import { arrangeMoves, type ArrangeBounds, type ArrangeMode } from '../format/arrange.js';
import { addSeating, type SeatingRequest } from '../format/seating.js';
import {
  applyTableMoves,
  autoNumberTables,
  filterTableIds,
  isChairNode,
  isTableNode,
  nearbyChairIds,
  redistributeChairsAroundTable,
  stampTableGrid,
  tableGridDeltas,
  type TableNumberOrder,
} from '../format/table-ops.js';
import {
  annotationCapabilities,
  createLabel,
  createDimension,
  formatDistance,
  setDimensionLengthAngle,
  type AnnotationCapabilities,
} from '../format/annotate.js';
import { type UnitSystem } from '../format/units.js';
import { INSERT_TREE, isInsertLeaf, type InsertBranch, type InsertLeaf } from '../inventory/insert-catalog.js';
import { UNITS_PER_FOOT, walk, type RVDocument, type RVNode } from '../format/rv.js';
import { importDetachedObject, listSymbols, importSymbol } from '../format/symbol.js';
import { snapshotPlanSelection } from '../format/plan-clipboard.js';
import {
  placeFromLibrary,
  placeGear,
  placeTracedIcon,
  parseDimensions,
  findMatchingShape,
  prefersDoorSynthesis,
} from '../format/place.js';
import { doorFacingTurn, nearestWallSnap, roomSideOf, wallSetback, wantsWallSnap } from '../format/wall-snap.js';
import { arrayGrid } from '../format/array-grid.js';
import { deriveRoom } from '../format/room.js';
import { isLibrary } from '../format/library.js';
import { verifyWritable } from '../format/write.js';
import {
  decideOverlap,
  excludeStackOnPairs,
  overlapCandidatesFromDocument,
  translateBox,
  worldAabb,
  clearanceIssues,
  type PlaceMoveOverlapOptions,
} from './overlap-check.js';
import { Session, type SideStateHooks } from './session.js';
import { findDuplicateItems, fixedCopyName } from '../format/fix-show.js';
import { canonicalPath, pathIdentity, samePath } from './paths.js';
import {
  LEGACY_APP_NAME,
  legacyBundleRenameTarget,
  planBaseName,
  resolvePlansFolder,
  resolveUserDataDir,
  VD_EXTENSION,
  vdFileName,
} from './brand.js';
import { printHtmlToPdf, printPlanToPdf, SCALES, type PrintRequest } from './print.js';
import { scheduleToCsv, scheduleSummaryCsv, entryKey, type Schedule } from '../format/schedule.js';
import { importGearPdf } from '../gear/import-pdf.js';
import { loadGearFileWithStatus, saveGearFile, GEAR_EXTENSION } from '../gear/store.js';
import {
  nextId,
  totalsFor,
  walkItems,
  locateGearItem,
  updateGearItem,
  removeGearItem,
  restoreGearItem,
  createBlankGearList,
  cloneGearItem,
  type GearList,
  type GearTotals,
  type RemovedGearItem,
} from '../gear/model.js';
import { reconcile, type ReconcileReport } from '../gear/reconcile.js';
import {
  emptyInventory,
  mergeItems,
  normaliseName,
  locateInventoryItem,
  updateInventoryItem,
  removeInventoryItem,
  restoreInventoryItem,
  departmentsOf,
  categoriesOf,
  ensureCategories,
  searchInventory,
  parseCsv,
  type Inventory,
  type InventoryItem,
  type RemovedInventoryItem,
} from '../inventory/model.js';
import { parseSpotlightInventoryXml } from '../inventory/spotlight-xml.js';
import { mapSymbols, chooseSymbol } from '../inventory/match.js';
import { fixMiniCameras, isMiniCamera, miniCameraIcon } from '../inventory/mini-camera.js';
import { resolveInventoryQuery, resolveFailureMessage } from '../inventory/resolve.js';
import {
  classify,
  CATEGORY_LABELS,
  type Category,
} from '../inventory/classify.js';
import { categoryRailGroups, departmentRailGroups } from '../inventory/groups.js';
import { loadInventory, loadInventoryWithStatus, saveInventory, inventoryPath } from '../inventory/store.js';
import { exportInventoryPack, importInventoryPack } from '../inventory/share.js';
import {
  ensureStarterInventory,
  findStarterInventoryDir,
  mergeStarterInventory,
  topUpStarterLibraries,
} from '../inventory/seed.js';
import { repairMissingOutlines, type OutlineRepairSummary } from '../inventory/repair-outlines.js';
import { inventoryHealth } from '../inventory/health.js';
import { dxfSymbolItems, readDxfSymbols } from '../inventory/dxf-symbols.js';
import { applyFullLayoutRecipe, clearGearShapes, clearSeatingShapes } from '../inventory/apply-layout.js';
import { exportLayoutRecipe } from '../inventory/export-layout-recipe.js';
import {
  deleteBankPreset,
  importLayoutKitFile,
  listLayoutKits,
  loadBankPresets,
  loadLayoutKit,
  saveBankPreset,
  saveLayoutKit,
} from '../inventory/layout-kits.js';
import { isLayoutRecipe, validateLayoutRecipe } from '../inventory/layout-recipe.js';
import { atomicWriteFile, atomicWriteJson } from './storage.js';
import {
  copyShowForSaveAs,
  linkShow,
  showFileFor,
  showLinkState,
  type ShowLinkState,
} from './show-project.js';
import {
  listRecoveries,
  readPlanRecoverySidecar,
  readRecovery,
  recoveryId,
  removeRecovery,
  writePlanRecoverySidecars,
  writeRecovery,
  type RecoveryEntry,
} from './recovery.js';
import { buildStableSchedule, setStableScheduleField } from './schedule-metadata.js';
import { createBlankPlan, ROOM_PRESETS } from '../format/blank.js';
import { buildNewRoom, type NewRoomSpec } from '../format/new-room.js';
import { planIdentity, setPlanIdentity } from '../format/plan-skeleton.js';
import { companionPathFor } from './companion-store.js';
import {
  addRoomCorner,
  addCablePath,
  addStage,
  adoptAuthoredRoom,
  adoptCompanionSnapshot,
  applySeating as applySeatingModel,
  avSummary,
  clearStage,
  clearManagedSeating,
  companionSnapshot,
  createCircularRoom,
  createPolygonalRoom,
  createRectangularRoom,
  createRoomFromSpec,
  curveRoomWall,
  curveRoomWallThrough,
  drawShape,
  dimensionOneWall,
  dimensionTheRoom,
  type WallDimensionKind,
  lengthenRoomWall,
  moveRoomCorner,
  offsetRoomWall,
  openPlanModel,
  placeScreenProjectorPair,
  placeProjection,
  type ProjectionRequest,
  placementElevations,
  placedItems,
  planAllocation,
  addLedWall,
  comparePlanWith,
  planShowBrief,
  setShowBrief,
  persistShowBrief,
  planSavedViews,
  setSavedViews,
  persistSavedViews,
  planSeatPins,
  setSeatPins,
  planCableSchedule,
  planLegend,
  planLoad,
  stageNodeIds,
  planModelView,
  resolvePlanRoom,
  planReport,
  previewSeating,
  removeRoomCorner,
  reshapeRoom,
  roundAllRoomCorners,
  roundRoomCorner,
  resetPlanModel,
  capturePlanModel,
  captureModelForUndo,
  restoreModelFromUndo,
  type PlanModelUndoState,
  restorePlanModel,
  emptyPlanModel,
  type PlanModelSnapshot,
  savePlanModel,
  scaleCompanionBackground,
  selectionElevation,
  setInstanceElevation,
  setElevations,
  elevationOverrides,
  aimOverrides,
  floorsInfo,
  floorMembership,
  editFloors,
  setActiveFloor,
  assignFloor,
  addFloorLink,
  linkFloors,
  placedIdsForFloors,
  tagNewItemsWithFloor,
  cableRises,
  setAim,
  overrideKeysById,
  rekeyOverrides,
  setPendingCeilingHeight,
  sightlineMarkers,
  updatePlanBackground,
  updateRoomMeta,
  type DrawTool,
  type ReportOptions,
  type SeatingRequestView,
} from './plan-model.js';
import { columnsView } from './columns-view.js';
import {
  addColumn,
  addColumnGrid,
  updateColumn,
  type ColumnGridSpec,
  type ColumnPatch,
  type ColumnSpec,
} from '../format/columns.js';
import { drawArc, drawArcThrough } from '../format/arc-draw.js';
import {
  dimensionAssociationPath,
  loadDimensionAssociations,
  registerDimensionAssociation,
  saveDimensionAssociations,
  updateAssociativeDimensions,
  type DimensionAssociationFile,
} from './dimension-associations.js';
import {
  applyObjectLinkFile,
  loadObjectLinks,
  objectLinkPairKey,
  objectLinksFromMap,
  objectLinksPath,
  saveObjectLinks,
  type ObjectLinkFile,
  type ObjectLinkKind,
} from './object-links.js';
import { parseCompanion } from '../format/companion.js';
import {
  addPlansToFolder,
  clonePlanFolders,
  createPlanFolder,
  emptyPlanFolders,
  loadPlanFolders,
  movePlanFolder,
  removePlanFolder,
  removePlanFromFolder,
  renamePlanFolder,
  savePlanFolders,
  transferPlans,
  updatePlanFolder,
  updatePlanMembership,
  type PlanFolder,
  type PlanFolderLibrary,
  type PlanWorkflowStatus,
} from './plan-folders.js';
import { agentBridgeStatus, startAgentBridge, stopAgentBridge, type AgentDispatch } from './agent-bridge.js';
import { createAgentDispatcher, spatialItems } from './agent-tools.js';
import { isAgentTool, type BridgeCallReply } from '../agent/protocol.js';
import { runMcpStdio } from '../agent/mcp-stdio.js';
import { installShapeCatalog } from './shape-libraries.js';
import {
  unavailableMessage,
  unavailableReason,
  volumeOf,
  volumeOnline,
  watchVolumes,
  type Unavailable,
} from './volumes.js';
import { getDefaultShapeCatalog, type ShapeCatalog } from '../format/shape-catalog.js';

/**
 * `VenueDraft --mcp`: run as the stdio MCP server an AI assistant launches.
 *
 * No window, no single-instance lock, no dock icon. The process only relays
 * tool calls to the VenueDraft the user already has open (see agent-bridge).
 * stdout carries the protocol, so stray logging goes to stderr.
 */
const MCP_MODE = process.argv.includes('--mcp');
if (MCP_MODE) {
  console.log = console.error;
  console.info = console.error;
  app.dock?.hide();
  void runMcpStdio({ version: app.getVersion() }).then(() => app.exit(0));
}

/**
 * macOS AppleDouble sidecars.
 *
 * Copying a plan onto a non-HFS volume leaves a `._Name.rv4` beside it holding
 * the resource fork. It carries a plan extension but is not a plan, so anything
 * that walks a folder has to skip it or it will try to parse 4KB of metadata.
 */
const isSidecar = (name: string): boolean => name.startsWith('._');

const PLAN_EXTENSIONS = [VD_EXTENSION, '.rv4', '.rs4', '.se4', '.ds4', '.rsd'];
const LIBRARY_EXTENSIONS = ['.add', '.stk', '.lib'];
const GEAR_EXTENSIONS = ['.pdf', '.json'];
const ALL_EXTENSIONS = [...PLAN_EXTENSIONS, ...LIBRARY_EXTENSIONS];
/** Everything the app will open when handed a path on the command line. */
const OPENABLE_EXTENSIONS = [...ALL_EXTENSIONS, ...GEAR_EXTENSIONS];
const MAX_PLAN_BYTES = 512 * 1024 * 1024;
const MAX_IMPORT_BYTES = 256 * 1024 * 1024;
const dataFileFor = (planPath: string) => `${planPath}.groundplan-data.json`;
const sha256 = (data: Uint8Array | string): string =>
  createHash('sha256').update(data).digest('hex');

/**
 * Renderer paths are capabilities, not arbitrary filesystem input. A path is
 * granted only after an OS open/save dialog, a recent-list response, a folder
 * listing, or an OS file-association event.
 *
 * Automation (CDP / `GROUNDPLAN_E2E_*`) can also grant paths under an explicit
 * root so tests do not have to drive native open sheets.
 */
const grantedPaths = new Map<string, string>();
const grantedDirectories = new Map<string, string>();
const grantPath = (path: string): string => {
  const granted = canonicalPath(path);
  const id = pathIdentity(granted);
  // Re-insert so the Map's order is "most recently granted last".
  grantedPaths.delete(id);
  grantedPaths.set(id, granted);
  scheduleGrantSave();
  return granted;
};
const grantDirectory = (path: string): string => {
  const granted = canonicalPath(path);
  const id = pathIdentity(granted);
  grantedDirectories.delete(id);
  grantedDirectories.set(id, granted);
  scheduleGrantSave();
  return granted;
};

/*
 * Grants outlive a restart.
 *
 * They used to live only in memory, so after relaunching, a file or folder the
 * user had already picked (a plan in a Plan folder, a linked background image,
 * a browsed folder) was refused with "not selected in VenueDraft" and the user
 * was sent back to a file picker: "it asks for access every time". The list
 * holds only paths the user chose through VenueDraft itself, so the renderer
 * still cannot name an arbitrary file.
 */
const MAX_SAVED_GRANTS = 500;
let grantsFile: string | null = null;
let grantSaveTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleGrantSave(): void {
  if (!grantsFile || grantSaveTimer) return;
  grantSaveTimer = setTimeout(() => {
    grantSaveTimer = null;
    saveGrantsNow();
  }, 500);
}

function saveGrantsNow(): void {
  if (!grantsFile) return;
  const newest = (values: Iterable<string>) => [...values].slice(-MAX_SAVED_GRANTS);
  try {
    writeFileSync(
      grantsFile,
      JSON.stringify(
        { version: 1, files: newest(grantedPaths.values()), folders: newest(grantedDirectories.values()) },
        null,
        1,
      ),
      { mode: 0o600 },
    );
  } catch (error) {
    console.error('[groundplan] could not save file access list:', error);
  }
}

function loadSavedGrants(file: string): void {
  grantsFile = file;
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { files?: unknown; folders?: unknown };
    const strings = (value: unknown) =>
      Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
    for (const path of strings(saved.files).slice(-MAX_SAVED_GRANTS)) {
      const granted = canonicalPath(path);
      grantedPaths.set(pathIdentity(granted), granted);
    }
    for (const path of strings(saved.folders).slice(-MAX_SAVED_GRANTS)) {
      const granted = canonicalPath(path);
      grantedDirectories.set(pathIdentity(granted), granted);
    }
  } catch {
    /* first launch, or an unreadable list: start empty */
  }
}

/** True when Electron was started for UI automation / CDP scripts. */
function e2eAutomationEnabled(): boolean {
  return (
    process.env.GROUNDPLAN_E2E === '1' ||
    Boolean(process.env.GROUNDPLAN_E2E_SAVE_PATH?.trim()) ||
    Boolean(process.env.GROUNDPLAN_E2E_SAVE_DIR?.trim()) ||
    Boolean(process.env.GROUNDPLAN_E2E_IMPORT_PATH?.trim()) ||
    Boolean(process.env.GROUNDPLAN_E2E_GRANT_ROOT?.trim())
  );
}

/**
 * Roots where automation may grant paths without a native dialog.
 * Defaults to the E2E save directory / Downloads when E2E mode is on.
 */
function e2eGrantRoots(): string[] {
  const roots: string[] = [];
  const explicit = process.env.GROUNDPLAN_E2E_GRANT_ROOT?.trim();
  if (explicit) roots.push(canonicalPath(explicit));
  const saveDir = process.env.GROUNDPLAN_E2E_SAVE_DIR?.trim();
  if (saveDir) roots.push(canonicalPath(saveDir));
  const savePath = resolveE2eSavePath();
  if (savePath) roots.push(canonicalPath(dirname(savePath)));
  const importPath = process.env.GROUNDPLAN_E2E_IMPORT_PATH?.trim();
  if (importPath) roots.push(canonicalPath(dirname(importPath)));
  if (e2eAutomationEnabled() && roots.length === 0) {
    try {
      roots.push(canonicalPath(join(app.getPath('downloads'))));
    } catch {
      /* app not ready yet */
    }
  }
  return [...new Set(roots)];
}

function e2ePathAllowed(candidate: string): boolean {
  if (process.env.GROUNDPLAN_E2E_ALLOW_ANY === '1') return true;
  const listed = process.env.GROUNDPLAN_E2E_GRANT_PATHS?.trim();
  if (listed) {
    for (const entry of listed.split(/[:\n]/).map((s) => s.trim()).filter(Boolean)) {
      if (pathIdentity(canonicalPath(entry)) === pathIdentity(candidate)) return true;
    }
  }
  if (!e2eAutomationEnabled()) return false;
  const id = pathIdentity(candidate);
  return e2eGrantRoots().some((root) => {
    const rootId = pathIdentity(root);
    return id === rootId || id.startsWith(`${rootId}/`) || id.startsWith(`${rootId}\\`);
  });
}

/** Grant a path when E2E policy allows it; otherwise require a prior grant. */
const requireGrantedPath = (path: unknown, extensions?: readonly string[]): string => {
  if (typeof path !== 'string' || !path.trim()) throw new Error('a valid file path is required');
  const candidate = canonicalPath(path);
  let granted = grantedPaths.get(pathIdentity(candidate));
  if (!granted && e2ePathAllowed(candidate) && existsSync(candidate)) {
    granted = grantPath(candidate);
  }
  if (!granted) throw new Error('that file was not selected in VenueDraft');
  if (extensions && !extensions.includes(extname(granted).toLowerCase())) {
    // `.gear.json` reports ext `.json` — also accept when the full suffix matches.
    const lower = granted.toLowerCase();
    const ok = extensions.some(
      (ext) => lower.endsWith(ext.toLowerCase()) || extname(granted).toLowerCase() === ext.toLowerCase(),
    );
    if (!ok) throw new Error('that file type is not supported for this action');
  }
  return granted;
};
const requireGrantedDirectory = (path: unknown): string => {
  if (typeof path !== 'string' || !path.trim()) throw new Error('a valid folder is required');
  const candidate = canonicalPath(path);
  let granted = grantedDirectories.get(pathIdentity(candidate));
  if (!granted && e2ePathAllowed(candidate)) {
    granted = grantDirectory(candidate);
  }
  if (!granted) throw new Error('that folder was not selected in VenueDraft');
  return granted;
};

async function enforceFileSize(path: string, maximum: number): Promise<void> {
  const info = await stat(path);
  if (!info.isFile()) throw new Error('the selected path is not a file');
  if (info.size > maximum) {
    throw new Error(`the selected file is too large (${Math.ceil(info.size / 1024 / 1024)} MB)`);
  }
}

/** What "Reload gear and shapes" found. */
export interface ReloadShapesResult {
  /** Library shape definitions now loaded. */
  shapes: number;
  /** The redrawn plan, or null when no plan is open in that window. */
  doc: OpenResult | null;
  /** Items the plan names that no loaded library defines. */
  unresolved: Array<{ name: string; count: number }>;
}

export interface OpenResult {
  path: string;
  name: string;
  container: string;
  repaired: boolean;
  byteLength: number;
  warnings: number;
  warningSamples: string[];
  scene: Scene;
  /**
   * Whether this file can be saved.
   *
   * Only files that re-serialize to exactly their original bytes are editable.
   * Anything else is opened read-only, because saving a file the parser does
   * not fully reproduce could silently lose data.
   */
  editable: boolean;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  revision: number;
  recovered: boolean;
  dimensionWarning?: string;
  annotationCapabilities: AnnotationCapabilities;
  /** Trailer show identity (venue / event / date / contact), when present. */
  identity?: { date: string; venue: string; event: string; contact: string };
  /** True when an authored room outline with at least three walls exists. */
  hasRoom: boolean;
}

/** Details of the currently selected object, for the properties panel. */
export interface SelectionInfo {
  nodeId: number;
  cls: string;
  name?: string;
  text?: string;
  color?: number;
  canDelete: boolean;
  canRelabel: boolean;
  widthUnits: number;
  heightUnits: number;
  /** Centre of the object's bounds, in logical units. */
  x: number;
  y: number;
  /**
   * Absolute placement angle in degrees when the file stores one (RVShape).
   * Null for free geometry that only supports relative rotate-by.
   */
  angleDegrees: number | null;
  /** Actual chairs linked to, or spatially associated with, this table. */
  chairsAround?: number;
  /** Saved typography for an RVLabel. */
  textStyle?: {
    family: string;
    size: number;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strikeOut: boolean;
    angleDegrees: number;
  };
  /** Writable geometry belonging to this object, expressed in plan coordinates. */
  pointPaths: Array<{
    nodeId: number;
    cls: string;
    closed: boolean;
    canEdit: boolean;
    reason?: string;
    points: Array<{
      index: number;
      x: number;
      y: number;
      role: 'anchor' | 'control';
    }>;
  }>;
  /** Present when the selection is a dimension line. */
  dimension?: {
    length: number;
    angleDegrees: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  };
}

/** The gear lists currently loaded, with their totals. */
export interface GearState {
  path?: string;
  dirty: boolean;
  notice?: string;
  lists: GearList[];
  totals: GearTotals[];
}

export interface DirectoryEntry {
  path: string;
  name: string;
  extension: string;
  size: number;
  modified: number;
}

let mainWindow: BrowserWindow | null = null;
/** Allows a close to continue after the unsaved-work prompt has been accepted. */
let closeConfirmed = false;
/** Fires when a previously scheduled application update is due. */
let scheduledUpdateTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * An update downloaded and checked with "Install now, restart later". It goes
 * in when the app quits (will-quit), or at the next launch if it never got to.
 */
let pendingInstall: PendingUpdate | null = null;
let installingOnQuit = false;
/** Prevents overlapping update prompts while one is already on screen. */
let appUpdatePromptOpen = false;
let rendererReady = false;
let pendingOpenPath: string | null = null;
export interface RecentFile {
  path: string;
  name: string;
  folder: string;
  extension: string;
  size: number;
  modified: number;
  openedAt: number;
  /**
   * Set when the file can't be opened right now. Recents on an unplugged
   * drive stay listed (greyed out) instead of being forgotten.
   */
  unavailable?: Unavailable;
  /** Plain-language reason, e.g. "Connect SanDisk to open this plan". */
  unavailableMessage?: string;
}

export interface PlanFolderPlan {
  folderId: string;
  path: string;
  name: string;
  sourceFolder: string;
  extension: string;
  size: number;
  modified: number;
  missing: boolean;
  /** Why it's missing: an unplugged drive is not the same as a deleted file. */
  unavailable?: Unavailable;
  unavailableMessage?: string;
  addedAt: string;
  status: PlanWorkflowStatus;
  starred: boolean;
  note?: string;
}

export interface PlanFolderState {
  folders: PlanFolder[];
  plans: PlanFolderPlan[];
  notice?: string;
}

let recentFiles: string[] = [];
let recentOpenedAt = new Map<string, number>();
/** Recents live beside the inventory so they survive a quit. */
let recentsFile = '';
let recentTimesFile = '';
let planFoldersFile = '';
let planFolders = emptyPlanFolders();
let planFolderNotice: string | undefined;
let planFolderMutation = Promise.resolve();

function mutatePlanFolders<T>(run: (next: PlanFolderLibrary) => T): Promise<T> {
  const task = planFolderMutation.then(async () => {
    const next = clonePlanFolders(planFolders);
    const result = run(next);
    await savePlanFolders(planFoldersFile, next);
    planFolders = next;
    return result;
  });
  planFolderMutation = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}

async function planFolderState(): Promise<PlanFolderState> {
  await planFolderMutation;
  const plans: PlanFolderPlan[] = [];
  for (const membership of planFolders.memberships) {
    try {
      const info = await stat(membership.path);
      if (!info.isFile()) throw new Error('not a file');
      grantPath(membership.path);
      plans.push({
        folderId: membership.folderId,
        path: membership.path,
        name: basename(membership.path),
        sourceFolder: basename(dirname(membership.path)),
        extension: extname(membership.path).replace(/^\./, '').toUpperCase(),
        size: info.size,
        modified: info.mtimeMs,
        missing: false,
        addedAt: membership.addedAt,
        status: membership.status ?? 'active',
        starred: membership.starred === true,
        note: membership.note,
      });
    } catch (error) {
      const unavailable = unavailableReason(membership.path, error);
      plans.push({
        folderId: membership.folderId,
        path: membership.path,
        name: basename(membership.path),
        sourceFolder: basename(dirname(membership.path)),
        extension: extname(membership.path).replace(/^\./, '').toUpperCase(),
        size: 0,
        modified: 0,
        missing: true,
        unavailable,
        unavailableMessage: unavailableMessage(membership.path, unavailable),
        addedAt: membership.addedAt,
        status: membership.status ?? 'active',
        starred: membership.starred === true,
        note: membership.note,
      });
    }
  }
  return {
    folders: [...planFolders.folders].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true }),
    ),
    plans: plans.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    notice: planFolderNotice,
  };
}

async function loadRecents(): Promise<void> {
  try {
    const parsed = JSON.parse(await readFile(recentsFile, 'utf8'));
    if (Array.isArray(parsed)) {
      // A short-lived development build wrote objects here. Recover those
      // without abandoning the original string array that older installs read.
      recentFiles = parsed.flatMap((entry): string[] => {
        if (typeof entry === 'string') return [entry];
        if (
          entry &&
          typeof entry === 'object' &&
          typeof entry.path === 'string' &&
          typeof entry.openedAt === 'number'
        ) {
          recentOpenedAt.set(entry.path, entry.openedAt);
          return [entry.path];
        }
        return [];
      });
    }
  } catch {
    // No recents yet, or the file is unreadable — start empty.
  }
  try {
    const parsed = JSON.parse(await readFile(recentTimesFile, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      for (const [path, timestamp] of Object.entries(parsed)) {
        if (typeof timestamp === 'number') recentOpenedAt.set(path, timestamp);
      }
    }
  } catch {
    // Last-opened context is optional; bare paths still render correctly.
  }
  // Rewrites the one experimental object format as the backward-compatible
  // string list immediately, before an older installed build is relaunched.
  persistRecents();
  persistRecentTimes();
}

let recentsWrite = Promise.resolve();
function queueRecentWrite(path: string, value: unknown): void {
  recentsWrite = recentsWrite
    .catch(() => undefined)
    .then(() =>
      atomicWriteJson(path, value, {
        backupPath: existsSync(path) ? `${path}.bak` : undefined,
      }),
    )
    .catch((error) => console.error(`[groundplan] could not persist ${basename(path)}:`, error));
}

function persistRecents(): void {
  queueRecentWrite(recentsFile, [...recentFiles]);
}

function persistRecentTimes(): void {
  queueRecentWrite(recentTimesFile, Object.fromEntries(recentOpenedAt));
}

/**
 * A plan path passed on the command line.
 *
 * Windows file associations launch the app this way, and it also makes
 * `groundplan plan.rv4` work from a terminal on both platforms. macOS instead
 * delivers an `open-file` event, handled separately below.
 */
function pathFromArgv(argv: string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (arg.startsWith('-')) continue;
    if (!OPENABLE_EXTENSIONS.includes(extname(arg).toLowerCase())) continue;
    if (existsSync(arg)) return arg;
  }
  return null;
}

/**
 * Queues an OS file-open request until the renderer has installed its listener.
 *
 * Finder can deliver `open-file` before a slow inventory migration or window
 * load finishes. A fixed timer loses that request on slower machines.
 */
/** Set once startup has created the first window. */
let startupWindowCreated = false;

function dispatchOpenPath(path: string): void {
  const granted = grantPath(path);
  if (
    mainWindow &&
    !mainWindow.isDestroyed() &&
    rendererReady &&
    !mainWindow.webContents.isDestroyed()
  ) {
    mainWindow.webContents.send('menu:open-path', granted);
    return;
  }
  // VenueDraft edits one document at a time, so the latest explicit OS request
  // is the one the newly ready window should present.
  pendingOpenPath = granted;
}

function flushPendingOpenPath(): void {
  if (!pendingOpenPath || !mainWindow || mainWindow.isDestroyed() || !rendererReady) return;
  const path = pendingOpenPath;
  pendingOpenPath = null;
  mainWindow.webContents.send('menu:open-path', path);
}

function rememberRecent(path: string): void {
  path = grantPath(path);
  const identity = pathIdentity(path);
  const i = recentFiles.findIndex((entry) => pathIdentity(entry) === identity);
  if (i !== -1) recentFiles.splice(i, 1);
  recentFiles.unshift(path);
  recentOpenedAt.set(path, Date.now());
  if (recentFiles.length > 15) {
    for (const removed of recentFiles.splice(15)) recentOpenedAt.delete(removed);
  }
  app.addRecentDocument(path);
  persistRecents();
  persistRecentTimes();
}

/** Symbol sources are parsed once and reused for every placement. */
const symbolCache = new Map<string, ReturnType<typeof loadBuffer>['document']>();

/**
 * Flattened scenes for the plans symbols are taken from.
 *
 * Building one costs real time on a large plan, and dozens of inventory items
 * usually come from the same file, so previews would otherwise rebuild the same
 * scene over and over.
 */
const symbolSceneCache = new Map<string, Scene>();
const thumbnailCache = new Map<string, Thumbnail | null>();

/** Catalogues are cached per file — reparsing the Jet database per plan is waste. */
const catalogCache = new Map<string, Catalog | null>();

function catalogFor(planPath: string): Catalog | null {
  const found = findCatalogPath(planPath);
  if (!found) return null;
  if (!catalogCache.has(found)) {
    try {
      catalogCache.set(found, loadCatalog(found));
    } catch {
      // A missing or unreadable catalogue only costs category labels.
      catalogCache.set(found, null);
    }
  }
  return catalogCache.get(found) ?? null;
}

/** The document currently active. Other open plans are represented by renderer tabs. */
let session: Session | null = null;

/**
 * Keeps only the candidates that share a floor with `ids` (or, for new items,
 * the floor being edited). Every candidate passes on a one-floor plan.
 */
function onSameFloor<T extends { id: number }>(candidates: T[], ids: Iterable<number> | null): T[] {
  const membership = session ? floorMembership(session) : null;
  if (!membership) return candidates;
  const mine = new Set<string>();
  if (ids) for (const id of ids) for (const f of membership.floors.get(id) ?? []) mine.add(f);
  if (!mine.size && membership.active) mine.add(membership.active);
  if (!mine.size) return candidates;
  return candidates.filter((c) => {
    const theirs = membership.floors.get(c.id);
    return !theirs || [...theirs].some((f) => mine.has(f));
  });
}
/**
 * True when the plan file reached disk but a VenueDraft sidecar (companion,
 * dimensions, object links, or schedule) did not. Treated as dirty for
 * discard/quit so that data is not silently lost.
 */
let planSidecarPending = false;
/** Stage↔stairs and grouped items so move/delete/duplicate keep them together. */
let objectLinks = new Map<number, number[]>();
let objectLinkKinds = new Map<string, ObjectLinkKind>();
/** Last auto-number labels so re-running replace numbers instead of stacking. */
let lastTableNumberLabelIds: number[] = [];

function snapshotObjectLinks(): ObjectLinkFile {
  return objectLinksFromMap(objectLinks, objectLinkKinds);
}

function linkObjects(a: number, b: number, kind: ObjectLinkKind = 'stage-stairs'): void {
  const add = (from: number, to: number) => {
    const list = objectLinks.get(from) ?? [];
    if (!list.includes(to)) list.push(to);
    objectLinks.set(from, list);
  };
  add(a, b);
  add(b, a);
  const key = objectLinkPairKey(a, b);
  const existing = objectLinkKinds.get(key);
  // Stage↔stairs is the stronger bond; do not overwrite it with a furniture group.
  if (existing === 'stage-stairs') return;
  if (existing === 'stack-on' && kind === 'group') return;
  objectLinkKinds.set(key, kind);
  scheduleObjectLinkPersist();
}

function unlinkObjects(a: number, b: number, kind?: ObjectLinkKind): boolean {
  const key = objectLinkPairKey(a, b);
  if (kind && objectLinkKinds.get(key) !== kind) return false;
  const drop = (from: number, to: number) => {
    const list = (objectLinks.get(from) ?? []).filter((id) => id !== to);
    if (list.length) objectLinks.set(from, list);
    else objectLinks.delete(from);
  };
  drop(a, b);
  drop(b, a);
  objectLinkKinds.delete(key);
  return true;
}

function expandLinkedIds(ids: number[]): number[] {
  const out = new Set(ids);
  const queue = [...ids];
  while (queue.length) {
    const id = queue.pop()!;
    for (const partner of objectLinks.get(id) ?? []) {
      if (out.has(partner)) continue;
      out.add(partner);
      queue.push(partner);
    }
  }
  return [...out];
}

/**
 * Chairs that belong to the tables among `ids`: linked chairs, else chairs
 * set around the table that sit nearer to it than to any other table. Chairs
 * already in `ids` are left as they are.
 */
function chairsOfTables(s: Session, ids: number[]): number[] {
  const picked = new Set(ids);
  const tables = [...s.index.byId.values()].filter((n) => isTableNode(n));
  if (!tables.length) return [];
  const centres = new Map<number, { x: number; y: number }>();
  for (const t of tables) {
    const c = nodeCentre(t);
    if (c) centres.set(t.id, c);
  }
  const out = new Set<number>();
  for (const id of ids) {
    const table = s.index.byId.get(id);
    if (!table || !isTableNode(table)) continue;
    const linked = (objectLinks.get(id) ?? []).filter((c) => {
      const n = s.index.byId.get(c);
      return n != null && isChairNode(n);
    });
    const near = linked.length ? linked : nearbyChairIds(s.loaded.document, id);
    for (const chairId of near) {
      if (picked.has(chairId)) continue;
      const chair = s.index.byId.get(chairId);
      const at = chair ? nodeCentre(chair) : null;
      if (!at) continue;
      if (!linked.length) {
        // Nearest table wins, so a tight banquet layout never takes a
        // neighbour's chairs along.
        let best = id;
        let bestD = Infinity;
        for (const [tid, c] of centres) {
          const d = Math.hypot(c.x - at.x, c.y - at.y);
          if (d < bestD) {
            bestD = d;
            best = tid;
          }
        }
        if (best !== id) continue;
      }
      out.add(chairId);
    }
  }
  return [...out];
}

type EditRunResult = {
  ok: boolean;
  reason?: string;
  text?: string;
  created?: number[];
  placed?: number;
  method?: 'matched' | 'library' | 'symbol' | 'traced' | 'synthesized' | 'box';
  overlaps?: Array<{ id: number; name: string; area: number; fraction: number }>;
  suggested?: { x: number; y: number };
  numbered?: number;
  seats?: number;
  tableIds?: number[];
  labelIds?: number[];
  chairIds?: number[];
};

function findDocNode(doc: RVDocument, id: number): RVNode | null {
  for (const node of walk(doc)) {
    if (node.id === id) return node;
  }
  return null;
}

/**
 * After a successful place inside applyEdit: block, nudge, or allow overlap.
 * Returning ok:false rolls the place back via applyEdit.
 */
/** The "turn while placing" angle from place options, in radians (0 when unset). */
function placementTurnRadians(options?: PlaceMoveOverlapOptions): number {
  const degrees = options?.rotate;
  if (typeof degrees !== 'number' || !Number.isFinite(degrees)) return 0;
  const wrapped = ((degrees % 360) + 360) % 360;
  return wrapped === 0 ? 0 : (wrapped * Math.PI) / 180;
}

/** Paints newly placed gear in its kind's default colour (Settings → Default colours). */
function paintNew(s: Session, result: EditRunResult, name: string): EditRunResult {
  if (result.ok) paintPlacedGear(s.loaded.document, result.created, name);
  return result;
}

function settlePlacedOverlap(
  doc: RVDocument,
  result: EditRunResult,
  placeAt: { x: number; y: number },
  options?: PlaceMoveOverlapOptions,
): EditRunResult {
  if (!result.ok || !result.created?.length) return result;
  const created = result.created;
  const exclude = new Set<number>(created);
  for (const id of created) {
    for (const partner of expandLinkedIds([id])) exclude.add(partner);
  }
  let others = onSameFloor(overlapCandidatesFromDocument(doc, { excludeIds: exclude }), null);
  others = excludeStackOnPairs(created, others, objectLinkKinds);

  for (const id of created) {
    const node = findDocNode(doc, id);
    if (!node) continue;
    const subject = worldAabb(node);
    if (!subject) continue;
    const subjectName = shapeCatalogueName(node);
    const decision = decideOverlap(subject, others, placeAt, { ...options, subjectName });
    if (!decision.ok) {
      return {
        ok: false,
        reason: decision.reason,
        overlaps: decision.overlaps,
        suggested: decision.suggested,
      };
    }
    if (decision.nudge) {
      for (const cid of created) {
        const placed = findDocNode(doc, cid);
        if (placed) moveNode(doc, placed, decision.nudge.dx, decision.nudge.dy);
      }
      return {
        ...result,
        text: result.text ?? `Nudged ${decision.nudge.direction} to clear overlap`,
      };
    }
  }
  return result;
}

/** Shared move/move-to overlap gate; mutates dx/dy when nudging. */
function resolveMoveDelta(
  doc: RVDocument,
  nodeId: number,
  dx: number,
  dy: number,
  options?: PlaceMoveOverlapOptions,
): EditRunResult & { dx: number; dy: number } {
  const node = findDocNode(doc, nodeId) ?? null;
  if (!node) return { ok: false, reason: 'object no longer exists', dx, dy };
  if (dx === 0 && dy === 0) return { ok: true, dx, dy };

  const movers = new Set(expandLinkedIds([nodeId]));
  const primary = worldAabb(node);
  if (!primary) return { ok: true, dx, dy };

  const subject = translateBox(primary, dx, dy);
  let others = onSameFloor(overlapCandidatesFromDocument(doc, { excludeIds: movers }), [nodeId]);
  others = excludeStackOnPairs([nodeId], others, objectLinkKinds);
  const centre = {
    x: (primary.minX + primary.maxX) / 2 + dx,
    y: (primary.minY + primary.maxY) / 2 + dy,
  };
  const decision = decideOverlap(subject, others, centre, {
    ...options,
    subjectName: shapeCatalogueName(node),
  });
  if (!decision.ok) {
    return {
      ok: false,
      reason: decision.reason,
      overlaps: decision.overlaps,
      suggested: decision.suggested,
      dx,
      dy,
    };
  }
  if (decision.nudge) {
    return {
      ok: true,
      dx: dx + decision.nudge.dx,
      dy: dy + decision.nudge.dy,
      text: `Nudged ${decision.nudge.direction} to clear overlap`,
    };
  }
  return { ok: true, dx, dy };
}

function clearObjectLinks(): void {
  objectLinks.clear();
  objectLinkKinds.clear();
  lastTableNumberLabelIds = [];
}

function pruneObjectLinks(removed: Iterable<number>): void {
  for (const id of removed) {
    const partners = objectLinks.get(id) ?? [];
    objectLinks.delete(id);
    for (const partner of partners) {
      objectLinkKinds.delete(objectLinkPairKey(id, partner));
      const list = (objectLinks.get(partner) ?? []).filter((x) => x !== id);
      if (list.length) objectLinks.set(partner, list);
      else objectLinks.delete(partner);
    }
  }
  scheduleObjectLinkPersist();
}

function shapeCatalogueName(node: RVNode): string {
  return (
    node.labels.find(
      (l) => !/^(Arial|Times|Courier|Helvetica|Tahoma|Verdana|Symbol)/i.test(l),
    ) ?? node.cls
  );
}

let objectLinkWrite: Promise<void> = Promise.resolve();

function scheduleObjectLinkPersist(): void {
  const s = session;
  if (!s) return;
  const snapshot = snapshotObjectLinks();
  objectLinkWrite = objectLinkWrite
    .catch(() => undefined)
    .then(async () => {
      await saveObjectLinks(s.path, snapshot);
      // A successful flush clears only the links half of a pending state when
      // the session is otherwise clean — full clears happen on plan save.
    })
    .catch((error) => {
      planSidecarPending = true;
      if (session === s) schedulePlanRecovery(s);
      console.error('[groundplan] could not save object links:', error);
    });
}

/**
 * What an undo step keeps besides the drawing itself.
 *
 * Grouped and stacked items, dimension links, and the room / seating / stage
 * model all live beside the `.rv4`. Undo used to rewind only the drawing, so
 * undoing a room edit left the Room panel on the new shape (and the next room
 * edit redrew it), and Group, Stack or an elevation could not be undone at all.
 */
interface UndoSideState {
  dimensions: DimensionAssociationFile;
  links: ObjectLinkFile;
  tableNumberLabelIds: number[];
  model: PlanModelUndoState;
}

/** What the last undo, redo or rollback changed beside the drawing. */
let sideRestored: { links: boolean; model: boolean } | null = null;

const undoSideState: SideStateHooks = {
  capture: (): UndoSideState => ({
    dimensions: cloneDimensionAssociations(),
    links: snapshotObjectLinks(),
    tableNumberLabelIds: [...lastTableNumberLabelIds],
    model: captureModelForUndo(),
  }),
  restore: (raw) => {
    const saved = raw as UndoSideState;
    dimensionAssociations = structuredClone(saved.dimensions);
    const links = JSON.stringify(snapshotObjectLinks()) !== JSON.stringify(saved.links);
    applyObjectLinkFile(saved.links, objectLinks, objectLinkKinds);
    lastTableNumberLabelIds = [...saved.tableNumberLabelIds];
    const model = restoreModelFromUndo(saved.model);
    sideRestored = {
      links: links || !!sideRestored?.links,
      model: model || !!sideRestored?.model,
    };
  },
};

/**
 * Writes the side files an undo, redo or rollback changed.
 *
 * Links and dimension links are always kept on disk as they are edited, so
 * they follow straight away. The room model is written only when the drawing
 * is back to what is on disk: otherwise the plan is unsaved and Save writes
 * both together, so the sidecar never describes a room the file does not have.
 */
function persistRestoredSide(s: Session): void {
  const restored = sideRestored;
  sideRestored = null;
  if (!restored) return;
  if (restored.links) scheduleObjectLinkPersist();
  if (restored.model && !s.dirty) {
    void savePlanModel(s.path, s.savedArchiveBody()).catch((error) => {
      planSidecarPending = true;
      if (session === s) schedulePlanRecovery(s);
      console.error('[groundplan] could not save the room model after undo:', error);
    });
  }
}

/** After undo or redo: re-fit linked dimensions and write what changed. */
function afterHistoryStep(s: Session): void {
  const updated = updateAssociativeDimensions(s.loaded.document, s.index, dimensionAssociations);
  if (updated > 0) s.refresh();
  persistDimensionAssociations(s.path);
  persistRestoredSide(s);
  schedulePlanRecovery(s);
}

async function restoreObjectLinks(planPath: string): Promise<string | undefined> {
  const loaded = await loadObjectLinks(planPath);
  applyObjectLinkFile(loaded.file, objectLinks, objectLinkKinds);
  // Drop pairs whose objects no longer exist in the open document.
  if (session) {
    const alive = new Set(session.index.byId.keys());
    const stale: number[] = [];
    for (const id of objectLinks.keys()) {
      if (!alive.has(id)) stale.push(id);
    }
    if (stale.length) pruneObjectLinks(stale);
  }
  return loaded.warning;
}

interface PlanObjectClipboard {
  source: RVDocument;
  nodes: RVNode[];
  sourcePath: string;
  sourceName: string;
  /** Centre of the copied items in the source plan, for dropping at a point. */
  centre: { x: number; y: number } | null;
  /** Consecutive pastes into one plan staircase instead of landing on top of each other. */
  pasteTarget?: string;
  pasteCount: number;
}

/** Exact source-object snapshots used for copy/paste between plan tabs. */
let planObjectClipboard: PlanObjectClipboard | null = null;

/** Snapshots items of the live plan onto the clipboard every plan window shares. */
function copyPlanObjects(ids: number[]) {
  const s = session;
  if (!s) return { ok: false, reason: 'open a plan first' };
  if (!Array.isArray(ids) || ids.length === 0) return { ok: false, reason: 'select one or more items first' };
  if (ids.length > 2_000) return { ok: false, reason: 'copy up to 2,000 items at a time' };
  if (!ids.every((id) => Number.isSafeInteger(id) && id > 0)) {
    return { ok: false, reason: 'the selection is invalid' };
  }

  // Serialize and parse once so the clipboard is a snapshot. Continuing to
  // move the source objects after Copy must not silently change what Paste
  // will insert into another show.
  const source = loadBuffer(s.file(), s.path).document;
  const nodes = snapshotPlanSelection(s.loaded.document, s.index, ids, source);
  if (!nodes.length) return { ok: false, reason: 'none of the selected items can be copied' };

  planObjectClipboard = {
    source,
    nodes,
    sourcePath: s.path,
    sourceName: s.loaded.name,
    centre: selectionCentre(s, ids),
    pasteCount: 0,
  };
  // Every plan window shows what Paste would insert, not only this one.
  broadcastToPlanWindows('plan-clipboard:changed', {
    count: nodes.length,
    sourceName: s.loaded.name,
  });
  return { ok: true, count: nodes.length, sourceName: s.loaded.name, sourcePath: s.path };
}

/** Middle of the drawn extent of `ids`, in plan units. */
function selectionCentre(s: Session, ids: number[]): { x: number; y: number } | null {
  const wanted = new Set(ids);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const primitive of s.scene.primitives) {
    if (!wanted.has(primitive.selectId) && !wanted.has(primitive.nodeId)) continue;
    for (let i = 0; i + 1 < primitive.pts.length; i += 2) {
      const x = primitive.pts[i]!;
      const y = primitive.pts[i + 1]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return Number.isFinite(minX) ? { x: (minX + maxX) / 2, y: (minY + maxY) / 2 } : null;
}

/** How this person likes the application to behave. Loaded once at startup. */
let settings: Settings | null = null;

/**
 * The unit system for display and entry.
 *
 * Read synchronously from whatever has been loaded, because it is needed on
 * every readout and an await per label would be absurd. Before the settings
 * file has been read it falls back to the default, which is also what a first
 * run gets.
 */
function unitSystem(): UnitSystem {
  return settings?.drawing.units === 'metric' ? 'metric' : 'imperial';
}
let dimensionAssociations: DimensionAssociationFile = {
  format: 'groundplan-dimension-associations',
  version: 1,
  entries: [],
};
let dimensionAssociationWarning: string | undefined;
let dimensionWrite = Promise.resolve();
let planSaving = false;

const cloneDimensionAssociations = (): DimensionAssociationFile =>
  structuredClone(dimensionAssociations);


function persistDimensionAssociations(planPath: string): void {
  const snapshot = structuredClone(dimensionAssociations);
  dimensionWrite = dimensionWrite
    .catch(() => undefined)
    .then(() => saveDimensionAssociations(planPath, snapshot))
    .catch((error) => {
      planSidecarPending = true;
      if (session) schedulePlanRecovery(session);
      console.error('[groundplan] could not save dimension associations:', error);
    });
}

/** The equipment inventory, loaded once at startup and saved after each change. */
let inventory: Inventory = emptyInventory();
let inventoryFile = '';
let lastRemovedInventory: RemovedInventoryItem | null = null;
let inventoryNotice: string | undefined;
let harvestRunning = false;
let harvestCancelled = false;
let harvestCompletion = Promise.resolve();
let finishHarvest: (() => void) | null = null;
let harvestCloseRequested = false;

export interface InventoryState {
  items: Array<Omit<InventoryItem, 'photoDataUrl'> & { hasPhoto?: boolean; photoDataUrl?: never }>;
  departments: Array<{ name: string; count: number }>;
  /** The same departments under gear groups, in crew order, for the rail. */
  departmentGroups: Array<{ group: string; departments: Array<{ name: string; count: number }> }>;
  /** Category counts under gear groups, in crew order. */
  groups: Array<{
    layer: string;
    label: string;
    categories: Array<{ id: string; label: string; count: number }>;
  }>;
  total: number;
  path: string;
  notice?: string;
}

/** Slim mutate replies — the renderer re-lists; do not ship every photo again. */
function inventoryMutateOk(extra: Record<string, unknown> = {}): { ok: true } & Record<string, unknown> {
  return { ok: true, ...extra };
}

function inventoryBusyReason(): string | null {
  if (harvestRunning) return 'wait for the symbol scan to finish';
  return null;
}

function inventoryState(
  query = '',
  department: string | null = null,
  category: Category | null = null,
): InventoryState {
  // Same groups, in the same crew order, as the plan's Gear tab.
  const groups = categoryRailGroups(categoriesOf(inventory), (id) => CATEGORY_LABELS[id]);

  // Photos stay on the main-process inventory; list payloads only flag that one
  // exists so the UI can fetch it for visible rows.
  const items = searchInventory(inventory, query, department, category).map((item) => {
    const { photoDataUrl, ...rest } = item;
    return photoDataUrl ? { ...rest, hasPhoto: true as const } : rest;
  });

  return {
    items,
    departments: departmentsOf(inventory),
    departmentGroups: departmentRailGroups(inventory.items),
    groups,
    total: inventory.items.length,
    path: inventoryFile,
    notice: inventoryNotice,
  };
}

async function persistInventory(): Promise<void> {
  await saveInventory(inventoryFile, inventory);
}

function stampForPack(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

/**
 * Gives outline-less rows real geometry from the bundled starter pack, then a
 * drawn shape of the same kind. Never adds or removes rows.
 */
async function repairOutlinesFromStarter(): Promise<OutlineRepairSummary> {
  const dir = findStarterInventoryDir({ resourcesPath: process.resourcesPath, appPath: app.getAppPath() });
  let starter: { dir: string; inventory: Inventory } | null = null;
  if (dir) {
    try {
      starter = { dir, inventory: await loadInventory(join(dir, 'inventory.json')) };
    } catch {
      starter = null;
    }
  }
  return repairMissingOutlines({ inventoryFile, inventory, starter });
}

/** Folds every open gear list into the company inventory. */
async function absorbOpenGearIntoInventory(): Promise<{ added: number; updated: number } | null> {
  if (!gear) return null;

  let added = 0;
  let updated = 0;
  for (const list of gear.lists) {
    for (const department of list.departments) {
      const incoming = [];
      for (const item of walkItems({ ...list, departments: [department] })) {
        if (item.note) continue;
        const size = parseDimensions(item.description);
        incoming.push({
          name: item.description,
          department: department.name,
          quantity: item.quantity,
          width: size.source === 'parsed' ? size.width : undefined,
          height: size.source === 'parsed' ? size.height : undefined,
          sizeSource: size.source === 'parsed' ? ('parsed' as const) : ('unknown' as const),
        });
      }
      const summary = mergeItems(inventory, incoming, new Date(), {
        id: list.jobNumber
          ? `gear-job:${normaliseName(list.jobNumber)}`
          : list.sourceFingerprint
            ? `gear-source:${list.sourceFingerprint}`
            : `gear-list:${list.id ?? list.sourcePath ?? list.title}`,
        type: 'gear-pdf',
        jobId: list.id ?? list.jobNumber,
        label: list.title,
        sourcePath: list.sourcePath,
      });
      added += summary.added;
      updated += summary.updated;
    }
  }

  await persistInventory();
  return { added, updated };
}

async function maybeAutoAbsorbGear(): Promise<string | undefined> {
  settings ??= await loadSettings(app.getPath('userData'));
    setDefaultColors(settings.colors);
  if (!settings.inventory.autoAbsorbGear) return undefined;
  const summary = await absorbOpenGearIntoInventory();
  if (!summary) return undefined;
  if (!summary.added && !summary.updated) return 'Company inventory already had these lines.';
  return `Pushed to company inventory. ${summary.added} new, ${summary.updated} updated. Share an inventory pack so other computers get them.`;
}

/** The gear lists currently loaded, independent of the open plan. */
let gear: {
  lists: GearList[];
  path?: string;
  dirty: boolean;
  notice?: string;
  /** Complete-file digest used to reject overwriting an external revision. */
  savedDigest?: string;
} | null = null;
let gearSaving = false;
let lastRemovedGear:
  | { listId?: string; listIndex: number; removed: RemovedGearItem }
  | null = null;

export interface GearItemPatch {
  checked?: boolean;
  quantity?: number;
  description?: string;
  remove?: boolean;
}

function gearState(): GearState | null {
  if (!gear) return null;
  return {
    path: gear.path,
    dirty: gear.dirty,
    notice: gear.notice,
    lists: gear.lists,
    totals: gear.lists.map(totalsFor),
  };
}

let recoveryRoot = '';
let planRecoveryTimer: ReturnType<typeof setTimeout> | null = null;
let gearRecoveryTimer: ReturnType<typeof setTimeout> | null = null;
let planRecoveryWrite = Promise.resolve();
let gearRecoveryWrite = Promise.resolve();
let planRecoveryGeneration = 0;
let gearRecoveryGeneration = 0;
let activePlanRecoveryId: string | null = null;
let activeGearRecoveryId: string | null = null;

// --- plan windows ----------------------------------------------------------
//
// VenueDraft can show two (or more) plans side by side, each in its own
// window and each fully editable with its own Undo. The editing code below was
// written for one open document held in module state (`session`, the object
// links, the dimension associations, the plan model...). Rather than thread a
// document parameter through hundreds of handlers, every plan window owns a
// `PlanWindowContext` holding that state, and exactly one context is "live" in
// the module variables at a time.
//
// A request from a window whose context is not live waits until no handler is
// running and no sidecar or recovery write is pending, then the live state is
// parked into its owner's context and the caller's is restored. Handlers never
// await across a switch, so a handler always sees one document from start to
// finish. `mainWindow` is part of the swap, so replies, prompts and progress
// events go to the window whose plan they are about.

interface PlanWindowContext {
  window: BrowserWindow;
  /** The first window: the one startup, Finder opens and quit flows talk to. */
  primary: boolean;
  session: Session | null;
  planSidecarPending: boolean;
  objectLinks: Map<number, number[]>;
  objectLinkKinds: Map<string, ObjectLinkKind>;
  lastTableNumberLabelIds: number[];
  dimensionAssociations: DimensionAssociationFile;
  dimensionAssociationWarning: string | undefined;
  planSaving: boolean;
  activePlanRecoveryId: string | null;
  planModel: PlanModelSnapshot;
  /** For windows opened beside: what to show once the page has loaded. */
  initial?: { kind: 'open'; path: string } | { kind: 'new' } | { kind: 'empty' };
  closeConfirmed: boolean;
}

/** Every plan window, by webContents id. Anything else is untrusted. */
const planContexts = new Map<number, PlanWindowContext>();
/** The context whose document is in the module variables right now. */
let liveContext: PlanWindowContext | null = null;
/** Handlers currently running against the live context. */
let handlersInFlight = 0;
let idleWaiters: Array<() => void> = [];
let contextSwitch: Promise<void> | null = null;

function freshPlanContext(window: BrowserWindow, primary: boolean): PlanWindowContext {
  return {
    window,
    primary,
    session: null,
    planSidecarPending: false,
    objectLinks: new Map(),
    objectLinkKinds: new Map(),
    lastTableNumberLabelIds: [],
    dimensionAssociations: { format: 'groundplan-dimension-associations', version: 1, entries: [] },
    dimensionAssociationWarning: undefined,
    planSaving: false,
    activePlanRecoveryId: null,
    planModel: emptyPlanModel(),
    closeConfirmed: false,
  };
}

function parkLiveContext(): void {
  const ctx = liveContext;
  if (!ctx) return;
  ctx.session = session;
  ctx.planSidecarPending = planSidecarPending;
  ctx.objectLinks = objectLinks;
  ctx.objectLinkKinds = objectLinkKinds;
  ctx.lastTableNumberLabelIds = lastTableNumberLabelIds;
  ctx.dimensionAssociations = dimensionAssociations;
  ctx.dimensionAssociationWarning = dimensionAssociationWarning;
  ctx.planSaving = planSaving;
  ctx.activePlanRecoveryId = activePlanRecoveryId;
  ctx.planModel = capturePlanModel();
  // The recovery timer reads the live plan, so it must not fire once another
  // plan is live. Journal now instead: a parked plan's unsaved work is then
  // already safe if the app quits or crashes while the other window is in use.
  if (planRecoveryTimer) {
    clearTimeout(planRecoveryTimer);
    planRecoveryTimer = null;
    if (session) queuePlanRecoveryWrite(session);
  }
}

function restorePlanContext(ctx: PlanWindowContext): void {
  session = ctx.session;
  planSidecarPending = ctx.planSidecarPending;
  objectLinks = ctx.objectLinks;
  objectLinkKinds = ctx.objectLinkKinds;
  lastTableNumberLabelIds = ctx.lastTableNumberLabelIds;
  dimensionAssociations = ctx.dimensionAssociations;
  dimensionAssociationWarning = ctx.dimensionAssociationWarning;
  planSaving = ctx.planSaving;
  activePlanRecoveryId = ctx.activePlanRecoveryId;
  restorePlanModel(ctx.planModel);
  mainWindow = ctx.window.isDestroyed() ? mainWindow : ctx.window;
  liveContext = ctx;
}

function waitForIdleHandlers(): Promise<void> {
  if (handlersInFlight === 0) return Promise.resolve();
  return new Promise((resolve) => idleWaiters.push(resolve));
}

async function switchToContext(ctx: PlanWindowContext): Promise<void> {
  for (;;) {
    if (liveContext === ctx) return;
    await waitForIdleHandlers();
    // Background sidecar and journal writes captured the live session when
    // they were queued, but their error paths still touch live state.
    await Promise.allSettled([objectLinkWrite, dimensionWrite, planRecoveryWrite]);
    if (handlersInFlight !== 0) continue;
    if (ctx.window.isDestroyed()) return;
    parkLiveContext();
    restorePlanContext(ctx);
    return;
  }
}

/** Makes `ctx` live and counts a handler as running against it. */
async function enterPlanContext(ctx: PlanWindowContext): Promise<void> {
  while (liveContext !== ctx) {
    if (!contextSwitch) {
      contextSwitch = switchToContext(ctx).finally(() => {
        contextSwitch = null;
      });
    }
    await contextSwitch;
    if (ctx.window.isDestroyed()) throw new Error('that plan window has closed');
  }
  handlersInFlight++;
}

function leavePlanContext(): void {
  handlersInFlight = Math.max(0, handlersInFlight - 1);
  if (handlersInFlight === 0) {
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const resolve of waiters) resolve();
  }
}

/** Runs `work` with `ctx`'s plan live. */
async function withPlanContext<T>(ctx: PlanWindowContext, work: () => T | Promise<T>): Promise<T> {
  await enterPlanContext(ctx);
  try {
    return await work();
  } finally {
    leavePlanContext();
  }
}

function planContextFor(sender: Electron.WebContents): PlanWindowContext | null {
  if (sender.isDestroyed()) return null;
  const ctx = planContexts.get(sender.id);
  if (!ctx || ctx.window.isDestroyed()) return null;
  return ctx;
}

/** The plan window the person is looking at, for menu commands. */
function focusedPlanWindow(): BrowserWindow | null {
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && !focused.isDestroyed() && planContexts.has(focused.webContents.id)) return focused;
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

function primaryPlanContext(): PlanWindowContext | null {
  for (const ctx of planContexts.values()) if (ctx.primary && !ctx.window.isDestroyed()) return ctx;
  return null;
}

function besidePlanContexts(): PlanWindowContext[] {
  return [...planContexts.values()].filter((ctx) => !ctx.primary && !ctx.window.isDestroyed());
}

/** Paths of plans open in windows other than `except`. */
function planOpenElsewhere(path: string, except: PlanWindowContext | null): PlanWindowContext | null {
  const identity = pathIdentity(path);
  for (const ctx of planContexts.values()) {
    if (ctx === except || ctx.window.isDestroyed()) continue;
    const open = ctx === liveContext ? session : ctx.session;
    if (open && pathIdentity(open.path) === identity) return ctx;
  }
  return null;
}

/** Tells every plan window something that is not about one plan (e.g. the clipboard). */
function broadcastToPlanWindows(channel: string, ...args: unknown[]): void {
  for (const ctx of planContexts.values()) {
    if (!ctx.window.isDestroyed() && !ctx.window.webContents.isDestroyed()) {
      ctx.window.webContents.send(channel, ...args);
    }
  }
}

function notifyRecoveryChanged(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('recovery:changed');
  }
}

function cancelPlanRecoverySchedule(): void {
  planRecoveryGeneration++;
  if (planRecoveryTimer) clearTimeout(planRecoveryTimer);
  planRecoveryTimer = null;
}

function cancelGearRecoverySchedule(): void {
  gearRecoveryGeneration++;
  if (gearRecoveryTimer) clearTimeout(gearRecoveryTimer);
  gearRecoveryTimer = null;
}

function gearRecoveryKeyFor(value: typeof gear): string | null {
  if (!value) return null;
  if (value.path) return canonicalPath(value.path);
  return value.lists
    .map((list) => list.sourceFingerprint ?? list.id ?? list.jobNumber ?? list.title)
    .join('|');
}

function currentGearRecoveryKey(): string | null {
  return gearRecoveryKeyFor(gear);
}

function planNeedsRecovery(s: Session): boolean {
  return s.dirty || planSidecarPending;
}

function schedulePlanRecovery(s: Session): void {
  if (!recoveryRoot) return;
  // Never journal a lossy rewrite of a read-only / non-round-trip open.
  if (!s.editable) return;
  if (planRecoveryTimer) clearTimeout(planRecoveryTimer);
  const generation = planRecoveryGeneration;
  planRecoveryTimer = setTimeout(() => {
    planRecoveryTimer = null;
    if (generation !== planRecoveryGeneration || session !== s) return;
    queuePlanRecoveryWrite(s);
  }, 1_500);
}

/**
 * Journals the live plan now. Everything it writes is captured before this
 * returns, so the plan window can be switched while the write is in flight.
 */
function queuePlanRecoveryWrite(s: Session): void {
  if (!recoveryRoot || !s.editable) return;
  const generation = planRecoveryGeneration;
  const id = recoveryId('plan', canonicalPath(s.path));
  const needed = planNeedsRecovery(s);
  const snapshot = needed
    ? {
        file: s.file(),
        name: s.loaded.name,
        path: s.path,
        hash: s.savedFileHash,
        companion: companionSnapshot(),
        dimensions: cloneDimensionAssociations(),
        links: snapshotObjectLinks(),
      }
    : null;
  planRecoveryWrite = planRecoveryWrite
    .catch(() => undefined)
    .then(async () => {
      if (generation !== planRecoveryGeneration) return;
      if (!snapshot) {
        await removeRecovery(recoveryRoot, id);
      } else {
        await writeRecovery(
          recoveryRoot,
          'plan',
          canonicalPath(snapshot.path),
          snapshot.name,
          snapshot.file,
          snapshot.path,
          snapshot.hash,
        );
        // Journal every sidecar so room/meta/links survive a crash after the
        // plan body landed but a companion write failed (any plan extension).
        await writePlanRecoverySidecars(recoveryRoot, id, {
          companion: snapshot.companion ?? undefined,
          dimensions: snapshot.dimensions,
          links: snapshot.links,
        });
      }
      if (generation === planRecoveryGeneration) notifyRecoveryChanged();
    })
    .catch((error) => console.error('[groundplan] could not write plan recovery:', error));
}

/** Journals the gear list now instead of in 1.5 s (before an update restarts the app). */
function flushGearRecovery(): void {
  scheduleGearRecovery(true);
}

function scheduleGearRecovery(immediate = false): void {
  if (!recoveryRoot || !gear) return;
  if (gearRecoveryTimer) clearTimeout(gearRecoveryTimer);
  gearRecoveryTimer = null;
  const expected = gear;
  const key = currentGearRecoveryKey();
  if (!key) return;
  const generation = gearRecoveryGeneration;
  const write = () => {
    gearRecoveryTimer = null;
    gearRecoveryWrite = gearRecoveryWrite
      .catch(() => undefined)
      .then(async () => {
        if (generation !== gearRecoveryGeneration || gear !== expected) return;
        if (!expected.dirty) {
          await removeRecovery(recoveryRoot, recoveryId('gear', key));
        } else {
          const title = expected.lists[0]?.title ?? 'Unsaved gear list';
          const payload = {
            format: 'groundplan-gear',
            version: 2,
            lists: expected.lists,
          };
          await writeRecovery(
            recoveryRoot,
            'gear',
            key,
            title,
            `${JSON.stringify(payload, null, 2)}\n`,
            expected.path,
          );
        }
        if (generation === gearRecoveryGeneration) notifyRecoveryChanged();
      })
      .catch((error) => console.error('[groundplan] could not write gear recovery:', error));
  };
  if (immediate) write();
  else gearRecoveryTimer = setTimeout(write, 1_500);
}

/** Builds the payload the renderer renders from, annotating catalogue names. */
/**
 * Reads the bundled Room Viewer shape libraries and the user's imported ones,
 * and makes them the catalogue every plan draws its library shapes from.
 */
function loadShapeLibraries(): ShapeCatalog {
  return installShapeCatalog({
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
    userDataDir: app.getPath('userData'),
  });
}

function describe(s: Session): OpenResult {
  const catalog = catalogFor(s.path);
  if (catalog) {
    for (const item of s.scene.inventory) {
      item.category = lookup(catalog, item.name)?.category;
    }
  }

  return {
    path: s.path,
    name: s.loaded.name,
    container: s.loaded.container,
    repaired: s.loaded.repaired,
    byteLength: s.loaded.byteLength,
    warnings: s.loaded.document.warnings.length,
    warningSamples: s.loaded.document.warnings.slice(0, 5).map((w) => w.message),
    scene: s.scene,
    editable: s.editable,
    dirty: s.dirty || planSidecarPending,
    canUndo: s.canUndo(),
    canRedo: s.canRedo(),
    revision: s.revision,
    recovered: s.recovered,
    dimensionWarning: dimensionAssociationWarning,
    annotationCapabilities: annotationCapabilities(s.loaded.document),
    identity: (() => {
      const found = planIdentity(s.loaded.document);
      if (!found) return undefined;
      return {
        date: found.date,
        venue: found.venue,
        event: found.event,
        contact: found.contact,
      };
    })(),
    hasRoom: (() => {
      // Avoid planModelView on every edit reply — that walks the whole seating
      // model. A quick wall-ish primitive count is enough for chrome gating.
      if (!s.scene.roomExtent) return false;
      const wallish = s.scene.primitives.filter((p) => p.layer === 'walls' || p.layer === 'region').length;
      return wallish >= 3;
    })(),
  };
}

function restoreDimensionLinks(s: Session): void {
  if (!s.editable) return;
  if (dimensionAssociationWarning || dimensionAssociations.entries.length === 0) return;
  const updated = updateAssociativeDimensions(
    s.loaded.document,
    s.index,
    dimensionAssociations,
    true,
  );
  if (updated > 0) {
    s.refresh();
    schedulePlanRecovery(s);
  }
  // Node IDs can be repaired even when the geometry was already current.
  persistDimensionAssociations(s.path);
}

/**
 * Refuses a plan that another window already has open, and brings that window
 * forward. Two live sessions on one file would each save over the other.
 */
function refuseIfOpenElsewhere(path: string): void {
  const elsewhere = planOpenElsewhere(path, liveContext);
  if (!elsewhere) return;
  if (elsewhere.window.isMinimized()) elsewhere.window.restore();
  elsewhere.window.focus();
  throw new Error('that plan is already open in another VenueDraft window');
}

async function openPath(path: string): Promise<OpenResult> {
  if (planSaving) throw new Error('wait for the current plan save to finish');
  path = grantPath(path);
  refuseIfOpenElsewhere(path);
  await enforceFileSize(path, MAX_PLAN_BYTES);
  const buf = await readFile(path);
  clearObjectLinks();
  resetPlanModel();
  planSidecarPending = false;
  session = new Session(path, buf);
  session.sideState = undoSideState;
  const associations = await loadDimensionAssociations(path);
  dimensionAssociations = associations.file;
  dimensionAssociationWarning = associations.warning;
  restoreDimensionLinks(session);
  await openPlanModel(path, session.loaded.document, unitSystem());
  const linkWarning = await restoreObjectLinks(path);
  if (linkWarning && !dimensionAssociationWarning) {
    dimensionAssociationWarning = linkWarning;
  }
  activePlanRecoveryId = null;
  rememberRecent(path);
  return describe(session);
}

/** Runs an edit against the open document, with undo recorded. */
/**
 * Wraps every IPC handler so a thrown error reaches the user.
 *
 * `ipcRenderer.invoke` rejects when a handler throws, and almost no call site
 * awaits inside a try — so an unreadable file or a full disk showed up as a
 * button that quietly did nothing. Intent handlers keep their `{ok, reason}`
 * shape; value handlers reject so cancellation and failure stay distinct.
 */
function isSafeIpcValue(value: unknown, depth = 0): boolean {
  if (depth > 8) return false;
  if (value == null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') return value.length <= 128 * 1024 * 1024;
  if (Array.isArray(value)) {
    return value.length <= 20_000 && value.every((entry) => isSafeIpcValue(entry, depth + 1));
  }
  if (typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  return keys.length <= 2_000 && keys.every((key) => isSafeIpcValue(record[key], depth + 1));
}

/** Channels whose public contract is a discriminated `{ok, reason}` result. */
const RESULT_CHANNELS = new Set([
  'control-surface:install-stream-deck',
  'control-surface:reveal-stream-deck',
  'control-surface:save-loupedeck-profile',
  'control-surface:save-deck-profiles',
  'recovery:dismiss',
  'plan-folders:create',
  'plan-folders:rename',
  'plan-folders:update',
  'plan-folders:move',
  'plan-folders:remove',
  'plan-folders:add-files',
  'plan-folders:add-current',
  'plan-folders:remove-plan',
  'plan-folders:transfer-plans',
  'plan-folders:update-plan',
  'plan-folders:cleanup-missing',
  'edit:move',
  'edit:move-to',
  'edit:delete',
  'edit:duplicate',
  'edit:recolor',
  'edit:relabel',
  'edit:text-style',
  'edit:batch',
  'edit:repeat-across',
  'edit:array-grid',
  'edit:setback-from-wall',
  'edit:arrange',
  'edit:clipboard-copy',
  'edit:clipboard-paste',
  'edit:clipboard-status',
  'edit:group',
  'edit:ungroup',
  'edit:attach-stairs',
  'edit:attach-stack',
  'edit:detach-stack',
  'edit:point-kind',
  'inventory:map-symbols',
  'inventory:absorb-gear',
  'inventory:harvest',
  'inventory:cancel-harvest',
  'inventory:import',
  'inventory:export-pack',
  'inventory:import-pack',
  'inventory:add',
  'inventory:update',
  'inventory:duplicate',
  'inventory:remove',
  'inventory:restore-last',
  'inventory:place',
  'gear:save',
  'gear:new',
  'gear:update',
  'gear:restore-last',
  'gear:add',
  'gear:duplicate',
  'gear:add-department',
  'show:link-current',
  'plan:place-gear',
  'plan:rotate',
  'plan:resize',
  'plan:add-seating',
  'plan:set-table-seats',
  'plan:auto-number-tables',
  'plan:space-tables',
  'plan:apply-layout-recipe',
  'plan:save-layout-kit',
  'plan:save-open-as-kit',
  'plan:clear-furniture',
  'plan:import-layout-kit',
  'plan:export-layout-recipe',
  'plan:save-bank-preset',
  'plan:delete-bank-preset',
  'plan:add-label',
  'plan:add-dimension',
  'file:save',
  'file:duplicate-path',
  'schedule:set-field',
  'export:dxf',
  'print:pdf',
  'plan:room-create',
  'plan:room-create-circle',
  'plan:room-create-from-spec',
  'plan:room-create-polygon',
  'plan:room-corner-move',
  'plan:room-corner-add',
  'plan:room-corner-remove',
  'plan:room-corner-round',
  'plan:room-corners-round-all',
  'plan:room-reshape',
  'plan:room-curve',
  'plan:room-curve-through',
  'plan:room-wall-length',
  'plan:room-wall-offset',
  'plan:room-dimension',
  'plan:wall-dimension',
  'plan:load-summary',
  'plan:cable-schedule',
  'plan:show-brief',
  'plan:show-brief-set',
  'plan:saved-views',
  'plan:set-saved-views',
  'plan:seat-pins',
  'plan:set-seat-pins',
  'plan:led-wall',
  'versions:list',
  'versions:save',
  'versions:restore',
  'versions:compare',
  'versions:rename',
  'versions:delete',
  'plan:identity-set',
  'plan:seating-apply',
  'plan:stage-add',
  'plan:report-export',
  'plan:hang-plot-export',
  'plan:pull-sheet-export',
  'plan:draw',
  'plan:draw-arc',
  'plan:column-add',
  'plan:column-grid',
  'plan:column-update',
  'plan:column-delete',
  'plan:add-cable-path',
  'plan:place-av-pair',
  'plan:place-projection',
  'plan:set-elevation',
  'plan:selection-elevation',
  'plan:selection-elevations',
  'plan:set-elevations',
  'plan:elevation-overrides',
  'plan:aims',
  'plan:cable-rises',
  'plan:set-aim',
  'plan:floors-edit',
  'plan:floor-active',
  'plan:floor-assign',
  'plan:floor-link-add',
  'plan:floor-link',
  'plan:chairs-of-tables',
  'plan:check-clearance',
  'plan:linked-set',
  'plan:sightline-markers',
  'plan:background-set',
  'file:new',
  'file:discard-empty-plan',
  'command:run',
]);

/**
 * Every registered handler, by channel, wrapped exactly as IPC sees it.
 *
 * The AI-assistant bridge calls these so an assistant's edit takes the same
 * path, checks and Undo as the user's click.
 */
const ipcHandlers = new Map<string, (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>>();

const uiScaleModes = new Map<number, UiScaleMode>();
const uiScaleWatched = new Set<number>();

function applyUiScale(win: BrowserWindow): { mode: UiScaleMode; zoom: number; auto: number } {
  const mode = uiScaleModes.get(win.webContents.id) ?? 'auto';
  const { width, height } = screen.getDisplayMatching(win.getBounds()).workAreaSize;
  const content = win.getContentBounds();
  const zoom = uiZoomFor(mode, width, height, content.width, content.height);
  if (Math.abs(win.webContents.getZoomFactor() - zoom) > 0.001) win.webContents.setZoomFactor(zoom);
  return { mode, zoom, auto: autoUiScale(width, height) };
}

function handle(
  channel: string,
  listener: (event: Electron.IpcMainInvokeEvent, ...args: never[]) => unknown,
  onError?: unknown,
): void {
  const wrapped = async (event: Electron.IpcMainInvokeEvent, ...args: unknown[]): Promise<unknown> => {
    try {
      // Only VenueDraft's own plan windows may call in. Compared by
      // webContents id, so a fresh wrapper for the same page still counts.
      const ctx = planContextFor(event.sender);
      if (!ctx) {
        throw new Error('request rejected from an untrusted renderer');
      }
      if (!args.every((argument) => isSafeIpcValue(argument))) {
        throw new Error('request rejected because its payload is invalid or too large');
      }
      return await withPlanContext(ctx, () => listener(event, ...(args as never[])));
    } catch (err) {
      console.error(`[groundplan] ${channel} failed:`, err);
      if (onError !== undefined) return onError;
      const reason = err instanceof Error ? err.message : String(err);
      if (RESULT_CHANNELS.has(channel)) return { ok: false, reason };
      // Value-returning calls reject so renderer try/catch paths can distinguish
      // an actual failure from the user cancelling a native dialog.
      throw err;
    }
  };
  ipcHandlers.set(channel, wrapped);
  ipcMain.handle(channel, wrapped);
}

/**
 * Tool calls from the user's own AI assistant, run through the window's handlers.
 *
 * VenueDraft has no model and no API key; this only answers an assistant the
 * user connected themselves, and only while Settings → AI assistants is on.
 */
/**
 * The window an assistant's call is about: the one it picked with use_window or
 * open_plan_beside, else the one in front. Handlers are invoked as if that
 * window had called, so a call never edits the plan in the other window.
 */
function agentTargetWindow(): BrowserWindow | null {
  const win = agentWindowContext()?.window ?? mainWindow;
  return win && !win.isDestroyed() ? win : null;
}

const agentUiWaits = new Map<string, (reply: BridgeCallReply) => void>();

/** Asks the target window about state only it holds (layers, selection, view, sheet). */
function agentUiRequest(op: string, args: Record<string, unknown>): Promise<unknown> {
  const target = agentTargetWindow();
  if (!target) return Promise.reject(new Error('VenueDraft has no window open'));
  const id = randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      agentUiWaits.delete(id);
      reject(new Error('the window did not answer in time'));
      // A tour video plays through every saved view in real time.
    }, op === 'seat.export' ? 10 * 60_000 : op === 'trace.set' ? 60_000 : 20_000);
    agentUiWaits.set(id, (reply) => {
      clearTimeout(timer);
      agentUiWaits.delete(id);
      if (reply.ok) resolve(reply.result);
      else reject(new Error(reply.reason ?? 'the window refused'));
    });
    target.webContents.send('agent:ui-request', { id, op, args });
  });
}

ipcMain.on('agent:ui-reply', (event, id: unknown, reply: unknown) => {
  if (!planContexts.has(event.sender.id) || typeof id !== 'string') return;
  const done = agentUiWaits.get(id);
  if (done) done(reply && typeof reply === 'object' ? (reply as BridgeCallReply) : { ok: false, reason: 'no answer' });
});

/** Draws an SVG to a PNG in a hidden window, `width` pixels wide. */
async function rasterizeSvg(svg: string, width: number): Promise<Buffer> {
  const box = /viewBox="([-\d.e]+) ([-\d.e]+) ([\d.e]+) ([\d.e]+)"/.exec(svg);
  const aspect = box ? Number(box[4]) / Math.max(1, Number(box[3])) : 0.75;
  // Tall plans narrow rather than run past what a picture can usefully hold.
  const maxHeight = 2400;
  if (width * aspect > maxHeight) width = Math.max(300, Math.round(maxHeight / aspect));
  const height = Math.max(200, Math.round(width * aspect));
  const sized = svg.replace(/<svg([^>]*?) width="[^"]*" height="[^"]*"/, `<svg$1 width="${width}" height="${height}"`);
  const win = new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    enableLargerThanScreen: true,
    webPreferences: { offscreen: true, javascript: false },
  });
  win.setContentSize(width, height);
  try {
    const html =
      '<!doctype html><html><head><style>html,body{margin:0;background:#fff;overflow:hidden}svg{display:block}</style></head><body>' +
      sized +
      '</body></html>';
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise((resolve) => setTimeout(resolve, 120));
    const image = await win.webContents.capturePage({ x: 0, y: 0, width, height });
    return image.toPNG();
  } finally {
    win.destroy();
  }
}

function agentOutputPath(path: unknown, extension: string): string {
  if (typeof path !== 'string' || !path.trim()) throw new Error('path is required: a full file path');
  let target = path.trim();
  if (target.startsWith('~/')) target = join(app.getPath('home'), target.slice(2));
  if (!isAbsolute(target)) throw new Error('path must be a full path, e.g. /Users/name/Desktop/plan.pdf');
  if (extname(target).toLowerCase() !== `.${extension}`) target += `.${extension}`;
  if (!existsSync(dirname(target))) throw new Error(`the folder ${dirname(target)} does not exist`);
  return target;
}

const agentToolDispatch = createAgentDispatcher({
  invoke: async (channel, ...args) => {
    const handler = ipcHandlers.get(channel);
    const target = agentTargetWindow();
    if (!handler || !target) throw new Error('VenueDraft has no window open');
    return handler({ sender: target.webContents } as Electron.IpcMainInvokeEvent, ...args);
  },
  session: () => session,
  capturePng: async () => {
    const target = agentTargetWindow();
    if (!target) return null;
    let image = await target.webContents.capturePage();
    const { width } = image.getSize();
    if (width > 1600) image = image.resize({ width: 1600 });
    return image.toPNG();
  },
  showDoc: (doc, opened) => {
    agentTargetWindow()?.webContents.send('agent:doc', { doc, opened });
  },
  ui: agentUiRequest,
  rasterize: rasterizeSvg,
  outputPath: agentOutputPath,
  writeFile: async (path, data) => {
    await atomicWriteFile(path, data, { backupPath: existsSync(path) ? `${path}.bak` : undefined });
    grantPath(path);
  },
  printPdf: async (request, path) => {
    const fit = await printPlanToPdf(
      {
        ...(request as Omit<PrintRequest, 'printedOn'>),
        legend: session ? planLegend(session) : undefined,
        printedOn: new Date().toLocaleDateString(),
      },
      path,
    );
    grantPath(path);
    return fit;
  },
  printHtml: async (html, path) => {
    await printHtmlToPdf(html, path);
    grantPath(path);
  },
  dxf: () => {
    if (!session) throw new Error('no plan is open');
    return toDxf(session.loaded.document, session.scene, { elevations: placementElevations(session) });
  },
  scheduleCsv: async () => {
    if (!session) throw new Error('no plan is open');
    const { schedule } = await buildStableSchedule(session.loaded.document, session.path);
    return scheduleToCsv(schedule, placementElevations(session));
  },
  gearState: () => gearState(),
  allowFile: (path, extensions) => {
    let target = String(path ?? '').trim();
    if (target.startsWith('~/')) target = join(app.getPath('home'), target.slice(2));
    if (!isAbsolute(target)) throw new Error('path must be a full path');
    if (!extensions.includes(extname(target).toLowerCase())) throw new Error(`only ${extensions.join(', ')} files`);
    if (!existsSync(target)) throw new Error('no file at that path');
    return grantPath(target);
  },
  paperwork: async (kind, show) => {
    if (!session) throw new Error('no plan is open');
    const owned = inventory.items
      .filter((item) => typeof item.quantityOwned === 'number')
      .map((item) => ({ name: item.name, quantity: item.quantityOwned as number }));
    if (kind === 'hang-plot') {
      const { hangPlotItems, hangPlotToCsv } = await import('../format/hang-plot.js');
      const items = placedItems(session.loaded.document);
      if (!hangPlotItems(items).length) {
        throw new Error('nothing is flown yet; set heights on truss, lights or screens with set_elevation first');
      }
      return hangPlotToCsv(items);
    }
    if (kind === 'pull-sheet') {
      const { buildPullSheet } = await import('../format/report.js');
      return buildPullSheet(planAllocation(session, owned).lines);
    }
    return planReport(session, {
      units: unitSystem(),
      scale: settings?.print.scale ?? '1/8',
      venue: show?.venue,
      client: show?.client,
      event: show?.event,
      date: show?.date,
      drawnBy: settings?.print.drawnBy || undefined,
      revision: settings?.print.revision || undefined,
      owned,
    });
  },
  savePlanAs: async (path) => {
    if (!PLAN_EXTENSIONS.includes(extname(path).toLowerCase())) {
      throw new Error(`save as a plan file (${PLAN_EXTENSIONS.join(', ')})`);
    }
    const reply = await savePlanDocument(true, grantPath(path));
    const target = agentTargetWindow();
    if (reply.ok && session) target?.webContents.send('agent:doc', { doc: describe(session), opened: true });
    return reply;
  },
  commands: () => COMMAND_LIST,
  linked: (id) => expandLinkedIds([id]),
  runCommand: async (id) => {
    if (!isCommandId(id)) return { ok: false, reason: `unknown command "${id}"; run_command with id "list" shows them all` };
    const target = agentTargetWindow();
    if (!target) return { ok: false, reason: 'VenueDraft has no window open' };
    return runCommandInWindow(target, id);
  },
  openPlan: async (path) => {
    if (typeof path !== 'string' || !PLAN_EXTENSIONS.includes(extname(path).toLowerCase())) {
      throw new Error(`only plan files can be opened (${PLAN_EXTENSIONS.join(', ')})`);
    }
    if (!existsSync(path)) throw new Error('no file at that path');
    if (!(await confirmDiscard('plan'))) return null;
    return openPath(grantPath(path));
  },
});

/** The plan window an assistant last chose (open_plan_beside / use_window). */
let agentWindowId: number | null = null;

function agentWindowContext(): PlanWindowContext | null {
  const chosen = agentWindowId !== null ? planContexts.get(agentWindowId) : undefined;
  if (chosen && !chosen.window.isDestroyed()) return chosen;
  agentWindowId = null;
  const focused = BrowserWindow.getFocusedWindow();
  const focusedCtx = focused && !focused.isDestroyed() ? planContexts.get(focused.webContents.id) : undefined;
  return focusedCtx ?? liveContext ?? primaryPlanContext();
}

function describePlanWindows(): Array<Record<string, unknown>> {
  const target = agentWindowContext();
  return [...planContexts.entries()]
    .filter(([, ctx]) => !ctx.window.isDestroyed())
    .map(([id, ctx]) => {
      const open = ctx === liveContext ? session : ctx.session;
      return {
        windowId: id,
        first: ctx.primary,
        yourTarget: ctx === target,
        file: open?.path ?? null,
        name: open?.loaded.name ?? null,
        unsaved: !!open?.dirty,
      };
    });
}

/**
 * Assistant tool calls, each run with one plan window's plan live from start to
 * finish so a call never reads one plan and edits another. Which window is the
 * one the assistant picked with use_window / open_plan_beside, else the one in
 * front.
 */
const agentDispatch: AgentDispatch = async (tool, args) => {
  if (tool === 'run_steps') {
    const steps = Array.isArray(args.steps) ? (args.steps as Array<{ tool?: unknown; args?: unknown }>) : [];
    if (!steps.length) return { ok: false, reason: 'steps must list at least one {tool, args}' };
    if (steps.length > 100) return { ok: false, reason: 'at most 100 steps per call' };
    const results: Array<Record<string, unknown>> = [];
    let failed = 0;
    for (const [index, step] of steps.entries()) {
      const name = String(step?.tool ?? '');
      if (name === 'run_steps' || !isAgentTool(name)) {
        results.push({ step: index + 1, tool: name, ok: false, reason: `unknown tool: ${name}` });
        failed++;
        if (args.keepGoing !== true) break;
        continue;
      }
      const stepArgs =
        step?.args && typeof step.args === 'object' && !Array.isArray(step.args) ? (step.args as Record<string, unknown>) : {};
      const reply = await agentDispatch(name, stepArgs);
      results.push({
        step: index + 1,
        tool: name,
        ok: reply.ok,
        ...(reply.ok ? { result: reply.result } : { reason: reply.reason }),
        ...(reply.imagePng ? { note: 'pictures are not returned from run_steps; call get_plan_image on its own' } : {}),
      });
      if (!reply.ok) {
        failed++;
        if (args.keepGoing !== true) break;
      }
    }
    return {
      ok: failed === 0 || args.keepGoing === true,
      reason:
        failed && args.keepGoing !== true
          ? `step ${results.length} (${String(results.at(-1)?.tool)}) failed: ${String(results.at(-1)?.reason)}. ` +
            `Steps 1-${results.length - 1} were done and stay done (undo takes them back one by one). Results: ` +
            JSON.stringify(results)
          : undefined,
      result: { ran: results.length, of: steps.length, failed, results },
    };
  }
  if (tool === 'list_windows') return { ok: true, result: { windows: describePlanWindows() } };
  if (tool === 'use_window') {
    const id = Number(args.windowId);
    const ctx = planContexts.get(id);
    if (!ctx || ctx.window.isDestroyed()) return { ok: false, reason: 'no plan window with that windowId; call list_windows' };
    agentWindowId = id;
    return { ok: true, result: { ok: true, windows: describePlanWindows() } };
  }
  if (tool === 'open_plan_beside') {
    const anchor = agentWindowContext()?.window ?? null;
    const path = typeof args.path === 'string' ? args.path : '';
    let initial: NonNullable<PlanWindowContext['initial']> = { kind: 'empty' };
    if (path) {
      if (!PLAN_EXTENSIONS.includes(extname(path).toLowerCase())) {
        return { ok: false, reason: `only plan files can be opened (${PLAN_EXTENSIONS.join(', ')})` };
      }
      if (!existsSync(path)) return { ok: false, reason: 'no file at that path' };
      initial = { kind: 'open', path: grantPath(path) };
    }
    const opened = openPlanWindowBeside(anchor, initial);
    if (!opened.ok) return { ok: false, reason: opened.reason };
    agentWindowId = opened.windowId;
    if (path) {
      // The new window opens the file once its page has loaded; wait for that
      // so the assistant's next call edits the plan it just asked for.
      const ctx = planContexts.get(opened.windowId);
      const deadline = Date.now() + 20_000;
      while (ctx && !ctx.window.isDestroyed() && Date.now() < deadline) {
        const open = ctx === liveContext ? session : ctx.session;
        if (open) break;
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
    return {
      ok: true,
      result: {
        ok: true,
        windowId: opened.windowId,
        note: 'Opened beside the current plan. Your next calls go to this window; use_window switches back.',
        windows: describePlanWindows(),
      },
    };
  }
  if (tool === 'read_pdf_plan' || tool === 'build_from_pdf') return pdfAgentRequest(tool, args);
  const ctx = agentWindowContext();
  if (!ctx) return agentToolDispatch(tool, args);
  return withPlanContext(ctx, () => agentToolDispatch(tool, args));
};

/**
 * PDF floor plans are read in the window, not here: picking a room off a
 * picture needs the page drawn on a canvas, and the build has to run through
 * the window so the plan it makes is the one on screen. The window answers on
 * `pdf:agent-reply` with the same request id.
 */
const pdfAgentWaits = new Map<string, (reply: BridgeCallReply) => void>();

async function pdfAgentRequest(tool: string, args: Record<string, unknown>): Promise<BridgeCallReply> {
  const path = typeof args.path === 'string' ? args.path : '';
  if (!path || extname(path).toLowerCase() !== '.pdf') return { ok: false, reason: 'path must be a .pdf file' };
  if (!existsSync(path)) return { ok: false, reason: 'no file at that path' };
  const size = statSync(path).size;
  if (size > 60 * 1024 * 1024) return { ok: false, reason: 'that PDF is larger than 60 MB' };
  const target = agentWindowContext()?.window ?? mainWindow;
  if (!target || target.isDestroyed()) return { ok: false, reason: 'VenueDraft has no window open' };
  const bytes = await readFile(path);
  const id = randomUUID();
  return new Promise<BridgeCallReply>((resolve) => {
    const timer = setTimeout(() => {
      pdfAgentWaits.delete(id);
      resolve({ ok: false, reason: 'the window did not answer in time' });
    }, 120_000);
    pdfAgentWaits.set(id, (reply) => {
      clearTimeout(timer);
      pdfAgentWaits.delete(id);
      resolve(reply);
    });
    target.webContents.send('pdf:agent-request', {
      id,
      tool,
      name: basename(path),
      bytes: new Uint8Array(bytes),
      args,
    });
  });
}

/** Starts or stops the assistant bridge to match the setting. */
async function syncAgentBridge(): Promise<void> {
  settings ??= await loadSettings(app.getPath('userData'));
    setDefaultColors(settings.colors);
  if (settings.assistants.allowLocalAgents) {
    try {
      await startAgentBridge(app.getPath('userData'), app.getVersion(), agentDispatch);
    } catch (error) {
      console.error('[groundplan] could not start the AI assistant bridge:', error);
    }
  } else {
    await stopAgentBridge();
  }
}

/** What Settings shows: whether it is listening, and how to connect an assistant. */
/**
 * Points AI apps paired with an earlier copy (1.3.x "groundplan", or an app
 * that has since moved) at this one, so they keep working after the update to
 * VenueDraft without the person pairing again. Installed copies only, and only
 * apps that already had an entry.
 */
/**
 * Windows: the 1.3.x installer made "Groundplan" shortcuts to Groundplan.exe.
 * Updating replaces that program with VenueDraft.exe and adds VenueDraft
 * shortcuts, so an old shortcut that now points at nothing is removed. One
 * that still points at a program that exists is left alone.
 */
function removeDeadLegacyShortcuts(): void {
  if (process.platform !== 'win32' || !app.isPackaged || MCP_MODE) return;
  const folders = [
    app.getPath('desktop'),
    join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  ];
  for (const folder of folders) {
    const link = join(folder, 'Groundplan.lnk');
    try {
      if (!existsSync(link)) continue;
      const target = shell.readShortcutLink(link).target;
      if (target && !existsSync(target)) unlinkSync(link);
    } catch {
      // Unreadable or in use: leave it.
    }
  }
}

async function repairAssistantPairings(): Promise<void> {
  if (!app.isPackaged || MCP_MODE || e2eAutomationEnabled()) return;
  try {
    const info = agentConnectionInfo();
    const repaired = await repairStalePairings(
      { platform: process.platform, home: app.getPath('home'), appData: process.env.APPDATA },
      { command: info.command, args: info.args },
    );
    if (repaired.length) console.log(`Updated the VenueDraft connection in: ${repaired.join(', ')}`);
  } catch (err) {
    console.warn('Could not update AI assistant pairings:', err);
  }
}

function agentConnectionInfo() {
  const packaged = app.isPackaged;
  // A checkout runs the same server under tsx rather than a second Electron.
  const command = packaged ? process.execPath : 'npx';
  const args = packaged ? ['--mcp'] : ['tsx', join(app.getAppPath(), 'tools', 'groundplan-mcp-live.ts')];
  return {
    enabled: settings?.assistants.allowLocalAgents === true,
    ...agentBridgeStatus(),
    command,
    args,
    mcpConfig: { mcpServers: { [PAIRING_SERVER_NAME]: { command, args } } },
  };
}

/** Writes the sidecar straight away after a sidecar-only edit (heights, floors), like the height setters do. */
async function saveSidecarNow(s: Session, what: string): Promise<void> {
  try {
    await savePlanModel(s.path, s.savedArchiveBody());
    planSidecarPending = false;
  } catch (error) {
    planSidecarPending = true;
    schedulePlanRecovery(s);
    console.error(`[groundplan] could not save ${what}:`, error);
  }
}

function applyEdit(
  run: (s: Session) => EditRunResult,
  options?: {
    /**
     * Skip the full serialize/parse round-trip check for known-safe transforms
     * of existing shapes (move / rotate / orient / flip). Still refreshes the
     * scene and schedules recovery. Create/delete/relabel keep full verify.
     */
    skipRoundTripVerify?: boolean;
    /**
     * The edit only changes state beside the drawing (grouping, stacking, an
     * elevation, room name). It still takes an undo step, but leaves the plan
     * saved when the drawing is unchanged.
     */
    sidecarOnly?: boolean;
  },
): EditRunResult & { doc?: OpenResult } {
  const s = session;
  if (!s) return { ok: false, reason: 'no plan is open' };
  if (!s.editable) {
    return { ok: false, reason: 'this file is open read-only because it does not reproduce exactly' };
  }

  s.checkpoint();
  let result: EditRunResult;
  try {
    // Heights, aims and labels follow an item that moves (they are keyed by position).
    const keyed = options?.sidecarOnly ? null : overrideKeysById(s);
    // On a multi-floor plan, what this edit creates goes on the floor being edited.
    const beforeFloors = options?.sidecarOnly ? null : placedIdsForFloors(s);
    result = run(s);
    if (result.ok && keyed) rekeyOverrides(s, keyed);
    if (result.ok && beforeFloors) tagNewItemsWithFloor(s, beforeFloors);
    if (!result.ok) {
      // Nothing changed; drop both halves of the transaction. The rollback
      // puts the side state (links, room model, dimension links) back too.
      s.rollback();
      persistRestoredSide(s);
      return result;
    }

    const associatedUpdates = updateAssociativeDimensions(
      s.loaded.document,
      s.index,
      dimensionAssociations,
    );

    // Refuse edits that would write a document the parser cannot reproduce —
    // the synthesis contract. Blank plans already gate on this; live edits must
    // too, or a bad seating/label/room write reaches disk on Save.
    if (!options?.skipRoundTripVerify && !options?.sidecarOnly) {
      const verdict = verifyWritable(s.loaded.document);
      if (!verdict.ok) {
        s.rollback();
        persistRestoredSide(s);
        return { ok: false, reason: verdict.reason };
      }
    }

    s.refresh(options?.sidecarOnly && associatedUpdates === 0 ? { bodyChanged: false } : undefined);
    if (associatedUpdates > 0) persistDimensionAssociations(s.path);
    schedulePlanRecovery(s);
    return {
      ok: true,
      text: result.text,
      created: result.created,
      placed: result.placed,
      method: result.method,
      overlaps: result.overlaps,
      suggested: result.suggested,
      numbered: result.numbered,
      seats: result.seats,
      tableIds: result.tableIds,
      labelIds: result.labelIds,
      chairIds: result.chairIds,
      doc: describe(s),
    };
  } catch (err) {
    // Roll back rather than undo: an edit that threw must not be offered as a
    // redo, or Redo would re-apply the half-finished change.
    s.rollback();
    persistRestoredSide(s);
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Save As from a plan (.vd or .rv4) offers VenueDraft's own .vd first, named
 * "VD.<plan>", and still offers .rv4 for Room Viewer. Rooms, shapes and the
 * other Room Viewer types keep their own type.
 */
function saveAsUsesVd(source: string): boolean {
  const extension = extname(source).toLowerCase();
  return extension === VD_EXTENSION || extension === '.rv4' || !extension;
}

function saveAsDefaultPath(source: string): string {
  return saveAsUsesVd(source) ? join(dirname(source), vdFileName(source)) : source;
}

function saveAsFilters(source: string): Electron.FileFilter[] {
  if (!saveAsUsesVd(source)) {
    return [{ name: 'Room Viewer file', extensions: [extname(source).slice(1)] }];
  }
  return [
    { name: 'VenueDraft plan', extensions: ['vd'] },
    { name: 'Room Viewer plan (opens in Room Viewer)', extensions: ['rv4'] },
  ];
}

interface SavePlanResult {
  ok: boolean;
  reason?: string;
  warning?: string;
  conflict?: boolean;
  cancelled?: boolean;
  path?: string;
  doc?: OpenResult;
}

async function savePlanDocumentCore(saveAs: boolean, explicitTarget?: string): Promise<SavePlanResult> {
  const s = session;
  if (!s) return { ok: false, reason: 'no plan is open' };
  if (!s.editable) return { ok: false, reason: 'this file is open read-only' };

  const source = s.path;
  let target = source;
  if (saveAs && explicitTarget) {
    // An assistant's Save As names its own path; there is no dialog to show.
    target = explicitTarget;
  } else if (saveAs) {
    const result = await dialog.showSaveDialog({
      title: 'Save plan as',
      defaultPath: saveAsDefaultPath(source),
      filters: saveAsFilters(source),
    });
    if (result.canceled || !result.filePath) return { ok: false, cancelled: true };
    target = grantPath(result.filePath);
  }
  const overwritingSource = samePath(target, source);

  // Carved/repaired compounds must not be rewritten in place — Save As builds a
  // clean OLE container instead of re-packing the damaged original.
  if (s.loaded.repaired && overwritingSource) {
    return {
      ok: false,
      reason:
        'This plan was repaired when opened. Use Save As to write a clean file instead of overwriting the damaged original.',
    };
  }

  if (overwritingSource) {
    try {
      const currentDiskFile = await readFile(source);
      if (!s.matchesSavedFile(currentDiskFile)) {
        return {
          ok: false,
          conflict: true,
          reason:
            'This plan changed outside VenueDraft. Reopen it to use the newer file, or choose Save As to keep both versions.',
        };
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return {
          ok: false,
          conflict: true,
          reason: 'This plan was moved or deleted outside VenueDraft. Use Save As to choose a safe location.',
        };
      }
      return { ok: false, reason: `could not verify the current plan revision: ${String(error)}` };
    }
  }

  const verdict = verifyWritable(s.loaded.document);
  if (!verdict.ok) {
    return {
      ok: false,
      reason:
        verdict.reason ??
        'this plan no longer reproduces exactly and cannot be saved without risking the file',
    };
  }
  const body = s.body();
  const bytes = s.file();
  const associationsAtSave = cloneDimensionAssociations();
  try {
    await atomicWriteFile(target, bytes, {
      // Always keep a last-good .bak when replacing any existing file (Save and
      // Save As overwrite), matching companion / dimension / schedule writers.
      backupPath: existsSync(target) ? `${target}.bak` : undefined,
    });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    const reason =
      code === 'EPERM' || code === 'EBUSY' || code === 'EACCES'
        ? 'the file is open in another program, or is read-only'
        : String(error);
    return { ok: false, reason: `could not save: ${reason}` };
  }

  let warning: string | undefined;
  const addWarning = (message: string): void => {
    warning = warning ? `${warning} ${message}` : message;
  };
  let sidecarsOk = true;
  if (!overwritingSource) {
    const sourceData = dataFileFor(source);
    if (existsSync(sourceData)) {
      const targetData = dataFileFor(target);
      try {
        await atomicWriteFile(targetData, await readFile(sourceData), {
          backupPath: existsSync(targetData) ? `${targetData}.bak` : undefined,
        });
        grantPath(targetData);
      } catch (error) {
        sidecarsOk = false;
        addWarning(`The plan was saved, but its schedule metadata could not be copied: ${String(error)}`);
      }
    }
    try {
      if (await copyShowForSaveAs(source, target)) grantPath(showFileFor(target));
    } catch (error) {
      addWarning(`Its Show link could not be copied: ${String(error)}`);
    }
    const sourceDimensions = dimensionAssociationPath(source);
    if (existsSync(sourceDimensions) || associationsAtSave.entries.length > 0) {
      try {
        await dimensionWrite;
        if (dimensionAssociationWarning && existsSync(sourceDimensions)) {
          await atomicWriteFile(
            dimensionAssociationPath(target),
            await readFile(sourceDimensions),
            {
              backupPath: existsSync(dimensionAssociationPath(target))
                ? `${dimensionAssociationPath(target)}.bak`
                : undefined,
            },
          );
        } else {
          await saveDimensionAssociations(target, associationsAtSave);
        }
        grantPath(dimensionAssociationPath(target));
      } catch (error) {
        sidecarsOk = false;
        addWarning(`Its associative dimensions could not be copied: ${String(error)}`);
      }
    }
    const sourceLinks = objectLinksPath(source);
    const linksAtSave = snapshotObjectLinks();
    if (existsSync(sourceLinks) || linksAtSave.pairs.length > 0) {
      try {
        await objectLinkWrite;
        if (linksAtSave.pairs.length > 0) {
          await saveObjectLinks(target, linksAtSave);
        } else if (existsSync(sourceLinks)) {
          await atomicWriteFile(objectLinksPath(target), await readFile(sourceLinks), {
            backupPath: existsSync(objectLinksPath(target))
              ? `${objectLinksPath(target)}.bak`
              : undefined,
          });
        }
        grantPath(objectLinksPath(target));
      } catch (error) {
        sidecarsOk = false;
        addWarning(`Its object links could not be copied: ${String(error)}`);
      }
    }
  }

  s.path = target;
  s.markSaved(bytes, body);
  try {
    // After the plan lands, never before: the companion fingerprints the bytes
    // that actually reached disk, or it reads as stale on the next open.
    await savePlanModel(target, body);
    grantPath(companionPathFor(target));
  } catch (error) {
    sidecarsOk = false;
    addWarning(
      `Its VenueDraft data could not be saved: ${String(error)} Save again when the folder is writable so room and seating data are not lost.`,
    );
  }
  try {
    await dimensionWrite;
    await saveDimensionAssociations(target, associationsAtSave);
    grantPath(dimensionAssociationPath(target));
  } catch (error) {
    sidecarsOk = false;
    addWarning(`Its associative dimensions could not be saved: ${String(error)}`);
  }
  try {
    await objectLinkWrite;
    await saveObjectLinks(target, snapshotObjectLinks());
    grantPath(objectLinksPath(target));
  } catch (error) {
    sidecarsOk = false;
    addWarning(`Its object links could not be saved: ${String(error)}`);
  }
  planSidecarPending = !sidecarsOk;

  if (recoveryRoot) {
    cancelPlanRecoverySchedule();
    await planRecoveryWrite;
    if (sidecarsOk) {
      const ids = new Set([
        recoveryId('plan', canonicalPath(source)),
        recoveryId('plan', canonicalPath(target)),
        ...(activePlanRecoveryId ? [activePlanRecoveryId] : []),
      ]);
      await Promise.all([...ids].map((id) => removeRecovery(recoveryRoot, id)));
      activePlanRecoveryId = null;
      notifyRecoveryChanged();
    }
  }
  // A newer edit may have landed while the snapshot was being written. It is
  // intentionally still dirty and needs a fresh crash-recovery checkpoint.
  // Sidecar failure also keeps a journal until every sidecar lands.
  if (planNeedsRecovery(s)) {
    persistDimensionAssociations(target);
    schedulePlanRecovery(s);
  }
  rememberRecent(target);
  return { ok: true, path: target, warning, doc: describe(s) };
}

async function savePlanDocument(saveAs: boolean, explicitTarget?: string): Promise<SavePlanResult> {
  if (planSaving) {
    return { ok: false, reason: 'a plan save is already in progress' };
  }
  planSaving = true;
  try {
    return await savePlanDocumentCore(saveAs, explicitTarget);
  } finally {
    planSaving = false;
  }
}

interface SaveGearResult {
  ok: boolean;
  reason?: string;
  conflict?: boolean;
  cancelled?: boolean;
  path?: string;
  gear?: GearState | null;
}

async function saveGearDocumentCore(saveAs: boolean): Promise<SaveGearResult> {
  const state = gear;
  if (!state) return { ok: false, reason: 'no gear list is open' };

  const recoveryKeyBeforeSave = gearRecoveryKeyFor(state);
  const source = state.path;
  let target = source;
  if (saveAs || !target) {
    const e2eGear =
      process.env.GROUNDPLAN_E2E_GEAR_SAVE_PATH?.trim() ||
      (resolveE2eSavePath()
        ? resolveE2eSavePath()!.replace(/\.rv4$/i, GEAR_EXTENSION)
        : undefined);
    if (e2eGear && e2eAutomationEnabled()) {
      target = grantPath(e2eGear.endsWith(GEAR_EXTENSION) ? e2eGear : `${e2eGear}${GEAR_EXTENSION}`);
    } else {
      // Suggested name ends with `.gear.json`. macOS appends the filter extension,
      // so the filter must be `gear.json` — not `json` — or we get `.gear.json.json`.
      const base =
        (state.lists[0]?.jobNumber ? `Job ${state.lists[0].jobNumber}` : 'Gear list').replace(
          /[\\/:*?"<>|]/g,
          '-',
        ) || 'Gear list';
      const suggested = state.path ?? `${base}${GEAR_EXTENSION}`;
      const result = await dialog.showSaveDialog({
        title: 'Save gear list',
        defaultPath: suggested,
        filters: [{ name: 'VenueDraft gear list', extensions: ['gear.json'] }],
      });
      if (result.canceled || !result.filePath) return { ok: false, cancelled: true };
      let chosen = result.filePath;
      // Defend against hosts that still double-suffix.
      if (/\.gear\.json\.json$/i.test(chosen)) {
        chosen = chosen.replace(/\.json$/i, '');
      } else if (!chosen.toLowerCase().endsWith(GEAR_EXTENSION)) {
        chosen = chosen.endsWith('.json') ? chosen.replace(/\.json$/i, GEAR_EXTENSION) : `${chosen}${GEAR_EXTENSION}`;
      }
      target = grantPath(chosen);
    }
  }

  const overwritingSource = !!source && samePath(target, source);
  if (overwritingSource && state.savedDigest) {
    try {
      if (sha256(await readFile(source)) !== state.savedDigest) {
        return {
          ok: false,
          conflict: true,
          reason:
            'This gear list changed outside VenueDraft. Reopen it to use the newer file, or choose Save As to keep both versions.',
        };
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return {
          ok: false,
          conflict: true,
          reason: 'This gear list was moved or deleted outside VenueDraft. Use Save As to choose a safe location.',
        };
      }
      return { ok: false, reason: `could not verify the current gear-list revision: ${String(error)}` };
    }
  }

  const listsAtSave = structuredClone(state.lists);
  try {
    await saveGearFile(target, listsAtSave);
  } catch (error) {
    return { ok: false, reason: `could not save the gear list: ${String(error)}` };
  }
  const writtenDigest = sha256(await readFile(target));
  const unchangedDuringSave =
    gear === state && JSON.stringify(state.lists) === JSON.stringify(listsAtSave);
  state.path = target;
  state.dirty = !unchangedDuringSave;
  state.notice = undefined;
  state.savedDigest = writtenDigest;
  if (recoveryRoot) {
    cancelGearRecoverySchedule();
    await gearRecoveryWrite;
    const recoveryKeys = [recoveryKeyBeforeSave, gearRecoveryKeyFor(state)].filter(
      (key): key is string => !!key,
    );
    await Promise.all(
      [...new Set(recoveryKeys)].map((key) =>
        removeRecovery(recoveryRoot, recoveryId('gear', key)),
      ),
    );
    if (activeGearRecoveryId) {
      await removeRecovery(recoveryRoot, activeGearRecoveryId);
      activeGearRecoveryId = null;
    }
    notifyRecoveryChanged();
  }
  if (state.dirty && gear === state) scheduleGearRecovery();
  return { ok: true, path: target, gear: gear === state ? gearState() : undefined };
}

async function saveGearDocument(saveAs: boolean): Promise<SaveGearResult> {
  if (gearSaving) {
    return { ok: false, reason: 'a gear-list save is already in progress' };
  }
  gearSaving = true;
  try {
    return await saveGearDocumentCore(saveAs);
  } finally {
    gearSaving = false;
  }
}

async function showSaveFailure(result: { reason?: string; conflict?: boolean }): Promise<void> {
  const options: Electron.MessageBoxOptions = {
    type: result.conflict ? 'warning' : 'error',
    title: result.conflict ? 'Plan changed outside VenueDraft' : 'Could not save',
    message: result.reason ?? 'The document could not be saved.',
    buttons: ['OK'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  if (mainWindow) await dialog.showMessageBox(mainWindow, options);
  else await dialog.showMessageBox(options);
}

/**
 * Resolve an automation save path without relying on a single env var that
 * may be truncated when it contains spaces (shell / Electron argv quirks).
 */
function resolveE2eSavePath(): string | undefined {
  const direct = process.env.GROUNDPLAN_E2E_SAVE_PATH?.trim();
  if (direct) return direct;
  const dir = process.env.GROUNDPLAN_E2E_SAVE_DIR?.trim();
  const name = process.env.GROUNDPLAN_E2E_SAVE_NAME?.trim();
  if (dir && name) return join(dir, name);
  const pathFile = process.env.GROUNDPLAN_E2E_SAVE_PATH_FILE?.trim();
  if (pathFile && existsSync(pathFile)) {
    const contents = readFileSync(pathFile, 'utf8').trim();
    if (contents) return contents;
  }
  return undefined;
}

const pendingDiscardPrompts = new Map<string, (choice: 'cancel' | 'save' | 'discard') => void>();
const acknowledgedDiscardPrompts = new Map<string, () => void>();
let discardPromptSeq = 0;

ipcMain.on('dialog:confirm-discard-ack', (_event, id: string) => {
  acknowledgedDiscardPrompts.get(id)?.();
});

ipcMain.on(
  'dialog:confirm-discard-result',
  (_event, id: string, choice: 'cancel' | 'save' | 'discard') => {
    const resolve = pendingDiscardPrompts.get(id);
    if (!resolve) return;
    pendingDiscardPrompts.delete(id);
    resolve(choice);
  },
);

/**
 * Ask the renderer to show the unsaved-changes prompt.
 *
 * Resolves `null` when the renderer cannot answer — no window, a destroyed
 * window, or no reply inside the timeout — so the caller falls back to the
 * native sheet rather than hanging. Without that fallback a crashed renderer
 * would leave the app unquittable.
 */
async function askRendererDiscard(work: string): Promise<'cancel' | 'save' | 'discard' | null> {
  const target = mainWindow;
  if (!target || target.isDestroyed() || target.webContents.isDestroyed()) return null;
  const id = `discard-${++discardPromptSeq}`;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (choice: 'cancel' | 'save' | 'discard' | null) => {
      if (settled) return;
      settled = true;
      pendingDiscardPrompts.delete(id);
      acknowledgedDiscardPrompts.delete(id);
      clearTimeout(ackTimer);
      resolve(choice);
    };

    // Only the ACK is on a clock. Once the renderer says the prompt is on
    // screen we wait for the person as long as it takes: a deadline here is
    // what produced a native sheet stacking on top of a perfectly good in-app
    // prompt when nobody answered within the window.
    const ackTimer = setTimeout(() => finish(null), 4_000);
    acknowledgedDiscardPrompts.set(id, () => clearTimeout(ackTimer));
    pendingDiscardPrompts.set(id, (choice) => finish(choice));

    try {
      if (target.isMinimized()) target.restore();
      target.focus();
      target.webContents.send('dialog:confirm-discard', { id, work });
    } catch {
      finish(null);
    }
  });
}

async function confirmDiscard(kind: 'plan' | 'gear' | 'all'): Promise<boolean> {
  const dirtyPlan = !!(session && (session.dirty || planSidecarPending));
  const dirtyGear = !!gear?.dirty;
  const needsPlan = kind !== 'gear' && dirtyPlan;
  const needsGear = kind !== 'plan' && dirtyGear;
  if (!needsPlan && !needsGear) return true;

  // Opt-in, not default.
  //
  // This existed because the unsaved-changes prompt was a native sheet and CDP
  // cannot click one, so automation had no way past it. The prompt is in-app
  // now and a harness answers it with an ordinary click — which means the
  // bypass had stopped being a workaround and become a hazard: every automated
  // run silently threw away dirty documents, and no run ever exercised the
  // dialog it was avoiding.
  //
  // Set GROUNDPLAN_E2E_AUTO_DISCARD=1 to bring it back for a harness that
  // genuinely cannot answer.
  if (e2eAutomationEnabled() && process.env.GROUNDPLAN_E2E_AUTO_DISCARD === '1') {
    if (recoveryRoot) {
      if (needsPlan) cancelPlanRecoverySchedule();
      if (needsGear) cancelGearRecoverySchedule();
      await Promise.all([
        needsPlan ? planRecoveryWrite : Promise.resolve(),
        needsGear ? gearRecoveryWrite : Promise.resolve(),
      ]);
      const removals: Promise<void>[] = [];
      if (needsPlan && session) {
        removals.push(
          removeRecovery(recoveryRoot, recoveryId('plan', canonicalPath(session.path))),
        );
        if (activePlanRecoveryId) removals.push(removeRecovery(recoveryRoot, activePlanRecoveryId));
        activePlanRecoveryId = null;
      }
      const gearKey = needsGear ? currentGearRecoveryKey() : null;
      if (gearKey) removals.push(removeRecovery(recoveryRoot, recoveryId('gear', gearKey)));
      if (needsGear && activeGearRecoveryId) {
        removals.push(removeRecovery(recoveryRoot, activeGearRecoveryId));
        activeGearRecoveryId = null;
      }
      await Promise.all(removals);
      notifyRecoveryChanged();
    }
    return true;
  }

  const work =
    needsPlan && needsGear
      ? 'the open plan and gear list'
      : needsPlan
        ? `“${session?.loaded.name ?? 'the open plan'}”`
        : 'the open gear list';
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    title: 'Unsaved changes',
    message: `Save changes to ${work}?`,
    detail: 'Save keeps your latest work. Discard Changes permanently removes the unsaved edits.',
    buttons: ['Cancel', 'Save Changes', 'Discard Changes'],
    defaultId: 1,
    cancelId: 0,
    noLink: true,
  };
  const inApp = await askRendererDiscard(work);
  const response =
    inApp != null
      ? { response: inApp === 'discard' ? 2 : inApp === 'save' ? 1 : 0 }
      : mainWindow
        ? await dialog.showMessageBox(mainWindow, options)
        : await dialog.showMessageBox(options);
  if (response.response === 2) {
    if (recoveryRoot) {
      if (needsPlan) cancelPlanRecoverySchedule();
      if (needsGear) cancelGearRecoverySchedule();
      await Promise.all([
        needsPlan ? planRecoveryWrite : Promise.resolve(),
        needsGear ? gearRecoveryWrite : Promise.resolve(),
      ]);
      const removals: Promise<void>[] = [];
      if (needsPlan && session) {
        removals.push(
          removeRecovery(recoveryRoot, recoveryId('plan', canonicalPath(session.path))),
        );
        if (activePlanRecoveryId) removals.push(removeRecovery(recoveryRoot, activePlanRecoveryId));
        activePlanRecoveryId = null;
      }
      const gearKey = needsGear ? currentGearRecoveryKey() : null;
      if (gearKey) removals.push(removeRecovery(recoveryRoot, recoveryId('gear', gearKey)));
      if (needsGear && activeGearRecoveryId) {
        removals.push(removeRecovery(recoveryRoot, activeGearRecoveryId));
        activeGearRecoveryId = null;
      }
      await Promise.all(removals);
      notifyRecoveryChanged();
    }
    return true;
  }
  if (response.response !== 1) return false;

  if (needsPlan) {
    const saved = await savePlanDocument(false);
    if (!saved.ok) {
      if (!saved.cancelled) await showSaveFailure(saved);
      return false;
    }
  }
  if (needsGear) {
    const saved = await saveGearDocument(false);
    if (!saved.ok) {
      if (!saved.cancelled) await showSaveFailure(saved);
      return false;
    }
  }
  return true;
}

function appBundlePath(): string {
  // macOS replaces the .app bundle, so the path has to be the bundle rather
  // than the executable buried inside it. Windows hands off to the installer
  // and never reads this.
  return process.platform === 'darwin'
    ? app.getPath('exe').replace(/\/Contents\/MacOS\/[^/]*$/, '')
    : app.getPath('exe');
}

function clearScheduledUpdateTimer(): void {
  if (scheduledUpdateTimer) {
    clearTimeout(scheduledUpdateTimer);
    scheduledUpdateTimer = null;
  }
}

/** Arms an in-session timer when the user scheduled an update for later today. */
async function armScheduledUpdateTimer(latestVersion?: string): Promise<void> {
  clearScheduledUpdateTimer();
  const reminder = await loadReminder(app.getPath('userData'));
  const version = latestVersion ?? reminder.version;
  if (!version) return;
  const wait = msUntilReminder(reminder, version);
  if (wait == null) return;
  // Cap at ~24 days — setTimeout is 32-bit; longer waits re-arm on next launch.
  const delay = Math.min(wait, 2_000_000_000);
  scheduledUpdateTimer = setTimeout(() => {
    scheduledUpdateTimer = null;
    void runAppUpdate(true);
  }, delay);
}

/** Every open plan (any window) and gear list with unsaved changes, by name. */
function unsavedWorkNames(): string[] {
  const names: string[] = [];
  for (const ctx of planContexts.values()) {
    if (ctx.window.isDestroyed()) continue;
    const live = ctx === liveContext;
    const open = live ? session : ctx.session;
    const pending = live ? planSidecarPending : ctx.planSidecarPending;
    if (open && (open.dirty || pending)) names.push(open.loaded.name || 'Untitled plan');
  }
  if (gear?.dirty) names.push(gear.lists[0]?.title ? `Gear list “${gear.lists[0].title}”` : 'Gear list');
  return names;
}

/**
 * Makes sure nothing is lost before an update restarts the app.
 *
 * With `save`, every open plan (in every window) and the gear list is saved in
 * place; an untitled plan asks where to save it. Whatever is not saved, because
 * `save` is off, the save failed or the person cancelled a Save As, is written
 * to recovery now rather than in 1.5 s, and the next launch offers it back.
 * Nothing here discards work.
 */
async function secureOpenWork(save: boolean): Promise<void> {
  for (const ctx of [...planContexts.values()]) {
    if (ctx.window.isDestroyed()) continue;
    await withPlanContext(ctx, async () => {
      const s = session;
      if (!s || !(s.dirty || planSidecarPending)) return;
      if (save) {
        const saved = await savePlanDocument(false).catch(() => ({ ok: false }) as SavePlanResult);
        if (saved.ok && !(session?.dirty || planSidecarPending)) return;
      }
      if (session && planNeedsRecovery(session)) {
        if (planRecoveryTimer) {
          clearTimeout(planRecoveryTimer);
          planRecoveryTimer = null;
        }
        queuePlanRecoveryWrite(session);
      }
      await planRecoveryWrite.catch(() => undefined);
    }).catch((error) => console.error('[groundplan] could not secure a plan before updating:', error));
  }
  if (gear?.dirty) {
    if (save) {
      const saved = await saveGearDocument(false).catch(() => ({ ok: false }) as SaveGearResult);
      if (saved.ok && !gear?.dirty) return;
    }
    flushGearRecovery();
    await gearRecoveryWrite.catch(() => undefined);
  }
}

/**
 * Asks whether to save open work before an update restarts the app, with the
 * system dialog (Go Back a Version and Install from USB still use it).
 *
 * Returns false when they cancel. Clean sessions skip the question. Either
 * answer keeps the work: unsaved edits go to recovery and come back next launch.
 */
async function confirmSaveBeforeUpdate(latestVersion: string): Promise<boolean> {
  const names = unsavedWorkNames();
  if (!names.length) return true;

  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    title: 'Save before updating',
    message: `Save your open work before updating to VenueDraft ${latestVersion}?`,
    detail:
      `Unsaved: ${names.join(', ')}.\n\n` +
      'VenueDraft will restart to finish installing. Anything you do not save is kept and offered when VenueDraft reopens.',
    buttons: ['Save and Update', 'Update Without Saving', 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  };
  const response = mainWindow
    ? await dialog.showMessageBox(mainWindow, options)
    : await dialog.showMessageBox(options);

  if (response.response === 2) return false;
  await secureOpenWork(response.response === 0);
  return true;
}

/** Follow-up dialog that picks when to ask about the update again. */
async function chooseUpdateSchedule(latestVersion: string): Promise<boolean> {
  const choices = scheduleOptions();
  const labels = choices.map((choice) => choice.label);
  const options: Electron.MessageBoxOptions = {
    type: 'question',
    title: 'Schedule update',
    message: `When should VenueDraft ask about version ${latestVersion}?`,
    detail: 'You can still update sooner from Help → Check for Updates…',
    buttons: [...labels, 'Cancel'],
    defaultId: 0,
    cancelId: labels.length,
    noLink: true,
  };
  const response = mainWindow
    ? await dialog.showMessageBox(mainWindow, options)
    : await dialog.showMessageBox(options);
  if (response.response < 0 || response.response >= choices.length) return false;

  const picked = choices[response.response];
  await saveReminder(app.getPath('userData'), reminderAfterSchedule(latestVersion, picked.at));
  await armScheduledUpdateTimer(latestVersion);

  await dialog.showMessageBox({
    type: 'info',
    message: 'Update scheduled',
    detail: `VenueDraft will remind you about version ${latestVersion} around ${formatReminderTime(picked.at)}.`,
    buttons: ['OK'],
  });
  return true;
}

/**
 * Downloads (or uses a staged package) and installs, quitting only after the
 * user has had a chance to save.
 */
/**
 * What the update card in the window shows while an update runs.
 *
 * `app` steps: downloading -> verifying -> installing (restart). `catalog`
 * steps: downloading -> installing -> done. `failed` ends either.
 */
interface UpdateProgressEvent {
  kind: 'app' | 'catalog';
  phase: 'downloading' | 'verifying' | 'installing' | 'ready' | 'done' | 'failed';
  version?: string;
  received?: number;
  total?: number;
  message?: string;
}

function sendUpdateProgress(progress: UpdateProgressEvent): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('app:update-progress', progress);
  if (progress.phase === 'downloading' && progress.total && progress.total > 0) {
    mainWindow.setProgressBar(Math.min(1, (progress.received ?? 0) / progress.total));
  } else if (progress.phase === 'verifying' || progress.phase === 'installing') {
    // Indeterminate bar on the Dock / taskbar icon.
    mainWindow.setProgressBar(2);
  } else {
    mainWindow.setProgressBar(-1);
  }
}

async function installStagedAppUpdate(
  staged: StagedUpdate,
  currentVersion: string,
): Promise<void> {
  await clearReminder(app.getPath('userData'));
  clearScheduledUpdateTimer();
  // Installing now: nothing is left to install on quit.
  pendingInstall = null;
  await clearPendingUpdate(app.getPath('userData')).catch(() => undefined);
  closeConfirmed = true;
  /*
   * Note which version this replaces BEFORE the swap.
   *
   * Once `installAppUpdate` succeeds this process is on its way out — on macOS
   * a detached script is already waiting for it to exit — so there is no "after"
   * in which to write anything down. If the install then fails, the note is
   * cleared below; a rollback offer pointing at a hop that never happened is
   * worse than no offer.
   */
  if (staged.version && staged.version !== currentVersion) {
    await saveRollback(app.getPath('userData'), {
      from: currentVersion,
      to: staged.version,
      at: new Date().toISOString(),
    }).catch(() => undefined);
  }
  sendUpdateProgress({ kind: 'app', phase: 'installing', version: staged.version });
  const installed = await installAppUpdate(staged, appBundlePath(), () => app.quit());
  if (!installed.ok) {
    sendUpdateProgress({ kind: 'app', phase: 'failed', version: staged.version, message: installed.reason });
    closeConfirmed = false;
    await clearRollback(app.getPath('userData')).catch(() => undefined);
    await dialog.showMessageBox({
      type: 'error',
      message: 'The update could not be installed',
      detail: `${installed.reason ?? 'Unknown problem.'}\n\nVenueDraft ${currentVersion} is unchanged.`,
      buttons: ['OK'],
    });
  }
}

/** What the update prompt shows; mirrors UpdateOffer in the preload. */
interface UpdateOffer {
  id: string;
  version: string;
  currentVersion: string;
  released?: string;
  title?: string;
  notes?: string;
  changes?: AppUpdatePlan['changes'];
  bytes?: number;
  required: boolean;
  staged: boolean;
  canDefer: boolean;
  unsavedWork: string[];
}
type UpdateOfferChoice = 'now' | 'on-quit' | 'later' | 'schedule' | 'quit';
interface UpdateOfferAnswer {
  choice: UpdateOfferChoice;
  saveWork: boolean;
}

/** Help → What's New: the changelog, in the window the person is using. */
function sendWhatsNew(): void {
  const target = focusedPlanWindow();
  if (!target) return;
  if (target.isMinimized()) target.restore();
  target.focus();
  target.webContents.send('menu:whats-new');
}

const pendingUpdateOffers = new Map<string, (answer: UpdateOfferAnswer | null) => void>();
const acknowledgedUpdateOffers = new Map<string, () => void>();
let updateOfferSeq = 0;

ipcMain.on('dialog:update-offer-ack', (_event, id: string) => {
  acknowledgedUpdateOffers.get(id)?.();
});

ipcMain.on('dialog:update-offer-result', (_event, id: string, answer: UpdateOfferAnswer) => {
  const resolve = pendingUpdateOffers.get(id);
  if (!resolve) return;
  const choices: UpdateOfferChoice[] = ['now', 'on-quit', 'later', 'schedule', 'quit'];
  if (!answer || !choices.includes(answer.choice)) return;
  resolve({ choice: answer.choice, saveWork: answer.saveWork !== false });
});

/**
 * Shows the update prompt in the window (UpdateOfferDialog).
 *
 * Resolves null when the window cannot show it: no window, or no ack within a
 * few seconds. The caller then uses the system dialog. Once the prompt is on
 * screen there is no deadline; it waits for the person.
 */
async function askRendererUpdateOffer(offer: Omit<UpdateOffer, 'id'>): Promise<UpdateOfferAnswer | null> {
  const target = mainWindow;
  if (!target || target.isDestroyed() || target.webContents.isDestroyed() || !rendererReady) return null;
  const id = `update-${++updateOfferSeq}`;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (answer: UpdateOfferAnswer | null) => {
      if (settled) return;
      settled = true;
      pendingUpdateOffers.delete(id);
      acknowledgedUpdateOffers.delete(id);
      clearTimeout(ackTimer);
      target.removeListener('closed', onClosed);
      resolve(answer);
    };
    const onClosed = () => finish(null);
    const ackTimer = setTimeout(() => finish(null), 4_000);
    acknowledgedUpdateOffers.set(id, () => clearTimeout(ackTimer));
    pendingUpdateOffers.set(id, (answer) => finish(answer));
    target.once('closed', onClosed);
    try {
      if (target.isMinimized()) target.restore();
      target.show();
      target.focus();
      target.webContents.send('dialog:update-offer', { ...offer, id });
    } catch {
      finish(null);
    }
  });
}

/** The same question with the system dialog, when the window cannot ask. */
async function askNativeUpdateOffer(offer: Omit<UpdateOffer, 'id'>): Promise<UpdateOfferAnswer> {
  const size = offer.bytes ? `${(offer.bytes / 1024 / 1024).toFixed(1)} MB` : 'unknown size';
  const unsaved = offer.unsavedWork.length
    ? `\n\nUnsaved: ${offer.unsavedWork.join(', ')}. Anything you do not save is kept and offered when VenueDraft reopens.`
    : '';
  const checkbox = offer.unsavedWork.length
    ? { checkboxLabel: 'Save my open work before restarting', checkboxChecked: true }
    : {};
  const show = (options: Electron.MessageBoxOptions) =>
    mainWindow && !mainWindow.isDestroyed()
      ? dialog.showMessageBox(mainWindow, options)
      : dialog.showMessageBox(options);
  const notes = offer.notes ? `${offer.notes}\n\n` : '';

  if (offer.required) {
    const answer = await show({
      type: 'warning',
      title: 'Update required',
      message: `VenueDraft ${offer.version} is a required update`,
      detail:
        `${notes}You are on ${offer.currentVersion}, which can no longer be used. Download size: ${size}.` + unsaved,
      buttons: ['Update Now', 'Quit VenueDraft'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      ...checkbox,
    });
    return { choice: answer.response === 0 ? 'now' : 'quit', saveWork: answer.checkboxChecked !== false };
  }

  if (offer.staged) {
    const answer = await show({
      type: 'info',
      title: 'Update ready',
      message: `VenueDraft ${offer.version} is ready to install`,
      detail: `It is downloaded and checked. Restart now, or it installs the next time you quit.` + unsaved,
      buttons: ['Restart Now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      ...checkbox,
    });
    return { choice: answer.response === 0 ? 'now' : 'on-quit', saveWork: answer.checkboxChecked !== false };
  }

  const buttons = ['Update Now', ...(offer.canDefer ? ['Install, Restart Later'] : []), 'Remind Me Later', 'Schedule…'];
  const answer = await show({
    type: 'info',
    title: 'Update available',
    message: `VenueDraft ${offer.version} is available`,
    detail: `${notes}You are on ${offer.currentVersion}. Download size: ${size}.` + unsaved,
    buttons,
    defaultId: 0,
    cancelId: buttons.indexOf('Remind Me Later'),
    noLink: true,
    ...checkbox,
  });
  const picked = buttons[answer.response];
  const choice: UpdateOfferChoice =
    picked === 'Update Now'
      ? 'now'
      : picked === 'Install, Restart Later'
        ? 'on-quit'
        : picked === 'Schedule…'
          ? 'schedule'
          : 'later';
  return { choice, saveWork: answer.checkboxChecked !== false };
}

async function askUpdateOffer(offer: Omit<UpdateOffer, 'id'>): Promise<UpdateOfferAnswer> {
  return (await askRendererUpdateOffer(offer)) ?? (await askNativeUpdateOffer(offer));
}

/** Install now, restart later works where the app replaces itself: macOS and Windows. */
function canInstallOnQuit(): boolean {
  return process.platform === 'darwin' || process.platform === 'win32';
}

/** A pending update for `version` whose archive is still the bytes it was signed as. */
async function stagedPendingFor(version: string): Promise<StagedUpdate | null> {
  const pending = pendingInstall ?? (await loadPendingUpdate(app.getPath('userData')));
  if (!pendingStillApplies(pending, app.getVersion()) || pending.version !== version) return null;
  const staged: StagedUpdate = { ok: true, archivePath: pending.archivePath, version: pending.version, sha256: pending.sha256 };
  return (await stagedArchiveIntact(staged)) ? staged : null;
}

/** Downloads and verifies, showing progress. Reports a failure itself and returns null. */
async function downloadAppUpdate(plan: AppUpdatePlan, version: string): Promise<StagedUpdate | null> {
  const reuse = await stagedPendingFor(version);
  if (reuse) return reuse;
  const staging = join(app.getPath('userData'), 'updates');
  sendUpdateProgress({ kind: 'app', phase: 'downloading', version, received: 0, total: plan.package?.bytes });
  const staged = await stageAppUpdate(
    plan,
    staging,
    (received, total) => sendUpdateProgress({ kind: 'app', phase: 'downloading', version, received, total }),
    undefined,
    () => sendUpdateProgress({ kind: 'app', phase: 'verifying', version }),
  );
  if (!staged.ok) {
    sendUpdateProgress({ kind: 'app', phase: 'failed', version, message: staged.reason });
    await dialog.showMessageBox({
      type: 'error',
      message: 'The update could not be downloaded',
      detail: `${staged.reason ?? 'The download did not finish.'}\n\nVenueDraft ${plan.currentVersion} is unchanged and still works.`,
      buttons: ['OK'],
    });
    return null;
  }
  return staged;
}

/** Saves or journals open work, then swaps in the update and restarts. */
async function restartIntoUpdate(staged: StagedUpdate, saveWork: boolean): Promise<void> {
  await secureOpenWork(saveWork);
  await installStagedAppUpdate(staged, app.getVersion());
}

/** Keeps a verified update to install on the next quit, and says so in the window. */
async function deferUpdateToQuit(staged: StagedUpdate): Promise<void> {
  if (!staged.archivePath || !staged.version || !staged.sha256) return;
  pendingInstall = {
    version: staged.version,
    from: app.getVersion(),
    archivePath: staged.archivePath,
    sha256: staged.sha256,
    at: new Date().toISOString(),
  };
  await savePendingUpdate(app.getPath('userData'), pendingInstall).catch((error) =>
    console.error('[groundplan] could not note the staged update:', error),
  );
  await clearReminder(app.getPath('userData')).catch(() => undefined);
  clearScheduledUpdateTimer();
  sendUpdateProgress({ kind: 'app', phase: 'ready', version: staged.version });
}

/**
 * Offers an application update, downloads it, and restarts into it, or keeps
 * it to install when the app next quits.
 *
 * First open after a release (and every quiet launch check that is not snoozed)
 * gets a clear choice: update now, install now and restart later, remind me
 * later, or schedule a reminder. Before any restart, open work is saved (or, if
 * the person says not to, kept in recovery for the next launch).
 */
async function runAppUpdate(interactive: boolean, options: { requiredOnly?: boolean } = {}): Promise<void> {
  if (appUpdatePromptOpen) return;
  appUpdatePromptOpen = true;
  try {
    const staging = join(app.getPath('userData'), 'updates');
    await cleanStaging(staging);

    const plan = await checkForAppUpdate({
      currentVersion: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
    });

    if (!plan.available) {
      // A silent check that finds nothing says nothing; only a deliberate one
      // deserves an answer.
      if (interactive) {
        await dialog.showMessageBox({
          type: 'info',
          message: plan.reason === 'the application is up to date' ? 'VenueDraft is up to date' : 'No update available',
          detail:
            plan.reason === 'the application is up to date'
              ? `You are running version ${plan.currentVersion}.`
              : (plan.reason ?? 'Could not check for updates just now.'),
          buttons: ['OK'],
        });
      }
      return;
    }

    const latestVersion = plan.latestVersion ?? 'the new version';
    const staged = await stagedPendingFor(latestVersion);

    if (!plan.required) {
      // Quiet background checks that only look for required updates stop here.
      if (options.requiredOnly) return;
      // Already downloaded and waiting for a quit: a quiet check has nothing new to say.
      if (staged && !interactive) return;
      if (!staged) {
        const reminder = await loadReminder(app.getPath('userData'));
        const offer = shouldOfferUpdate(reminder, latestVersion, new Date(), interactive);
        if (!offer.offer) {
          // Keep an in-session timer armed for a scheduled remind time.
          if (offer.reason === 'scheduled') await armScheduledUpdateTimer(latestVersion);
          return;
        }
      }
    }

    const answer = await askUpdateOffer({
      version: latestVersion,
      currentVersion: plan.currentVersion,
      released: plan.released,
      title: plan.title,
      notes: plan.notes,
      changes: plan.changes,
      bytes: plan.package?.bytes,
      required: !!plan.required,
      staged: !!staged,
      canDefer: canInstallOnQuit() && !plan.required,
      unsavedWork: unsavedWorkNames(),
    });

    switch (answer.choice) {
      case 'quit':
        // Only a required update offers Quit. The usual quit path still asks
        // about unsaved work, so nothing is lost here either.
        if (plan.required) app.quit();
        return;
      case 'later':
        if (plan.required) return;
        await saveReminder(app.getPath('userData'), reminderAfterLater(latestVersion));
        clearScheduledUpdateTimer();
        return;
      case 'schedule':
        if (plan.required) return;
        await chooseUpdateSchedule(latestVersion);
        return;
      case 'on-quit': {
        if (plan.required || !canInstallOnQuit()) return;
        if (staged) {
          // Already staged: Later on the "ready" prompt keeps it for the quit.
          await deferUpdateToQuit(staged);
          return;
        }
        const downloaded = await downloadAppUpdate(plan, latestVersion);
        if (downloaded) await deferUpdateToQuit(downloaded);
        return;
      }
      case 'now': {
        const downloaded = staged ?? (await downloadAppUpdate(plan, latestVersion));
        if (!downloaded) return;
        await restartIntoUpdate(downloaded, answer.saveWork);
        return;
      }
    }
  } finally {
    appUpdatePromptOpen = false;
  }
}

/** The update card's Restart now, for an update kept for the next quit. */
async function restartToPendingUpdate(): Promise<void> {
  if (appUpdatePromptOpen) return;
  const pending = pendingInstall ?? (await loadPendingUpdate(app.getPath('userData')));
  if (!pendingStillApplies(pending, app.getVersion())) {
    await runAppUpdate(true);
    return;
  }
  const staged = await stagedPendingFor(pending.version);
  if (!staged) {
    pendingInstall = null;
    await clearPendingUpdate(app.getPath('userData')).catch(() => undefined);
    await runAppUpdate(true);
    return;
  }
  const unsaved = unsavedWorkNames();
  if (!unsaved.length) {
    await installStagedAppUpdate(staged, app.getVersion());
    return;
  }
  // Unsaved work: ask, with the same prompt, whether to save it first.
  appUpdatePromptOpen = true;
  try {
    const answer = await askUpdateOffer({
      version: pending.version,
      currentVersion: app.getVersion(),
      required: false,
      staged: true,
      canDefer: true,
      unsavedWork: unsaved,
    });
    if (answer.choice !== 'now') return;
    await restartIntoUpdate(staged, answer.saveWork);
  } finally {
    appUpdatePromptOpen = false;
  }
}

/**
 * Installs a kept update as the app quits. Called from will-quit, after every
 * window has closed (and asked about its unsaved work), so nothing is open.
 * Returns true when it took over the quit.
 */
function installPendingOnQuit(event: Electron.Event): boolean {
  const pending = pendingInstall;
  if (!pending || installingOnQuit || terminating) return false;
  if (!pendingStillApplies(pending, app.getVersion())) return false;
  installingOnQuit = true;
  event.preventDefault();
  void (async () => {
    try {
      const staged: StagedUpdate = {
        ok: true,
        archivePath: pending.archivePath,
        version: pending.version,
        sha256: pending.sha256,
      };
      const userData = app.getPath('userData');
      await clearPendingUpdate(userData).catch(() => undefined);
      if (!(await stagedArchiveIntact(staged))) return;
      await saveRollback(userData, { from: app.getVersion(), to: pending.version, at: new Date().toISOString() }).catch(
        () => undefined,
      );
      const installed = await installAppUpdate(staged, appBundlePath(), () => undefined, { relaunch: false });
      if (!installed.ok) await clearRollback(userData).catch(() => undefined);
    } catch (error) {
      console.error('[groundplan] could not install the update on quit:', error);
    } finally {
      app.exit(0);
    }
  })();
  return true;
}

/**
 * At launch: an update kept for the quit that never got installed (the app
 * crashed, was force quit, or the computer shut down) goes in now, before any
 * window opens, and the app reopens on the new version. Returns true when the
 * app is restarting.
 */
async function installPendingAtLaunch(): Promise<boolean> {
  if (e2eAutomationEnabled()) return false;
  const userData = app.getPath('userData');
  const pending = await loadPendingUpdate(userData);
  if (!pending) return false;
  await clearPendingUpdate(userData).catch(() => undefined);
  if (!pendingStillApplies(pending, app.getVersion())) return false;
  const staged: StagedUpdate = { ok: true, archivePath: pending.archivePath, version: pending.version, sha256: pending.sha256 };
  if (!(await stagedArchiveIntact(staged))) return false;
  await saveRollback(userData, { from: app.getVersion(), to: pending.version, at: new Date().toISOString() }).catch(
    () => undefined,
  );
  closeConfirmed = true;
  const installed = await installAppUpdate(staged, appBundlePath(), () => app.quit(), { relaunch: true });
  if (installed.ok) return true;
  closeConfirmed = false;
  await clearRollback(userData).catch(() => undefined);
  return false;
}

async function catalogPreferences(): Promise<{
  paths: ReturnType<typeof catalogPaths>;
  preferences: CatalogPreferences;
}> {
  const root = join(app.getPath('userData'), 'catalog');
  const paths = catalogPaths(root);
  const stored = await loadPreferences(root);
  settings ??= await loadSettings(app.getPath('userData'));
    setDefaultColors(settings.colors);
  return {
    paths,
    preferences: {
      ...stored,
      policy: settings.catalog.policy,
      smallUpdateLimit: Math.max(1, settings.catalog.smallUpdateLimitMb) * 1024 * 1024,
      checkIntervalHours: Math.max(1, settings.catalog.checkIntervalHours),
    },
  };
}

/**
 * Looks for a signed equipment-catalog update and installs it per Settings.
 *
 * Quiet on launch (unless the policy says to ask / auto-install). Interactive
 * checks always report the outcome so the Settings button is not a no-op.
 */
async function runCatalogUpdate(interactive: boolean): Promise<void> {
  const { paths, preferences } = await catalogPreferences();
  if (!interactive && !shouldCheck(preferences)) return;

  let check: Awaited<ReturnType<typeof checkForUpdate>>;
  try {
    check = await checkForUpdate(paths, app.getVersion(), preferences);
  } catch (error) {
    if (interactive) {
      await dialog.showMessageBox({
        type: 'error',
        message: 'The equipment catalog could not be checked',
        detail: String(error),
        buttons: ['OK'],
      });
    }
    return;
  }

  await savePreferences(paths.root, {
    ...preferences,
    lastCheck: check.status.lastCheck ?? new Date().toISOString(),
    lastCheckSucceeded: !check.status.offline,
  });

  if (check.status.offline) {
    if (interactive) {
      await dialog.showMessageBox({
        type: 'info',
        message: 'The equipment catalog could not be checked',
        detail: 'VenueDraft is offline, or the catalog host is unreachable. The catalog you already have is unchanged.',
        buttons: ['OK'],
      });
    }
    return;
  }

  if (check.status.blocked) {
    if (interactive) {
      await dialog.showMessageBox({
        type: 'info',
        message: 'Catalog update unavailable',
        detail: check.status.blocked,
        buttons: ['OK'],
      });
    }
    return;
  }

  if (!check.status.available || !check.plan || check.plan.kind === 'none') {
    if (interactive) {
      await dialog.showMessageBox({
        type: 'info',
        message: 'Gear catalog is up to date',
        detail: `Version ${check.status.installedVersion} · ${check.status.productCount} products.`,
        buttons: ['OK'],
      });
    }
    return;
  }

  const available = check.status.available;
  const silent = shouldInstallSilently(check.plan, preferences);
  if (!silent) {
    // Manual policy stays quiet unless the user asked; notify / large updates ask.
    if (!interactive && preferences.policy === 'manual') return;
    const size = `${(available.bytes / 1024 / 1024).toFixed(1)} MB`;
    const answer = await dialog.showMessageBox({
      type: available.urgent ? 'warning' : 'info',
      message: `Gear catalog ${available.version} is available`,
      detail:
        `${available.notes ? `${available.notes}\n\n` : ''}` +
        `You have ${check.status.installedVersion}. Download size: ${size} (${available.kind}).`,
      buttons: ['Download and install', 'Later', 'Skip this version'],
      defaultId: 0,
      cancelId: 1,
    });
    if (answer.response === 1) return;
    if (answer.response === 2) {
      await savePreferences(paths.root, {
        ...preferences,
        snoozedVersion: available.version,
        lastCheck: preferences.lastCheck,
        lastCheckSucceeded: true,
      });
      return;
    }
  }

  const applied = await applyUpdate(paths, check.plan, (progress) => {
    if (progress.phase === 'checking') return;
    sendUpdateProgress({ ...progress, phase: progress.phase, kind: 'catalog', version: check.plan?.toVersion });
  });

  if (!applied.ok) {
    await dialog.showMessageBox({
      type: 'error',
      message: 'The equipment catalog could not be updated',
      detail: `${applied.reason ?? 'The update did not finish.'}\n\nThe catalog you already have is unchanged.`,
      buttons: ['OK'],
    });
    return;
  }

  if (interactive || !silent) {
    await dialog.showMessageBox({
      type: 'info',
      message: `Gear catalog ${applied.version} installed`,
      detail: `Added ${applied.added}, updated ${applied.updated}, deprecated ${applied.deprecated}.`,
      buttons: ['OK'],
    });
  }
}

/**
 * Goes back to the version this copy replaced.
 *
 * Reuses the update pipeline unchanged — fetch a signed manifest, verify the
 * signature, verify the hash, swap — pointed at the older release rather than
 * the newest. Nothing is kept on disk for this; every release still publishes
 * its own manifest, so the way back is always describable.
 *
 * The offer only stands while the running version is the one the note says was
 * installed. After a second update, or a manual reinstall, it is withdrawn
 * rather than pointing somewhere the user did not come from.
 */
async function runAppRevert(): Promise<void> {
  if (appUpdatePromptOpen) return;
  appUpdatePromptOpen = true;
  try {
    const record = await loadRollback(app.getPath('userData'));
    if (!canRevert(record, app.getVersion())) {
      await dialog.showMessageBox({
        type: 'info',
        message: 'There is nothing to go back to',
        detail:
          record
            ? `This note describes going from ${record.from} to ${record.to}, and you are running ` +
              `${app.getVersion()}. Only the most recent update can be undone.`
            : 'VenueDraft has not updated itself on this computer, so there is no earlier version to return to.',
        buttons: ['OK'],
      });
      return;
    }

    const target = record!.from;
    const plan = await planRevert(target, {
      currentVersion: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
    });

    if (!plan.available) {
      await dialog.showMessageBox({
        type: 'error',
        message: `VenueDraft ${target} could not be prepared`,
        detail: `${plan.reason ?? 'Unknown problem.'}\n\nVenueDraft ${app.getVersion()} is unchanged and still works.`,
        buttons: ['OK'],
      });
      return;
    }

    const size = plan.package ? `${(plan.package.bytes / 1024 / 1024).toFixed(1)} MB` : 'unknown size';
    const answer = await dialog.showMessageBox({
      type: 'warning',
      title: 'Go back a version',
      message: `Replace VenueDraft ${app.getVersion()} with ${target}?`,
      detail:
        `${size} will be downloaded and checked against its signature before anything is replaced. ` +
        `VenueDraft will restart into ${target}.\n\n` +
        'Your plans, gear lists and inventory are not touched — they live outside the application. ' +
        `A plan saved by ${app.getVersion()} still opens in ${target}.\n\n` +
        `VenueDraft will offer ${plan.currentVersion} again the next time it checks for updates.`,
      buttons: [`Install ${target}`, 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (answer.response !== 0) return;

    if (!(await confirmSaveBeforeUpdate(target))) return;

    const staging = join(app.getPath('userData'), 'updates');
    await cleanStaging(staging);
    const version = target;
    sendUpdateProgress({ kind: 'app', phase: 'downloading', version, received: 0, total: plan.package?.bytes });

    const staged = await stageAppUpdate(
      plan,
      staging,
      (received, total) => sendUpdateProgress({ kind: 'app', phase: 'downloading', version, received, total }),
      undefined,
      () => sendUpdateProgress({ kind: 'app', phase: 'verifying', version }),
    );

    if (!staged.ok) {
      sendUpdateProgress({ kind: 'app', phase: 'failed', version, message: staged.reason });
      await dialog.showMessageBox({
        type: 'error',
        message: `VenueDraft ${target} could not be downloaded`,
        detail: `${staged.reason ?? 'The download did not finish.'}\n\nVenueDraft ${app.getVersion()} is unchanged and still works.`,
        buttons: ['OK'],
      });
      return;
    }

    // Going back closes the loop the note described: there is no longer an
    // update to undo, and the next check treats the newer release as an
    // ordinary offer rather than something being forced back on.
    await clearRollback(app.getPath('userData')).catch(() => undefined);
    await clearReminder(app.getPath('userData')).catch(() => undefined);
    clearScheduledUpdateTimer();
    closeConfirmed = true;
    sendUpdateProgress({ kind: 'app', phase: 'installing', version: target });
    const installed = await installAppUpdate(staged, appBundlePath(), () => app.quit());
    if (!installed.ok) {
      sendUpdateProgress({ kind: 'app', phase: 'failed', version: target, message: installed.reason });
      closeConfirmed = false;
      await dialog.showMessageBox({
        type: 'error',
        message: `VenueDraft ${target} could not be installed`,
        detail: `${installed.reason ?? 'Unknown problem.'}\n\nVenueDraft ${app.getVersion()} is unchanged.`,
        buttons: ['OK'],
      });
    }
  } finally {
    appUpdatePromptOpen = false;
  }
}

/**
 * Installs an update from a folder on a USB stick.
 *
 * Shares the last two thirds of `runAppUpdate` — verify, stage, swap — and
 * differs only in where the bytes come from. The signature and hash checks are
 * the same ones, so accepting a stick from a colleague is exactly as safe as
 * accepting a download, and neither is trusted on the strength of where it came
 * from.
 */
async function runUsbUpdate(): Promise<void> {
  const picked = await dialog.showOpenDialog(mainWindow!, {
    title: 'Install update from USB',
    message: 'Choose the VenueDraft release folder on the drive',
    properties: ['openDirectory'],
    buttonLabel: 'Use this folder',
  });
  if (picked.canceled || !picked.filePaths[0]) return;

  // Accept either the release folder or the drive it sits on, because both are
  // reasonable things to point at.
  const chosen = picked.filePaths[0];
  const folder = (await findReleaseFolder(chosen)) ?? chosen;

  const { source, reason } = await readUsbSource(folder);
  if (!source) {
    await dialog.showMessageBox({
      type: 'error',
      message: 'That folder does not hold a VenueDraft update',
      detail: reason ?? 'Unknown problem.',
      buttons: ['OK'],
    });
    return;
  }

  const plan = planUsbUpdate(source, {
    currentVersion: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
  });

  if (!plan.available) {
    await dialog.showMessageBox({
      type: 'info',
      message: 'Nothing to install',
      detail: plan.reason ?? 'That drive has no newer version for this computer.',
      buttons: ['OK'],
    });
    return;
  }

  const latestVersion = plan.latestVersion ?? 'the new version';
  const size = plan.package ? `${(plan.package.bytes / 1024 / 1024).toFixed(1)} MB` : 'unknown size';
  const answer = await dialog.showMessageBox({
    type: 'info',
    message: `Install VenueDraft ${latestVersion} from this drive?`,
    detail:
      `${plan.notes ? `${plan.notes}\n\n` : ''}You are on ${plan.currentVersion}. ${size} will be copied off the drive ` +
      `and checked against its signature before anything is replaced.\n\nVenueDraft will restart to finish installing.`,
    buttons: ['Install', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
  });
  if (answer.response !== 0) return;

  if (!(await confirmSaveBeforeUpdate(latestVersion))) return;

  const staging = join(app.getPath('userData'), 'updates');
  await cleanStaging(staging);
  // Copying off the drive and checking the signature are one step here.
  sendUpdateProgress({ kind: 'app', phase: 'verifying', version: latestVersion });

  const staged = await stageUsbUpdate(source, plan, staging);

  if (!staged.ok) {
    sendUpdateProgress({ kind: 'app', phase: 'failed', version: latestVersion, message: staged.reason });
    await dialog.showMessageBox({
      type: 'error',
      message: 'The update could not be installed',
      detail: `${staged.reason ?? 'The copy did not finish.'}\n\nVenueDraft ${plan.currentVersion} is unchanged and still works.`,
      buttons: ['OK'],
    });
    return;
  }

  await installStagedAppUpdate(staged, plan.currentVersion);
}

/** Plan windows whose renderer has installed its command listener. */
const commandListeners = new Set<number>();

/** Asks a window's renderer to run a command (same path as ⌘K) and waits for its answer. */
function runCommandInWindow(
  win: BrowserWindow,
  id: CommandId,
): Promise<{ ok: boolean; id?: string; reason?: string }> {
  const requestId = randomUUID();
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      ipcMain.removeListener('command:run-result', onResult);
      resolve({ ok: false, reason: 'Command timed out waiting for the UI' });
    }, 10_000);
    const onResult = (
      event: Electron.IpcMainEvent,
      payload: { requestId?: string; ok?: boolean; id?: string; reason?: string },
    ) => {
      if (event.sender !== win.webContents) return;
      if (!payload || payload.requestId !== requestId) return;
      clearTimeout(timeout);
      ipcMain.removeListener('command:run-result', onResult);
      resolve({ ok: Boolean(payload.ok), id: payload.id, reason: payload.reason });
    };
    ipcMain.on('command:run-result', onResult);
    win.webContents.send('command:run', { id, requestId });
  });
}

/**
 * Stream Deck / Loupedeck buttons arrive as `groundplan://run/<key>` links.
 *
 * A press while VenueDraft is starting (the button launched it) waits here
 * until the window's renderer is listening, then runs. Only the latest press
 * is kept: three presses of New Plan during a cold start mean one new plan.
 */
let pendingControlAction: ControlSurfaceAction | null = null;
/** Whether this copy registered itself as the `groundplan://` handler. */
let controlLinksRegistered = false;

/** The app window most recently in front: a plan window or the calculator. */
let lastFocusedAppWindow: BrowserWindow | null = null;
app.on('browser-window-focus', (_event, win) => {
  lastFocusedAppWindow = win;
  publishControlContext();
});

function handleControlUrl(url: string): void {
  const action = parseControlUrl(url);
  if (!action) {
    console.warn(`Ignoring unknown VenueDraft link: ${url.slice(0, 120)}`);
    return;
  }
  pendingControlAction = action;
  if (!mainWindow && startupWindowCreated) createWindow();
  flushPendingControlCommand();
}

/**
 * Types a deck's key press into the window the person was last using: the
 * calculator's number field, a dimension being typed, or the plan (arrows
 * nudge the selection or the picked wall).
 */
function typeIntoAppWindow(keystroke: ControlKeystroke): void {
  const target =
    lastFocusedAppWindow && !lastFocusedAppWindow.isDestroyed() ? lastFocusedAppWindow : focusedPlanWindow();
  if (!target || target.isDestroyed() || target.webContents.isDestroyed()) return;
  if (target.isMinimized()) target.restore();
  target.show();
  target.focus();
  const modifiers: Array<'shift' | 'alt'> = [];
  if (keystroke.shift) modifiers.push('shift');
  if (keystroke.alt) modifiers.push('alt');
  const contents = target.webContents;
  contents.sendInputEvent({ type: 'keyDown', keyCode: keystroke.keyCode, modifiers });
  if (keystroke.char) contents.sendInputEvent({ type: 'char', keyCode: keystroke.char, modifiers });
  contents.sendInputEvent({ type: 'keyUp', keyCode: keystroke.keyCode, modifiers });
}

function flushPendingControlCommand(): void {
  if (!pendingControlAction) return;
  if (pendingControlAction.keystroke) {
    const keystroke = pendingControlAction.keystroke;
    const win = focusedPlanWindow();
    // Wait for a window that can take it (startup), like commands do.
    if (!win || !commandListeners.has(win.webContents.id)) return;
    pendingControlAction = null;
    typeIntoAppWindow(keystroke);
    return;
  }
  const win = focusedPlanWindow();
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  if (!commandListeners.has(win.webContents.id)) return;
  const id = pendingControlAction.command;
  pendingControlAction = null;
  if (!id) return;
  if (win.isMinimized()) win.restore();
  // On macOS the OS already brought us forward to open the link; on Windows a
  // second launch handed it over and focusing is allowed for that handoff.
  win.show();
  win.focus();
  void runCommandInWindow(win, id).then((reply) => {
    if (!reply.ok && reply.reason) console.warn(`Control-surface ${id}: ${reply.reason}`);
  });
}

/**
 * What each window says the person is doing (item selected, walls, panning,
 * calculator), and the one in front, written where the Stream Deck plugin
 * reads it so the deck can switch to the matching page.
 */
const controlContexts = new Map<number, ControlContext>();
let publishedControlContext: ControlContext | null = null;
let controlContextTimer: ReturnType<typeof setTimeout> | null = null;

function frontControlContext(): ControlContext {
  const win = lastFocusedAppWindow && !lastFocusedAppWindow.isDestroyed() ? lastFocusedAppWindow : mainWindow;
  if (!win || win.isDestroyed()) return 'main';
  return controlContexts.get(win.webContents.id) ?? 'main';
}

function publishControlContext(): void {
  if (controlContextTimer) clearTimeout(controlContextTimer);
  // A short wait: selecting then moving fires several changes at once.
  controlContextTimer = setTimeout(() => {
    controlContextTimer = null;
    const context = frontControlContext();
    if (context === publishedControlContext) return;
    publishedControlContext = context;
    try {
      writeStreamDeckContext(app.getPath('home'), process.platform, context);
    } catch (err) {
      console.warn('Could not tell the Stream Deck plugin what is on screen:', err);
    }
  }, 120);
}

/** What Settings and the first-run offer need to know about Stream Deck. */
function controlSurfaceStatus() {
  const home = app.getPath('home');
  const installedVersion = installedStreamDeckPluginVersion(home, process.platform);
  return {
    streamDeckInstalled: streamDeckInstalled(home, process.platform),
    pluginInstalled: installedVersion !== null,
    pluginCurrent: installedVersion === streamDeckVersion(app.getVersion()),
    linksRegistered: controlLinksRegistered,
    loupedeckInstalled: loupedeckInstalled(home, process.platform),
    loupedeckProfileInstalled: loupedeckProfileInstalled(home, process.platform),
    appName: LOUPEDECK_APP_NAME,
    platform: process.platform,
  };
}

/**
 * After a VenueDraft update, refresh the Stream Deck plugin the person already
 * installed. Files only: Stream Deck picks the new copy up the next time it
 * starts, so nobody's deck restarts under them.
 */
function refreshInstalledStreamDeckPlugin(): void {
  if (!app.isPackaged) return;
  const status = controlSurfaceStatus();
  if (status.pluginInstalled && !status.pluginCurrent) {
    try {
      installStreamDeckPluginFolder(streamDeckPluginSource(), app.getPath('home'), process.platform, app.getVersion());
      // A running Stream Deck keeps the old plugin (and its old profiles) until
      // it starts again, so restart it now; 1.4.1 skipped this and the new
      // pages never showed. Left closed if it was closed.
      void streamDeckRunning(process.platform)
        .then((running) => (running ? restartStreamDeck(process.platform) : false))
        .catch((err) => console.warn('Could not restart Stream Deck:', err));
    } catch (err) {
      console.warn('Could not update the Stream Deck plugin:', err);
    }
  }
  void refreshLoupedeckAfterUpdate();
}

/**
 * Once per VenueDraft version: rewrite the Loupedeck profiles the person
 * already has with this version's buttons. Once only, so a button they changed
 * by hand is not undone on every launch.
 */
async function refreshLoupedeckAfterUpdate(): Promise<void> {
  const marker = join(app.getPath('userData'), 'deck-profiles.json');
  let done: string | null = null;
  try {
    done = (JSON.parse(readFileSync(marker, 'utf8')) as { loupedeckVersion?: string }).loupedeckVersion ?? null;
  } catch {
    done = null;
  }
  if (done === app.getVersion()) return;
  try {
    const home = app.getPath('home');
    useLoupedeckTiles();
    if (loupedeckProfileInstalled(home, process.platform)) {
      const count = await refreshLoupedeckProfiles(home, process.platform);
      if (count) console.log(`Updated ${count} Loupedeck profile(s) to this version's buttons.`);
    }
    writeFileSync(marker, JSON.stringify({ loupedeckVersion: app.getVersion() }) + '\n');
  } catch (err) {
    console.warn('Could not update the Loupedeck profile:', err);
  }
}

let loupedeckTilesLoaded = false;
/** Loads the Loupedeck key pictures (resources/loupedeck/tiles.json) once. */
function useLoupedeckTiles(): void {
  if (loupedeckTilesLoaded) return;
  loupedeckTilesLoaded = true;
  const packaged = join(process.resourcesPath, 'loupedeck', 'tiles.json');
  const file = app.isPackaged && existsSync(packaged) ? packaged : join(app.getAppPath(), 'resources', 'loupedeck', 'tiles.json');
  setLoupedeckTiles(loadLoupedeckTiles(file));
}

/** The app icon Loupedeck shows beside the profile. */
function loupedeckIconPath(): string {
  const packaged = join(process.resourcesPath, 'loupedeck', 'ApplicationIcon.png');
  if (app.isPackaged && existsSync(packaged)) return packaged;
  return join(app.getAppPath(), 'resources', 'loupedeck', 'ApplicationIcon.png');
}

/** Where the Stream Deck plugin folder ships: resources/ in a package, the repo in development. */
function streamDeckPluginSource(): string {
  const name = 'com.groundplan.controls.sdPlugin';
  const packaged = join(process.resourcesPath, 'stream-deck', name);
  if (app.isPackaged && existsSync(packaged)) return packaged;
  return join(app.getAppPath(), 'resources', 'stream-deck', name);
}

function createWindow(): void {
  // Only ever one plan window. On macOS, opening a plan from Finder at launch
  // fires 'open-file' while startup is still loading inventory; its own
  // createWindow() used to run first, then startup made a second window and
  // took over mainWindow. The first window stayed on screen, and every button
  // in it was refused as an "untrusted renderer".
  const existing = primaryPlanContext();
  if (existing) {
    if (existing.window.isMinimized()) existing.window.restore();
    existing.window.focus();
    return;
  }
  closeConfirmed = false;
  rendererReady = false;
  const win = new BrowserWindow(planWindowOptions());
  // Park whatever plan is live (none, at startup) and make this window's live.
  parkLiveContext();
  const ctx = freshPlanContext(win, true);
  planContexts.set(win.webContents.id, ctx);
  restorePlanContext(ctx);
  mainWindow = win;
  const contentsId = win.webContents.id;

  // A two-finger twist on a Mac trackpad turns the plan view. Only macOS
  // reports it here; touch screens are handled by the plan canvas itself.
  win.on('rotate-gesture', (_event, degrees) => {
    // A twist ends with one report of 0; the renderer settles on it.
    if (!win.isDestroyed()) win.webContents.send('view:rotate-gesture', degrees);
  });
  win.on('ready-to-show', () => win.show());
  win.on('focus', () => void withPlanContext(ctx, () => undefined).catch(() => undefined));
  win.on('close', (event) => {
    // Plans beside this one close first, each with its own unsaved prompt.
    const beside = besidePlanContexts();
    if (beside.length) {
      event.preventDefault();
      void closeBesideWindows(beside).then((allClosed) => {
        if (allClosed && !win.isDestroyed()) win.close();
      });
      return;
    }
    // The checks below read the live plan, so make this window's plan live.
    if (liveContext !== ctx) {
      event.preventDefault();
      void withPlanContext(ctx, () => undefined).then(() => {
        if (!win.isDestroyed()) win.close();
      });
      return;
    }
    if (harvestRunning) {
      event.preventDefault();
      harvestCancelled = true;
      if (!harvestCloseRequested) {
        harvestCloseRequested = true;
        // A stalled harvest must not keep the app from quitting: give it a
        // few seconds to stop at its next file, then close regardless.
        const giveUp = new Promise<void>((resolve) => setTimeout(resolve, 5_000));
        void Promise.race([harvestCompletion, giveUp]).finally(() => {
          harvestCloseRequested = false;
          harvestRunning = false;
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
        });
      }
      return;
    }
    if (closeConfirmed || (!(session && (session.dirty || planSidecarPending)) && !gear?.dirty))
      return;
    event.preventDefault();
    // The save prompt lives in this window. If the window is minimised, in
    // the Stage Manager strip or behind other apps, Quit looked ignored.
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      if (process.platform === 'darwin') app.focus({ steal: true });
    }
    void confirmDiscard('all').then((discard) => {
      if (!discard || !mainWindow) return;
      closeConfirmed = true;
      mainWindow.close();
    });
  });
  win.on('closed', () => {
    planContexts.delete(contentsId);
    commandListeners.delete(contentsId);
    // On macOS the process remains alive after its last window closes. Dispose
    // document-scoped state so reopening starts clean and no pending timer can
    // recreate recovery work the user deliberately discarded.
    cancelGearRecoverySchedule();
    harvestCancelled = true;
    gear = null;
    lastRemovedGear = null;
    activeGearRecoveryId = null;
    if (liveContext === ctx) disposeLivePlan();
    else ctx.session = null;
    rendererReady = false;
    if (mainWindow === win) mainWindow = null;
    closeConfirmed = false;
  });

  const startupPath = pathFromArgv(process.argv);
  if (startupPath) dispatchOpenPath(startupPath);
  win.webContents.on('did-start-loading', () => {
    rendererReady = false;
    commandListeners.delete(contentsId);
  });
  win.webContents.on('did-finish-load', () => {
    rendererReady = true;
    flushPendingOpenPath();
  });

  hardenAndLoad(win);
}

/** Drops the live plan's state; the window that owned it has gone. */
function disposeLivePlan(): void {
  cancelPlanRecoverySchedule();
  session = null;
  clearObjectLinks();
  resetPlanModel();
  planSidecarPending = false;
  activePlanRecoveryId = null;
  dimensionAssociations = {
    format: 'groundplan-dimension-associations',
    version: 1,
    entries: [],
  };
  dimensionAssociationWarning = undefined;
  liveContext = null;
}

function planWindowOptions(bounds?: Electron.Rectangle): Electron.BrowserWindowConstructorOptions {
  return {
    width: bounds?.width ?? 1440,
    height: bounds?.height ?? 900,
    ...(bounds ? { x: bounds.x, y: bounds.y } : {}),
    minWidth: 940,
    minHeight: 600,
    backgroundColor: '#141414',
    title: 'VenueDraft',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  };
}

/**
 * Splits the screen the anchor window is on: the anchor takes the left half and
 * the new window the right half. On a screen too narrow for two windows at
 * their minimum width the new one is offset over the anchor instead.
 */
function besideBounds(anchor: BrowserWindow | null): { anchor?: Electron.Rectangle; beside: Electron.Rectangle } {
  const display = anchor && !anchor.isDestroyed()
    ? screen.getDisplayMatching(anchor.getBounds())
    : screen.getPrimaryDisplay();
  const area = display.workArea;
  const half = Math.floor(area.width / 2);
  if (half >= 940) {
    return {
      anchor: { x: area.x, y: area.y, width: half, height: area.height },
      beside: { x: area.x + half, y: area.y, width: area.width - half, height: area.height },
    };
  }
  const base = anchor && !anchor.isDestroyed() ? anchor.getBounds() : area;
  return {
    beside: {
      x: Math.min(base.x + 48, area.x + area.width - 940),
      y: Math.min(base.y + 48, area.y + area.height - 600),
      width: Math.max(940, Math.min(base.width, area.width - 48)),
      height: Math.max(600, Math.min(base.height, area.height - 48)),
    },
  };
}

/**
 * Opens a second plan window beside `anchor`, as its own fully editable plan.
 *
 * `initial` says what the new window shows once its page has loaded: a plan
 * file, the New plan dialog, or the start page.
 */
function openPlanWindowBeside(
  anchor: BrowserWindow | null,
  initial: NonNullable<PlanWindowContext['initial']>,
): { ok: true; windowId: number } | { ok: false; reason: string } {
  if (initial.kind === 'open') {
    const elsewhere = planOpenElsewhere(initial.path, null);
    if (elsewhere) {
      if (elsewhere.window.isMinimized()) elsewhere.window.restore();
      elsewhere.window.focus();
      return { ok: false, reason: 'that plan is already open in another window' };
    }
  }
  const bounds = besideBounds(anchor);
  if (anchor && !anchor.isDestroyed() && bounds.anchor) {
    if (anchor.isFullScreen()) anchor.setFullScreen(false);
    if (anchor.isMaximized()) anchor.unmaximize();
    anchor.setBounds(bounds.anchor, true);
  }
  const win = new BrowserWindow(planWindowOptions(bounds.beside));
  const ctx = freshPlanContext(win, false);
  ctx.initial = initial;
  const contentsId = win.webContents.id;
  planContexts.set(contentsId, ctx);

  // A two-finger twist on a Mac trackpad turns the plan view. Only macOS
  // reports it here; touch screens are handled by the plan canvas itself.
  win.on('rotate-gesture', (_event, degrees) => {
    // A twist ends with one report of 0; the renderer settles on it.
    if (!win.isDestroyed()) win.webContents.send('view:rotate-gesture', degrees);
  });
  win.on('ready-to-show', () => win.show());
  win.on('focus', () => void withPlanContext(ctx, () => undefined).catch(() => undefined));
  win.on('close', (event) => {
    if (ctx.closeConfirmed || closeConfirmed) return;
    event.preventDefault();
    void withPlanContext(ctx, async () => {
      if (!(await confirmDiscard('plan'))) return false;
      ctx.closeConfirmed = true;
      return true;
    })
      .then((close) => {
        if (close && !win.isDestroyed()) win.close();
        else settleBesideClose(contentsId, false);
      })
      .catch(() => settleBesideClose(contentsId, false));
  });
  win.on('closed', () => {
    planContexts.delete(contentsId);
    commandListeners.delete(contentsId);
    if (liveContext === ctx) disposeLivePlan();
    ctx.session = null;
    settleBesideClose(contentsId, true);
  });
  win.webContents.on('did-finish-load', () => {
    const start = ctx.initial;
    if (!start || win.isDestroyed()) return;
    if (start.kind === 'open') win.webContents.send('menu:open-path', start.path);
    else if (start.kind === 'new') win.webContents.send('menu:new');
    ctx.initial = undefined;
  });
  hardenAndLoad(win);
  return { ok: true, windowId: contentsId };
}

/** Settles a pending closeBesideWindows step: true closed, false kept open. */
const besideCloseWaiters = new Map<number, (closed: boolean) => void>();

function settleBesideClose(id: number, closed: boolean): void {
  const settle = besideCloseWaiters.get(id);
  besideCloseWaiters.delete(id);
  settle?.(closed);
}

/** Closes plan windows opened beside the first; false if the person kept one open. */
async function closeBesideWindows(contexts: PlanWindowContext[]): Promise<boolean> {
  for (const ctx of contexts) {
    if (ctx.window.isDestroyed()) continue;
    const id = ctx.window.webContents.id;
    const closed = new Promise<boolean>((resolve) => besideCloseWaiters.set(id, resolve));
    ctx.window.close();
    if (!(await closed)) return false;
  }
  return true;
}

/** A small window holding only the calculator, so it can sit beside a plan. */
let calculatorWindow: BrowserWindow | null = null;

/** The calculator's native title bar follows nativeTheme, so match the app's theme. */
function calculatorTheme(query: string): 'dark' | 'light' | null {
  const theme = new URLSearchParams(query).get('theme');
  return theme === 'dark' || theme === 'light' ? theme : null;
}

function openCalculatorWindow(anchor: BrowserWindow | null, query: string): void {
  const theme = calculatorTheme(query);
  if (theme) nativeTheme.themeSource = theme;
  if (calculatorWindow && !calculatorWindow.isDestroyed()) {
    calculatorWindow.webContents.send('calculator:update', query);
    if (calculatorWindow.isMinimized()) calculatorWindow.restore();
    calculatorWindow.focus();
    return;
  }
  const width = 420;
  const height = 640;
  const ref = anchor && !anchor.isDestroyed() ? anchor.getBounds() : screen.getPrimaryDisplay().workArea;
  const area = screen.getDisplayMatching(ref).workArea;
  const fitsRight = ref.x + ref.width + width <= area.x + area.width;
  const x = fitsRight ? ref.x + ref.width : Math.max(area.x, ref.x + ref.width - width - 24);
  const y = Math.max(area.y, Math.min(ref.y + 80, area.y + area.height - height));
  const options = planWindowOptions({ x, y, width, height });
  calculatorWindow = new BrowserWindow({
    ...options,
    minWidth: 340,
    minHeight: 420,
    title: 'Calculator — VenueDraft',
    titleBarStyle: 'default',
    backgroundColor: theme === 'light' ? '#ffffff' : '#141414',
  });
  const win = calculatorWindow;
  // A small tool window: the app menu stays in the plan windows (and the Mac menu bar).
  if (process.platform !== 'darwin') win.removeMenu();
  win.on('ready-to-show', () => win.show());
  win.on('closed', () => {
    if (calculatorWindow === win) calculatorWindow = null;
  });
  // The calculator page makes no plan calls; it is not in planContexts, so any
  // IPC it attempted would be refused like any other untrusted page.
  hardenAndLoad(win, `calculator?${query}`);
}

/** Locks a VenueDraft window to its own page and loads the renderer into it. */
function hardenAndLoad(win: BrowserWindow, hash?: string): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const protocol = new URL(url).protocol;
      if (protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:') {
        void shell.openExternal(url);
      }
    } catch {
      // Malformed and non-allowlisted URLs stay closed.
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());

  const developmentUrl = process.env.ELECTRON_RENDERER_URL;
  const productionUrl = pathToFileURL(join(__dirname, '../renderer/index.html')).toString();
  win.webContents.on('will-navigate', (event, url) => {
    try {
      const requested = new URL(url);
      const allowed = developmentUrl
        ? requested.origin === new URL(developmentUrl).origin
        : requested.protocol === 'file:' &&
          requested.pathname === new URL(productionUrl).pathname;
      if (!allowed) event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });

  if (developmentUrl) {
    void win.loadURL(hash ? `${developmentUrl}#${hash}` : developmentUrl);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), hash ? { hash } : undefined);
  }
}

function insertMenuFromTree(nodes: Array<InsertBranch | InsertLeaf>): MenuItemConstructorOptions[] {
  return nodes.map((node) => {
    if (isInsertLeaf(node)) {
      return {
        label: node.label,
        click: () => focusedPlanWindow()?.webContents.send('menu:insert-leaf', node.id),
      };
    }
    return {
      label: node.label,
      submenu: insertMenuFromTree(node.children),
    };
  });
}

function buildMenu(): void {
  const isMac = process.platform === 'darwin';

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: 'VenueDraft',
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { label: 'Check for Updates…', click: () => void runAppUpdate(true) },
              { label: "What's New…", click: () => sendWhatsNew() },
              { label: 'Install Update from USB…', click: () => void runUsbUpdate() },
              { label: 'Go Back a Version…', click: () => void runAppRevert() },
              { type: 'separator' as const },
              {
                label: 'Settings…',
                accelerator: 'CmdOrCtrl+,',
                click: () => focusedPlanWindow()?.webContents.send('menu:settings'),
              },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: '&File',
      submenu: [
        {
          label: 'New Plan…',
          accelerator: 'CmdOrCtrl+N',
          click: () => focusedPlanWindow()?.webContents.send('menu:new'),
        },
        {
          label: 'Open Plan…',
          accelerator: 'CmdOrCtrl+O',
          click: () => focusedPlanWindow()?.webContents.send('menu:open'),
        },
        {
          label: 'Open Folder…',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => focusedPlanWindow()?.webContents.send('menu:open-folder'),
        },
        { type: 'separator' },
        {
          label: 'Open Plan Beside…',
          accelerator: 'CmdOrCtrl+Alt+O',
          click: () => focusedPlanWindow()?.webContents.send('menu:open-beside'),
        },
        {
          label: 'New Plan Beside',
          accelerator: 'CmdOrCtrl+Alt+N',
          click: () => focusedPlanWindow()?.webContents.send('menu:new-beside'),
        },
        { type: 'separator' },
        {
          label: 'Save',
          accelerator: 'CmdOrCtrl+S',
          click: () => focusedPlanWindow()?.webContents.send('menu:save'),
        },
        {
          label: 'Save As…',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => focusedPlanWindow()?.webContents.send('menu:save-as'),
        },
        { type: 'separator' },
        // Import and Export are submenus, the way Keynote and Vectorworks
        // group them, so File reads as a short list of verbs. Every entry and
        // every shortcut is unchanged; submenu accelerators fire as before.
        {
          label: 'Import',
          submenu: [
            {
              label: 'Build Plan from PDF…',
              click: () => focusedPlanWindow()?.webContents.send('menu:import-pdf'),
            },
          ],
        },
        {
          label: 'Export',
          submenu: [
            {
              label: 'Print to PDF…',
              accelerator: 'CmdOrCtrl+P',
              click: () => focusedPlanWindow()?.webContents.send('menu:print'),
            },
            { type: 'separator' },
            {
              label: 'DXF for CAD…',
              accelerator: 'CmdOrCtrl+Shift+D',
              click: () => focusedPlanWindow()?.webContents.send('menu:export-dxf'),
            },
            {
              label: 'SVG…',
              accelerator: 'CmdOrCtrl+E',
              click: () => focusedPlanWindow()?.webContents.send('menu:export-svg'),
            },
          ],
        },
        { type: 'separator' },
        ...(isMac
          ? []
          : [
              {
                label: 'Settings…',
                accelerator: 'CmdOrCtrl+,',
                click: () => focusedPlanWindow()?.webContents.send('menu:settings'),
              },
              { type: 'separator' as const },
            ]),
        isMac ? { role: 'close' as const } : { role: 'quit' as const },
      ],
    },
    {
      /**
       * The standard text-editing menu.
       *
       * Without it macOS has nothing bound to the cut/copy/paste/select-all
       * roles, so those shortcuts do nothing in any text field in the app —
       * search boxes, rename fields, sizes. Undo and Redo are listed without
       * accelerators on purpose: Cmd+Z belongs to the drawing, and the renderer
       * already leaves it alone while a text field has focus, which is what
       * lets a field keep its own native undo.
       */
      label: '&Edit',
      submenu: [
        { label: 'Undo', click: () => focusedPlanWindow()?.webContents.send('menu:undo') },
        { label: 'Redo', click: () => focusedPlanWindow()?.webContents.send('menu:redo') },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        ...(isMac ? [{ role: 'pasteAndMatchStyle' as const }] : []),
        { role: 'delete' },
        { type: 'separator' },
        {
          label: 'Group',
          accelerator: 'CmdOrCtrl+G',
          click: () => focusedPlanWindow()?.webContents.send('menu:group'),
        },
        {
          label: 'Ungroup',
          accelerator: 'CmdOrCtrl+Shift+G',
          click: () => focusedPlanWindow()?.webContents.send('menu:ungroup'),
        },
        { type: 'separator' },
        {
          label: 'Select All',
          accelerator: 'CmdOrCtrl+A',
          click: () => focusedPlanWindow()?.webContents.send('menu:select-all'),
        },
        { type: 'separator' },
        {
          label: 'Edit Walls',
          click: () => focusedPlanWindow()?.webContents.send('menu:edit-walls'),
        },
      ],
    },
    {
      label: '&Insert',
      submenu: [
        {
          label: 'Browse Insert Catalog…',
          accelerator: 'CmdOrCtrl+I',
          click: () => focusedPlanWindow()?.webContents.send('menu:insert'),
        },
        { type: 'separator' },
        ...insertMenuFromTree(INSERT_TREE),
        { type: 'separator' },
        {
          label: 'Shape Editor Wizard…',
          click: () => focusedPlanWindow()?.webContents.send('menu:shape-wizard'),
        },
        {
          label: 'Build a Stage…',
          click: () => focusedPlanWindow()?.webContents.send('menu:build-stage'),
        },
        { type: 'separator' },
        // Was in View, but it refreshes what this menu inserts.
        {
          label: 'Reload Gear and Shapes',
          click: () => focusedPlanWindow()?.webContents.send('menu:reload-gear'),
        },
      ],
    },
    {
      label: '&View',
      submenu: [
        { label: 'Zoom to Fit', accelerator: 'CmdOrCtrl+0', click: () => focusedPlanWindow()?.webContents.send('menu:fit') },
        // The plan window handles these keys itself (Option changes the
        // character a Mac types), so the menu only shows them.
        {
          label: 'Turn View',
          submenu: [
            {
              label: 'Turn Left 90°',
              accelerator: 'Alt+[',
              registerAccelerator: false,
              click: () => focusedPlanWindow()?.webContents.send('menu:rotate-left'),
            },
            {
              label: 'Turn Right 90°',
              accelerator: 'Alt+]',
              registerAccelerator: false,
              click: () => focusedPlanWindow()?.webContents.send('menu:rotate-right'),
            },
            {
              label: 'North Up',
              accelerator: 'Alt+0',
              registerAccelerator: false,
              click: () => focusedPlanWindow()?.webContents.send('menu:rotate-reset'),
            },
            { type: 'separator' },
            {
              label: 'Keep Labels Level When Turned',
              click: () => focusedPlanWindow()?.webContents.send('menu:labels-level'),
            },
          ],
        },
        { type: 'separator' },
        {
          label: 'Panels & Tools',
          submenu: [
            { label: 'Files', click: () => focusedPlanWindow()?.webContents.send('menu:mode-browse') },
            { label: 'Add Gear', click: () => focusedPlanWindow()?.webContents.send('menu:mode-place') },
            { label: 'Properties', click: () => focusedPlanWindow()?.webContents.send('menu:mode-inspect') },
            { label: 'Show Setup', click: () => focusedPlanWindow()?.webContents.send('menu:mode-setup') },
            { label: 'All Tools', click: () => focusedPlanWindow()?.webContents.send('menu:mode-draw') },
            { type: 'separator' },
            { label: 'Reset Panel Layout', click: () => focusedPlanWindow()?.webContents.send('menu:panels-reset') },
          ],
        },
        ...(!app.isPackaged
          ? [
              { type: 'separator' as const },
              { role: 'reload' as const },
              { role: 'toggleDevTools' as const },
            ]
          : []),
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      label: '&Help',
      submenu: [
        {
          label: 'Command Palette…',
          accelerator: 'CmdOrCtrl+K',
          click: () => focusedPlanWindow()?.webContents.send('menu:palette'),
        },
        {
          label: 'Keyboard Shortcuts…',
          click: () => focusedPlanWindow()?.webContents.send('menu:shortcuts'),
        },
        ...(isMac ? [{ label: "What's New…", click: () => sendWhatsNew() }] : []),
        {
          label: 'Take the Tour…',
          click: () => focusedPlanWindow()?.webContents.send('menu:guide'),
        },
        {
          label: 'Quick Actions…',
          click: () => focusedPlanWindow()?.webContents.send('menu:ai-draw'),
        },
        // On a Mac these three live in the VenueDraft menu, where macOS apps
        // keep them; Windows has no app menu, so Help carries them there.
        ...(isMac
          ? []
          : [
              { type: 'separator' as const },
              { label: 'Check for Updates…', click: () => void runAppUpdate(true) },
              { label: "What's New…", click: () => sendWhatsNew() },
              { label: 'Install Update from USB…', click: () => void runUsbUpdate() },
              { label: 'Go Back a Version…', click: () => void runAppRevert() },
            ]),
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/**
 * Only one copy of the app may run.
 *
 * On Windows a file association launches a *new* process for every plan the
 * user double-clicks. Without this the second one opens its own window with its
 * own document, and the two can end up saving over each other. Holding the lock
 * means later launches hand their path to the window already open.
 */
// Keep menus, notifications, and the Windows taskbar product-branded even
// when the app is launched through the generic Electron executable in dev.
app.setName('VenueDraft');
if (process.platform === 'win32') app.setAppUserModelId('com.groundplan.app');

if (app.isPackaged) {
  // The app was called Groundplan until 1.4, and Electron names the data folder
  // after the app. Copies updated from 1.3.x keep using their Groundplan folder
  // (settings, inventory, recent plans, AI pairing) rather than starting empty.
  // Nothing is moved, so going back a version still finds everything.
  app.setPath('userData', resolveUserDataDir(app.getPath('appData')));
}

if (!app.isPackaged) {
  // A development preview must not read or rewrite the installed app's
  // inventory, recents, or preferences while a real job is open beside it.
  app.setPath('userData', join(app.getPath('appData'), 'groundplan-development'));
}

// A developer preview uses its own data and may run beside an installed copy.
// Production still stays single-instance so two windows cannot overwrite the
// same plan on Windows.
const gotTheLock = MCP_MODE || !app.isPackaged || app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else if (!MCP_MODE) {
  app.on('second-instance', (_event, argv) => {
    // A Stream Deck / Loupedeck button on Windows and Linux: the OS starts a
    // second copy with the link on its command line, and it lands here.
    const link = controlUrlFromArgv(argv);
    if (link) {
      handleControlUrl(link);
      return;
    }
    const path = pathFromArgv(argv);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      if (path) dispatchOpenPath(path);
    }
  });
}

/**
 * Registers `groundplan://` links for control-surface buttons.
 *
 * Installed copies only: a development preview must not take the links over
 * from the copy people use. The installers also declare the link type
 * (electron-builder `protocols`), which is what macOS reads; this call keeps
 * Windows pointing at the copy that last ran after a move or reinstall.
 */
function registerControlLinks(): void {
  if (MCP_MODE || !app.isPackaged) return;
  try {
    // groundplan:// is what existing Stream Deck / Loupedeck profiles press;
    // venuedraft:// is the new name. Both run the same allow-listed commands.
    for (const scheme of CONTROL_URL_SCHEMES) {
      const ok = app.isDefaultProtocolClient(scheme) || app.setAsDefaultProtocolClient(scheme);
      if (scheme === CONTROL_URL_SCHEME) controlLinksRegistered = ok;
    }
  } catch (err) {
    console.warn('Could not register groundplan:// links:', err);
  }
}

/**
 * First launch after a 1.3.x copy updated itself: the old updater put this
 * app where Groundplan.app was, so the bundle still carries the old name in
 * Finder and Launchpad. Rename it to VenueDraft.app and start again from
 * there. Returns true when this process is about to exit for that.
 *
 * Any failure (a read-only or translocated location, a VenueDraft.app already
 * beside it) leaves the app where it is and carries on; it still works.
 */
function renameLegacyMacBundle(): boolean {
  if (process.platform !== 'darwin' || !app.isPackaged || MCP_MODE || e2eAutomationEnabled()) return false;
  const bundle = dirname(dirname(dirname(process.execPath)));
  const target = legacyBundleRenameTarget(bundle);
  if (!target) return false;
  try {
    renameSync(bundle, target);
  } catch (err) {
    console.warn(`Could not rename ${bundle} to ${target}:`, err);
    return false;
  }
  // A plan double-clicked to start the app rides along to the new launch.
  const args = pendingOpenPath ? [pendingOpenPath] : [];
  app.relaunch({ execPath: join(target, 'Contents', 'MacOS', basename(process.execPath)), args });
  app.exit(0);
  return true;
}

if (!MCP_MODE) app.whenReady().then(async () => {
  if (renameLegacyMacBundle()) return;
  // An update kept for the quit that never happened goes in now.
  try {
    if (await installPendingAtLaunch()) return;
  } catch (error) {
    console.error('[groundplan] could not install the staged update at launch:', error);
  }
  // Before anything can open a plan: chairs and tables Room Viewer draws from
  // its libraries have no outline in the plan itself.
  try {
    loadShapeLibraries();
  } catch (err) {
    console.error('Room Viewer shape libraries could not be loaded:', err);
  }
  recoveryRoot = join(app.getPath('userData'), 'recovery');
  loadSavedGrants(join(app.getPath('userData'), 'file-access.json'));
  registerControlLinks();
  refreshInstalledStreamDeckPlugin();
  // Launched by a button press (Windows, Linux): run it once the window is up.
  const startupLink = controlUrlFromArgv(process.argv);
  if (startupLink) handleControlUrl(startupLink);

  handle('recovery:list', async (): Promise<RecoveryEntry[]> => listRecoveries(recoveryRoot), []);

  handle('recovery:open', async (_event, id: string) => {
    const recovered = await readRecovery(recoveryRoot, id);
    if (recovered.entry.kind === 'plan') {
      if (planSaving) throw new Error('wait for the current plan save to finish');
      if (!(await confirmDiscard('plan'))) return null;
      const planPath =
        recovered.entry.sourcePath ?? join(recoveryRoot, recovered.entry.dataFile);
      if (recovered.entry.sourcePath && existsSync(recovered.entry.sourcePath)) {
        grantPath(recovered.entry.sourcePath);
      }
      clearObjectLinks();
      resetPlanModel();
      planSidecarPending = false;
      session = new Session(planPath, recovered.data);
      session.sideState = undoSideState;
      const associations = await loadDimensionAssociations(planPath);
      dimensionAssociations = associations.file;
      dimensionAssociationWarning = associations.warning;
      session.markRecovered(recovered.entry.sourceDigest);
      // Prefer journaled sidecars over disk — they hold work that never landed
      // beside the plan (any of .rv4 / .rs4 / .se4 / .ds4 / .rsd).
      const journaledDimensions = await readPlanRecoverySidecar(
        recoveryRoot,
        recovered.entry.id,
        'dimensions',
      );
      if (
        journaledDimensions &&
        typeof journaledDimensions === 'object' &&
        (journaledDimensions as DimensionAssociationFile).format ===
          'groundplan-dimension-associations'
      ) {
        dimensionAssociations = journaledDimensions as DimensionAssociationFile;
        dimensionAssociationWarning = undefined;
      }
      restoreDimensionLinks(session);
      await openPlanModel(planPath, session.loaded.document, unitSystem());
      const journaledCompanion = await readPlanRecoverySidecar(
        recoveryRoot,
        recovered.entry.id,
        'companion',
      );
      const parsedCompanion = parseCompanion(journaledCompanion);
      if (parsedCompanion) adoptCompanionSnapshot(parsedCompanion);
      const linkWarning = await restoreObjectLinks(planPath);
      const journaledLinks = await readPlanRecoverySidecar(
        recoveryRoot,
        recovered.entry.id,
        'links',
      );
      if (
        journaledLinks &&
        typeof journaledLinks === 'object' &&
        (journaledLinks as { format?: string }).format === 'groundplan-object-links'
      ) {
        clearObjectLinks();
        applyObjectLinkFile(journaledLinks as ObjectLinkFile, objectLinks, objectLinkKinds);
      }
      if (linkWarning && !dimensionAssociationWarning) {
        dimensionAssociationWarning = linkWarning;
      }
      activePlanRecoveryId = recovered.entry.id;
      planSidecarPending = true;
      schedulePlanRecovery(session);
      return { kind: 'plan' as const, doc: describe(session) };
    }

    if (gearSaving) throw new Error('wait for the current gear-list save to finish');
    if (!(await confirmDiscard('gear'))) return null;
    const loaded = await loadGearFileWithStatus(join(recoveryRoot, recovered.entry.dataFile));
    gear = {
      lists: loaded.lists,
      dirty: true,
      notice: 'Recovered unsaved gear work after an interrupted session. Save As to keep it.',
    };
    lastRemovedGear = null;
    activeGearRecoveryId = recovered.entry.id;
    return { kind: 'gear' as const, gear: gearState() };
  });

  handle('recovery:dismiss', async (_event, id: string) => {
    await removeRecovery(recoveryRoot, id);
    if (activePlanRecoveryId === id) activePlanRecoveryId = null;
    if (activeGearRecoveryId === id) activeGearRecoveryId = null;
    notifyRecoveryChanged();
    return { ok: true };
  });

  handle('dialog:open-file', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Open a Room Viewer plan',
      properties: ['openFile'],
      filters: [
        { name: 'VenueDraft and Room Viewer plans', extensions: PLAN_EXTENSIONS.map((e) => e.slice(1)) },
        { name: 'Shape libraries', extensions: LIBRARY_EXTENSIONS.map((e) => e.slice(1)) },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    refuseIfOpenElsewhere(result.filePaths[0]);
    if (!(await confirmDiscard('plan'))) return null;
    return openPath(grantPath(result.filePaths[0]));
  });

  handle('dialog:open-folder', async () => {
    // Usability / CDP: hang then cancel so the renderer busy-release timer can fire
    // without leaving a real macOS folder picker open.
    const e2eDelayMs = Number(process.env.GROUNDPLAN_E2E_FOLDER_DELAY_MS || 0);
    if (Number.isFinite(e2eDelayMs) && e2eDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, e2eDelayMs));
      return null;
    }
    if (process.env.GROUNDPLAN_E2E_FOLDER_CANCEL === '1') return null;

    const result = await dialog.showOpenDialog({
      title: 'Choose a folder of Room Viewer files',
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return grantDirectory(result.filePaths[0]);
  });

  handle('plan-folders:list', () => planFolderState());

  handle('plan-folders:create', async (_event, name: string, parentId: string | null) => {
    if (parentId !== null && typeof parentId !== 'string') {
      throw new Error('a valid parent folder is required');
    }
    const id = await mutatePlanFolders(
      (next) => createPlanFolder(next, name, parentId).id,
    );
    return { ok: true, id, state: await planFolderState() };
  });

  handle('plan-folders:rename', async (_event, id: string, name: string) => {
    if (typeof id !== 'string') throw new Error('a valid folder is required');
    await mutatePlanFolders((next) => renamePlanFolder(next, id, name));
    return { ok: true, state: await planFolderState() };
  });

  handle('plan-folders:update', async (_event, id: string, patch: unknown) => {
    if (typeof id !== 'string' || !patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new Error('a valid folder update is required');
    }
    await mutatePlanFolders((next) => updatePlanFolder(next, id, patch as never));
    return { ok: true, state: await planFolderState() };
  });

  handle('plan-folders:move', async (_event, id: string, parentId: string | null) => {
    if (typeof id !== 'string' || (parentId !== null && typeof parentId !== 'string')) {
      throw new Error('a valid folder destination is required');
    }
    await mutatePlanFolders((next) => movePlanFolder(next, id, parentId));
    return { ok: true, state: await planFolderState() };
  });

  handle('plan-folders:remove', async (_event, id: string) => {
    if (typeof id !== 'string') throw new Error('a valid folder is required');
    const removed = await mutatePlanFolders((next) => removePlanFolder(next, id));
    return { ok: true, removed, state: await planFolderState() };
  });

  handle('plan-folders:add-files', async (_event, folderId: string) => {
    if (
      typeof folderId !== 'string' ||
      !planFolders.folders.some((folder) => folder.id === folderId)
    ) {
      throw new Error('that plan folder no longer exists');
    }
    const result = await dialog.showOpenDialog({
      title: 'Add plans to folder',
      defaultPath: session?.path ? dirname(session.path) : undefined,
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'VenueDraft and Room Viewer plans', extensions: PLAN_EXTENSIONS.map((extension) => extension.slice(1)) },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: true, cancelled: true, added: 0, state: await planFolderState() };
    }
    for (const path of result.filePaths) {
      if (!PLAN_EXTENSIONS.includes(extname(path).toLowerCase())) {
        throw new Error(`${basename(path)} is not a supported plan file`);
      }
      await enforceFileSize(path, MAX_PLAN_BYTES);
    }
    const added = await mutatePlanFolders((next) =>
      addPlansToFolder(next, folderId, result.filePaths),
    );
    return { ok: true, added, state: await planFolderState() };
  });

  handle('plan-folders:add-current', async (_event, folderId: string) => {
    if (!session || !existsSync(session.path)) throw new Error('open a saved plan first');
    if (!PLAN_EXTENSIONS.includes(extname(session.path).toLowerCase())) {
      throw new Error('the open document is not a Room Viewer plan');
    }
    const added = await mutatePlanFolders((next) =>
      addPlansToFolder(next, folderId, [session!.path]),
    );
    return { ok: true, added, state: await planFolderState() };
  });

  handle('plan-folders:remove-plan', async (_event, folderId: string, path: string) => {
    if (typeof folderId !== 'string' || typeof path !== 'string') {
      throw new Error('a valid folder and plan are required');
    }
    const removed = await mutatePlanFolders((next) =>
      removePlanFromFolder(next, folderId, path),
    );
    return { ok: true, removed, state: await planFolderState() };
  });

  handle(
    'plan-folders:transfer-plans',
    async (_event, sourceFolderId: string, targetFolderId: string, paths: string[], mode: 'copy' | 'move') => {
      if (
        typeof sourceFolderId !== 'string' ||
        typeof targetFolderId !== 'string' ||
        !Array.isArray(paths) ||
        !paths.every((path) => typeof path === 'string') ||
        (mode !== 'copy' && mode !== 'move')
      ) {
        throw new Error('a valid batch folder operation is required');
      }
      const changed = await mutatePlanFolders((next) =>
        transferPlans(next, sourceFolderId, targetFolderId, paths, mode),
      );
      return { ok: true, changed, state: await planFolderState() };
    },
  );

  handle('plan-folders:update-plan', async (_event, folderId: string, path: string, patch: unknown) => {
    if (
      typeof folderId !== 'string' ||
      typeof path !== 'string' ||
      !patch ||
      typeof patch !== 'object' ||
      Array.isArray(patch)
    ) {
      throw new Error('a valid plan update is required');
    }
    await mutatePlanFolders((next) => updatePlanMembership(next, folderId, path, patch as never));
    return { ok: true, state: await planFolderState() };
  });

  handle('plan-folders:cleanup-missing', async (_event, folderId: string | null) => {
    if (folderId !== null && typeof folderId !== 'string') throw new Error('a valid folder is required');
    const removed = await mutatePlanFolders((next) => {
      const before = next.memberships.length;
      next.memberships = next.memberships.filter(
        (membership) =>
          (folderId != null && membership.folderId !== folderId) ||
          existsSync(membership.path) ||
          // A plan on an unplugged drive is not missing; keep it for when the
          // drive comes back.
          !volumeOnline(membership.path),
      );
      return before - next.memberships.length;
    });
    return { ok: true, removed, state: await planFolderState() };
  });

  handle('file:open', async (_event, path: string) => {
    refuseIfOpenElsewhere(requireGrantedPath(path, ALL_EXTENSIONS));
    if (!(await confirmDiscard('plan'))) return null;
    return openPath(requireGrantedPath(path, ALL_EXTENSIONS));
  });

  // --- windows ----------------------------------------------------------

  /**
   * Opens a second plan window beside this one. `kind` is 'open' (a path, or
   * the Open dialog when none is given), 'new' (the New plan dialog) or
   * 'empty' (the start page). This window's plan stays open and editable.
   */
  handle('window:open-beside', async (event, kind: string, path?: string) => {
    const anchor = BrowserWindow.fromWebContents(event.sender);
    if (kind === 'new') return openPlanWindowBeside(anchor, { kind: 'new' });
    if (kind === 'empty') return openPlanWindowBeside(anchor, { kind: 'empty' });
    if (kind !== 'open') return { ok: false, reason: 'unknown window kind' };
    let chosen = typeof path === 'string' && path ? path : null;
    if (chosen) {
      chosen = requireGrantedPath(chosen, PLAN_EXTENSIONS);
    } else {
      const result = anchor
        ? await dialog.showOpenDialog(anchor, {
            title: 'Open a plan beside this one',
            properties: ['openFile'],
            filters: [
              { name: 'VenueDraft and Room Viewer plans', extensions: PLAN_EXTENSIONS.map((e) => e.slice(1)) },
              { name: 'All files', extensions: ['*'] },
            ],
          })
        : { canceled: true, filePaths: [] as string[] };
      if (result.canceled || !result.filePaths[0]) return { ok: false, cancelled: true };
      chosen = grantPath(result.filePaths[0]);
    }
    if (!PLAN_EXTENSIONS.includes(extname(chosen).toLowerCase())) {
      return { ok: false, reason: 'only plan files open beside' };
    }
    return openPlanWindowBeside(anchor, { kind: 'open', path: chosen });
  });

  /** The plan windows that are open, for the window menu and AI assistants. */
  handle('window:list', (event) => {
    return [...planContexts.entries()]
      .filter(([, ctx]) => !ctx.window.isDestroyed())
      .map(([id, ctx]) => {
        const open = ctx === liveContext ? session : ctx.session;
        return {
          windowId: id,
          primary: ctx.primary,
          current: id === event.sender.id,
          path: open?.path ?? null,
          name: open?.loaded.name ?? null,
          dirty: !!open?.dirty,
        };
      });
  });

  /** Brings another plan window forward. */
  handle('window:focus', (_event, windowId: number) => {
    const ctx = planContexts.get(Number(windowId));
    if (!ctx || ctx.window.isDestroyed()) return { ok: false, reason: 'no such window' };
    if (ctx.window.isMinimized()) ctx.window.restore();
    ctx.window.focus();
    return { ok: true };
  });

  /** Moves the calculator into a window of its own beside this one. */
  handle('window:calculator', (event, query: string) => {
    const safe = typeof query === 'string' ? query.replace(/[^\w=&.%-]/g, '').slice(0, 300) : '';
    openCalculatorWindow(BrowserWindow.fromWebContents(event.sender), safe);
    return { ok: true };
  });

  handle('file:close-plan', async () => {
    if (!session) return true;
    if (!(await confirmDiscard('plan'))) return false;
    cancelPlanRecoverySchedule();
    session = null;
    clearObjectLinks();
    resetPlanModel();
    planSidecarPending = false;
    activePlanRecoveryId = null;
    dimensionAssociations = {
      format: 'groundplan-dimension-associations',
      version: 1,
      entries: [],
    };
    dimensionAssociationWarning = undefined;
    return true;
  });

  handle(
    'app:confirm',
    async (_event, options: {
      title: string;
      message: string;
      detail?: string;
      confirmLabel?: string;
      danger?: boolean;
    }) => {
      if (!options || typeof options.message !== 'string' || typeof options.title !== 'string') {
        return false;
      }
      const messageOptions: Electron.MessageBoxOptions = {
        type: options.danger ? 'warning' : 'question',
        title: options.title.slice(0, 120),
        message: options.message.slice(0, 500),
        detail: typeof options.detail === 'string' ? options.detail.slice(0, 2_000) : undefined,
        buttons: ['Cancel', options.confirmLabel?.slice(0, 80) || 'Continue'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      };
      const response = mainWindow
        ? await dialog.showMessageBox(mainWindow, messageOptions)
        : await dialog.showMessageBox(messageOptions);
      return response.response === 1;
    },
    false,
  );

  handle('app:set-document-state', (_event, state: {
    path?: string;
    name?: string;
    dirty?: boolean;
  }) => {
    if (!mainWindow) return;
    const name = state?.name?.trim().slice(0, 240) || 'VenueDraft';
    mainWindow.setTitle(name === 'VenueDraft' ? name : `${name} — VenueDraft`);
    if (process.platform === 'darwin') {
      mainWindow.setDocumentEdited(!!state.dirty);
      const represented =
        typeof state?.path === 'string' && grantedPaths.has(pathIdentity(state.path))
          ? grantedPaths.get(pathIdentity(state.path)) ?? ''
          : '';
      mainWindow.setRepresentedFilename(represented);
    }
  });

  // --- editing ------------------------------------------------------------

  handle('edit:clipboard-copy', (_event, ids: number[]) => copyPlanObjects(ids));

  /**
   * A selection dragged out of this window and let go at a screen point. When a
   * different plan window is under that point the items are copied and that
   * window is asked to paste them where they were dropped. They stay here.
   */
  handle('window:drop-selection', (event, ids: number[], screenX: number, screenY: number) => {
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return { ok: false, reason: 'invalid drop point' };
    const target = [...planContexts.entries()].find(([id, ctx]) => {
      if (id === event.sender.id || ctx.window.isDestroyed() || ctx.window.isMinimized()) return false;
      const b = ctx.window.getContentBounds();
      return screenX >= b.x && screenX < b.x + b.width && screenY >= b.y && screenY < b.y + b.height;
    });
    if (!target) return { ok: false, reason: 'let go over another plan window to copy the items there' };
    const copied = copyPlanObjects(ids);
    if (!copied.ok) return copied;
    const [, ctx] = target;
    const b = ctx.window.getContentBounds();
    ctx.window.focus();
    ctx.window.webContents.send('plan:drop-objects', {
      clientX: screenX - b.x,
      clientY: screenY - b.y,
      count: copied.count,
      sourceName: copied.sourceName,
    });
    return { ok: true, count: copied.count, target: ctx === liveContext ? session?.loaded.name : ctx.session?.loaded.name };
  });

  handle('edit:clipboard-status', () => {
    const clipboard = planObjectClipboard;
    return clipboard
      ? {
          ok: true,
          count: clipboard.nodes.length,
          sourceName: clipboard.sourceName,
          sourcePath: clipboard.sourcePath,
        }
      : { ok: false };
  });

  /**
   * Pastes the copied items. With `at` (plan units) they land centred on that
   * point, which is how a drag from the plan in another window drops.
   */
  handle('edit:clipboard-paste', (_event, at?: { x: number; y: number }) => {
    const clipboard = planObjectClipboard;
    if (!clipboard) return { ok: false, reason: 'copy items from a plan first' };
    if (!session) return { ok: false, reason: 'open the destination plan first' };
    const drop =
      at && typeof at === 'object' && Number.isFinite(at.x) && Number.isFinite(at.y) && clipboard.centre
        ? { dx: Math.round(at.x - clipboard.centre.x), dy: Math.round(at.y - clipboard.centre.y) }
        : null;
    if (!drop) {
      if (clipboard.pasteTarget === session.path) clipboard.pasteCount++;
      else {
        clipboard.pasteTarget = session.path;
        clipboard.pasteCount = 1;
      }
    }
    const offset = 120 * Math.min(clipboard.pasteCount, 10);
    const dx = drop ? drop.dx : offset;
    const dy = drop ? drop.dy : offset;
    const reply = applyEdit((s) => {
      const created: number[] = [];
      for (const node of clipboard.nodes) {
        const imported = importDetachedObject(s.loaded.document, clipboard.source, node, dx, dy);
        if (!imported.ok) return imported;
        if (imported.created) created.push(...imported.created);
      }
      return {
        ok: true,
        created,
        text: `${clipboard.nodes.length} item${clipboard.nodes.length === 1 ? '' : 's'} from ${clipboard.sourceName}`,
      };
    });
    if (!reply.ok && !drop) clipboard.pasteCount = Math.max(0, clipboard.pasteCount - 1);
    return reply;
  });

  handle('edit:group', (_event, ids: number[]) => {
    const s = session;
    if (!s) return { ok: false, reason: 'open a plan first' };
    if (!s.editable) return { ok: false, reason: 'this plan is read-only' };
    const requested = (Array.isArray(ids) ? ids : []).filter((id) => Number.isFinite(id) && s.index.byId.has(id));
    const members = expandLinkedIds(requested).filter((id) => s.index.byId.has(id));
    if (members.length < 2) return { ok: false, reason: 'select two or more items to group' };
    const hub = [...members].sort((a, b) => a - b)[0]!;
    // Through applyEdit so Group takes an undo step of its own. Without one,
    // Cmd+Z after grouping undid the edit before it and left the group.
    return applyEdit(
      () => {
        for (const id of members) {
          if (id === hub) continue;
          linkObjects(hub, id, 'group');
        }
        return { ok: true, text: `Grouped ${members.length} items` };
      },
      { sidecarOnly: true },
    );
  });

  handle('edit:attach-stairs', (_event, stageId: number, stairsId: number) => {
    const s = session;
    if (!s) return { ok: false, reason: 'open a plan first' };
    if (!s.editable) return { ok: false, reason: 'this plan is read-only' };
    const stage = Number(stageId);
    const stairs = Number(stairsId);
    if (!(Number.isFinite(stage) && Number.isFinite(stairs)) || stage === stairs) {
      return { ok: false, reason: 'pick a stage and a different stairs piece' };
    }
    if (!s.index.byId.has(stage) || !s.index.byId.has(stairs)) {
      return { ok: false, reason: 'object no longer exists' };
    }
    return applyEdit(
      () => {
        linkObjects(stage, stairs, 'stage-stairs');
        scheduleObjectLinkPersist();
        return { ok: true, text: 'Stairs attached to stage · move together' };
      },
      { sidecarOnly: true },
    );
  });

  handle('edit:ungroup', (_event, ids: number[]) => {
    const s = session;
    if (!s) return { ok: false, reason: 'open a plan first' };
    if (!s.editable) return { ok: false, reason: 'this plan is read-only' };
    const requested = (Array.isArray(ids) ? ids : []).filter((id) => Number.isFinite(id) && s.index.byId.has(id));
    if (!requested.length) return { ok: false, reason: 'select a group to ungroup' };
    const members = expandLinkedIds(requested);
    return applyEdit(
      () => {
        let removed = 0;
        for (let i = 0; i < members.length; i++) {
          for (let j = i + 1; j < members.length; j++) {
            if (unlinkObjects(members[i]!, members[j]!, 'group')) removed++;
          }
        }
        if (!removed) return { ok: false, reason: 'those items are not grouped' };
        scheduleObjectLinkPersist();
        return { ok: true, text: `Ungrouped ${removed} link${removed === 1 ? '' : 's'}` };
      },
      { sidecarOnly: true },
    );
  });

  /**
   * Stacks a child on a parent surface: link for move/rotate together, and
   * copy the parent's height above floor onto the child.
   */
  handle('edit:attach-stack', (_event, parentId: number, childId: number) => {
    const s = session;
    if (!s) return { ok: false, reason: 'open a plan first' };
    if (!s.editable) return { ok: false, reason: 'this plan is read-only' };
    const parent = Number(parentId);
    const child = Number(childId);
    if (!(Number.isFinite(parent) && Number.isFinite(child)) || parent === child) {
      return { ok: false, reason: 'pick a parent and a different child' };
    }
    if (!s.index.byId.has(parent) || !s.index.byId.has(child)) {
      return { ok: false, reason: 'object no longer exists' };
    }
    let elevated = false;
    const reply = applyEdit(
      () => {
        linkObjects(parent, child, 'stack-on');
        const parentElev = selectionElevation(s, parent);
        const childElev = selectionElevation(s, child);
        let note = 'Stacked: moves with parent';
        if (parentElev && childElev && parentElev.elevation >= 0) {
          // On top of the parent, not at its feet: a monitor on a table sits at the tabletop.
          const parentItem = placedItems(s.loaded.document).find((item) => item.nodeId === parent);
          const surface = parentItem && parentItem.top > parentElev.elevation ? parentItem.top : parentElev.elevation;
          const elevResult = setInstanceElevation(s, childElev.key, surface, unitSystem());
          if (elevResult.ok && elevResult.note) note = `${elevResult.note} · stacked on parent`;
          elevated = elevResult.ok;
        }
        scheduleObjectLinkPersist();
        return { ok: true, text: note };
      },
      { sidecarOnly: true },
    );
    if (reply.ok && elevated) {
      void savePlanModel(s.path, s.savedArchiveBody()).catch((error) => {
        planSidecarPending = true;
        console.error('[groundplan] could not save stack elevation:', error);
      });
    }
    return reply;
  });

  handle('edit:detach-stack', (_event, ids: number[]) => {
    const s = session;
    if (!s) return { ok: false, reason: 'open a plan first' };
    if (!s.editable) return { ok: false, reason: 'this plan is read-only' };
    const requested = (Array.isArray(ids) ? ids : []).filter((id) => Number.isFinite(id) && s.index.byId.has(id));
    if (!requested.length) return { ok: false, reason: 'select stacked items to detach' };
    const members = expandLinkedIds(requested);
    return applyEdit(
      () => {
        let removed = 0;
        for (let i = 0; i < members.length; i++) {
          for (let j = i + 1; j < members.length; j++) {
            if (unlinkObjects(members[i]!, members[j]!, 'stack-on')) removed++;
          }
        }
        if (!removed) return { ok: false, reason: 'those items are not stacked together' };
        scheduleObjectLinkPersist();
        return { ok: true, text: `Detached ${removed} stack link${removed === 1 ? '' : 's'}` };
      },
      { sidecarOnly: true },
    );
  });

  /**
   * Puts an object at a stated position, rather than nudging it by an offset.
   *
   * `edit:move` is relative, which is the right primitive for a drag but the
   * wrong one for a drawing: a plan says "the podium is at 32ft, 18ft", never
   * "the podium is 4ft left of wherever it happens to be". The centre is
   * already reported by `edit:selection`, so this closes the loop — the same
   * number a user reads back is the one they can type.
   *
   * The delta is computed here rather than in the renderer so the whole thing
   * is one undoable step and cannot drift if the selection moved in between.
   */
  handle('edit:move-to', (_event, nodeId: number, x: number | null, y: number | null, options?: PlaceMoveOverlapOptions) =>
    applyEdit((s) => {
      const node = s.index.byId.get(nodeId);
      if (!node) return { ok: false, reason: 'object no longer exists' };
      const centreX = (node.bounds.left + node.bounds.right) / 2;
      const centreY = (node.bounds.top + node.bounds.bottom) / 2;
      // A null axis is "leave this one alone", so X and Y can be committed
      // independently as the user tabs between the two fields.
      let dx = x == null ? 0 : x - centreX;
      let dy = y == null ? 0 : y - centreY;
      if (dx === 0 && dy === 0) return { ok: true };
      const resolved = resolveMoveDelta(s.loaded.document, nodeId, dx, dy, options);
      if (!resolved.ok) {
        return {
          ok: false,
          reason: resolved.reason,
          overlaps: resolved.overlaps,
          suggested: resolved.suggested,
        };
      }
      dx = resolved.dx;
      dy = resolved.dy;
      const partners = expandLinkedIds([nodeId]).filter((id) => id !== nodeId);
      const moved = moveNode(s.loaded.document, node, dx, dy);
      if (!moved.ok) return moved;
      for (const id of partners) {
        const partner = s.index.byId.get(id);
        if (!partner) continue;
        const next = moveNode(s.loaded.document, partner, dx, dy);
        if (!next.ok) return next;
      }
      return { ok: true, text: resolved.text };
    }, { skipRoundTripVerify: true }),
  );

  handle('edit:move', (_event, nodeId: number, dx: number, dy: number, options?: PlaceMoveOverlapOptions) =>
    applyEdit((s) => {
      const node = s.index.byId.get(nodeId);
      if (!node) return { ok: false, reason: 'object no longer exists' };
      const resolved = resolveMoveDelta(s.loaded.document, nodeId, dx, dy, options);
      if (!resolved.ok) {
        return {
          ok: false,
          reason: resolved.reason,
          overlaps: resolved.overlaps,
          suggested: resolved.suggested,
        };
      }
      const moveDx = resolved.dx;
      const moveDy = resolved.dy;
      // Keep stack / stage partners with a solo nudge from older callers.
      const partners = expandLinkedIds([nodeId]).filter((id) => id !== nodeId);
      const moved = moveNode(s.loaded.document, node, moveDx, moveDy);
      if (!moved.ok) return moved;
      for (const id of partners) {
        const partner = s.index.byId.get(id);
        if (!partner) continue;
        const next = moveNode(s.loaded.document, partner, moveDx, moveDy);
        if (!next.ok) return next;
      }
      return { ok: true, text: resolved.text };
    }, { skipRoundTripVerify: true }),
  );

  handle('edit:delete', (_event, nodeId: number) =>
    applyEdit((s) => {
      const node = s.index.byId.get(nodeId);
      if (!node) return { ok: false, reason: 'object no longer exists' };
      return deleteNode(s.loaded.document, s.index, node);
    }),
  );

  handle('edit:duplicate', (_event, nodeId: number, dx: number, dy: number) =>
    applyEdit((s) => {
      const node = s.index.byId.get(nodeId);
      if (!node) return { ok: false, reason: 'object no longer exists' };
      return duplicateNode(s.loaded.document, s.index, node, dx, dy);
    }),
  );

  handle('edit:recolor', (_event, nodeId: number, color: number) =>
    applyEdit((s) => {
      const node = s.index.byId.get(nodeId);
      if (!node) return { ok: false, reason: 'object no longer exists' };
      return recolorNode(s.loaded.document, node, color);
    }),
  );

  handle('edit:relabel', (_event, nodeId: number, text: string) =>
    applyEdit((s) => {
      const node = s.index.byId.get(nodeId);
      if (!node) return { ok: false, reason: 'object no longer exists' };
      return renameNode(s.loaded.document, node, text);
    }),
  );

  handle('edit:text-style', (_event, nodeId: number, patch: LabelStylePatch) =>
    applyEdit((s) => {
      if (!Number.isSafeInteger(nodeId) || !patch || typeof patch !== 'object' || Array.isArray(patch)) {
        return { ok: false, reason: 'the text formatting is invalid' };
      }
      const node = s.index.byId.get(nodeId);
      if (!node) return { ok: false, reason: 'text label no longer exists' };
      return setLabelStyle(s.loaded.document, node, patch);
    }),
  );

  // --- equipment inventory --------------------------------------------------

  handle(
    'inventory:list',
    (_event, query: string, department: string | null, category: string | null) =>
      inventoryState(query ?? '', department ?? null, (category as Category) ?? null),
  );

  handle('inventory:health', () => inventoryHealth(inventory));

  handle('inventory:merge-starter', async () => {
    const busy = inventoryBusyReason();
    if (busy) return { ok: false, reason: busy };
    const result = await mergeStarterInventory({
      inventoryFile,
      inventory,
      resourcesPath: process.resourcesPath,
      appPath: app.getAppPath(),
    });
    if (!result.ok) return { ok: false, reason: result.reason };
    ensureCategories(inventory);
    await repairOutlinesFromStarter().catch(() => null);
    await persistInventory();
    inventoryNotice =
      (result.toppedUp ?? 0) > 0
        ? `Merged ${result.toppedUp} starter equipment shapes into the library.`
        : result.seeded
          ? `Loaded ${result.items} starter gear items.`
          : 'Starter equipment was already present.';
    return inventoryMutateOk({
      seeded: result.seeded,
      toppedUp: result.toppedUp ?? 0,
      items: result.items,
    });
  });

  handle('inventory:get-photo', (_event, id: string) => {
    const item = locateInventoryItem(inventory, id);
    if (!item) return { ok: false, reason: 'item no longer exists' };
    if (!item.photoDataUrl) return { ok: true, photoDataUrl: null };
    return { ok: true, photoDataUrl: item.photoDataUrl };
  });

  /**
   * Gives every unshaped item the best drawn symbol available.
   *
   * A gear list carries names and sizes but no geometry, so those items place
   * as plain boxes. Mapping them by hand is impractical on a list of several
   * hundred, so each description is classified — projector, speaker, truss —
   * and matched to a symbol harvested from the shop's own plans.
   */
  handle('inventory:map-symbols', async () => {
    const busy = inventoryBusyReason();
    if (busy) return { ok: false, reason: busy };
    const summary = mapSymbols(inventory);
    await persistInventory();
    return inventoryMutateOk({ ...summary });
  });

  /** Folds the gear lists currently open into the inventory. */
  handle('inventory:absorb-gear', async () => {
    const busy = inventoryBusyReason();
    if (busy) return { ok: false, reason: busy };
    const summary = await absorbOpenGearIntoInventory();
    if (!summary) return { ok: false, reason: 'no gear list is open' };
    return inventoryMutateOk({ ...summary });
  });

  /** Writes the company inventory to a folder other machines can import. */
  handle('inventory:export-pack', async () => {
    const busy = inventoryBusyReason();
    if (busy) return { ok: false, reason: busy };
    const result = await dialog.showOpenDialog({
      title: 'Export inventory pack for other computers',
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Export here',
    });
    if (result.canceled || !result.filePaths[0]) return { ok: false, cancelled: true };
    const parent = grantDirectory(result.filePaths[0]);
    const destination = join(parent, `VenueDraft-inventory-${stampForPack()}`);
    const exported = await exportInventoryPack(inventoryFile, inventory, destination);
    return exported;
  });

  /** Merges an inventory pack from USB / shared folder into this install. */
  handle('inventory:import-pack', async () => {
    const busy = inventoryBusyReason();
    if (busy) return { ok: false, reason: busy };
    const result = await dialog.showOpenDialog({
      title: 'Import inventory pack',
      properties: ['openDirectory'],
      buttonLabel: 'Import from here',
    });
    if (result.canceled || !result.filePaths[0]) return { ok: false, cancelled: true };
    const source = grantDirectory(result.filePaths[0]);
    const imported = await importInventoryPack(source, inventoryFile, inventory);
    if (!imported.ok) return imported;
    inventoryNotice = `Imported inventory pack: ${imported.added} new, ${imported.updated} updated.`;
    return inventoryMutateOk({ ...imported });
  });

  /** Imports straight from a gear-list PDF or a CSV, without opening it first. */
  /**
   * Harvests real drawn symbols out of a folder of plans.
   *
   * The gear list only ever gives a name and a size, which is why items placed
   * from it come out as plain boxes. The plans themselves hold the actual
   * outlines someone drew — a projector that looks like a projector — so
   * scanning a job folder is what turns the inventory from a list into a
   * palette.
   */
  handle('inventory:harvest', async (event) => {
    if (harvestRunning) {
      return { ok: false, reason: 'an Equipment Library scan is already running' };
    }
    const chosen = await dialog.showOpenDialog({
      title: 'Import symbols from plans',
      message: 'Choose a folder of plans to take drawn symbols from.',
      properties: ['openDirectory'],
    });
    if (chosen.canceled || chosen.filePaths.length === 0) return null;
    harvestRunning = true;
    harvestCancelled = false;
    harvestCompletion = new Promise<void>((resolve) => {
      finishHarvest = resolve;
    });
    const root = chosen.filePaths[0];

    const plans: string[] = [];
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 4) return;
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (harvestCancelled) return;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) await walk(full, depth + 1);
        else if (/\.(vd|rv4|rs4|se4)$/i.test(entry.name) && !isSidecar(entry.name)) plans.push(full);
      }
    };
    let added = 0;
    let updated = 0;
    let scanned = 0;
    let failed = 0;
    let processed = 0;

    try {
      await walk(root, 0);
      for (const plan of plans) {
        if (harvestCancelled) break;
        try {
          const doc = loadBuffer(await readFile(plan), plan).document;
          const summary = mergeItems(
            inventory,
            listSymbols(doc).map((sym) => ({
              name: sym.name,
              width: sym.width,
              height: sym.height,
              sizeSource: 'symbol' as const,
              symbolPath: plan,
            })),
            new Date(),
            { type: 'plan', sourcePath: plan, label: basename(plan) },
          );
          added += summary.added;
          updated += summary.updated;
          scanned++;
        } catch {
          failed++;
        }
        processed++;
        // Periodic durable checkpoints limit crash exposure without turning a
        // large 15,000-plan scan into thousands of filesystem writes.
        if (processed % 250 === 0) await persistInventory();
        // Frequent progress plus each awaited read keeps long scans visible
        // and gives cancellation a chance between plans.
        if (processed % 10 === 0 || processed === plans.length) {
          if (!event.sender.isDestroyed()) {
            event.sender.send('inventory:harvest-progress', {
              scanned,
              processed,
              total: plans.length,
              added,
              failed,
              cancelled: harvestCancelled,
            });
          }
        }
      }

      await persistInventory();
      return {
        ok: true,
        added,
        updated,
        scanned,
        processed,
        failed,
        cancelled: harvestCancelled,
        plans: plans.length,
      };
    } finally {
      harvestRunning = false;
      finishHarvest?.();
      finishHarvest = null;
    }
  });

  handle('inventory:cancel-harvest', () => {
    if (!harvestRunning) return { ok: false, reason: 'no Equipment Library scan is running' };
    harvestCancelled = true;
    return { ok: true };
  });

  handle('inventory:import', async () => {
    const busy = inventoryBusyReason();
    if (busy) return { ok: false, reason: busy };
    const result = await dialog.showOpenDialog({
      title: 'Add to the equipment inventory',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Gear list, spreadsheet, Spotlight inventory or shapes',
          extensions: ['pdf', 'csv', 'xml', 'vd', 'rv4', 'rs4', 'se4', 'add', 'stk', 'lib', 'dxf'],
        },
        { name: 'Gear list PDF', extensions: ['pdf'] },
        { name: 'CSV', extensions: ['csv'] },
        { name: 'Vectorworks Spotlight inventory', extensions: ['xml'] },
        { name: 'Plans and shape libraries', extensions: ['vd', 'rv4', 'rs4', 'se4', 'add', 'stk', 'lib'] },
        { name: 'Symbol library exported as DXF (Vectorworks, AutoCAD)', extensions: ['dxf'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;

    let added = 0;
    let updated = 0;
    const inventoryLabels: string[] = [];
    for (const source of result.filePaths) {
      const lower = source.toLowerCase();

      // A plan or shape inventory contributes real symbols, not just names.
      if (/\.(vd|rv4|rs4|se4|add|stk|lib)$/.test(lower)) {
        const shapes = listSymbols(loadBuffer(await readFile(source), source).document);
        const summary = mergeItems(
          inventory,
          shapes.map((sym) => ({
            name: sym.name,
            width: sym.width,
            height: sym.height,
            sizeSource: 'symbol' as const,
            symbolPath: source,
          })),
          new Date(),
          {
            type: /\.(add|stk|lib)$/.test(lower) ? 'symbol-library' : 'plan',
            sourcePath: source,
            label: basename(source),
          },
        );
        added += summary.added;
        updated += summary.updated;
        continue;
      }

      // A symbol library exported from Vectorworks (or any CAD) as DXF: every
      // named block becomes a placeable outline.
      if (lower.endsWith('.dxf')) {
        const read = readDxfSymbols(await readFile(source));
        if (!read.ok) return { ok: false, reason: `${basename(source)}: ${read.reason}` };
        const { items } = dxfSymbolItems(read.symbols, basename(source), []);
        const summary = mergeItems(
          inventory,
          items.map((item) => ({
            name: item.name,
            department: item.department,
            width: item.width,
            height: item.height,
            sizeSource: 'symbol' as const,
            notes: item.notes,
            tracedIcon: item.tracedIcon,
            mappedBy: item.mappedBy,
            mapReason: item.mapReason,
          })),
          new Date(),
          { type: 'symbol-library', sourcePath: source, label: basename(source) },
        );
        added += summary.added;
        updated += summary.updated;
        continue;
      }

      if (lower.endsWith('.xml')) {
        const parsed = parseSpotlightInventoryXml(await readFile(source, 'utf8'));
        if (!parsed.ok) return { ok: false, reason: parsed.reason };
        const label = parsed.meta.name?.trim() || basename(source);
        if (parsed.meta.name?.trim()) inventoryLabels.push(parsed.meta.name.trim());
        const summary = mergeItems(inventory, parsed.items, new Date(), {
          type: 'spotlight-xml',
          sourcePath: source,
          label,
        });
        added += summary.added;
        updated += summary.updated;
        continue;
      }

      if (lower.endsWith('.csv')) {
        const summary = mergeItems(
          inventory,
          parseCsv(await readFile(source, 'utf8')),
          new Date(),
          { type: 'csv', sourcePath: source, label: basename(source) },
        );
        added += summary.added;
        updated += summary.updated;
        continue;
      }

      const lists = await importGearPdf(new Uint8Array(await readFile(source)), source);
      for (const list of lists) {
        for (const department of list.departments) {
          const incoming = [];
          for (const item of walkItems({ ...list, departments: [department] })) {
            if (item.note) continue;
            const size = parseDimensions(item.description);
            incoming.push({
              name: item.description,
              department: department.name,
              quantity: item.quantity,
              width: size.source === 'parsed' ? size.width : undefined,
              height: size.source === 'parsed' ? size.height : undefined,
              sizeSource: size.source === 'parsed' ? ('parsed' as const) : ('unknown' as const),
            });
          }
          const summary = mergeItems(inventory, incoming, new Date(), {
            id: list.jobNumber
              ? `gear-job:${normaliseName(list.jobNumber)}`
              : list.sourceFingerprint
                ? `gear-source:${list.sourceFingerprint}`
                : `gear-source-path:${canonicalPath(source)}:${list.title}`,
            type: 'gear-pdf',
            jobId: list.id ?? list.jobNumber,
            label: list.title,
            sourcePath: source,
          });
          added += summary.added;
          updated += summary.updated;
        }
      }
    }

    await persistInventory();
    return inventoryMutateOk({
      added,
      updated,
      files: result.filePaths.length,
      inventoryName: inventoryLabels.length === 1 ? inventoryLabels[0] : undefined,
      inventoryNames: inventoryLabels.length > 0 ? inventoryLabels : undefined,
    });
  });

  handle('inventory:add', async (_event, name: string, department?: string) => {
    const busy = inventoryBusyReason();
    if (busy) return { ok: false, reason: busy };
    const summary = mergeItems(inventory, [{ name, department }], new Date(), {
      id: `manual:${normaliseName(name)}`,
      type: 'manual',
      label: name.trim(),
    });
    if (summary.added > 0) await persistInventory();
    const created = inventory.items.find((i) => normaliseName(i.name) === normaliseName(name));
    return summary.added > 0
      ? inventoryMutateOk({ id: created?.id })
      : { ok: false, reason: 'already in the inventory' };
  });

  handle(
    'inventory:update',
    async (
      _event,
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
    ) => {
      const busy = inventoryBusyReason();
      if (busy) return { ok: false, reason: busy };
      if (!patch || typeof id !== 'string') return { ok: false, reason: 'invalid equipment edit' };
      if (patch.tracedIcon) {
        if (!patch.tracedIcon.paths?.length) return { ok: false, reason: 'the traced outline is empty' };
        for (const path of patch.tracedIcon.paths) {
          if (typeof path.closed !== 'boolean' || !Array.isArray(path.points)) {
            return { ok: false, reason: 'the traced outline is malformed' };
          }
          for (const value of path.points) {
            if (typeof value !== 'number' || !Number.isFinite(value)) {
              return { ok: false, reason: 'the traced outline is malformed' };
            }
          }
        }
      }
      if (typeof patch.photoDataUrl === 'string') {
        // Cap stored photos so the inventory JSON stays portable.
        if (patch.photoDataUrl.length > 350_000) {
          return { ok: false, reason: 'that photo is too large. Try a smaller image' };
        }
        if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(patch.photoDataUrl)) {
          return { ok: false, reason: 'photo must be a PNG or JPEG' };
        }
      }
      const updated = updateInventoryItem(inventory, id, patch);
      if (!updated.ok) return { ok: false, reason: updated.reason };
      if (updated.changed) {
        await persistInventory();
        lastRemovedInventory = null;
      }
      return inventoryMutateOk({ changed: updated.changed, id });
    },
  );

  /**
   * Copies an item so a shop can keep variations of the same thing.
   *
   * Sizes, department and drawn symbol come across, because a variation is
   * nearly always the same object with a different name — "Round 60" in gold
   * linen" is still a 60 inch round.
   */
  handle('inventory:duplicate', async (_event, id: string, name?: string) => {
    const busy = inventoryBusyReason();
    if (busy) return { ok: false, reason: busy };
    const item = locateInventoryItem(inventory, id);
    if (!item) return { ok: false, reason: 'item no longer exists' };

    let wanted = name?.trim() || `${item.name} (copy)`;
    if (inventory.items.some((i) => normaliseName(i.name) === normaliseName(wanted))) {
      let n = 2;
      while (inventory.items.some((i) => normaliseName(i.name) === normaliseName(`${wanted} ${n}`))) n++;
      wanted = `${wanted} ${n}`;
    }

    const beforeIds = new Set(inventory.items.map((i) => i.id));
    mergeItems(
      inventory,
      [
        {
          name: wanted,
          department: item.department,
          width: item.width,
          height: item.height,
          sizeSource: item.sizeSource,
          symbolPath: item.symbolPath,
          symbolName: item.symbolName,
          symbolAsset: item.symbolAsset,
          mappedBy: item.mappedBy,
          mapReason: item.mapReason,
          tracedIcon: item.tracedIcon,
          photoDataUrl: item.photoDataUrl,
          notes: item.notes,
        },
      ],
      new Date(),
      { id: `manual-copy:${item.id}:${normaliseName(wanted)}`, type: 'manual', label: wanted },
    );

    const copy = inventory.items.find((i) => !beforeIds.has(i.id) && normaliseName(i.name) === normaliseName(wanted));
    if (!copy) return { ok: false, reason: 'could not create the copy' };
    // A copy starts unused rather than inheriting the original's history.
    copy.timesSeen = 1;
    copy.peakQuantity = 0;
    copy.category = item.category;

    await persistInventory();
    return inventoryMutateOk({ id: copy.id });
  });

  /**
   * Plan-view previews for inventory rows.
   *
   * Batched, because the palette wants one per visible row and each is a
   * lookup into an already-parsed plan rather than a round trip worth making
   * individually.
   */
  handle(
    'inventory:thumbnails',
    async (_event, ids: string[]) => {
      const out: Record<string, Thumbnail | null> = {};
      for (const id of ids ?? []) {
        const item = inventory.items.find((i) => i.id === id);
        if (!item?.symbolPath || !existsSync(item.symbolPath)) {
          out[id] = null;
          continue;
        }

        const name = item.symbolName ?? item.name;
        const key = `${item.symbolPath}::${name}`;
        if (thumbnailCache.has(key)) {
          out[id] = thumbnailCache.get(key) ?? null;
          continue;
        }

        try {
          let scene = symbolSceneCache.get(item.symbolPath);
          if (!scene) {
            let doc = symbolCache.get(item.symbolPath);
            if (!doc) {
              doc = loadBuffer(await readFile(item.symbolPath), item.symbolPath).document;
              symbolCache.set(item.symbolPath, doc);
            }
            scene = buildScene(doc);
            symbolSceneCache.set(item.symbolPath, scene);
          }
          const source = symbolCache.get(item.symbolPath);
          const thumbnail =
            symbolThumbnail(scene, name) ??
            (source && isLibrary(source) ? libraryThumbnail(source, name) : null);
          thumbnailCache.set(key, thumbnail);
          out[id] = thumbnail;
        } catch {
          // A preview is a nicety; an unreadable source just means no picture.
          thumbnailCache.set(key, null);
          out[id] = null;
        }
      }
      return out;
    },
    {},
  );

  /**
   * Adds an item whose outline was traced from a picture.
   *
   * The geometry is stored on the item rather than pointing at a plan file,
   * because there is no plan behind it — the shape came from a datasheet or a
   * photograph. It shows in the palette immediately and travels with the
   * inventory.
   */
  handle(
    'inventory:add-traced',
    async (
      _event,
      payload: {
        name: string;
        width: number;
        height: number;
        paths: Array<{ points: number[]; closed: boolean }>;
        category?: string;
        notes?: string;
        department?: string;
      },
    ) => {
      const busy = inventoryBusyReason();
      if (busy) return { ok: false, reason: busy };
      const name = payload?.name?.trim();
      if (!name) return { ok: false, reason: 'the item needs a name' };
      if (!payload.paths?.length) return { ok: false, reason: 'the traced outline is empty' };
      if (!(payload.width > 0) || !(payload.height > 0)) {
        return { ok: false, reason: 'the item needs a real width and depth' };
      }
      if (inventory.items.some((i) => normaliseName(i.name) === normaliseName(name))) {
        return { ok: false, reason: `there is already an item called "${name}"` };
      }

      // An outline is numbers. Anything else means something came along with
      // it that should not have.
      for (const path of payload.paths) {
        if (typeof path.closed !== 'boolean' || !Array.isArray(path.points)) {
          return { ok: false, reason: 'the traced outline is malformed' };
        }
        for (const value of path.points) {
          if (typeof value !== 'number' || !Number.isFinite(value)) {
            return { ok: false, reason: 'the traced outline is malformed' };
          }
        }
      }

      mergeItems(inventory, [
        {
          name,
          width: payload.width,
          height: payload.height,
          sizeSource: 'user',
          department: payload.department?.trim() || undefined,
          notes: payload.notes?.trim() || undefined,
        },
      ]);
      const created = inventory.items.find((i) => normaliseName(i.name) === normaliseName(name));
      if (created) {
        const forced = payload.category?.trim();
        const chosen = forced && forced in CATEGORY_LABELS;
        created.category = chosen
          ? (forced as keyof typeof CATEGORY_LABELS)
          : classify(name).category;
        // A category somebody picked is a decision, not a guess, and must
        // survive every future improvement to the classifier.
        created.categoryBy = chosen ? 'user' : 'auto';
        created.tracedIcon = { paths: payload.paths, width: payload.width, height: payload.height };
        if (payload.notes?.trim()) created.notes = payload.notes.trim();
        if (payload.department?.trim()) created.department = payload.department.trim();
      }

      await persistInventory();
      return inventoryMutateOk({ id: created?.id });
    },
  );

  handle('inventory:remove', async (_event, id: string) => {
    const busy = inventoryBusyReason();
    if (busy) return { ok: false, reason: busy };
    const removed = removeInventoryItem(inventory, id);
    if (!removed.ok) return { ok: false, reason: removed.reason };
    if (!removed.changed || !removed.value) return { ok: false, reason: 'the equipment item was not removed' };
    lastRemovedInventory = removed.value;
    await persistInventory();
    return inventoryMutateOk({ undoAvailable: true });
  });

  handle('inventory:restore-last', async () => {
    const busy = inventoryBusyReason();
    if (busy) return { ok: false, reason: busy };
    if (!lastRemovedInventory) {
      return { ok: false, reason: 'there is no deleted equipment item to restore' };
    }
    const restored = restoreInventoryItem(inventory, lastRemovedInventory);
    if (!restored.ok) return { ok: false, reason: restored.reason };
    if (!restored.changed || !restored.value) {
      return { ok: false, reason: 'the equipment item was not restored' };
    }
    lastRemovedInventory = null;
    await persistInventory();
    return inventoryMutateOk({ restoredId: restored.value.id });
  });

  /** Places a inventory item, using its remembered footprint when it has one. */
  handle(
    'inventory:place',
    async (_event, id: string, x: number, y: number, options?: PlaceMoveOverlapOptions) => {
    const item = locateInventoryItem(inventory, id);
    if (!item) return { ok: false, reason: 'item no longer exists' };

    let atX = x;
    let atY = y;
    let alignAngle: number | null = null;
    if (wantsWallSnap(item.name) && session) {
      try {
        const derived = deriveRoom(session.loaded.document);
        const snap = nearestWallSnap(derived.room.walls, x, y);
        if (snap) {
          atX = snap.x;
          atY = snap.y;
          alignAngle = doorFacingTurn(snap, item.name, roomSideOf(derived.room, snap));
        }
      } catch {
        // Keep free placement.
      }
    }

    const placeAt = { x: atX, y: atY };
    const guarded = (run: (s: Session) => EditRunResult) =>
      applyEdit((s) => settlePlacedOverlap(s.loaded.document, paintNew(s, run(s), item.name), placeAt, options));

    const extraTurn = placementTurnRadians(options);
    const finish = (reply: EditRunResult & { doc?: OpenResult; method?: string }) => {
      const turn = (alignAngle ?? 0) + extraTurn;
      if (!reply.ok || turn === 0 || !reply.created?.length) return reply;
      const rotated = applyEdit((s) => {
        const node = s.index.byId.get(reply.created![0]!);
        if (!node) return { ok: false, reason: 'placed item missing' };
        return rotateNode(s.loaded.document, node, turn);
      });
      if (!rotated.ok) return reply;
      return { ...reply, doc: rotated.doc, created: reply.created, method: reply.method };
    };

    const placeAsBox = () =>
      finish(
        guarded((s) =>
          placeGear(
            s.loaded.document,
            s.index,
            item.name,
            atX,
            atY,
            item.width && item.height ? { width: item.width, height: item.height } : undefined,
          ),
        ),
      );

    if (item.symbolPath && existsSync(item.symbolPath)) {
      let source = symbolCache.get(item.symbolPath);
      if (!source) {
        try {
          source = loadBuffer(await readFile(item.symbolPath), item.symbolPath).document;
          symbolCache.set(item.symbolPath, source);
        } catch {
          // An unreadable or unplugged source is not a reason to fail the
          // placement; fall through and draw the item as a sized box.
          source = undefined;
        }
      }
      const from = source;
      if (!from) {
        // Doors with empty source geometry must synthesize, not stamp a box husk.
        if (prefersDoorSynthesis(item.name, item.category)) return placeAsBox();
        // Prefer the item's own traced silhouette over a generic box when the
        // harvested symbol file is missing.
        if (item.tracedIcon?.paths?.length) {
          return finish(
            guarded((s) =>
              placeTracedIcon(s.loaded.document, s.index, item.name, atX, atY, item.tracedIcon!),
            ),
          );
        }
        return placeAsBox();
      }
      // A matched item borrows a shape drawn under a different name — the gear
      // list says "Panasonic PT-RZ21KU", the drawing says "LCD Projector".
      const lookFor = item.symbolName ?? item.name;
      // A shape library holds definitions — an `RVChair`, an `RVAVItem` — not
      // placements. Copying one across brings its drawing but not its identity:
      // it lands as an `RVChair`, so the plan cannot name it, count it, or list
      // it in the inventory. Rebuilding it as a placement is what makes an item
      // put down from the palette the same kind of object as everything else on
      // the drawing.
      if (isLibrary(from)) {
        const built = guarded((s) => placeFromLibrary(s.loaded.document, from, lookFor, atX, atY));
        if (built.ok) return finish({ ...built, method: built.method ?? 'library' });
        if (built.overlaps) return built;
      }
      const imported = guarded((s) => importSymbol(s.loaded.document, s.index, from, lookFor, atX, atY));
      // Fall through to a drawn box only if the symbol could not be brought in.
      if (imported.ok) return finish({ ...imported, method: imported.method ?? 'symbol' });
      if (imported.overlaps) return imported;
    }

    // Empty door symbols fall through here — synthesize jamb/leaf/swing instead
    // of placing the harvested box husk from tracedIcon.
    if (prefersDoorSynthesis(item.name, item.category)) return placeAsBox();

    if (item.tracedIcon?.paths?.length) {
      return finish(
        guarded((s) =>
          placeTracedIcon(s.loaded.document, s.index, item.name, atX, atY, item.tracedIcon!),
        ),
      );
    }

    return placeAsBox();
  },
  );

  // --- gear lists ---------------------------------------------------------

  handle('gear:import', async () => {
    if (gearSaving) throw new Error('wait for the current gear-list save to finish');
    const e2eImport = process.env.GROUNDPLAN_E2E_IMPORT_PATH?.trim();
    let source: string | undefined;
    if (e2eImport) {
      if (!(await confirmDiscard('gear'))) return null;
      source = grantPath(requireGrantedPath(e2eImport, ['.pdf']));
    } else {
      const result = await dialog.showOpenDialog({
        title: 'Import a gear list',
        properties: ['openFile'],
        filters: [{ name: 'Gear list PDF', extensions: ['pdf'] }],
      });
      if (result.canceled || !result.filePaths[0]) return null;
      if (!(await confirmDiscard('gear'))) return null;
      source = grantPath(result.filePaths[0]);
    }
    await enforceFileSize(source, MAX_IMPORT_BYTES);
    const lists = await importGearPdf(new Uint8Array(await readFile(source)), source);
    gear = { lists, dirty: true };
    lastRemovedGear = null;
    activeGearRecoveryId = null;
    scheduleGearRecovery();
    const absorbed = await maybeAutoAbsorbGear();
    if (absorbed) gear.notice = absorbed;
    return gearState();
  });

  handle('gear:import-path', async (_event, source: string) => {
    if (gearSaving) throw new Error('wait for the current gear-list save to finish');
    if (!(await confirmDiscard('gear'))) return null;
    source = requireGrantedPath(source, ['.pdf']);
    await enforceFileSize(source, MAX_IMPORT_BYTES);
    const lists = await importGearPdf(new Uint8Array(await readFile(source)), source);
    gear = { lists, dirty: true };
    lastRemovedGear = null;
    activeGearRecoveryId = null;
    scheduleGearRecovery();
    const absorbed = await maybeAutoAbsorbGear();
    if (absorbed) gear.notice = absorbed;
    return gearState();
  });

  handle('gear:new', async () => {
    if (gearSaving) throw new Error('wait for the current gear-list save to finish');
    if (!(await confirmDiscard('gear'))) return null;
    gear = { lists: [createBlankGearList()], dirty: true };
    lastRemovedGear = null;
    activeGearRecoveryId = null;
    scheduleGearRecovery();
    return gearState();
  });

  handle('gear:open-path', async (_event, path: string) => {
    if (gearSaving) throw new Error('wait for the current gear-list save to finish');
    if (!(await confirmDiscard('gear'))) return null;
    path = requireGrantedPath(path, ['.json']);
    await enforceFileSize(path, MAX_IMPORT_BYTES);
    const loaded = await loadGearFileWithStatus(path);
    const notice = loaded.recoveredFromBackup
      ? 'Recovered this gear list from its last-good backup. The damaged file was quarantined.'
      : loaded.migration.changed
        ? 'Updated this gear list to the current safe format. Its original IDs and hierarchy were preserved.'
        : undefined;
    gear = {
      lists: loaded.lists,
      path,
      dirty: loaded.migration.changed,
      notice,
      savedDigest: sha256(await readFile(path)),
    };
    lastRemovedGear = null;
    activeGearRecoveryId = null;
    return gearState();
  });

  handle('gear:open', async () => {
    if (gearSaving) throw new Error('wait for the current gear-list save to finish');
    const result = await dialog.showOpenDialog({
      title: 'Open a gear list',
      properties: ['openFile'],
      filters: [{ name: 'VenueDraft gear list', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    if (!(await confirmDiscard('gear'))) return null;
    const path = grantPath(result.filePaths[0]);
    await enforceFileSize(path, MAX_IMPORT_BYTES);
    const loaded = await loadGearFileWithStatus(path);
    const notice = loaded.recoveredFromBackup
      ? 'Recovered this gear list from its last-good backup. The damaged file was quarantined.'
      : loaded.migration.changed
        ? 'Updated this gear list to the current safe format. Save once to keep the migration.'
        : undefined;
    gear = {
      lists: loaded.lists,
      path,
      dirty: loaded.migration.changed,
      notice,
      savedDigest: sha256(await readFile(path)),
    };
    lastRemovedGear = null;
    activeGearRecoveryId = null;
    return gearState();
  });

  handle('gear:save', (_event, saveAs: boolean) => saveGearDocument(saveAs === true));

  handle(
    'show:get',
    async (): Promise<ShowLinkState> => showLinkState(session?.path, gear?.path),
    { manifest: null, linked: false, reason: 'Show link could not be read' },
  );

  handle('show:link-current', async (_event, listIndex: number) => {
    const list = gear?.lists[listIndex];
    if (!session) return { ok: false, reason: 'open a plan first' };
    if (!gear || !list) return { ok: false, reason: 'open a gear list first' };
    if (!gear.path) return { ok: false, reason: 'save the gear list before linking it to a Show' };
    if (gear.dirty) return { ok: false, reason: 'save the latest gear changes before linking this pair' };
    const show = await linkShow(session.path, gear.path, list);
    grantPath(showFileFor(session.path));
    return { ok: true, show };
  });

  /** Compares the open gear list against what the open plan actually shows. */
  handle('gear:reconcile', async (_event, listIndex: number): Promise<ReconcileReport | null> => {
    const list = gear?.lists[listIndex];
    if (!list || !session) return null;
    const show = await showLinkState(session.path, gear?.path);
    return reconcile(list, session.scene, {
      planId: show.manifest?.id,
      planRevision: session.revision,
      planPath: session.path,
    });
  });

  handle('gear:export-csv', async (_event, listIndex: number) => {
    const list = gear?.lists[listIndex];
    if (!list) return null;
    const { toCsv } = await import('../gear/model.js');
    const result = await dialog.showSaveDialog({
      title: 'Export gear list as CSV',
      defaultPath: `${list.title.replace(/[\\/:*?"<>|]/g, '-')}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (result.canceled || !result.filePath) return null;
    await atomicWriteFile(result.filePath, toCsv(list), {
      backupPath: existsSync(result.filePath) ? `${result.filePath}.bak` : undefined,
    });
    return grantPath(result.filePath);
  });

  handle('gear:update', (_event, listIndex: number, itemId: string, patch: GearItemPatch) => {
    const list = gear?.lists[listIndex];
    if (!list || !gear) return { ok: false, reason: 'no gear list is open' };
    if (!patch || typeof itemId !== 'string') return { ok: false, reason: 'invalid gear edit' };

    if (patch.remove) {
      const removed = removeGearItem(list, itemId);
      if (!removed.ok) return { ok: false, reason: removed.reason };
      if (!removed.changed || !removed.value) return { ok: false, reason: 'the gear row was not removed' };
      lastRemovedGear = { listId: list.id, listIndex, removed: removed.value };
      gear.dirty = true;
      scheduleGearRecovery();
      return { ok: true, gear: gearState(), undoAvailable: true };
    }

    const updated = updateGearItem(list, itemId, {
      checked: patch.checked,
      quantity: patch.quantity,
      description: patch.description,
    });
    if (!updated.ok) return { ok: false, reason: updated.reason };
    if (updated.changed) {
      gear.dirty = true;
      lastRemovedGear = null;
      scheduleGearRecovery();
    }
    return { ok: true, gear: gearState(), changed: updated.changed };
  });

  handle('gear:restore-last', () => {
    if (!gear || !lastRemovedGear) return { ok: false, reason: 'there is no deleted gear row to restore' };
    const list = gear.lists[lastRemovedGear.listIndex];
    if (!list || (lastRemovedGear.listId && list.id !== lastRemovedGear.listId)) {
      lastRemovedGear = null;
      return { ok: false, reason: 'the deleted row belongs to a different gear list' };
    }
    const restored = restoreGearItem(list, lastRemovedGear.removed);
    if (!restored.ok) return { ok: false, reason: restored.reason };
    if (!restored.changed || !restored.value) return { ok: false, reason: 'the gear row was not restored' };
    lastRemovedGear = null;
    gear.dirty = true;
    scheduleGearRecovery();
    return { ok: true, gear: gearState(), restoredId: restored.value.id };
  });

  handle(
    'gear:add',
    (
      _event,
      listIndex: number,
      departmentId: string,
      parentId: string | null,
      description: string,
      quantity = 1,
    ) => {
      const list = gear?.lists[listIndex];
      if (!list || !gear) return { ok: false, reason: 'no gear list is open' };
      const department = list.departments.find((d) => d.id === departmentId);
      if (!department) return { ok: false, reason: 'department no longer exists' };

      const qty = Number.isInteger(quantity) && quantity >= 0 ? quantity : 1;
      const item = {
        id: nextId(),
        quantity: qty,
        description: description.trim() || 'New item',
        children: [],
      };
      if (parentId) {
        const parent = locateGearItem(list, parentId);
        if (!parent) return { ok: false, reason: 'package no longer exists' };
        parent.item.children.push(item);
      } else {
        department.items.push(item);
      }

      list.revision = (Number.isSafeInteger(list.revision) ? list.revision! : 0) + 1;
      gear.dirty = true;
      lastRemovedGear = null;
      scheduleGearRecovery();
      return { ok: true, gear: gearState(), createdId: item.id };
    },
  );

  handle('gear:duplicate', (_event, listIndex: number, itemId: string) => {
    const list = gear?.lists[listIndex];
    if (!list || !gear) return { ok: false, reason: 'no gear list is open' };
    const located = locateGearItem(list, itemId);
    if (!located) return { ok: false, reason: 'item no longer exists' };
    const copy = cloneGearItem(located.item, `${located.item.description} (copy)`);
    located.siblings.splice(located.index + 1, 0, copy);
    list.revision = (Number.isSafeInteger(list.revision) ? list.revision! : 0) + 1;
    gear.dirty = true;
    lastRemovedGear = null;
    scheduleGearRecovery();
    return { ok: true, gear: gearState(), createdId: copy.id };
  });

  handle('gear:add-department', (_event, listIndex: number, name: string) => {
    const list = gear?.lists[listIndex];
    if (!list || !gear) return { ok: false, reason: 'no gear list is open' };
    const trimmed = name.trim();
    if (!trimmed) return { ok: false, reason: 'enter a department name' };
    if (list.departments.some((d) => normaliseName(d.name) === normaliseName(trimmed))) {
      return { ok: false, reason: 'that department already exists' };
    }
    const department = { id: nextId('dept'), name: trimmed, items: [] };
    list.departments.push(department);
    list.revision = (Number.isSafeInteger(list.revision) ? list.revision! : 0) + 1;
    gear.dirty = true;
    lastRemovedGear = null;
    scheduleGearRecovery();
    return { ok: true, gear: gearState(), createdId: department.id };
  });

  handle(
    'plan:place-gear',
    async (_event, description: string, x: number, y: number, options?: PlaceMoveOverlapOptions) => {
    // Prefer the company inventory when this description is already sized or
    // has a real silhouette — absorb and harvest are wasted if gear placement
    // always synthesizes a bare box.
    const desc = description.trim();
    let atX = x;
    let atY = y;
    let alignAngle: number | null = null;
    // Doors belong on the room perimeter — free-floating swings never match a print.
    if (wantsWallSnap(desc) && session) {
      try {
        const derived = deriveRoom(session.loaded.document);
        const snap = nearestWallSnap(derived.room.walls, x, y);
        if (snap) {
          atX = snap.x;
          atY = snap.y;
          alignAngle = doorFacingTurn(snap, desc, roomSideOf(derived.room, snap));
        }
      } catch {
        // Leave the click where it was if the room cannot be derived.
      }
    }

    const placeAt = { x: atX, y: atY };
    const guarded = (run: (s: Session) => EditRunResult) =>
      applyEdit((s) => settlePlacedOverlap(s.loaded.document, paintNew(s, run(s), desc), placeAt, options));

    const extraTurn = placementTurnRadians(options);
    const alignIfDoor = (reply: EditRunResult & { doc?: OpenResult; method?: string }) => {
      const turn = (alignAngle ?? 0) + extraTurn;
      if (!reply.ok || turn === 0 || !reply.created?.length) return reply;
      const rotated = applyEdit((s) => {
        const node = s.index.byId.get(reply.created![0]!);
        if (!node) return { ok: false, reason: 'placed item missing' };
        return rotateNode(s.loaded.document, node, turn);
      });
      if (!rotated.ok) return reply;
      return {
        ...reply,
        doc: rotated.doc,
        created: reply.created,
        method: reply.method,
      };
    };

    const match = inventory.items.find(
      (item) => normaliseName(item.name) === normaliseName(desc),
    );

    const placeMatched = async (item: InventoryItem) => {
      const known =
        item.width && item.height ? { width: item.width, height: item.height } : undefined;
      if (item.symbolPath && existsSync(item.symbolPath)) {
        try {
          let source = symbolCache.get(item.symbolPath);
          if (!source) {
            source = loadBuffer(await readFile(item.symbolPath), item.symbolPath).document;
            symbolCache.set(item.symbolPath, source);
          }
          const lookFor = item.symbolName ?? item.name;
          if (isLibrary(source)) {
            const built = guarded((s) =>
              placeFromLibrary(s.loaded.document, source!, lookFor, atX, atY),
            );
            if (built.ok) return alignIfDoor({ ...built, method: built.method ?? 'library' });
            if (built.overlaps) return built;
          }
          const imported = guarded((s) =>
            importSymbol(s.loaded.document, s.index, source!, lookFor, atX, atY),
          );
          if (imported.ok) return alignIfDoor({ ...imported, method: imported.method ?? 'symbol' });
          if (imported.overlaps) return imported;
        } catch {
          // Fall through to traced / sized box.
        }
      }
      if (prefersDoorSynthesis(item.name, item.category)) {
        return alignIfDoor(
          guarded((s) => placeGear(s.loaded.document, s.index, item.name, atX, atY, known)),
        );
      }
      if (item.tracedIcon?.paths?.length) {
        return alignIfDoor(
          guarded((s) =>
            placeTracedIcon(s.loaded.document, s.index, item.name, atX, atY, item.tracedIcon!),
          ),
        );
      }
      return alignIfDoor(
        guarded((s) => placeGear(s.loaded.document, s.index, item.name, atX, atY, known)),
      );
    };

    if (match) return placeMatched(match);

    // Exact miss — resolve under the fidelity contract. Ambiguous names
    // (Mixer vs Bottle - Mixer, Fastfold sizes) must not silently pick first.
    const resolved = resolveInventoryQuery(inventory, desc);
    if (resolved.status === 'exact' || resolved.status === 'unique') {
      return placeMatched(resolved.item);
    }
    if (resolved.status === 'ambiguous') {
      return { ok: false, reason: resolveFailureMessage(resolved) ?? 'ambiguous inventory name' };
    }

    // A miniature camera with no inventory row still draws as itself.
    if (isMiniCamera(desc)) {
      const icon = miniCameraIcon(desc);
      return alignIfDoor(
        guarded((s) => placeTracedIcon(s.loaded.document, s.index, description, atX, atY, icon)),
      );
    }

    // Exact name miss — still try a classified symbol so gear lines like
    // "Panasonic PT-RZ21KU" can place as the shop's LCD projector silhouette.
    const choice = chooseSymbol(inventory, desc);
    if (choice?.symbolPath && existsSync(choice.symbolPath)) {
      try {
        let source = symbolCache.get(choice.symbolPath);
        if (!source) {
          source = loadBuffer(await readFile(choice.symbolPath), choice.symbolPath).document;
          symbolCache.set(choice.symbolPath, source);
        }
        const lookFor = choice.symbolName;
        if (isLibrary(source)) {
          const built = guarded((s) =>
            placeFromLibrary(s.loaded.document, source!, lookFor, atX, atY),
          );
          if (built.ok) return alignIfDoor({ ...built, method: built.method ?? 'library' });
          if (built.overlaps) return built;
        }
        const imported = guarded((s) =>
          importSymbol(s.loaded.document, s.index, source!, lookFor, atX, atY),
        );
        if (imported.ok) return alignIfDoor({ ...imported, method: imported.method ?? 'symbol' });
        if (imported.overlaps) return imported;
      } catch {
        // Fall through to synthesis.
      }
    }

    return alignIfDoor(
      guarded((s) => placeGear(s.loaded.document, s.index, description, atX, atY)),
    );
  },
  );

  handle('plan:rotate', (_event, nodeId: number, degrees: number) =>
    applyEdit((s) => {
      const node = s.index.byId.get(nodeId);
      if (!node) return { ok: false, reason: 'object no longer exists' };
      return rotateNode(s.loaded.document, node, (degrees * Math.PI) / 180);
    }),
  );

  handle('plan:resize', (_event, nodeId: number, width: number, height: number) =>
    applyEdit((s) => {
      const node = s.index.byId.get(nodeId);
      if (!node) return { ok: false, reason: 'object no longer exists' };
      // Measure the same rectangle Properties reports, or the scale is taken
      // against a different number than the one the user edited: a chair shown
      // as 20.5in wide but divided by its 30.4in box grows by 1.35x when asked
      // for 2x. `resizeNode` scales on the object's own axes to match.
      // (`repeat-across` deliberately keeps the axis-aligned box — it spaces
      // copies along world directions, where the footprint is what matters.)
      const own = node.cls === 'RVShape' ? orientedExtent(node) : null;
      const current = own ?? measureNode(node);
      if (current.width <= 0 || current.height <= 0) {
        return { ok: false, reason: 'this item has no size to change' };
      }
      return resizeNode(s.loaded.document, node, width / current.width, height / current.height);
    }),
  );

  handle('plan:add-seating', async (_event, request: SeatingRequest & {
    gridColumns?: number;
    gridRows?: number;
    tableSpacingX?: number;
    tableSpacingY?: number;
  }) => {
    // Create → Place seating must land real inventory silhouettes on a blank
    // plan, not labelled boxes. Equipment placement already resolves symbols;
    // seating used to call placeGear alone, so the first chair synthesized a
    // box and every later clone copied that box. Seed the chair/table from the
    // inventory once (off-plan), let addSeating clone them, then drop the seeds.
    const byName = (name: string) =>
      inventory.items.find((item) => normaliseName(item.name) === normaliseName(name));

    const loadSymbolDoc = async (symbolPath: string | undefined) => {
      if (!symbolPath || !existsSync(symbolPath)) return undefined;
      try {
        let source = symbolCache.get(symbolPath);
        if (!source) {
          source = loadBuffer(await readFile(symbolPath), symbolPath).document;
          symbolCache.set(symbolPath, source);
        }
        return source;
      } catch {
        return undefined;
      }
    };

    const chairItem = byName(request.chair);
    const tableItem = request.table ? byName(request.table) : undefined;
    const chairChoice =
      chairItem?.symbolPath ? null : chooseSymbol(inventory, request.chair);
    const tableChoice =
      request.table && !tableItem?.symbolPath
        ? chooseSymbol(inventory, request.table)
        : null;

    const chairSource = await loadSymbolDoc(chairItem?.symbolPath ?? chairChoice?.symbolPath);
    const tableSource = await loadSymbolDoc(tableItem?.symbolPath ?? tableChoice?.symbolPath);

    const enriched: SeatingRequest = {
      ...request,
      chairSize:
        chairItem?.width && chairItem?.height
          ? { width: chairItem.width, height: chairItem.height }
          : request.chairSize,
      tableSize:
        tableItem?.width && tableItem?.height
          ? { width: tableItem.width, height: tableItem.height }
          : request.tableSize,
    };

    const gridColumns = Math.round(Number(request.gridColumns) || 0);
    const gridRows = Math.round(Number(request.gridRows) || 0);
    const useGrid =
      request.kind === 'round' &&
      gridColumns >= 1 &&
      gridRows >= 1 &&
      gridColumns * gridRows >= 2;

    return applyEdit((s) => {
      // Far outside any real room so the seed never collides with the stamp.
      const PARK = 500_000;
      const seeds: number[] = [];
      let live = s.index;

      const placeSeed = (
        name: string,
        item: InventoryItem | undefined,
        source: ReturnType<typeof loadBuffer>['document'] | undefined,
        symbolName?: string,
      ) => {
        if (findMatchingShape(s.loaded.document, name)) return;
        const known =
          item?.width && item?.height ? { width: item.width, height: item.height } : undefined;
        const lookFor = item?.symbolName ?? symbolName ?? name;
        let placed:
          | { ok: boolean; reason?: string; created?: number[]; method?: string }
          | undefined;

        if (source) {
          if (isLibrary(source)) {
            placed = placeFromLibrary(s.loaded.document, source, lookFor, PARK, PARK);
          }
          if (!placed?.ok) {
            placed = importSymbol(s.loaded.document, live, source, lookFor, PARK, PARK);
          }
        }
        if (
          !placed?.ok &&
          item?.tracedIcon?.paths?.length &&
          !prefersDoorSynthesis(item.name, item.category)
        ) {
          placed = placeTracedIcon(
            s.loaded.document,
            live,
            item.name,
            PARK,
            PARK,
            item.tracedIcon,
          );
        }
        if (!placed?.ok) {
          placed = placeGear(s.loaded.document, live, name, PARK, PARK, known);
        }
        if (placed.ok && placed.created?.length) {
          const seedId = placed.created[0];
          live = indexDocument(s.loaded.document);
          const seedNode = live.byId.get(seedId);
          // Catalogue name on the stamp must match the Create dialog chair —
          // library symbols often ship under a shorter name ("Chair").
          if (seedNode) renameNode(s.loaded.document, seedNode, name);
          seeds.push(seedId);
          live = indexDocument(s.loaded.document);
        }
      };

      placeSeed(request.chair, chairItem, chairSource, chairChoice?.symbolName);
      if (request.table) {
        placeSeed(request.table, tableItem, tableSource, tableChoice?.symbolName);
      }

      const result = useGrid
        ? stampTableGrid(s.loaded.document, live, {
            x: request.x,
            y: request.y,
            columns: gridColumns,
            rows: gridRows,
            spacingX:
              Number(request.tableSpacingX) > 0
                ? Number(request.tableSpacingX)
                : 10 * UNITS_PER_FOOT,
            spacingY:
              Number(request.tableSpacingY) > 0
                ? Number(request.tableSpacingY)
                : 10 * UNITS_PER_FOOT,
            table: request.table!,
            chair: request.chair,
            seats: request.seats ?? 10,
            chairSize: enriched.chairSize,
            tableSize: enriched.tableSize,
          })
        : addSeating(s.loaded.document, live, enriched);
      if (!result.ok) return result;

      live = indexDocument(s.loaded.document);
      for (const id of seeds) {
        const node = live.byId.get(id);
        if (!node) continue;
        deleteNode(s.loaded.document, live, node);
        live = indexDocument(s.loaded.document);
      }

      const seedSet = new Set(seeds);
      const created = result.created?.filter((id) => !seedSet.has(id));

      // Group each banquet set so move/delete keep table+chairs together.
      if (useGrid) {
        const stamped = result as ReturnType<typeof stampTableGrid>;
        stamped.tableIds?.forEach((tableId, i) => {
          for (const chairId of stamped.chairIdsByTable?.[i] ?? []) {
            linkObjects(tableId, chairId, 'group');
          }
        });
      } else if (request.kind === 'round' && created && created.length >= 2) {
        const tableId = created[0]!;
        for (const chairId of created.slice(1)) {
          linkObjects(tableId, chairId, 'group');
        }
      }

      const tables = useGrid
        ? ((result as ReturnType<typeof stampTableGrid>).tableIds?.length ?? 0)
        : request.kind === 'round'
          ? 1
          : 0;
      return {
        ...result,
        created,
        text: useGrid
          ? `Stamped ${tables} tables · ${result.placed ?? created?.length ?? 0} pieces`
          : undefined,
      };
    });
  });

  handle(
    'plan:set-table-seats',
    (
      _event,
      request: {
        tableIds: number[];
        seats: number;
        chair?: string;
        standoff?: number;
      },
    ) => {
      const tableIds = Array.isArray(request?.tableIds) ? request.tableIds : [];
      const seats = Math.round(Number(request?.seats));
      if (!tableIds.length) return { ok: false, reason: 'select one or more tables' };
      if (!(seats >= 0 && seats <= 24)) return { ok: false, reason: 'chairs per table must be 0–24' };

      return applyEdit((s) => {
        const created: number[] = [];
        let touched = 0;
        for (const tableId of tableIds) {
          const table = s.index.byId.get(tableId);
          if (!table || !isTableNode(table)) continue;

          const linkedChairs = (objectLinks.get(tableId) ?? []).filter((id) => {
            const node = s.index.byId.get(id);
            return node != null && isChairNode(node);
          });
          const chairIds =
            linkedChairs.length > 0 ? linkedChairs : nearbyChairIds(s.loaded.document, tableId);

          let chairName = typeof request.chair === 'string' ? request.chair.trim() : '';
          if (!chairName && chairIds.length) {
            const first = s.index.byId.get(chairIds[0]!);
            if (first) chairName = shapeCatalogueName(first);
          }
          if (!chairName) {
            return { ok: false, reason: 'choose a chair (or select a table that already has chairs)' };
          }

          pruneObjectLinks(chairIds);
          const live = indexDocument(s.loaded.document);
          const result = redistributeChairsAroundTable(
            s.loaded.document,
            live,
            tableId,
            seats,
            chairName,
            chairIds,
            {
              standoff: Number(request.standoff) > 0 ? Number(request.standoff) : undefined,
            },
          );
          if (!result.ok) return result;
          if (result.created) created.push(...result.created);
          for (const chairId of result.chairIds ?? []) {
            linkObjects(tableId, chairId, 'group');
          }
          touched++;
        }
        if (!touched) return { ok: false, reason: 'select one or more tables' };
        return {
          ok: true,
          created,
          seats,
          text:
            touched === 1
              ? `Set ${seats} chair${seats === 1 ? '' : 's'} around the table`
              : `Set ${seats} chairs on ${touched} tables`,
        };
      });
    },
  );

  handle(
    'plan:auto-number-tables',
    (
      _event,
      request: {
        tableIds: number[];
        start?: number;
        order?: TableNumberOrder;
        prefix?: string;
        suffix?: string;
        padWidth?: number;
      },
    ) => {
      const requested = Array.isArray(request?.tableIds) ? request.tableIds : [];
      return applyEdit((s) => {
        const tableIds = filterTableIds(s.loaded.document, requested);
        const result = autoNumberTables(s.loaded.document, s.index, tableIds, {
          start: request?.start,
          order: request?.order,
          prefix: request?.prefix,
          suffix: request?.suffix,
          padWidth: request?.padWidth,
          previousLabelIds: lastTableNumberLabelIds,
        });
        if (!result.ok) return result;
        lastTableNumberLabelIds = result.labelIds ?? [];
        return {
          ...result,
          text: `Numbered ${result.numbered} table${result.numbered === 1 ? '' : 's'}`,
        };
      });
    },
  );

  handle(
    'plan:space-tables',
    (
      _event,
      request: {
        tableIds: number[];
        spacingX: number;
        spacingY: number;
        order?: TableNumberOrder;
      },
    ) => {
      const requested = Array.isArray(request?.tableIds) ? request.tableIds : [];
      const spacingX = Number(request?.spacingX);
      const spacingY = Number(request?.spacingY);
      return applyEdit((s) => {
        const tableIds = filterTableIds(s.loaded.document, requested);
        const deltas = tableGridDeltas(
          s.loaded.document,
          tableIds,
          spacingX,
          spacingY,
          request?.order ?? 'left-right',
        );
        if (!deltas.ok) return deltas;

        const expandedMoves: Array<{ id: number; dx: number; dy: number }> = [];
        const seen = new Set<number>();
        for (const move of deltas.moves) {
          for (const id of expandLinkedIds([move.id])) {
            if (seen.has(id)) continue;
            seen.add(id);
            expandedMoves.push({ id, dx: move.dx, dy: move.dy });
          }
        }
        const result = applyTableMoves(s.loaded.document, expandedMoves);
        if (!result.ok) return result;
        return {
          ...result,
          text: `Spaced ${tableIds.length} tables`,
        };
      });
    },
  );

  handle('plan:add-label', (_event, text: string, x: number, y: number, color?: number) =>
    applyEdit((s) => createLabel(
      s.loaded.document,
      s.index,
      text,
      x,
      y,
      Number.isSafeInteger(color) && color! >= 0 && color! <= 0xffffff
        ? { color }
        : defaultColor('text') != null
          ? { color: defaultColor('text') }
          : {},
    )),
  );

  handle(
    'plan:add-dimension',
    (
      _event,
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      startNodeId?: number,
      endNodeId?: number,
    ) => {
      let registered = false;
      const reply = applyEdit((s) => {
        const created = createDimension(s.loaded.document, s.index, x1, y1, x2, y2, undefined, {
          color: defaultColor('measurements'),
        });
        if (created.ok && created.created) {
          registered = registerDimensionAssociation(
            s.loaded.document,
            s.index,
            dimensionAssociations,
            created.created,
            { x: x1, y: y1, nodeId: startNodeId },
            { x: x2, y: y2, nodeId: endNodeId },
          );
        }
        return created;
      });
      if (reply.ok && registered && session) {
        persistDimensionAssociations(session.path);
      }
      return reply;
    },
  );


  // ---------------------------------------------------------------------
  // The plan model: room, seating, stage, report.
  //
  // Read calls return plain numbers and text the panel can display; write
  // calls go through `applyEdit`, so each is one undoable step and a failed
  // one leaves the document exactly as it was.
  // ---------------------------------------------------------------------

  handle('plan:model', () => (session ? planModelView(session, unitSystem()) : null), null);

  handle('plan:background-set', async (_event, background: unknown) => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    try {
      const reply = await updatePlanBackground(session, background, unitSystem());
      if (reply.ok) {
        grantPath(companionPathFor(session.path));
        planSidecarPending = false;
      }
      return reply;
    } catch (err) {
      planSidecarPending = true;
      schedulePlanRecovery(session);
      return {
        ok: false,
        reason: err instanceof Error ? err.message : 'the background image could not be saved',
      };
    }
  });

  handle('plan:room-create', (_event, width: number, height: number) =>
    applyEdit((s) => createRectangularRoom(s, width, height, unitSystem())),
  );

  handle('plan:room-create-circle', (_event, diameter: number) =>
    applyEdit((s) => createCircularRoom(s, diameter, unitSystem())),
  );

  handle('plan:room-create-from-spec', (_event, room: NewRoomSpec) =>
    applyEdit((s) => createRoomFromSpec(s, room, unitSystem())),
  );

  handle('plan:room-create-polygon', (_event, points: Array<{ x: number; y: number }>) =>
    applyEdit((s) => createPolygonalRoom(s, points, unitSystem())),
  );

  handle('plan:room-corner-move', (_event, index: number, x: number, y: number) =>
    applyEdit((s) => moveRoomCorner(s, index, x, y, unitSystem())),
  );

  handle('plan:room-corner-add', (_event, wallIndex: number) =>
    applyEdit((s) => addRoomCorner(s, wallIndex, unitSystem())),
  );

  handle('plan:room-corner-remove', (_event, index: number) =>
    applyEdit((s) => removeRoomCorner(s, index, unitSystem())),
  );

  handle('plan:room-corner-round', (_event, index: number, radius: number) =>
    applyEdit((s) => roundRoomCorner(s, index, radius, unitSystem())),
  );

  handle('plan:room-corners-round-all', (_event, radius: number) =>
    applyEdit((s) => roundAllRoomCorners(s, radius, unitSystem())),
  );

  handle('plan:room-reshape', (
    _event,
    op: 'union' | 'difference',
    x: number,
    y: number,
    width: number,
    height: number,
  ) => applyEdit((s) => reshapeRoom(s, op, x, y, width, height, unitSystem())));

  handle(
    'plan:room-curve',
    (
      _event,
      wallIndex: number,
      value: number,
      options?: boolean | { major?: boolean; method?: string; outward?: boolean },
    ) =>
      applyEdit((s) => {
        // Legacy callers passed a signed radius and an optional major boolean.
        if (typeof options === 'boolean' || options == null) {
          const signed = Number(value);
          return curveRoomWall(s, wallIndex, Math.abs(signed), unitSystem(), {
            major: options === true,
            method: 'radius',
            outward: signed < 0,
          });
        }
        const method =
          options.method === 'sagitta' || options.method === 'angle' || options.method === 'arc-length'
            ? options.method
            : 'radius';
        return curveRoomWall(s, wallIndex, Number(value), unitSystem(), {
          major: options.major === true,
          method,
          outward: options.outward === true,
        });
      }),
  );

  handle(
    'plan:room-curve-through',
    (_event, wallIndex: number, through: { x: number; y: number }) =>
      applyEdit((s) => curveRoomWallThrough(s, wallIndex, through, unitSystem())),
  );

  handle('plan:room-wall-length', (_event, wallIndex: number, length: number) =>
    applyEdit((s) => lengthenRoomWall(s, wallIndex, length, unitSystem())),
  );

  handle('plan:room-wall-offset', (_event, wallIndex: number, distance: number) =>
    applyEdit((s) => offsetRoomWall(s, wallIndex, Number(distance), unitSystem())),
  );

  handle('plan:room-dimension', (_event, options?: { corners?: boolean }) =>
    applyEdit((s) => dimensionTheRoom(s, unitSystem(), options ?? {})),
  );

  handle(
    'plan:led-wall',
    (_event, x: number, y: number, request: { panel: string; columns: number; rows: number; name?: string }) => {
      let extra: { wall?: unknown; buildList?: unknown; warnings?: string[] } = {};
      const reply = applyEdit((s) => {
        const result = addLedWall(s, x, y, request);
        extra = { wall: result.wall, buildList: result.buildList, warnings: result.warnings };
        return result;
      });
      return { ...reply, ...extra };
    },
  );

  /* ── Named versions ───────────────────────────────────────────────────── */

  handle('versions:list', () => (session ? listVersions(session.path) : []));

  handle('versions:save', (_event, name: string) => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    // The snapshot is the plan as it stands, including unsaved edits: a version
    // you have to save the file to take is a version you will forget to take.
    const result = saveVersion(session.path, session.file(), String(name ?? ''));
    return result.ok ? { ok: true, version: result.version } : result;
  });

  handle('versions:restore', async (_event, id: string) => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    const bytes = readVersion(session.path, String(id));
    if (!bytes) return { ok: false, reason: 'that version is no longer on disk' };
    // Restoring is an edit, not a file swap: it goes on the undo stack like
    // anything else, so a restore can be taken back.
    return applyEdit((s) => {
      const ok = s.restoreFrom(bytes);
      return ok ? { ok: true } : { ok: false, reason: 'that version could not be opened' };
    });
  });

  handle('versions:compare', (_event, id: string) => {
    if (!session) return null;
    const bytes = readVersion(session.path, String(id));
    if (!bytes) return null;
    try {
      return comparePlanWith(session, bytes);
    } catch {
      return null;
    }
  });

  handle('versions:rename', (_event, id: string, name: string) =>
    session ? renameVersion(session.path, String(id), String(name ?? '')) : false,
  );

  handle('versions:delete', (_event, id: string) =>
    session ? deleteVersion(session.path, String(id)) : false,
  );

  /* ── Show brief ───────────────────────────────────────────────────────── */

  handle('plan:show-brief', () => (session ? planShowBrief() : null));

  handle('plan:show-brief-set', async (_event, patch: Record<string, unknown>) => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    let brief: unknown = null;
    // The brief lives in the sidecar, so this is a companion write rather than
    // a document edit — but the trailer sync inside it IS a document edit, so
    // it goes through applyEdit to stay undoable and to mark the plan dirty.
    const reply = applyEdit(
      (s) => {
        const result = setShowBrief(s, (patch ?? {}) as never, unitSystem());
        brief = result.brief ?? null;
        return result;
      },
      // A trailer-only patch must not be refused because an unrelated wall
      // fails a strict census — same reasoning as plan:identity-set.
      { skipRoundTripVerify: true },
    );
    // Straight to disk. The sidecar is the brief's only home, and waiting for
    // a document save meant a brief typed at plan creation never reached it.
    if (reply.ok) await persistShowBrief(session);
    return { ...reply, brief };
  });

  /* ── Saved 3D views ───────────────────────────────────────────────────── */

  handle('plan:saved-views', () => (session ? planSavedViews() : []));

  handle('plan:set-saved-views', async (_event, views: unknown) => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    let next: unknown = [];
    // Sidecar-only, but through applyEdit so Save view and Delete take an undo step.
    const reply = applyEdit(
      (s) => {
        const result = setSavedViews(s, views, unitSystem());
        next = result.views ?? [];
        return { ok: true, text: 'Views updated' };
      },
      { sidecarOnly: true },
    );
    if (reply.ok) await persistSavedViews(session);
    return { ...reply, views: next };
  });

  handle('plan:seat-pins', () => (session ? planSeatPins() : []));
  handle('plan:set-seat-pins', async (_event, pins: unknown) =>
    session ? { ok: true, pins: await setSeatPins(session, pins, unitSystem()) } : { ok: false, reason: 'no plan is open' },
  );

  handle('plan:cable-schedule', () => (session ? planCableSchedule(session) : null));

  handle('plan:load-summary', () => {
    if (!session) return null;
    return planLoad(session);
  });

  handle('plan:wall-dimension', (_event, index: number, kind: WallDimensionKind) =>
    applyEdit((s) => dimensionOneWall(s, index, kind, unitSystem())),
  );

  handle('plan:room-meta', async (_event, patch: { name?: string; ceilingHeight?: number }) => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    const result = applyEdit(
      (s) => {
        const meta = updateRoomMeta(s, patch ?? {}, unitSystem());
        return meta.ok ? { ...meta, ok: true } : meta;
      },
      { sidecarOnly: true },
    );
    if (!result.ok) return result;
    // Companion-only: persist immediately so name/ceiling survive quit without a
    // plan-body edit marking the session dirty. Fingerprint the last-saved
    // archive so a dirty RV body cannot make the sidecar look fresher than disk.
    try {
      await savePlanModel(session.path, session.savedArchiveBody());
      grantPath(companionPathFor(session.path));
      planSidecarPending = false;
    } catch (err) {
      planSidecarPending = true;
      schedulePlanRecovery(session);
      return {
        ok: false,
        reason: err instanceof Error ? err.message : 'the room details could not be saved',
      };
    }
    return { ok: true, note: 'Room details saved', doc: describe(session) };
  });

  handle(
    'plan:identity-set',
    (
      _event,
      patch: { date?: string; venue?: string; event?: string; contact?: string },
    ) =>
      applyEdit(
        (s) => {
          const next = {
            date: typeof patch?.date === 'string' ? patch.date : undefined,
            venue: typeof patch?.venue === 'string' ? patch.venue : undefined,
            event: typeof patch?.event === 'string' ? patch.event : undefined,
            contact: typeof patch?.contact === 'string' ? patch.contact : undefined,
          };
          const cleaned: Partial<{ date: string; venue: string; event: string; contact: string }> =
            {};
          if (next.date !== undefined) cleaned.date = next.date.trim();
          if (next.venue !== undefined) cleaned.venue = next.venue.trim();
          if (next.event !== undefined) cleaned.event = next.event.trim();
          if (next.contact !== undefined) cleaned.contact = next.contact.trim();
          const result = setPlanIdentity(s.loaded.document, cleaned);
          if (!result.ok) return { ok: false, reason: result.reason };
          return { ok: true, text: 'Show details saved' };
        },
        // Trailer-only patch — do not refuse show details because an unrelated
        // wall segment fails a strict census (see locateSegmentPoints fallback).
        { skipRoundTripVerify: true },
      ),
  );

  handle('plan:av-summary', () => (session ? avSummary(session, unitSystem()) : null), null);

  function inventoryItemByName(name: string | undefined): InventoryItem | undefined {
  if (!name?.trim()) return undefined;
  return inventory.items.find((item) => normaliseName(item.name) === normaliseName(name));
}

/** Attach real inventory footprints so preview/place math matches what will be drawn. */
function enrichSeatingRequestView(request: SeatingRequestView): SeatingRequestView {
  const chairItem = inventoryItemByName(request.chairName);
  const tableItem = inventoryItemByName(request.tableName);
  const next: SeatingRequestView = { ...request };
  if (chairItem?.width && chairItem.width > 0) next.chairWidth = chairItem.width;
  if (chairItem?.height && chairItem.height > 0) next.chairDepth = chairItem.height;
  if (tableItem?.width && tableItem.width > 0) next.tableWidth = tableItem.width;
  if (tableItem?.height && tableItem.height > 0) next.tableDepth = tableItem.height;
  if (
    !next.tableDiameter &&
    tableItem &&
    (tableItem.category === 'table-round' || /\bround\b/i.test(tableItem.name)) &&
    tableItem.width &&
    tableItem.height
  ) {
    next.tableDiameter = Math.max(tableItem.width, tableItem.height);
  }
  return next;
}

async function loadInventorySymbolDoc(symbolPath: string | undefined) {
  if (!symbolPath || !existsSync(symbolPath)) return undefined;
  try {
    let source = symbolCache.get(symbolPath);
    if (!source) {
      source = loadBuffer(await readFile(symbolPath), symbolPath).document;
      symbolCache.set(symbolPath, source);
    }
    return source;
  } catch {
    return undefined;
  }
}

/**
 * Parks a real inventory silhouette off-plan so seating clones copy the symbol
 * rather than synthesizing a labelled box.
 */
function seedSeatingTemplate(
  doc: import('../format/rv.js').RVDocument,
  live: ReturnType<typeof indexDocument>,
  name: string,
  item: InventoryItem | undefined,
  source: Awaited<ReturnType<typeof loadInventorySymbolDoc>>,
  symbolName?: string,
): { live: ReturnType<typeof indexDocument>; seedId?: number } {
  if (findMatchingShape(doc, name)) return { live };
  const PARK = 500_000;
  const known = item?.width && item?.height ? { width: item.width, height: item.height } : undefined;
  const lookFor = item?.symbolName ?? symbolName ?? name;
  let placed: { ok: boolean; reason?: string; created?: number[]; method?: string } | undefined;

  if (source) {
    if (isLibrary(source)) {
      placed = placeFromLibrary(doc, source, lookFor, PARK, PARK);
    }
    if (!placed?.ok) {
      placed = importSymbol(doc, live, source, lookFor, PARK, PARK);
    }
  }
  if (
    !placed?.ok &&
    item?.tracedIcon?.paths?.length &&
    !prefersDoorSynthesis(item.name, item.category)
  ) {
    placed = placeTracedIcon(doc, live, item.name, PARK, PARK, item.tracedIcon);
  }
  if (!placed?.ok) {
    placed = placeGear(doc, live, name, PARK, PARK, known);
  }
  if (!placed.ok || !placed.created?.length) return { live };

  let next = indexDocument(doc);
  const seedId = placed.created[0]!;
  const seedNode = next.byId.get(seedId);
  if (seedNode) renameNode(doc, seedNode, name);
  next = indexDocument(doc);
  return { live: next, seedId };
}

/** Solves without drawing, so the panel can show the count as it is tuned. */
  handle(
    'plan:seating-preview',
    (_event, request: SeatingRequestView) =>
      session ? previewSeating(session, enrichSeatingRequestView(request)) : null,
    null,
  );

  handle('plan:seating-apply', async (_event, request: SeatingRequestView, chair: string, table?: string) => {
    const enriched = enrichSeatingRequestView({
      ...request,
      chairName: chair || request.chairName,
      tableName: table || request.tableName,
    });
    const chairItem = inventoryItemByName(chair);
    const tableItem = table ? inventoryItemByName(table) : undefined;
    const chairChoice = chairItem?.symbolPath ? null : chooseSymbol(inventory, chair);
    const tableChoice =
      table && !tableItem?.symbolPath ? chooseSymbol(inventory, table) : null;
    const chairSource = await loadInventorySymbolDoc(
      chairItem?.symbolPath ?? chairChoice?.symbolPath,
    );
    const tableSource = table
      ? await loadInventorySymbolDoc(tableItem?.symbolPath ?? tableChoice?.symbolPath)
      : undefined;

    return applyEdit((s) => {
      const seeds: number[] = [];
      let live = s.index;
      const chairSeed = seedSeatingTemplate(
        s.loaded.document,
        live,
        chair,
        chairItem,
        chairSource,
        chairChoice?.symbolName,
      );
      live = chairSeed.live;
      if (chairSeed.seedId != null) seeds.push(chairSeed.seedId);
      if (table) {
        const tableSeed = seedSeatingTemplate(
          s.loaded.document,
          live,
          table,
          tableItem,
          tableSource,
          tableChoice?.symbolName,
        );
        live = tableSeed.live;
        if (tableSeed.seedId != null) seeds.push(tableSeed.seedId);
      }

      // applySeatingModel reads session.index; refresh after seeds land.
      s.index = live;
      const result = applySeatingModel(s, enriched, chair, table);

      live = indexDocument(s.loaded.document);
      for (const id of seeds) {
        const node = live.byId.get(id);
        if (!node) continue;
        deleteNode(s.loaded.document, live, node);
        live = indexDocument(s.loaded.document);
      }
      s.index = live;
      return result;
    });
  });

  handle('plan:list-layout-kits', () => listLayoutKits(app.getPath('userData')));

  handle('plan:load-layout-kit', (_event, kitId: string) => {
    const recipe = loadLayoutKit(app.getPath('userData'), kitId);
    if (!recipe) return { ok: false, reason: 'Layout not found' };
    return { ok: true, recipe };
  });

  handle(
    'plan:apply-layout-recipe',
    (
      _event,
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
    ) => {
      let recipe = recipeOrKitId;
      if (typeof options?.kitId === 'string') {
        recipe = loadLayoutKit(app.getPath('userData'), options.kitId);
        if (!recipe) return { ok: false, reason: 'Layout not found' };
      } else if (typeof recipeOrKitId === 'string') {
        recipe = loadLayoutKit(app.getPath('userData'), recipeOrKitId);
        if (!recipe) return { ok: false, reason: 'Layout not found' };
      }
      if (!isLayoutRecipe(recipe)) return { ok: false, reason: 'not a valid layout recipe' };
      const layout = recipe;
      const validated = validateLayoutRecipe(layout, inventory);
      if (!validated.ok) return { ok: false, reason: validated.reason };

      return applyEdit((s) => {
        const result = applyFullLayoutRecipe(s, layout, {
          inventory,
          replaceExistingSeating: Boolean(options?.replaceExistingSeating),
          replaceExistingGear: Boolean(options?.replaceExistingGear),
          createRoomIfMissing: true,
          fitToExistingRoom: options?.fitToExistingRoom !== false,
          includeStage: options?.includeStage,
          includeSeating: options?.includeSeating,
          includeGear: options?.includeGear,
          includeAnnotations: options?.includeAnnotations,
          units: unitSystem(),
        });
        if (!result.ok) return { ok: false, reason: result.reason };
        // Kit seating is flattened stamps — drop the fill-room spine so Update
        // does not try to replace kit chairs with a stale parametric request.
        if (options?.includeSeating !== false) {
          clearManagedSeating();
        }
        return {
          ok: true,
          text: result.status,
          created: result.created,
          placed: result.chairsPlaced,
        };
      });
    },
  );

  handle('plan:save-open-as-kit', (_event, fileName?: string) => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    const recipe = exportLayoutRecipe(session.loaded.document);
    if (fileName?.trim()) {
      recipe.identity = { ...recipe.identity, event: fileName.trim() };
    }
    return saveLayoutKit(app.getPath('userData'), recipe, fileName?.trim());
  });

  handle('plan:clear-furniture', (_event, kind: 'seating' | 'gear' | 'all' = 'seating') =>
    applyEdit((s) => {
      let removed = 0;
      if (kind === 'seating' || kind === 'all') {
        removed += clearSeatingShapes(s);
        clearManagedSeating();
      }
      if (kind === 'gear' || kind === 'all') removed += clearGearShapes(s);
      return {
        ok: true,
        text: removed
          ? `Cleared ${removed.toLocaleString()} object${removed === 1 ? '' : 's'}`
          : 'Nothing to clear',
        placed: removed,
      };
    }),
  );

  handle('file:duplicate-path', async (_event, sourcePath: string) => {
    if (!sourcePath || !existsSync(sourcePath)) {
      return { ok: false, reason: 'that plan could not be found' };
    }
    try {
      const dir = dirname(sourcePath);
      const extension = extname(sourcePath) || VD_EXTENSION;
      const base = basename(sourcePath, extension);
      let target = join(dir, `${base} copy${extension}`);
      let n = 2;
      while (existsSync(target)) {
        target = join(dir, `${base} copy ${n}${extension}`);
        n += 1;
      }
      copyFileSync(sourcePath, target);
      const companionSrc = `${sourcePath}.groundplan.json`;
      if (existsSync(companionSrc)) {
        try {
          copyFileSync(companionSrc, `${target}.groundplan.json`);
        } catch {
          /* companion is optional */
        }
      }
      return openPath(target);
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  });

  handle('plan:save-layout-kit', (_event, recipe: unknown, fileName?: string) => {
    if (!isLayoutRecipe(recipe)) return { ok: false, reason: 'not a valid layout recipe' };
    return saveLayoutKit(app.getPath('userData'), recipe, fileName);
  });

  handle('plan:import-layout-kit', async () => {
    const picked = await dialog.showOpenDialog(mainWindow!, {
      title: 'Import layout recipe',
      filters: [{ name: 'Layout recipe', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, cancelled: true };
    return importLayoutKitFile(app.getPath('userData'), picked.filePaths[0]);
  });

  handle('plan:export-layout-recipe', async () => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    const recipe = exportLayoutRecipe(session.loaded.document);
    const defaultName = `${recipe.identity?.event ?? 'show-kit'}.json`.replace(/[^\w.\- ]+/g, '');
    const picked = await dialog.showSaveDialog(mainWindow!, {
      title: 'Export layout recipe',
      defaultPath: defaultName,
      filters: [{ name: 'Layout recipe', extensions: ['json'] }],
    });
    if (picked.canceled || !picked.filePath) return { ok: false, cancelled: true };
    writeFileSync(picked.filePath, JSON.stringify(recipe, null, 2));
    const saved = saveLayoutKit(app.getPath('userData'), recipe, defaultName.replace(/\.json$/i, ''));
    return { ok: true, path: picked.filePath, kitId: saved.ok ? saved.id : undefined, recipe };
  });

  handle('plan:list-bank-presets', () => loadBankPresets(app.getPath('userData')));

  handle('plan:save-bank-preset', (_event, preset: { name: string; block: unknown; id?: string }) => {
    if (!preset?.name || !preset.block) return { ok: false, reason: 'name and block required' };
    const saved = saveBankPreset(app.getPath('userData'), {
      id: preset.id,
      name: preset.name,
      block: preset.block as never,
    });
    return { ok: true, preset: saved };
  });

  handle('plan:delete-bank-preset', (_event, id: string) => {
    deleteBankPreset(app.getPath('userData'), id);
    return { ok: true };
  });

  handle(
    'plan:stage-add',
    (
      _event,
      x: number,
      y: number,
      width: number,
      depth: number,
      height: number,
      back?: { depth: number; height: number },
      stairs?: Array<'front' | 'back' | 'left' | 'right'>,
      more?: {
        levels?: Array<{ depth: number; height: number; label?: string }>;
        ramps?: Array<'front' | 'back' | 'left' | 'right'>;
        rails?: Array<'front' | 'back' | 'left' | 'right'>;
        deckSize?: string;
        skirted?: boolean;
        /** Delete the previous managed stage before placing. */
        replace?: boolean;
      },
    ) => {
      let extra: { buildList?: unknown; warnings?: string[] } = {};
      const reply = applyEdit((s) => {
        if (more?.replace) {
          let live = s.index;
          let previous = stageNodeIds();
          if (!previous.length) {
            // The ids of the built stage only live in memory. After the plan is
            // reopened the build is restored from the companion but the ids are
            // not, so Edit stage drew a second stage beside the first. Find the
            // decks and stairs the builder made by the names it gives them.
            previous = [...live.byId.values()]
              .filter(
                (node) =>
                  node.cls === 'RVShape' &&
                  node.labels.some((label) =>
                    /^(Stairs · )?(Stage \d+' x \d+' x \d+"|Tiered stage \d+' x \d+')$/.test(label),
                  ),
              )
              .map((node) => node.id);
          }
          for (const id of previous) {
            const node = live.byId.get(id);
            if (!node) continue;
            deleteNode(s.loaded.document, live, node);
            live = indexDocument(s.loaded.document);
          }
          pruneObjectLinks(previous);
          clearStage();
        }
        const result = addStage(s, x, y, width, depth, height, {
          back: back && back.depth > 0 && back.height > 0 ? back : undefined,
          stairs: Array.isArray(stairs) ? stairs : undefined,
          levels: Array.isArray(more?.levels) ? more.levels : undefined,
          ramps: Array.isArray(more?.ramps) ? more.ramps : undefined,
          rails: Array.isArray(more?.rails) ? more.rails : undefined,
          deckSize: typeof more?.deckSize === 'string' ? more.deckSize : undefined,
          skirted: more?.skirted,
        });
        extra = { buildList: result.buildList, warnings: result.warnings };
        return result;
      });
      if (reply.ok && reply.created && reply.created.length >= 2) {
        linkObjects(reply.created[0]!, reply.created[1]!, 'stage-stairs');
      }
      return { ...reply, ...extra };
    },
  );

  handle('plan:draw', (_event, tool: DrawTool, x1: number, y1: number, x2: number, y2: number) =>
    applyEdit((s) => drawShape(s, tool, x1, y1, x2, y2)),
  );

  /*
   * Free curves and columns. Both go through applyEdit, so every change is
   * round-trip verified before the plan is marked dirty, and undo covers it.
   */
  handle(
    'plan:draw-arc',
    (
      _event,
      start: { x: number; y: number },
      end: { x: number; y: number },
      through: { x: number; y: number } | null,
      bulge?: number | null,
    ) =>
      applyEdit((s) =>
        typeof bulge === 'number'
          ? drawArc(s.loaded.document, start, end, bulge)
          : through
            ? drawArcThrough(s.loaded.document, start, end, through)
            : { ok: false, reason: 'click a point on the curve, or type its size' },
      ),
  );

  handle('plan:columns', () => {
    const s = session;
    if (!s) return { columns: [], room: null };
    return columnsView(s.loaded.document);
  });

  handle('plan:column-add', (_event, spec: ColumnSpec) =>
    applyEdit((s) => addColumn(s.loaded.document, spec)),
  );

  handle('plan:column-grid', (_event, grid: ColumnGridSpec) =>
    applyEdit((s) => addColumnGrid(s.loaded.document, grid)),
  );

  handle('plan:column-update', (_event, ids: number[], patch: ColumnPatch) =>
    applyEdit((s) => {
      const list = Array.isArray(ids) ? ids : [ids as unknown as number];
      if (!list.length) return { ok: false, reason: 'choose a column first' };
      const created: number[] = [];
      for (const id of list) {
        const node = s.index.byId.get(id);
        if (!node) return { ok: false, reason: 'that column no longer exists' };
        const result = updateColumn(s.loaded.document, node, patch ?? {});
        if (!result.ok) return result;
        created.push(...(result.created ?? [id]));
      }
      return { ok: true, created };
    }),
  );

  handle('plan:column-delete', (_event, ids: number[]) =>
    applyEdit((s) => {
      for (const id of Array.isArray(ids) ? ids : []) {
        const index = indexDocument(s.loaded.document);
        const node = index.byId.get(id);
        if (!node) continue;
        const removed = deleteNode(s.loaded.document, index, node);
        if (!removed.ok) return removed;
      }
      return { ok: true };
    }),
  );

  handle('plan:add-cable-path', (_event, name: string, points: Array<{ x: number; y: number; z?: number }>, kind?: CableKind) =>
    applyEdit((s) =>
      addCablePath(
        s,
        typeof name === 'string' ? name : 'Power run',
        Array.isArray(points)
          ? points.map((p: { x: number; y: number; z?: number }) => ({
              x: Number(p.x),
              y: Number(p.y),
              ...(Number.isFinite(Number(p.z)) && Number(p.z) > 0 ? { z: Number(p.z) } : {}),
            }))
          : [],
        typeof kind === 'string' ? kind : undefined,
      ),
    ),
  );

  handle('plan:place-av-pair', (_event, x: number, y: number) =>
    applyEdit((s) => placeScreenProjectorPair(s, { x: Number(x) || 0, y: Number(y) || 0 })),
  );

  /**
   * Lens calculator: projector at a computed throw in front of the selected (or
   * a new) screen. Uses the gear library's symbol for the projector when the
   * inventory has one, so the plan shows the real body rather than a box.
   */
  handle('plan:place-projection', async (_event, request: ProjectionRequest) => {
    if (!request || typeof request !== 'object') return { ok: false, reason: 'nothing to place' };
    const name = String(request.projectorName ?? '').trim() || 'Projector';
    const body = {
      width: Math.max(1, Number(request.body?.width) || 240),
      depth: Math.max(1, Number(request.body?.depth) || 300),
    };
    let library: ReturnType<typeof loadBuffer>['document'] | null = null;
    let lookFor = name;
    const item = inventory.items.find((entry) => normaliseName(entry.name) === normaliseName(name));
    if (item?.symbolPath && existsSync(item.symbolPath)) {
      try {
        let source = symbolCache.get(item.symbolPath);
        if (!source) {
          source = loadBuffer(await readFile(item.symbolPath), item.symbolPath).document;
          symbolCache.set(item.symbolPath, source);
        }
        if (isLibrary(source)) {
          library = source;
          lookFor = item.symbolName ?? item.name;
        }
      } catch {
        library = null;
      }
    }
    const footprint = item?.width && item?.height ? { width: item.width, height: item.height } : { width: body.width, height: body.depth };
    let outcome: ReturnType<typeof placeProjection> | null = null;
    const reply = applyEdit((s) =>
      (outcome = placeProjection(
        s,
        {
          screenNodeId: request.screenNodeId == null ? null : Number(request.screenNodeId),
          projectorName: name,
          body,
          throwDistance: Number(request.throwDistance),
          screenWidth: Math.max(12, Number(request.screenWidth) || 0),
          screenHeight: Math.max(12, Number(request.screenHeight) || 0),
          aspectLabel: typeof request.aspectLabel === 'string' ? request.aspectLabel.slice(0, 12) : undefined,
        },
        (doc, index, x, y) => {
          if (library) {
            const built = placeFromLibrary(doc, library, lookFor, x, y);
            if (built.ok) return built;
          }
          return placeGear(doc, index, name, x, y, footprint);
        },
      )),
    );
    const done = outcome as ReturnType<typeof placeProjection> | null;
    return reply.ok ? { ...reply, note: done?.note, primary: done?.primary } : reply;
  });

  handle('plan:set-elevation', async (_event, key: string, elevation: number | null) => {
    const s = session;
    if (!s) return { ok: false, reason: 'no plan is open' };
    if (!s.editable) return { ok: false, reason: 'this plan is read-only' };
    let note: string | undefined;
    const result = applyEdit(
      () => {
        const set = setInstanceElevation(
          s,
          typeof key === 'string' ? key : '',
          elevation == null ? null : Number(elevation),
          unitSystem(),
        );
        if (set.ok) note = set.note;
        return set.ok ? { ok: true, text: set.note } : { ok: false, reason: set.reason };
      },
      { sidecarOnly: true },
    );
    if (!result.ok) return result;
    try {
      await savePlanModel(s.path, s.savedArchiveBody());
      planSidecarPending = false;
    } catch (error) {
      planSidecarPending = true;
      schedulePlanRecovery(s);
      console.error('[groundplan] could not save elevation:', error);
    }
    return { ok: true, note, doc: describe(s) };
  });

  handle('plan:set-elevations', async (_event, ids: number[], elevation: number | null) => {
    const s = session;
    if (!s) return { ok: false, reason: 'no plan is open' };
    if (!s.editable) return { ok: false, reason: 'this plan is read-only' };
    if (!Array.isArray(ids) || !ids.length) return { ok: false, reason: 'nothing selected' };
    let note: string | undefined;
    const result = applyEdit(
      () => {
        const set = setElevations(
          s,
          ids.map(Number).filter(Number.isFinite),
          elevation == null || !Number.isFinite(Number(elevation)) ? null : Math.max(0, Number(elevation)),
          unitSystem(),
        );
        if (set.ok) note = set.note;
        return set.ok ? { ok: true, text: set.note } : { ok: false, reason: set.reason };
      },
      { sidecarOnly: true },
    );
    if (!result.ok) return result;
    try {
      await savePlanModel(s.path, s.savedArchiveBody());
      planSidecarPending = false;
    } catch (error) {
      planSidecarPending = true;
      schedulePlanRecovery(s);
      console.error('[groundplan] could not save elevation:', error);
    }
    return { ok: true, note, doc: describe(s) };
  });

  handle('plan:elevation-overrides', () => (session ? elevationOverrides(session) : []));

  /** Where lights are pointed, by id, for the 3D view's beams. */
  handle('plan:aims', () => (session ? aimOverrides(session) : []));
  handle('plan:cable-rises', () => (session ? cableRises(session) : []));

  /** Point lights at a plan point and height (one undo step), or clear their aim with null. */
  handle('plan:set-aim', async (_event, ids: number[], target: { x: number; y: number; z: number } | null) => {
    const s = session;
    if (!s) return { ok: false, reason: 'no plan is open' };
    if (!s.editable) return { ok: false, reason: 'this plan is read-only' };
    if (!Array.isArray(ids) || !ids.length) return { ok: false, reason: 'Nothing selected. Select a light first.' };
    const clean =
      target && [target.x, target.y, target.z].every((n) => Number.isFinite(Number(n)))
        ? { x: Number(target.x), y: Number(target.y), z: Math.max(0, Number(target.z)) }
        : null;
    let note: string | undefined;
    const result = applyEdit(
      () => {
        const set = setAim(s, ids.map(Number).filter(Number.isFinite), clean, unitSystem());
        if (set.ok) note = set.note;
        return set.ok ? { ok: true, text: set.note } : { ok: false, reason: set.reason };
      },
      { sidecarOnly: true },
    );
    if (!result.ok) return result;
    try {
      await savePlanModel(s.path, s.savedArchiveBody());
      planSidecarPending = false;
    } catch (error) {
      planSidecarPending = true;
      schedulePlanRecovery(s);
      console.error('[groundplan] could not save aim:', error);
    }
    return { ok: true, note, doc: describe(s) };
  });

  /* ── Floors ───────────────────────────────────────────────────────────── */

  handle('plan:floors', () => (session ? floorsInfo(session) : { floors: [], active: null, items: [] }));

  /** Add, change or remove a floor: one undo step, sidecar only. */
  handle('plan:floors-edit', async (_event, edit: unknown) => {
    const s = session;
    if (!s) return { ok: false, reason: 'no plan is open' };
    if (!s.editable) return { ok: false, reason: 'this plan is read-only' };
    const e = (edit ?? {}) as Record<string, unknown>;
    if (e.op !== 'add' && e.op !== 'update' && e.op !== 'remove') return { ok: false, reason: 'op must be add, update or remove' };
    let note: string | undefined;
    let floor: unknown;
    const result = applyEdit(
      () => {
        const r = editFloors(
          s,
          {
            op: e.op as 'add' | 'update' | 'remove',
            floor: typeof e.floor === 'string' || typeof e.floor === 'number' ? e.floor : undefined,
            name: typeof e.name === 'string' ? e.name : undefined,
            elevation: typeof e.elevation === 'number' ? e.elevation : undefined,
            height: typeof e.height === 'number' ? e.height : undefined,
            area: e.area,
          },
          unitSystem(),
        );
        note = r.note;
        floor = r.floor;
        return r.ok ? { ok: true, text: r.note } : { ok: false, reason: r.reason };
      },
      { sidecarOnly: true },
    );
    if (!result.ok) return result;
    await saveSidecarNow(s, 'floors');
    return { ok: true, note, floor, doc: describe(s) };
  });

  /** Which floor the plan edits and shows in full. A view choice, not an undo step. */
  handle('plan:floor-active', (_event, key: unknown) => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    const r = setActiveFloor(key);
    return r.ok ? { ok: true, active: r.active, note: r.note } : r;
  });

  handle('plan:floor-assign', async (_event, ids: number[], key: unknown) => {
    const s = session;
    if (!s) return { ok: false, reason: 'no plan is open' };
    if (!s.editable) return { ok: false, reason: 'this plan is read-only' };
    if (!Array.isArray(ids) || !ids.length) return { ok: false, reason: 'nothing selected' };
    let note: string | undefined;
    const result = applyEdit(
      () => {
        const r = assignFloor(s, ids.map(Number).filter(Number.isFinite), key, unitSystem());
        note = r.note;
        return r.ok ? { ok: true, text: r.note } : { ok: false, reason: r.reason };
      },
      { sidecarOnly: true },
    );
    if (!result.ok) return result;
    await saveSidecarNow(s, 'floor');
    return { ok: true, note, doc: describe(s) };
  });

  /** Draw a stair or an elevator joining two floors (a plan edit: it is drawn in the .rv4 too). */
  handle('plan:floor-link-add', async (_event, spec: unknown) => {
    const s = session;
    if (!s) return { ok: false, reason: 'no plan is open' };
    const v = (spec ?? {}) as Record<string, unknown>;
    if (v.kind !== 'stair' && v.kind !== 'elevator') return { ok: false, reason: 'kind must be stair or elevator' };
    const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : undefined);
    const x = num(v.x);
    const y = num(v.y);
    if (x == null || y == null) return { ok: false, reason: 'x and y are required' };
    let note: string | undefined;
    let created: number[] = [];
    const result = applyEdit((ss) => {
      const r = addFloorLink(
        ss,
        { kind: v.kind as 'stair' | 'elevator', from: v.from, to: v.to, x, y, width: num(v.width), length: num(v.length), rotationDeg: num(v.rotationDeg) },
        unitSystem(),
      );
      note = r.note;
      created = r.created ?? [];
      return r.ok ? { ok: true, text: r.note, created: r.created } : { ok: false, reason: r.reason };
    });
    if (!result.ok) return result;
    await saveSidecarNow(s, 'stair');
    return { ...result, ok: true, note, created };
  });

  /** Join an item already drawn to two floors as a stair or elevator, or unlink it (to: null). */
  handle('plan:floor-link', async (_event, id: number, kind: unknown, from: unknown, to: unknown) => {
    const s = session;
    if (!s) return { ok: false, reason: 'no plan is open' };
    if (!s.editable) return { ok: false, reason: 'this plan is read-only' };
    let note: string | undefined;
    const result = applyEdit(
      () => {
        const r = linkFloors(s, Number(id), kind === 'elevator' ? 'elevator' : 'stair', from, to, unitSystem());
        note = r.note;
        return r.ok ? { ok: true, text: r.note } : { ok: false, reason: r.reason };
      },
      { sidecarOnly: true },
    );
    if (!result.ok) return result;
    await saveSidecarNow(s, 'floor link');
    return { ok: true, note, doc: describe(s) };
  });

  /** Chairs that follow the selected tables when they move or turn (for live previews). */
  handle('plan:chairs-of-tables', (_event, ids: number[]) =>
    session && Array.isArray(ids) ? chairsOfTables(session, ids.map(Number).filter(Number.isFinite)) : [],
  );

  /** Items that overlap other gear or block a door's clear space (all items, or just these ids). */
  handle('plan:check-clearance', (_event, ids?: number[]) =>
    session ? clearanceIssues(session.loaded.document, Array.isArray(ids) && ids.length ? ids.map(Number) : undefined, floorMembership(session)?.floors) : [],
  );

  handle('plan:selection-elevation', (_event, nodeId: number) =>
    session ? selectionElevation(session, Number(nodeId)) : null,
  );

  handle('plan:selection-elevations', (_event, ids: number[]) => {
    if (!session || !Array.isArray(ids)) return [];
    return ids.map((id) => {
      const info = selectionElevation(session!, Number(id));
      return {
        id: Number(id),
        key: info?.key ?? '',
        elevation: info?.elevation ?? 0,
        inferred: info?.inferred ?? true,
      };
    });
  });

  /**
   * Linked stack / group members for canvas overlays and the Properties coach.
   * Only returns a set when real stack-on / stage-stairs links exist — a plain
   * multi-select of chairs is not a digital stack.
   */
  handle('plan:linked-set', (_event, ids: number[]) => {
    if (!session || !Array.isArray(ids) || !ids.length) return [];
    const seed = ids.map(Number).filter((id) => Number.isFinite(id) && session!.index.byId.has(id));
    if (!seed.length) return [];

    const stackPartners = new Set<number>(seed);
    const queue = [...seed];
    let foundLink = false;
    while (queue.length) {
      const id = queue.pop()!;
      for (const partner of objectLinks.get(id) ?? []) {
        const kind = objectLinkKinds.get(objectLinkPairKey(id, partner));
        if (kind !== 'stack-on' && kind !== 'stage-stairs') continue;
        foundLink = true;
        if (stackPartners.has(partner)) continue;
        stackPartners.add(partner);
        queue.push(partner);
      }
    }
    if (!foundLink) return [];

    const members = [...stackPartners];
    const primary = seed[0]!;
    return members.map((id) => {
      const node = session!.index.byId.get(id);
      const elev = selectionElevation(session!, id);
      const name =
        node?.labels.find((s) => !/^(Arial|Times|Courier|Helvetica|Tahoma|Verdana|Symbol)/i.test(s)) ??
        node?.cls.replace(/^RV/, '') ??
        `Object ${id}`;
      const kind =
        id === primary
          ? 'focus'
          : objectLinkKinds.get(objectLinkPairKey(primary, id)) === 'stack-on'
            ? 'stacked'
            : 'linked';
      return {
        id,
        name,
        elevation: elev?.elevation ?? 0,
        kind,
      };
    });
  });

  handle('plan:sightline-markers', () => (session ? sightlineMarkers(session) : []), []);

  handle('plan:stage-clear', () => {
    return applyEdit((s) => {
      let live = s.index;
      const previous = stageNodeIds();
      for (const id of previous) {
        const node = live.byId.get(id);
        if (!node) continue;
        deleteNode(s.loaded.document, live, node);
        live = indexDocument(s.loaded.document);
      }
      pruneObjectLinks(previous);
      clearStage();
      return { ok: true, text: 'Stage cleared' };
    });
  });

  /** Overloads, gear on things not made to hold it, and 3D clashes, for the status bar. */
  handle(
    'plan:space-warnings',
    async () => {
      if (!session) return [];
      const { spatialCheck, spaceWarnings } = await import('../format/load-check.js');
      return spaceWarnings(spatialCheck(spatialItems(session)));
    },
    [],
  );

  handle(
    'plan:allocation',
    (_event, owned: Array<{ name: string; quantity: number }>) =>
      session ? planAllocation(session, Array.isArray(owned) ? owned : []) : null,
    null,
  );

  handle('plan:report-export', async (_event, options: ReportOptions) => {
    const s = session;
    if (!s) return { ok: false, reason: 'no plan is open' };

    const markdown = planReport(s, { ...options, units: unitSystem() });
    const suggested = `${basename(s.path).replace(/\.[^.]+$/, '')} report.md`;
    const target = await dialog.showSaveDialog(mainWindow!, {
      title: 'Export plan report',
      defaultPath: suggested,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (target.canceled || !target.filePath) return { ok: false, cancelled: true };

    await atomicWriteFile(target.filePath, markdown, {
      backupPath: existsSync(target.filePath) ? `${target.filePath}.bak` : undefined,
    });
    grantPath(target.filePath);
    return { ok: true, path: target.filePath };
  });


  /** Room sizes the new-plan dialog offers. */
  handle('plan:room-presets', () => ROOM_PRESETS, []);

  /**
   * Starts a new plan.
   *
   * The file is written before it is opened, so a new plan is a real document
   * from the first moment rather than something that only becomes one if the
   * user remembers to save. That keeps every other path — recovery, the
   * companion, recent files, the round-trip gate — working exactly as it does
   * for a plan that was opened.
   */
  handle(
    'file:new',
    async (
      _event,
      options: {
        name?: string;
        width?: number;
        depth?: number;
        ceilingHeight?: number;
        room?: NewRoomSpec;
        sheetSize?: { width: number; depth: number };
        autoDimensions?: boolean;
        autosave?: boolean;
        identity?: { date?: string; venue?: string; event?: string; contact?: string };
      },
    ) => {
    const width = Number(options?.width) || 0;
    const depth = Number(options?.depth) || 0;
    const ceilingHeight =
      typeof options?.ceilingHeight === 'number' && options.ceilingHeight > 0
        ? options.ceilingHeight
        : undefined;
    const roomName =
      typeof options?.name === 'string' && options.name.trim() ? options.name.trim() : undefined;

    const sheet =
      options?.sheetSize &&
      Number(options.sheetSize.width) > 0 &&
      Number(options.sheetSize.depth) > 0
        ? { width: Number(options.sheetSize.width), depth: Number(options.sheetSize.depth) }
        : undefined;

    const built = createBlankPlan({
      dimensionColor: defaultColor('measurements'),
      roomSpec: options?.room,
      room: !options?.room && width > 0 && depth > 0 ? { width, depth } : undefined,
      sheetSize: !options?.room ? sheet : undefined,
      roomName,
      identity: options?.identity,
      autoDimensions: options?.autoDimensions ? unitSystem() : undefined,
    });
    if (!built.ok || !built.file) return { ok: false, reason: built.reason };

    // CDP / UI automation cannot click macOS native sheets.
    // Prefer GROUNDPLAN_E2E_SAVE_PATH; if it may contain spaces, use
    // GROUNDPLAN_E2E_SAVE_DIR + GROUNDPLAN_E2E_SAVE_NAME, or a path file.
    const e2eSavePath = resolveE2eSavePath();
    if (!e2eSavePath) {
      const dirtyPlan = !!(session && (session.dirty || planSidecarPending));
      const dirtyGear = !!gear?.dirty;
      // Autosave "New plan" should not trap behind a native Save/Discard sheet.
      // Persist the open plan quietly when that is the only dirty document.
      if (options?.autosave && dirtyPlan && !dirtyGear) {
        const saved = await savePlanDocument(false);
        if (!saved.ok) {
          if (!saved.cancelled) await showSaveFailure(saved);
          return {
            ok: false,
            cancelled: saved.cancelled,
            reason: saved.reason ?? 'could not save the open plan before creating a new one',
          };
        }
      } else if (!(await confirmDiscard('plan'))) {
        return { ok: false, cancelled: true };
      }
    }

    const safeBase = (roomName || 'Untitled plan').replace(/[\\/:*?"<>|]/g, '-').trim() || 'Untitled plan';
    const suggested = vdFileName(safeBase);
    let targetPath: string | undefined;
    if (e2eSavePath) {
      targetPath = e2eSavePath;
    } else if (options?.autosave) {
      const folder = resolvePlansFolder(app.getPath('documents'));
      await mkdir(folder, { recursive: true });
      let candidate = join(folder, suggested);
      // A second "Ballroom plan" becomes "Ballroom plan 2", not a timestamp.
      for (let n = 2; existsSync(candidate) && n < 1000; n++) {
        candidate = join(folder, vdFileName(`${planBaseName(safeBase)} ${n}`));
      }
      if (existsSync(candidate)) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        candidate = join(folder, vdFileName(`${planBaseName(safeBase)} ${stamp}`));
      }
      targetPath = candidate;
    } else {
      const picked = await dialog.showSaveDialog(mainWindow!, {
        title: 'Save new plan',
        defaultPath: suggested,
        filters: saveAsFilters(suggested),
      });
      if (picked.canceled || !picked.filePath) return { ok: false, cancelled: true };
      targetPath = picked.filePath;
    }

    await atomicWriteFile(targetPath, built.file, {
      backupPath: existsSync(targetPath) ? `${targetPath}.bak` : undefined,
    });
    grantPath(targetPath);
    await openPath(targetPath);

    // RV4 stores arcs as faithful polylines. The companion keeps the exact
    // radius/bulge model so the Room panel can reopen and continue editing the
    // curve by its original measurement rather than an approximation.
    if (options?.room && session) {
      const exact = buildNewRoom(options.room, roomName ?? 'Room');
      if (exact.ok && exact.room) {
        if (ceilingHeight) exact.room.ceilingHeight = ceilingHeight;
        adoptAuthoredRoom(session, exact.room, unitSystem());
        try {
          await savePlanModel(session.path, session.savedArchiveBody());
          planSidecarPending = false;
        } catch (error) {
          planSidecarPending = true;
          schedulePlanRecovery(session);
          console.error('[groundplan] could not save new-plan companion:', error);
        }
      }
    } else if (ceilingHeight && session) {
      const applied = updateRoomMeta(session, { ceilingHeight }, unitSystem());
      if (!applied.ok) {
        // Custom / site-plan path: walls come later — hold ceiling until then.
        setPendingCeilingHeight(ceilingHeight);
      }
      try {
        await savePlanModel(session.path, session.savedArchiveBody());
        planSidecarPending = false;
      } catch (error) {
        planSidecarPending = true;
        schedulePlanRecovery(session);
        console.error('[groundplan] could not save new-plan ceiling:', error);
      }
    }

    if (!session) return { ok: false, reason: 'the new plan could not be opened' };
    return { ok: true, doc: describe(session) };
  });

  handle('file:discard-empty-plan', async () => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    const path = session.path;
    const model = planModelView(session, unitSystem());
    const walls = model?.room?.walls ?? 0;
    const hasRoom = walls >= 3 && model?.room?.source !== 'extent' && model?.room?.source !== 'none';
    if (hasRoom) {
      return { ok: false, reason: 'this plan already has a room. Close it normally instead' };
    }
    if (session.dirty) {
      const confirmed = await dialog.showMessageBox(mainWindow!, {
        type: 'warning',
        buttons: ['Discard', 'Keep'],
        defaultId: 1,
        cancelId: 1,
        title: 'Discard empty plan?',
        message: 'Delete this empty plan file and close it?',
        detail: basename(path),
      });
      if (confirmed.response !== 0) return { ok: false, cancelled: true };
    }
    cancelPlanRecoverySchedule();
    session = null;
    clearObjectLinks();
    resetPlanModel();
    planSidecarPending = false;
    activePlanRecoveryId = null;
    dimensionAssociations = {
      format: 'groundplan-dimension-associations',
      version: 1,
      entries: [],
    };
    dimensionAssociationWarning = undefined;
    try {
      if (existsSync(path)) await unlink(path);
    } catch (error) {
      console.error('[groundplan] could not delete empty plan:', error);
      return { ok: false, reason: 'the empty plan was closed but the file could not be deleted' };
    }
    return { ok: true };
  });

  handle('plan:preview-gear', (_event, description: string) => parseDimensions(description));

  /**
   * Applies one operation to many objects as a single undoable step.
   *
   * Nudging forty chairs should be one entry in the history, not forty.
   */
  handle(
    'edit:batch',
    (
      _event,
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
      a = 0,
      b = 0,
      options?: PlaceMoveOverlapOptions,
    ) => {
      const skipRoundTripVerify =
        kind === 'move' ||
        kind === 'rotate' ||
        kind === 'rotate-each' ||
        kind === 'orient' ||
        kind === 'flip-horizontal' ||
        kind === 'flip-vertical' ||
        kind === 'bring-to-front' ||
        kind === 'send-to-back' ||
        kind === 'recolor';
      return applyEdit((s) => {
        let touched = 0;
        const reasons: string[] = [];
        const created: number[] = [];

        // Linked sets (stage↔stairs, stack-on, groups) travel together on
        // move / rotate / delete / duplicate. rotate-each and orient spin only
        // the ids you picked (straighten a bank of chairs without orbiting).
        const withChairs =
          options?.withChairs && (kind === 'move' || kind === 'rotate' || kind === 'duplicate') ? chairsOfTables(s, ids) : [];
        const expanded =
          kind === 'move' || kind === 'delete' || kind === 'duplicate' || kind === 'rotate'
            ? expandLinkedIds([...ids, ...withChairs])
            : ids;

        let moveDx = a;
        let moveDy = b;
        let moveText: string | undefined;
        // Lead with an id that still exists: one stale id in a selection
        // must not refuse the whole group move.
        const primaryId = kind === 'move' ? ids.find((id) => s.index.byId.has(id)) : undefined;
        if (kind === 'move' && ids.length && primaryId == null) {
          return { ok: false, reason: 'object no longer exists' };
        }
        if (kind === 'move' && primaryId != null) {
          const resolved = resolveMoveDelta(s.loaded.document, primaryId, a, b, options);
          if (!resolved.ok) {
            return {
              ok: false,
              reason: resolved.reason,
              overlaps: resolved.overlaps,
              suggested: resolved.suggested,
            };
          }
          moveDx = resolved.dx;
          moveDy = resolved.dy;
          moveText = resolved.text;
        }

        const targets = expanded
          .map((id) => s.index.byId.get(id))
          .filter((n): n is NonNullable<typeof n> => !!n);

        // Delete deepest-first so removing a parent does not leave a dangling
        // child id that deleteNode would then fail to locate.
        if (kind === 'delete') {
          const depthOf = (node: (typeof targets)[number]): number => {
            let depth = 0;
            let current: typeof node | undefined = node;
            while (current) {
              const parent = s.index.parentOf.get(current);
              if (!parent) break;
              depth++;
              current = parent;
            }
            return depth;
          };
          targets.sort((left, right) => depthOf(right) - depthOf(left));
        }

        const duplicatePairs: Array<{ from: number; to: number }> = [];
        if (kind === 'duplicate') {
          for (const id of ids) {
            for (const partner of objectLinks.get(id) ?? []) {
              if (id < partner) duplicatePairs.push({ from: id, to: partner });
            }
          }
        }
        const newByOld = new Map<number, number>();

        // Multi-select rotate orbits the selection about its collective centre
        // so a bank of chairs turns as one piece (angled wings), not each icon
        // spinning on a fixed grid. Single-item rotate still spins in place.
        let rotatePivot: { x: number; y: number } | null = null;
        if (kind === 'rotate' && targets.length > 1) {
          let sx = 0;
          let sy = 0;
          let n = 0;
          for (const target of targets) {
            const centre = nodeCentre(target);
            if (!centre) continue;
            sx += centre.x;
            sy += centre.y;
            n++;
          }
          if (n > 0) rotatePivot = { x: sx / n, y: sy / n };
        }

        for (const node of targets) {
          let result: { ok: boolean; reason?: string; created?: number[] };
          switch (kind) {
            case 'move':
              result = moveNode(s.loaded.document, node, moveDx, moveDy);
              break;
            case 'rotate': {
              const radians = (a * Math.PI) / 180;
              result = options?.pivot
                ? rotateNodeAboutPoint(s.loaded.document, node, radians, options.pivot)
                : rotatePivot
                  ? rotateNodeAbout(s.loaded.document, node, radians, rotatePivot)
                  : rotateNode(s.loaded.document, node, radians);
              break;
            }
            case 'rotate-each': {
              result = rotateNode(s.loaded.document, node, (a * Math.PI) / 180);
              break;
            }
            case 'orient': {
              // Absolute facing in degrees — spin each piece in place to that angle.
              const target = (a * Math.PI) / 180;
              const current = shapeFacing(node) ?? 0;
              let delta = target - current;
              while (delta > Math.PI) delta -= Math.PI * 2;
              while (delta < -Math.PI) delta += Math.PI * 2;
              result = rotateNode(s.loaded.document, node, delta);
              break;
            }
            case 'delete': {
              // The batch sorted deepest-first above and prunes links below,
              // but the switch had lost this case: every Delete answered
              // "unknown edit: delete" and removed nothing.
              result = deleteNode(s.loaded.document, s.index, node);
              if (result.ok) s.index = indexDocument(s.loaded.document);
              break;
            }
            case 'duplicate':
              result = duplicateNode(s.loaded.document, s.index, node, a, b);
              if (result.ok && result.created?.[0] != null) {
                newByOld.set(node.id, result.created[0]);
                s.index = indexDocument(s.loaded.document);
              }
              break;
            case 'recolor':
              result = recolorNode(s.loaded.document, node, a);
              break;
            case 'flip-horizontal':
              result = flipNode(s.loaded.document, node, 'horizontal');
              break;
            case 'flip-vertical':
              result = flipNode(s.loaded.document, node, 'vertical');
              break;
            case 'bring-to-front':
              result = reorderChild(s.loaded.document, s.index, node, 'front');
              break;
            case 'send-to-back':
              result = reorderChild(s.loaded.document, s.index, node, 'back');
              break;
            default:
              result = { ok: false, reason: `unknown edit: ${String(kind)}` };
          }
          if (result.ok) {
            touched++;
            // A duplicate's first id is the copy; the rest are its outline.
            if (result.created?.length) created.push(result.created[0]!);
          } else if (result.reason && !reasons.includes(result.reason)) reasons.push(result.reason);
        }

        if (kind === 'move' && touched > 0 && options?.stretch?.length) {
          stretchJoinedCorners(s, options.stretch, new Set(expanded), moveDx, moveDy);
        }

        if (kind === 'delete' && touched > 0) {
          pruneObjectLinks(targets.map((n) => n.id));
        }
        if (kind === 'duplicate' && touched > 0) {
          for (const pair of duplicatePairs) {
            const na = newByOld.get(pair.from);
            const nb = newByOld.get(pair.to);
            if (na != null && nb != null) {
              linkObjects(na, nb, objectLinkKinds.get(objectLinkPairKey(pair.from, pair.to)) ?? 'stage-stairs');
            }
          }
        }

        if (touched === 0) {
          return { ok: false, reason: reasons[0] ?? 'nothing could be changed' };
        }
        // The next section of a staggered drape run: mirror the copy across its
        // long axis and put its near joint back on the joint it joins, all in
        // this one Undo step (see nextSectionOffset).
        const mirrorAt = options?.mirrorAt;
        if (kind === 'duplicate' && mirrorAt && created.length === 1) {
          const copy = s.index.byId.get(created[0]!);
          if (copy && flipNode(s.loaded.document, copy, 'vertical').ok) {
            const scene = buildScene(s.loaded.document);
            const joints =
              collectJointItems(
                scene.primitives.map((p) => ({ type: p.type, pts: p.pts, selectId: p.selectId || p.nodeId, owner: p.owner })),
              ).get(copy.id)?.joints ?? [];
            const near = joints.reduce<{ x: number; y: number } | null>(
              (best, j) =>
                !best || Math.hypot(j.x - mirrorAt.x, j.y - mirrorAt.y) < Math.hypot(best.x - mirrorAt.x, best.y - mirrorAt.y)
                  ? j
                  : best,
              null,
            );
            if (near) moveNode(s.loaded.document, copy, mirrorAt.x - near.x, mirrorAt.y - near.y);
          }
        }
        return { ok: true, created: created.length ? created : undefined, text: moveText };
      }, { skipRoundTripVerify });
    },
  );

  handle('edit:repeat-across', (_event, nodeId: number, count: number, direction = 'right') =>
    applyEdit((s) => {
      const n = Math.floor(Number(count));
      if (!(n >= 2 && n <= 40)) {
        return { ok: false, reason: 'enter a repeat count between 2 and 40' };
      }
      let node = s.index.byId.get(nodeId);
      if (!node) return { ok: false, reason: 'object no longer exists' };
      const size = measureNode(node);
      const dir = direction === 'left' || direction === 'up' || direction === 'down' ? direction : 'right';
      const spacing = dir === 'right' || dir === 'left' ? size.width : size.height;
      if (!(spacing > 0)) {
        return { ok: false, reason: 'that item has no size to space copies by' };
      }
      const dx = dir === 'right' ? spacing : dir === 'left' ? -spacing : 0;
      const dy = dir === 'down' ? spacing : dir === 'up' ? -spacing : 0;
      const created: number[] = [nodeId];
      for (let i = 1; i < n; i++) {
        const result = duplicateNode(s.loaded.document, s.index, node, dx, dy);
        if (!result.ok) return result;
        // The copy, not its outline: these ids become the selection.
        if (result.created?.length) created.push(result.created[0]!);
        s.index = indexDocument(s.loaded.document);
        const nextId = result.created?.[0];
        const next = nextId != null ? s.index.byId.get(nextId) : undefined;
        if (!next) return { ok: false, reason: 'the copy could not be located' };
        node = next;
      }
      return { ok: true, created };
    }),
  );

  handle(
    'edit:array-grid',
    (
      _event,
      nodeId: number,
      columns: number,
      rows: number,
      gapX?: number | null,
      gapY?: number | null,
    ) =>
      applyEdit((s) => {
        const node = s.index.byId.get(nodeId);
        if (!node) return { ok: false, reason: 'object no longer exists' };
        const result = arrayGrid(s.loaded.document, s.index, node, {
          columns,
          rows,
          gapX: gapX != null && Number(gapX) > 0 ? Number(gapX) : undefined,
          gapY: gapY != null && Number(gapY) > 0 ? Number(gapY) : undefined,
        });
        if (result.ok) s.index = indexDocument(s.loaded.document);
        return result;
      }),
  );

  handle(
    'edit:setback-from-wall',
    (
      _event,
      ids: number[],
      distance: number,
      options?: { mode?: 'each' | 'group'; faceWall?: boolean },
    ) =>
      applyEdit((s) => {
        const dist = Number(distance);
        if (!(dist >= 0) || !Number.isFinite(dist)) {
          return { ok: false, reason: 'enter a distance from the wall' };
        }
        if (!ids.length) return { ok: false, reason: 'select at least one item' };
        const { room } = resolvePlanRoom(s.loaded.document);
        if (room.walls.length < 3) {
          return { ok: false, reason: 'draw a room outline before setting wall distance' };
        }

        const mode = options?.mode === 'group' ? 'group' : 'each';
        const faceWall = options?.faceWall !== false && ids.length === 1;

        type Target = { id: number; fromX: number; fromY: number };
        const targets: Target[] = [];
        for (const id of ids) {
          const node = s.index.byId.get(id);
          if (!node) continue;
          const centre = nodeCentre(node);
          if (!centre) continue;
          targets.push({ id, fromX: centre.x, fromY: centre.y });
        }
        if (!targets.length) return { ok: false, reason: 'could not locate the selection' };

        if (mode === 'group') {
          const cx = targets.reduce((sum, t) => sum + t.fromX, 0) / targets.length;
          const cy = targets.reduce((sum, t) => sum + t.fromY, 0) / targets.length;
          const setback = wallSetback(room.walls, cx, cy, dist, room);
          if (!setback) return { ok: false, reason: 'no wall found near the selection' };
          const dx = setback.x - cx;
          const dy = setback.y - cy;
          for (const t of targets) {
            const node = s.index.byId.get(t.id);
            if (!node) continue;
            const moved = moveNode(s.loaded.document, node, dx, dy);
            if (!moved.ok) return moved;
          }
          if (faceWall && targets.length === 1) {
            const node = s.index.byId.get(targets[0]!.id);
            const facing = node ? shapeFacing(node) : null;
            if (node && facing != null) {
              let delta = setback.angle - facing;
              while (delta > Math.PI) delta -= Math.PI * 2;
              while (delta < -Math.PI) delta += Math.PI * 2;
              if (Math.abs(delta) > 1e-6) {
                const turned = rotateNode(s.loaded.document, node, delta);
                if (!turned.ok) return turned;
              }
            }
          }
          return { ok: true };
        }

        let movedCount = 0;
        for (const t of targets) {
          const setback = wallSetback(room.walls, t.fromX, t.fromY, dist, room);
          if (!setback) continue;
          const node = s.index.byId.get(t.id);
          if (!node) continue;
          const moved = moveNode(s.loaded.document, node, setback.x - t.fromX, setback.y - t.fromY);
          if (!moved.ok) return moved;
          const facing = shapeFacing(node);
          if (faceWall && targets.length === 1 && facing != null) {
            let delta = setback.angle - facing;
            while (delta > Math.PI) delta -= Math.PI * 2;
            while (delta < -Math.PI) delta += Math.PI * 2;
            if (Math.abs(delta) > 1e-6) {
              const turned = rotateNode(s.loaded.document, node, delta);
              if (!turned.ok) return turned;
            }
          }
          movedCount += 1;
        }
        if (!movedCount) return { ok: false, reason: 'no wall found near the selection' };
        return { ok: true };
      }),
  );

  handle('edit:arrange', (_event, mode: ArrangeMode, ids: number[]) =>
    applyEdit((s) => {
      // Large production plans can contain thousands of primitives. Accumulate
      // all selected bounds in one scene pass rather than rescanning the scene
      // once per selected object.
      const selected = new Set(ids);
      const boundsById = new Map<number, ArrangeBounds>();
      for (const primitive of s.scene.primitives) {
        if (!selected.has(primitive.selectId)) continue;
        let bounds = boundsById.get(primitive.selectId);
        if (!bounds) {
          bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
          boundsById.set(primitive.selectId, bounds);
        }
        for (let i = 0; i < primitive.pts.length; i += 2) {
          bounds.minX = Math.min(bounds.minX, primitive.pts[i]);
          bounds.minY = Math.min(bounds.minY, primitive.pts[i + 1]);
          bounds.maxX = Math.max(bounds.maxX, primitive.pts[i]);
          bounds.maxY = Math.max(bounds.maxY, primitive.pts[i + 1]);
        }
      }

      const items = ids.flatMap((id) => {
        const bounds = boundsById.get(id);
        return bounds && Number.isFinite(bounds.minX) ? [{ id, bounds }] : [];
      });
      const moves = arrangeMoves(items, mode);
      if (!moves.length) {
        return {
          ok: false,
          reason: mode.startsWith('distribute-')
            ? 'select at least three items to distribute'
            : 'select at least two items to align',
        };
      }

      let touched = 0;
      for (const move of moves) {
        if (move.dx === 0 && move.dy === 0) continue;
        const node = s.index.byId.get(move.id);
        if (!node) continue;
        if (moveNode(s.loaded.document, node, move.dx, move.dy).ok) touched++;
      }
      return touched
        ? { ok: true }
        : { ok: false, reason: 'the selected items are already arranged that way' };
    }),
  );

  /**
   * Reload gear and shapes: read the shape libraries again and redraw.
   *
   * Tables, chairs and much of the gear in a Room Viewer plan carry only a
   * name; the outline comes from the libraries. If those failed to load, or
   * the user has since imported the library a plan needs, this draws them
   * without reopening the plan. Other plan windows are told to redraw too.
   */
  handle('plan:reload-shapes', (event, options?: { redrawOnly?: boolean } | null): ReloadShapesResult => {
    let catalog = getDefaultShapeCatalog();
    if (!options?.redrawOnly || !catalog) {
      catalog = loadShapeLibraries();
      for (const ctx of planContexts.values()) {
        if (ctx.window.isDestroyed() || ctx.window.webContents.id === event.sender.id) continue;
        ctx.window.webContents.send('plan:shapes-reloaded');
      }
    }
    if (!session) return { shapes: catalog.size, doc: null, unresolved: [] };
    session.redraw();
    return { shapes: catalog.size, doc: describe(session), unresolved: session.scene.unresolved ?? [] };
  });

  handle('edit:undo', () => {
    if (!session) return null;
    if (!session.undo()) return null;
    afterHistoryStep(session);
    return describe(session);
  });

  handle('edit:redo', () => {
    if (!session) return null;
    if (!session.redo()) return null;
    afterHistoryStep(session);
    return describe(session);
  });

  handle('edit:selection', (_event, nodeId: number): SelectionInfo | null => {
    const node = session?.index.byId.get(nodeId);
    if (!node || !session) return null;
    // A label stores [font family, text]. Font names are user-editable, so
    // guessing which string is a font by a short allow-list makes Georgia or
    // a custom face appear as the label's wording in Properties.
    const name =
      node.cls === 'RVLabel' && node.labels.length >= 2
        ? node.labels[1]
        : node.labels.find((s) => !/^(Arial|Times|Courier|Helvetica|Tahoma|Verdana|Symbol)/i.test(s));
    const measured = measureNode(node);
    // Prefer the object's own rectangle. `measureNode` returns the axis-aligned
    // box, and `node.angle` is a running total of turns applied rather than an
    // absolute facing, so a 20.5x23.2in chair drawn at -120 degrees reported
    // "0 degrees, 30.4 x 29.4in" — three numbers, none of them the ones on screen.
    const own = node.cls === 'RVShape' ? orientedExtent(node) : null;
    /** Degrees clockwise, normalised to [-180, 180) so nothing shows "512". */
    const normalise = (degrees: number): number =>
      Math.round(((((degrees + 180) % 360) + 360) % 360 - 180) * 10) / 10;
    const facing = own
      ? normalise((own.angleRadians * 180) / Math.PI)
      : shapeFacing(node) != null
        ? normalise((shapeFacing(node)! * 180) / Math.PI)
        : null;
    const chairsAround = isTableNode(node)
      ? (() => {
          const linked = (objectLinks.get(nodeId) ?? []).filter((id) => {
            const candidate = session!.index.byId.get(id);
            return candidate != null && isChairNode(candidate);
          });
          return linked.length || nearbyChairIds(session!.loaded.document, nodeId).length;
        })()
      : undefined;
    const info: SelectionInfo = {
      nodeId,
      cls: node.cls,
      name,
      text: node.cls === 'RVLabel' ? name : undefined,
      color: session.scene.primitives.find((primitive) => primitive.selectId === nodeId)?.color ?? node.color,
      canDelete: !session.index.shared.has(node),
      canRelabel:
        (node.cls === 'RVLabel' && node.fields.textAt != null) || node.fields.nameAt != null,
      widthUnits: own?.width ?? measured.width,
      heightUnits: own?.height ?? measured.height,
      x: (node.bounds.left + node.bounds.right) / 2,
      y: (node.bounds.top + node.bounds.bottom) / 2,
      angleDegrees: facing,
      chairsAround,
      textStyle:
        node.cls === 'RVLabel'
          ? {
              family: node.font?.family || 'Arial',
              size: Math.max(4, Math.abs(node.font?.height ?? -90) / 10),
              bold: (node.font?.weight ?? (node.bold ? 700 : 400)) >= 600,
              italic: node.font?.italic ?? false,
              underline: node.font?.underline ?? false,
              strikeOut: node.font?.strikeOut ?? false,
              angleDegrees: ((node.angle ?? 0) * 180) / Math.PI,
            }
          : undefined,
      pointPaths: session.scene.primitives
        .filter((primitive) => primitive.selectId === nodeId || primitive.nodeId === nodeId)
        .map((primitive) => {
          const source = session!.index.byId.get(primitive.nodeId);
          if (!source) return null;
          const firstIndex = source.cls === 'RVSegmentArc' && source.points.length >= 4
            ? source.points.length - 4
            : 0;
          const points = Array.from({ length: primitive.pts.length / 2 }, (_, pointIndex) => ({
            index: firstIndex + pointIndex,
            x: primitive.pts[pointIndex * 2]!,
            y: primitive.pts[pointIndex * 2 + 1]!,
            role:
              primitive.type === 'bezier' && (pointIndex === 1 || pointIndex === 2)
                ? ('control' as const)
                : ('anchor' as const),
          }));
          const shared = session!.index.shared.has(source);
          const writable = source.fields.pointsAt != null && !!source.fields.pointCount;
          return {
            nodeId: source.id,
            cls: source.cls,
            closed: primitive.type === 'polygon',
            canEdit: writable && !shared,
            reason: shared
              ? 'This path is shared by more than one symbol instance.'
              : writable
                ? undefined
                : 'This path has no writable point array.',
            points,
          };
        })
        .filter((path): path is NonNullable<typeof path> => path != null)
        .filter((path, index, paths) => paths.findIndex((candidate) => candidate.nodeId === path.nodeId) === index),
    };
    if (node.cls === 'RVDimensionLine' && node.points.length >= 2) {
      const a = node.points[0]!;
      const b = node.points[1]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      info.dimension = {
        length,
        angleDegrees: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
      };
    }
    return info;
  });

  /**
   * Carries the corners of neighbouring walls along with a moved wall, so the
   * walls stay joined. Only plain free lines and polylines are stretched, and
   * only a corner that is still where the renderer saw it; anything else is
   * left alone rather than bent somewhere unexpected.
   */
  function stretchJoinedCorners(
    s: Session,
    ends: NonNullable<PlaceMoveOverlapOptions['stretch']>,
    moved: Set<number>,
    dx: number,
    dy: number,
  ): void {
    const byNode = new Map<number, typeof ends>();
    for (const end of ends) {
      if (![end.nodeId, end.selectId, end.pointIndex, end.x, end.y].every(Number.isFinite)) continue;
      if (moved.has(end.selectId) || moved.has(end.nodeId)) continue;
      const list = byNode.get(end.nodeId);
      if (list) list.push(end);
      else byNode.set(end.nodeId, [end]);
    }
    for (const [nodeId, list] of byNode) {
      const node = s.index.byId.get(nodeId);
      if (!node || s.index.shared.has(node)) continue;
      if (node.cls !== 'RVSegmentLine' && node.cls !== 'RVSegmentPoly') continue;
      const primitive = s.scene.primitives.find((p) => p.nodeId === nodeId && !p.owner);
      if (!primitive) continue;
      const next = node.points.map((point) => ({ ...point }));
      let changed = false;
      for (const end of list) {
        const i = end.pointIndex;
        if (!Number.isInteger(i) || i < 0 || i >= next.length || i * 2 + 1 >= primitive.pts.length) continue;
        // The scene is in plan coordinates; the node may not be. Work in the
        // node's own frame through the offset between the two.
        const offsetX = primitive.pts[i * 2]! - node.points[i]!.x;
        const offsetY = primitive.pts[i * 2 + 1]! - node.points[i]!.y;
        if (Math.hypot(primitive.pts[i * 2]! - end.x, primitive.pts[i * 2 + 1]! - end.y) > 1) continue;
        next[i] = { x: end.x + dx - offsetX, y: end.y + dy - offsetY };
        changed = true;
      }
      if (changed) setPoints(s.loaded.document, node, next);
    }
  }

  handle(
    'edit:point-move',
    (_event, ownerId: number, pathNodeId: number, pointIndex: number, x: number, y: number) =>
      applyEdit((s) => {
        if (![ownerId, pathNodeId, pointIndex, x, y].every(Number.isFinite)) {
          return { ok: false, reason: 'the point coordinates are invalid' };
        }
        const node = s.index.byId.get(pathNodeId);
        if (!node) return { ok: false, reason: 'that path no longer exists' };
        if (s.index.shared.has(node)) {
          return { ok: false, reason: 'this path is shared by more than one symbol instance' };
        }
        if (!Number.isInteger(pointIndex) || pointIndex < 0 || pointIndex >= node.points.length) {
          return { ok: false, reason: 'that point no longer exists' };
        }

        const primitive = s.scene.primitives.find(
          (candidate) =>
            candidate.nodeId === pathNodeId &&
            (candidate.selectId === ownerId || candidate.nodeId === ownerId),
        );
        if (!primitive) return { ok: false, reason: 'that path does not belong to the selection' };

        const visibleFirst = node.cls === 'RVSegmentArc' && node.points.length >= 4
          ? node.points.length - 4
          : 0;
        const renderedIndex = pointIndex - visibleFirst;
        if (renderedIndex < 0 || renderedIndex * 2 + 1 >= primitive.pts.length) {
          return { ok: false, reason: 'that construction point is not directly editable' };
        }

        // Placed catalogue geometry is local to its RVShape. The flattened
        // scene is in plan coordinates, so recover the instance translation
        // from the current point instead of trusting coordinates from the UI.
        const current = node.points[pointIndex]!;
        const offsetX = primitive.pts[renderedIndex * 2]! - current.x;
        const offsetY = primitive.pts[renderedIndex * 2 + 1]! - current.y;
        const next = node.points.map((point) => ({ ...point }));
        next[pointIndex] = { x: x - offsetX, y: y - offsetY };
        return setPoints(s.loaded.document, node, next);
      }),
  );

  handle(
    'edit:point-kind',
    (_event, ownerId: number, pathNodeId: number, kind: EditableSegmentKind) =>
      applyEdit((s) => {
        if (![ownerId, pathNodeId].every(Number.isFinite) || (kind !== 'line' && kind !== 'curve')) {
          return { ok: false, reason: 'the path type request is invalid' };
        }
        const node = s.index.byId.get(pathNodeId);
        if (!node) return { ok: false, reason: 'that path no longer exists' };
        if (s.index.shared.has(node)) {
          return { ok: false, reason: 'this path is shared by more than one symbol instance' };
        }
        const belongsToSelection = s.scene.primitives.some(
          (candidate) =>
            candidate.nodeId === pathNodeId &&
            (candidate.selectId === ownerId || candidate.nodeId === ownerId),
        );
        if (!belongsToSelection) return { ok: false, reason: 'that path does not belong to the selection' };
        return convertSegmentKind(s.loaded.document, node, kind);
      }),
  );

  handle(
    'edit:dimension-props',
    (_event, nodeId: number, length: number, angleDegrees: number) =>
      applyEdit((s) => {
        const node = s.index.byId.get(nodeId);
        if (!node) return { ok: false, reason: 'that object is gone' };
        const oldA = node.points[0];
        const oldB = node.points[1];
        if (!oldA || !oldB) return { ok: false, reason: 'the dimension line has no writable geometry' };
        const oldMidX = (oldA.x + oldB.x) / 2;
        const oldMidY = (oldA.y + oldB.y) / 2;

        const geometry = setDimensionLengthAngle(s.loaded.document, node, length, angleDegrees);
        if (!geometry.ok) return geometry;

        const newA = node.points[0]!;
        const newB = node.points[1]!;
        const newMidX = (newA.x + newB.x) / 2;
        const newMidY = (newA.y + newB.y) / 2;
        const text = formatDistance(length, unitSystem());

        // Prefer the label that was beside the old midpoint — large length
        // changes move the new midpoint too far for a naive search.
        let best: (typeof node) | null = null;
        let bestDist = Infinity;
        for (const candidate of walk(s.loaded.document)) {
          if (candidate.cls !== 'RVLabel') continue;
          const cx = (candidate.bounds.left + candidate.bounds.right) / 2;
          const cy = (candidate.bounds.top + candidate.bounds.bottom) / 2;
          const dist = Math.hypot(cx - oldMidX, cy - oldMidY);
          if (dist < bestDist) {
            best = candidate;
            bestDist = dist;
          }
        }
        if (best && bestDist < 720) {
          renameNode(s.loaded.document, best, text);
          const cx = (best.bounds.left + best.bounds.right) / 2;
          const cy = (best.bounds.top + best.bounds.bottom) / 2;
          moveNode(s.loaded.document, best, newMidX - cx, newMidY - cy);
        }
        return { ok: true };
      }),
  );

  handle('edit:scale-to-dimension', async (_event, nodeId: number, knownLength: number) => {
    let scaleFactor = 1;
    const result = applyEdit((s) => {
      const node = s.index.byId.get(nodeId);
      if (!node || node.cls !== 'RVDimensionLine' || node.points.length < 2) {
        return { ok: false, reason: 'select a dimension line first' };
      }
      const a = node.points[0]!;
      const b = node.points[1]!;
      const measured = Math.hypot(b.x - a.x, b.y - a.y);
      if (!(measured > 0)) return { ok: false, reason: 'that dimension has no length' };
      if (!(knownLength > 0)) return { ok: false, reason: 'enter the known real length' };
      scaleFactor = knownLength / measured;
      return scalePlanUniform(s.loaded.document, scaleFactor);
    });
    if (result.ok && Math.abs(scaleFactor - 1) > 1e-9 && session) {
      const background = scaleCompanionBackground(scaleFactor);
      if (background) {
        try {
          const { saveCompanion } = await import('./companion-store.js');
          const snap = companionSnapshot();
          if (snap) {
            await saveCompanion(session.path, session.savedArchiveBody(), snap);
            grantPath(companionPathFor(session.path));
          }
        } catch {
          /* companion write is best-effort; geometry already scaled */
        }
      }
    }
    return result;
  });

  // "Fix this show": repair what an old plan got wrong, then save the result
  // as a copy. The original file is never overwritten (Prince, Dec 10).
  async function fixShow(agentTarget?: string) {
    const s = session;
    if (!s) return { ok: false, reason: 'no plan is open' };
    const fixes = findDuplicateItems(s.scene);
    if (fixes.length) {
      const result = applyEdit((live) => {
        let index = indexDocument(live.loaded.document);
        for (const f of fixes) {
          const node = index.byId.get(f.id);
          if (!node) continue;
          deleteNode(live.loaded.document, index, node);
          index = indexDocument(live.loaded.document);
        }
        return { ok: true };
      });
      if (!result.ok) return { ok: false, reason: result.reason };
    }
    const changes = fixes.map((f) => `Removed a second "${f.name}" drawn on top of another`);
    const filePath = agentTarget
      ? agentTarget
      : (
          await dialog.showSaveDialog({
            title: 'Save the fixed show as a copy',
            defaultPath: fixedCopyName(saveAsDefaultPath(s.path)),
            filters: saveAsFilters(s.path),
          })
        ).filePath;
    if (!filePath) return { ok: true, cancelled: true, changes };
    if (samePath(filePath, s.path)) {
      return { ok: false, reason: 'Pick a new name: the fixed show is saved as a copy, never over the original.', changes };
    }
    const saved = await savePlanDocument(true, grantPath(filePath));
    return { ...saved, changes };
  }
  handle('plan:fix-show', () => fixShow());

  // --- saving -------------------------------------------------------------

  handle('file:save', (_event, saveAs: boolean) => savePlanDocument(saveAs === true));

  handle(
    'dir:list',
    async (_event, path: string): Promise<DirectoryEntry[]> => {
    path = requireGrantedDirectory(path);
    let entries;
    try {
      entries = await readdir(path, { withFileTypes: true });
    } catch (error) {
      // "ENOENT: no such file or directory, scandir …" told nobody that the
      // drive had simply been unplugged.
      const reason = unavailableReason(path, error);
      if (reason === 'offline') {
        throw new Error(`${volumeOf(path)?.name ?? 'That drive'} is not connected. Plug it in and the folder will reappear.`);
      }
      if (reason === 'blocked') throw new Error(unavailableMessage(path, reason));
      throw error;
    }
    const out: DirectoryEntry[] = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = extname(entry.name).toLowerCase();
      if (!ALL_EXTENSIONS.includes(ext) || isSidecar(entry.name)) continue;
      const full = grantPath(join(path, entry.name));
      try {
        const { size, mtimeMs } = await (await import('node:fs/promises')).stat(full);
        out.push({ path: full, name: entry.name, extension: ext, size, modified: mtimeMs });
      } catch {
        // Unreadable entries are skipped rather than failing the whole listing.
      }
    }
      return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    },
    [],
  );

  handle(
    'app:recent',
    async (): Promise<RecentFile[]> => {
      // Drop anything that has been moved or deleted since it was opened, and
      // return enough context for duplicate or long filenames to be useful.
      const alive: string[] = [];
      const entries: RecentFile[] = [];
      for (const path of recentFiles) {
        try {
          const info = await stat(path);
          alive.push(path);
          grantPath(path);
          entries.push({
            path,
            name: basename(path),
            folder: basename(dirname(path)),
            extension: extname(path).replace(/^\./, '').toUpperCase(),
            size: info.size,
            modified: info.mtimeMs,
            openedAt: recentOpenedAt.get(path) ?? 0,
          });
        } catch (error) {
          // A file that was really moved or deleted falls out of the list. One
          // on an unplugged drive, or one macOS won't let us read yet, stays
          // listed and greyed out, so it is back the moment the drive is.
          const unavailable = unavailableReason(path, error);
          if (unavailable === 'missing') {
            recentOpenedAt.delete(path);
            continue;
          }
          alive.push(path);
          grantPath(path);
          entries.push({
            path,
            name: basename(path),
            folder: volumeOf(path)?.name ?? basename(dirname(path)),
            extension: extname(path).replace(/^\./, '').toUpperCase(),
            size: 0,
            modified: 0,
            openedAt: recentOpenedAt.get(path) ?? 0,
            unavailable,
            unavailableMessage: unavailableMessage(path, unavailable),
          });
        }
      }
      if (alive.length !== recentFiles.length) {
        recentFiles = alive;
        persistRecents();
        persistRecentTimes();
      }
      return entries;
    },
    [],
  );

  // Interface size (Settings → App). The renderer says which mode; the zoom
  // follows the window's display, so dragging it to a bigger screen re-fits.
  handle('ui:scale', (event, mode: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return { mode: 'auto', zoom: 1, auto: 1 };
    uiScaleModes.set(win.webContents.id, parseUiScaleMode(mode));
    if (!uiScaleWatched.has(win.webContents.id)) {
      uiScaleWatched.add(win.webContents.id);
      const id = win.webContents.id;
      const reapply = () => {
        if (!win.isDestroyed()) applyUiScale(win);
      };
      let resizeTimer: ReturnType<typeof setTimeout> | null = null;
      win.on('moved', reapply);
      win.on('resize', () => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(reapply, 180);
      });
      win.on('enter-full-screen', reapply);
      win.on('leave-full-screen', reapply);
      win.on('closed', () => {
        uiScaleModes.delete(id);
        uiScaleWatched.delete(id);
      });
    }
    return applyUiScale(win);
  });

  screen.on('display-metrics-changed', () => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && uiScaleModes.has(win.webContents.id)) applyUiScale(win);
    }
  });

  // Forget one recent plan. The file itself is untouched.
  handle('app:recent-remove', (_event, path: string) => {
    if (typeof path !== 'string') return false;
    const before = recentFiles.length;
    recentFiles = recentFiles.filter((entry) => entry !== path);
    recentOpenedAt.delete(path);
    persistRecents();
    persistRecentTimes();
    return recentFiles.length !== before;
  });

  handle('export:svg', async (_event, payload: { suggestedName: string; svg: string }) => {
    if (
      !payload ||
      typeof payload.suggestedName !== 'string' ||
      typeof payload.svg !== 'string' ||
      payload.svg.length > 100 * 1024 * 1024
    ) {
      throw new Error('invalid or oversized SVG export');
    }
    const result = await dialog.showSaveDialog({
      title: 'Export plan as SVG',
      defaultPath: payload.suggestedName,
      filters: [{ name: 'SVG image', extensions: ['svg'] }],
    });
    if (result.canceled || !result.filePath) return null;
    await atomicWriteFile(result.filePath, payload.svg, {
      backupPath: existsSync(result.filePath) ? `${result.filePath}.bak` : undefined,
    });
    return grantPath(result.filePath);
  });

  /* The 3D view's picture, tour video and seat ratings page (seat view). */
  handle(
    'export:seat-file',
    async (_event, payload: { kind: 'png' | 'mp4' | 'webm' | 'pdf'; suggestedName: string; data?: Uint8Array; html?: string }) => {
      const kinds = {
        png: { title: 'Save picture', name: 'PNG image' },
        mp4: { title: 'Save video', name: 'MP4 video' },
        webm: { title: 'Save video', name: 'WebM video' },
        pdf: { title: 'Save seat ratings', name: 'PDF' },
      } as const;
      const kind = kinds[payload?.kind];
      if (!kind || typeof payload.suggestedName !== 'string') throw new Error('invalid export');
      if (payload.kind === 'pdf' ? typeof payload.html !== 'string' || payload.html.length > 50 * 1024 * 1024 : !(payload.data instanceof Uint8Array) || payload.data.byteLength > 500 * 1024 * 1024) {
        throw new Error('invalid or oversized export');
      }
      const result = await dialog.showSaveDialog({
        title: kind.title,
        defaultPath: payload.suggestedName,
        filters: [{ name: kind.name, extensions: [payload.kind] }],
      });
      if (result.canceled || !result.filePath) return null;
      if (payload.kind === 'pdf') await printHtmlToPdf(payload.html!, result.filePath);
      else
        await atomicWriteFile(result.filePath, Buffer.from(payload.data!), {
          backupPath: existsSync(result.filePath) ? `${result.filePath}.bak` : undefined,
        });
      return grantPath(result.filePath);
    },
  );

  handle('schedule:build', async (): Promise<Schedule | null> => {
    if (!session) return null;
    const stable = await buildStableSchedule(session.loaded.document, session.path);
    return Object.assign(stable.schedule, { warnings: stable.warnings });
  });

  handle('schedule:set-field', async (_event, key: string, field: string, value: string) => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    try {
      const stable = await setStableScheduleField(
        session.loaded.document,
        session.path,
        key,
        field,
        value,
      );
      grantPath(dataFileFor(session.path));
      return {
        ok: true,
        schedule: Object.assign(stable.schedule, { warnings: stable.warnings }),
      };
    } catch (error) {
      planSidecarPending = true;
      schedulePlanRecovery(session);
      return {
        ok: false,
        reason: error instanceof Error ? error.message : 'the schedule could not be saved',
      };
    }
  });

  handle('schedule:key', (_event, name: string, x: number, y: number) => entryKey(name, x, y));

  handle('schedule:export', async (_event, summary: boolean) => {
    if (!session) return null;
    const { schedule } = await buildStableSchedule(session.loaded.document, session.path);
    const base = session.loaded.name.replace(/\.[^.]+$/, '');
    const result = await dialog.showSaveDialog({
      title: summary ? 'Export item counts' : 'Export schedule',
      defaultPath: `${base}${summary ? ' counts' : ' schedule'}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (result.canceled || !result.filePath) return null;
    const elevations = summary ? undefined : placementElevations(session);
    await atomicWriteFile(
      result.filePath,
      summary ? scheduleSummaryCsv(schedule) : scheduleToCsv(schedule, elevations),
      {
        backupPath: existsSync(result.filePath) ? `${result.filePath}.bak` : undefined,
      },
    );
    return grantPath(result.filePath);
  });

  handle('plan:hang-plot-export', async () => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    const { hangPlotItems, hangPlotToCsv } = await import('../format/hang-plot.js');
    const items = placedItems(session.loaded.document);
    if (!hangPlotItems(items).length) {
      return {
        ok: false,
        reason: 'No flown items — set AFF height on truss, fixtures, or screens first',
      };
    }
    const csv = hangPlotToCsv(items);
    const base = session.loaded.name.replace(/\.[^.]+$/, '');
    const result = await dialog.showSaveDialog({
      title: 'Export hang plot',
      defaultPath: `${base} hang plot.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, cancelled: true };
    await atomicWriteFile(result.filePath, csv, {
      backupPath: existsSync(result.filePath) ? `${result.filePath}.bak` : undefined,
    });
    return { ok: true, path: grantPath(result.filePath) };
  });

  handle('plan:pull-sheet-export', async (_event, owned: Array<{ name: string; quantity: number }>) => {
    if (!session) return { ok: false, reason: 'no plan is open' };
    const { buildPullSheet } = await import('../format/report.js');
    const { lines } = planAllocation(session, Array.isArray(owned) ? owned : []);
    const csv = buildPullSheet(lines);
    const base = session.loaded.name.replace(/\.[^.]+$/, '');
    const result = await dialog.showSaveDialog({
      title: 'Export pull sheet',
      defaultPath: `${base} pull sheet.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, cancelled: true };
    await atomicWriteFile(result.filePath, csv, {
      backupPath: existsSync(result.filePath) ? `${result.filePath}.bak` : undefined,
    });
    return { ok: true, path: grantPath(result.filePath) };
  });

  handle('print:scales', () => SCALES.map((s2) => ({ id: s2.id, label: s2.label })), []);

  /**
   * DXF for Vectorworks and other CAD.
   *
   * Written alongside the item schedule, because the pair is what makes the 3D
   * pass quick: the DXF brings the geometry across as reusable symbols, and the
   * CSV brings the counts and positions that a Vectorworks worksheet reads.
   */
  handle('export:dxf', async (_event, layers?: string[], includeSchedule = true) => {
    if (!session) return { ok: false, reason: 'no plan is open' };

    const base = session.loaded.name.replace(/\.[^.]+$/, '');
    const chosen = await dialog.showSaveDialog({
      title: 'Export DXF for CAD',
      defaultPath: `${base}.dxf`,
      filters: [{ name: 'DXF drawing', extensions: ['dxf'] }],
    });
    if (chosen.canceled || !chosen.filePath) return { ok: false, cancelled: true };

    const visible = layers && layers.length > 0 ? new Set(layers as Scene['primitives'][number]['layer'][]) : undefined;
    const elevations = placementElevations(session);
    const result = toDxf(session.loaded.document, session.scene, { visible, elevations });
    await atomicWriteFile(chosen.filePath, result.text, {
      backupPath: existsSync(chosen.filePath) ? `${chosen.filePath}.bak` : undefined,
    });
    grantPath(chosen.filePath);

    // The schedule rides along unless asked not to; nobody wants to remember to
    // export it separately.
    const csvPath = chosen.filePath.replace(/\.dxf$/i, '') + ' schedule.csv';
    try {
      if (!includeSchedule) throw new Error('skipped by preference');
      const { schedule } = await buildStableSchedule(session.loaded.document, session.path);
      await atomicWriteFile(csvPath, scheduleToCsv(schedule, elevations), {
        backupPath: existsSync(csvPath) ? `${csvPath}.bak` : undefined,
      });
      grantPath(csvPath);
    } catch {
      // A missing schedule should not fail the drawing export.
    }

    return {
      ok: true,
      path: chosen.filePath,
      blocks: result.blocks,
      inserts: result.inserts,
      loose: result.loose,
    };
  });

  handle(
    'print:pdf',
    async (_event, payload: Omit<PrintRequest, 'printedOn'> & { suggestedName: string }) => {
      const result = await dialog.showSaveDialog({
        title: 'Print plan to PDF',
        defaultPath: payload.suggestedName,
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (result.canceled || !result.filePath) return { ok: false, cancelled: true };

      let fit: { fits: boolean; overBy: number };
      try {
        fit = await printPlanToPdf(
          {
            ...payload,
            // The legend comes from the drawing, not from the window: the main
            // process is the one holding the document, so it is the one that
            // can answer "what is on this sheet".
            legend: session ? planLegend(session) : undefined,
            printedOn: new Date().toLocaleDateString(),
          },
          result.filePath,
        );
      } catch (err) {
        return { ok: false, reason: err instanceof Error ? err.message : String(err) };
      }
      // A fixed scale prints to size, so an oversized room crops rather than
      // shrinking. Say so — a silently cropped sheet is worse than no sheet.
      return { ok: true, path: grantPath(result.filePath), fits: fit.fits, overBy: fit.overBy };
    },
  );

  /**
   * Agent / automation command bus.
   * `command:list` returns stable IDs; `command:run` forwards to the renderer
   * shell (same path as ⌘K) and waits for an ack.
   */
  handle('command:list', async () => COMMAND_LIST);

  handle('command:run', async (_event, id: string) => {
    if (!isCommandId(id)) return { ok: false, reason: `Unknown command: ${id}` };
    const win = mainWindow;
    if (!win || win.isDestroyed()) {
      return { ok: false, reason: 'No plan window' };
    }
    return await runCommandInWindow(win, id);
  });

  ipcMain.on('command:listening', (event) => {
    if (!planContexts.has(event.sender.id)) return;
    commandListeners.add(event.sender.id);
    flushPendingControlCommand();
  });

  // A window reports what the person is doing; any window may (the
  // calculator window too), so this is plain ipcMain, not a plan handler.
  ipcMain.on('control-surface:context', (event, context: unknown) => {
    if (typeof context !== 'string' || !(CONTROL_CONTEXTS as readonly string[]).includes(context)) return;
    const id = event.sender.id;
    if (!controlContexts.has(id)) event.sender.once('destroyed', () => controlContexts.delete(id));
    controlContexts.set(id, context as ControlContext);
    publishControlContext();
  });

  handle('control-surface:status', async () => controlSurfaceStatus());
  // Only people who used the app as Groundplan (their data folder still has
  // that name) see the rename screen, once. Not under UI automation.
  handle('app:rename-notice', async () => {
    settings ??= await loadSettings(app.getPath('userData'));
    const legacyUser = basename(app.getPath('userData')) === LEGACY_APP_NAME;
    return { show: legacyUser && !settings.notices.renameSeen && !e2eAutomationEnabled() };
  });

  /**
   * One click: copy the plugin into Stream Deck's Plugins folder and restart
   * Stream Deck so it loads the buttons and the VenueDraft profile. Without
   * the Stream Deck app, hand the person the plugin file instead.
   */
  handle('control-surface:install-stream-deck', async () => {
    const home = app.getPath('home');
    try {
      if (!streamDeckInstalled(home, process.platform)) {
        const file = await buildStreamDeckPlugin(
          streamDeckPluginSource(),
          join(app.getPath('userData'), 'stream-deck'),
          app.getVersion(),
        );
        shell.showItemInFolder(file);
        return {
          ok: false,
          file,
          reason: 'The Stream Deck app is not installed on this computer. Install it from elgato.com, then click this button again.',
        };
      }
      installStreamDeckPluginFolder(streamDeckPluginSource(), home, process.platform, app.getVersion());
      const running = await restartStreamDeck(process.platform);
      return {
        ok: true,
        restarted: running,
        reason: running ? undefined : 'Open the Stream Deck app to load the buttons.',
        status: controlSurfaceStatus(),
      };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  });

  /**
   * Saves the VenueDraft profile for Loupedeck Live / CT into Downloads as
   * `.lp5` files and shows them; the person imports one from the Loupedeck
   * app (Main Profile → Import profile). Nothing else on the computer changes.
   */
  handle('control-surface:save-loupedeck-profile', async () => {
    const home = app.getPath('home');
    try {
      useLoupedeckTiles();
      let icon: Buffer | undefined;
      try {
        icon = readFileSync(loupedeckIconPath());
      } catch {
        icon = undefined;
      }
      const files = saveLoupedeckPackages(app.getPath('downloads'), home, process.platform, LOUPEDECK_APP_NAME, icon);
      if (files[0]) shell.showItemInFolder(files[0]);
      return { ok: files.length > 0, files: files.map((file) => basename(file)), status: controlSurfaceStatus() };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  });

  /**
   * Settings → Deck profiles: saves every deck profile (Stream Deck XL /
   * 15-key / Mini, Loupedeck Live / CT) into Downloads/VenueDraft deck
   * profiles, so the person can import one again by hand at any time.
   */
  handle('control-surface:save-deck-profiles', async () => {
    try {
      useLoupedeckTiles();
      const outDir = join(app.getPath('downloads'), `${LOUPEDECK_APP_NAME} deck profiles`);
      const streamDeck = saveStreamDeckProfiles(streamDeckPluginSource(), outDir);
      let icon: Buffer | undefined;
      try {
        icon = readFileSync(loupedeckIconPath());
      } catch {
        icon = undefined;
      }
      // Both Loupedeck models, whatever this computer has seen.
      const loupedeck = saveLoupedeckPackages(outDir, app.getPath('home'), process.platform, LOUPEDECK_APP_NAME, icon, true);
      void shell.openPath(outDir);
      return {
        ok: true,
        folder: outDir,
        streamDeck: streamDeck.map((file) => basename(file)),
        loupedeck: loupedeck.map((file) => basename(file)),
      };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  });

  handle('control-surface:reveal-stream-deck', async () => {
    const file = await buildStreamDeckPlugin(
      streamDeckPluginSource(),
      join(app.getPath('userData'), 'stream-deck'),
      app.getVersion(),
    );
    shell.showItemInFolder(file);
    return { ok: true, file };
  });

  handle('settings:get', async () => {
    settings ??= await loadSettings(app.getPath('userData'));
    setDefaultColors(settings.colors);
    return settings;
  });

  /**
   * Applies a partial settings change.
   *
   * A patch rather than the whole object, so one panel cannot overwrite a field
   * another panel changed a moment earlier.
   */
  handle('settings:patch', async (_event, patch: Partial<Settings>) => {
    settings ??= await loadSettings(app.getPath('userData'));
    setDefaultColors(settings.colors);
    settings = applyPatch(settings, patch ?? {});
    setDefaultColors(settings.colors);
    await saveSettings(app.getPath('userData'), settings);
    if (patch && 'assistants' in patch) await syncAgentBridge();
    return { ok: true, settings };
  });

  // The window's answer to a PDF request from the user's assistant.
  handle('pdf:agent-reply', (_event, id: string, reply: BridgeCallReply) => {
    const done = typeof id === 'string' ? pdfAgentWaits.get(id) : undefined;
    if (!done) return false;
    done(reply && typeof reply === 'object' ? reply : { ok: false, reason: 'no answer' });
    return true;
  });

  handle('agent:status', async () => {
    settings ??= await loadSettings(app.getPath('userData'));
    setDefaultColors(settings.colors);
    return agentConnectionInfo();
  });

  // One-click pairing with the AI apps on this computer (agent-pairing.ts).
  const pairingPlaces = () => ({ platform: process.platform, home: app.getPath('home'), appData: process.env.APPDATA });
  const pairingLaunch = () => {
    const info = agentConnectionInfo();
    return { command: info.command, args: info.args };
  };
  handle('agent:pairing', async () => {
    settings ??= await loadSettings(app.getPath('userData'));
    const launch = pairingLaunch();
    return {
      apps: await pairingStates(pairingPlaces(), launch),
      instructions: setupInstructions(launch, pairingPlaces()),
      claudeCode: claudeCodeCommand(launch),
      firstPrompt: FIRST_PROMPT,
    };
  });
  handle('agent:connect-app', async (_event, id: PairingTargetId) => {
    settings ??= await loadSettings(app.getPath('userData'));
    // Pairing an app is asking for the bridge: switch it on as well.
    if (!settings.assistants.allowLocalAgents) {
      settings = applyPatch(settings, { assistants: { allowLocalAgents: true } });
      await saveSettings(app.getPath('userData'), settings);
      await syncAgentBridge();
    }
    return connectApp(id, pairingPlaces(), pairingLaunch());
  });
  handle('agent:disconnect-app', async (_event, id: PairingTargetId) => disconnectApp(id, pairingPlaces()));

  handle('app:check-update', async () => {
    await runAppUpdate(true);
    await runCatalogUpdate(true);
    return { ok: true };
  });

  handle('app:restart-to-update', async () => {
    await restartToPendingUpdate();
    return { ok: true };
  });

  handle('app:version', async () => app.getVersion());

  /**
   * The one-time "what's new" banner after an update. A copy that has never
   * recorded a version only gets it when it really updated itself to this one;
   * a fresh install records the version quietly. Not under UI automation.
   */
  handle('app:whats-new-banner', async () => {
    settings ??= await loadSettings(app.getPath('userData'));
    const version = app.getVersion();
    if (e2eAutomationEnabled()) return { show: false, version };
    const record = await loadRollback(app.getPath('userData'));
    const decision = whatsNewBanner(version, settings.notices.whatsNewSeen ?? '', record?.to ?? null);
    if (decision.record) {
      settings = applyPatch(settings, { notices: { ...settings.notices, whatsNewSeen: version } });
      await saveSettings(app.getPath('userData'), settings);
    }
    return { show: decision.show, version };
  });

  handle('app:whats-new-seen', async () => {
    settings ??= await loadSettings(app.getPath('userData'));
    settings = applyPatch(settings, { notices: { ...settings.notices, whatsNewSeen: app.getVersion() } });
    await saveSettings(app.getPath('userData'), settings);
    return { ok: true };
  });

  /** What the settings panel needs to show, or hide, the way back. */
  handle('app:revert-info', async () => {
    const record = await loadRollback(app.getPath('userData'));
    return canRevert(record, app.getVersion())
      ? { available: true, from: record!.from, to: record!.to, at: record!.at }
      : { available: false };
  });

  handle('app:revert-update', async () => {
    await runAppRevert();
    return { ok: true };
  });

  handle('app:update-from-usb', async () => {
    await runUsbUpdate();
    return { ok: true };
  });

  handle('shell:reveal', (_event, path: string) => {
    shell.showItemInFolder(requireGrantedPath(path));
  });

  inventoryFile = inventoryPath(app.getPath('userData'));
  const loadedInventory = await loadInventoryWithStatus(inventoryFile);
  inventory = loadedInventory.inventory;
  const inventoryMessages = [...loadedInventory.warnings];
  if (loadedInventory.migration?.changed) {
    inventoryMessages.push('Updated the Equipment Library to the current safe format.');
  }

  // First launch (or an empty unused library from an older build): fill the
  // private inventory from the bundled starter pack so the palette already has
  // placeable shapes. Existing libraries that lack chairs/tables (common after
  // gear-only absorbs on Windows) get a seating top-up without wiping rows.
  const starter = await ensureStarterInventory({
    inventoryFile,
    inventory,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
  });
  if (starter.seeded) {
    inventoryMessages.push(
      `Loaded ${starter.items} starter gear items, ready to place.`,
    );
  } else if (starter.toppedUp && starter.toppedUp > 0) {
    inventoryMessages.push(
      `Added ${starter.toppedUp} starter chairs and tables so seating can place.`,
    );
  } else if (!starter.ok && inventory.items.length === 0) {
    inventoryMessages.push(starter.reason ?? 'The starter equipment pack could not be loaded.');
  }
  if (!starter.seeded && inventory.items.length > 0) {
    // Installs seeded before Room Viewer's own shape libraries were bundled
    // get the library shapes they are missing, once.
    try {
      const topUp = await topUpStarterLibraries({
        inventoryFile,
        inventory,
        resourcesPath: process.resourcesPath,
        appPath: app.getAppPath(),
      });
      if (topUp.added > 0) {
        inventoryMessages.push(`Added ${topUp.added} Room Viewer shapes and current gear to your equipment.`);
      }
    } catch {
      // A failed top-up leaves the inventory exactly as it was loaded.
    }
  }

  // Rows with no outline get the same-named Room Viewer shape, or a drawn
  // shape of the same kind, every launch: nobody should have to find a button.
  // (The Inventory view shows what is still missing in its own banner, so the
  // health line is no longer repeated here.)
  let repairedOutlines = 0;
  let refreshedDrawings = 0;
  try {
    const repair = await repairOutlinesFromStarter();
    repairedOutlines = repair.fromStarter + repair.matched;
    refreshedDrawings = repair.refreshed;
    if (repairedOutlines > 0) {
      inventoryMessages.push(
        `Gave ${repairedOutlines} equipment item${repairedOutlines === 1 ? '' : 's'} a shape to place.`,
      );
    }
  } catch {
    // A failed repair leaves the inventory exactly as it was loaded.
  }

  inventoryNotice = inventoryMessages.length ? inventoryMessages.join(' ') : undefined;
  // Inventories saved before categories existed get them filled in on load.
  const filledCategories = ensureCategories(inventory);
  // Miniature cameras drawn as a full camera rig get their real outline.
  const fixedCameras = fixMiniCameras(inventory);
  if (
    filledCategories > 0 ||
    fixedCameras > 0 ||
    repairedOutlines > 0 ||
    refreshedDrawings > 0 ||
    starter.seeded ||
    (starter.toppedUp ?? 0) > 0 ||
    (loadedInventory.migration?.changed && !loadedInventory.warnings.some((message) => message.includes('could not be read')))
  ) {
    await persistInventory();
  }
  recentsFile = join(app.getPath('userData'), 'recent-files.json');
  recentTimesFile = join(app.getPath('userData'), 'recent-opened.json');
  await loadRecents();
  planFoldersFile = join(app.getPath('userData'), 'plan-folders.json');
  const loadedPlanFolders = await loadPlanFolders(planFoldersFile);
  planFolders = loadedPlanFolders.library;
  planFolderNotice = loadedPlanFolders.warnings.length
    ? loadedPlanFolders.warnings.join(' ')
    : undefined;

  buildMenu();

  // Recents, Plan folders and a browsed folder all refresh by themselves when
  // a USB stick or external drive is plugged in or ejected.
  watchVolumes(() => {
    broadcastToPlanWindows('volumes:changed');
  });

  // Quiet check a little after launch — late enough not to compete with opening
  // a plan, and it says nothing unless there is an update. Off if asked.
  // A previously scheduled reminder is also re-armed here so it still fires if
  // the app was quit and reopened before the chosen time.
  //
  // Not under UI automation: since catalog downloads were fixed, a fresh
  // profile finds catalog v1.1.0 and opens an "Equipment catalog … is
  // available" message box about eight seconds in, which landed on whichever
  // step the UI gate was timing and failed its speed budget at random. The
  // gate tests this build's UI, not what happens to be published on GitHub.
  if (!e2eAutomationEnabled()) setTimeout(() => {
    void (async () => {
      settings ??= await loadSettings(app.getPath('userData'));
    setDefaultColors(settings.colors);
      // A required update is still looked for when launch checks are off.
      if (settings.app.checkOnLaunch) await runAppUpdate(false);
      else {
        await runAppUpdate(false, { requiredOnly: true });
        await armScheduledUpdateTimer();
      }
      await runCatalogUpdate(false);
    })();
  }, 8000);
  // A copy left open for days still hears about a required update.
  if (!e2eAutomationEnabled()) {
    setInterval(() => void runAppUpdate(false, { requiredOnly: true }), 6 * 60 * 60 * 1000);
  }
  createWindow();
  startupWindowCreated = true;
  void syncAgentBridge();
  void repairAssistantPairings();
  removeDeadLegacyShortcuts();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

/**
 * Quit on SIGUSR2 without the unsaved-changes prompt, keeping the work.
 *
 * `pkill -USR2 -x VenueDraft` is how scripts (the Mac reinstall script, an
 * assistant driving the app) ask it to stop. A normal quit, or SIGTERM, which
 * Electron turns into a normal quit before Node sees it, shows the modal
 * "Save changes?" prompt and waits for a click; a force quit then lost the
 * edits. Unsaved plans and gear lists are already journaled
 * to recovery 1.5 s after each change; this waits for that journal to land,
 * then quits, and the next launch offers to restore them.
 */
let terminating = false;
async function quitKeepingRecovery(): Promise<void> {
  if (terminating) return;
  terminating = true;
  // A script quitting the app (a rebuild or reinstall) must not have a staged
  // update swapped in over what it is about to install. It is offered again.
  pendingInstall = null;
  await clearPendingUpdate(app.getPath('userData')).catch(() => undefined);
  try {
    if (planRecoveryTimer || gearRecoveryTimer) await new Promise((resolve) => setTimeout(resolve, 2_000));
    await Promise.race([
      Promise.all([planRecoveryWrite.catch(() => undefined), gearRecoveryWrite.catch(() => undefined)]),
      new Promise((resolve) => setTimeout(resolve, 5_000)),
    ]);
  } finally {
    closeConfirmed = true;
    harvestCancelled = true;
    harvestRunning = false;
    app.quit();
  }
}
if (!MCP_MODE) {
  process.on('SIGUSR2', () => {
    console.log('[groundplan] SIGUSR2: quitting, unsaved work kept in recovery');
    void quitKeepingRecovery();
  });
}

app.on('will-quit', (event) => {
  if (MCP_MODE) return;
  void stopAgentBridge();
  // Install now, restart later: the update goes in as the app closes.
  installPendingOnQuit(event);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// A Stream Deck / Loupedeck button on macOS (`groundplan://run/<key>`). Like
// open-file, this can arrive before startup has made the window.
app.on('open-url', (event, url) => {
  event.preventDefault();
  if (MCP_MODE) return;
  handleControlUrl(url);
});

// Opening a plan by double-click / "Open With" on macOS.
app.on('open-file', (event, path) => {
  event.preventDefault();
  dispatchOpenPath(path);
  // Before startup has made the window, the path waits in pendingOpenPath and
  // that window shows it. Only a later request (all windows closed on macOS)
  // needs a window of its own.
  if (!mainWindow && startupWindowCreated) createWindow();
});

export { PLAN_EXTENSIONS, LIBRARY_EXTENSIONS, basename, dirname };
