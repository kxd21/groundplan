import { UpdateProgressCard } from './UpdateProgressCard.js';
import { ControlSurfaceOffer } from './ControlSurfaceOffer.js';
import { pickControlContext } from '../../shell/control-surface.js';
import { RenameNotice } from './RenameNotice.js';
import { UpdateOfferDialog } from './UpdateOfferDialog.js';
import { ChangelogDialog } from './ChangelogDialog.js';
import { WhatsNewBanner } from './WhatsNewBanner.js';
import { ShowHealthButton } from './ShowHealthButton.js';
import { fieldHasUncommittedTyping, installFieldUndoTracking } from './field-undo.js';
import { collectJointItems, connectedRun, isDrapeName, nextSectionOffset, snapDrapeJoints } from './item-joints.js';
import type { JoinedEnd } from './wall-joins.js';
import './update-progress.css';
import {
  lazy,
  Suspense,
  useCallback,
  useReducer,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type FormEvent,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type DragEvent as ReactDragEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  activatePane,
  allGroups,
  attachedLayersGroup,
  canDropPane,
  DOCK_SIDES,
  groupAt,
  groupOf,
  inspectorWidthFor,
  isDefaultPanelLayout,
  isPaneShowing,
  loadPanelLayout,
  movePane,
  PANE_IDS,
  PANE_LABELS,
  PANEL_LAYOUT_KEY,
  resetPanelLayout,
  setAttachedLayersFolded,
  setLayersUnderProperties,
  sideTarget,
  type DockSide,
  type PanelGroup,
  type PaneDropTarget,
  type PaneId,
  type PanelLayout,
} from './panel-layout.js';

import { formatLength, parseLength } from '../../format/units.js';
import { UNITS_PER_FOOT } from '../../format/rv.js';
import { PlanCanvas } from './PlanCanvas.js';
import { GearView, GearSummary } from './GearView.js';
import { GearPalette } from './GearPalette.js';
import { InventoryView, type InventoryState } from './InventoryView.js';
import { departmentGroup, sortByGearGroup } from '../../inventory/groups.js';
import AddPanel from './AddPanel.js';
import { ElevationCanvas, type ElevationItem } from './ElevationCanvas.js';
// The 3D view brings three.js with it; load it only when someone opens 3D.
const Plan3DView = lazy(() => import('./Plan3DView.js').then((m) => ({ default: m.Plan3DView })));
import { InspectorSection, classifySelectionKind } from './InspectorSections.js';
import { useCollapsibleGroups } from './useCollapsibleGroups.js';
import { formatCollisionPrompt, type OverlapHit } from './collision-ui.js';
import { PLAN_3D_CAMERA_EVENT, planViewLabel, type PlanViewMode } from './plan-view.js';
import { SettingsDialog, type SettingsAppPreferences } from './SettingsDialog.js';
import { toSvg } from './svg.js';
import {
  DIMENSION,
  DIRECT_SELECT,
  HAND,
  MEASURE,
  hasMeasurement,
  measureSegments,
  measureTotal,
  SELECT,
  avPairChoice,
  banner as toolBanner,
  drawChoice,
  arcChoice,
  isPressed,
  labelChoice,
  opensProperties,
  pointerSpec,
  powerCableChoice,
  roomOutlineChoice,
  signalCableChoice,
  type PendingEffect,
} from './tool/machine.js';
import { runEffect } from './tool/effects.js';
import { useTool } from './tool/use-tool.js';
import {
  IconAlignBottom,
  IconAlignCenter,
  IconAlignLeft,
  IconAlignMiddle,
  IconAlignRight,
  IconAlignTop,
  IconCablePower,
  IconCableSignal,
  IconCalculator,
  IconChair,
  IconCopy,
  IconSideBySide,
  IconClose,
  IconChevronDown,
  IconDimension,
  IconDirectSelect,
  IconDistributeHorizontal,
  IconDistributeVertical,
  IconDrawArc,
  IconDrawEllipse,
  IconDrawLine,
  IconDrawPolygon,
  IconDrawRect,
  IconDuplicate,
  IconEdit,
  IconExport,
  IconEye,
  IconFile,
  IconFit,
  IconFlipHorizontal,
  IconFlipVertical,
  IconFolder,
  IconGrid,
  IconGroup,
  IconHand,
  IconHelp,
  IconLayers,
  IconLock,
  IconMagnet,
  IconMore,
  IconPaste,
  IconPlus,
  IconPointer,
  IconPrint,
  IconRedo,
  IconRoomOutline,
  IconRotateLeft,
  IconRotateRight,
  IconRuler,
  IconSearch,
  IconSidebarLeft,
  IconSidebarRight,
  IconStageDeck,
  IconStar,
  IconText,
  IconTrash,
  IconUndo,
  IconUngroup,
  IconWarning,
  BrandTile,
} from './icons.js';
import { EMPTY_FLOORS, findFloor, floorBases, otherFloorIds, type FloorsInfo } from '../../format/floors.js';
import { FloorsControl } from './FloorsControl.js';
import type { Scene } from '../../format/scene.js';
import type { PlanBackground } from '../../format/companion.js';
import RoomPanel from './RoomPanel.js';
import { fittingPrintSetup } from './print-fit.js';
import { countFurniture } from './furniture-counts.js';
import ObjectPalette from './ObjectPalette.js';
import PlanToolDock, { type PlanToolDockSide } from './PlanToolDock.js';
import EditorToolRail from './EditorToolRail.js';
import ShapeEditorWizard from './ShapeEditorWizard.js';
import BuildStageDialog from './BuildStageDialog.js';
import PointEditor, { type EditablePointPath } from './PointEditor.js';
import SpaceCalculator from './SpaceCalculator.js';
import type { ProjectionPlacement } from './calculators/LensCalculator.js';
import { calculatorQuery } from './CalculatorWindow.js';
import RoomRefineWorkspace from './RoomRefineWorkspace.js';
import ArcEntry from './ArcEntry.js';
import WallEditHud from './WallEditHud.js';
import WallEditToolbar from './WallEditToolbar.js';
import SheetHeader from './SheetHeader.js';
import CreateDialog from './CreateDialog.js';
import type { ShowBrief } from '../../format/show-brief.js';
import PlanContextMenu, { type PlanMenuEntry, type PlanMenuItem } from './PlanContextMenu.js';
import InventoryItemEditor, { type EditableInventoryItem } from './InventoryItemEditor.js';
import BackgroundLayerPanel from './BackgroundLayerPanel.js';
import BackgroundImageDialog from './BackgroundImageDialog.js';
import { scaleBackgroundToSegment, traceBackground } from './background-calibrate.js';
import { prepareBackgroundFile } from './background-prepare.js';
import PlanFolderWorkspace from './PlanFolderWorkspace.js';
import type { SettingsPageId } from './settings-index.js';
import WelcomeHome from './WelcomeHome.js';
import GuidePanel, { GUIDE_SEEN_KEY, type GuideTab } from './guide/GuidePanel.js';
import type { GuideContext } from './guide/guide-content.js';
import { flattenInsertLeaves, matchInsertItem } from '../../inventory/insert-catalog.js';
import { type PlanIdentityFields, type ShowKitInfo } from './ShowSetupPanel.js';
import { suggestKit } from '../../format/kit-fit.js';
import NewPlanDialog from './NewPlanDialog.js';
import PdfImportDialog from './PdfImportDialog.js';
import { runPdfAgentRequest } from './pdf-import.js';
import OpenPlanChooser from './OpenPlanChooser.js';
import { SnappySlider } from './SnappySlider.js';
import { ScrubLabel } from './ScrubLabel.js';
import { CommandPalette, type RunnableCommand } from './CommandPalette.js';
import {
  COMMAND_CATALOG,
  localizeShortcutHint,
  shortcutCheatSheet,
  type CommandContext,
  type CommandId,
  type ShellMode,
  isCommandId,
  MENU_TO_COMMAND,
} from './commands.js';
import {
  INITIAL_WORKSPACE,
  escapeConsumed,
  isContentLayer,
  panelsFor,
  resolveLanding,
  workspaceReducer,
  workspaceStatus,
  type Overlay,
  type WorkspaceMode,
} from './workspace.js';
import type { CustomRoomPrefs } from './custom-room.js';
import type { GearList, GearTotals } from '../../gear/model.js';
import type { GroundplanApi } from '../../preload/index.js';
import { formatViewAngle, normalizeDegrees, nudgeForView, settleTwist } from './view-rotation.js';
import { Select } from './ui/Select.js';
import { FileRow } from './ui/FileRow.js';
import { seatControl } from './seat-control.js';
import { findSavedView, parseSavedView } from '../../format/saved-views.js';

declare global {
  interface Window {
    groundplan: GroundplanApi;
  }
}

const api = window.groundplan;

type LayerGroupId = 'structure' | 'content' | 'markup';
type SelectionScope =
  | { kind: 'layer'; id: string }
  | { kind: 'group'; id: LayerGroupId };

interface LayerListItem {
  selectId: number;
  label: string;
  kind: string;
  x?: number;
  y?: number;
  searchText: string;
}

/** Small type glyph for a row in the Layers tree, from its readable kind. */
/**
 * A plan's name as people read it: no file extension and no "VD." prefix.
 * The prefix stays in the file name on disk; it is noise in the title bar.
 */
function planTitle(name: string): string {
  return name.replace(/\.(vd|rv4|rs4|se4|ds4|rsd)$/i, '').replace(/^(VD\.)+/i, '').trim() || name;
}

function layerItemIcon(kind: string) {
  const k = kind.toLowerCase();
  if (k.includes('text') || k.includes('label')) return <IconText size={12} />;
  if (k.includes('line') || k.includes('wall')) return <IconDrawLine size={12} />;
  if (k.includes('rect') || k.includes('stage') || k.includes('deck')) return <IconDrawRect size={12} />;
  if (k.includes('ellipse') || k.includes('circle') || k.includes('round')) return <IconDrawEllipse size={12} />;
  if (k.includes('arc') || k.includes('curve')) return <IconDrawArc size={12} />;
  if (k.includes('poly')) return <IconDrawPolygon size={12} />;
  if (k.includes('dimension')) return <IconDimension size={12} />;
  if (k.includes('chair') || k.includes('seat')) return <IconChair size={12} />;
  return <IconStar size={12} />;
}

const LAYER_ITEM_KINDS: Record<string, string> = {
  RVSegmentLine: 'Line',
  RVSegmentRect: 'Rectangle',
  RVSegmentPoly: 'Polyline',
  RVSegmentArc: 'Curve',
  RVSegmentOle: 'Embedded object',
  RVDimensionLine: 'Dimension',
  RVLabel: 'Label',
};

/** What the Properties chip calls each selection kind; the catch-all shows none. */
const SELECTION_KIND_WORDS: Record<string, string | undefined> = {
  table: 'Table',
  chair: 'Chair',
  stage: 'Stage',
  wall: 'Wall',
  label: 'Text',
  mixed: 'Mixed selection',
};

/** A file class (RVSegmentRect) as a person would say it (Rectangle). */
const itemKind = (cls: string): string =>
  LAYER_ITEM_KINDS[cls] ?? cls.replace(/^RV/, '').replace(/([a-z])([A-Z])/g, '$1 $2');

const LAYER_GROUPS: Array<{
  id: LayerGroupId;
  label: string;
  description: string;
}> = [
  { id: 'structure', label: 'Room', description: 'Walls and zones' },
  { id: 'content', label: 'Gear', description: 'Gear and shapes' },
  { id: 'markup', label: 'Markup', description: 'Measurements and text, each on its own layer' },
];

/**
 * The layers a production actually works in.
 *
 * These replace the five GEOMETRY layers the panel used to show — walls,
 * regions, furniture, annotation, other — which describe how the file stores a
 * shape and tell a user nothing about what the shape is for. Nobody switches
 * off "furniture"; they switch off everything that is not Video.
 *
 * The ids, order and match rules are `DEFAULT_LAYERS` in `format/layers.ts`,
 * which has carried this taxonomy since before the panel could show it. What
 * is added here is what the interface needs and the format does not care
 * about: a tint for the swatch, and a plain description.
 */
const LAYERS: Array<{
  id: string;
  label: string;
  description: string;
  tint: string;
  group: LayerGroupId;
}> = [
  {
    id: 'architecture',
    label: 'Architecture',
    description: 'Walls, doors, columns, and room edges',
    tint: '#949494',
    group: 'structure',
  },
  {
    id: 'staging',
    label: 'Staging',
    description: 'Stages, risers, decks, and stairs',
    tint: '#a9743c',
    group: 'structure',
  },
  {
    id: 'seating',
    label: 'Seating',
    description: 'Chairs, tables, and banquet rounds',
    tint: '#438fe8',
    group: 'content',
  },
  {
    id: 'video',
    label: 'Video',
    description: 'Screens, projectors, LED, and cameras',
    tint: '#2f9e8f',
    group: 'content',
  },
  {
    id: 'lighting',
    label: 'Lighting',
    description: 'Fixtures, truss, and washes',
    tint: '#d99a29',
    group: 'content',
  },
  {
    id: 'rigging',
    label: 'Rigging',
    description: 'Truss, motors, hoists, and points',
    tint: '#7a6a5d',
    group: 'content',
  },
  {
    id: 'audio',
    label: 'Audio',
    description: 'Speakers, subs, consoles, and mics',
    tint: '#9173cf',
    group: 'content',
  },
  {
    id: 'power',
    label: 'Power & data',
    description: 'Cable runs, feeders, distros, and DMX',
    tint: '#c2504a',
    group: 'content',
  },
  {
    id: 'drape',
    label: 'Drape & scenic',
    description: 'Masking, pipe, backdrops, and scenic',
    tint: '#6b7f52',
    group: 'content',
  },
  {
    id: 'catering',
    label: 'Catering',
    description: 'Bars, buffets, and service points',
    tint: '#b5763f',
    group: 'content',
  },
  {
    id: 'measurements',
    label: 'Measurements',
    description: 'Dimension lines and their lengths',
    tint: '#e5484d',
    group: 'markup',
  },
  {
    id: 'annotation',
    label: 'Text',
    description: 'Labels and plan notes',
    tint: '#51b879',
    group: 'markup',
  },
];

const PRINT_PAPERS: Record<string, { width: number; height: number; label: string }> = {
  Letter: { width: 8.5, height: 11, label: 'Letter · 8.5 × 11 in' },
  Legal: { width: 8.5, height: 14, label: 'Legal · 8.5 × 14 in' },
  Tabloid: { width: 11, height: 17, label: 'Tabloid · 11 × 17 in' },
  A4: { width: 8.27, height: 11.69, label: 'A4 · 210 × 297 mm' },
  A3: { width: 11.69, height: 16.54, label: 'A3 · 297 × 420 mm' },
};

const PRINT_SCALES: Array<{ id: string; label: string; inchesPerFoot: number }> = [
  { id: '1/16', label: '1/16″ = 1′-0″', inchesPerFoot: 1 / 16 },
  { id: '3/32', label: '3/32″ = 1′-0″', inchesPerFoot: 3 / 32 },
  { id: '1/8', label: '1/8″ = 1′-0″', inchesPerFoot: 1 / 8 },
  { id: '3/16', label: '3/16″ = 1′-0″', inchesPerFoot: 3 / 16 },
  { id: '1/4', label: '1/4″ = 1′-0″', inchesPerFoot: 1 / 4 },
  { id: 'fit', label: 'Fit to page · not to scale', inchesPerFoot: 0 },
];

export interface Doc {
  path: string;
  name: string;
  container: string;
  repaired: boolean;
  byteLength: number;
  warnings: number;
  warningSamples: string[];
  scene: Scene;
  editable: boolean;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  revision: number;
  /** True until a crash-journal version is deliberately saved. */
  recovered: boolean;
  /** Persistent warning when an association sidecar could not be applied safely. */
  dimensionWarning?: string;
  annotationCapabilities: {
    label: boolean;
    dimension: boolean;
    dimensionLine: boolean;
  };
  identity?: { date: string; venue: string; event: string; contact: string };
  hasRoom?: boolean;
}

interface Selection {
  nodeId: number;
  cls: string;
  name?: string;
  text?: string;
  color?: number;
  canDelete: boolean;
  canRelabel: boolean;
  widthUnits: number;
  heightUnits: number;
  x: number;
  y: number;
  /** Absolute angle when the file stores one; null = rotate-by only. */
  angleDegrees: number | null;
  /** Actual chairs currently associated with a selected table. */
  chairsAround?: number;
  textStyle?: {
    family: string;
    size: number;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strikeOut: boolean;
    angleDegrees: number;
  };
  pointPaths: EditablePointPath[];
  dimension?: {
    length: number;
    angleDegrees: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  };
}

interface FileEntry {
  path: string;
  name: string;
  extension: string;
  size: number;
}

type ArrangeMode = Parameters<GroundplanApi['arrange']>[0];
type RecentFile = Awaited<ReturnType<GroundplanApi['recentFiles']>>[number];
type RecoveryEntry = Awaited<ReturnType<GroundplanApi['recoveryList']>>[number];
type PlanFolderState = Awaited<ReturnType<GroundplanApi['planFoldersList']>>;
type Workspace = 'plan' | 'gear' | 'inventory';
type PlanRailSource = 'recent' | 'collections' | 'folder' | 'equipment';
type EquipmentSource = 'inventory' | 'gear' | 'plan';
type InspectorTab = PaneId;

function placeMethodStatus(method?: string, name?: string): string {
  const item = name ? ` ${name}` : '';
  switch (method) {
    case 'matched':
      return `Placed${item} from the plan's own shapes`;
    case 'library':
      return `Placed${item} from a shape library`;
    case 'symbol':
      return `Placed${item} from a harvested symbol`;
    case 'traced':
      return `Placed${item} from a traced outline`;
    case 'synthesized':
      return `Placed${item} with a drawn outline`;
    case 'box':
    default:
      return `Placed${item} as a sized box`;
  }
}

interface PlanTab {
  path: string;
  name: string;
  dirty: boolean;
  editable: boolean;
}

/** One foot in logical units — duplicate offset and coarse layout. */
/**
 * Dock width bounds.
 *
 * The floor is what the Inspect panel's three-up tab strip and its widest
 * layer row need before they start clipping words; the old 252px column was
 * below it, which is why "Plan struct…", "Walls & str…" and the plan's own
 * name were all truncated. The ceiling keeps the drawing the larger half of
 * the window on a 1280px laptop screen.
 */
const DOCK_MIN_WIDTH = 280;
const DOCK_MAX_WIDTH = 560;

const FOOT = 120;
const UNITS_PER_INCH = 10;

/** Same steps as Settings → Drawing → Snap. Values are logical units (0.1"). */
const SNAP_STEPS = [
  [0, 'Off'],
  [10, '1″'],
  [30, '3″'],
  [60, '6″'],
  [FOOT, '1′'],
  [FOOT * 5, '5′'],
] as const;

function formatBytes(n: number): string {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;
}

function formatRecentTime(timestamp: number): string {
  if (!timestamp) return 'Previously opened';
  const then = new Date(timestamp);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startThen = new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime();
  const days = Math.round((startToday - startThen) / 86_400_000);
  if (days === 0) {
    return `Today, ${then.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return then.toLocaleDateString([], { weekday: 'long' });
  return then.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: then.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/** Legacy COLORREF stores bytes as BGR; CSS colours are written as RGB. */
function colorRefToHex(color: number): string {
  const r = color & 0xff;
  const g = (color >> 8) & 0xff;
  const b = (color >> 16) & 0xff;
  return `#${[r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function hexToColorRef(hex: string): number | null {
  const match = hex.match(/^#([0-9a-f]{6})$/i);
  if (!match) return null;
  const value = Number.parseInt(match[1], 16);
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  return r | (g << 8) | (b << 16);
}

installFieldUndoTracking();

export function App() {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [planTabs, setPlanTabs] = useState<PlanTab[]>([]);
  const [activePlanPath, setActivePlanPath] = useState<string | null>(null);
  const [planClipboard, setPlanClipboard] = useState<{ count: number; sourceName: string } | null>(null);
  const [newPlanOpen, setNewPlanOpen] = useState(false);
  const [pdfImportOpen, setPdfImportOpen] = useState(false);
  const [openPlanChooserOpen, setOpenPlanChooserOpen] = useState(false);
  const [startNewRoomOutline, setStartNewRoomOutline] = useState(false);
  const [customRoomPrefs, setCustomRoomPrefs] = useState<CustomRoomPrefs | null>(null);
  /** Sticky custom-draw recovery until the outline exists or the empty plan is discarded. */
  const [awaitingRoomOutline, setAwaitingRoomOutline] = useState(false);
  /**
   * New Plan → Custom writes an empty file first, then the user traces walls.
   * Kept in a ref so cancelling/re-arming the outline tool cannot drop the
   * "save once the room exists" promise before createRoom runs.
   */
  const saveNewRoomOutlineRef = useRef(false);
  /** How lengths are shown and typed. Mirrors the drawing setting. */
  const [unitSystem, setUnitSystem] = useState<'imperial' | 'metric'>('imperial');
  const [folder, setFolder] = useState<string | null>(null);
  const [entries, setEntries] = useState<FileEntry[]>([]);
  /** Set while the browsed folder's drive is unplugged or unreadable. */
  const [folderUnavailable, setFolderUnavailable] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [recent, setRecent] = useState<RecentFile[]>([]);
  const [planFolders, setPlanFolders] = useState<PlanFolderState | null>(null);
  const [selectedPlanFolderId, setSelectedPlanFolderId] = useState<string | null>(null);
  const [planFolderWorkspaceOpen, setPlanFolderWorkspaceOpen] = useState(false);
  const [planFolderEditor, setPlanFolderEditor] = useState<
    { kind: 'create' | 'rename'; folderId?: string } | null
  >(null);
  const [planFolderDraft, setPlanFolderDraft] = useState('');
  const [recoveries, setRecoveries] = useState<RecoveryEntry[]>([]);
  const [visible, setVisible] = useState<Set<string>>(new Set(LAYERS.map((l) => l.id)));
  /**
   * Layers that are drawn but not touchable.
   *
   * `LayerDefinition.locked` has existed in the format since the layer system
   * was written, and `itemEditable()` has been enforcing it for just as long —
   * against a layer set no user could reach. This is that flag, finally
   * connected to a checkbox.
   */
  const [lockedLayers, setLockedLayers] = useState<Set<string>>(new Set(['architecture']));

  // Clicking into a measurement field selects what is there, so typing
  // replaces it. The fields show their value in place, and a click used to
  // drop the caret at the end: typing 10' into a spacing that read 10' gave
  // 10'10', a size the user never asked for. Free text is left alone.
  useEffect(() => {
    const MEASUREMENT = /^[\s\d.,'"’”°x×+-]*(ft|in|cm|mm|m|pt|%)?[\s\d.,'"’”°]*$/i;
    const onFocusIn = (event: FocusEvent) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement)) return;
      if (input.type !== 'text' && input.type !== 'number') return;
      if (input.readOnly || !input.value.trim() || !MEASUREMENT.test(input.value)) return;
      input.select();
      // The mouseup that ends the focusing click would put the caret back.
      const keep = (up: MouseEvent) => up.preventDefault();
      input.addEventListener('mouseup', keep, { once: true });
      window.setTimeout(() => input.removeEventListener('mouseup', keep), 500);
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);
  // Figma-style eye and lock on single items in the Layers tree. Kept for the
  // open plan only, like the layer toggles above.
  const [hiddenObjectIds, setHiddenObjectIds] = useState<Set<number>>(() => new Set());
  const [lockedObjectIds, setLockedObjectIds] = useState<Set<number>>(() => new Set());
  /** A click landed on something locked: say which and offer Unlock. */
  const [lockedNotice, setLockedNotice] = useState<{ id: number; layer: string; itemLocked: boolean } | null>(null);
  const lockedNoticeTimer = useRef<number | null>(null);
  /** Layers left off the printed sheet, by id. */
  const [unprintedLayers, setUnprintedLayers] = useState<Set<string>>(new Set());

  /** The layers that reach a sheet: visible, and not held back from print. */
  const printableLayers = useMemo(
    () => new Set([...visible].filter((id) => !unprintedLayers.has(id))),
    [visible, unprintedLayers],
  );
  /**
   * The plan sheet. `null` follows the interface theme (black canvas in dark
   * mode, as the agreed design has it); true or false is the user's choice,
   * from Settings or the Sheet button.
   */
  const [paperChoice, setPaperChoice] = useState<boolean | null>(null);
  const [appearance, setAppearance] = useState<SettingsAppPreferences['appearance']>(() => {
    const saved = localStorage.getItem('groundplan:appearance');
    return saved === 'dark' || saved === 'light' || saved === 'system' ? saved : 'system';
  });
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const darkMode = appearance === 'dark' || (appearance === 'system' && systemDark);
  const paper = paperChoice ?? !darkMode;
  // Overlays portaled to <body> (command palette) read the theme from here.
  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
  }, [darkMode]);
  const setPaper = useCallback((next: boolean | ((current: boolean) => boolean)) => {
    setPaperChoice((choice) => {
      const current = choice ?? !darkMode;
      return typeof next === 'function' ? next(current) : next;
    });
  }, [darkMode]);
  const [density, setDensity] = useState<SettingsAppPreferences['density']>(
    () => localStorage.getItem('groundplan:density') === 'compact' ? 'compact' : 'comfortable',
  );
  const [showTooltips, setShowTooltips] = useState(
    () => localStorage.getItem('groundplan:tooltips') !== 'false',
  );
  /**
   * The whole workspace, as one value.
   *
   * Every panel below is DERIVED from this. Nothing else in the component may
   * open or close one: the reducer in `workspace.ts` owns which mode is live,
   * which overlays survive it, and what Escape unwinds. That is what stops a
   * panel being left behind by a code path that forgot about it.
   */
  const [workspace, dispatchWorkspace] = useReducer(workspaceReducer, INITIAL_WORKSPACE);
  /**
   * The mode each open plan was last left in, by path.
   *
   * Switching between two plans should not reset your working context, but a
   * mode is a fact about a PLAN, not about the app. Persisting one globally —
   * "restore whatever I quit in" — leaks a mode from one show file onto a
   * different one opened tomorrow, which is the same class of bug as landing
   * everything in Place. Memory is per plan, and per session.
   */
  const modeByPlan = useRef(new Map<string, WorkspaceMode>());
  const panels = useMemo(() => panelsFor(workspace), [workspace]);
  const {
    railOpen,
    inspectorOpen,
    toolDockOpen,
    createDialogOpen,
    refineRoomOpen,
    seatingOpen,
    calculatorOpen,
    wallEditLive,
  } = panels;
  const planRailSource = panels.railSource as PlanRailSource;
  const roomWorkspaceFocus = workspace.roomFocus;
  const wallsEditArmed = workspace.overlays.includes('wall-edit');

  const enterMode = useCallback((mode: WorkspaceMode) => dispatchWorkspace({ type: 'enter', mode }), []);
  const openOverlay = useCallback((overlay: Overlay) => dispatchWorkspace({ type: 'open-overlay', overlay }), []);
  const closeOverlay = useCallback((overlay: Overlay) => dispatchWorkspace({ type: 'close-overlay', overlay }), []);
  const setRoomWorkspaceFocus = useCallback(
    (focus: 'walls' | 'room') => dispatchWorkspace({ type: 'room-focus', focus }),
    [],
  );
  /**
   * One width for every Plan dock panel.
   *
   * Browse, Place, Inspect and Setup used to be 216px, 216px, 252px and
   * 320-400px respectively — four widths for four panels that are never on
   * screen together, so switching mode resized the drawing. The user sets this
   * once by dragging the dock edge and every panel honours it.
   */
  const [dockWidth, setDockWidth] = useState(() => {
    const saved = Number(localStorage.getItem('groundplan:dock-width'));
    return Number.isFinite(saved) && saved >= DOCK_MIN_WIDTH && saved <= DOCK_MAX_WIDTH ? saved : 340;
  });
  const dockResizeRef = useRef<HTMLButtonElement | null>(null);
  const [toolDockCompact, setToolDockCompact] = useState(
    () => localStorage.getItem('groundplan:tool-dock-compact') === 'true',
  );
  const [toolDockSide, setToolDockSide] = useState<PlanToolDockSide>(() => {
    const saved = localStorage.getItem('groundplan:tool-dock-side');
    return saved === 'right' || saved === 'floating' ? saved : 'left';
  });
  const [toolDockPosition, setToolDockPosition] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('groundplan:tool-dock-position') ?? 'null') as unknown;
      if (
        saved &&
        typeof saved === 'object' &&
        'x' in saved &&
        'y' in saved &&
        typeof saved.x === 'number' &&
        typeof saved.y === 'number'
      ) {
        return { x: Math.max(0, saved.x), y: Math.max(0, saved.y) };
      }
    } catch {
      // A malformed preference should never keep the editor from opening.
    }
    return { x: 12, y: 12 };
  });
  const [toolDockOrder, setToolDockOrder] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('groundplan:tool-dock-order') ?? '[]') as unknown;
      return Array.isArray(saved)
        ? saved
            .filter((id): id is string => typeof id === 'string')
            .map((id) => id === 'text' ? 'add-text' : id)
        : [];
    } catch {
      return [];
    }
  });
  const [toolDockHidden, setToolDockHidden] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('groundplan:tool-dock-hidden') ?? '[]') as unknown;
      // Add Text is a promoted core tool. A legacy hidden `text` preference
      // must not make the newly requested control disappear on first launch.
      return Array.isArray(saved)
        ? saved.filter((id): id is string => typeof id === 'string' && id !== 'text')
        : [];
    } catch {
      return [];
    }
  });
  const [fitToken, setFitToken] = useState(0);
  /** Zoom in / out from a command (deck buttons); n bumps on each press. */
  const [zoomRequest, setZoomRequest] = useState({ factor: 1, n: 0 });
  /**
   * Take the user to items: every view frames `ids` (the plan centres on
   * x, y with `span` across) each time `n` changes. See jumpToItems.
   */
  const [focusRequest, setFocusRequest] = useState<{
    x: number;
    y: number;
    span: number;
    n: number;
    ids: number[];
    ringSpan?: number;
  }>({ x: 0, y: 0, span: 0, n: 0, ids: [] });
  /**
   * How far this window's plan view is turned, in degrees clockwise on screen.
   * The plan itself never turns (view-rotation.ts), so this is not saved with
   * the document and never reaches print or export.
   */
  const [viewRotation, setViewRotation] = useState(0);
  /** Labels keep their north-up angle when the view turns (a preference). */
  const [levelLabels, setLevelLabels] = useState(() => {
    try {
      return window.localStorage.getItem('groundplan.levelLabels') === '1';
    } catch {
      return false;
    }
  });
  const toggleLevelLabels = useCallback(() => {
    setLevelLabels((on) => {
      const next = !on;
      try {
        window.localStorage.setItem('groundplan.levelLabels', next ? '1' : '0');
      } catch {
        // Private storage off: the choice lasts this session.
      }
      return next;
    });
  }, []);
  const viewRotationRef = useRef(0);
  viewRotationRef.current = viewRotation;
  const turnView = useCallback(
    (to: number, how: 'by' | 'to' = 'to') => {
      const next = normalizeDegrees(how === 'by' ? viewRotationRef.current + to : to);
      viewRotationRef.current = next;
      setViewRotation(next);
      return next;
    },
    [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveConflict, setSaveConflict] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  /** An open right-click menu, and what it was opened on. */
  const [contextMenu, setContextMenu] = useState<
    | {
        kind: 'plan';
        at: { x: number; y: number };
        nodeId: number | null;
        /** Where on the plan, for Paste here. */
        plan: { x: number; y: number };
        /** Everything selectable under the pointer, nearest first. */
        stack: Array<{ id: number; name: string }>;
      }
    | { kind: 'layer'; at: { x: number; y: number }; layerId: string }
    | null
  >(null);
  const [selectionScope, setSelectionScope] = useState<SelectionScope | null>(null);
  /** The details panel describes one object; with a group, that is the first. */
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const [selection, setSelection] = useState<Selection | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [labelDraft, setLabelDraft] = useState('');
  const [textEditingId, setTextEditingId] = useState<number | null>(null);
  const [textEditingOriginal, setTextEditingOriginal] = useState<string | null>(null);
  const commitTextEditingRef = useRef<(close?: boolean) => Promise<boolean>>(async () => true);
  const [textStyleDraft, setTextStyleDraft] = useState({
    family: 'Arial',
    size: 9,
    bold: false,
    italic: false,
    underline: false,
    strikeOut: false,
    angleDegrees: 0,
  });
  const [textSizeDraft, setTextSizeDraft] = useState('9');
  const [textRotationDraft, setTextRotationDraft] = useState('0');
  const [sizeDraft, setSizeDraft] = useState({ width: '', height: '' });
  const [positionDraft, setPositionDraft] = useState({ x: '', y: '' });
  const [angleAbsoluteDraft, setAngleAbsoluteDraft] = useState('');
  /** Illustrator-style constrain width/height proportions. */
  const [sizeAspectLocked, setSizeAspectLocked] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [planBackground, setPlanBackground] = useState<PlanBackground | null>(null);
  const [objectSnap, setObjectSnap] = useState(true);
  const [autoFitOnOpen, setAutoFitOnOpen] = useState(true);
  const [wheelPrimary, setWheelPrimary] = useState<'pan' | 'zoom'>('pan');
  const [wheelInvertZoom, setWheelInvertZoom] = useState(false);
  /** Settings → Default colours → Measurements, for the live Measure readout. */
  const [measureColor, setMeasureColor] = useState<string | undefined>(undefined);
  const [openPropertiesOnSelect, setOpenPropertiesOnSelect] = useState(true);
  const [showStackPeek, setShowStackPeek] = useState(true);
  const [showSightlineMarkers, setShowSightlineMarkers] = useState(false);
  const [nudgeStep, setNudgeStep] = useState(UNITS_PER_INCH);
  const [fineNudgeStep, setFineNudgeStep] = useState(1);
  const [bulkDeleteWarning, setBulkDeleteWarning] = useState(25);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const closeChangelog = useCallback(() => setChangelogOpen(false), []);
  const [appVersion, setAppVersion] = useState('');
  useEffect(() => {
    void api.appVersion?.().then(setAppVersion).catch(() => undefined);
  }, []);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideTab, setGuideTab] = useState<GuideTab>('quick');
  const [guideSeen, setGuideSeen] = useState(() => {
    try {
      return localStorage.getItem(GUIDE_SEEN_KEY) === '1';
    } catch {
      return true;
    }
  });
  const [hoverTip, setHoverTip] = useState<{
    text: string;
    left: number;
    top: number;
    placement: 'below' | 'above';
  } | null>(null);
  const tipSourceRef = useRef<HTMLElement | null>(null);

  const clearHoverTip = useCallback(() => {
    const source = tipSourceRef.current;
    if (source) {
      const native = source.getAttribute('data-native-title');
      if (native != null) {
        source.setAttribute('title', native);
        source.removeAttribute('data-native-title');
      }
      tipSourceRef.current = null;
    }
    setHoverTip(null);
  }, []);

  /**
   * Tips only for icon-only / unlabeled controls. Buttons that already show a
   * word caption (New, Open, Setup, Bring to front…) skip the hover card.
   */
  const controlNeedsHoverTip = useCallback((control: HTMLElement): boolean => {
    if (control.dataset.tooltipForce === 'true') return true;
    if (control.hasAttribute('data-no-tooltip') || control.closest('[data-no-tooltip]')) return false;

    const isWordy = (value: string) => {
      const t = value.replace(/\s+/g, ' ').trim();
      if (!t) return false;
      // Single formatting glyphs (B / I / U) still need a tip.
      if (/^[BIU]$/i.test(t)) return false;
      // Real captions: New, Open, Inspector, Show all, Face 0°, …
      return /[A-Za-z]{2,}/.test(t);
    };

    for (const child of Array.from(control.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (child.matches('svg, img, [aria-hidden="true"], .num, .badge, .dot, .plan-tab-dirty')) continue;
      if (isWordy(child.textContent ?? '')) return false;
    }

    const directText = Array.from(control.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(' ');
    if (isWordy(directText)) return false;

    return true;
  }, []);

  const showHoverTipFor = useCallback((target: EventTarget | null) => {
    if (!showTooltips) {
      clearHoverTip();
      return;
    }
    const el = target instanceof Element ? target : null;
    if (!el) {
      clearHoverTip();
      return;
    }
    const control = el.closest(
      'button, [role="button"], [role="tab"], [role="menuitem"], [role="switch"], a.btn, .icon-btn, .text-action, [data-tooltip]',
    ) as HTMLElement | null;
    if (!control || !controlNeedsHoverTip(control)) {
      clearHoverTip();
      return;
    }

    const text =
      control.getAttribute('data-tooltip')?.trim() ||
      control.getAttribute('title')?.trim() ||
      control.getAttribute('aria-label')?.trim() ||
      control.getAttribute('data-native-title')?.trim() ||
      '';
    if (!text) {
      clearHoverTip();
      return;
    }

    if (tipSourceRef.current && tipSourceRef.current !== control) {
      const prev = tipSourceRef.current;
      const native = prev.getAttribute('data-native-title');
      if (native != null) {
        prev.setAttribute('title', native);
        prev.removeAttribute('data-native-title');
      }
    }
    tipSourceRef.current = control;
    // Suppress the slow native title tooltip while ours is visible.
    if (control.hasAttribute('title') && !control.hasAttribute('data-native-title')) {
      control.setAttribute('data-native-title', control.getAttribute('title') ?? '');
      control.removeAttribute('title');
    }

    const bounds = control.getBoundingClientRect();
    const left = Math.max(12, Math.min(window.innerWidth - 12, bounds.left + bounds.width / 2));
    const below = bounds.bottom + 10;
    const placement: 'below' | 'above' =
      below + 44 > window.innerHeight - 8 && bounds.top > 56 ? 'above' : 'below';
    const top =
      placement === 'below'
        ? Math.min(window.innerHeight - 12, below)
        : Math.max(12, bounds.top - 10);
    setHoverTip({ text, left, top, placement });
  }, [showTooltips, clearHoverTip, controlNeedsHoverTip]);

  const handleAppPointerOver = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => showHoverTipFor(event.target),
    [showHoverTipFor],
  );

  const handleAppPointerOut = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const from = event.target instanceof Element
        ? event.target.closest('button, [role="button"], [role="tab"], [role="menuitem"], [role="switch"], a.btn, .icon-btn, .text-action, [data-tooltip]')
        : null;
      const to = event.relatedTarget instanceof Element
        ? event.relatedTarget.closest('button, [role="button"], [role="tab"], [role="menuitem"], [role="switch"], a.btn, .icon-btn, .text-action, [data-tooltip]')
        : null;
      if (from === to) return;
      if (to) showHoverTipFor(to);
      else clearHoverTip();
    },
    [showHoverTipFor, clearHoverTip],
  );

  const handleAppFocus = useCallback(
    (event: ReactFocusEvent<HTMLElement>) => showHoverTipFor(event.target),
    [showHoverTipFor],
  );

  const handleAppBlur = useCallback(
    (event: ReactFocusEvent<HTMLElement>) => {
      const next = event.relatedTarget instanceof Element
        ? event.relatedTarget.closest('button, [role="button"], [role="tab"], [role="menuitem"], [role="switch"], a.btn, .icon-btn, .text-action, [data-tooltip]')
        : null;
      if (next) showHoverTipFor(next);
      else clearHoverTip();
    },
    [showHoverTipFor, clearHoverTip],
  );
  const [shapeWizardOpen, setShapeWizardOpen] = useState(false);
  const [shapeWizardSeed, setShapeWizardSeed] = useState<import('./ShapeEditorWizard.js').ShapeWizardSeed | null>(
    null,
  );
  const [buildStageOpen, setBuildStageOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  /** Last structured action ID — shown in the status bar for agents and power users. */
  const [lastCommandId, setLastCommandId] = useState<CommandId | null>(null);
  // The full kit shape, not a subset: the recommendation reads seatingKinds,
  // hasStage and extentFt, and a locally-narrowed type would silently drop them.
  const [layoutKits, setLayoutKits] = useState<ShowKitInfo[]>([]);

  /**
   * The current brief, readable from callbacks defined before the state is.
   *
   * Room creation happens well above the brief state in this file and needs to
   * know what the show asked for; a ref keeps that one read out of a dependency
   * array that already has fourteen entries.
   */
  const showBriefRef = useRef<ShowBrief | null>(null);
  const [kitsBusy, setKitsBusy] = useState(false);
  const [newItemEditor, setNewItemEditor] = useState<EditableInventoryItem | null>(null);
  const [newItemProvisional, setNewItemProvisional] = useState(false);
  const [createMenuPos, setCreateMenuPos] = useState<{ top: number; left: number } | null>(null);
  const createMenuRef = useRef<HTMLDivElement | null>(null);
  const createMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  /* The ribbon's overflow. Open a folder, flip the theme, settings, shortcuts:
     four controls that a user touches once a session but that sat in the strip
     permanently, and were the first things pushed off the right edge on a
     narrow window. All four are also on ⌘K and the application menu. */
  /**
   * The View and More menus on the top bar. Both are the same styled menu as
   * the right-click one, so every menu in the app reads and behaves alike.
   */
  const [toolbarMenu, setToolbarMenu] = useState<{
    kind: 'view' | 'more' | 'help';
    at: { x: number; y: number };
    anchor: HTMLElement;
  } | null>(null);
  const moreMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const helpMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const viewMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  /** Two-point site-plan calibrate: collect plan points, then scale underlay. */
  const [bgCalibratePoints, setBgCalibratePoints] = useState<Array<{ x: number; y: number }> | null>(
    null,
  );
  /** The real length typed for the two clicked points. */
  const [bgCalibrateLength, setBgCalibrateLength] = useState('');
  /**
   * Set while a new plan's trace image is being scaled: when scaling ends
   * (applied or skipped) the image locks and the room outline takes over.
   */
  const [traceSetup, setTraceSetup] = useState(false);
  const traceSetupRef = useRef(false);
  traceSetupRef.current = traceSetup;
  const [allocationSummary, setAllocationSummary] = useState<{
    short: number;
    ok: number;
    untracked: number;
  } | null>(null);
  /** Per-item need vs stock for the live pull sheet in the Assets panel. */
  const [allocationLines, setAllocationLines] = useState<
    Map<string, { owned: number | null; shortfall: number; state: string }>
  >(new Map());
  const [roomSizeText, setRoomSizeText] = useState<string | null>(null);
  const [roomCeilingHeight, setRoomCeilingHeight] = useState<number>(0);
  const [elevationDraft, setElevationDraft] = useState('');
  const [elevationKey, setElevationKey] = useState<string | null>(null);
  const [sightlineMarkers, setSightlineMarkers] = useState<
    Array<{ x: number; y: number; verdict: string }>
  >([]);
  const [setupCompleted, setSetupCompleted] = useState({
    stage: false,
    insert: false,
    repeat: false,
    seating: false,
    print: false,
  });
  const [dimLengthDraft, setDimLengthDraft] = useState('');
  const [dimAngleDraft, setDimAngleDraft] = useState('');
  const [dimScaleDraft, setDimScaleDraft] = useState('');
  const [armedInventoryId, setArmedInventoryId] = useState<string | null>(null);
  const [recentInventory, setRecentInventory] = useState<Array<{ id: string; name: string }>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('groundplan:recent-inventory') ?? '[]');
      return Array.isArray(saved)
        ? saved
            .filter(
              (row): row is { id: string; name: string } =>
                !!row && typeof row.id === 'string' && typeof row.name === 'string',
            )
            .slice(0, 8)
        : [];
    } catch {
      return [];
    }
  });
  const [rotationDraft, setRotationDraft] = useState('15');
  const [facingDraft, setFacingDraft] = useState('15');
  const [arrayColsDraft, setArrayColsDraft] = useState('7');
  const [arrayRowsDraft, setArrayRowsDraft] = useState('1');
  const [arrayGapXDraft, setArrayGapXDraft] = useState('');
  const [arrayGapYDraft, setArrayGapYDraft] = useState('');
  const [arrayDirection, setArrayDirection] = useState<'right' | 'left' | 'down' | 'up'>('right');
  const [tableSeatsDraft, setTableSeatsDraft] = useState('10');
  const [tableChairGapDraft, setTableChairGapDraft] = useState("1' 1\"");
  const [tableSpacingDraft, setTableSpacingDraft] = useState("10'");
  const [tableNumberStartDraft, setTableNumberStartDraft] = useState('1');
  const [tableNumberPrefixDraft, setTableNumberPrefixDraft] = useState('');
  const [tableNumberSuffixDraft, setTableNumberSuffixDraft] = useState('');
  const [tableNumberPadDraft, setTableNumberPadDraft] = useState('2');
  const [tableNumberOrder, setTableNumberOrder] = useState<
    'left-right' | 'top-bottom' | 'right-left' | 'bottom-top'
  >('left-right');
  const [wallSetbackDraft, setWallSetbackDraft] = useState("2'");
  const [wallSetbackMode, setWallSetbackMode] = useState<'each' | 'group'>('each');
  const [wallSetbackFace, setWallSetbackFace] = useState(true);
  const [stackCandidates, setStackCandidates] = useState<
    Array<{ id: number; name: string; elevation?: number }>
  >([]);
  /** Next place/insert stacks onto this parent (elevation + move-together). */
  const [placeOnParentId, setPlaceOnParentId] = useState<number | null>(null);
  const [placeOnParentName, setPlaceOnParentName] = useState<string | null>(null);
  const [stackSet, setStackSet] = useState<
    Array<{ id: number; name: string; elevation: number; kind: string }> | null
  >(null);
  const [colorDraft, setColorDraft] = useState('#242424');
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [view, setView] = useState<Workspace>('plan');
  /** Bumped by the New asset command (menu, palette, Stream Deck) to open the inventory's new-item form. */
  const [newAssetRequest, setNewAssetRequest] = useState(0);
  const clearNewAssetRequest = useCallback(() => setNewAssetRequest(0), []);
  const [equipmentSource, setEquipmentSource] = useState<EquipmentSource>('inventory');
  const [planView, setPlanView] = useState<PlanViewMode>('top');
  const [addCategory, setAddCategory] = useState('all');
  const [isolationFocusIds, setIsolationFocusIds] = useState<number[] | null>(null);
  const [stageRebuild, setStageRebuild] = useState<import('../../format/stage.js').StageBuild | null>(
    null,
  );
  /**
   * The "turn while placing" angle, in degrees. R / Shift+R and [ / ] change it
   * while a stamp is armed, and every further copy lands already turned, so a
   * row of angled pieces is click, click, click instead of place-then-rotate.
   */
  /**
   * How much chrome surrounds the plan. `hidden` (Tab) drops the side panels
   * and the tool rail; `present` (F) also drops the toolbar and status bar so a
   * client sees only the drawing. Esc or the same key brings everything back.
   */
  const [chrome, setChrome] = useState<'normal' | 'hidden' | 'present'>('normal');
  /** The right-hand Properties + Layers panel, shown beside the library. */
  const [rightPanel, setRightPanelState] = useState(() => localStorage.getItem('groundplan.rightPanel') !== '0');
  const setRightPanel = useCallback((next: boolean) => {
    setRightPanelState(next);
    try {
      localStorage.setItem('groundplan.rightPanel', next ? '1' : '0');
    } catch {
      /* only the remembered state is lost */
    }
  }, []);
  /** The layer that layer focus is working in, for the on-canvas chip. */
  const [focusLayerId, setFocusLayerId] = useState<string | null>(null);
  const [placeTurn, setPlaceTurn] = useState(0);
  const placeTurnRef = useRef(0);
  placeTurnRef.current = placeTurn;
  const [collisionPending, setCollisionPending] = useState<{
    overlaps: OverlapHit[];
    suggested?: { x: number; y: number };
    retry: (opts: { allowOverlap?: boolean; nudge?: boolean }) => Promise<void>;
  } | null>(null);
  /**
   * Which panels sit in which inspector column (panel-layout.ts). Saved
   * between launches; `setInspectorTab` brings a panel to the front of
   * whichever column holds it.
   */
  const [panelLayout, setPanelLayout] = useState<PanelLayout>(() => loadPanelLayout(window.localStorage));
  useEffect(() => {
    try {
      localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify(panelLayout));
    } catch {
      /* only the remembered layout is lost */
    }
  }, [panelLayout]);
  const setInspectorTab = useCallback((pane: InspectorTab) => {
    setPanelLayout((layout) => activatePane(layout, pane));
  }, []);
  const [draggingPane, setDraggingPane] = useState<PaneId | null>(null);
  const [paneDrop, setPaneDrop] = useState<PaneDropTarget | null>(null);
  const [paneMenu, setPaneMenu] = useState<{ pane: PaneId; at: { x: number; y: number }; anchor?: HTMLElement } | null>(null);
  /** The element each panel's content is drawn into, inside its column. */
  const [paneSlots, setPaneSlots] = useState<Partial<Record<PaneId, HTMLElement>>>({});
  const paneSlotRefs = useMemo(() => {
    const refs = {} as Record<PaneId, (el: HTMLElement | null) => void>;
    for (const pane of PANE_IDS) {
      refs[pane] = (el) =>
        setPaneSlots((slots) => (slots[pane] === (el ?? undefined) ? slots : { ...slots, [pane]: el ?? undefined }));
    }
    return refs;
  }, []);
  const attachedLayersAt = attachedLayersGroup(panelLayout);
  const paneShown = (pane: PaneId): boolean =>
    isPaneShowing(panelLayout, pane) || (pane === 'layers' && !!attachedLayersAt && !panelLayout.attachedLayersFolded);
  const [wallEdit, setWallEdit] = useState<import('./wall-edit.js').WallEditSession | null>(null);
  const [wallPickIndex, setWallPickIndex] = useState<number | null>(null);
  const [wallEditGesture, setWallEditGesture] = useState<'push' | 'curve' | 'length'>('push');
  const [layerQuery, setLayerQuery] = useState('');
  const [openLayerGroups, setOpenLayerGroups] = useState<Set<LayerGroupId>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('groundplan:open-layer-groups') ?? '[]');
      const valid = Array.isArray(saved)
        ? saved.filter((id): id is LayerGroupId => LAYER_GROUPS.some((group) => group.id === id))
        : [];
      return new Set(valid.length ? valid : ['structure']);
    } catch {
      return new Set<LayerGroupId>(['structure']);
    }
  });
  const [openItemLayers, setOpenItemLayers] = useState<Set<string>>(new Set());
  const [layerItemLimits, setLayerItemLimits] = useState<Record<string, number>>({});
  const [showEmptyLayers, setShowEmptyLayers] = useState(false);
  const [inventory, setInventory] = useState<InventoryState | null>(null);
  /** Full inventory for Insert/ObjectPalette matching — never filtered by palette search. */
  const [catalogInventory, setCatalogInventory] = useState<InventoryState | null>(null);
  const [libQuery, setLibQuery] = useState('');
  const [invQuery, setInvQuery] = useState('');
  /**
   * What the pointer will do with its next click. One value, and only one.
   *
   * This is the whole of the tool state: gear, inventory, labels and seating
   * waiting to be stamped; measure, dimension and the draw tools waiting for
   * their two clicks; the held start point; the Hand tool; the temporary
   * readout. Eleven `useState` cells plus two refs used to live here, and
   * `PlanCanvas` kept two more of its own. See `tool/machine.ts` for why that
   * shape kept producing bugs and what replaced it.
   */
  const { state: tool, ref: toolRef, dispatch: dispatchTool } = useTool({
    open: !!doc,
    editable: !!doc?.editable,
  });
  const pointerMode = useMemo(() => pointerSpec(tool), [tool]);
  const toolBannerState = useMemo(() => toolBanner(tool), [tool]);
  /**
   * A single text label or dimension. Arrays and wall setbacks mean nothing
   * for these, so the floating Array bar and Keep off the wall stay hidden.
   */
  const selectionIsMarkup =
    selectedIds.length === 1 && !!selection && (selection.cls === 'RVLabel' || selection.cls === 'RVDimensionLine');
  /**
   * The panel's status card speaks for stamps, the hand and edit points. A
   * drawing span or path already has its step over the plan and its keys in
   * the options bar, so here the card keeps showing the selection instead of
   * repeating the prompt a third time.
   */
  const inspectorShowsTool = tool.tool.kind !== 'select' && tool.tool.kind !== 'span' && tool.tool.kind !== 'path';
  const armedGearDescription =
    tool.tool.kind === 'stamp' && tool.tool.stamp.what === 'gear' ? tool.tool.stamp.description : null;
  const [annotationDraft, setAnnotationDraft] = useState('');
  const [annotationColor, setAnnotationColor] = useState('#242424');
  const annotationInputRef = useRef<HTMLTextAreaElement | null>(null);
  const inspectorRef = useRef<HTMLElement | null>(null);
  useCollapsibleGroups(inspectorRef);
  /** Snap step in logical units; 0 is off. Object alignment always applies. */
  const [snapStep, setSnapStep] = useState(UNITS_PER_INCH);
  /** Last non-zero snap, so the magnet toggle can restore Off ↔ step. */
  const lastSnapStepRef = useRef(FOOT);
  const [printOpen, setPrintOpen] = useState(false);
  const [printBusy, setPrintBusy] = useState(false);
  const [printScale, setPrintScale] = useState('1/8');
  const [printPaper, setPrintPaper] = useState('Tabloid');
  const [printLandscape, setPrintLandscape] = useState(true);
  const [printSubtitle, setPrintSubtitle] = useState('');
  /**
   * Who drew the sheet, and which revision it is.
   *
   * Both belong on a drawing that gets issued: without a revision there is no
   * way to say "we are working to Rev C" in a production meeting, and without
   * a name there is nobody to ask about it. They persist because "drawn by" is
   * effectively constant for one operator and a revision carries between
   * reissues of the same plan.
   */
  const [printDrawnBy, setPrintDrawnBy] = useState('');
  const [printRevision, setPrintRevision] = useState('');
  const [dxfIncludeSchedule, setDxfIncludeSchedule] = useState(true);
  const [dxfVisibleOnly, setDxfVisibleOnly] = useState(true);
  const [libDept, setLibDept] = useState<string | null>(null);
  const [libCategory, setLibCategory] = useState<string | null>(null);
  const [libGrouping, setLibGrouping] = useState<'category' | 'department'>('category');
  const [paletteQuery, setPaletteQuery] = useState('');
  const [inventoryUndoNotice, setInventoryUndoNotice] = useState<string | null>(null);
  /**
   * Bumped after any inventory change.
   *
   * Mutation handlers answer with the whole inventory, unfiltered, so applying
   * their reply directly threw away whatever search or category the user was
   * working in. Re-running the query instead keeps the view where they left it.
   */
  const [inventoryVersion, setInventoryVersion] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** The Settings section to open on next; cleared when Settings closes. */
  const [settingsSection, setSettingsSection] = useState<SettingsPageId | undefined>(undefined);
  /**
   * Bumped when settings are closed, so the defaults below are re-read.
   *
   * Without this a preference changed mid-session would not apply until the
   * next launch, which reads as the setting having done nothing.
   */
  const [settingsVersion, setSettingsVersion] = useState(0);
  const inventoryChanged = useCallback(() => {
    setInventoryUndoNotice(null);
    setInventoryVersion((v) => v + 1);
  }, []);
  const [gear, setGear] = useState<{
    path?: string;
    dirty: boolean;
    notice?: string;
    lists: GearList[];
    totals: GearTotals[];
  } | null>(null);
  const [gearIndex, setGearIndex] = useState(0);
  const [gearQuery, setGearQuery] = useState('');
  const statusTimer = useRef<number | null>(null);
  const errorTimer = useRef<number | null>(null);
  const textEditDirty =
    textEditingId != null &&
    labelDraft !==
      (doc?.scene.primitives.find(
        (primitive) => primitive.type === 'text' && primitive.nodeId === textEditingId,
      )?.text ?? '');

  useEffect(() => {
    // Remember where this plan was left, but only if it is somewhere worth
    // coming back to. `browse` is how you go and find a DIFFERENT file, so it
    // is the last mode almost every plan is technically in when you leave it —
    // recording it would mean every plan reopened into the file browser. The
    // exclusive room workspace is excluded for the same kind of reason: it is a
    // task you finish, not a place you sit.
    if (!doc?.path) return;
    if (workspace.mode === 'browse' || workspace.mode === 'room-layout') return;
    modeByPlan.current.set(doc.path, workspace.mode);
  }, [doc?.path, workspace.mode]);

  // Item-level hide and lock belong to one plan; a different file starts clean.
  useEffect(() => {
    setHiddenObjectIds((current) => (current.size ? new Set() : current));
    setLockedObjectIds((current) => (current.size ? new Set() : current));
  }, [doc?.path]);

  /**
   * Say what the workspace is now, from one place, in one wording — to screen
   * readers only.
   *
   * A mode change is the most visible event in the app: the strip highlights
   * the button and a whole panel opens or closes. Announcing it AGAIN as a
   * toast over the drawing made the mode the third thing on screen saying the
   * same word, and put it where the user is trying to look. Sighted users get
   * the answer from the chrome; assistive tech still needs it said, so it is
   * said in a live region instead of a toast.
   *
   * Toasts stay for things with no other evidence — "Corner added on wall 1",
   * "Wall edit off".
   */
  const [modeAnnouncement, setModeAnnouncement] = useState('');
  useEffect(() => {
    if (view !== 'plan' || !doc) return;
    setModeAnnouncement(workspaceStatus(workspace));
    // Fires on a real transition, not on every render that touches the doc.
  }, [workspace.mode, workspace.overlays]);

  /**
   * Leave the exclusive room workspace.
   *
   * This used to be three functions: one stashed `railOpen`/`inspectorOpen`
   * into a ref on the way in, one put them back on the way out, and any exit
   * path that forgot the second leaked the stash. The reducer carries the
   * return target as state, so leaving is one dispatch and cannot leak.
   */
  const closeRoomWorkspace = useCallback(() => {
    setWallPickIndex(null);
    dispatchWorkspace({ type: 'escape' });
  }, []);

  useEffect(() => {
    if (!createMenuOpen) {
      setCreateMenuPos(null);
      return;
    }
    const place = () => {
      const button = createMenuButtonRef.current;
      if (!button) return;
      const rect = button.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) return;
      setCreateMenuPos({
        top: Math.round(rect.bottom + 6),
        left: Math.max(8, Math.round(rect.left)),
      });
    };
    place();
    const onPointerDown = (event: PointerEvent) => {
      const root = createMenuRef.current;
      const button = createMenuButtonRef.current;
      const target = event.target as Node;
      if (root?.contains(target) || button?.contains(target)) return;
      setCreateMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCreateMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', place);
    };
  }, [createMenuOpen]);

  useEffect(() => {
    localStorage.setItem('groundplan:appearance', appearance);
  }, [appearance]);

  useEffect(() => {
    localStorage.setItem('groundplan:density', density);
  }, [density]);

  // Interface size: page zoom chosen from the display (Auto) or a fixed size.
  const [uiScale, setUiScale] = useState<SettingsAppPreferences['uiScale']>(() => {
    const stored = localStorage.getItem('groundplan:ui-scale');
    const n = Number(stored);
    return stored && stored !== 'auto' && [90, 100, 110, 125, 140].includes(n) ? (n as SettingsAppPreferences['uiScale']) : 'auto';
  });
  const [uiZoom, setUiZoom] = useState<{ zoom: number; auto: number }>({ zoom: 1, auto: 1 });
  useEffect(() => {
    localStorage.setItem('groundplan:ui-scale', String(uiScale));
    api
      .setUiScale?.(uiScale)
      .then((reply) => reply && setUiZoom({ zoom: reply.zoom, auto: reply.auto }))
      .catch(() => undefined);
  }, [uiScale]);

  useEffect(() => {
    localStorage.setItem('groundplan:tooltips', String(showTooltips));
    if (!showTooltips) clearHoverTip();
  }, [showTooltips, clearHoverTip]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemDark(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);


  useEffect(() => {
    localStorage.setItem('groundplan:recent-inventory', JSON.stringify(recentInventory));
  }, [recentInventory]);

  useEffect(() => {
    localStorage.setItem('groundplan:dock-width', String(Math.round(dockWidth)));
  }, [dockWidth]);

  useEffect(() => {
    localStorage.setItem('groundplan:tool-dock-compact', String(toolDockCompact));
  }, [toolDockCompact]);

  useEffect(() => {
    localStorage.setItem('groundplan:tool-dock-side', toolDockSide);
  }, [toolDockSide]);

  useEffect(() => {
    localStorage.setItem('groundplan:tool-dock-position', JSON.stringify(toolDockPosition));
  }, [toolDockPosition]);

  useEffect(() => {
    localStorage.setItem('groundplan:tool-dock-order', JSON.stringify(toolDockOrder));
  }, [toolDockOrder]);

  useEffect(() => {
    localStorage.setItem('groundplan:tool-dock-hidden', JSON.stringify(toolDockHidden));
  }, [toolDockHidden]);

  // A column scrolls back to the top when its front panel changes, or when
  // another plan or workspace is shown; the other columns keep their place.
  const paneFrontsRef = useRef<string[]>([]);
  useEffect(() => {
    const fronts = allGroups(panelLayout).map((group) => group.active);
    const columns = inspectorRef.current?.querySelectorAll<HTMLElement>('.dock-group-body');
    columns?.forEach((column, i) => {
      if (paneFrontsRef.current[i] !== fronts[i]) column.scrollTo({ top: 0 });
    });
    paneFrontsRef.current = fronts;
  }, [panelLayout]);
  useEffect(() => {
    inspectorRef.current?.scrollTo({ top: 0 });
    inspectorRef.current
      ?.querySelectorAll<HTMLElement>('.dock-group-body')
      .forEach((column) => column.scrollTo({ top: 0 }));
  }, [doc?.path, view]);

  useEffect(() => {
    localStorage.setItem('groundplan:open-layer-groups', JSON.stringify([...openLayerGroups]));
  }, [openLayerGroups]);

  useEffect(() => {
    const active =
      view === 'gear' && gear
        ? { path: gear.path, name: gear.lists[gearIndex]?.title ?? 'Gear list', dirty: gear.dirty }
        : view === 'plan' && doc
        ? { path: doc.path, name: planTitle(doc.name), dirty: doc.dirty || textEditDirty }
          : view === 'inventory'
            ? { name: 'Gear inventory', dirty: false }
            : { name: 'VenueDraft', dirty: false };
    document.title = active.name === 'VenueDraft' ? active.name : `${active.name} — VenueDraft`;
    void api.setDocumentState(active);
  }, [doc, gear, gearIndex, textEditDirty, view]);

  // A tab is a live navigation target, while the active document remains the
  // single byte-safe editing session owned by the main process. Every edit
  // refreshes its tab badge so unsaved state is never hidden by switching.
  // Inactive tabs cannot be dirty: open/new already saved or discarded the
  // previous session before adopt, so clear their badges instead of freezing them.
  useEffect(() => {
    if (!doc) return;
    setActivePlanPath(doc.path);
    setPlanTabs((current) => {
      const next: PlanTab = {
        path: doc.path,
        name: doc.name,
        dirty: doc.dirty || textEditDirty,
        editable: doc.editable,
      };
      const found = current.findIndex((tab) => tab.path === doc.path);
      const withActive =
        found === -1
          ? [...current, next]
          : current.map((tab, index) => (index === found ? next : tab));
      return withActive.map((tab) =>
        tab.path === doc.path ? tab : tab.dirty ? { ...tab, dirty: false } : tab,
      );
    });
  }, [doc, textEditDirty]);

  // The internal clipboard belongs to the main process so it can cross plan
  // sessions. Re-read its status whenever a different tab becomes active;
  // renderer reloads and tab adoption must not make a valid paste look empty.
  useEffect(() => {
    let current = true;
    void api.planClipboardStatus()
      .then((reply) => {
        if (!current) return;
        if (reply.ok && reply.count && reply.sourceName) {
          setPlanClipboard({ count: reply.count, sourceName: reply.sourceName });
        } else {
          setPlanClipboard(null);
        }
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [doc?.path]);

  const refreshRecent = useCallback(() => {
    api.recentFiles().then(setRecent).catch(() => undefined);
  }, []);

  useEffect(refreshRecent, [refreshRecent]);

  const refreshPlanFolders = useCallback(() => {
    api
      .planFoldersList()
      .then((state) => {
        setPlanFolders(state);
        setSelectedPlanFolderId((selected) =>
          selected && !state.folders.some((folder) => folder.id === selected) ? null : selected,
        );
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(refreshPlanFolders, [refreshPlanFolders]);

  // Plugging in or ejecting a drive refreshes everything that lists files, so
  // a show on a USB stick appears (or greys out) without a relaunch. Coming
  // back to the window does the same, for drives mounted while it was hidden.
  const folderRef = useRef(folder);
  folderRef.current = folder;
  useEffect(() => {
    const refreshFileLists = () => {
      refreshRecent();
      refreshPlanFolders();
      const browsed = folderRef.current;
      if (browsed) {
        api
          .listDirectory(browsed)
          .then((list) => {
            setEntries(list);
            setFolderUnavailable(null);
          })
          .catch((err) => {
            setEntries([]);
            setFolderUnavailable(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err));
          });
      }
    };
    const stop = api.onVolumesChanged(refreshFileLists);
    window.addEventListener('focus', refreshFileLists);
    return () => {
      stop();
      window.removeEventListener('focus', refreshFileLists);
    };
  }, [refreshRecent, refreshPlanFolders]);

  const refreshRecoveries = useCallback(() => {
    api.recoveryList().then(setRecoveries).catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshRecoveries();
    return api.onRecoveryChanged(refreshRecoveries);
  }, [refreshRecoveries]);

  /**
   * The unsaved-changes prompt, in the window instead of a native sheet. Main
   * drives it over IPC and waits for one of three answers; see
   * `onConfirmDiscard` in the preload for why it moved.
   */
  const [discardPrompt, setDiscardPrompt] = useState<{ id: string; work: string } | null>(null);

  useEffect(() => api.onConfirmDiscard?.(setDiscardPrompt) ?? undefined, []);

  // Tell main the prompt is really on screen. Until this lands main is holding
  // a short ack timer; after it, main waits on the person indefinitely.
  useEffect(() => {
    if (discardPrompt) api.ackConfirmDiscard?.(discardPrompt.id);
  }, [discardPrompt]);

  const answerDiscard = useCallback((choice: 'cancel' | 'save' | 'discard') => {
    setDiscardPrompt((current) => {
      if (current) api.resolveConfirmDiscard?.(current.id, choice);
      return null;
    });
  }, []);

  /**
   * Make a document active.
   *
   * `landing` is how a caller that already knows says so. Every open path —
   * Recent, the Open dialog, a tab switch, a double-clicked file — leaves it
   * out and gets the derived answer; New Plan passes the mode its own flow
   * needs, because the dialog has just asked the user what they want.
   */
  const adopt = useCallback((result: Doc, landing?: WorkspaceMode) => {
    setDoc(result);
    setPlanBackground(null);
    setSaveConflict(null);
    setView('plan');
    setInspectorTab('layers');
    setSelectedIds([]);
    setSelection(null);
    setTextEditingId(null);
    setTextEditingOriginal(null);
    saveNewRoomOutlineRef.current = false;
    setAwaitingRoomOutline(false);
    setCustomRoomPrefs(null);
    setSetupCompleted({
      stage: false,
      insert: false,
      repeat: false,
      seating: false,
      print: false,
    });
    // One dispatch puts everything down. The old block cleared four armed cells
    // and the two measure/dimension pairs but never `drawTool`/`drawFrom`, so
    // opening a different plan left a draw tool in hand holding a half-consumed
    // start point against a document that no longer existed.
    dispatchTool({ type: 'reset' });
    setPrintOpen(false);
    closeOverlay('seating');
    closeOverlay('calculator');
    setBackgroundOpen(false);
    // A newly opened plan starts the right way up.
    turnView(0);
    if (autoFitOnOpen) setFitToken((t) => t + 1);

    // Where the plan lands. A tab you already had open keeps the mode you left
    // it in; anything else follows what the document actually is. This is the
    // single choke point every open path runs through — Recent, the Open
    // dialog, a tab switch, a double-clicked file in Finder, and New plan — so
    // the rule cannot be bypassed by adding another entry point later.
    dispatchWorkspace({
      type: 'enter',
      mode: resolveLanding({
        explicit: landing,
        remembered: modeByPlan.current.get(result.path),
        facts: {
          hasRoom: !!result.hasRoom,
          hasContent: (result.scene?.primitives ?? []).some((p) => isContentLayer(p.layer)),
        },
      }),
    });
  }, [autoFitOnOpen, dispatchTool]);

  const planIdentityFields = useMemo<PlanIdentityFields>(
    () => ({
      date: doc?.identity?.date ?? '',
      venue: doc?.identity?.venue ?? '',
      event: doc?.identity?.event ?? '',
      contact: doc?.identity?.contact ?? '',
    }),
    [doc?.identity?.date, doc?.identity?.venue, doc?.identity?.event, doc?.identity?.contact],
  );

  const loadGeneration = useRef(0);
  const nativeDialogGeneration = useRef(0);
  const NATIVE_DIALOG_BUSY_MS = 8_000;

  const load = useCallback(
    async (path: string): Promise<boolean> => {
      if (!(await commitTextEditingRef.current(false))) return false;
      const generation = ++loadGeneration.current;
      setBusy(true);
      setBusyMessage('Opening…');
      setError(null);
      // Never leave the window stuck on "Opening…": if the main process has
      // not answered in 30 s, give the UI back and say so. A late answer
      // still opens the plan.
      const releaseBusy = window.setTimeout(() => {
        if (generation !== loadGeneration.current) return;
        setBusy(false);
        setBusyMessage(null);
        setStatus('Still opening that plan. Keep working; it will appear when it is ready.');
        window.setTimeout(() => setStatus(null), 6000);
      }, 30_000);
      try {
        const result = await api.openPath(path);
        if (generation !== loadGeneration.current) return false;
        if (result && 'scene' in result) {
          adopt(result as Doc);
          refreshRecent();
          return true;
        } else if (result && 'reason' in (result as object)) {
          setError(String((result as { reason?: string }).reason ?? 'Could not open that plan.'));
        }
      } catch (err) {
        if (generation !== loadGeneration.current) return false;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        window.clearTimeout(releaseBusy);
        if (generation === loadGeneration.current) {
          setBusy(false);
          setBusyMessage(null);
        }
      }
      return false;
    },
    [refreshRecent, adopt],
  );

  const openFile = useCallback(async () => {
    if (!(await commitTextEditingRef.current(false))) return;
    const generation = ++nativeDialogGeneration.current;
    setBusy(true);
    setBusyMessage('Opening…');
    setError(null);
    const releaseBusy = window.setTimeout(() => {
      if (generation !== nativeDialogGeneration.current) return;
      setBusy(false);
      setBusyMessage(null);
      setStatus('File picker is still open. Choose a plan or cancel in the system dialog.');
      window.setTimeout(() => setStatus(null), 5000);
    }, NATIVE_DIALOG_BUSY_MS);
    try {
      const result = await api.openFileDialog();
      if (generation !== nativeDialogGeneration.current) return;
      if (result && 'scene' in result) {
        adopt(result as Doc);
        refreshRecent();
      } else if (result && 'reason' in (result as object)) {
        setError(String((result as { reason?: string }).reason ?? 'Could not open that plan.'));
      }
    } catch (err) {
      if (generation !== nativeDialogGeneration.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      window.clearTimeout(releaseBusy);
      if (generation === nativeDialogGeneration.current) {
        setBusy(false);
        setBusyMessage(null);
      }
    }
  }, [refreshRecent, adopt]);

  const openFolder = useCallback(async () => {
    const generation = ++nativeDialogGeneration.current;
    setBusy(true);
    setBusyMessage('Opening folder…');
    setError(null);
    const releaseBusy = window.setTimeout(() => {
      if (generation !== nativeDialogGeneration.current) return;
      setBusy(false);
      setBusyMessage(null);
      setStatus('Folder picker is still open. Choose a folder or cancel in the system dialog.');
      window.setTimeout(() => setStatus(null), 5000);
    }, NATIVE_DIALOG_BUSY_MS);
    try {
      const dir = await api.openFolderDialog();
      if (generation !== nativeDialogGeneration.current) return;
      if (!dir) return;
      setFolder(dir);
      setEntries(await api.listDirectory(dir));
      setFolderUnavailable(null);
      dispatchWorkspace({ type: 'browse-source', source: 'folder' });
      setView('plan');
      enterMode('place');
    } catch (err) {
      if (generation !== nativeDialogGeneration.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      window.clearTimeout(releaseBusy);
      if (generation === nativeDialogGeneration.current) {
        setBusy(false);
        setBusyMessage(null);
      }
    }
  }, []);

  const openNewPlanDialog = useCallback(async () => {
    if (!(await commitTextEditingRef.current(false))) return;
    setNewPlanOpen(true);
  }, []);

  const switchPlanTab = useCallback(
    async (path: string): Promise<boolean> => {
      setView('plan');
      if (doc?.path === path) return true;
      return load(path);
    },
    [doc?.path, load],
  );

  const closePlanTab = useCallback(
    async (path: string) => {
      const index = planTabs.findIndex((tab) => tab.path === path);
      if (index === -1) return;
      if (doc?.path !== path) {
        setPlanTabs((current) => current.filter((tab) => tab.path !== path));
        return;
      }

      const next = planTabs[index + 1] ?? planTabs[index - 1];
      if (next) {
        // Opening the neighbour runs the existing Save / Discard / Cancel
        // protection for an edited active tab. Only remove this tab after the
        // switch actually succeeds.
        if (await switchPlanTab(next.path)) {
          setPlanTabs((current) => current.filter((tab) => tab.path !== path));
        }
        return;
      }

      if (!(await commitTextEditingRef.current(false))) return;
      if (!(await api.closePlan())) return;
      setDoc(null);
      setActivePlanPath(null);
      setPlanTabs([]);
      setSelectedIds([]);
      setSelection(null);
      dispatchTool({ type: 'reset' });
    },
    [dispatchTool, doc?.path, planTabs, switchPlanTab],
  );

  const exportSvg = useCallback(async () => {
    if (!doc) return;
    const svg = toSvg(doc.scene, printableLayers, printScale, planBackground, { paper: printPaper, landscape: printLandscape });
    const saved = await api.exportSvg(doc.name.replace(/\.[^.]+$/, '') + '.svg', svg);
    if (saved) {
      setStatus(`Exported ${saved.split(/[\\/]/).pop()}`);
      window.setTimeout(() => setStatus(null), 2600);
    }
  }, [doc, planBackground, printScale, printableLayers, printPaper, printLandscape]);

  // Preferences seed the export and drawing defaults, and are re-read whenever
  // the settings window closes.
  useEffect(() => {
    let live = true;
    void api
      .settingsGet()
      .then((value) => {
        if (!live || !value) return;
        const s = value as {
          print: {
            scale: string;
            paper: string;
            landscape: boolean;
            subtitle: string;
            drawnBy?: string;
            revision?: string;
          };
          dxf: { includeSchedule: boolean; visibleLayersOnly: boolean };
          drawing: {
            snapStep: number;
            units: 'imperial' | 'metric';
            showGrid: boolean;
            bulkDeleteWarning: number;
            objectSnap?: boolean;
            paperSheet?: boolean;
            sheet?: 'match' | 'paper' | 'dark';
            autoFitOnOpen?: boolean;
            wheelPrimary?: 'pan' | 'zoom';
            wheelInvertZoom?: boolean;
            openPropertiesOnSelect?: boolean;
            showStackPeek?: boolean;
            showSightlineMarkers?: boolean;
            nudgeStep?: number;
            fineNudgeStep?: number;
          };
          colors?: { measurements?: string };
        };
        setMeasureColor(
          /^#[0-9a-f]{6}$/i.test(s.colors?.measurements ?? '') ? s.colors!.measurements : undefined,
        );
        setPrintScale(s.print.scale);
        setPrintPaper(s.print.paper);
        setPrintLandscape(s.print.landscape);
        setPrintSubtitle(s.print.subtitle);
        setPrintDrawnBy(s.print.drawnBy ?? '');
        setPrintRevision(s.print.revision ?? '');
        setDxfIncludeSchedule(s.dxf.includeSchedule);
        setDxfVisibleOnly(s.dxf.visibleLayersOnly);
        setSnapStep(s.drawing.snapStep);
        if (s.drawing.snapStep > 0) lastSnapStepRef.current = s.drawing.snapStep;
        setUnitSystem(s.drawing.units === 'metric' ? 'metric' : 'imperial');
        setShowGrid(s.drawing.showGrid !== false);
        setObjectSnap(s.drawing.objectSnap !== false);
        setPaperChoice(s.drawing.sheet === 'paper' ? true : s.drawing.sheet === 'dark' ? false : null);
        setAutoFitOnOpen(s.drawing.autoFitOnOpen !== false);
        setWheelPrimary(s.drawing.wheelPrimary === 'zoom' ? 'zoom' : 'pan');
        setWheelInvertZoom(s.drawing.wheelInvertZoom === true);
        setOpenPropertiesOnSelect(s.drawing.openPropertiesOnSelect !== false);
        setShowStackPeek(s.drawing.showStackPeek !== false);
        setShowSightlineMarkers(s.drawing.showSightlineMarkers === true);
        setNudgeStep(
          Number.isFinite(s.drawing.nudgeStep) && Number(s.drawing.nudgeStep) > 0
            ? Number(s.drawing.nudgeStep)
            : FOOT,
        );
        setFineNudgeStep(
          Number.isFinite(s.drawing.fineNudgeStep) && Number(s.drawing.fineNudgeStep) > 0
            ? Number(s.drawing.fineNudgeStep)
            : 10,
        );
        setBulkDeleteWarning(
          Number.isFinite(s.drawing.bulkDeleteWarning) ? s.drawing.bulkDeleteWarning : 25,
        );
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [settingsVersion]);

  useEffect(() => {
    if (view === 'gear') return;
    let live = true;
    api
      .inventoryList(
        view === 'inventory' ? libQuery : paletteQuery,
        view === 'inventory' ? libDept : null,
        view === 'inventory' ? libCategory : null,
      )
      .then((state) => live && setInventory(state as InventoryState))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [view, libQuery, libDept, libCategory, paletteQuery, inventoryVersion]);

  // Insert and ObjectPalette must see every inventory row, not the palette search filter.
  useEffect(() => {
    let live = true;
    // Drop the previous catalog immediately so Insert cannot arm a deleted id
    // or miss a just-added row while the unfiltered list is in flight.
    setCatalogInventory(null);
    api
      .inventoryList('', null, null)
      .then((state) => live && setCatalogInventory(state as InventoryState))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [inventoryVersion]);

  // --- gear lists ---------------------------------------------------------

  const notify = useCallback((message: string) => {
    if (!message) return;
    if (errorTimer.current != null) window.clearTimeout(errorTimer.current);
    setError(message);
    errorTimer.current = window.setTimeout(() => {
      setError(null);
      errorTimer.current = null;
    }, 5200);
  }, []);

  const showStatus = useCallback((message: string, duration = 3000) => {
    if (statusTimer.current != null) window.clearTimeout(statusTimer.current);
    setStatus(message);
    statusTimer.current = window.setTimeout(() => {
      setStatus(null);
      statusTimer.current = null;
    }, duration);
  }, []);

  /** File-row actions shared by every list of plans (… menus). */
  const duplicateRecent = useCallback(
    (path: string) => {
      void (async () => {
        const reply = await api.duplicatePlanPath(path);
        if (!reply.ok) {
          notify(reply.reason ?? 'Could not duplicate that plan');
          return;
        }
        if (reply.doc) {
          adopt(reply.doc as Doc);
          showStatus('Opened a copy: edit freely without touching the original', 4500);
          refreshRecent();
        }
      })();
    },
    [adopt, notify, refreshRecent, showStatus],
  );
  const revealPath = useCallback(
    (path: string) => {
      api.revealInFolder(path).catch((error) => notify(error instanceof Error ? error.message : String(error)));
    },
    [notify],
  );
  const forgetRecent = useCallback(
    (path: string) => {
      void api.recentRemove(path).then(() => {
        refreshRecent();
        showStatus('Removed from recent plans. The file is untouched.');
      });
    },
    [refreshRecent, showStatus],
  );

  /** Says where a quarter-turn left the view. */
  const announceTurn = useCallback(
    (degrees: number) => showStatus(degrees ? `View turned ${formatViewAngle(degrees)}` : 'North is up', 1500),
    [showStatus],
  );

  /** Exclusive shell modes: Browse | Place | Inspect | Setup | Draw */
  const setShellMode = useCallback(
    (mode: ShellMode | 'none') => {
      if (view !== 'plan' || !doc) return;
      setCreateMenuOpen(false);
      // One dispatch. Five branches each setting six booleans by hand is how a
      // panel got left behind; the reducer decides what closes and what stays.
      const next = mode === 'none' ? 'canvas' : (mode as WorkspaceMode);
      dispatchWorkspace({ type: 'enter', mode: next });
      if (next === 'setup') {
        void api.listLayoutKits().then(setLayoutKits).catch(() => undefined);
      }
    },
    [view, doc],
  );

  // The mode is stored, not inferred. `deriveShellMode` used to reconstruct it
  // from five booleans that `setShellMode` had just written, so the same fact
  // lived in two places and could disagree.
  const shellMode: ShellMode | 'none' = workspace.mode === 'canvas' || workspace.mode === 'room-layout'
    ? 'none'
    : workspace.mode;

  const openCreateDialog = useCallback(() => {
    setWallPickIndex(null);
    setCreateMenuOpen(false);
    dispatchWorkspace({ type: 'enter', mode: 'setup' });
    void api.listLayoutKits().then(setLayoutKits).catch(() => undefined);
  }, []);

  const refreshLayoutKits = useCallback(() => {
    void api.listLayoutKits().then(setLayoutKits).catch(() => undefined);
  }, []);

  const openNewShapeDialog = useCallback(() => {
    setCreateMenuOpen(false);
    enterMode('canvas');
    setShapeWizardSeed(null);
    setShapeWizardOpen(true);
  }, []);

  const openNewItemDialog = useCallback(async () => {
    setCreateMenuOpen(false);
    enterMode('canvas');
    try {
      const taken = new Set((inventory?.items ?? []).map((item) => item.name.trim().toLowerCase()));
      let name = 'New item';
      let suffix = 2;
      while (taken.has(name.toLowerCase())) {
        name = `New item ${suffix++}`;
      }
      const reply = await api.inventoryAdd(name);
      if (!reply.ok || !reply.id) {
        notify(reply.reason ?? 'That item could not be created');
        return;
      }
      inventoryChanged();
      setNewItemProvisional(true);
      setNewItemEditor({
        id: reply.id,
        name,
        sizeSource: 'unknown',
        timesSeen: 0,
        peakQuantity: 0,
        addedAt: new Date().toISOString(),
      });
      showStatus('New item: set the name, size, and icon', 4000);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  }, [inventory, inventoryChanged, notify, showStatus]);

  const closeNewItemEditor = useCallback(
    async (saved: boolean) => {
      const pending = newItemEditor;
      const provisional = newItemProvisional;
      setNewItemEditor(null);
      setNewItemProvisional(false);
      if (!saved && provisional && pending?.id) {
        try {
          await api.inventoryRemove(pending.id);
          inventoryChanged();
          showStatus('New item canceled', 2500);
        } catch {
          inventoryChanged();
        }
      }
    },
    [inventoryChanged, newItemEditor, newItemProvisional, showStatus],
  );

  /**
   * Wall editing on or off.
   *
   * It is one overlay toggle. This used to be four branches that between them
   * closed six other panels by hand, because "wall edit can stay open while
   * Place is open" was wired per call site instead of declared once.
   */
  const toggleEditWalls = useCallback(() => {
    if (!doc?.editable || !doc?.hasRoom) {
      notify(
        doc?.editable
          ? 'Open a plan with a room to edit walls'
          : 'Open an editable plan to edit walls',
      );
      return;
    }
    // Inside the exclusive room workspace the wall handles are already live, so
    // the button means "leave the workspace" rather than "arm the overlay".
    if (refineRoomOpen) {
      closeRoomWorkspace();
      showStatus('Room layout closed');
      return;
    }
    if (wallsEditArmed) {
      closeOverlay('wall-edit');
      setWallPickIndex(null);
      showStatus('Wall edit off');
      return;
    }
    setRoomWorkspaceFocus('walls');
    openOverlay('wall-edit');
    const { refusal } = dispatchTool({ type: 'pick', choice: SELECT });
    if (refusal) notify(refusal);
    showStatus('Edit walls on · click a wall, then Push / Curve / Length', 4500);
  }, [
    doc?.editable,
    doc?.hasRoom,
    refineRoomOpen,
    wallsEditArmed,
    closeRoomWorkspace,
    closeOverlay,
    openOverlay,
    setRoomWorkspaceFocus,
    notify,
    showStatus,
    dispatchTool,
  ]);

  /*
   * The four legacy trailer fields are no longer edited on their own.
   *
   * They are derived from the brief and written with it (see `setShowBrief` in
   * the main process), so there is one author for the show's name, venue, date
   * and contact instead of two editors that could disagree about which is
   * right. `planIdentityFields` below still READS them, for the title block and
   * the exports that have always read the trailer.
   */

  const commitPlanBackground = useCallback(
    async (background: PlanBackground | null, message?: string) => {
      setPlanBackground(background);
      try {
        const reply = await api.backgroundSet(background);
        if (!reply.ok) {
          notify(reply.reason ?? 'The background image could not be saved.');
          return;
        }
        if (message) showStatus(message);
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error));
      }
    },
    [notify, showStatus],
  );

  /**
   * End two-point scaling. `knownText` is the typed real length, or null to
   * stop without scaling (Esc, Cancel, Skip). A new plan's trace image locks
   * either way, so the outline clicks that follow cannot nudge it.
   */
  const endBackgroundCalibrate = useCallback(
    (knownText: string | null) => {
      const points = bgCalibratePoints;
      const wasTraceSetup = traceSetup;
      let next: PlanBackground | null = planBackground;
      let message: string | undefined;
      if (knownText != null) {
        if (!planBackground || !points || points.length < 2) return;
        const known = parseLength(knownText, unitSystem);
        if (!(known && known > 0)) {
          notify(unitSystem === 'metric' ? 'Enter a length, like 12 m' : "Enter a length, like 40'");
          return;
        }
        const scaled = scaleBackgroundToSegment(planBackground, points[0]!, points[1]!, known);
        if ('error' in scaled) {
          notify(scaled.error);
          return;
        }
        next = scaled;
        message = 'Image scaled';
      }
      setBgCalibratePoints(null);
      setBgCalibrateLength('');
      setTraceSetup(false);
      if (next && wasTraceSetup) next = { ...next, locked: true };
      if (next && next !== planBackground) void commitPlanBackground(next, wasTraceSetup ? undefined : message);
      // Show the whole image at its new size.
      if (next && knownText != null) {
        const bg = next;
        setFocusRequest((r) => ({
          x: bg.x + bg.width / 2,
          y: bg.y + bg.height / 2,
          // The canvas fits three spans across the shorter side.
          span: Math.max(bg.width, bg.height) / 2.7,
          n: r.n + 1,
          ids: [],
          ringSpan: 0, // just show the image, no jump ring
        }));
      }
      if (wasTraceSetup) {
        showStatus(
          knownText != null
            ? 'Image scaled and locked. Now click the room corners · Enter closes'
            : 'Image locked. Click the room corners · Enter closes',
          6400,
        );
      } else if (knownText == null) {
        showStatus('Two-point scale canceled', 2500);
      }
    },
    [bgCalibratePoints, traceSetup, planBackground, unitSystem, notify, commitPlanBackground, showStatus],
  );
  const endBackgroundCalibrateRef = useRef(endBackgroundCalibrate);
  endBackgroundCalibrateRef.current = endBackgroundCalibrate;

  // Custom New Plan: arm the outline tool without opening Create/inspector —
  // the canvas banner is the guide until the room exists.
  useEffect(() => {
    if (!startNewRoomOutline || !doc?.editable) return;
    setStartNewRoomOutline(false);
    // No mode change here. `adopt` has already landed this plan on the canvas;
    // a second writer on a later tick is what made the landing depend on effect
    // ordering rather than on intent.
    setSelectedIds([]);
    saveNewRoomOutlineRef.current = true;
    setAwaitingRoomOutline(true);
    const { refusal } = dispatchTool({ type: 'pick', choice: roomOutlineChoice });
    if (refusal) {
      notify(refusal);
      return;
    }
    const lock = customRoomPrefs?.angleLock ?? 'free';
    const lockHint =
      lock === 'ortho' ? ' · orthogonal walls' : lock === '45' ? ' · 45° snap' : ' · Shift for 90°';
    // A trace image is scaled first; its banner says what to click.
    if (traceSetupRef.current) return;
    showStatus(
      `Click each room corner in order, then Enter to finish${lockHint}`,
      6200,
    );
  }, [
    customRoomPrefs?.angleLock,
    dispatchTool,
    doc?.editable,
    doc?.path,
    notify,
    showStatus,
    startNewRoomOutline,
  ]);

  useEffect(() => {
    if (doc?.hasRoom) setAwaitingRoomOutline(false);
  }, [doc?.hasRoom]);

  const acceptPlanFolderState = useCallback(
    (state: PlanFolderState | undefined) => {
      if (!state) return;
      setPlanFolders(state);
      if (state.notice) notify(state.notice);
      setSelectedPlanFolderId((selected) =>
        selected && !state.folders.some((folder) => folder.id === selected) ? null : selected,
      );
    },
    [notify],
  );

  const submitPlanFolder = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!planFolderEditor || !planFolderDraft.trim()) return;
      setBusy(true);
      setBusyMessage('Working…');
      try {
        const reply =
          planFolderEditor.kind === 'rename' && planFolderEditor.folderId
            ? await api.planFolderRename(planFolderEditor.folderId, planFolderDraft)
            : await api.planFolderCreate(planFolderDraft, selectedPlanFolderId);
        if (!reply.ok) {
          notify(reply.reason ?? 'Could not save that folder.');
          return;
        }
        acceptPlanFolderState(reply.state);
        if (planFolderEditor.kind === 'create' && reply.id) setSelectedPlanFolderId(reply.id);
        setPlanFolderEditor(null);
        setPlanFolderDraft('');
        showStatus(planFolderEditor.kind === 'rename' ? 'Folder renamed' : 'Plan folder created');
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      setBusyMessage(null);
      }
    },
    [
      acceptPlanFolderState,
      notify,
      planFolderDraft,
      planFolderEditor,
      selectedPlanFolderId,
      showStatus,
    ],
  );

  const deletePlanFolder = useCallback(async () => {
    if (!selectedPlanFolderId || !planFolders) return;
    const target = planFolders.folders.find((folder) => folder.id === selectedPlanFolderId);
    if (!target) return;
    const accepted = await api.confirm({
      title: 'Remove plan folder?',
      message: `Remove “${target.name}” from VenueDraft?`,
      detail:
        'Its subfolders go too. No plan files are deleted or moved.',
      confirmLabel: 'Remove Folder',
      danger: true,
    });
    if (!accepted) return;
    setBusy(true);
    setBusyMessage('Working…');
    try {
      const reply = await api.planFolderRemove(target.id);
      if (!reply.ok) {
        notify(reply.reason ?? 'Could not remove that folder.');
        return;
      }
      acceptPlanFolderState(reply.state);
      setSelectedPlanFolderId(target.parentId);
      setPlanFolderEditor(null);
      showStatus('Folder removed: original plans were left untouched');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    setBusyMessage(null);
    }
  }, [acceptPlanFolderState, notify, planFolders, selectedPlanFolderId, showStatus]);

  const addPlansToSelectedFolder = useCallback(async () => {
    if (!selectedPlanFolderId) return;
    setBusy(true);
    setBusyMessage('Working…');
    try {
      const reply = await api.planFolderAddFiles(selectedPlanFolderId);
      if (!reply.ok) {
        notify(reply.reason ?? 'Could not add those plans.');
        return;
      }
      acceptPlanFolderState(reply.state);
      if (!reply.cancelled) {
        showStatus(reply.added ? `Added ${reply.added} plan${reply.added === 1 ? '' : 's'}` : 'Those plans are already in this folder');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    setBusyMessage(null);
    }
  }, [acceptPlanFolderState, notify, selectedPlanFolderId, showStatus]);

  const addCurrentPlanToSelectedFolder = useCallback(async () => {
    if (!selectedPlanFolderId) return;
    setBusy(true);
    setBusyMessage('Working…');
    try {
      const reply = await api.planFolderAddCurrent(selectedPlanFolderId);
      if (!reply.ok) {
        notify(reply.reason ?? 'Could not add the open plan.');
        return;
      }
      acceptPlanFolderState(reply.state);
      showStatus(reply.added ? 'Added the open plan' : 'The open plan is already in this folder');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    setBusyMessage(null);
    }
  }, [acceptPlanFolderState, notify, selectedPlanFolderId, showStatus]);

  const removePlanFromSelectedFolder = useCallback(
    async (path: string) => {
      if (!selectedPlanFolderId) return;
      try {
        const reply = await api.planFolderRemovePlan(selectedPlanFolderId, path);
        if (!reply.ok) {
          notify(reply.reason ?? 'Could not remove that plan from the folder.');
          return;
        }
        acceptPlanFolderState(reply.state);
        showStatus('Removed from folder: original file was left untouched');
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err));
      }
    },
    [acceptPlanFolderState, notify, selectedPlanFolderId, showStatus],
  );

  const restoreInventoryItem = useCallback(async () => {
    try {
      const reply = await api.inventoryRestoreLast();
      setInventoryUndoNotice(null);
      if (reply.ok) {
        setInventoryVersion((version) => version + 1);
        showStatus('Restored inventory item');
      } else if (reply.reason) {
        notify(reply.reason);
      }
    } catch (err) {
      setInventoryUndoNotice(null);
      notify(err instanceof Error ? err.message : String(err));
    }
  }, [notify, showStatus]);


  const persistNewRoomOutlineIfNeeded = useCallback(async (): Promise<{
    doc?: Doc;
    statusSuffix?: string;
    failed?: string;
  }> => {
    if (!saveNewRoomOutlineRef.current) return {};
    saveNewRoomOutlineRef.current = false;
    const saved = await api.save(false);
    if (saved.ok && saved.doc) {
      if (saved.warning) notify(saved.warning);
      return { doc: saved.doc as Doc, statusSuffix: ' · Saved' };
    }
    if (!saved.cancelled) {
      return { failed: `The room was created but could not be saved: ${saved.reason ?? 'unknown error'}` };
    }
    return {};
  }, [notify]);

  /**
   * A drape section stamped near the free end of a run locks onto it, the
   * same as dragging it there would (Prince, Dec 10). Reach: 3 ft.
   */
  const snapPlacedDrape = useCallback(async (created: number[], placed: Doc) => {
    if (created.length !== 1 || !placed.editable) return;
    const id = created[0]!;
    const prims = placed.scene.primitives;
    if (!prims.some((p) => (p.selectId || p.nodeId) === id && isDrapeName(p.owner))) return;
    const items = collectJointItems(prims.map((p) => ({ type: p.type, pts: p.pts, selectId: p.selectId || p.nodeId, owner: p.owner })));
    const snap = snapDrapeJoints(items, [id], { dx: 0, dy: 0 }, 1, 3 * UNITS_PER_FOOT);
    if (!snap || Math.hypot(snap.dx, snap.dy) < 1) return;
    const reply = (await api.batch('move', [id], snap.dx, snap.dy, { allowOverlap: true })) as { ok: boolean; doc?: Doc };
    if (reply.ok && reply.doc) setDoc(reply.doc);
  }, []);

  const attachPlacedToParent = useCallback(
    async (createdIds: number[] | undefined) => {
      if (placeOnParentId == null || !createdIds?.length) return;
      const childId = createdIds[0]!;
      if (childId === placeOnParentId) return;
      const reply = (await api.attachStack(placeOnParentId, childId)) as {
        ok: boolean;
        reason?: string;
        text?: string;
        doc?: Doc;
      };
      if (reply.ok) {
        if (reply.doc) setDoc(reply.doc as Doc);
        showStatus(reply.text ?? `Stacked on ${placeOnParentName ?? 'parent'}`, 3200);
        void api.linkedSet([placeOnParentId, childId]).then((rows) => {
          setStackSet(rows.length >= 2 ? rows : null);
        });
      } else if (reply.reason) {
        notify(reply.reason);
      }
    },
    [placeOnParentId, placeOnParentName, notify, showStatus],
  );

  const applyToolEffect = useCallback(
    async (effect: PendingEffect | null, refusal?: string) => {
      if (refusal) {
        notify(refusal);
        return;
      }
      if (!effect) return;
      const turn = placeTurnRef.current;
      const placeOptions =
        placeOnParentId != null || turn
          ? {
              ...(placeOnParentId != null ? { allowOverlap: true as const } : {}),
              ...(turn ? { rotate: turn } : {}),
            }
          : undefined;
      const result = await runEffect(effect, {
        ...api,
        placeGear: (description, x, y, options) =>
          api.placeGear(description, x, y, options ?? placeOptions),
        inventoryPlace: (id, x, y, options) =>
          api.inventoryPlace(id, x, y, options ?? placeOptions),
      });
      if (effect.do === 'createRoom' && result.ok) {
        // New Plan already asked where the file should live. Finishing its
        // promised custom outline should persist it there immediately instead
        // of leaving the brand-new file as the empty sheet first written.
        const persisted = await persistNewRoomOutlineIfNeeded();
        if (persisted.doc) {
          result.doc = persisted.doc;
          result.status = `${result.status ?? 'Created custom room'}${persisted.statusSuffix ?? ''}`;
        } else if (persisted.failed) {
          notify(persisted.failed);
        }
        if (customRoomPrefs?.autoDimensions) {
          try {
            const dimmed = await api.roomDimension();
            if (dimmed.ok && dimmed.doc) {
              result.doc = dimmed.doc;
              result.status = `${result.status ?? 'Created custom room'} · walls dimensioned`;
            }
          } catch {
            /* dimension is a convenience — the room itself already exists */
          }
        }
        setCustomRoomPrefs(null);
        setAwaitingRoomOutline(false);
        openCreateDialog();
        const roomDoc = (persisted.doc ?? result.doc) as Doc | undefined;
        const extent = roomDoc?.scene?.roomExtent;
        if (extent && layoutKits.length) {
          const widthFt = (extent.maxX - extent.minX) / UNITS_PER_FOOT;
          const depthFt = (extent.maxY - extent.minY) / UNITS_PER_FOOT;
          // Score against the brief, not the kit's name. `suggestKit` returns
          // nothing when there is neither a stated headcount nor a room to fit
          // against, and auto-applying a guess is worse than applying nothing.
          const pick = suggestKit(layoutKits, showBriefRef.current, { widthFt, depthFt });
          const kitId = pick && !pick.oversize && pick.score >= 0.6 ? pick.kitId : undefined;
          if (kitId) {
            showStatus('Room ready. Adding the best-fit layout…', 4200);
            setKitsBusy(true);
            void api
              .applyLayoutRecipe(kitId, {
                replaceExistingSeating: true,
                fitToExistingRoom: true,
              })
              .then((reply) => {
                if (reply.ok && reply.doc) {
                  setDoc(reply.doc as Doc);
                  setSetupCompleted((current) => ({
                    ...current,
                    stage: true,
                    seating: true,
                    insert: true,
                  }));
                  showStatus(reply.text ?? 'Layout added', 5000);
                  setFitToken((t) => t + 1);
                } else if (reply.reason) {
                  notify(reply.reason);
                }
              })
              .catch((err) => notify(err instanceof Error ? err.message : String(err)))
              .finally(() => setKitsBusy(false));
          } else {
            showStatus('Room ready. Pick a layout or build your own.', 5200);
          }
        }
      }
        if (result.ok && result.doc) {
        setDoc(result.doc as Doc);
        setError(null);
        if (result.created?.length) {
          setSelectedIds(result.created);
          setSelection(null);
          if (effect.do === 'placeInventory' || effect.do === 'placeGear') {
            void attachPlacedToParent(result.created);
            void snapPlacedDrape(result.created, result.doc as Doc);
          }
        }
        if (result.status) {
          const keepPlacing =
            effect.do === 'placeInventory' ||
            effect.do === 'placeGear' ||
            effect.do === 'placeLabel' ||
            effect.do === 'placeSeating';
          if (effect.do === 'placeInventory' || effect.do === 'placeGear') {
            setSetupCompleted((current) => ({ ...current, insert: true }));
          }
          if (effect.do === 'placeSeating') {
            setSetupCompleted((current) => ({ ...current, seating: true }));
          }
          showStatus(
            keepPlacing ? `${result.status} · drag it to adjust, or click to place another` : result.status,
          );
        }
      } else if (result.reason) {
        if (
          result.overlaps?.length &&
          (effect.do === 'placeInventory' || effect.do === 'placeGear')
        ) {
          const overlaps = result.overlaps;
          const suggested = result.suggested;
          const pending = {
            overlaps,
            suggested,
            retry: async (opts: { allowOverlap?: boolean; nudge?: boolean }) => {
              setCollisionPending(null);
              const turnNow = placeTurnRef.current;
              const placeOptions = {
                ...(placeOnParentId != null ? { allowOverlap: true as const } : {}),
                ...(turnNow ? { rotate: turnNow } : {}),
                ...opts,
              };
              const retryResult = await runEffect(effect, {
                ...api,
                placeGear: (description, x, y, options) =>
                  api.placeGear(description, x, y, options ?? placeOptions),
                inventoryPlace: (id, x, y, options) =>
                  api.inventoryPlace(id, x, y, options ?? placeOptions),
              });
              if (retryResult.ok && retryResult.doc) {
                setDoc(retryResult.doc as Doc);
                if (retryResult.created?.length) {
                  setSelectedIds(retryResult.created);
                  setSelection(null);
                  void attachPlacedToParent(retryResult.created);
                  void snapPlacedDrape(retryResult.created, retryResult.doc as Doc);
                }
                setSetupCompleted((current) => ({ ...current, insert: true }));
                showStatus(retryResult.status ?? 'Placed');
              } else if (retryResult.reason) {
                notify(retryResult.reason);
              }
              dispatchTool({ type: 'settled', epoch: effect.epoch, ok: retryResult.ok });
            },
          };
          // No confirm step while placing: placing the same item again and
          // again was the most-complained-about chore, and a blocking
          // "nudge / allow / cancel" choice on every touch made it worse. Move
          // it clear when there is a free spot beside, otherwise place it where
          // it was clicked; either way one ⌘Z undoes it.
          await pending.retry(suggested ? { nudge: true } : { allowOverlap: true });
          showStatus(
            `${suggested ? 'Moved clear of' : 'Placed over'} ${overlaps[0]?.name ?? 'another item'} · ${
              api.platform === 'darwin' ? '⌘Z' : 'Ctrl+Z'
            } to undo`,
            4200,
          );
          return;
        }
        notify(result.reason);
      }
      dispatchTool({ type: 'settled', epoch: effect.epoch, ok: result.ok });
    },
    [dispatchTool, notify, openCreateDialog, persistNewRoomOutlineIfNeeded, showStatus, customRoomPrefs, layoutKits, attachPlacedToParent, snapPlacedDrape, placeOnParentId],
  );

  const finishRoomOutline = useCallback(() => {
    const { effect, refusal } = dispatchTool({ type: 'finish' });
    void applyToolEffect(effect, refusal);
  }, [applyToolEffect, dispatchTool]);

  /** Room resize uses exclusive refine dock; walls-only stays overlay so Place can stay open. */
  /**
   * The two ways into room editing.
   *
   * Walls stay on the plan as an overlay so Place can stay open beside them;
   * resizing takes the canvas over, because it needs the whole sheet. The
   * reducer remembers where the exclusive workspace was entered from, so
   * leaving it lands back there instead of dumping the user on a bare canvas.
   */
  const openRoomEditWorkspace = useCallback(
    (focus: 'walls' | 'room' = 'room') => {
      if (!doc?.editable || !doc?.hasRoom) {
        notify(doc?.hasRoom ? 'This plan is read-only' : 'Draw or finish the room first');
        return;
      }
      setSelectedIds([]);
      dispatchTool({ type: 'pick', choice: SELECT });
      if (focus === 'walls') {
        setRoomWorkspaceFocus('walls');
        openOverlay('wall-edit');
        showStatus('Edit walls on · click a wall, then Push / Curve / Length', 4500);
        return;
      }
      enterMode('room-layout');
      setFitToken((t) => t + 1);
      showStatus('Room layout · resize, add/cut, then drag walls on the plan', 4500);
    },
    [doc?.editable, doc?.hasRoom, dispatchTool, enterMode, notify, openOverlay, setRoomWorkspaceFocus, showStatus],
  );

  const openRoomPanel = useCallback(() => {
    openRoomEditWorkspace('room');
  }, [openRoomEditWorkspace]);

  const finishPendingRoomAsRectangle = useCallback(async () => {
    if (!doc?.editable) return;
    const prefs = customRoomPrefs;
    const width = prefs?.guideWidth ?? 60 * 120;
    const depth = prefs?.guideDepth ?? 40 * 120;
    if (toolRef.current.tool.kind === 'path') {
      dispatchTool({ type: 'pick', choice: SELECT });
    }
    try {
      const reply = await api.roomCreate(width, depth);
      if (!reply.ok) {
        notify(reply.reason ?? 'Could not finish as a rectangle');
        return;
      }
      if (reply.doc) setDoc(reply.doc as Doc);
      saveNewRoomOutlineRef.current = false;
      setAwaitingRoomOutline(false);
      setCustomRoomPrefs(null);
      if (prefs?.autoDimensions) {
        try {
          const dimmed = await api.roomDimension();
          if (dimmed.ok && dimmed.doc) setDoc(dimmed.doc as Doc);
        } catch {
          /* optional */
        }
      }
      openCreateDialog();
      showStatus('Room ready: finished as a rectangle · next: build stage', 5200);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }, [customRoomPrefs, dispatchTool, doc?.editable, notify, openCreateDialog, showStatus, toolRef]);

  const discardEmptyPlan = useCallback(async () => {
    const reply = await api.discardEmptyPlan();
    if (reply.cancelled) return;
    if (!reply.ok) {
      notify(reply.reason ?? 'Could not discard the empty plan');
      return;
    }
    saveNewRoomOutlineRef.current = false;
    setAwaitingRoomOutline(false);
    setCustomRoomPrefs(null);
    setDoc(null);
    setActivePlanPath(null);
    setPlanTabs([]);
    enterMode('canvas');
    showStatus('Empty plan discarded', 3200);
    refreshRecent();
  }, [notify, refreshRecent, showStatus]);

  const cancelPlacement = useCallback(() => {
    const wasPath = toolRef.current.tool.kind === 'path';
    const abandonedNewOutline = saveNewRoomOutlineRef.current && wasPath;
    // Keep saveNewRoomOutlineRef + customRoomPrefs so finishing the outline
    // later still auto-saves / dimensions the New Plan file.
    setArmedInventoryId(null);
    dispatchTool({ type: 'pick', choice: SELECT });
    if (abandonedNewOutline) {
      setAwaitingRoomOutline(true);
      openCreateDialog();
      showStatus(
        'Outline canceled: draw corners, finish as rectangle, or discard this empty plan',
        6400,
      );
    }
  }, [dispatchTool, openCreateDialog, showStatus, toolRef]);

  /** Leave stamp mode and open Properties so rotate / repeat are one click away. */
  // A new placement starts square: leaving the stamp (Esc, another tool) clears
  // the turn so it never leaks into the next, unrelated item.
  const stampArmed = tool.tool.kind === 'stamp';
  useEffect(() => {
    if (!stampArmed && placeTurnRef.current !== 0) {
      placeTurnRef.current = 0;
      setPlaceTurn(0);
    }
  }, [stampArmed]);

  const finishPlacement = useCallback(() => {
    const hadSelection = selectedIds.length > 0;
    placeTurnRef.current = 0;
    setPlaceTurn(0);
    setArmedInventoryId(null);
    dispatchTool({ type: 'pick', choice: SELECT });
    if (hadSelection) {
      enterMode('inspect');
      setInspectorTab('properties');
      showStatus('Ready to edit, rotate, or Repeat');
    }
  }, [dispatchTool, selectedIds.length, showStatus]);

  const showWorkspace = useCallback(
    (next: Workspace) => {
      if (next !== 'plan') {
        dispatchTool({ type: 'reset' });
        setPrintOpen(false);
      }
      setView(next);
    },
    [dispatchTool],
  );


  const openRecovery = useCallback(
    async (entry: RecoveryEntry) => {
      setBusy(true);
      setBusyMessage('Recovering…');
      setError(null);
      try {
        const recovered = await api.recoveryOpen(entry.id);
        if (!recovered) return;
        if (recovered.kind === 'plan') {
          adopt(recovered.doc as Doc);
          showStatus(`Recovered unsaved plan “${entry.displayName}”`);
        } else {
          setGear(recovered.gear);
          setGearIndex(0);
          showWorkspace('gear');
          showStatus(`Recovered unsaved gear work “${entry.displayName}”`);
        }
        refreshRecoveries();
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
        setBusyMessage(null);
      }
    },
    [adopt, notify, refreshRecoveries, showStatus, showWorkspace],
  );

  const dismissRecovery = useCallback(
    async (entry: RecoveryEntry) => {
      const approved = await api.confirm({
        title: 'Discard recovered work',
        message: `Discard the recovered ${entry.kind} “${entry.displayName}”?`,
        detail: 'This removes the unsaved recovery copy and cannot be undone. Any previously saved file is unchanged.',
        confirmLabel: 'Discard Recovery',
        danger: true,
      });
      if (approved !== true) return;
      try {
        const reply = await api.recoveryDismiss(entry.id);
        if (reply.ok) {
          refreshRecoveries();
          showStatus('Discarded recovery copy');
        } else if (reply.reason) {
          notify(reply.reason);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err));
      }
    },
    [notify, refreshRecoveries, showStatus],
  );

  const armGear = useCallback(
    (description: string) => {
      setArmedInventoryId(null);
      const { refusal } = dispatchTool({
        type: 'pick',
        choice: { kind: 'stamp', stamp: { what: 'gear', description } },
      });
      if (refusal) {
        notify(refusal);
        return;
      }
      setView('plan');
      showStatus(`Click the plan to place ${description} · drag a placed piece to adjust it`);
    },
    [dispatchTool, notify, showStatus],
  );

  const rememberRecentInventory = useCallback((id: string, name: string) => {
    setRecentInventory((prev) => [{ id, name }, ...prev.filter((row) => row.id !== id)].slice(0, 8));
  }, []);

  const armInventory = useCallback(
    (id: string, name: string) => {
      setArmedInventoryId(id);
      rememberRecentInventory(id, name);
      const { refusal } = dispatchTool({
        type: 'pick',
        choice: { kind: 'stamp', stamp: { what: 'inventory', id, name } },
      });
      if (refusal) {
        notify(refusal);
        return;
      }
      setView('plan');
      showStatus(`Click the plan to place ${name} · drag a placed piece to adjust it`);
    },
    [dispatchTool, notify, rememberRecentInventory, showStatus],
  );

  const inventoryRows = useMemo(
    () =>
      (catalogInventory?.items ?? inventory?.items ?? [])
        // Place / Insert are top-down only — elevations stay in the Inventory tab.
        .filter((item) => (item.view ?? 'plan') === 'plan')
        .map((item) => ({
          id: item.id,
          name: item.name,
          category: item.category ?? null,
          view: item.view ?? null,
        })),
    [catalogInventory?.items, inventory?.items],
  );

  /**
   * The Assets dock is the one place to add objects. Inventory rows come first;
   * Insert's stock fallbacks fill only catalog shapes the company library does
   * not already provide, so the user never has to choose between two browsers.
   */
  const addPanelItems = useMemo(() => {
    const source = catalogInventory?.items ?? inventory?.items ?? [];
    const owned = source.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category ?? null,
      department: item.department ?? null,
      quantityOwned: typeof item.quantityOwned === 'number' ? item.quantityOwned : null,
      view: item.view ?? null,
      width: item.width,
      height: item.height,
      symbolPath: item.symbolPath,
      tracedIcon: item.tracedIcon,
    }));
    const stock = flattenInsertLeaves()
      .filter((leaf) => !matchInsertItem(leaf, inventoryRows))
      .map((leaf) => ({
        leafId: leaf.id,
        name: leaf.label,
        placeName:
          leaf.stockName ?? leaf.keywords.find((keyword) => /\d/.test(keyword)) ?? leaf.keywords[0],
        category: leaf.categories?.[0] ?? null,
        view: 'plan' as const,
      }))
      .filter((item) => Boolean(item.placeName));
    return [...owned, ...stock];
  }, [catalogInventory?.items, inventory?.items, inventoryRows]);

  const [stageRebuildOrigin, setStageRebuildOrigin] = useState<{ x: number; y: number } | null>(
    null,
  );
  const stageOrigin = useMemo(() => {
    if (stageRebuildOrigin) return stageRebuildOrigin;
    const extent = doc?.scene.roomExtent;
    if (!extent) return { x: 0, y: 0 };
    return { x: (extent.minX + extent.maxX) / 2, y: extent.minY };
  }, [doc?.scene.roomExtent, stageRebuildOrigin]);

  const armInsertLeaf = useCallback(
    (leafId: string) => {
      const leaf = flattenInsertLeaves().find((row) => row.id === leafId);
      if (!leaf) {
        notify('That Insert item is unknown');
        return;
      }
      if (leaf.id === 'proj-combo') {
        const { refusal } = dispatchTool({ type: 'pick', choice: avPairChoice });
        if (refusal) notify(refusal);
        else showStatus('Click where the screen should sit; projector and throw follow', 5000);
        return;
      }
      const match = matchInsertItem(leaf, inventoryRows);
      if (match) {
        armInventory(match.id, match.name);
        return;
      }
      const stock = leaf.stockName ?? leaf.keywords.find((k) => /\d/.test(k)) ?? leaf.keywords[0];
      if (!stock) {
        notify(`Nothing in inventory matches “${leaf.label}”`);
        return;
      }
      armGear(stock);
    },
    [armGear, armInventory, dispatchTool, inventoryRows, notify, showStatus],
  );

  const armLabelText = useCallback(
    (text: string) => {
      const color = hexToColorRef(annotationColor) ?? undefined;
      const { refusal } = dispatchTool({ type: 'pick', choice: labelChoice(text, color) });
      if (refusal) notify(refusal);
    },
    [annotationColor, dispatchTool, notify],
  );

  const armLabel = useCallback(() => {
    const text = annotationDraft.trim();
    if (!text) {
      notify('Enter label text first.');
      annotationInputRef.current?.focus();
      return;
    }
    armLabelText(text);
  }, [annotationDraft, armLabelText, notify]);

  /**
   * One shared command for the top ribbon, side dock, and T shortcut.
   * A useful starter value makes Text a real one-click tool; the focused
   * inspector field can immediately replace it while the stamp stays armed.
   */
  const activateTextTool = useCallback(() => {
    if (!doc?.editable) return;
    const text = annotationDraft.trim() || 'Text';
    const choice = labelChoice(text, hexToColorRef(annotationColor) ?? undefined);
    const wasActive = isPressed(toolRef.current, choice);
    const { refusal } = dispatchTool({ type: 'toggle', choice });
    if (refusal) {
      notify(refusal);
      return;
    }
    if (wasActive) {
      showStatus('Text tool off');
      return;
    }
    if (!annotationDraft.trim()) setAnnotationDraft(text);
    openCreateDialog();
    showStatus('Text tool armed: edit the label, then click the plan to place it');
    window.setTimeout(() => {
      const input = annotationInputRef.current;
      input?.focus();
      if (!annotationDraft.trim()) input?.select();
    }, 0);
  }, [
    annotationColor,
    annotationDraft,
    dispatchTool,
    doc?.editable,
    notify,
    openCreateDialog,
    showStatus,
    toolRef,
  ]);

  const editAnnotationDraft = useCallback(
    (next: string) => {
      setAnnotationDraft(next);
      const { refusal } = dispatchTool({ type: 'retext', text: next });
      if (refusal) notify(refusal);
    },
    [dispatchTool, notify],
  );

  const editAnnotationColor = useCallback(
    (next: string) => {
      if (!/^#[0-9a-f]{6}$/i.test(next)) return;
      setAnnotationColor(next);
      const text = annotationDraft.trim();
      if (!text || !isPressed(toolRef.current, labelChoice(text))) return;
      const { refusal } = dispatchTool({
        type: 'pick',
        choice: labelChoice(text, hexToColorRef(next) ?? undefined),
      });
      if (refusal) notify(refusal);
    },
    [annotationDraft, dispatchTool, notify, toolRef],
  );

  const finishTextTool = useCallback(() => {
    dispatchTool({ type: 'pick', choice: SELECT });
    showStatus('Text placement finished');
  }, [dispatchTool, showStatus]);

  const toggleMeasure = useCallback(() => {
    const { refusal } = dispatchTool({ type: 'toggle', choice: MEASURE });
    if (refusal) notify(refusal);
  }, [dispatchTool, notify]);

  const toggleDimension = useCallback(() => {
    const { refusal } = dispatchTool({ type: 'toggle', choice: DIMENSION });
    if (refusal) notify(refusal);
  }, [dispatchTool, notify]);

  const toggleGrid = useCallback(() => {
    setShowGrid((current) => {
      const next = !current;
      void api.settingsPatch({ drawing: { showGrid: next } }).catch(() => undefined);
      return next;
    });
  }, []);

  const commitSnapStep = useCallback((next: number) => {
    const step = Number.isFinite(next) && next > 0 ? next : 0;
    if (step > 0) lastSnapStepRef.current = step;
    setSnapStep(step);
    void api.settingsPatch({ drawing: { snapStep: step } }).catch(() => undefined);
  }, []);

  const toggleSnap = useCallback(() => {
    setSnapStep((current) => {
      const next = current ? 0 : lastSnapStepRef.current || FOOT;
      if (current > 0) lastSnapStepRef.current = current;
      void api.settingsPatch({ drawing: { snapStep: next } }).catch(() => undefined);
      return next;
    });
  }, []);

  const setDrawingUnits = useCallback((next: 'imperial' | 'metric') => {
    setUnitSystem(next);
    void api.settingsPatch({ drawing: { units: next } }).catch(() => undefined);
  }, []);

  const importGear = useCallback(async () => {
    setBusy(true);
    setBusyMessage('Importing gear…');
    try {
      const state = await api.gearImport();
      if (state && Array.isArray(state.lists)) {
        setGear(state);
        setGearIndex(0);
        showWorkspace('gear');
        showStatus(
          state.notice ??
            `Imported ${state.lists.length} list${state.lists.length === 1 ? '' : 's'}`,
        );
        inventoryChanged();
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setBusyMessage(null);
    }
  }, [notify, showStatus, showWorkspace, inventoryChanged]);

  const openGear = useCallback(async () => {
    try {
      const state = await api.gearOpen();
      if (state && Array.isArray(state.lists)) {
        setGear(state);
        setGearIndex(0);
        showWorkspace('gear');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  }, [notify, showWorkspace]);

  const newGear = useCallback(async () => {
    try {
      const state = await api.gearNew();
      if (state && Array.isArray(state.lists)) {
        setGear(state);
        setGearIndex(0);
        showWorkspace('gear');
        showStatus('Started a blank gear list');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  }, [notify, showStatus, showWorkspace]);

  const saveGear = useCallback(
    async (saveAs: boolean) => {
      const reply = await api.gearSave(saveAs);
      if (reply.cancelled) return;
      if (reply.ok && reply.gear) {
        setGear(reply.gear);
        showStatus(`Saved ${reply.path?.split(/[\\/]/).pop()}`);
      } else if (reply.reason) notify(reply.reason);
    },
    [notify, showStatus],
  );

  // --- editing ------------------------------------------------------------

  const applied = useCallback(
    (reply: { ok: boolean; reason?: string; doc?: Doc; created?: number[] }) => {
      if (reply.ok && reply.doc) {
        setDoc(reply.doc);
        setError(null);
        if (reply.created?.length) {
          setSelectedIds(reply.created);
          setSelection(null);
        }
      } else if (reply.reason) {
        notify(reply.reason);
      }
    },
    [notify],
  );

  const startTextEditing = useCallback((nodeId: number) => {
    const primitive = doc?.scene.primitives.find(
      (candidate) => candidate.type === 'text' && candidate.nodeId === nodeId,
    );
    if (!primitive || !doc?.editable) return;
    setSelectionScope(null);
    setSelectedIds([nodeId]);
    setLabelDraft(primitive.text ?? '');
    setTextEditingOriginal(primitive.text ?? '');
    if (primitive.textStyle) {
      setTextStyleDraft(primitive.textStyle);
      setTextSizeDraft(String(Math.round(primitive.textStyle.size * 10) / 10));
      setTextRotationDraft(String(Math.round(primitive.textStyle.angleDegrees * 10) / 10));
    }
    setTextEditingId(nodeId);
    enterMode('inspect');
    setInspectorTab('properties');
    dispatchTool({ type: 'pick', choice: SELECT });
  }, [dispatchTool, doc]);

  const commitTextEditing = useCallback(async (close = true): Promise<boolean> => {
    const nodeId = textEditingId;
    if (nodeId == null) return true;
    const original =
      selection?.nodeId === nodeId
        ? selection.text ?? ''
        : doc?.scene.primitives.find(
            (candidate) => candidate.type === 'text' && candidate.nodeId === nodeId,
          )?.text ?? '';
    if (labelDraft !== original) {
      const reply = await api.relabel(nodeId, labelDraft);
      applied(reply as { ok: boolean; reason?: string; doc?: Doc });
      if (!reply.ok) return false;
    }
    if (close) {
      setTextEditingId(null);
      setTextEditingOriginal(null);
    }
    if (close) showStatus('Text updated');
    return true;
  }, [applied, doc?.scene.primitives, labelDraft, selection, showStatus, textEditingId]);
  commitTextEditingRef.current = commitTextEditing;

  useEffect(() => {
    if (!textEditDirty) return;
    const timer = window.setTimeout(() => {
      void commitTextEditingRef.current(false);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [labelDraft, textEditDirty]);

  const cancelTextEditing = useCallback(async () => {
    const nodeId = textEditingId;
    const original = textEditingOriginal;
    setTextEditingId(null);
    setTextEditingOriginal(null);
    if (nodeId != null && original != null) {
      setLabelDraft(original);
      const saved = doc?.scene.primitives.find(
        (candidate) => candidate.type === 'text' && candidate.nodeId === nodeId,
      )?.text ?? '';
      if (saved !== original) {
        const reply = await api.relabel(nodeId, original);
        applied(reply as { ok: boolean; reason?: string; doc?: Doc });
        if (!reply.ok) return;
      }
    }
    showStatus('Text edit canceled');
  }, [applied, doc?.scene.primitives, showStatus, textEditingId, textEditingOriginal]);

  const applyTextStyle = useCallback(async (patch: Partial<typeof textStyleDraft>) => {
    const nodeId = textEditingId ?? (selection?.cls === 'RVLabel' ? selection.nodeId : null);
    if (nodeId == null || !doc?.editable) return;
    const reply = await api.setTextStyle(nodeId, patch);
    applied(reply as { ok: boolean; reason?: string; doc?: Doc });
    if (reply.ok) setTextStyleDraft((current) => ({ ...current, ...patch }));
  }, [applied, doc?.editable, selection, textEditingId]);

  /** Turns the temporary readout into real plan annotation: one dimension per leg. */
  const keepMeasurement = useCallback(async () => {
    const readout = toolRef.current.readout;
    if (!hasMeasurement(readout) || !doc?.editable) return;
    const points = readout.points;
    let saved = 0;
    let lastText: string | undefined;
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1]!;
      const to = points[i]!;
      const reply = await api.addDimension(from.x, from.y, to.x, to.y, from.nodeId, to.nodeId);
      applied(reply);
      if (!reply.ok) break;
      saved++;
      lastText = reply.text;
    }
    if (!saved) return;
    dispatchTool({ type: 'pick', choice: MEASURE });
    showStatus(
      saved > 1
        ? `Saved ${saved} dimensions · total ${formatLength(measureTotal(points.slice(0, saved + 1)), unitSystem)}`
        : lastText
          ? `Saved ${lastText} as a dimension`
          : 'Saved dimension on the plan',
    );
  }, [doc?.editable, applied, showStatus, dispatchTool, toolRef, unitSystem]);

  /**
   * Hands the drawing to CAD as reusable symbols.
   *
   * The count of blocks is the number worth reporting: it is how many symbols
   * have to be swapped for 3D on the other side, however many are placed.
   */
  const exportDxf = useCallback(async () => {
    if (!doc) return;
    const reply = await api.exportDxf(dxfVisibleOnly ? [...printableLayers] : undefined, dxfIncludeSchedule);
    if (reply.cancelled) return;
    if (reply.ok) {
      showStatus(
        `Exported ${reply.blocks} symbols and ${reply.inserts?.toLocaleString()} placements, plus the schedule`,
        4200,
      );
    } else if (reply.reason) notify(reply.reason);
  }, [doc, printableLayers, dxfVisibleOnly, dxfIncludeSchedule, notify, showStatus]);

  /**
   * Select All, which means two different things.
   *
   * In a text field it selects the text; on the drawing it selects every
   * object. The menu owns the shortcut on macOS, so the decision has to be made
   * here rather than left to whichever handler happens to see the key first.
   */
  /**
   * Dimension every wall of the room in one step.
   *
   * The engine has done this since the room builder shipped — it is the same
   * pass the New Plan dialog's "Dimension the room automatically" runs — but
   * once a plan was open there was no way to ask for it again, so a room that
   * grew a wall could not be re-dimensioned without drawing each one by hand.
   */
  /**
   * The show's brief, as the sidecar holds it.
   *
   * Null means this plan has never had one — which is every plan made before
   * the brief existed, and is different from an empty brief somebody started
   * and left blank.
   */
  const [showBrief, setShowBrief] = useState<ShowBrief | null>(null);
  const [briefBusy, setBriefBusy] = useState(false);
  useEffect(() => {
    showBriefRef.current = showBrief;
  }, [showBrief]);

  /** Re-reads the brief from the sidecar. Called on open and after a write. */
  const refreshBrief = useCallback(async () => {
    if (!doc) {
      setShowBrief(null);
      return;
    }
    try {
      setShowBrief((await api.showBrief()) as ShowBrief | null);
    } catch {
      // A brief that cannot be read must not stop the plan being worked on.
      setShowBrief(null);
    }
  }, [doc]);

  /*
   * Re-read on every document revision, not just when the path changes.
   *
   * Keying on the path alone meant the panel kept a stale brief through every
   * reload of the SAME file — reopening it, restoring a version, an edit made
   * anywhere but this panel's own save — and went on measuring the drawing
   * against a headcount the sidecar no longer held.
   */
  useEffect(() => {
    void refreshBrief();
  }, [refreshBrief, doc?.path, doc?.revision]);

  const saveShowBrief = useCallback(
    async (patch: Partial<ShowBrief>) => {
      /*
       * No `doc` guard. New Plan writes the brief in the same tick it adopts a
       * freshly created plan, when this closure's `doc` is still the previous
       * one (or null) — the main process is the authority on whether a session
       * is open, and it refuses cleanly when there is not.
       */
      setBriefBusy(true);
      try {
        const reply = await api.showBriefSet(patch);
        if (!reply.ok) {
          notify(reply.reason ?? 'The show details could not be saved');
          return;
        }
        if (reply.doc) setDoc(reply.doc as Doc);
        if (reply.brief !== undefined) setShowBrief((reply.brief as ShowBrief | null) ?? null);
        // The trailer moved too, so the title-block fields the app caches are
        // stale until the document round-trips.
        showStatus('Show details saved');
      } finally {
        setBriefBusy(false);
      }
    },
    [doc, notify, showStatus],
  );

  const dimensionRoomAutomatically = useCallback(
    async (options: { corners?: boolean } = {}) => {
      const reply = await api.roomDimension(options);
      if (!reply.ok) {
        notify(reply.reason ?? 'The room could not be dimensioned');
        return;
      }
      if (reply.doc) setDoc(reply.doc as Doc);
      showStatus(reply.note ?? 'Room dimensioned');
    },
    [notify, showStatus],
  );

  const selectAll = useCallback(() => {
    const focused = document.activeElement as HTMLElement | null;
    if (
      focused &&
      (focused.tagName === 'INPUT' || focused.tagName === 'TEXTAREA' || focused.isContentEditable)
    ) {
      (focused as HTMLInputElement).select?.();
      return;
    }
    if (!doc) return;
    // Layers are production layers (p.discipline), not the file's geometry
    // buckets (p.layer): filtering on p.layer matched only 'annotation', so
    // Select All picked up the notes and nothing else. Locked and hidden
    // things stay out, the same as a rubber band.
    setSelectedIds([
      ...new Set(
        doc.scene.primitives
          .filter(
            (p) =>
              visible.has(p.discipline) &&
              !lockedLayers.has(p.discipline) &&
              !lockedObjectIds.has(p.selectId) &&
              !hiddenObjectIds.has(p.selectId),
          )
          .map((p) => p.selectId),
      ),
    ]);
  }, [doc, visible, lockedLayers, lockedObjectIds, hiddenObjectIds]);

  const printPdf = useCallback(async () => {
    if (!doc || printBusy || visible.size === 0) return;
    setPrintBusy(true);
    try {
      const extent = doc.scene.roomExtent ?? doc.scene.extent;
      const reply = await api.printPdf({
        svg: toSvg(doc.scene, printableLayers, printScale, planBackground, { paper: printPaper, landscape: printLandscape }),
        title: doc.scene.title ?? doc.name.replace(/\.[^.]+$/, ''),
        subtitle: gear?.lists[gearIndex]?.jobNumber
          ? `Job ${gear.lists[gearIndex].jobNumber}`
          : [planIdentityFields.venue, planIdentityFields.event].filter(Boolean).join(' · ') ||
            printSubtitle ||
            undefined,
        venue: planIdentityFields.venue || undefined,
        event: planIdentityFields.event || undefined,
        contact: planIdentityFields.contact || undefined,
        drawnBy: printDrawnBy.trim() || undefined,
        revision: printRevision.trim() || undefined,
        roomWidth: extent ? extent.maxX - extent.minX : undefined,
        roomHeight: extent ? extent.maxY - extent.minY : undefined,
        ceilingHeight: roomCeilingHeight > 0 ? roomCeilingHeight : undefined,
        scale: printScale,
        paper: printPaper,
        landscape: printLandscape,
        tilePages: true,
        suggestedName: doc.name.replace(/\.[^.]+$/, '') + '.pdf',
      });
      if (reply.cancelled) return;
      if (reply.ok) {
        setPrintOpen(false);
        setSetupCompleted((current) => ({ ...current, print: true }));
        void api.settingsPatch({
          print: {
            scale: printScale,
            paper: printPaper,
            landscape: printLandscape,
            subtitle: printSubtitle,
            drawnBy: printDrawnBy,
            revision: printRevision,
          },
        });
        const name = reply.path?.split(/[\\/]/).pop();
        const pages = (reply as { pages?: number }).pages;
        if (pages && pages > 1) {
          showStatus(`Saved ${name} · ${pages} sheets at scale`);
        } else if (reply.fits === false) {
          // Better to be told the sheet crops than to find out at the venue.
          notify(
            `Saved ${name}, but the drawing is ${Math.round(((reply.overBy ?? 1) - 1) * 100)}% larger than ` +
              `this sheet at that scale: use a bigger sheet or a smaller scale to see all of it.`,
          );
        } else {
          showStatus(`Saved ${name}`);
        }
      } else if (reply.reason) notify(reply.reason);
    } finally {
      setPrintBusy(false);
    }
  }, [doc, printBusy, printableLayers, printScale, printPaper, printLandscape, printSubtitle, printDrawnBy, printRevision, gear, gearIndex, notify, showStatus, planBackground, planIdentityFields, roomCeilingHeight]);

  /** Places a inventory item where it was dropped on the drawing. */
  const dropItem = useCallback(
    async (id: string, x: number, y: number) => {
      if (!doc?.editable) {
        notify('This plan is read-only, so items cannot be placed on it.');
        return;
      }
      const turn = placeTurnRef.current;
      const reply = (await api.inventoryPlace(
        id,
        x,
        y,
        placeOnParentId != null || turn
          ? { ...(placeOnParentId != null ? { allowOverlap: true } : {}), ...(turn ? { rotate: turn } : {}) }
          : undefined,
      )) as {
        ok: boolean;
        reason?: string;
        doc?: Doc;
        method?: string;
        created?: number[];
        overlaps?: Array<{ id: number; name: string; area: number; fraction: number }>;
        suggested?: { x: number; y: number };
      };
      if (reply.ok && reply.doc) {
        const name =
          inventoryRows.find((row) => row.id === id)?.name ??
          recentInventory.find((row) => row.id === id)?.name ??
          'item';
        rememberRecentInventory(id, name);
        setDoc(reply.doc as Doc);
        if (reply.created?.length) {
          setSelectedIds(reply.created);
          setSelection(null);
          void attachPlacedToParent(reply.created);
        }
        enterMode('inspect');
        setInspectorTab('properties');
        setSetupCompleted((current) => ({ ...current, insert: true }));
        // Keep the same SKU armed so drag and click share one keep-placing flow.
        setArmedInventoryId(id);
        dispatchTool({
          type: 'pick',
          choice: { kind: 'stamp', stamp: { what: 'inventory', id, name } },
        });
        showStatus(`${placeMethodStatus(reply.method)} · still armed: click or drag again`);
      } else if (reply.overlaps?.length) {
        const overlaps = reply.overlaps;
        const settle = {
          overlaps,
          suggested: reply.suggested,
          retry: async (opts: { allowOverlap?: boolean; nudge?: boolean }) => {
            setCollisionPending(null);
            const again = (await api.inventoryPlace(id, x, y, {
              ...(placeOnParentId != null ? { allowOverlap: true } : {}),
              ...(turn ? { rotate: turn } : {}),
              ...opts,
            })) as typeof reply;
            if (again.ok && again.doc) {
              setDoc(again.doc as Doc);
              if (again.created?.length) {
                setSelectedIds(again.created);
                setSelection(null);
                void attachPlacedToParent(again.created);
              }
              const name =
                inventoryRows.find((row) => row.id === id)?.name ??
                recentInventory.find((row) => row.id === id)?.name ??
                'item';
              rememberRecentInventory(id, name);
              // Same keep-placing flow as a clean drop: still armed afterwards.
              setArmedInventoryId(id);
              dispatchTool({
                type: 'pick',
                choice: { kind: 'stamp', stamp: { what: 'inventory', id, name } },
              });
              showStatus(
                `${settle.suggested ? 'Moved clear of' : 'Placed over'} ${overlaps[0]?.name ?? 'another item'} · ${
                  api.platform === 'darwin' ? '⌘Z' : 'Ctrl+Z'
                } to undo`,
                4200,
              );
            } else if (again.reason) notify(again.reason);
          },
        };
        // No confirm step: settle the overlap automatically (see applyToolEffect).
        await settle.retry(settle.suggested ? { nudge: true } : { allowOverlap: true });
      } else {
        notify(reply.reason ?? 'Could not place that item');
      }
    },
    [dispatchTool, doc, inventoryRows, notify, recentInventory, rememberRecentInventory, showStatus, attachPlacedToParent, placeOnParentId],
  );

  /**
   * Calculate → Lens: puts the projector at the computed throw in front of the
   * selected screen (or a new one at the head of the room), with a dimension.
   */
  const calculatorScreen = useMemo(() => {
    if (selectedId == null || !doc) return null;
    const owner = doc.scene.primitives.find((p) => p.selectId === selectedId && p.owner)?.owner;
    return owner && /screen|fast\s*fold|e-?z\s*fold|projection|led\s*wall|monitor|display/i.test(owner) ? owner : null;
  }, [doc, selectedId]);
  const calculatorScreenHint = calculatorScreen
    ? `Goes in front of the selected ${calculatorScreen}, facing it.`
    : 'Adds a screen at the head of the room, or select a screen first to aim at it.';
  const placeProjectionFromCalculator = useCallback(
    async (placement: ProjectionPlacement) => {
      if (!doc?.editable) {
        notify('This plan is read-only, so gear cannot be placed on it.');
        return;
      }
      const reply = (await api.placeProjection({
        screenNodeId: calculatorScreen ? selectedId : null,
        projectorName: placement.projectorName,
        body: placement.body,
        throwDistance: placement.throwDistance,
        screenWidth: placement.screenWidth,
        screenHeight: placement.screenHeight,
        aspectLabel: placement.aspectLabel,
      })) as { ok: boolean; reason?: string; note?: string; doc?: Doc; created?: number[]; primary?: number[] };
      if (!reply.ok || !reply.doc) {
        notify(reply.reason ?? 'Could not place the projector');
        return;
      }
      setDoc(reply.doc);
      const focus = reply.primary?.length ? reply.primary : reply.created;
      if (focus?.length) {
        setSelectedIds(focus);
        setSelection(null);
      }
      showStatus(`${reply.note ?? 'Placed the projector'} · ${api.platform === 'darwin' ? '⌘Z' : 'Ctrl+Z'} to undo`, 4200);
    },
    [calculatorScreen, doc, notify, selectedId, showStatus],
  );

  /** Places one gear-list line at the drop point without arming repeat placement. */
  const dropGear = useCallback(
    async (description: string, x: number, y: number) => {
      if (!doc?.editable) {
        notify('This plan is read-only, so gear cannot be placed on it.');
        return;
      }
      const turn = placeTurnRef.current;
      const baseOptions = {
        ...(placeOnParentId != null ? { allowOverlap: true } : {}),
        ...(turn ? { rotate: turn } : {}),
      };
      type GearReply = {
        ok: boolean;
        reason?: string;
        doc?: Doc;
        method?: string;
        created?: number[];
        overlaps?: Array<{ id: number; name: string; area: number; fraction: number }>;
        suggested?: { x: number; y: number };
      };
      let reply = (await api.placeGear(
        description,
        x,
        y,
        Object.keys(baseOptions).length ? baseOptions : undefined,
      )) as GearReply;
      let settledNote: string | null = null;
      if (!reply.ok && reply.overlaps?.length) {
        // No confirm step: settle the overlap automatically (see applyToolEffect).
        const nudge = Boolean(reply.suggested);
        settledNote = `${nudge ? 'Moved clear of' : 'Placed over'} ${reply.overlaps[0]?.name ?? 'another item'}`;
        reply = (await api.placeGear(description, x, y, {
          ...baseOptions,
          ...(nudge ? { nudge: true } : { allowOverlap: true }),
        })) as GearReply;
      }
      if (reply.ok && reply.doc) {
        setDoc(reply.doc as Doc);
        if (reply.created?.length) {
          setSelectedIds(reply.created);
          setSelection(null);
          void attachPlacedToParent(reply.created);
        }
        enterMode('inspect');
        setInspectorTab('properties');
        setSetupCompleted((current) => ({ ...current, insert: true }));
        dispatchTool({
          type: 'pick',
          choice: { kind: 'stamp', stamp: { what: 'gear', description } },
        });
        showStatus(
          settledNote
            ? `${settledNote} · ${api.platform === 'darwin' ? '⌘Z' : 'Ctrl+Z'} to undo`
            : `${placeMethodStatus(reply.method, description)} · still armed: click or drag again`,
        );
      } else {
        notify(reply.reason ?? `Could not place ${description}`);
      }
    },
    [dispatchTool, doc, notify, showStatus, attachPlacedToParent, placeOnParentId],
  );

  const moveSelection = useCallback(
    async (dx: number, dy: number, joined?: JoinedEnd[]) => {
      if (!selectedIds.length) return;
      // Walls that met the moved one at a corner stretch to stay joined.
      const stretch = joined?.map(({ nodeId, selectId, pointIndex, x, y }) => ({ nodeId, selectId, pointIndex, x, y }));
      applied(
        (await api.batch('move', selectedIds, dx, dy, { allowOverlap: true, stretch, withChairs: true })) as {
          ok: boolean;
          reason?: string;
          doc?: Doc;
        },
      );
    },
    [selectedIds, applied],
  );

  const deleteSelection = useCallback(async () => {
    if (!selectedIds.length) return;
    if (bulkDeleteWarning > 0 && selectedIds.length >= bulkDeleteWarning) {
      const confirmed = await api.confirm({
        title: 'Delete selection?',
        message: `Delete ${selectedIds.length} selected items?`,
        detail: 'This can be undone with Undo, but large deletions are hard to put back by hand.',
        confirmLabel: 'Delete',
        danger: true,
      });
      if (confirmed !== true) return;
    }
    const reply = (await api.batch('delete', selectedIds)) as { ok: boolean; reason?: string; doc?: Doc };
    applied(reply);
    if (reply.ok) {
      setSelectedIds([]);
      setSelection(null);
    }
  }, [selectedIds, applied, bulkDeleteWarning]);

  const duplicateSelection = useCallback(async () => {
    if (!selectedIds.length) return;
    const reply = (await api.batch('duplicate', selectedIds, FOOT, FOOT)) as {
      ok: boolean;
      reason?: string;
      doc?: Doc;
      created?: number[];
    };
    applied(reply);
  }, [selectedIds, applied]);

  const copyPlanSelection = useCallback(async () => {
    if (!selectedIds.length) return;
    const reply = await api.copyPlanObjects(selectedIds);
    if (!reply.ok) {
      if (reply.reason) notify(reply.reason);
      return;
    }
    const count = reply.count ?? selectedIds.length;
    const sourceName = reply.sourceName ?? doc?.name ?? 'plan';
    setPlanClipboard({ count, sourceName });
    showStatus(`Copied ${count} item${count === 1 ? '' : 's'} from ${sourceName}`);
  }, [doc?.name, notify, selectedIds, showStatus]);

  const pastePlanSelection = useCallback(async () => {
    if (!doc?.editable) return;
    const reply = await api.pastePlanObjects();
    applied(reply as { ok: boolean; reason?: string; doc?: Doc; created?: number[] });
    if (reply.ok) {
      if (!planClipboard && reply.text) {
        // Status may still be catching up after a tab switch — refresh badge.
        void api.planClipboardStatus().then((status) => {
          if (status.ok && status.count && status.sourceName) {
            setPlanClipboard({ count: status.count, sourceName: status.sourceName });
          }
        });
      }
      showStatus(`Pasted ${reply.text ?? 'copied items'}`);
    }
  }, [applied, doc?.editable, planClipboard, showStatus]);

  // Another plan window copied items: Paste here will insert them.
  useEffect(
    () =>
      api.onPlanClipboardChanged((status) => {
        setPlanClipboard({ count: status.count, sourceName: status.sourceName });
      }),
    [],
  );

  // A trackpad twist turns the plan view. macOS counts anticlockwise as
  // positive; the view counts clockwise, the way canvas and CSS do.
  const hasDoc = doc != null;
  useEffect(() => {
    if (view !== 'plan' || planView !== 'top' || !hasDoc) return;
    let twisted = false;
    return api.onRotateGesture?.((degrees) => {
      if (degrees) {
        twisted = true;
        turnView(-degrees, 'by');
        return;
      }
      // The fingers lifted: settle on a right angle if the twist ended near one.
      if (twisted) turnView(settleTwist(viewRotationRef.current));
      twisted = false;
    });
  }, [view, planView, hasDoc, turnView]);

  /** Window pixels to plan units, filled in by the plan canvas. */
  const clientToPlanRef = useRef<((clientX: number, clientY: number) => { x: number; y: number } | null) | null>(null);

  // Items dragged here from the plan in another window land where they were let go.
  useEffect(
    () =>
      api.onPlanDropObjects((drop) => {
        if (view !== 'plan' || !doc) {
          notify('Open a plan in this window first, then drag the items in again.');
          return;
        }
        if (!doc.editable) {
          notify('This plan is read-only, so items cannot be dropped into it.');
          return;
        }
        const at = clientToPlanRef.current?.(drop.clientX, drop.clientY) ?? undefined;
        void api.pastePlanObjects(at).then((reply) => {
          applied(reply as { ok: boolean; reason?: string; doc?: Doc; created?: number[] });
          if (reply.ok) {
            showStatus(
              `Copied ${drop.count} item${drop.count === 1 ? '' : 's'} from ${drop.sourceName}`,
            );
          }
        });
      }),
    [applied, doc, notify, showStatus, view],
  );

  /** A selection drag let go outside this window: offer it to the plan window there. */
  const dragSelectionOut = useCallback(
    (screenX: number, screenY: number) => {
      if (!selectedIds.length) return;
      void api.dropSelectionOnWindow(selectedIds, screenX, screenY).then((reply) => {
        if (!reply.ok && reply.reason) notify(reply.reason);
      });
    },
    [notify, selectedIds],
  );

  const openPlanBeside = useCallback(
    async (kind: 'open' | 'new' | 'empty', path?: string) => {
      if (!(await commitTextEditingRef.current(false))) return false;
      try {
        const reply = await api.openBeside(kind, path);
        if (!reply.ok && !reply.cancelled && reply.reason) notify(reply.reason);
        return reply.ok;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return false;
      }
    },
    [notify],
  );

  const focusOtherPlanWindow = useCallback(async () => {
    const windows = await api.planWindows();
    if (windows.length < 2) {
      notify('Only one plan window is open. Use Open plan beside to add another.');
      return;
    }
    const here = windows.findIndex((w) => w.current);
    const next = windows[(here + 1) % windows.length];
    if (next) await api.focusPlanWindow(next.windowId);
  }, [notify]);

  /** Moves the calculator into a window of its own, beside this one. */
  const popOutCalculator = useCallback(() => {
    const extent = doc?.scene.roomExtent;
    void api.popOutCalculator(
      calculatorQuery(
        unitSystem,
        extent ? extent.maxX - extent.minX : undefined,
        extent ? extent.maxY - extent.minY : undefined,
        darkMode ? 'dark' : 'light',
      ),
    );
    closeOverlay('calculator');
  }, [closeOverlay, darkMode, doc?.scene.roomExtent, unitSystem]);

  const groupPlanSelection = useCallback(async () => {
    if (!doc?.editable || selectedIds.length < 2) return;
    const reply = await api.groupPlanObjects(selectedIds);
    if (!reply.ok) {
      if (reply.reason) notify(reply.reason);
      return;
    }
    if (reply.doc) setDoc(reply.doc as Doc);
    showStatus(reply.text ?? 'Grouped');
  }, [doc?.editable, notify, selectedIds, showStatus]);

  const ungroupPlanSelection = useCallback(async () => {
    if (!doc?.editable || !selectedIds.length) return;
    const reply = await api.ungroupPlanObjects(selectedIds);
    if (!reply.ok) {
      if (reply.reason) notify(reply.reason);
      return;
    }
    if (reply.doc) setDoc(reply.doc as Doc);
    showStatus(reply.text ?? 'Ungrouped');
  }, [doc?.editable, notify, selectedIds, showStatus]);

  // Drop selected ids the current plan no longer has (deleted, undone, or a
  // different plan), so a stale id can never block a group move or edit.
  useEffect(() => {
    if (!doc || !selectedIds.length) return;
    const present = new Set<number>();
    for (const p of doc.scene.primitives) {
      if (p.selectId != null) present.add(p.selectId);
      if (p.nodeId != null) present.add(p.nodeId);
    }
    if (selectedIds.every((id) => present.has(id))) return;
    setSelectedIds((current) => current.filter((id) => present.has(id)));
  }, [doc, selectedIds]);

  const selectedTableIds = useMemo(() => {
    if (!doc || !selectedIds.length) return [] as number[];
    return selectedIds.filter((id) => {
      const prim = doc.scene.primitives.find((p) => (p.selectId || p.nodeId) === id);
      const name = prim?.owner || prim?.cls || '';
      return classifySelectionKind([name]) === 'table';
    });
  }, [doc, selectedIds]);

  const applyTableSeats = useCallback(async (requestedSeats?: number) => {
    if (!doc?.editable || !selectedTableIds.length) return;
    const seats = Math.round(Number(requestedSeats ?? tableSeatsDraft));
    if (!(seats >= 0 && seats <= 24)) {
      notify('Chairs per table must be 0–24');
      return;
    }
    const standoff = tableChairGapDraft.trim()
      ? parseLength(tableChairGapDraft, unitSystem)
      : null;
    if (tableChairGapDraft.trim() && !(standoff != null && standoff > 0)) {
      notify('Enter a valid chair gap');
      return;
    }
    const reply = (await api.setTableSeats({
      tableIds: selectedTableIds,
      seats,
      standoff: standoff ?? undefined,
    })) as { ok: boolean; reason?: string; doc?: Doc; text?: string };
    applied(reply);
    if (reply.ok) showStatus(reply.text ?? `Set ${seats} chairs`, 3500);
    else if (reply.reason) notify(reply.reason);
  }, [
    applied,
    doc?.editable,
    notify,
    selectedTableIds,
    showStatus,
    tableChairGapDraft,
    tableSeatsDraft,
    unitSystem,
  ]);

  const nudgeTableSeats = useCallback(
    (delta: number) => {
      const current = Number(tableSeatsDraft);
      const next = Math.max(0, Math.min(24, Math.round((Number.isFinite(current) ? current : 0) + delta)));
      setTableSeatsDraft(String(next));
      void applyTableSeats(next);
    },
    [applyTableSeats, tableSeatsDraft],
  );

  const applyTableAutoNumber = useCallback(async () => {
    if (!doc?.editable || !selectedTableIds.length) return;
    const start = Math.max(1, Math.round(Number(tableNumberStartDraft) || 1));
    const padWidth = Math.max(0, Math.min(6, Math.round(Number(tableNumberPadDraft) || 0)));
    const reply = (await api.autoNumberTables({
      tableIds: selectedTableIds,
      start,
      order: tableNumberOrder,
      prefix: tableNumberPrefixDraft.trim() || undefined,
      suffix: tableNumberSuffixDraft.trim() || undefined,
      padWidth: padWidth > 0 ? padWidth : undefined,
    })) as { ok: boolean; reason?: string; doc?: Doc; text?: string; created?: number[] };
    applied(reply);
    if (reply.ok) {
      if (reply.created?.length) setSelectedIds(reply.created);
      showStatus(reply.text ?? 'Numbered tables', 3500);
    } else if (reply.reason) notify(reply.reason);
  }, [
    applied,
    doc?.editable,
    notify,
    selectedTableIds,
    showStatus,
    tableNumberOrder,
    tableNumberStartDraft,
    tableNumberPrefixDraft,
    tableNumberSuffixDraft,
    tableNumberPadDraft,
  ]);

  const applyTableSpacing = useCallback(async () => {
    if (!doc?.editable || selectedTableIds.length < 2) return;
    const spacing = parseLength(tableSpacingDraft, unitSystem);
    if (!(spacing != null && spacing > 0)) {
      notify('Enter a valid table spacing');
      return;
    }
    const reply = (await api.spaceTables({
      tableIds: selectedTableIds,
      spacingX: spacing,
      spacingY: spacing,
      order: tableNumberOrder,
    })) as { ok: boolean; reason?: string; doc?: Doc; text?: string };
    applied(reply);
    if (reply.ok) showStatus(reply.text ?? 'Spaced tables', 3500);
    else if (reply.reason) notify(reply.reason);
  }, [
    applied,
    doc?.editable,
    notify,
    selectedTableIds,
    showStatus,
    tableNumberOrder,
    tableSpacingDraft,
    unitSystem,
  ]);

  /** Rectangular array — columns × rows with optional centre-to-centre gaps. */
  const arraySelectionGrid = useCallback(async () => {
    if (selectedIds.length !== 1 || !selection) {
      notify('Select one item to array');
      return;
    }
    if (selection.nodeId !== selectedIds[0]) return;
    const columns = Math.floor(Number(arrayColsDraft));
    const rows = Math.floor(Number(arrayRowsDraft));
    if (!(columns >= 1 && rows >= 1) || columns * rows < 2) {
      notify('Enter columns and rows whose product is at least 2');
      return;
    }
    if (columns * rows > 200) {
      notify('Array is capped at 200. Use the seating planner for full-room fills');
      return;
    }
    const gapX = arrayGapXDraft.trim() ? parseLength(arrayGapXDraft, unitSystem) : null;
    const gapY = arrayGapYDraft.trim() ? parseLength(arrayGapYDraft, unitSystem) : null;
    if (arrayGapXDraft.trim() && !(gapX != null && gapX > 0)) {
      notify('Enter a valid gap X');
      return;
    }
    if (arrayGapYDraft.trim() && !(gapY != null && gapY > 0)) {
      notify('Enter a valid gap Y');
      return;
    }
    // 1-row / 1-col with a direction uses the legacy 1D repeat when gaps are default.
    if (
      (rows === 1 || columns === 1) &&
      !arrayGapXDraft.trim() &&
      !arrayGapYDraft.trim() &&
      (arrayDirection === 'left' || arrayDirection === 'up')
    ) {
      const count = rows === 1 ? columns : rows;
      const reply = (await api.repeatAcross(selection.nodeId, count, arrayDirection)) as {
        ok: boolean;
        reason?: string;
        doc?: Doc;
        created?: number[];
      };
      applied(reply);
      if (reply.ok) {
        enterMode('inspect');
        setInspectorTab('properties');
        setSetupCompleted((current) => ({ ...current, repeat: true }));
        const n = reply.created?.length ?? count;
        setSelectedIds(reply.created ?? selectedIds);
        showStatus(`Arrayed ${arrayDirection} ×${count} · ${n} selected`);
      }
      return;
    }
    const reply = (await api.arrayGrid(
      selection.nodeId,
      columns,
      rows,
      gapX,
      gapY,
    )) as {
      ok: boolean;
      reason?: string;
      doc?: Doc;
      created?: number[];
    };
    applied(reply);
    if (reply.ok) {
      enterMode('inspect');
      setInspectorTab('properties');
      setSetupCompleted((current) => ({ ...current, repeat: true }));
      const n = reply.created?.length ?? columns * rows;
      setSelectedIds(reply.created ?? selectedIds);
      showStatus(`Arrayed ${columns} × ${rows} · ${n} selected`);
    }
  }, [
    selectedIds,
    selection,
    arrayColsDraft,
    arrayRowsDraft,
    arrayGapXDraft,
    arrayGapYDraft,
    arrayDirection,
    unitSystem,
    applied,
    notify,
    showStatus,
  ]);

  const applyWallSetback = useCallback(async () => {
    if (!selectedIds.length || !doc?.editable) {
      notify('Select items to space from a wall');
      return;
    }
    const distance = parseLength(wallSetbackDraft, unitSystem);
    if (!(distance != null && distance >= 0)) {
      notify(unitSystem === 'metric' ? 'Enter a distance (for example 0.6m)' : "Enter a distance (for example 2')");
      return;
    }
    const reply = (await api.setbackFromWall(selectedIds, distance, {
      mode: wallSetbackMode,
      faceWall: wallSetbackFace && selectedIds.length === 1,
    })) as { ok: boolean; reason?: string; doc?: Doc };
    applied(reply);
    if (reply.ok) {
      showStatus(
        wallSetbackMode === 'group'
          ? `Moved group ${formatLength(distance, unitSystem)} from wall`
          : `Set ${selectedIds.length} item${selectedIds.length === 1 ? '' : 's'} ${formatLength(distance, unitSystem)} from wall`,
        3500,
      );
    }
  }, [
    selectedIds,
    doc?.editable,
    wallSetbackDraft,
    wallSetbackMode,
    wallSetbackFace,
    unitSystem,
    applied,
    notify,
    showStatus,
  ]);

  const reorderSelection = useCallback(
    async (to: 'bring-to-front' | 'send-to-back') => {
      if (!selectedIds.length) return;
      applied((await api.batch(to, selectedIds)) as { ok: boolean; reason?: string; doc?: Doc });
    },
    [selectedIds, applied],
  );

  const rotateSelection = useCallback(
    async (degrees: number) => {
      if (!selectedIds.length) return;
      applied((await api.batch('rotate', selectedIds, degrees, 0, { withChairs: true })) as { ok: boolean; reason?: string; doc?: Doc });
    },
    [selectedIds, applied],
  );

  /** Chairs that follow the selected tables, so a drag shows them moving too. */
  const [followIds, setFollowIds] = useState<number[]>([]);
  useEffect(() => {
    if (!selectedIds.length || !doc) {
      setFollowIds((current) => (current.length ? [] : current));
      return;
    }
    let live = true;
    void api.chairsOfTables(selectedIds).then((ids) => {
      if (live) setFollowIds((current) => (current.length === ids.length && current.every((id, i) => id === ids[i]) ? current : ids));
    });
    return () => {
      live = false;
    };
  }, [selectedIds, doc]);

  /** Option/Alt-drag in 3D: a copy lands where the drag ends, chairs and all. */
  const copySelectionBy = useCallback(
    async (dx: number, dy: number) => {
      if (!selectedIds.length) return;
      const ids = [...new Set([...selectedIds, ...followIds])];
      const reply = (await api.batch('duplicate', ids, dx, dy)) as { ok: boolean; reason?: string; doc?: Doc; created?: number[] };
      applied(reply);
    },
    [selectedIds, followIds, applied],
  );

  /** Hand-set heights for the 3D view, read back after every plan change. */
  const [elevations3d, setElevations3d] = useState<ReadonlyMap<number, number>>(() => new Map());
  useEffect(() => {
    if (planView === 'top' || !doc) return;
    let live = true;
    void api.elevationOverrides().then((rows) => {
      if (!live) return;
      setElevations3d((current) => {
        const next = new Map(rows.map((row) => [row.id, row.elevation] as const));
        if (next.size === current.size && [...next].every(([id, e]) => current.get(id) === e)) return current;
        return next;
      });
    });
    return () => {
      live = false;
    };
  }, [planView, doc]);

  /** Where lights are pointed, read back after every plan change (3D beams). */
  const [aims3d, setAims3d] = useState<ReadonlyMap<number, { x: number; y: number; z: number }>>(() => new Map());
  useEffect(() => {
    if (planView !== '3d' || !doc) return;
    let live = true;
    void api.aims().then((rows) => {
      if (!live) return;
      setAims3d((current) => {
        const next = new Map(rows.map((r) => [r.id, { x: r.x, y: r.y, z: r.z }] as const));
        const same =
          next.size === current.size &&
          [...next].every(([id, a]) => {
            const b = current.get(id);
            return !!b && b.x === a.x && b.y === a.y && b.z === a.z;
          });
        return same ? current : next;
      });
    });
    return () => {
      live = false;
    };
  }, [planView, doc]);

  /** Heights along cable runs that climb a truss or drop from gear (3D only). */
  const [cableRises3d, setCableRises3d] = useState<ReadonlyMap<number, readonly number[]>>(() => new Map());
  useEffect(() => {
    if (planView !== '3d' || !doc) return;
    let live = true;
    void api.cableRises().then((rows) => {
      if (!live) return;
      setCableRises3d((current) => {
        const same = rows.length === current.size && rows.every((r) => current.get(r.id)?.join() === r.z.join());
        return same ? current : new Map(rows.map((r) => [r.id, r.z] as const));
      });
    });
    return () => {
      live = false;
    };
  }, [planView, doc]);

  /** Point lights from the 3D view: one undo step. */
  const aimInThreeD = useCallback(
    async (ids: number[], target: { x: number; y: number; z: number } | null) => {
      if (!doc?.editable || !ids.length) return;
      applied(await api.setAim(ids, target));
    },
    [doc?.editable, applied],
  );

  /** Raise or lower items from the 3D view: one undo step for the lot. */
  const liftInThreeD = useCallback(
    async (ids: number[], elevation: number | null) => {
      if (!doc?.editable || !ids.length) return;
      const reply = await api.setElevations(ids, elevation);
      if (!reply.ok) notify(reply.reason ?? 'Could not set height');
      else {
        if (reply.doc) setDoc(reply.doc as Doc);
        showStatus(reply.note ?? 'Height saved', 2400);
      }
    },
    [doc?.editable, notify, showStatus],
  );

  /* ── Floors ─────────────────────────────────────────────────────────── */
  const [floorsInfo, setFloorsInfo] = useState<FloorsInfo>(EMPTY_FLOORS);
  const [floorsOpen, setFloorsOpen] = useState(false);
  const refreshFloors = useCallback(async () => {
    const next = await api.floors();
    setFloorsInfo((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    return next;
  }, []);
  useEffect(() => {
    if (!doc) {
      setFloorsInfo(EMPTY_FLOORS);
      return;
    }
    void refreshFloors();
  }, [doc, refreshFloors]);
  const multiFloor = floorsInfo.floors.length > 1;
  /** Items on other floors: faded and not pickable on the 2D plan. */
  const otherFloorSet = useMemo(() => new Set(otherFloorIds(floorsInfo)), [floorsInfo]);
  const floorFocusIds = useMemo(() => {
    if (!otherFloorSet.size || !doc) return isolationFocusIds;
    const base = isolationFocusIds ?? [...new Set(doc.scene.primitives.map((p) => p.selectId || p.nodeId))];
    return base.filter((id) => !otherFloorSet.has(id));
  }, [otherFloorSet, isolationFocusIds, doc]);
  const floorBase = useMemo(() => floorBases(floorsInfo), [floorsInfo]);

  const activeFloorName = floorsInfo.floors.find((f) => f.id === floorsInfo.active)?.name ?? '';
  const floorArea = useMemo(() => {
    const f = floorsInfo.floors.find((x) => x.id === floorsInfo.active);
    return multiFloor && f?.area ? { ...f.area, label: f.name } : null;
  }, [floorsInfo, multiFloor]);
  const switchFloor = useCallback(
    async (key: string | number) => {
      const reply = await api.setActiveFloor(key);
      if (!reply.ok) {
        notify(reply.reason ?? 'No such floor');
        return;
      }
      const next = await refreshFloors();
      const away = new Set(otherFloorIds(next));
      setSelectedIds((ids) => (ids.some((id) => away.has(id)) ? ids.filter((id) => !away.has(id)) : ids));
      showStatus(reply.note ?? 'Floor changed', 2000);
    },
    [notify, refreshFloors, showStatus],
  );
  const stepFloor = useCallback(
    (dir: 1 | -1) => {
      const floors = floorsInfo.floors;
      if (floors.length < 2) {
        showStatus('This plan has one floor. Add one from View → Floors.', 3000);
        return;
      }
      const at = floors.findIndex((f) => f.id === floorsInfo.active);
      const next = floors[Math.max(0, Math.min(floors.length - 1, at + dir))];
      if (next && next.id !== floorsInfo.active) void switchFloor(next.id);
    },
    [floorsInfo, showStatus, switchFloor],
  );
  const editFloor = useCallback(
    async (edit: Parameters<typeof api.editFloors>[0]) => {
      if (!doc?.editable) return;
      const reply = await api.editFloors(edit);
      if (!reply.ok) {
        notify(reply.reason ?? 'Could not change floors');
        return;
      }
      if (reply.doc) setDoc(reply.doc as Doc);
      await refreshFloors();
      if (edit.op === 'add') setFloorsOpen(true);
      showStatus(reply.note ?? 'Floors updated', 2600);
    },
    [doc?.editable, notify, refreshFloors, showStatus],
  );
  const addFloorLink = useCallback(
    async (kind: 'stair' | 'elevator') => {
      if (!doc?.editable) return;
      if (floorsInfo.floors.length < 2) {
        showStatus('Add a second floor first.', 2600);
        return;
      }
      const box = doc.scene.roomExtent ?? doc.scene.extent;
      const x = box ? (box.minX + box.maxX) / 2 : 0;
      const y = box ? (box.minY + box.maxY) / 2 : 0;
      const reply = await api.addFloorLink({ kind, x, y });
      applied(reply as { ok: boolean; reason?: string; doc?: Doc; created?: number[] });
      if (reply.ok) {
        await refreshFloors();
        showStatus(`${reply.note ?? 'Added'}. Drag it into place; turn it with R.`, 4200);
      }
    },
    [doc, floorsInfo.floors.length, applied, refreshFloors, showStatus],
  );
  const moveSelectionToFloor = useCallback(
    async (key: string) => {
      if (!doc?.editable || !selectedIds.length) return;
      const reply = await api.assignFloor(selectedIds, key);
      if (!reply.ok) {
        notify(reply.reason ?? 'Could not move to that floor');
        return;
      }
      if (reply.doc) setDoc(reply.doc as Doc);
      await refreshFloors();
      showStatus(reply.note ?? 'Moved', 2600);
    },
    [doc?.editable, selectedIds, notify, refreshFloors, showStatus],
  );
  const setFloorArea = useCallback(
    (id: string, fromSelection: boolean) => {
      if (!doc) return;
      if (!fromSelection) {
        void editFloor({ op: 'update', floor: id, area: null });
        return;
      }
      const ids = new Set(selectedIds);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of doc.scene.primitives) {
        if (!ids.has(p.selectId || p.nodeId)) continue;
        for (let i = 0; i + 1 < p.pts.length; i += 2) {
          minX = Math.min(minX, p.pts[i]!);
          maxX = Math.max(maxX, p.pts[i]!);
          minY = Math.min(minY, p.pts[i + 1]!);
          maxY = Math.max(maxY, p.pts[i + 1]!);
        }
      }
      if (!Number.isFinite(minX)) return;
      void editFloor({ op: 'update', floor: id, area: { x: minX, y: minY, width: maxX - minX, height: maxY - minY } });
    },
    [doc, selectedIds, editFloor],
  );

  /** Changes the "turn while placing" angle and turns the piece just placed to match. */
  const turnWhilePlacing = useCallback(
    (delta: number) => {
      const next = (((placeTurnRef.current + delta) % 360) + 360) % 360;
      placeTurnRef.current = next;
      setPlaceTurn(next);
      if (selectedIds.length) void rotateSelection(delta);
      showStatus(
        next === 0
          ? 'Placing square · R turns 15°, [ ] turn 90°'
          : `Placing turned ${next}° · R / Shift+R turn 15°, [ ] turn 90°`,
        3200,
      );
    },
    [selectedIds.length, rotateSelection, showStatus],
  );

  const rotateEachSelection = useCallback(
    async (degrees: number) => {
      if (!selectedIds.length) return;
      const reply = (await api.batch('rotate-each', selectedIds, degrees)) as {
        ok: boolean;
        reason?: string;
        doc?: Doc;
      };
      applied(reply);
      if (reply.ok) {
        showStatus(
          `Rotated ${selectedIds.length.toLocaleString()} piece${selectedIds.length === 1 ? '' : 's'} in place by ${degrees}°`,
          2800,
        );
      }
    },
    [selectedIds, applied, showStatus],
  );

  const orientSelection = useCallback(
    async (degrees: number) => {
      if (!selectedIds.length) return;
      const reply = (await api.batch('orient', selectedIds, degrees)) as {
        ok: boolean;
        reason?: string;
        doc?: Doc;
      };
      applied(reply);
      if (reply.ok) {
        showStatus(
          `Set facing of ${selectedIds.length.toLocaleString()} piece${selectedIds.length === 1 ? '' : 's'} to ${degrees}°`,
          2800,
        );
      }
    },
    [selectedIds, applied, showStatus],
  );

  const rotateByDraft = useCallback(
    (raw?: number) => {
      const degrees = Number(raw ?? rotationDraft);
      if (!Number.isFinite(degrees) || Math.abs(degrees) > 3600) {
        notify('Enter a rotation between −3600° and 3600°.');
        return;
      }
      if (degrees === 0) return;
      void rotateSelection(degrees);
    },
    [rotationDraft, rotateSelection, notify],
  );

  const rotateEachByDraft = useCallback(
    (raw?: number) => {
      const degrees = Number(raw ?? facingDraft);
      if (!Number.isFinite(degrees) || Math.abs(degrees) > 3600) {
        notify('Enter a rotation between −3600° and 3600°.');
        return;
      }
      if (degrees === 0) return;
      void rotateEachSelection(degrees);
    },
    [facingDraft, rotateEachSelection, notify],
  );

  const flipSelection = useCallback(
    async (axis: 'horizontal' | 'vertical') => {
      if (!selectedIds.length) return;
      applied(
        (await api.batch(axis === 'horizontal' ? 'flip-horizontal' : 'flip-vertical', selectedIds)) as {
          ok: boolean;
          reason?: string;
          doc?: Doc;
        },
      );
    },
    [selectedIds, applied],
  );

  /** Reopens Build a stage with the plan's saved stage build. */
  const editStage = useCallback(async () => {
    if (!doc) return;
    const model = await api.planModel();
    const build = model?.stage?.build ?? null;
    if (!build) {
      notify('No saved stage build to edit — use Build stage');
      return;
    }
    if (model?.stage?.widthFt != null && model.stage.depthFt != null) {
      // Rebuild in place. The builder takes the stage's centre line and its
      // FRONT edge (decks run from y to y + depth), so hand it those — the
      // average of one outline's points put the front edge at the old centre
      // and the stage jumped half its depth.
      let best: { minX: number; maxX: number; minY: number; area: number } | null = null;
      for (const prim of doc.scene.primitives) {
        if (!/stage/i.test(prim.owner || '') || !prim.pts?.length) continue;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (let i = 0; i + 1 < prim.pts.length; i += 2) {
          minX = Math.min(minX, prim.pts[i]!);
          maxX = Math.max(maxX, prim.pts[i]!);
          minY = Math.min(minY, prim.pts[i + 1]!);
          maxY = Math.max(maxY, prim.pts[i + 1]!);
        }
        const area = (maxX - minX) * (maxY - minY);
        if (Number.isFinite(area) && (!best || area > best.area)) best = { minX, maxX, minY, area };
      }
      if (best) setStageRebuildOrigin({ x: (best.minX + best.maxX) / 2, y: best.minY });
    }
    setStageRebuild(build);
    setBuildStageOpen(true);
  }, [doc, notify]);

  const arrangeSelection = useCallback(
    async (mode: ArrangeMode) => {
      if (selectedIds.length < 2) return;
      applied((await api.arrange(mode, selectedIds)) as { ok: boolean; reason?: string; doc?: Doc });
    },
    [selectedIds, applied],
  );

  const applyColor = useCallback(
    async (hex = colorDraft) => {
      if (!selectedIds.length) return;
      const color = hexToColorRef(hex);
      if (color == null) {
        notify('Choose a valid six-digit color.');
        return;
      }
      setColorDraft(hex);
      applied(
        (await api.batch('recolor', selectedIds, color)) as {
          ok: boolean;
          reason?: string;
          doc?: Doc;
        },
      );
    },
    [selectedIds, colorDraft, applied, notify],
  );

  const undo = useCallback(async () => {
    const next = (await api.undo()) as Doc | null;
    if (next) {
      // Keep the selection: ids survive undo and redo, so the thing just moved
      // stays selected (as in Figma or Vectorworks) and can be nudged again.
      // Ids the plan no longer has are dropped by the effect below.
      setDoc(next);
      setSelection(null);
    }
  }, []);

  /**
   * Reload gear and shapes. Room Viewer plans name most tables, chairs and a
   * lot of gear without drawing them; the outline comes from the shape
   * libraries. This reads those again and redraws, then says what is still
   * missing, so a plan with blank spots can be fixed without reopening it.
   */
  const reloadGear = useCallback(
    async (redrawOnly = false) => {
      const result = await api.reloadShapes({ redrawOnly });
      if (result.doc) setDoc(result.doc as Doc);
      if (redrawOnly || !result.doc) {
        if (!redrawOnly) showStatus(`Reloaded ${result.shapes.toLocaleString()} library shapes.`, 4000);
        return;
      }
      const missing = result.unresolved;
      if (!missing.length) {
        showStatus(`Reloaded ${result.shapes.toLocaleString()} library shapes. Every item on the plan is drawn.`, 4000);
        return;
      }
      const total = missing.reduce((n, item) => n + item.count, 0);
      const names = missing
        .slice(0, 4)
        .map((item) => (item.count > 1 ? `${item.name} ×${item.count}` : item.name))
        .join(', ');
      const more = missing.length > 4 ? ` and ${missing.length - 4} more` : '';
      notify(
        `${total} ${total === 1 ? 'item is' : 'items are'} still not in any shape library: ${names}${more}. ` +
          (total === 1
            ? 'It shows as a dashed box. Add the Room Viewer library that has it (Inventory → Add gear), then reload.'
            : 'They show as dashed boxes. Add the Room Viewer library that has them (Inventory → Add gear), then reload.'),
      );
    },
    [notify, showStatus],
  );

  useEffect(() => api.onShapesReloaded(() => void reloadGear(true)), [reloadGear]);

  const redo = useCallback(async () => {
    const next = (await api.redo()) as Doc | null;
    if (next) {
      // Keep the selection: ids survive undo and redo, so the thing just moved
      // stays selected (as in Figma or Vectorworks) and can be nudged again.
      // Ids the plan no longer has are dropped by the effect below.
      setDoc(next);
      setSelection(null);
    }
  }, []);

  const fixShow = useCallback(async () => {
    if (!doc?.editable) {
      notify('This file is open read-only, so it cannot be fixed.');
      return;
    }
    if (!(await commitTextEditing(false))) return;
    const reply = await api.fixShow();
    const changes = reply.changes ?? [];
    const summary = changes.length
      ? `${changes.length} fix${changes.length === 1 ? '' : 'es'}: ${[...new Set(changes)].slice(0, 3).join('; ')}${changes.length > 3 ? '…' : ''}`
      : 'Nothing needed fixing in the file. Drape, lifts, lights and decks are already read correctly in 3D.';
    if (reply.cancelled) {
      notify(changes.length ? `Not saved. ${summary} Undo to take them back.` : summary);
      return;
    }
    if (reply.ok && reply.doc) {
      const nextDoc = reply.doc as Doc;
      setDoc(nextDoc);
      showStatus(`Saved ${reply.path?.split(/[\\/]/).pop()}`);
      notify(`Fixed copy saved. ${summary}`);
    } else if (reply.reason) {
      notify(reply.reason);
    }
  }, [commitTextEditing, doc, notify, showStatus]);

  const save = useCallback(
    async (saveAs: boolean) => {
      if (!doc?.editable) {
        setError('This file is open read-only, so it cannot be saved.');
        window.setTimeout(() => setError(null), 4200);
        return;
      }
      if (!(await commitTextEditing(false))) return;
      const reply = await api.save(saveAs);
      if (reply.cancelled) return;
      if (reply.ok && reply.doc) {
        const nextDoc = reply.doc as Doc;
        if (saveAs && nextDoc.path !== doc.path) {
          setPlanTabs((current) => current.filter((tab) => tab.path !== doc.path));
        }
        setDoc(nextDoc);
        setSaveConflict(null);
        showStatus(`Saved ${reply.path?.split(/[\\/]/).pop()}`);
        if (reply.warning) notify(reply.warning);
      } else if (reply.conflict) {
        setError(null);
        setSaveConflict(
          reply.reason ?? 'The plan changed outside VenueDraft. Your version was not overwritten.',
        );
      } else if (reply.reason) {
        notify(reply.reason);
      }
    },
    [commitTextEditing, doc, notify, showStatus],
  );

  useEffect(() => {
    if (!doc || !selectedIds.length) {
      setStackSet(null);
      return;
    }
    // Huge multi-selects are almost never a digital stack — skip the IPC.
    if (selectedIds.length > 24) {
      setStackSet(null);
      return;
    }
    let live = true;
    void api.linkedSet(selectedIds).then((rows) => {
      if (!live) return;
      setStackSet(rows.length >= 2 ? rows : null);
    });
    return () => {
      live = false;
    };
  }, [doc, doc?.revision, selectedIds]);

  /** True while Transform scrub labels are dragging — don't clobber drafts from selectionInfo. */
  const transformScrubbingRef = useRef(false);
  /** True while a Properties text/number field is focused — keep mid-edit drafts. */
  const propertiesEditingRef = useRef(false);

  useEffect(() => {
    if (selectedId == null) {
      setSelection(null);
      return;
    }
    let live = true;
    const wanted = selectedId;
    api
      .selectionInfo(selectedId)
      .then((info) => {
        if (!live || wanted !== selectedId) return;
        setSelection(info as Selection | null);
        // While scrubbing Transform fields or typing in Properties, keep live drafts.
        // selection still updates so the canvas can reflect commits.
        if (transformScrubbingRef.current || propertiesEditingRef.current) return;
        // Typography changes refresh the document while the inline editor may
        // still hold uncommitted wording. Never replace that live draft with
        // the last saved text just because Bold/Size/Color was clicked.
        if (textEditingId !== wanted) setLabelDraft(info?.text ?? info?.name ?? '');
        setSizeDraft(
          info
            ? {
                width: formatLength(info.widthUnits, unitSystem),
                height: formatLength(info.heightUnits, unitSystem),
              }
            : { width: '', height: '' },
        );
        setPositionDraft(
          info
            ? {
                x: formatLength(info.x, unitSystem),
                y: formatLength(info.y, unitSystem),
              }
            : { x: '', y: '' },
        );
        setAngleAbsoluteDraft(
          info?.angleDegrees != null && Number.isFinite(info.angleDegrees)
            ? String(info.angleDegrees)
            : '',
        );
        if (info && /shape/i.test(info.cls) && info.name) {
          void api.selectionElevation(info.nodeId).then((elev) => {
            if (
              !live ||
              wanted !== selectedId ||
              transformScrubbingRef.current ||
              propertiesEditingRef.current
            ) {
              return;
            }
            if (!elev) {
              setElevationKey(null);
              setElevationDraft('');
              return;
            }
            setElevationKey(elev.key);
            setElevationDraft(
              elev.elevation != null && Number.isFinite(elev.elevation) && elev.elevation > 0
                ? formatLength(elev.elevation, unitSystem)
                : '',
            );
          });
        } else {
          setElevationKey(null);
          setElevationDraft('');
        }
        if (info?.color != null) setColorDraft(colorRefToHex(info.color));
        if (info?.textStyle) {
          setTextStyleDraft(info.textStyle);
          setTextSizeDraft(String(Math.round(info.textStyle.size * 10) / 10));
          setTextRotationDraft(String(Math.round(info.textStyle.angleDegrees * 10) / 10));
        }
        const dim = (info as Selection | null)?.dimension;
        if (dim) {
          setDimLengthDraft(formatLength(dim.length, unitSystem));
          setDimAngleDraft(String(Math.round(dim.angleDegrees * 10) / 10));
          setDimScaleDraft('');
        } else {
          setDimLengthDraft('');
          setDimAngleDraft('');
          setDimScaleDraft('');
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [selectedId, doc, unitSystem, textEditingId]);

  // Banquet stamps deliberately select the linked table-and-chairs set. That
  // is a multi-selection, so `selectedId` is null even though there is exactly
  // one actionable table. Read that table directly instead of falling back to
  // the global chair default shown by the old Properties workflow.
  //
  // Several tables (a stamped bank) read the same way: the count most of them
  // carry. Leaving the global default there showed "Chairs per table 10" over
  // a row of six-tops, one Redistribute away from re-seating all of them.
  useEffect(() => {
    if (!selectedTableIds.length) return;
    const tableIds = selectedTableIds.slice(0, 60);
    let live = true;
    void Promise.all(tableIds.map((id) => api.selectionInfo(id).catch(() => null)))
      .then((infos) => {
        if (!live) return;
        const tally = new Map<number, number>();
        for (const info of infos) {
          const n = (info as { chairsAround?: unknown } | null)?.chairsAround;
          if (typeof n === 'number') tally.set(n, (tally.get(n) ?? 0) + 1);
        }
        let best: number | undefined;
        for (const [n, hits] of tally) if (best == null || hits > tally.get(best)!) best = n;
        if (best != null && !propertiesEditingRef.current) setTableSeatsDraft(String(best));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [doc?.revision, selectedTableIds]);

  /** Set by a Layers list click: keep that list in front so the next row is one click away. */
  const keepPaneOnSelectRef = useRef(false);
  useEffect(() => {
    // Clicking an object asks to see its properties. A placement selecting
    // what it just created does not: the panel being placed from is the one
    // in use, and pulling it away mid-run took the label field out from under
    // whatever was being typed into it. Nor does a row in the Layers list.
    if (keepPaneOnSelectRef.current) {
      keepPaneOnSelectRef.current = false;
      return;
    }
    if (openPropertiesOnSelect && opensProperties(selectedIds.length, tool)) {
      setInspectorTab('properties');
    }
  }, [openPropertiesOnSelect, selectedIds, tool]);

  useEffect(() => {
    if (
      textEditingId != null &&
      (selectedIds.length !== 1 || selectedIds[0] !== textEditingId)
    ) {
      setTextEditingId(null);
      setTextEditingOriginal(null);
    }
  }, [selectedIds, textEditingId]);

  /** Keep draft refs current so scrub commits see the latest typed/scrubbed values. */
  const positionDraftRef = useRef(positionDraft);
  positionDraftRef.current = positionDraft;
  const sizeDraftRef = useRef(sizeDraft);
  sizeDraftRef.current = sizeDraft;
  const angleAbsoluteDraftRef = useRef(angleAbsoluteDraft);
  angleAbsoluteDraftRef.current = angleAbsoluteDraft;
  const elevationDraftRef = useRef(elevationDraft);
  elevationDraftRef.current = elevationDraft;

  const scrubCommitRaf = useRef(0);
  const scrubMovePending = useRef({ dx: 0, dy: 0 });
  const scrubRotatePending = useRef(0);
  const queueScrubCommit = useCallback((commit: () => void) => {
    if (scrubCommitRaf.current) cancelAnimationFrame(scrubCommitRaf.current);
    scrubCommitRaf.current = requestAnimationFrame(() => {
      scrubCommitRaf.current = 0;
      commit();
    });
  }, []);

  const beginTransformScrub = useCallback(() => {
    transformScrubbingRef.current = true;
  }, []);

  const endTransformScrub = useCallback((commit?: () => void) => {
    transformScrubbingRef.current = false;
    commit?.();
  }, []);

  const flushScrubMove = useCallback(() => {
    const { dx, dy } = scrubMovePending.current;
    if (Math.abs(dx) < 0.25 && Math.abs(dy) < 0.25) return;
    scrubMovePending.current = { dx: 0, dy: 0 };
    void moveSelection(dx, dy);
  }, [moveSelection]);

  const flushScrubRotate = useCallback(() => {
    const degrees = scrubRotatePending.current;
    if (Math.abs(degrees) < 0.05) return;
    scrubRotatePending.current = 0;
    void rotateSelection(degrees);
  }, [rotateSelection]);

  const commitElevation = useCallback(async () => {
    if (!elevationKey || !doc?.editable) return;
    const draft = elevationDraftRef.current;
    const parsed = draft.trim() ? parseLength(draft, unitSystem) : null;
    if (draft.trim() && !(parsed != null && parsed >= 0)) {
      notify('Enter a valid height');
      return;
    }
    const reply = await api.setElevation(elevationKey, parsed);
    if (!reply.ok) notify(reply.reason ?? 'Could not set height');
    else {
      if (reply.doc) setDoc(reply.doc as Doc);
      showStatus(reply.note ?? 'Height saved', 3000);
    }
  }, [elevationKey, doc?.editable, unitSystem, notify, showStatus]);

  /**
   * Commit a size from a drag on the canvas transform handles.
   *
   * Same IPC as the Properties width/height fields, so a handle drag and a typed
   * value are one operation with one undo step. The aspect lock is deliberately
   * NOT applied here — on the canvas, Shift is the lock, and re-applying the
   * panel's toggle would silently override what the drag asked for.
   */
  const resizeSelectionTo = useCallback(
    async (nodeId: number, width: number, height: number) => {
      if (!doc?.editable || !(width > 0) || !(height > 0)) return;
      applied((await api.resize(nodeId, width, height)) as { ok: boolean; reason?: string; doc?: Doc });
    },
    [doc?.editable, applied],
  );

  /** Commit a rotation from the canvas rotate grip. */
  const rotateSelectionBy = useCallback(
    async (nodeId: number, degrees: number, pivot?: { x: number; y: number }) => {
      if (!doc?.editable || !Number.isFinite(degrees)) return;
      applied(
        (await api.batch('rotate', [nodeId], degrees, 0, pivot ? { pivot } : { withChairs: true })) as {
          ok: boolean;
          reason?: string;
          doc?: Doc;
        },
      );
    },
    [doc?.editable, applied],
  );

  const commitSelectionSize = useCallback(async () => {
    if (!selection || selectedId == null || selection.nodeId !== selectedId || !doc?.editable) return;
    const draft = sizeDraftRef.current;
    let width = parseLength(draft.width, unitSystem);
    let height = parseLength(draft.height, unitSystem);
    if (width == null || height == null || width <= 0 || height <= 0) {
      notify(unitSystem === 'metric' ? 'Enter a positive width and height (for example 1.2m).' : 'Enter a positive width and height (for example 4\' or 4\' 6").');
      return;
    }
    if (sizeAspectLocked && selection.widthUnits > 0 && selection.heightUnits > 0) {
      const ratio = selection.widthUnits / selection.heightUnits;
      const widthChanged = Math.abs(width - selection.widthUnits) >= 1;
      const heightChanged = Math.abs(height - selection.heightUnits) >= 1;
      if (widthChanged && !heightChanged) height = width / ratio;
      else if (heightChanged && !widthChanged) width = height * ratio;
      else if (widthChanged && heightChanged) {
        const dw = Math.abs(width / selection.widthUnits - 1);
        const dh = Math.abs(height / selection.heightUnits - 1);
        if (dw >= dh) height = width / ratio;
        else width = height * ratio;
      }
    }
    if (Math.abs(width - selection.widthUnits) < 1 && Math.abs(height - selection.heightUnits) < 1) return;
    applied((await api.resize(selection.nodeId, width, height)) as { ok: boolean; reason?: string; doc?: Doc });
  }, [selection, selectedId, doc?.editable, sizeAspectLocked, unitSystem, notify, applied]);

  const commitSelectionPosition = useCallback(async () => {
    if (!selection || selectedId == null || selection.nodeId !== selectedId || !doc?.editable) return;
    const draft = positionDraftRef.current;
    const x = parseLength(draft.x, unitSystem);
    const y = parseLength(draft.y, unitSystem);
    if (x == null || y == null) {
      notify(unitSystem === 'metric' ? 'Enter X and Y as lengths (for example 3.6m).' : 'Enter X and Y as lengths (for example 12\' 6").');
      return;
    }
    if (Math.abs(x - selection.x) < 0.5 && Math.abs(y - selection.y) < 0.5) return;
    // Absolute placement rather than a delta computed here. `selection` is a
    // cached snapshot, so subtracting from it puts the object in the wrong
    // place whenever it moved between the read and the commit — a scrub, a
    // nudge, or a partner in a linked stack. The main process owns the live
    // bounds and does the arithmetic there, in one undoable step.
    applied((await api.moveTo(selection.nodeId, x, y)) as { ok: boolean; reason?: string; doc?: Doc });
  }, [selection, selectedId, doc?.editable, unitSystem, notify, applied]);

  const commitSelectionAngle = useCallback(async () => {
    if (!selection || selectedId == null || selection.nodeId !== selectedId || !doc?.editable) return;
    if (selection.angleDegrees == null) {
      notify('This item only supports rotate-by. Use the angle slider below');
      return;
    }
    const target = Number(angleAbsoluteDraftRef.current);
    if (!Number.isFinite(target) || Math.abs(target) > 3600) {
      notify('Enter a rotation between −3600° and 3600°');
      return;
    }
    let delta = target - selection.angleDegrees;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    if (Math.abs(delta) < 0.05) return;
    applied((await api.batch('rotate', [selection.nodeId], delta)) as { ok: boolean; reason?: string; doc?: Doc });
  }, [selection, selectedId, doc?.editable, notify, applied]);

  const moveSelectionPoint = useCallback(
    async (pathNodeId: number, pointIndex: number, x: number, y: number): Promise<boolean> => {
      if (!doc?.editable || selectedId == null) return false;
      const reply = (await api.movePoint(selectedId, pathNodeId, pointIndex, x, y)) as {
        ok: boolean;
        reason?: string;
        doc?: Doc;
      };
      if (!reply.ok) {
        if (reply.reason) notify(reply.reason);
        return false;
      }
      applied(reply);
      showStatus(`Moved point ${pointIndex + 1}`);
      return true;
    },
    [doc?.editable, selectedId, applied, notify, showStatus],
  );

  const setSelectionPathKind = useCallback(
    async (pathNodeId: number, kind: 'line' | 'curve'): Promise<boolean> => {
      if (!doc?.editable || selectedId == null) return false;
      const reply = (await api.setPointPathKind(selectedId, pathNodeId, kind)) as {
        ok: boolean;
        reason?: string;
        doc?: Doc;
      };
      if (!reply.ok) {
        if (reply.reason) notify(reply.reason);
        return false;
      }
      applied(reply);
      showStatus(kind === 'curve' ? 'Converted segment to a curve. Drag either round handle' : 'Straightened segment');
      return true;
    },
    [doc?.editable, selectedId, applied, notify, showStatus],
  );

  /** Routes a path to the plan reader or the gear importer by extension. */
  const openAnyPath = useCallback(
    async (path: string) => {
      const lower = path.toLowerCase();
      try {
        if (lower.endsWith('.pdf')) {
          const state = await api.gearImportPath(path);
          if (state && Array.isArray(state.lists)) {
            setGear(state);
            setGearIndex(0);
            showWorkspace('gear');
          }
          return;
        }
        if (lower.endsWith('.json')) {
          const state = await api.gearOpenPath(path);
          if (state && Array.isArray(state.lists)) {
            setGear(state);
            setGearIndex(0);
            showWorkspace('gear');
          }
          return;
        }
        await load(path);
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err));
      }
    },
    [load, notify, showWorkspace],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (shortcutsOpen) {
          e.preventDefault();
          setShortcutsOpen(false);
          return;
        }
        if (printOpen) {
          e.preventDefault();
          setPrintOpen(false);
          return;
        }
        if (newPlanOpen) {
          e.preventDefault();
          setNewPlanOpen(false);
          return;
        }
        if (newItemEditor) {
          e.preventDefault();
          void closeNewItemEditor(false);
          return;
        }
        if (settingsOpen) {
          e.preventDefault();
          setSettingsOpen(false);
          return;
        }
        if (shapeWizardOpen) {
          e.preventDefault();
          setShapeWizardOpen(false);
          return;
        }
        if (buildStageOpen) {
          e.preventDefault();
          setBuildStageOpen(false);
          return;
        }
        // Modals handled above. Tool / gesture / workspace / selection unwind
        // continues below after the INPUT check — one layer per press.
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        // Cmd+Z in a field whose value is already committed undoes the plan
        // (see field-undo.ts). Mid-typing, the field keeps its own text undo.
        if (
          (e.metaKey || e.ctrlKey) &&
          e.key.toLowerCase() === 'z' &&
          view === 'plan' &&
          textEditingId == null &&
          !fieldHasUncommittedTyping(target) &&
          !document.querySelector('[role="dialog"][aria-modal="true"]')
        ) {
          e.preventDefault();
          target.blur();
          void (e.shiftKey ? redo() : undo());
        }
        return;
      }
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        setShortcutsOpen((open) => !open);
        return;
      }
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
        return;
      }

      if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        if (e.shiftKey) setShellMode(shellMode === 'inspect' ? 'none' : 'inspect');
        else setShellMode(shellMode === 'browse' || shellMode === 'place' ? 'none' : 'browse');
        return;
      }
      // Editing shortcuts apply only to the visible Plan workspace. This avoids
      // changing a document hidden behind Gear or Inventory.
      if (view !== 'plan') return;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        void (e.shiftKey ? redo() : undo());
        return;
      }
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'd' && doc?.editable && selectedIds.length) {
        e.preventDefault();
        void duplicateSelection();
        return;
      }
      if (mod && e.key.toLowerCase() === 'g' && doc?.editable) {
        e.preventDefault();
        void (e.shiftKey ? ungroupPlanSelection() : groupPlanSelection());
        return;
      }
      if (e.key === 'Enter' && toolRef.current.tool.kind === 'path') {
        e.preventDefault();
        finishRoomOutline();
        return;
      }
      if (
        e.key === 'Enter' &&
        toolRef.current.tool.kind === 'span' &&
        toolRef.current.tool.span.what === 'measure' &&
        toolRef.current.tool.from
      ) {
        e.preventDefault();
        dispatchTool({ type: 'finish' });
        return;
      }
      if (e.key === 'Enter' && hasMeasurement(toolRef.current.readout)) {
        e.preventDefault();
        void keepMeasurement();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const held = toolRef.current.tool;
        if (
          (held.kind === 'path' && held.points.length) ||
          (held.kind === 'span' && held.span.what === 'measure' && held.from)
        ) {
          e.preventDefault();
          dispatchTool({ type: 'undo-point' });
          return;
        }
        if (doc?.editable && selectedIds.length) {
          e.preventDefault();
          void deleteSelection();
        }
        return;
      }
      if (e.key.toLowerCase() === 's' && !mod && doc) {
        e.preventDefault();
        toggleSnap();
        return;
      }
      if (e.key.toLowerCase() === 'g' && !mod && doc) {
        e.preventDefault();
        if (selectedIds.length >= 2 && doc.editable) {
          const groupChord = api.platform === 'darwin' ? '⌘G' : 'Ctrl+G';
          showStatus(`${groupChord} groups · G toggles the grid`, 3500);
        }
        void toggleGrid();
        return;
      }
      if (e.key.toLowerCase() === 'a' && !mod && doc) {
        e.preventDefault();
        dispatchTool({ type: 'pick', choice: DIRECT_SELECT });
        enterMode('inspect');
        setInspectorTab('properties');
        return;
      }
      if (e.key.toLowerCase() === 'm' && !mod && doc) {
        e.preventDefault();
        toggleMeasure();
        return;
      }
      if (e.key.toLowerCase() === 'd' && !mod && doc?.editable) {
        e.preventDefault();
        toggleDimension();
        return;
      }
      if (e.key.toLowerCase() === 't' && !mod && doc?.editable) {
        e.preventDefault();
        activateTextTool();
        return;
      }
      // V is the Select shortcut the cheat sheet has always listed; it was
      // never wired. L / R / E give the three draw tools the single-key access
      // every other canvas tool already had.
      if (e.key.toLowerCase() === 'v' && !mod && !e.altKey && doc) {
        e.preventDefault();
        enterMode('canvas');
        dispatchTool({ type: 'pick', choice: SELECT });
        return;
      }
      // Turn while placing. With a stamp armed, R turns the next copy 15°
      // (Shift+R back 15°) and also turns the piece just put down, so what you
      // see is what the next click drops. Outside placing, R stays Rectangle.
      if (
        !mod &&
        !e.altKey &&
        doc?.editable &&
        e.key.toLowerCase() === 'r' &&
        toolRef.current.tool.kind === 'stamp'
      ) {
        e.preventDefault();
        turnWhilePlacing(e.shiftKey ? -15 : 15);
        return;
      }
      if (!mod && !e.altKey && doc?.editable && /^[lre]$/i.test(e.key)) {
        e.preventDefault();
        const shape = ({ l: 'line', r: 'rect', e: 'ellipse' } as const)[e.key.toLowerCase() as 'l' | 'r' | 'e'];
        enterMode('canvas');
        const { refusal } = dispatchTool({ type: 'toggle', choice: drawChoice(shape) });
        if (refusal) notify(refusal);
        return;
      }
      if (e.key.toLowerCase() === 'w' && !mod && doc) {
        e.preventDefault();
        toggleEditWalls();
        return;
      }
      if (e.key === 'Escape') {
        if (bgCalibratePoints) {
          e.preventDefault();
          endBackgroundCalibrateRef.current(null);
          return;
        }
        if (placeOnParentId != null && toolRef.current.tool.kind !== 'stamp') {
          e.preventDefault();
          setPlaceOnParentId(null);
          setPlaceOnParentName(null);
          showStatus('Place on cleared', 2000);
          return;
        }
        if (toolRef.current.tool.kind === 'stamp') {
          e.preventDefault();
          cancelPlacement();
          return;
        }
        // (1) Cancel in-progress gesture or put the tool down to Select.
        const currentTool = toolRef.current.tool;
        const partialGesture =
          (currentTool.kind === 'span' && currentTool.from != null) ||
          (currentTool.kind === 'path' && currentTool.points.length > 0 && !currentTool.closing);
        if (currentTool.kind !== 'select' || partialGesture) {
          e.preventDefault();
          dispatchTool({ type: 'escape' });
          setArmedInventoryId(null);
          return;
        }
        // (2) Workspace escape: overlay → leave room → leave mode.
        if (escapeConsumed(workspace)) {
          e.preventDefault();
          if (workspace.overlays.includes('wall-edit') && workspace.overlays.length === 1) {
            setWallPickIndex(null);
          }
          if (workspace.mode === 'room-layout') setWallPickIndex(null);
          dispatchWorkspace({ type: 'escape' });
          return;
        }
        if (isolationFocusIds != null) {
          e.preventDefault();
          setIsolationFocusIds(null);
          showStatus('Showing everything');
          return;
        }
        // (3) Clear selection — only when already on Select with nothing else open.
        if (selectedIds.length) {
          e.preventDefault();
          setSelectedIds([]);
          return;
        }
        return;
      }

      if (e.key.toLowerCase() === 'v' && !mod && doc) {
        e.preventDefault();
        setLastCommandId('tool.select');
        dispatchTool({ type: 'pick', choice: SELECT });
        if (workspace.mode === 'draw') enterMode('canvas');
        return;
      }

      // Page Up / Page Down step between floors on a multi-floor plan.
      if ((e.key === 'PageUp' || e.key === 'PageDown') && !mod && doc && planView === 'top' && multiFloor) {
        e.preventDefault();
        stepFloor(e.key === 'PageUp' ? 1 : -1);
        return;
      }

      // Option/Alt + [ or ] turns the VIEW a quarter turn; Option/Alt + 0 puts
      // north back up. Matched by key position, because Option changes the
      // character a Mac keyboard types.
      if (
        e.altKey &&
        !mod &&
        doc &&
        planView === 'top' &&
        (e.code === 'BracketLeft' || e.code === 'BracketRight' || e.code === 'Digit0')
      ) {
        e.preventDefault();
        if (e.code === 'Digit0') {
          announceTurn(turnView(0));
        } else {
          announceTurn(turnView(e.code === 'BracketLeft' ? -90 : 90, 'by'));
        }
        return;
      }

      if ((e.key === '[' || e.key === ']') && doc?.editable && toolRef.current.tool.kind === 'stamp') {
        e.preventDefault();
        turnWhilePlacing(e.key === '[' ? -90 : 90);
        return;
      }
      if ((e.key === '[' || e.key === ']') && doc?.editable && selectedIds.length) {
        e.preventDefault();
        void rotateSelection(e.key === '[' ? -90 : 90);
        return;
      }

      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectAll();
        return;
      }

      const wallStep = e.shiftKey ? 1 : UNITS_PER_INCH;
      const step = e.altKey
        ? UNITS_PER_INCH * 12
        : e.shiftKey
          ? fineNudgeStep
          : nudgeStep;
      // Each arrow moves the selection that way ON SCREEN. The key gives a
      // screen direction (y down); it is turned back by the view angle and
      // flipped into plan space (y up). Before views could turn, the up arrow
      // sent plan y down, which moved items down the screen.
      const screenDelta: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      const arrow = screenDelta[e.key];
      const turned = arrow ? nudgeForView({ x: arrow[0], y: arrow[1] }, viewRotation) : null;
      const d: [number, number] | undefined = turned ? [turned.x, -turned.y || 0] : undefined;
      if (
        d &&
        doc?.editable &&
        (wallEditLive) &&
        wallEdit?.editable &&
        wallEdit.walls.length &&
        !selectedIds.length
      ) {
        e.preventDefault();
        const wall =
          wallEdit.walls.find((entry) => entry.index === wallEdit.selected) ?? wallEdit.walls[0]!;
        const dx = wall.endX - wall.startX;
        const dy = wall.endY - wall.startY;
        const chord = Math.hypot(dx, dy) || 1;
        const nx = dy / chord;
        const ny = -dx / chord;
        const tx = dx / chord;
        const ty = dy / chord;
        const wallDelta: Record<string, [number, number]> = {
          ArrowLeft: [-wallStep, 0],
          ArrowRight: [wallStep, 0],
          ArrowUp: [0, -wallStep],
          ArrowDown: [0, wallStep],
        };
        const wallArrow = wallDelta[e.key]!;
        const wallTurned = nudgeForView({ x: wallArrow[0], y: wallArrow[1] }, viewRotation);
        const wd: [number, number] = [wallTurned.x, -wallTurned.y || 0];
        void (async () => {
          let reply;
          if (wallEditGesture === 'length' && !wall.curved) {
            const along = wd[0] * tx + wd[1] * ty;
            if (Math.abs(along) < wallStep * 0.2) {
              showStatus('Point along the wall to change length', 2000);
              return;
            }
            reply = await api.roomWallLength(
              wall.index,
              Math.max(UNITS_PER_INCH, wall.length + Math.sign(along) * wallStep),
            );
          } else if (wallEditGesture === 'push' && !wall.curved) {
            const along = wd[0] * nx + wd[1] * ny;
            if (Math.abs(along) < wallStep * 0.2) {
              showStatus('Point outward or inward to push the wall', 2000);
              return;
            }
            reply = await api.roomWallOffset(wall.index, Math.sign(along) * wallStep);
          } else if (wallEditGesture === 'curve') {
            const along = wd[0] * nx + wd[1] * ny;
            if (Math.abs(along) < wallStep * 0.2) {
              showStatus('Point outward or inward to curve the wall', 2000);
              return;
            }
            const bulge = wall.bulge ?? 0;
            const existing = bulge ? (bulge * chord) / 2 : 0;
            const next = existing + Math.sign(along) * wallStep;
            if (Math.abs(next) < 1) {
              reply = await api.roomCurve(wall.index, 0);
            } else {
              reply = await api.roomCurveThrough(wall.index, {
                x: (wall.startX + wall.endX) / 2 + nx * next,
                y: (wall.startY + wall.endY) / 2 + ny * next,
              });
            }
          } else {
            showStatus(
              wall.curved
                ? 'Straighten the wall before pushing or stretching'
                : 'Select Push, Curve, or Length',
              2500,
            );
            return;
          }
          if (!reply.ok) {
            notify(reply.reason ?? 'That wall could not be changed');
            return;
          }
          if (reply.doc) setDoc(reply.doc as Doc);
          showStatus(
            `Wall ${wall.index + 1} · ${formatLength(wallStep, unitSystem)} ${wallEditGesture}`,
            2000,
          );
        })();
        return;
      }
      if (d && doc?.editable && selectedIds.length) {
        e.preventDefault();
        void moveSelection(d[0], d[1]);
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    multiFloor,
    stepFloor,
    selectedIds,
    undo,
    redo,
    duplicateSelection,
    deleteSelection,
    moveSelection,
    rotateSelection,
    turnWhilePlacing,
    groupPlanSelection,
    ungroupPlanSelection,
    printOpen,
    newPlanOpen,
    createDialogOpen,
    shellMode,
    setShellMode,
    newItemEditor,
    closeNewItemEditor,
    settingsOpen,
    shortcutsOpen,
    shapeWizardOpen,
    buildStageOpen,
    seatingOpen,
    calculatorOpen,
    refineRoomOpen,
    wallsEditArmed,
    workspace,
    cancelPlacement,
    toggleMeasure,
    toggleDimension,
    activateTextTool,
    toggleEditWalls,
    toggleGrid,
    toggleSnap,
    finishRoomOutline,
    keepMeasurement,
    selectAll,
    view,
    doc,
    notify,
    dispatchTool,
    toolRef,
    nudgeStep,
    fineNudgeStep,
    refineRoomOpen,
    wallsEditArmed,
    wallEditLive,
    wallEdit,
    wallEditGesture,
    showStatus,
    unitSystem,
    selectedIds.length,
    bgCalibratePoints,
    placeOnParentId,
    isolationFocusIds,
    enterMode,
    planView,
    turnView,
    viewRotation,
    announceTurn,
    textEditingId,
  ]);

  useEffect(() => {
    const isTextTarget = (target: EventTarget | null): boolean => {
      const element = target as HTMLElement | null;
      return !!element &&
        (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.isContentEditable);
    };
    const onCopy = (event: ClipboardEvent) => {
      if (view !== 'plan' || !selectedIds.length || isTextTarget(event.target)) return;
      event.preventDefault();
      void copyPlanSelection();
    };
    const onPaste = (event: ClipboardEvent) => {
      if (view !== 'plan' || !doc?.editable || isTextTarget(event.target)) return;
      // Do not gate on renderer planClipboard — after a tab switch the main
      // clipboard is already valid while status IPC may still be in flight.
      event.preventDefault();
      void pastePlanSelection();
    };
    document.addEventListener('copy', onCopy);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('paste', onPaste);
    };
  }, [copyPlanSelection, doc?.editable, pastePlanSelection, selectedIds.length, view]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? entries.filter((e) => e.name.toLowerCase().includes(q)) : entries;
  }, [entries, filter]);

  const selectedPlanFolder = useMemo(
    () => planFolders?.folders.find((folder) => folder.id === selectedPlanFolderId) ?? null,
    [planFolders, selectedPlanFolderId],
  );
  const planFolderBreadcrumbs = useMemo(() => {
    if (!planFolders || !selectedPlanFolder) return [];
    const trail = [selectedPlanFolder];
    let parentId = selectedPlanFolder.parentId;
    while (parentId) {
      const parent = planFolders.folders.find((folder) => folder.id === parentId);
      if (!parent) break;
      trail.unshift(parent);
      parentId = parent.parentId;
    }
    return trail;
  }, [planFolders, selectedPlanFolder]);
  const visiblePlanFolders = useMemo(
    () =>
      (planFolders?.folders ?? [])
        .filter((candidate) => candidate.parentId === (selectedPlanFolder?.id ?? null))
        .sort(
          (a, b) =>
            Number(!!b.favorite) - Number(!!a.favorite) ||
            a.name.localeCompare(b.name, undefined, { numeric: true }),
        ),
    [planFolders, selectedPlanFolder],
  );
  const visibleFolderPlans = useMemo(
    () =>
      selectedPlanFolder
        ? (planFolders?.plans ?? []).filter((plan) => plan.folderId === selectedPlanFolder.id)
        : [],
    [planFolders, selectedPlanFolder],
  );

  const toggleLayer = (id: string) => {
    setVisible((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const setAllLayersVisible = useCallback((show: boolean) => {
    setVisible(show ? new Set(LAYERS.map((layer) => layer.id)) : new Set());
  }, []);

  const setLayerGroupVisible = useCallback((group: LayerGroupId, show: boolean) => {
    setVisible((current) => {
      const next = new Set(current);
      for (const layer of LAYERS) {
        if (layer.group !== group) continue;
        if (show) next.add(layer.id);
        else next.delete(layer.id);
      }
      return next;
    });
  }, []);

  const toggleLayerGroupOpen = useCallback((group: LayerGroupId) => {
    setOpenLayerGroups((current) => {
      const next = new Set(current);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  }, []);

  const toggleLayerItemsOpen = useCallback((layer: string) => {
    setOpenItemLayers((current) => {
      const next = new Set(current);
      if (next.has(layer)) next.delete(layer);
      else next.add(layer);
      return next;
    });
    setLayerItemLimits((current) => (current[layer] ? current : { ...current, [layer]: 50 }));
  }, []);

  const toggleObjectHidden = useCallback((id: number) => {
    setHiddenObjectIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    // A hidden item cannot stay selected: you would move something you cannot see.
    setSelectedIds((current) => (current.includes(id) ? current.filter((value) => value !== id) : current));
  }, []);

  const toggleObjectLocked = useCallback((id: number) => {
    setLockedObjectIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const showLockedNotice = useCallback((hit: { id: number; layer: string; itemLocked: boolean }) => {
    if (lockedNoticeTimer.current != null) window.clearTimeout(lockedNoticeTimer.current);
    setLockedNotice(hit);
    lockedNoticeTimer.current = window.setTimeout(() => {
      setLockedNotice(null);
      lockedNoticeTimer.current = null;
    }, 6000);
  }, []);

  /** Unlocks what the notice named and selects the item that was clicked. */
  const unlockFromNotice = useCallback(() => {
    if (!lockedNotice) return;
    if (lockedNotice.itemLocked) {
      setLockedObjectIds((current) => {
        const next = new Set(current);
        next.delete(lockedNotice.id);
        return next;
      });
    }
    if (lockedNotice.layer) {
      setLockedLayers((current) => {
        if (!current.has(lockedNotice.layer)) return current;
        const next = new Set(current);
        next.delete(lockedNotice.layer);
        return next;
      });
    }
    setSelectedIds([lockedNotice.id]);
    setLockedNotice(null);
  }, [lockedNotice]);

  const toggleLayerLock = useCallback((id: string) => {
    setLockedLayers((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  /**
   * Whether a layer reaches paper.
   *
   * Separate from visibility on purpose: a cable run you need on screen while
   * routing is not something a client wants on the seating plan, and hiding it
   * to print would mean turning it back on afterwards and remembering to.
   */
  const toggleLayerPrinted = useCallback((id: string) => {
    setUnprintedLayers((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const showOnlyLayer = useCallback(
    (id: string) => {
      const layer = LAYERS.find((candidate) => candidate.id === id);
      setVisible(new Set([id]));
      showStatus(`Showing only ${layer?.label ?? id}`);
    },
    [showStatus],
  );

  /**
   * Layer focus: keep one layer bright and selectable, dim the rest. Unlike
   * Only, the other layers stay on screen, so you still see what you are
   * placing against. Esc or the chip on the canvas leaves.
   */
  const focusLayer = useCallback(
    (id: string) => {
      if (!doc) return;
      if (focusLayerId === id) {
        setIsolationFocusIds(null);
        setFocusLayerId(null);
        showStatus('Left layer focus');
        return;
      }
      const ids = new Set<number>();
      for (const primitive of doc.scene.primitives) {
        if (primitive.discipline === id) ids.add(primitive.selectId);
      }
      const layer = LAYERS.find((candidate) => candidate.id === id);
      setVisible((current) => (current.has(id) ? current : new Set([...current, id])));
      setIsolationFocusIds([...ids]);
      setFocusLayerId(id);
      showStatus(`Focused on ${layer?.label ?? id} · other layers dimmed · Esc leaves`, 3500);
    },
    [doc, focusLayerId, showStatus],
  );

  useEffect(() => {
    if (isolationFocusIds == null && focusLayerId != null) setFocusLayerId(null);
  }, [isolationFocusIds, focusLayerId]);

  // Tab hides every panel, F presents, Esc comes back. Tab only does this when
  // nothing in the interface has keyboard focus (the canvas or the page), so
  // keyboard users can still Tab through controls inside panels and dialogs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!doc || view !== 'plan') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (typing) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const onCanvasOrPage =
        !target ||
        target === document.body ||
        target.tagName === 'CANVAS' ||
        !!target.closest('.plan-canvas-host');
      if (e.key === 'Escape' && chrome !== 'normal') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setChrome('normal');
        return;
      }
      if (e.key === 'Tab' && !e.shiftKey && onCanvasOrPage) {
        e.preventDefault();
        setChrome((current) => (current === 'normal' ? 'hidden' : 'normal'));
        return;
      }
      if (e.key.toLowerCase() === 'f' && !e.shiftKey && onCanvasOrPage) {
        e.preventDefault();
        setChrome((current) => (current === 'present' ? 'normal' : 'present'));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [doc, view, chrome]);

  useEffect(() => {
    if (!doc || view !== 'plan') setChrome('normal');
  }, [doc, view]);

  const layerCounts = useMemo(() => {
    const idsByLayer = new Map<string, Set<number>>(LAYERS.map((layer) => [layer.id, new Set()]));
    for (const primitive of doc?.scene.primitives ?? []) {
      idsByLayer.get(primitive.discipline)?.add(primitive.selectId);
    }
    return new Map(LAYERS.map((layer) => [layer.id, idsByLayer.get(layer.id)?.size ?? 0]));
  }, [doc?.scene.primitives]);

  const layerItems = useMemo(() => {
    const itemsByLayer = new Map<string, Map<number, LayerListItem>>(
      LAYERS.map((layer) => [layer.id, new Map()]),
    );
    for (const primitive of doc?.scene.primitives ?? []) {
      const items = itemsByLayer.get(primitive.discipline);
      if (!items || items.has(primitive.selectId)) continue;
      const kind = itemKind(primitive.cls);
      const owner = primitive.owner?.trim();
      const text = primitive.text?.trim();
      const label = owner || text || kind || `Object ${primitive.selectId}`;
      const x = primitive.pts.length >= 2 ? primitive.pts[0] : undefined;
      const y = primitive.pts.length >= 2 ? primitive.pts[1] : undefined;
      items.set(primitive.selectId, {
        selectId: primitive.selectId,
        label,
        kind,
        x,
        y,
        searchText: `${label} ${kind}`.toLowerCase(),
      });
    }
    return new Map(
      LAYERS.map((layer) => [
        layer.id,
        [...(itemsByLayer.get(layer.id)?.values() ?? [])].sort(
          (left, right) => left.label.localeCompare(right.label) || left.selectId - right.selectId,
        ),
      ]),
    );
  }, [doc?.scene.primitives]);


  const organizedLayers = useMemo(() => {
    const query = layerQuery.trim().toLowerCase();
    return LAYER_GROUPS.map((group) => ({
      ...group,
      layers: LAYERS.filter(
        (layer) =>
          layer.group === group.id &&
          (!query ||
            layer.label.toLowerCase().includes(query) ||
            layer.description.toLowerCase().includes(query) ||
            group.label.toLowerCase().includes(query) ||
            (layerItems.get(layer.id) ?? []).some((item) => item.searchText.includes(query))),
      ),
    })).filter((group) => group.layers.length > 0);
  }, [layerItems, layerQuery]);

  const selectLayerSet = useCallback(
    (layerIds: string[], scope: SelectionScope, label: string) => {
      if (!doc) return;
      const ids = [
        ...new Set(
          doc.scene.primitives
            .filter((primitive) => layerIds.includes(primitive.layer))
            .map((primitive) => primitive.selectId),
        ),
      ];
      if (!ids.length) {
        notify(`There are no objects in ${label.toLowerCase()} to select.`);
        return;
      }
      setVisible((current) => {
        const next = new Set(current);
        for (const layerId of layerIds) next.add(layerId);
        return next;
      });
      dispatchTool({ type: 'pick', choice: SELECT });
      setSelectionScope(scope);
      setSelectedIds(ids);
      setSelection(null);
      enterMode('inspect');
      setInspectorTab('properties');
      showStatus(`Selected ${ids.length.toLocaleString()} object${ids.length === 1 ? '' : 's'} in ${label}`);
    },
    [dispatchTool, doc, notify, showStatus],
  );

  const selectLayer = useCallback(
    (id: string) => {
      const layer = LAYERS.find((candidate) => candidate.id === id);
      selectLayerSet([id], { kind: 'layer', id }, layer?.label ?? id);
    },
    [selectLayerSet],
  );

  const selectLayerGroup = useCallback(
    (id: LayerGroupId) => {
      const group = LAYER_GROUPS.find((candidate) => candidate.id === id);
      selectLayerSet(
        LAYERS.filter((layer) => layer.group === id).map((layer) => layer.id),
        { kind: 'group', id },
        group?.label ?? id,
      );
    },
    [selectLayerSet],
  );

  /**
   * Frame items in whichever view is showing (plan, Front/Side, 3D) and pulse
   * a ring round them. Returns false when none of them draws anything.
   * Multi-floor plans: switch to the items' floor here, before framing.
   */
  const scenePrimitivesRef = useRef(doc?.scene.primitives);
  scenePrimitivesRef.current = doc?.scene.primitives;
  const jumpToItems = useCallback((ids: number[]): boolean => {
    const want = new Set(ids);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const prim of scenePrimitivesRef.current ?? []) {
      if (!want.has(prim.selectId)) continue;
      for (let i = 0; i + 1 < prim.pts.length; i += 2) {
        const x = prim.pts[i]!;
        const y = prim.pts[i + 1]!;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
    if (!Number.isFinite(minX)) return false;
    const extent = Math.max(maxX - minX, maxY - minY);
    setFocusRequest((r) => ({
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
      // Small items keep some room round them, so you can see where they are.
      span: Math.max(extent, 8 * UNITS_PER_FOOT),
      ringSpan: Math.hypot(maxX - minX, maxY - minY),
      n: r.n + 1,
      ids: [...want],
    }));
    return true;
  }, []);

  const selectLayerItem = useCallback(
    (layer: string, item: LayerListItem) => {
      setVisible((current) => new Set(current).add(layer));
      dispatchTool({ type: 'pick', choice: SELECT });
      setSelectionScope(null);
      setSelection(null);
      keepPaneOnSelectRef.current = true;
      setSelectedIds([item.selectId]);
      jumpToItems([item.selectId]);
      showStatus(`Selected ${item.label}`);
    },
    [dispatchTool, showStatus, jumpToItems],
  );

  const selectionScopeMeta = useMemo(() => {
    if (!selectionScope) return null;
    const layers = selectionScope.kind === 'layer'
      ? LAYERS.filter((layer) => layer.id === selectionScope.id)
      : LAYERS.filter((layer) => layer.group === selectionScope.id);
    const group = selectionScope.kind === 'group'
      ? LAYER_GROUPS.find((candidate) => candidate.id === selectionScope.id)
      : null;
    const layer = selectionScope.kind === 'layer' ? layers[0] : null;
    return {
      label: layer?.label ?? group?.label ?? 'Layer selection',
      description: layer?.description ?? group?.description ?? 'Selected drawing scope',
      tint: layer?.tint ?? '#4d94ff',
      layers,
      allVisible: layers.every((candidate) => visible.has(candidate.id)),
      someVisible: layers.some((candidate) => visible.has(candidate.id)),
    };
  }, [selectionScope, visible]);

  useEffect(() => {
    if (!selectionScope || !doc) return;
    const layerIds = new Set(
      selectionScope.kind === 'layer'
        ? [selectionScope.id]
        : LAYERS.filter((layer) => layer.group === selectionScope.id).map((layer) => layer.id),
    );
    const expected = new Set(
      doc.scene.primitives
        .filter((primitive) => layerIds.has(primitive.layer))
        .map((primitive) => primitive.selectId),
    );
    if (expected.size !== selectedIds.length || selectedIds.some((id) => !expected.has(id))) {
      setSelectionScope(null);
    }
  }, [doc, selectedIds, selectionScope]);

  const setSelectedScopeVisible = useCallback(
    (show: boolean) => {
      if (!selectionScopeMeta) return;
      setVisible((current) => {
        const next = new Set(current);
        for (const layer of selectionScopeMeta.layers) {
          if (show) next.add(layer.id);
          else next.delete(layer.id);
        }
        return next;
      });
    },
    [selectionScopeMeta],
  );

  const showOnlySelectedScope = useCallback(() => {
    if (!selectionScopeMeta) return;
    setVisible(new Set(selectionScopeMeta.layers.map((layer) => layer.id)));
    showStatus(`Showing only ${selectionScopeMeta.label}`);
  }, [selectionScopeMeta, showStatus]);

  const extent = doc?.scene.roomExtent ?? doc?.scene.extent ?? null;
  const inventoryTotal = doc?.scene.inventory.reduce((sum, i) => sum + i.count, 0) ?? 0;
  /**
   * The actual drawing, for the sheet preview.
   *
   * This pane used to render a grey box containing the word "PLAN" sized to the
   * footprint ratio, while its own heading advertised "Visible layers · N
   * objects". At the one moment a user decides whether to commit — did the
   * stage make it onto the sheet, is anything clipped — it showed them nothing.
   *
   * It reuses `toSvg`, the same renderer behind Export SVG, so the preview and
   * the exported artwork cannot drift apart. Only built while the dialog is
   * open, and it escapes plan text itself (`svg.ts:79`), which is what makes it
   * safe to inject as markup.
   */
  const printPreviewSvg = useMemo(() => {
    if (!printOpen || !doc) return null;
    try {
      return toSvg(doc.scene, printableLayers, printScale, planBackground, { paper: printPaper, landscape: printLandscape });
    } catch {
      return null;
    }
  }, [printOpen, doc, printableLayers, printScale, planBackground, printPaper, printLandscape]);

  const printPreview = useMemo(() => {
    if (!doc) return null;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    const visibleIds = new Set<number>();
    for (const primitive of doc.scene.primitives) {
      // Production layers, as printed (toSvg takes printableLayers).
      if (!printableLayers.has(primitive.discipline)) continue;
      visibleIds.add(primitive.selectId);
      for (let index = 0; index + 1 < primitive.pts.length; index += 2) {
        const x = primitive.pts[index];
        const y = primitive.pts[index + 1];
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
    const fallback = doc.scene.roomExtent ?? doc.scene.extent;
    const drawingWidth = Number.isFinite(maxX - minX) && maxX > minX
      ? maxX - minX
      : fallback
        ? fallback.maxX - fallback.minX
        : 1;
    const drawingHeight = Number.isFinite(maxY - minY) && maxY > minY
      ? maxY - minY
      : fallback
        ? fallback.maxY - fallback.minY
        : 1;
    const paper = PRINT_PAPERS[printPaper] ?? PRINT_PAPERS.Tabloid;
    const scale = PRINT_SCALES.find((candidate) => candidate.id === printScale) ?? PRINT_SCALES[2];

    const calculate = (landscape: boolean) => {
      const pageWidth = landscape ? paper.height : paper.width;
      const pageHeight = landscape ? paper.width : paper.height;
      const frameWidth = Math.max(0.1, pageWidth - 1);
      const frameHeight = Math.max(0.1, pageHeight - 1.85);
      const inchesPerFoot = scale.inchesPerFoot || 1 / 8;
      const naturalWidth = (drawingWidth / 120) * inchesPerFoot;
      const naturalHeight = (drawingHeight / 120) * inchesPerFoot;
      const fitFactor = Math.min(frameWidth / naturalWidth, frameHeight / naturalHeight);
      const displayFactor = scale.inchesPerFoot ? 1 : fitFactor;
      const overBy = scale.inchesPerFoot
        ? Math.max(naturalWidth / frameWidth, naturalHeight / frameHeight)
        : 1;
      return {
        pageWidth,
        pageHeight,
        frameWidth,
        frameHeight,
        fits: overBy <= 1.001,
        overBy,
        footprintWidth: Math.min(170, (naturalWidth * displayFactor / frameWidth) * 100),
        footprintHeight: Math.min(170, (naturalHeight * displayFactor / frameHeight) * 100),
      };
    };

    const current = calculate(printLandscape);
    const alternate = calculate(!printLandscape);
    return {
      ...current,
      drawingWidth,
      drawingHeight,
      visibleObjects: visibleIds.size,
      scaleLabel: scale.label,
      paperLabel: paper.label,
      alternateFits: alternate.fits,
      alternateOrientation: printLandscape ? 'Portrait' : 'Landscape',
    };
  }, [doc, printLandscape, printPaper, printScale, printableLayers]);
  // Opening Export: keep the saved scale if the plan fits, otherwise turn the
  // sheet or step down to the largest measurable scale that shows all of it,
  // so the dialog never opens on a cropped drawing. Runs once per opening;
  // what the user picks after that is theirs.
  const printFittedRef = useRef(false);
  useEffect(() => {
    if (!printOpen) {
      printFittedRef.current = false;
      return;
    }
    if (printFittedRef.current || !printPreview) return;
    printFittedRef.current = true;
    const paper = PRINT_PAPERS[printPaper] ?? PRINT_PAPERS.Tabloid;
    const next = fittingPrintSetup({
      drawingWidth: printPreview.drawingWidth,
      drawingHeight: printPreview.drawingHeight,
      paper,
      scales: PRINT_SCALES,
      scaleId: printScale,
      landscape: printLandscape,
    });
    if (next.scaleId !== printScale) setPrintScale(next.scaleId);
    if (next.landscape !== printLandscape) setPrintLandscape(next.landscape);
  }, [printOpen, printPreview, printPaper, printScale, printLandscape]);

  /** Placed items no loaded shape library draws (dashed stand-ins on the plan). */
  const missingLibraryItems = useMemo(
    () => (doc?.scene.unresolved ?? []).reduce((n, item) => n + item.count, 0),
    [doc?.scene.unresolved],
  );

  /** Overloads and 3D clashes, rechecked shortly after each edit. */
  const [spaceWarnings, setSpaceWarnings] = useState<Awaited<ReturnType<GroundplanApi['spaceWarnings']>>>([]);
  const [spaceWarningsOpen, setSpaceWarningsOpen] = useState(false);
  useEffect(() => {
    if (!doc) {
      setSpaceWarnings([]);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      api
        .spaceWarnings()
        .then((list) => live && setSpaceWarnings(list ?? []))
        .catch(() => undefined);
    }, 400);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [doc]);
  const spaceWarningIds = useMemo(() => [...new Set(spaceWarnings.flatMap((w) => w.ids))], [spaceWarnings]);
  useEffect(() => {
    if (!spaceWarnings.length) setSpaceWarningsOpen(false);
  }, [spaceWarnings.length]);
  useEffect(() => {
    if (!spaceWarningsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSpaceWarningsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [spaceWarningsOpen]);

  const furnitureCounts = useMemo(
    () => countFurniture(doc?.scene.inventory ?? []),
    [doc?.scene.inventory],
  );

  /**
   * What the Setup checklist reports, READ OFF THE DRAWING.
   *
   * `setupCompleted` below is a set of latches written from a dozen call sites
   * and never rolled back, so one Undo after applying a kit emptied the room
   * while the panel still read "Layout ready · Build a stage done · Place
   * objects done · Seating planner done". The plan is the only thing that knows
   * whether a stage exists, so it is asked directly.
   *
   * `print` stays a session fact — nothing in the file records that a PDF was
   * produced — but it is gated on the drawing still having content, so it
   * cannot outlive the work it described.
   */
  const setupState = useMemo(() => {
    const inventory = doc?.scene.inventory ?? [];
    const hasContent = inventory.length > 0;
    return {
      stage: inventory.some((item) => /\bstage\b|\briser\b|\bdeck\b/i.test(item.name)),
      // Sum the COUNTS, not the number of matching rows. `scene.inventory` is
      // grouped by name, so eighteen wheelchair spaces are ONE row with a count
      // of eighteen — `.length` reported 1, and the readiness check said the
      // room was seventeen spaces short of a requirement it already met.
      accessible: inventory
        .filter((item) => /\bada\b|accessible|wheelchair/i.test(item.name))
        .reduce((sum, item) => sum + item.count, 0),
      insert: hasContent,
      seating: furnitureCounts.chairs > 0,
      repeat: setupCompleted.repeat && hasContent,
      print: setupCompleted.print && hasContent,
    };
  }, [doc?.scene.inventory, furnitureCounts.chairs, setupCompleted.repeat, setupCompleted.print]);

  /*
   * Screens on the drawing, from the A/V engine rather than from an object's
   * name.
   *
   * Matching inventory names against /screen|projector|led/ is the same
   * guess-from-a-name trick the kit picker was rewritten to stop doing, and it
   * failed the same way: a plan carrying eight "Barco 8100 (RV)" projectors
   * reported no A/V at all, so a brief that asked for screens warned about
   * screens that were right there. `avSummary` resolves real A/V items.
   */
  const [screenCount, setScreenCount] = useState(0);
  /** The stage as drawn, so a brief that named a size can be checked against it. */
  const [drawnStage, setDrawnStage] = useState<{
    widthFt: number;
    depthFt: number;
    heightIn?: number;
  } | null>(null);

  useEffect(() => {
    if (!doc) {
      setScreenCount(0);
      return;
    }
    let live = true;
    void api
      .avSummary()
      .then((summary) => {
        if (live) setScreenCount(summary?.screens ?? 0);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [doc?.revision, doc?.path]);

  /*
   * One kit apply at a time.
   *
   * `kitsBusy` is state, so two clicks landing in the same React tick both read
   * `false` and both start. Double-clicking Create plan did exactly that: the
   * kit applied, then applied again onto its own output, and the second attempt
   * failed the "this plan already has chairs" guard — so a brand-new show
   * greeted its owner with an error about seating it had just placed.
   */
  const applyingKitRef = useRef(false);

  /** The kit last applied to each open plan, by path, for Show Setup. */
  const [appliedKits, setAppliedKits] = useState<Record<string, string>>({});
  const applyShowKit = useCallback(
    async (
      kitId: string,
      options?: {
        quiet?: boolean;
        assumeOpen?: boolean;
        includeStage?: boolean;
        includeSeating?: boolean;
        includeGear?: boolean;
      },
    ) => {
      if (applyingKitRef.current) return false;
      if (!options?.assumeOpen && !doc?.editable) {
        notify('Open an editable plan to add a layout');
        return false;
      }
      applyingKitRef.current = true;
      const includeSeating = options?.includeSeating !== false;
      const includeGear = options?.includeGear !== false;
      const includeStage = options?.includeStage !== false;
      const chairs = options?.assumeOpen && options?.quiet ? 0 : furnitureCounts.chairs;
      let replaceExistingSeating = false;
      let replaceExistingGear = false;
      if (chairs > 0 && includeSeating && !options?.quiet) {
        const ok = await api.confirm({
          title: 'Replace the layout?',
          message: `This plan already has ${chairs.toLocaleString()} chairs.`,
          detail:
            'Seating on the plan is cleared and replaced with this layout, fitted to the room.',
          confirmLabel: 'Replace seating',
          danger: true,
        });
        if (ok !== true) {
          applyingKitRef.current = false;
          return false;
        }
        replaceExistingSeating = true;
      } else if (chairs > 0 && includeSeating) {
        replaceExistingSeating = true;
      }
      if (includeGear && !options?.quiet && furnitureCounts.chairs >= 0) {
        // Full kit apply also refreshes gear when replacing seating.
        replaceExistingGear = includeSeating && replaceExistingSeating;
      } else if (includeGear && options?.quiet) {
        replaceExistingGear = replaceExistingSeating;
      }
      setKitsBusy(true);
      try {
        const reply = await api.applyLayoutRecipe(kitId, {
          replaceExistingSeating,
          replaceExistingGear,
          fitToExistingRoom: true,
          includeStage,
          includeSeating,
          includeGear,
          includeAnnotations: includeSeating || includeGear,
        });
        if (reply.ok && reply.doc) {
          setDoc(reply.doc as Doc);
          // Show Setup then offers the kit that is on the plan, not a fresh guess.
          const appliedPath = (reply.doc as Doc).path;
          if (appliedPath) setAppliedKits((current) => ({ ...current, [appliedPath]: kitId }));
          setSetupCompleted((current) => ({
            ...current,
            stage: includeStage ? true : current.stage,
            seating: includeSeating ? true : current.seating,
            insert: includeGear || includeSeating ? true : current.insert,
          }));
          showStatus(reply.text ?? 'Layout added', 5000);
          setFitToken((t) => t + 1);
          return true;
        }
        notify(reply.reason ?? 'Could not add the layout');
        return false;
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err));
        return false;
      } finally {
        setKitsBusy(false);
        applyingKitRef.current = false;
      }
    },
    [doc, furnitureCounts.chairs, notify, showStatus],
  );

  const seatingLayoutVariants = useMemo(
    () =>
      layoutKits
        .filter((kit) => kit.source === 'user' && kit.chairs > 0)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [layoutKits],
  );

  const saveSeatingLayoutVariant = useCallback(async () => {
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const reply = await api.saveOpenPlanAsKit(`Seating · ${stamp}`);
    if (!reply.ok) {
      notify(reply.reason ?? 'Could not save seating variant');
      return false;
    }
    refreshLayoutKits();
    showStatus('Saved layout variant · apply below or from Setup', 4000);
    return true;
  }, [notify, refreshLayoutKits, showStatus]);

  const applySeatingLayoutVariant = useCallback(
    async (kitId: string) => {
      const kit = layoutKits.find((k) => k.id === kitId);
      if (!kit) {
        notify('That layout variant is no longer available');
        return false;
      }
      const version = await api.versionSave(`Before · ${kit.name}`);
      if (!version.ok) {
        notify(version.reason ?? 'Could not snapshot before variant apply');
        return false;
      }
      const ok = await applyShowKit(kitId, {
        includeStage: false,
        includeSeating: true,
        includeGear: false,
      });
      if (ok) {
        setSetupCompleted((current) => ({ ...current, seating: true }));
        setIsolationFocusIds(null);
      }
      return ok;
    },
    [applyShowKit, layoutKits, notify],
  );

  useEffect(() => {
    if (!doc) {
      setAllocationSummary(null);
      setAllocationLines(new Map());
      return;
    }
    let cancelled = false;
    const owned = (catalogInventory?.items ?? [])
      .filter((item) => typeof item.quantityOwned === 'number')
      .map((item) => ({ name: item.name, quantity: item.quantityOwned as number }));
    void api.allocation(owned).then((result) => {
      if (cancelled || !result) return;
      const ok = Math.max(
        0,
        result.summary.lines -
          result.summary.shortLines -
          result.summary.untrackedLines -
          result.summary.conceptualLines,
      );
      setAllocationLines(
        new Map(
          result.lines.map((line) => [
            line.name.trim().toLowerCase(),
            { owned: line.owned, shortfall: line.shortfall, state: line.state },
          ]),
        ),
      );
      setAllocationSummary({
        short: result.summary.shortLines,
        ok,
        untracked: result.summary.untrackedLines,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [doc, catalogInventory?.items, furnitureCounts.chairs, furnitureCounts.tables]);

  const [seatingClearances, setSeatingClearances] = useState<{
    front: number;
    side: number;
    wing: number;
    rear: number;
    centreAisle: number;
  } | null>(null);
  useEffect(() => {
    if (!doc) {
      setSeatingClearances(null);
      setPlanBackground(null);
      setRoomSizeText(null);
      setRoomCeilingHeight(0);
      setDrawnStage(null);
      return;
    }
    if (view !== 'plan') {
      setSeatingClearances(null);
      return;
    }
    let cancelled = false;
    void api.planModel().then((model) => {
      if (cancelled) return;
      const c = model?.seatingStatus?.clearances;
      setPlanBackground(model?.background ?? null);
      setRoomSizeText(model?.room?.sizeText ?? null);
      // The stage the brief is measured against — its drawn SIZE, not merely
      // that one exists. See `assessReadiness`.
      setDrawnStage(
        model?.stage?.widthFt != null && model?.stage?.depthFt != null
          ? {
              widthFt: model.stage.widthFt,
              depthFt: model.stage.depthFt,
              heightIn: model.stage.heightIn,
            }
          : null,
      );
      setRoomCeilingHeight(model?.room?.ceilingHeight ?? 0);
      setSeatingClearances(
        c
          ? {
              front: c.front,
              side: c.side,
              wing: c.wing,
              rear: c.rear,
              centreAisle: c.centreAisle,
            }
          : null,
      );
    });
    if (!showSightlineMarkers) {
      setSightlineMarkers([]);
    } else {
      void api.sightlineMarkers().then((markers) => {
        if (!cancelled) setSightlineMarkers(Array.isArray(markers) ? markers : []);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [doc?.revision, doc?.path, view, showSightlineMarkers]);
  const singleIsAnnotation = !!selection && /dimension|text|label/i.test(selection.cls);
  const canTransformSelection = selectedIds.length > 1 || (!!selection && !singleIsAnnotation);
  const canResizeSelection =
    !!selection && !singleIsAnnotation && selection.widthUnits > 0 && selection.heightUnits > 0;
  /** Absolute X/Y is single-selection only — multi-select keeps stale drafts otherwise. */
  const canPositionSelection = !!selection && selectedIds.length === 1 && !singleIsAnnotation;
  /**
   * What the canvas needs to draw live transform handles.
   *
   * Same gates as the Properties fields, so a grip never offers an edit the
   * panel would refuse. `width`/`height`/`angleDegrees` are the object's OWN
   * rectangle, recovered from its outline by `orientedExtent` — which is what
   * makes handles on a rotated riser land on its real corners. The axis-aligned
   * box would put a chair drawn at -120 degrees in an upright 30.4x29.4in frame.
   */
  const transformTarget = useMemo(
    () =>
      selection && selectedIds.length === 1 && (canResizeSelection || canTransformSelection)
        ? {
            nodeId: selection.nodeId,
            width: selection.widthUnits,
            height: selection.heightUnits,
            angleDegrees: selection.angleDegrees,
            canResize: canResizeSelection,
            canRotate: canTransformSelection,
          }
        : null,
    [selection, selectedIds.length, canResizeSelection, canTransformSelection],
  );
  /**
   * Annotation is available in every editable plan.
   *
   * `annotationCapabilities` used to gate these buttons, back when a label or a
   * dimension could only be made by cloning one the file already contained. It
   * no longer means that: anything without a template is synthesized, so the
   * flags report whether new annotation will *match the sheet's styling*. Left
   * as a gate they made the tools permanently unusable in any plan drawn from
   * scratch — a blank plan has neither template, so the first label and every
   * dimension were refused, and the dimension tool could never unlock itself.
   */
  const canCreateLabel = !!doc?.editable;
  const canCreateDimension = !!doc?.editable;
  const annotationStyleHint =
    doc && (!doc.annotationCapabilities?.label || !doc.annotationCapabilities?.dimension)
      ? 'This plan has no annotation to copy styling from, so new labels and dimensions use the default font and pen.'
      : null;
  const shortcut = (key: string, shift = false) =>
    api.platform === 'darwin' ? `⌘${shift ? '⇧' : ''}${key}` : `Ctrl+${shift ? 'Shift+' : ''}${key}`;
  const welcomeMode = view === 'plan' && !doc;

  /*
   * Right-click menus. Grouped the way Figma groups its menu (clipboard, pick
   * and order, structure, transform, layer, destructive last), and built only
   * from commands that already exist: the hints are the catalogue's own
   * shortcuts, localised, so the menu teaches the keys rather than inventing
   * new ones.
   */
  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  const hint = (id: CommandId): string | undefined => {
    const raw = COMMAND_CATALOG.find((def) => def.id === id)?.shortcut;
    return raw ? localizeShortcutHint(raw, api.platform) : undefined;
  };

  const layerSubmenu = (layerId: string, opts: { forSelection: boolean }): PlanMenuEntry[] => {
    const layer = LAYERS.find((candidate) => candidate.id === layerId);
    const label = layer?.label ?? layerId;
    const isVisible = visible.has(layerId);
    const isLocked = lockedLayers.has(layerId);
    const isFocused = focusLayerId === layerId;
    const count = doc ? new Set(doc.scene.primitives.filter((p) => p.discipline === layerId).map((p) => p.selectId)).size : 0;
    const onlyThis = visible.size === 1 && isVisible;
    return [
      {
        id: 'layer-visible',
        label: isVisible ? `Hide ${label}` : `Show ${label}`,
        onSelect: () => {
          toggleLayer(layerId);
          // Hiding the layer the selection is on would leave invisible items
          // selected, where the next Delete would quietly take them.
          if (isVisible && opts.forSelection) setSelectedIds([]);
          showStatus(`${label} ${isVisible ? 'hidden' : 'shown'}`, 2000);
        },
      },
      {
        id: 'layer-lock',
        label: isLocked ? `Unlock ${label}` : `Lock ${label}`,
        onSelect: () => {
          toggleLayerLock(layerId);
          if (!isLocked && opts.forSelection) setSelectedIds([]);
          showStatus(`${label} ${isLocked ? 'unlocked' : 'locked'}`, 2000);
        },
      },
      {
        id: 'layer-print',
        label: 'Include when printing',
        checked: !unprintedLayers.has(layerId),
        onSelect: () => toggleLayerPrinted(layerId),
      },
      { id: 'layer-sep-1', separator: true },
      {
        id: 'layer-focus',
        label: isFocused ? 'Leave focus' : `Focus on ${label}`,
        disabled: count === 0,
        onSelect: () => focusLayer(layerId),
      },
      {
        id: 'layer-only',
        label: onlyThis ? 'Show all layers' : `Show only ${label}`,
        onSelect: () => (onlyThis ? setAllLayersVisible(true) : showOnlyLayer(layerId)),
      },
      {
        id: 'layer-select',
        label: `Select everything on ${label}`,
        disabled: count === 0 || !isVisible || isLocked,
        onSelect: () => selectLayer(layerId),
      },
    ];
  };

  const layerMenuItems = (layerId: string): PlanMenuEntry[] => {
    const entries = layerSubmenu(layerId, { forSelection: false });
    const hidden = LAYERS.length - LAYERS.filter((layer) => visible.has(layer.id)).length;
    if (hidden > 0 && !entries.some((entry) => entry.id === 'layer-only' && 'label' in entry && entry.label === 'Show all layers')) {
      entries.push({
        id: 'layer-show-all',
        label: `Show all layers (${hidden} hidden)`,
        onSelect: () => setAllLayersVisible(true),
      });
    }
    return entries;
  };

  /** Opens (or, on a second click, closes) a top-bar menu under its button. */
  const toggleToolbarMenu = (kind: 'view' | 'more' | 'help', button: HTMLElement | null) => {
    if (!button) return;
    setToolbarMenu((open) => {
      if (open?.kind === kind) return null;
      const rect = button.getBoundingClientRect();
      // View opens from its left edge; More sits at the window edge, so it
      // opens leftward from its right edge (the menu flips when it would clip).
      return {
        kind,
        at: { x: Math.round(kind === 'view' ? rect.left : rect.right), y: Math.round(rect.bottom + 6) },
        anchor: button,
      };
    });
  };

  /**
   * The View menu: what the plan shows. It replaces five unlabelled icon
   * toggles (sheet, site plan, grid, stack markers, sightlines) that sat in a
   * row on the top bar; each is here by name, with its tick and its key.
   */
  /* ── Docking the right-hand panels ─────────────────────────────────────
   * Properties, Layers and Room are tabs in groups; groups stack top to
   * bottom inside columns (panel-layout.ts). Drag a tab onto another group's
   * tabs to join it, onto a group's body to add it as a tab there, or onto
   * one of the Left / Right / Top / Bottom strips round a group's edges to
   * dock it on that side. Right-click a tab (or View › Panel layout) for the
   * same moves without dragging. */
  const PANE_DRAG_TYPE = 'application/x-venuedraft-pane';
  const paneIcon = (pane: PaneId): ReactNode =>
    pane === 'properties' ? <IconEdit size={14} /> : pane === 'layers' ? <IconLayers size={14} /> : <IconDrawRect size={14} />;
  const dropPane = (target: PaneDropTarget): void => {
    const pane = draggingPane;
    setDraggingPane(null);
    setPaneDrop(null);
    if (!pane || !canDropPane(panelLayout, pane, target)) return;
    setPanelLayout((layout) => movePane(layout, pane, target));
  };
  const sameDrop = (a: PaneDropTarget | null, b: PaneDropTarget): boolean => !!a && JSON.stringify(a) === JSON.stringify(b);
  const offerDrop = (event: ReactDragEvent, target: PaneDropTarget): void => {
    if (!draggingPane || !canDropPane(panelLayout, draggingPane, target)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    if (!sameDrop(paneDrop, target)) setPaneDrop(target);
  };
  const tabDropIndex = (event: ReactDragEvent<HTMLElement>): number => {
    const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-pane-tab]')];
    const at = tabs.findIndex((tab) => {
      const box = tab.getBoundingClientRect();
      return event.clientX < box.left + box.width / 2;
    });
    return at < 0 ? tabs.length : at;
  };
  const DOCK_SIDE_LABELS: Record<DockSide, string> = {
    left: 'Dock left',
    right: 'Dock right',
    top: 'Dock top',
    bottom: 'Dock bottom',
  };
  const groupName = (group: PanelGroup): string => group.panes.map((p) => PANE_LABELS[p]).join(' and ');
  const paneMenuItems = (pane: PaneId): PlanMenuEntry[] => {
    const from = groupOf(panelLayout, pane);
    const entries: PlanMenuEntry[] = [{ id: 'pane-heading', heading: `${PANE_LABELS[pane]} panel` }];
    if (!from) return entries;
    for (const side of DOCK_SIDES) {
      const target = sideTarget(from, side);
      entries.push({
        id: `pane-${side}`,
        label: `${DOCK_SIDE_LABELS[side]}`,
        disabled: !canDropPane(panelLayout, pane, target),
        onSelect: () => setPanelLayout((layout) => movePane(layout, pane, target)),
      });
    }
    panelLayout.columns.forEach((column, col) =>
      column.forEach((group, row) => {
        if (col === from.col && row === from.row) return;
        entries.push({
          id: `pane-join-${col}-${row}`,
          label: `Add as a tab with ${groupName(group)}`,
          onSelect: () => setPanelLayout((layout) => movePane(layout, pane, { kind: 'tab', col, row })),
        });
      }),
    );
    entries.push({ id: 'pane-sep', separator: true }, ...panelLayoutMenuItems());
    return entries;
  };
  /** Move Layers out next to Properties on one side, keeping Properties in front. */
  const dockLayersBy = (side: DockSide) =>
    setPanelLayout((layout) => {
      const at = groupOf(layout, 'properties');
      if (!at) return layout;
      return activatePane(movePane(layout, 'layers', sideTarget(at, side)), 'properties');
    });
  /** Shared by the tab menu and View › Panel layout. */
  const panelLayoutMenuItems = (): PlanMenuEntry[] => {
    const props = groupOf(panelLayout, 'properties');
    const layers = groupOf(panelLayout, 'layers');
    const layersAlone = !!layers && groupAt(panelLayout, layers)!.panes.length === 1;
    const beside = !!props && !!layers && layersAlone && layers.col === props.col + 1 && panelLayout.columns[layers.col].length === 1;
    const below = !!props && !!layers && layersAlone && layers.col === props.col && layers.row === props.row + 1;
    return [
      {
        id: 'layers-under-properties',
        label: 'Show Layers under Properties',
        checked: panelLayout.layersUnderProperties,
        onSelect: () => setPanelLayout((layout) => setLayersUnderProperties(layout, !layout.layersUnderProperties)),
      },
      {
        id: 'layers-beside-properties',
        label: 'Put Layers beside Properties',
        checked: beside,
        disabled: beside || !props || !canDropPane(panelLayout, 'layers', sideTarget(props, 'right')),
        onSelect: () => dockLayersBy('right'),
      },
      {
        id: 'layers-below-properties',
        label: 'Put Layers below Properties',
        checked: below,
        disabled: below || !props || !canDropPane(panelLayout, 'layers', sideTarget(props, 'bottom')),
        onSelect: () => dockLayersBy('bottom'),
      },
      {
        id: 'reset-panel-layout',
        label: 'Reset panel layout',
        disabled: isDefaultPanelLayout(panelLayout),
        onSelect: () => runCommand('view.panels-reset'),
      },
    ];
  };
  const renderPaneGroup = (group: PanelGroup, col: number, row: number, number: number, many: boolean): ReactNode => {
    const at = { col, row };
    const joinHere: PaneDropTarget = { kind: 'tab', col, row };
    const attachedHere = attachedLayersAt?.col === col && attachedLayersAt.row === row;
    const ownSlots = group.panes.filter((pane) => !(pane === 'layers' && attachedLayersAt));
    const isJoinTarget = sameDrop(paneDrop, joinHere);
    const dropIndex = paneDrop?.kind === 'tab' && paneDrop.col === col && paneDrop.row === row ? paneDrop.index : undefined;
    return (
      <section
        key={group.panes.join('+')}
        className={`dock-group${isJoinTarget ? ' is-drop-target' : ''}`}
        aria-label={`${groupName(group)} panel`}
        onDragOver={(event) => offerDrop(event, joinHere)}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaneDrop(null);
        }}
        onDrop={(event) => {
          event.preventDefault();
          dropPane(joinHere);
        }}
      >
        <nav
          className="inspector-tabs"
          aria-label={many ? `Plan inspector, panel group ${number}` : 'Plan inspector'}
          onDragOver={(event) => offerDrop(event, { kind: 'tab', col, row, index: tabDropIndex(event) })}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            dropPane({ kind: 'tab', col, row, index: tabDropIndex(event) });
          }}
        >
          {group.panes.map((pane, ti) => (
            <button
              key={pane}
              type="button"
              data-pane-tab={pane}
              className={`${group.active === pane ? 'active' : ''}${dropIndex === ti ? ' is-drop-before' : ''}${
                dropIndex === group.panes.length && ti === group.panes.length - 1 ? ' is-drop-after' : ''
              }${draggingPane === pane ? ' is-dragging' : ''}`}
              draggable
              title="Drag to dock left, right, top or bottom · right-click for layout"
              onDragStart={(event) => {
                event.dataTransfer.setData(PANE_DRAG_TYPE, pane);
                event.dataTransfer.effectAllowed = 'move';
                // Changing the DOM inside dragstart cancels the drag in
                // Chromium, so the drop zones appear a tick later.
                window.setTimeout(() => setDraggingPane(pane), 0);
              }}
              onDragEnd={() => {
                setDraggingPane(null);
                setPaneDrop(null);
              }}
              onClick={() => setInspectorTab(pane)}
              onContextMenu={(event) => {
                event.preventDefault();
                setPaneMenu({ pane, at: { x: event.clientX, y: event.clientY }, anchor: event.currentTarget });
              }}
              aria-current={group.active === pane ? 'page' : undefined}
            >
              <span className="inspector-tab-icon" aria-hidden>
                {paneIcon(pane)}
              </span>
              <span>{PANE_LABELS[pane]}</span>
            </button>
          ))}
        </nav>
        <div className="dock-group-body">
          {ownSlots.map((pane) => (
            <div key={pane} ref={paneSlotRefs[pane]} className="dock-pane" data-pane={pane} hidden={group.active !== pane} />
          ))}
          {attachedHere && (
            <div className={`dock-attached${panelLayout.attachedLayersFolded ? ' is-folded' : ''}`}>
              <div className="dock-attached-head">
                <button
                  type="button"
                  className="dock-attached-fold"
                  aria-expanded={!panelLayout.attachedLayersFolded}
                  onClick={() => setPanelLayout((layout) => setAttachedLayersFolded(layout, !layout.attachedLayersFolded))}
                >
                  <IconChevronDown size={11} />
                  <span>Layers</span>
                </button>
                <button
                  type="button"
                  className="dock-attached-action"
                  aria-label="Put Layers beside Properties"
                  data-tooltip="Put Layers beside Properties"
                  disabled={!canDropPane(panelLayout, 'layers', sideTarget(at, 'right'))}
                  onClick={() => dockLayersBy('right')}
                >
                  <IconSideBySide size={14} />
                </button>
                <button
                  type="button"
                  className="dock-attached-action"
                  aria-label="Stop showing Layers under Properties"
                  data-tooltip="Stop showing Layers here (View › Panel layout brings it back)"
                  onClick={() => setPanelLayout((layout) => setLayersUnderProperties(layout, false))}
                >
                  <IconClose size={12} />
                </button>
              </div>
              <div
                ref={paneSlotRefs.layers}
                className="dock-pane"
                data-pane="layers"
                hidden={panelLayout.attachedLayersFolded}
              />
            </div>
          )}
        </div>
        {draggingPane &&
          DOCK_SIDES.map((side) => {
            const target = sideTarget(at, side);
            if (!canDropPane(panelLayout, draggingPane, target)) return null;
            return (
              <div
                key={side}
                className={`dock-split-zone is-${side}${sameDrop(paneDrop, target) ? ' is-active' : ''}`}
                aria-hidden
                onDragOver={(event) => offerDrop(event, target)}
                onDrop={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  dropPane(target);
                }}
              >
                <span>{DOCK_SIDE_LABELS[side]}</span>
              </div>
            );
          })}
      </section>
    );
  };
  const renderPaneColumns = (): ReactNode => {
    const many = allGroups(panelLayout).length > 1;
    let number = 0;
    return (
      <div
        className={`dock-columns${draggingPane ? ' is-dragging-pane' : ''}`}
        data-columns={panelLayout.columns.length}
      >
        {panelLayout.columns.map((column, col) => (
          <div key={column.map((g) => g.panes.join('+')).join('/')} className="dock-column">
            {column.map((group, row) => renderPaneGroup(group, col, row, ++number, many))}
          </div>
        ))}
      </div>
    );
  };

  const viewMenuItems = (): PlanMenuEntry[] => [
    { id: 'show-heading', heading: 'Show on plan' },
    { id: 'grid', label: 'Grid', shortcut: hint('view.grid'), checked: showGrid, onSelect: () => runCommand('view.grid') },
    { id: 'stack', label: 'Stack markers', checked: showStackPeek, onSelect: () => runCommand('view.stack') },
    { id: 'sight', label: 'Sightline grades on seats', checked: showSightlineMarkers, onSelect: () => runCommand('view.sight') },
    { id: 'labels-level', label: 'Keep labels level when turned', checked: levelLabels, onSelect: () => runCommand('view.labels-level') },
    { id: 'sep-floors', separator: true },
    { id: 'floors-heading', heading: multiFloor ? `Floors · ${activeFloorName}` : 'Floors' },
    multiFloor
      ? { id: 'floors-manage', label: 'Floors, stairs and elevators…', onSelect: () => runCommand('floors.manage') }
      : { id: 'floors-add', label: 'Add a floor', disabled: !doc?.editable, onSelect: () => runCommand('floors.add') },
    { id: 'sep-sheet', separator: true },
    { id: 'sheet-heading', heading: 'Sheet' },
    { id: 'sheet-paper', label: 'Paper', checked: paper, onSelect: () => setPaper(true) },
    { id: 'sheet-dark', label: 'Dark', checked: !paper, onSelect: () => setPaper(false) },
    {
      id: 'site-plan',
      label: planBackground ? 'Site plan underlay…' : 'Add a site plan or CAD drawing…',
      checked: !!planBackground?.visible,
      onSelect: () => setBackgroundOpen(true),
    },
    { id: 'sep-zoom', separator: true },
    { id: 'fit', label: 'Zoom to fit', shortcut: hint('view.fit'), onSelect: () => runCommand('view.fit') },
    {
      id: 'turn-view',
      label: 'Turn view',
      disabled: planView !== 'top',
      submenu: [
        { id: 'turn-left', label: 'Turn left 90°', shortcut: hint('view.rotate-left'), onSelect: () => runCommand('view.rotate-left') },
        { id: 'turn-right', label: 'Turn right 90°', shortcut: hint('view.rotate-right'), onSelect: () => runCommand('view.rotate-right') },
        {
          id: 'turn-reset',
          label: 'North up',
          shortcut: hint('view.rotate-reset'),
          disabled: viewRotation === 0,
          onSelect: () => runCommand('view.rotate-reset'),
        },
      ],
    },
    { id: 'sep-chrome', separator: true },
    { id: 'panel-layout', label: 'Panel layout', submenu: panelLayoutMenuItems() },
    { id: 'panels', label: 'Hide panels', shortcut: hint('view.panels'), onSelect: () => runCommand('view.panels') },
    { id: 'present', label: 'Present', shortcut: hint('view.present'), onSelect: () => runCommand('view.present') },
  ];

  /**
   * The More menu: the file, export and app actions that have no button of
   * their own. Grouped under headings so it reads at a glance; the two
   * entries that both opened Settings are one entry now.
   */
  /**
   * Help: every way to learn VenueDraft behind one button, so the title bar
   * and Home no longer carry Guide, Ask AI, tour and shortcut links side by side.
   */
  const helpMenuItems = (): PlanMenuEntry[] => [
    { id: 'help-learn', heading: 'Learn' },
    { id: 'help-tour', label: 'Take the tour', onSelect: () => void runCommand('guide.open') },
    {
      id: 'help-tools',
      label: 'Tour every tool',
      onSelect: () => {
        setGuideTab('tools');
        setGuideOpen(true);
        setGuideSeen(true);
      },
    },
    { id: 'help-shortcuts', label: 'Keyboard shortcuts', shortcut: '?', onSelect: () => void runCommand('help.shortcuts') },
    { id: 'help-whats-new', label: "What's new", onSelect: () => void runCommand('help.whats-new') },
    { id: 'help-sep', separator: true },
    { id: 'help-do', heading: 'Get it done' },
    { id: 'help-search', label: 'Search commands…', shortcut: shortcut('K'), onSelect: () => setCommandPaletteOpen(true) },
    { id: 'help-quick', label: 'Quick actions', onSelect: () => void runCommand('ai.draw') },
    {
      id: 'help-ai',
      label: 'Connect your own AI…',
      onSelect: () => {
        setSettingsSection('ai');
        setSettingsOpen(true);
      },
    },
  ];

  const moreMenuItems = (): PlanMenuEntry[] => {
    const onPlan = view === 'plan' && !!doc;
    return [
      { id: 'file-heading', heading: 'File' },
      { id: 'open-folder', label: 'Open folder…', shortcut: hint('plan.open-folder'), disabled: busy, onSelect: () => openFolder() },
      { id: 'import-pdf', label: 'Build plan from PDF…', disabled: busy, onSelect: () => runCommand('plan.import-pdf') },
      ...(onPlan
        ? ([
            { id: 'save-as', label: 'Save as…', shortcut: hint('plan.save-as'), onSelect: () => runCommand('plan.save-as') },
            { id: 'sep-export', separator: true },
            { id: 'export-heading', heading: 'Export' },
            { id: 'print', label: 'Print to PDF…', shortcut: hint('plan.print'), onSelect: () => setPrintOpen(true) },
            { id: 'svg', label: 'Export as SVG…', shortcut: hint('plan.export-svg'), onSelect: () => exportSvg() },
            { id: 'dxf', label: 'Export as DXF for CAD…', shortcut: hint('plan.export-dxf'), onSelect: () => void exportDxf() },
          ] as PlanMenuEntry[])
        : []),
      { id: 'sep-app', separator: true },
      { id: 'app-heading', heading: 'VenueDraft' },
      { id: 'appearance', label: 'Dark interface', checked: darkMode, shortcut: hint('view.appearance'), onSelect: () => setAppearance(darkMode ? 'light' : 'dark') },
      { id: 'settings', label: 'Settings…', shortcut: hint('settings.open'), onSelect: () => setSettingsOpen(true) },
      { id: 'shortcuts', label: 'Keyboard shortcuts', shortcut: '?', onSelect: () => void runCommand('help.shortcuts') },
      { id: 'guide', label: 'Take the tour', onSelect: () => runCommand('guide.open') },
    ];
  };

  const planMenuItems = (menu: {
    plan: { x: number; y: number };
    stack: Array<{ id: number; name: string }>;
  }): PlanMenuEntry[] => {
    if (!doc) return [];
    const editable = !!doc.editable;
    const count = selectedIds.length;
    const many = count > 1;
    const clip = planClipboard;
    const pasteLabel = clip ? `${clip.count} item${clip.count === 1 ? '' : 's'}` : '';
    const entries: PlanMenuEntry[] = [];

    const pasteHere: PlanMenuItem = {
      id: 'paste-here',
      label: 'Paste here',
      disabled: !editable || !clip,
      onSelect: () => {
        void api.pastePlanObjects(menu.plan).then((reply) => {
          applied(reply as { ok: boolean; reason?: string; doc?: Doc; created?: number[] });
          if (reply.ok) showStatus(`Pasted ${reply.text ?? pasteLabel} here`);
        });
      },
    };

    // What the stack picker lists: every item under the pointer, so a chair
    // hidden under a table is one click away (Alt-click cycles the same list).
    const seen = new Map<string, number>();
    const stackItems: PlanMenuEntry[] = menu.stack.map((item) => {
      const prim = doc.scene.primitives.find((p) => (p.selectId || p.nodeId) === item.id);
      const base = (!/^Object \d+$/.test(item.name) && item.name) || prim?.owner || prim?.cls || 'Object';
      // Two pieces of the same kind stacked read as "Chair", "Chair 2".
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return { item, label: n > 1 ? `${base} ${n}` : base };
    }).map(({ item, label }) => ({
      id: `pick-${item.id}`,
      label,
      checked: selectedIds.length === 1 && selectedIds[0] === item.id,
      onSelect: () => {
        setSelectionScope(null);
        setSelectedIds([item.id]);
      },
    }));

    if (count === 0) {
      // Empty sheet: paste, selection, view.
      entries.push(
        pasteHere,
        {
          id: 'paste',
          label: 'Paste',
          shortcut: hint('edit.paste'),
          disabled: !editable || !clip,
          onSelect: () => runCommand('edit.paste'),
        },
        { id: 'sep-sel', separator: true },
        { id: 'select-all', label: 'Select all', shortcut: hint('edit.select-all'), onSelect: () => runCommand('edit.select-all') },
        { id: 'undo', label: 'Undo', shortcut: hint('edit.undo'), disabled: !doc.canUndo, onSelect: () => runCommand('edit.undo') },
        { id: 'redo', label: 'Redo', shortcut: hint('edit.redo'), disabled: !doc.canRedo, onSelect: () => runCommand('edit.redo') },
        { id: 'sep-view', separator: true },
        { id: 'fit', label: 'Zoom to fit', shortcut: hint('view.fit'), onSelect: () => runCommand('view.fit') },
        {
          id: 'turn-view',
          label: 'Turn view',
          disabled: planView !== 'top',
          submenu: [
            { id: 'turn-left', label: 'Turn left 90°', shortcut: hint('view.rotate-left'), onSelect: () => runCommand('view.rotate-left') },
            { id: 'turn-right', label: 'Turn right 90°', shortcut: hint('view.rotate-right'), onSelect: () => runCommand('view.rotate-right') },
            {
              id: 'turn-reset',
              label: 'North up',
              shortcut: hint('view.rotate-reset'),
              disabled: viewRotation === 0,
              onSelect: () => runCommand('view.rotate-reset'),
            },
          ],
        },
        { id: 'grid', label: 'Grid', shortcut: hint('view.grid'), checked: showGrid, onSelect: () => runCommand('view.grid') },
        { id: 'snap', label: 'Snap to grid', shortcut: hint('view.snap'), checked: snapStep > 0, onSelect: () => runCommand('view.snap') },
        { id: 'sep-tools', separator: true },
        { id: 'measure', label: 'Measure', shortcut: hint('tool.measure'), onSelect: () => runCommand('tool.measure') },
        {
          id: 'dimension-room',
          label: 'Dimension the room',
          disabled: !editable,
          onSelect: () => void dimensionRoomAutomatically(),
        },
      );
      if (isolationFocusIds != null) {
        entries.push(
          { id: 'sep-solo', separator: true },
          { id: 'exit-solo', label: focusLayerId ? 'Leave layer focus' : 'Show everything', onSelect: () => runCommand(focusLayerId ? 'view.focus-layer-exit' : 'isolation.exit') },
        );
      }
      const hidden = LAYERS.filter((layer) => !visible.has(layer.id)).length;
      if (hidden) {
        entries.push({ id: 'show-all-layers', label: `Show all layers (${hidden} hidden)`, onSelect: () => setAllLayersVisible(true) });
      }
      return entries;
    }

    // Something is selected.
    const selectedPrims = doc.scene.primitives.filter((p) => selectedIds.includes(p.selectId || p.nodeId));
    const disciplines = [...new Set(selectedPrims.map((p) => p.discipline))];
    const isStage = selectedPrims.some((p) => /stage|stairs|stair/i.test(p.owner || p.cls || ''));
    // Pipe and drape: carry the run on past its free end, or pick up the
    // whole run the section belongs to.
    const drapeRunEntries = (): PlanMenuEntry[] => {
      const ids = new Set(selectedIds);
      if (![...ids].some((id) => selectedPrims.some((p) => (p.selectId || p.nodeId) === id && isDrapeName(p.owner)))) return [];
      const items = collectJointItems(
        doc.scene.primitives.map((p) => ({ type: p.type, pts: p.pts, selectId: p.selectId || p.nodeId, owner: p.owner })),
      );
      const out: PlanMenuEntry[] = [];
      const only = selectedIds.length === 1 ? selectedIds[0]! : null;
      const offset = only != null ? nextSectionOffset(items, only) : null;
      if (offset && only != null) {
        out.push({
          id: 'drape-next',
          label: 'Add next drape section',
          disabled: !editable,
          onSelect: () => {
            void (async () => {
              const reply = (await api.batch('duplicate', [only], offset.dx, offset.dy, offset.mirrorAt ? { mirrorAt: offset.mirrorAt } : undefined)) as {
                ok: boolean;
                reason?: string;
                doc?: Doc;
                created?: number[];
              };
              applied(reply);
              if (reply.ok && reply.created?.[0] != null) {
                setSelectionScope(null);
                setSelectedIds([reply.created[0]]);
              }
            })();
          },
        });
      }
      const run = new Set<number>();
      for (const id of selectedIds) for (const member of connectedRun(items, id)) run.add(member);
      if (run.size > ids.size) {
        out.push({
          id: 'drape-run',
          label: `Select whole run (${run.size} pieces)`,
          onSelect: () => {
            setSelectionScope(null);
            setSelectedIds([...run]);
          },
        });
      }
      return out;
    };
    const centre = (() => {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of selectedPrims) {
        for (let i = 0; i + 1 < p.pts.length; i += 2) {
          minX = Math.min(minX, p.pts[i]!);
          maxX = Math.max(maxX, p.pts[i]!);
          minY = Math.min(minY, p.pts[i + 1]!);
          maxY = Math.max(maxY, p.pts[i + 1]!);
        }
      }
      return Number.isFinite(minX) ? { x: (minX + maxX) / 2, y: (minY + maxY) / 2 } : menu.plan;
    })();

    entries.push(
      { id: 'copy', label: 'Copy', shortcut: hint('edit.copy'), onSelect: () => runCommand('edit.copy') },
      pasteHere,
      {
        id: 'paste-replace',
        label: 'Paste to replace',
        disabled: !editable || !clip,
        onSelect: () => {
          // Delete first, while the selected ids are still the right ones,
          // then drop the clipboard centred where the selection was.
          const ids = [...selectedIds];
          void (async () => {
            const removed = (await api.batch('delete', ids)) as { ok: boolean; reason?: string; doc?: Doc };
            if (!removed.ok) {
              applied(removed);
              return;
            }
            const reply = await api.pastePlanObjects(centre);
            applied(reply as { ok: boolean; reason?: string; doc?: Doc; created?: number[] });
            if (reply.ok) showStatus(`Replaced ${ids.length} with ${reply.text ?? pasteLabel}`);
          })();
        },
      },
      { id: 'duplicate', label: 'Duplicate', shortcut: hint('edit.duplicate'), disabled: !editable, onSelect: () => runCommand('edit.duplicate') },
      ...drapeRunEntries(),
      { id: 'sep-pick', separator: true },
      ...(stackItems.length > 1
        ? [{ id: 'items-here', label: 'Select item here', submenu: stackItems } satisfies PlanMenuItem]
        : []),
      { id: 'front', label: 'Bring to front', disabled: !editable, onSelect: () => runCommand('edit.bring-to-front') },
      { id: 'back', label: 'Send to back', disabled: !editable, onSelect: () => runCommand('edit.send-to-back') },
      { id: 'sep-structure', separator: true },
      { id: 'group', label: 'Group selection', shortcut: hint('edit.group'), disabled: !editable || !many, onSelect: () => runCommand('edit.group') },
      { id: 'ungroup', label: 'Ungroup', shortcut: hint('edit.ungroup'), disabled: !editable, onSelect: () => runCommand('edit.ungroup') },
    );
    if (many) {
      entries.push({
        id: 'align',
        label: 'Align',
        disabled: !editable,
        submenu: [
          { id: 'align-left', label: 'Align left', onSelect: () => runCommand('edit.align-left') },
          { id: 'align-center', label: 'Align centers', onSelect: () => runCommand('edit.align-center') },
          { id: 'align-right', label: 'Align right', onSelect: () => runCommand('edit.align-right') },
          { id: 'sep-a', separator: true },
          { id: 'align-top', label: 'Align top', onSelect: () => runCommand('edit.align-top') },
          { id: 'align-middle', label: 'Align middles', onSelect: () => runCommand('edit.align-middle') },
          { id: 'align-bottom', label: 'Align bottom', onSelect: () => runCommand('edit.align-bottom') },
          { id: 'sep-d', separator: true },
          { id: 'dist-h', label: 'Space evenly across', disabled: count < 3, onSelect: () => runCommand('edit.distribute-horizontal') },
          { id: 'dist-v', label: 'Space evenly down', disabled: count < 3, onSelect: () => runCommand('edit.distribute-vertical') },
        ],
      });
    } else {
      entries.push({
        id: 'array',
        label: 'Array…',
        disabled: !editable,
        onSelect: () => {
          // The Array bar is already on screen for one selected item; take the
          // user straight to its first field.
          window.requestAnimationFrame(() => {
            const field = document.querySelector<HTMLInputElement>('input[aria-label="Array columns"]');
            field?.focus();
            field?.select();
          });
        },
      });
    }
    if (isStage) {
      entries.push({ id: 'edit-stage', label: 'Edit stage…', disabled: !editable, onSelect: () => void editStage() });
    }
    entries.push(
      { id: 'sep-transform', separator: true },
      { id: 'rotate-left', label: 'Rotate left 90°', shortcut: hint('edit.rotate-ccw'), disabled: !editable, onSelect: () => runCommand('edit.rotate-ccw') },
      { id: 'rotate-right', label: 'Rotate right 90°', shortcut: hint('edit.rotate-cw'), disabled: !editable, onSelect: () => runCommand('edit.rotate-cw') },
      { id: 'flip-h', label: 'Flip horizontal', disabled: !editable, onSelect: () => runCommand('edit.flip-horizontal') },
      { id: 'flip-v', label: 'Flip vertical', disabled: !editable, onSelect: () => runCommand('edit.flip-vertical') },
      { id: 'sep-layer', separator: true },
    );
    if (multiFloor) {
      const here = new Set(floorsInfo.items.filter((it) => selectedIds.includes(it.id)).map((it) => it.floor));
      const only = here.size === 1 ? floorsInfo.floors.find((f) => here.has(f.id)) : undefined;
      entries.push({
        id: 'floor',
        label: only ? `Floor: ${only.name}` : 'Floor',
        disabled: !editable || !here.size,
        submenu: [...floorsInfo.floors].reverse().map((f) => ({
          id: `floor-${f.id}`,
          label: `Move to ${f.name}`,
          checked: here.size === 1 && here.has(f.id),
          onSelect: () => void moveSelectionToFloor(f.id),
        })),
      });
    }
    if (disciplines.length === 1) {
      const layer = LAYERS.find((candidate) => candidate.id === disciplines[0]);
      entries.push({
        id: 'layer',
        label: `Layer: ${layer?.label ?? disciplines[0]}`,
        swatch: layer?.tint,
        submenu: layerSubmenu(disciplines[0]!, { forSelection: true }),
      });
    }
    entries.push(
      isolationFocusIds != null
        ? { id: 'exit-solo', label: focusLayerId ? 'Leave layer focus' : 'Show everything', onSelect: () => runCommand(focusLayerId ? 'view.focus-layer-exit' : 'isolation.exit') }
        : {
            id: 'solo',
            label: 'Show only this',
            onSelect: () => {
              setIsolationFocusIds([...selectedIds]);
              showStatus('Showing only this. Press Esc to show everything.', 3500);
            },
          },
      {
        id: 'properties',
        label: 'Properties',
        onSelect: () => {
          enterMode('inspect');
          setInspectorTab('properties');
        },
      },
      { id: 'sep-delete', separator: true },
      {
        id: 'delete',
        label: many ? `Delete ${count} items` : 'Delete',
        shortcut: hint('edit.delete'),
        disabled: !editable,
        danger: true,
        onSelect: () => runCommand('edit.delete'),
      },
    );
    return entries;
  };


  /**
   * The Plan workspace's single dock.
   *
   * Only Plan collapses to one column. Gear and Inventory are real
   * master-detail screens — a list on the left, the selected record on the
   * right — and folding those into one panel would cost the relationship the
   * layout is there to show.
   *
   * `dockOpen` is deliberately an OR over the four panel booleans rather than
   * a fifth piece of state: they are already derived from one mode, so any
   * separate flag could only ever disagree with them.
   */
  const planDock = view === 'plan' && !welcomeMode && !refineRoomOpen;
  /**
   * The agreed layout keeps the library on the left and Properties + Layers on
   * the right at the same time. The mode still decides the left panel; the
   * right panel is its own toggle (the sidebar button and the Properties tool),
   * remembered between launches.
   */
  const inspectorShown = planDock ? inspectorOpen || rightPanel : inspectorOpen;
  const leftShown = planDock && (railOpen || createDialogOpen || toolDockOpen);
  const dockOpen = planDock && (leftShown || inspectorShown);
  /**
   * Whether the contextual second row has anything to say.
   *
   * The ribbon reserves the row's 42px with bottom padding, so the answer has
   * to be known by the container as well as by the row itself — otherwise the
   * row goes away and leaves its empty band behind.
   */
  const quickbarVisible = textEditingId != null || wallEditLive || selectedIds.length > 0;

  /**
   * The plan has something drawn on it besides the room itself.
   *
   * Same rule as `landingModeFor`: four walls and nothing else is an empty
   * room, not a drawing. Used to decide whether a first-run offer still has a
   * first run to be part of.
   */
  const planHasDrawnContent = useMemo(
    () => (doc?.scene.primitives ?? []).some((primitive) => isContentLayer(primitive.layer)),
    [doc?.scene.primitives],
  );
  const [dockResizing, setDockResizing] = useState(false);

  /**
   * Drag the dock edge.
   *
   * Pointer capture rather than window listeners: the drag must keep tracking
   * when the cursor crosses onto the canvas, which swallows pointer events of
   * its own while a tool is armed.
   */
  const beginDockResize = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    setDockResizing(true);

    const onMove = (move: PointerEvent) => {
      const next = window.innerWidth - move.clientX;
      setDockWidth(Math.min(DOCK_MAX_WIDTH, Math.max(DOCK_MIN_WIDTH, next)));
    };
    const onUp = () => {
      setDockResizing(false);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  }, []);

  const commandContext = useMemo<CommandContext>(
    () => ({
      hasDoc: !!doc,
      editable: !!doc?.editable,
      workspace: view,
      welcome: welcomeMode,
      shellMode,
    }),
    [doc, view, welcomeMode, shellMode],
  );

  // Tell a Stream Deck which page fits what is on screen: the item page while
  // something is selected, walls while editing the room, view while panning,
  // the number pad while the calculator is open.
  const handOn = isPressed(tool, HAND);
  useEffect(() => {
    api.reportControlContext(
      pickControlContext({
        calculator: calculatorOpen,
        wallEditing: Boolean(wallEditLive),
        selection: selectedIds.length,
        panning: handOn,
      }),
    );
  }, [calculatorOpen, wallEditLive, selectedIds.length, handOn]);

  /**
   * The picked wall's +1″ / −1″ (Push, Length or Curve, as chosen), and
   * stepping the pick between walls. Kept in a ref so the toolbar and the
   * command handler (Stream Deck and Loupedeck buttons) share one copy.
   */
  const wallActionsRef = useRef({ nudge: (_sign: 1 | -1) => {}, step: (_by: 1 | -1) => {} });
  wallActionsRef.current = {
    nudge: (sign) => {
      const index = wallPickIndex ?? wallEdit?.selected;
      const wall = index != null ? wallEdit?.walls.find((entry) => entry.index === index) : null;
      if (index == null || !wall) {
        showStatus('Pick a wall first', 2000);
        return;
      }
      void (async () => {
        let reply;
        if (wallEditGesture === 'length') {
          reply = await api.roomWallLength(index, Math.max(UNITS_PER_INCH, wall.length + sign * UNITS_PER_INCH));
        } else if (wallEditGesture === 'push') {
          reply = await api.roomWallOffset(index, sign * UNITS_PER_INCH);
        } else {
          const dx = wall.endX - wall.startX;
          const dy = wall.endY - wall.startY;
          const chord = Math.hypot(dx, dy) || 1;
          const nx = dy / chord;
          const ny = -dx / chord;
          const bulge = wall.bulge ?? 0;
          const existing = bulge ? (bulge * chord) / 2 : 0;
          const next = existing + sign * UNITS_PER_INCH;
          if (Math.abs(next) < 1) reply = await api.roomCurve(index, 0);
          else {
            reply = await api.roomCurveThrough(index, {
              x: (wall.startX + wall.endX) / 2 + nx * next,
              y: (wall.startY + wall.endY) / 2 + ny * next,
            });
          }
        }
        if (!reply.ok) {
          notify(reply.reason ?? 'That wall could not be changed');
          return;
        }
        if (reply.doc) setDoc(reply.doc as Doc);
        showStatus(`Wall ${index + 1} · ${sign > 0 ? '+' : '−'}1″`);
      })();
    },
    step: (by) => {
      const walls = wallEdit?.walls ?? [];
      if (!walls.length) {
        showStatus('Open Edit room to pick walls', 2000);
        return;
      }
      const current = wallPickIndex ?? wallEdit?.selected ?? walls[0]!.index;
      const at = Math.max(0, walls.findIndex((entry) => entry.index === current));
      const next = walls[(at + by + walls.length) % walls.length]!;
      setWallPickIndex(next.index);
      showStatus(`Wall ${next.index + 1} selected · ${wallEditGesture}`, 2000);
    },
  };

  const runCommand = useCallback(
    (id: CommandId) => {
      if (id !== 'palette.open') setLastCommandId(id);
      switch (id) {
        case 'palette.open':
          setCommandPaletteOpen(true);
          return;
        case 'plan.new':
          void openNewPlanDialog();
          return;
        case 'plan.open':
          void openFile();
          return;
        case 'plan.import-pdf':
          setPdfImportOpen(true);
          return;
        case 'plan.open-folder':
          void openFolder();
          return;
        case 'plan.save':
          if (view === 'gear') void saveGear(false);
          else void save(false);
          return;
        case 'plan.save-as':
          if (view === 'gear') void saveGear(true);
          else void save(true);
          return;
        case 'plan.fix-show':
          if (view === 'plan') void fixShow();
          return;
        case 'plan.print':
          setPrintOpen(true);
          return;
        case 'plan.export-dxf':
          if (view === 'plan') void exportDxf();
          return;
        case 'plan.export-svg':
          if (view === 'plan') void exportSvg();
          return;
        case 'workspace.plan':
          setPlanFolderWorkspaceOpen(false);
          setView('plan');
          return;
        case 'workspace.gear':
          setPlanFolderWorkspaceOpen(false);
          setView('gear');
          return;
        case 'workspace.inventory':
          setPlanFolderWorkspaceOpen(false);
          setView('inventory');
          return;
        case 'mode.browse':
          setShellMode('browse');
          return;
        case 'mode.place':
          setShellMode('place');
          return;
        case 'mode.inspect':
          setShellMode('inspect');
          return;
        case 'mode.setup':
          setShellMode('setup');
          return;
        case 'mode.draw':
          setShellMode('draw');
          return;
        case 'mode.none':
          setShellMode('none');
          return;
        case 'view.fit':
          setFitToken((t) => t + 1);
          return;
        case 'view.zoom-selection':
          if (!selectedIds.length || !jumpToItems(selectedIds)) {
            showStatus('Select something first, then Go to selection', 2600);
          }
          return;
        case 'view.zoom-in':
          setZoomRequest((r) => ({ factor: 1.3, n: r.n + 1 }));
          return;
        case 'view.zoom-out':
          setZoomRequest((r) => ({ factor: 1 / 1.3, n: r.n + 1 }));
          return;
        case 'wall.push':
        case 'wall.length':
        case 'wall.curve': {
          const gesture = id === 'wall.push' ? 'push' : id === 'wall.length' ? 'length' : 'curve';
          setWallEditGesture(gesture);
          showStatus(`Wall editing: ${gesture}`, 1600);
          return;
        }
        case 'wall.nudge-out':
          wallActionsRef.current.nudge(1);
          return;
        case 'wall.nudge-in':
          wallActionsRef.current.nudge(-1);
          return;
        case 'wall.next':
          wallActionsRef.current.step(1);
          return;
        case 'wall.previous':
          wallActionsRef.current.step(-1);
          return;
        case 'view.rotate-left':
          announceTurn(turnView(-90, 'by'));
          return;
        case 'view.rotate-right':
          announceTurn(turnView(90, 'by'));
          return;
        case 'view.rotate-reset':
          announceTurn(turnView(0));
          return;
        case 'view.appearance':
          setAppearance(darkMode ? 'light' : 'dark');
          return;
        case 'view.labels-level':
          showStatus(
            levelLabels
              ? 'Labels turn with the plan when the view turns'
              : 'Labels stay as drawn when the view turns',
            2500,
          );
          toggleLevelLabels();
          return;
        case 'view.grid':
          void toggleGrid();
          return;
        case 'view.stack': {
          const next = !showStackPeek;
          setShowStackPeek(next);
          void api.settingsPatch({ drawing: { showStackPeek: next } }).catch(() => undefined);
          return;
        }
        case 'view.sight': {
          const next = !showSightlineMarkers;
          setShowSightlineMarkers(next);
          void api.settingsPatch({ drawing: { showSightlineMarkers: next } }).catch(() => undefined);
          return;
        }
        case 'view.top':
          setPlanView('top');
          showStatus('Top view', 2200);
          return;
        case 'view.front':
          setPlanView('front');
          showStatus('Front elevation', 2200);
          return;
        case 'view.side':
          setPlanView('side');
          showStatus('Side elevation', 2200);
          return;
        case 'view.3d':
          setPlanView('3d');
          showStatus('3D view · drag to orbit, double-click to fit', 2600);
          return;
        case 'view.panels':
          setChrome((current) => (current === 'normal' ? 'hidden' : 'normal'));
          return;
        case 'view.present':
          setChrome((current) => (current === 'present' ? 'normal' : 'present'));
          return;
        case 'view.panels-reset':
          setPanelLayout((layout) => resetPanelLayout(layout));
          setRightPanel(true);
          showStatus('Panel layout reset', 2200);
          return;
        case 'view.focus-layer-exit':
          setIsolationFocusIds(null);
          setFocusLayerId(null);
          return;
        case 'isolation.exit':
          if (isolationFocusIds != null) {
            setIsolationFocusIds(null);
            showStatus('Showing everything');
          }
          return;
        case 'seating.variant-save':
          void saveSeatingLayoutVariant();
          return;
        case 'tool.select':
          dispatchTool({ type: 'pick', choice: SELECT });
          return;
        case 'tool.hand':
          dispatchTool({ type: 'toggle', choice: HAND });
          return;
        case 'tool.line':
        case 'tool.rect':
        case 'tool.ellipse': {
          const { refusal } = dispatchTool({ type: 'toggle', choice: drawChoice(id.slice('tool.'.length) as 'line' | 'rect' | 'ellipse') });
          if (refusal) notify(refusal);
          return;
        }
        case 'tool.text':
          activateTextTool();
          return;
        case 'tool.measure':
          toggleMeasure();
          return;
        case 'tool.dimension':
          toggleDimension();
          return;
        case 'room.edit':
          openRoomEditWorkspace('room');
          return;
        case 'room.walls':
          toggleEditWalls();
          return;
        case 'room.outline':
          dispatchTool({ type: 'pick', choice: roomOutlineChoice });
          return;
        case 'seating.planner':
          openOverlay('seating');
          return;
        case 'stage.build':
          setBuildStageOpen(true);
          return;
        case 'insert.open':
          setShellMode('place');
          setEquipmentSource('inventory');
          setAddCategory('all');
          return;
        case 'shape.wizard':
          setShapeWizardSeed(null);
          setShapeWizardOpen(true);
          return;
        case 'calc.open':
          openOverlay('calculator');
          closeOverlay('seating');
          return;
        case 'calc.pop-out':
          popOutCalculator();
          return;
        case 'calc.quick':
          // A button on a Stream Deck or Loupedeck: the calculator over the
          // plan when one is showing, otherwise its own small window.
          if (doc && view === 'plan') {
            openOverlay('calculator');
            closeOverlay('seating');
          } else {
            popOutCalculator();
          }
          return;
        case 'inventory.new-item':
          setPlanFolderWorkspaceOpen(false);
          setView('inventory');
          setNewAssetRequest((n) => n + 1);
          return;
        case 'window.open-beside':
          void openPlanBeside('open');
          return;
        case 'window.new-beside':
          void openPlanBeside('new');
          return;
        case 'window.next':
          void focusOtherPlanWindow();
          return;
        case 'plan.reload-gear':
          void reloadGear();
          return;
        case 'settings.open':
          setSettingsOpen(true);
          return;
        case 'help.shortcuts':
          setShortcutsOpen(true);
          return;
        case 'help.whats-new':
          setChangelogOpen(true);
          return;
        case 'guide.open':
          setGuideTab('quick');
          setGuideOpen(true);
          setGuideSeen(true);
          return;
        case 'ai.draw':
          setGuideTab('ai');
          setGuideOpen(true);
          setGuideSeen(true);
          return;
        case 'edit.undo':
          void undo();
          return;
        case 'edit.redo':
          void redo();
          return;
        case 'edit.select-all':
          selectAll();
          return;
        case 'edit.duplicate':
          void duplicateSelection();
          return;
        case 'edit.delete':
          void deleteSelection();
          return;
        case 'edit.group':
          void groupPlanSelection();
          return;
        case 'edit.ungroup':
          void ungroupPlanSelection();
          return;
        case 'edit.copy':
          void copyPlanSelection();
          return;
        case 'edit.paste':
          void pastePlanSelection();
          return;
        case 'edit.rotate-cw':
          void rotateSelection(90);
          return;
        case 'edit.rotate-15':
          void rotateSelection(15);
          return;
        case 'edit.rotate-ccw-15':
          void rotateSelection(-15);
          return;
        case 'edit.rotate-ccw':
          void rotateSelection(-90);
          return;
        case 'edit.flip-horizontal':
          void flipSelection('horizontal');
          return;
        case 'edit.flip-vertical':
          void flipSelection('vertical');
          return;
        case 'edit.align-left':
        case 'edit.align-center':
        case 'edit.align-right':
        case 'edit.align-top':
        case 'edit.align-middle':
        case 'edit.align-bottom':
        case 'edit.distribute-horizontal':
        case 'edit.distribute-vertical':
          // The command id and the arrange mode are the same word after the
          // prefix, so there is nothing to keep in step by hand.
          void arrangeSelection(id.slice('edit.'.length) as Parameters<typeof arrangeSelection>[0]);
          return;
        case 'edit.bring-to-front':
          void reorderSelection('bring-to-front');
          return;
        case 'edit.send-to-back':
          void reorderSelection('send-to-back');
          return;
        case 'plan.dimension-room':
          void dimensionRoomAutomatically();
          return;
        case 'plan.dimension-room-corners':
          void dimensionRoomAutomatically({ corners: true });
          return;
        case 'view.layers-show-all':
          setAllLayersVisible(true);
          return;
        case 'view.layers-hide-all':
          setAllLayersVisible(false);
          return;
        case 'view.snap':
          toggleSnap();
          return;
        case 'floors.add':
          void editFloor({ op: 'add' });
          return;
        case 'floors.manage':
          if (!multiFloor) void editFloor({ op: 'add' });
          else {
            if (planView !== 'top' && planView !== '3d') setPlanView('top');
            setFloorsOpen(true);
          }
          return;
        case 'floors.up':
          stepFloor(1);
          return;
        case 'floors.down':
          stepFloor(-1);
          return;
        case 'floors.add-stairs':
          void addFloorLink('stair');
          return;
        case 'floors.add-elevator':
          void addFloorLink('elevator');
          return;
        default:
          return;
      }
    },
    [
      turnView,
      announceTurn,
      levelLabels,
      toggleLevelLabels,
      openFile,
      openFolder,
      openNewPlanDialog,
      save,
      saveGear,
      exportDxf,
      exportSvg,
      view,
      setShellMode,
      toggleGrid,
      showStackPeek,
      showSightlineMarkers,
      dispatchTool,
      activateTextTool,
      toggleMeasure,
      toggleDimension,
      openRoomEditWorkspace,
      toggleEditWalls,
      selectAll,
      undo,
      redo,
      duplicateSelection,
      deleteSelection,
      groupPlanSelection,
      ungroupPlanSelection,
      copyPlanSelection,
      pastePlanSelection,
      rotateSelection,
      flipSelection,
      arrangeSelection,
      reorderSelection,
      dimensionRoomAutomatically,
      setAllLayersVisible,
      toggleSnap,
      saveSeatingLayoutVariant,
      isolationFocusIds,
      showStatus,
      doc,
      openOverlay,
      closeOverlay,
      popOutCalculator,
      reloadGear,
      darkMode,
      selectedIds,
      jumpToItems,
      editFloor,
      multiFloor,
      planView,
      stepFloor,
      addFloorLink,
    ],
  );

  const guideContext = useMemo<GuideContext>(
    () => ({
      hasDoc: !!doc,
      editable: !!doc?.editable,
      hasRoom: !!doc?.hasRoom,
      revision: doc?.revision ?? 0,
      lastCommandId,
    }),
    [doc, lastCommandId],
  );

  const commandCatalog = useMemo<RunnableCommand[]>(
    () =>
      COMMAND_CATALOG.map((def) => ({
        ...def,
        run: () => runCommand(def.id),
      })),
    [runCommand],
  );

  useEffect(() => {
    return api.onCommandRun(({ id, requestId }) => {
      if (!isCommandId(id)) {
        api.replyCommandRun({ requestId, ok: false, reason: `Unknown command: ${id}` });
        return;
      }
      try {
        runCommand(id);
        api.replyCommandRun({ requestId, ok: true, id });
      } catch (error) {
        api.replyCommandRun({
          requestId,
          ok: false,
          id,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    });
  }, [runCommand]);

  // The user's own AI assistant asked to read or build from a PDF floor plan.
  // The page has to be drawn to be read, so the window does it and answers.
  useEffect(() => {
    return api.onPdfAgentRequest((request) => {
      void (async () => {
        try {
          const reply = await runPdfAgentRequest(request, api as never);
          if (reply.ok && reply.doc) {
            if (reply.newPlan) adopt(reply.doc as Doc, 'canvas');
            else setDoc(reply.doc as Doc);
          }
          await api.pdfAgentReply(request.id, { ok: reply.ok, reason: reply.reason, result: reply.result });
        } catch (error) {
          await api.pdfAgentReply(request.id, {
            ok: false,
            reason: error instanceof Error ? error.message : String(error),
          });
        }
      })();
    });
  }, [adopt]);

  // The user's own AI assistant asked about, or changed, something that lives in
  // the window rather than the file: layers shown/locked/printed, single items
  // hidden or locked, the selection, the view, and the drawing as the sheet
  // shows it. Read through a ref so the answer is always about the window as
  // it is now, not as it was when this listener was installed.
  const agentUiRef = useRef<(op: string, args: Record<string, unknown>) => Promise<unknown>>(async () => null);
  agentUiRef.current = async (op, args) => {
    const scene = doc?.scene;
    const countOn = (layerId: string) =>
      scene ? new Set(scene.primitives.filter((p) => p.discipline === layerId).map((p) => p.selectId)).size : 0;
    const bool = (value: unknown): boolean | undefined => (typeof value === 'boolean' ? value : undefined);
    const idsOf = (value: unknown): number[] =>
      Array.isArray(value) ? value.map(Number).filter((id) => Number.isSafeInteger(id)) : [];
    const turnTo = (set: Set<string>, id: string, on: boolean | undefined) => {
      if (on === undefined) return set;
      const next = new Set(set);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    };
    switch (op) {
      case 'layers.get':
        return {
          layers: LAYERS.map((layer) => ({
            id: layer.id,
            name: layer.label,
            about: layer.description,
            objects: countOn(layer.id),
            visible: visible.has(layer.id),
            locked: lockedLayers.has(layer.id),
            printed: !unprintedLayers.has(layer.id),
          })),
          hiddenObjects: [...hiddenObjectIds],
          lockedObjects: [...lockedObjectIds],
        };
      case 'layers.set': {
        const id = String(args.layer ?? '');
        if (id === 'all') {
          if (bool(args.visible) !== undefined) setAllLayersVisible(Boolean(args.visible));
          if (bool(args.locked) !== undefined) setLockedLayers(args.locked ? new Set(LAYERS.map((l) => l.id)) : new Set());
          if (bool(args.printed) !== undefined) setUnprintedLayers(args.printed ? new Set() : new Set(LAYERS.map((l) => l.id)));
          return { layer: 'all' };
        }
        const layer = LAYERS.find((candidate) => candidate.id === id || candidate.label.toLowerCase() === id.toLowerCase());
        if (!layer) throw new Error(`no layer "${id}"; layers are ${LAYERS.map((l) => l.id).join(', ')}`);
        if (args.only === true) setVisible(new Set([layer.id]));
        else setVisible((current) => turnTo(current, layer.id, bool(args.visible)));
        setLockedLayers((current) => turnTo(current, layer.id, bool(args.locked)));
        const printed = bool(args.printed);
        setUnprintedLayers((current) => turnTo(current, layer.id, printed === undefined ? undefined : !printed));
        if (args.visible === false || args.locked === true || args.only === true) setSelectedIds([]);
        return { layer: layer.id };
      }
      case 'objects.state': {
        const ids = idsOf(args.ids);
        const apply = (current: Set<number>, on: boolean | undefined) => {
          if (on === undefined) return current;
          const next = new Set(current);
          for (const id of ids) {
            if (on) next.add(id);
            else next.delete(id);
          }
          return next;
        };
        setHiddenObjectIds((current) => apply(current, bool(args.hidden)));
        setLockedObjectIds((current) => apply(current, bool(args.locked)));
        if (args.hidden === true) setSelectedIds((current) => current.filter((id) => !ids.includes(id)));
        return { ids };
      }
      case 'selection.get':
        return { ids: selectedIds };
      case 'inventory.refresh':
        // An assistant edited the company inventory; show it.
        setInventoryVersion((v) => v + 1);
        return { ok: true };
      case 'selection.set': {
        const ids = idsOf(args.ids);
        setSelectionScope(null);
        setSelectedIds(ids);
        const framed = args.zoom === true && ids.length > 0 ? jumpToItems(ids) : false;
        return { ids, framed };
      }
      case 'view.set': {
        const mode = args.mode;
        const nextMode =
          mode === 'top' || mode === 'front' || mode === 'side' || mode === '3d' ? (mode as PlanViewMode) : planView;
        if (nextMode !== planView) setPlanView(nextMode);
        const nextChrome = typeof args.present === 'boolean' ? (args.present ? 'present' : 'normal') : chrome;
        if (nextChrome !== chrome) setChrome(nextChrome);
        if (args.fit === true) setFitToken((t) => t + 1);
        if (typeof args.rotationDeg === 'number' && Number.isFinite(args.rotationDeg)) {
          announceTurn(turnView(args.rotationDeg));
        }
        if (args.interfaceSize != null) {
          const want = args.interfaceSize === 'auto' ? 'auto' : Number(args.interfaceSize);
          if (want !== 'auto' && ![90, 100, 110, 125, 140].includes(want)) {
            throw new Error('interfaceSize must be "auto", 90, 100, 110, 125 or 140');
          }
          const mode = want as SettingsAppPreferences['uiScale'];
          setUiScale(mode);
          const reply = await api.setUiScale?.(mode);
          return {
            rotationDeg: viewRotationRef.current,
            interfaceSize: mode,
            interfaceZoomPercent: reply ? Math.round(reply.zoom * 100) : undefined,
            mode: nextMode,
            present: nextChrome === 'present',
          };
        }
        return { rotationDeg: viewRotationRef.current, mode: nextMode, present: nextChrome === 'present', interfaceSize: uiScale };
      }
      case 'view.camera': {
        // Plan3DView listens for this; it is only mounted in the 3D view.
        if (planView !== '3d') throw new Error('the 3D view is not showing; call set_view with mode "3d" first');
        window.dispatchEvent(new CustomEvent(PLAN_3D_CAMERA_EVENT, { detail: args }));
        return { mode: planView, present: chrome === 'present' };
      }
      case 'settings.reload':
        setSettingsVersion((v) => v + 1);
        return { reloaded: true };
      case 'inventory.reload':
        inventoryChanged();
        return { reloaded: true };
      case 'gear.set':
        if (args.gear && typeof args.gear === 'object') setGear(args.gear as typeof gear);
        return { set: true };
      case 'folders.reload':
        refreshPlanFolders();
        return { reloaded: true };
      case 'drawing.svg': {
        if (!scene) throw new Error('no plan is open');
        const forSheet = args.sheet === true;
        const layers = forSheet ? printableLayers : visible;
        const scale = typeof args.scale === 'string' && args.scale ? args.scale : printScale;
        const paper = typeof args.paper === 'string' && args.paper ? args.paper : printPaper;
        const landscape = typeof args.landscape === 'boolean' ? args.landscape : printLandscape;
        const shown = hiddenObjectIds.size
          ? { ...scene, primitives: scene.primitives.filter((p) => !hiddenObjectIds.has(p.selectId)) }
          : scene;
        // The assistant's own look (not a sheet) shows a trace image even when
        // it is left off prints, so it can trace what the user sees.
        const shownBackground =
          !forSheet && planBackground?.visible ? { ...planBackground, includeInExport: true } : planBackground;
        const svg = toSvg(shown, layers, scale, shownBackground, { paper, landscape });
        const extent = scene.roomExtent ?? scene.extent;
        return {
          svg,
          layers: [...layers],
          sheet: {
            title: scene.title ?? doc!.name.replace(/\.[^.]+$/, ''),
            subtitle: gear?.lists[gearIndex]?.jobNumber
              ? `Job ${gear.lists[gearIndex].jobNumber}`
              : [planIdentityFields.venue, planIdentityFields.event].filter(Boolean).join(' · ') || printSubtitle || undefined,
            venue: planIdentityFields.venue || undefined,
            event: planIdentityFields.event || undefined,
            contact: planIdentityFields.contact || undefined,
            drawnBy: printDrawnBy.trim() || undefined,
            revision: printRevision.trim() || undefined,
            roomWidth: extent ? extent.maxX - extent.minX : undefined,
            roomHeight: extent ? extent.maxY - extent.minY : undefined,
            ceilingHeight: roomCeilingHeight > 0 ? roomCeilingHeight : undefined,
            scale,
            paper,
            landscape,
            tilePages: true,
          },
        };
      }
      case 'seat.export': {
        // The 3D view's picture, a video through the saved views, or the seat
        // ratings page; the main process writes the file.
        if (!scene) throw new Error('no plan is open');
        setPlanView('3d');
        const started = Date.now();
        while (!(seatControl.current?.ready() && seatControl.views) && Date.now() - started < 20000)
          await new Promise((r) => setTimeout(r, 100));
        const seat = seatControl.current;
        if (!seat) throw new Error('the 3D view did not open (this computer may not have WebGL)');
        const toBase64 = async (blob: Blob) => {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let text = '';
          for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          return btoa(text);
        };
        if (args.what === 'picture') return { ext: 'png', base64: await toBase64(await seat.snapshot()) };
        if (args.what === 'video') {
          const all = seatControl.views?.list() ?? [];
          const names = Array.isArray(args.views) ? args.views.map(String) : null;
          const chosen = names ? names.map((k) => findSavedView(all, k)).filter((v): v is NonNullable<typeof v> => !!v) : all;
          if (!chosen.length) throw new Error(names ? 'none of those views are saved (list_views shows them)' : 'save a view first');
          const hold = typeof args.holdSeconds === 'number' && args.holdSeconds > 0 ? Math.min(30, args.holdSeconds) * 1000 : undefined;
          const { blob, ext } = await seat.recordTour(chosen, hold);
          return { ext, base64: await toBase64(blob), views: chosen.map((v) => v.name) };
        }
        if (args.what === 'ratings') {
          const name = (doc?.name ?? 'Plan').replace(/\.[^.]+$/, '');
          return { ext: 'pdf', html: seat.reportHtml(name) };
        }
        throw new Error('what must be picture, video or ratings');
      }
      case 'views.save':
      case 'views.go':
      case 'views.reload': {
        // Saved 3D views (seat-view.ts, Plan3DView): save the current camera,
        // or fly to a saved one. reload re-reads the list after the AI deleted one.
        if (!scene) throw new Error('no plan is open');
        if (op === 'views.reload') {
          seatControl.views?.reload();
          return { ok: true };
        }
        setPlanView('3d');
        const started = Date.now();
        while (!(seatControl.current?.ready() && seatControl.views) && Date.now() - started < 20000)
          await new Promise((r) => setTimeout(r, 100));
        const seat = seatControl.current;
        const views = seatControl.views;
        if (!seat || !views) throw new Error('the 3D view did not open (this computer may not have WebGL)');
        if (op === 'views.save') {
          const saved = await views.save(typeof args.name === 'string' && args.name.trim() ? args.name.trim() : undefined);
          if (!saved) throw new Error('the view was not saved (a plan keeps at most 50 views)');
          return { view: { id: saved.id, name: saved.name, fromSeat: saved.seatId ?? null } };
        }
        const view = parseSavedView(args.view);
        if (!view) throw new Error('that saved view is damaged');
        seat.goToView(view);
        return { view: { id: view.id, name: view.name }, ...seat.report() };
      }
      case 'trace.set': {
        // A floor plan picture or PDF to trace over (trace_image).
        if (!doc) throw new Error('no plan is open');
        if (args.remove === true) {
          await commitPlanBackground(null, 'Trace image removed');
          return { removed: true };
        }
        const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
        let next = planBackground;
        const box = doc.scene.roomExtent ?? doc.scene.extent ?? null;
        if (args.bytes) {
          const name = typeof args.name === 'string' ? args.name : 'floor plan';
          const ext = name.toLowerCase().split('.').pop() ?? '';
          const type =
            ext === 'pdf' ? 'application/pdf'
              : ext === 'svg' ? 'image/svg+xml'
                : ext === 'png' ? 'image/png'
                  : ext === 'webp' ? 'image/webp'
                    : 'image/jpeg';
          const file = new File([args.bytes as Uint8Array<ArrayBuffer>], name, { type });
          const prepared = await prepareBackgroundFile(file);
          next = traceBackground(prepared, box, {
            widthPlan: num(args.width),
            left: num(args.left),
            top: num(args.top),
            locked: false,
          });
        } else if (!next) {
          throw new Error('no trace image yet: give path');
        } else if (num(args.width) || num(args.left) != null || num(args.top) != null) {
          const width = num(args.width) ?? next.width;
          const height = next.width > 0 ? (width * next.height) / next.width : next.height;
          const left = num(args.left) ?? next.x;
          const top = num(args.top) ?? next.y + next.height;
          next = { ...next, x: left, y: top - height, width, height };
        }
        const scale = args.scale as { a?: { x: number; y: number }; b?: { x: number; y: number }; length?: number } | undefined;
        if (scale?.a && scale.b && num(scale.length)) {
          const scaled = scaleBackgroundToSegment(next, scale.a, scale.b, scale.length!);
          if ('error' in scaled) throw new Error(scaled.error);
          next = scaled;
        }
        const opacity = num(args.opacity);
        if (opacity != null) next = { ...next, opacity: Math.min(1, Math.max(0.05, opacity)) };
        if (typeof args.visible === 'boolean') next = { ...next, visible: args.visible };
        if (typeof args.includeInExport === 'boolean') next = { ...next, includeInExport: args.includeInExport };
        next = { ...next, locked: typeof args.locked === 'boolean' ? args.locked : true };
        await commitPlanBackground(next, args.bytes ? 'Trace image added' : 'Trace image updated');
        return {
          name: next.name,
          x: next.x,
          y: next.y,
          width: next.width,
          height: next.height,
          opacity: next.opacity,
          locked: next.locked,
          visible: next.visible,
          includeInExport: next.includeInExport,
        };
      }
      case 'floors.switch': {
        // Show and edit another floor (the floor stack does the same).
        if (!scene) throw new Error('no plan is open');
        await switchFloor(args.floor as string | number);
        const next = await refreshFloors();
        return { active: next.floors.find((f) => f.id === next.active)?.name ?? null };
      }
      case 'walk.set': {
        // Walk mode in the 3D view (walk-view.ts): stand at eye height, walk,
        // climb the stairs and ride the elevators between floors.
        if (!scene) throw new Error('no plan is open');
        const action = String(args.action ?? 'status');
        const M3 = 0.00254; // plan units (tenths of an inch) to metres; world z = −plan y (gear3d/frame.ts)
        const report = () => {
          const w = seatControl.walk;
          if (!w) return { walking: false, view3d: false };
          const r = w.report() as Record<string, unknown>;
          return { ...r, x: Number(r.x) / M3, y: -Number(r.z) / M3, z: undefined };
        };
        const turning = typeof args.turnRightDeg === 'number' || typeof args.turnUpDeg === 'number';
        if ((action === 'status' && !(turning && seatControl.walk?.active)) || (action === 'stop' && !seatControl.walk?.active)) return report();
        if (action === 'stop') {
          seatControl.walk?.exitRequest?.();
          return report();
        }
        setPlanView('3d');
        const started = Date.now();
        while (!(seatControl.walk && seatControl.current?.ready()) && Date.now() - started < 20000)
          await new Promise((r) => setTimeout(r, 100));
        const walk = seatControl.walk;
        if (!walk) throw new Error('the 3D view did not open (this computer may not have WebGL)');
        if (seatControl.current?.seated) seatControl.current.exit();
        const floorKey = args.floor as string | number | undefined;
        const info = floorsInfo;
        const floor = floorKey == null ? undefined : (findFloor(info.floors, floorKey) ?? undefined);
        if (floorKey != null && !floor) throw new Error(`no floor called ${String(floorKey)}`);
        if (!walk.active) walk.enter(floor?.id ?? info.active ?? null);
        if (action === 'start' && typeof args.x === 'number' && typeof args.y === 'number') {
          if (!walk.placeAt(args.x * M3, -args.y * M3, floor?.id)) throw new Error('there is no floor to stand on there');
        }
        if (action === 'walk_to') {
          if (typeof args.x !== 'number' || typeof args.y !== 'number') throw new Error('walk_to needs xFt and yFt');
          const there = walk.walkTo(args.x * M3, -args.y * M3);
          const r = report();
          return { ...r, arrived: there, ...(there ? {} : { note: 'stopped short: a wall, a drop or the edge of a floor is in the way' }) };
        }
        if (action === 'ride') {
          if (!floor) throw new Error('ride needs a floor');
          if (!walk.rideTo(floor.id)) throw new Error('stand inside an elevator that stops at that floor first');
          const t0 = Date.now();
          await new Promise((r) => setTimeout(r, 50));
          while (walk.riding && Date.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 100));
        }
        const right = typeof args.turnRightDeg === 'number' ? args.turnRightDeg : 0;
        const up = typeof args.turnUpDeg === 'number' ? args.turnUpDeg : 0;
        if (right || up) walk.turnBy((right * Math.PI) / 180, (up * Math.PI) / 180);
        return report();
      }
      case 'seat.set': {
        // Seat view in the 3D view (seat-view.ts): sit in a chair and look
        // from it, with distances to the screens, the stage and selected items.
        if (!scene) throw new Error('no plan is open');
        const action = String(args.action ?? 'status');
        const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
        if (action === 'status' || action === 'exit' || (action === 'clear' && !seatControl.current)) {
          const open = seatControl.current;
          if (action === 'exit') open?.exit();
          return open ? open.report() : { mode: 'off', view3d: false };
        }
        setPlanView('3d');
        const started = Date.now();
        while (!seatControl.current?.ready() && Date.now() - started < 20000) await new Promise((r) => setTimeout(r, 100));
        const seat = seatControl.current;
        if (!seat) throw new Error('the 3D view did not open (this computer may not have WebGL)');
        if (typeof args.distances === 'boolean') seat.setDistances(args.distances);
        if (args.show && typeof args.show === 'object') {
          const show = args.show as Record<string, unknown>;
          seat.setShow({
            ...(typeof show.screens === 'boolean' ? { screens: show.screens } : {}),
            ...(typeof show.stage === 'boolean' ? { stage: show.stage } : {}),
            ...(typeof show.selected === 'boolean' ? { selected: show.selected } : {}),
          });
        }
        if (typeof args.ratings === 'boolean') seat.setRatings(args.ratings);
        if (action === 'rate') seat.setRatings(true);
        else if (action === 'worst' && !seat.sitWorst()) throw new Error('no seat could be rated: add a screen or a stage');
        if (action === 'measure') {
          const pair = idsOf(args.ids);
          const pts = Array.isArray(args.points) ? (args.points as Array<{ x: number; y: number }>) : [];
          if (pair.length === 2) {
            if (seat.measureObjects(pair[0]!, pair[1]!) == null) throw new Error('one of those objects is not in the 3D view');
          } else if (pts.length === 2) seat.measurePlanPoints(pts[0]!, pts[1]!);
          else throw new Error('measure needs two object ids or two points');
        } else if (action === 'clear') seat.clearMeasurements();
        if (action === 'sit') {
          const found = seat.sitBy({ id: num(args.id), number: num(args.seat), x: num(args.x), y: num(args.y) });
          if (!found) throw new Error('no chair there: give a chair id, a seat number from 1, or a point near a chair');
        } else if (action === 'next') seat.step(1);
        else if (action === 'previous') seat.step(-1);
        else if (action === 'pick') seat.enter([]);
        if (num(args.turnRightDeg) || num(args.turnUpDeg)) seat.turn(num(args.turnRightDeg) ?? 0, num(args.turnUpDeg) ?? 0);
        return seat.report();
      }
      default:
        throw new Error(`the window does not know "${op}"`);
    }
  };
  useEffect(() => {
    return api.onAgentUiRequest(({ id, op, args }) => {
      void (async () => {
        try {
          const result = await agentUiRef.current(op, args ?? {});
          api.agentUiReply(id, { ok: true, result });
        } catch (error) {
          api.agentUiReply(id, { ok: false, reason: error instanceof Error ? error.message : String(error) });
        }
      })();
    });
  }, []);

  // The user's own AI assistant (Settings → AI assistants) drew something. The
  // main process already applied it through the normal edit path; show it.
  useEffect(() => {
    return api.onAgentDoc(({ doc: next, opened }) => {
      if (!next) return;
      if (opened) {
        adopt(next as Doc);
        return;
      }
      setDoc(next as Doc);
      setSelectedIds([]);
      setSelection(null);
    });
  }, [adopt]);

  useEffect(() => {
    return api.onMenu((command, arg) => {
      const mapped = MENU_TO_COMMAND[command];
      if (mapped) {
        runCommand(mapped);
        return;
      }
      if (command === 'menu:open-path' && arg) void openAnyPath(arg);
      else if (command === 'menu:insert-leaf' && arg) armInsertLeaf(arg);
    });
  }, [runCommand, openAnyPath, armInsertLeaf]);

  return (
    <div
      className={`app${chrome !== 'normal' && doc && view === 'plan' ? ` is-chrome-${chrome}` : ''}`}
      data-platform={api.platform}
      data-theme={darkMode ? 'dark' : 'light'}
      data-density={density}
      aria-busy={busy}
      onPointerOver={handleAppPointerOver}
      onPointerOut={handleAppPointerOut}
      onFocusCapture={handleAppFocus}
      onBlurCapture={handleAppBlur}
    >
      {discardPrompt && (
        <div className="discard-prompt-backdrop" role="presentation">
          <section
            className="discard-prompt"
            role="dialog"
            aria-modal="true"
            aria-labelledby="discard-prompt-title"
          >
            <small>Unsaved work</small>
            <strong id="discard-prompt-title">Save changes to {discardPrompt.work}?</strong>
            <p>Save keeps your latest work. Discarding removes the unsaved edits for good.</p>
            <div className="discard-prompt-actions">
              <button type="button" onClick={() => answerDiscard('cancel')}>
                Cancel
              </button>
              <button
                type="button"
                className="discard-prompt-danger"
                onClick={() => answerDiscard('discard')}
              >
                Discard changes
              </button>
              <button
                type="button"
                className="btn-primary"
                autoFocus
                onClick={() => answerDiscard('save')}
              >
                Save changes
              </button>
            </div>
          </section>
        </div>
      )}

      <UpdateProgressCard subscribe={api.onUpdateProgress} onRestart={() => void api.restartToUpdate?.()} />
      <ControlSurfaceOffer />
      <RenameNotice />
      <WhatsNewBanner onLearnMore={() => setChangelogOpen(true)} />
      <ChangelogDialog open={changelogOpen} version={appVersion} onClose={closeChangelog} />
      <UpdateOfferDialog />
      <GuidePanel
        open={guideOpen}
        tab={guideTab}
        onTab={setGuideTab}
        onClose={() => setGuideOpen(false)}
        context={guideContext}
        onRunCommand={runCommand}
        notify={notify}
        platform={api.platform}
        onConnectAi={() => {
          setSettingsSection('ai');
          setSettingsOpen(true);
        }}
      />
      <CommandPalette
        open={commandPaletteOpen}
        catalog={commandCatalog}
        context={commandContext}
        onClose={() => setCommandPaletteOpen(false)}
        platform={api.platform}
        onSearchGear={
          doc && view === 'plan'
            ? (query) => {
                setEquipmentSource('inventory');
                setPaletteQuery(query);
                setShellMode('place');
              }
            : undefined
        }
      />
      {pdfImportOpen && (
        <PdfImportDialog
          units={unitSystem}
          canReplaceRoom={!!doc?.editable}
          onClose={() => setPdfImportOpen(false)}
          onError={notify}
          onBuilt={(result) => {
            setPdfImportOpen(false);
            if (result.doc) {
              if (result.newPlan) adopt(result.doc as Doc, 'canvas');
              else setDoc(result.doc as Doc);
            }
            showStatus(result.notes.join(' '), 8000);
          }}
        />
      )}
      {newPlanOpen && (
        <NewPlanDialog
          units={unitSystem}
          onCancel={() => setNewPlanOpen(false)}
          onError={notify}
          onCreated={(created, options) => {
            setNewPlanOpen(false);
            // The same path an opened plan takes. Tracing an outline and
            // calibrating a background genuinely need the sheet clear, so they
            // still say so; everything else now lets `resolveLanding` read the
            // document, which is the rule every other entry point already
            // obeys — "a room, but empty → place; anything drawn → canvas".
            //
            // This used to force Setup. A quick-start kit lands a finished
            // 120-seat banquet in about a second, and the app answered by
            // covering a third of the window with a checklist whose every item
            // was already ticked, including an "Or build it yourself" section
            // reading done. Landing on the drawing is what the facts say.
            adopt(
              created as Doc,
              options.openBackground || options.startRoomOutline ? 'canvas' : undefined,
            );
            setCustomRoomPrefs(options.customRoom ?? null);
            /*
             * Write the brief before anything else touches the plan. The
             * headcount the user typed picked the room preset a moment ago and
             * used to end there; persisting it here is what makes the seat
             * count checkable for the rest of the plan's life.
             */
            if (options.brief) void saveShowBrief(options.brief);
            setStartNewRoomOutline(options.startRoomOutline);
            setAwaitingRoomOutline(options.startRoomOutline);
            if (options.traceImage) {
              // Fitted to the working area first, then scaled from two clicks.
              const created_ = created as Doc;
              const box = created_.scene.roomExtent ?? created_.scene.extent ?? null;
              const guide = options.customRoom;
              const fitBox = guide
                ? {
                    // The working-size guide is centred on the origin.
                    minX: -guide.guideWidth / 2,
                    minY: -guide.guideDepth / 2,
                    maxX: guide.guideWidth / 2,
                    maxY: guide.guideDepth / 2,
                  }
                : box;
              void commitPlanBackground(traceBackground(options.traceImage, fitBox, { locked: false }));
              setTraceSetup(true);
              setBgCalibrateLength('');
              setBgCalibratePoints([]);
              showStatus('Click both ends of a wall you know the length of', 7200);
            } else if (options.openBackground) {
              setBackgroundOpen(true);
              showStatus(
                'Add your site plan or CAD PDF, set a known width, then click corners to trace the room',
                7200,
              );
            } else if (options.startRoomOutline) {
              // The canvas is already clear; `adopt` was told so. Show setup
              // opens on its own once the room exists.
              showStatus(
                'Click corners to finish the room · Enter closes · Esc cancels · Finish as rectangle on the banner',
                6400,
              );
            } else if (options.applyKitId) {
              // A kit finishes the plan in about a second. Opening the Setup
              // checklist on top of a finished banquet was the app answering
              // completed work with a list of that work — so the drawing is
              // what you land on, and the status line says what happened.
              showStatus('Room ready. Adding the best-fit layout…', 4200);
              void applyShowKit(options.applyKitId, { quiet: true, assumeOpen: true });
            } else {
              // No kit: the room is empty and Setup is a real next step.
              openCreateDialog();
              showStatus('Room ready. Pick a layout or build your own.', 5200);
            }
            setFitToken((t) => t + 1);
            refreshRecent();
          }}
        />
      )}

      {openPlanChooserOpen && (
        <OpenPlanChooser
          recent={recent}
          currentPath={doc?.path}
          busy={busy}
          onClose={() => setOpenPlanChooserOpen(false)}
          onNewPlan={() => {
            setOpenPlanChooserOpen(false);
            void openNewPlanDialog();
          }}
          onBrowse={() => {
            setOpenPlanChooserOpen(false);
            void openFile();
          }}
          onOpenPath={(path) => {
            setOpenPlanChooserOpen(false);
            void load(path);
          }}
          onDuplicatePath={(path) => {
            setOpenPlanChooserOpen(false);
            duplicateRecent(path);
          }}
          onRevealPath={revealPath}
          onForgetPath={forgetRecent}
        />
      )}

      <ShapeEditorWizard
        open={shapeWizardOpen}
        units={unitSystem}
        seed={shapeWizardSeed}
        onClose={() => {
          setShapeWizardOpen(false);
          setShapeWizardSeed(null);
        }}
        onCreated={(id, name) => {
          void inventoryChanged();
          armInventory(id, name);
        }}
        onError={notify}
        onStatus={showStatus}
      />

      {newItemEditor && (
        <InventoryItemEditor
          item={newItemEditor}
          units={unitSystem}
          onClose={() => void closeNewItemEditor(false)}
          onSaved={() => {
            setNewItemProvisional(false);
            inventoryChanged();
            setNewItemEditor(null);
            showStatus('Item saved to inventory', 3500);
          }}
          onError={notify}
          onStatus={showStatus}
        />
      )}

      <BuildStageDialog
        open={buildStageOpen}
        units={unitSystem}
        origin={stageOrigin}
        rebuild={stageRebuild}
        wanted={
          stageRebuild
            ? null
            : showBrief?.stageRequired
              ? {
                  widthFt: showBrief.stageWidthFt,
                  depthFt: showBrief.stageDepthFt,
                  heightIn: showBrief.stageHeightIn,
                }
              : null
        }
        disabled={!doc?.editable}
        onClose={() => {
          setBuildStageOpen(false);
          setStageRebuild(null);
          setStageRebuildOrigin(null);
        }}
        onBuilt={(next, created) => {
          if (next) setDoc(next as Doc);
          enterMode('inspect');
          setInspectorTab('properties');
          if (created?.length) {
            setSelectedIds(created);
            setSelection(null);
          }
          setSetupCompleted((current) => ({ ...current, stage: true }));
          const wasRebuild = stageRebuild != null;
          setStageRebuild(null);
          setStageRebuildOrigin(null);
          showStatus(
            created?.length
              ? wasRebuild
                ? 'Stage updated'
                : 'Stage built: select a deck to rotate or Repeat, or Insert the next piece'
              : 'Stage built',
          );
          setFitToken((t) => t + 1);
        }}
        onError={notify}
        onStatus={showStatus}
      />

      {seatingOpen && doc && (
        <div
          className="seating-window-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeOverlay('seating');
          }}
        >
          <section
            className="seating-window"
            role="dialog"
            aria-modal="true"
            aria-labelledby="seating-window-title"
          >
            <header className="seating-window-header">
              <span className="seating-window-mark" aria-hidden>
                <IconChair size={20} />
              </span>
              <span className="seating-window-title">
                <small>Choose how to seat the room</small>
                <strong id="seating-window-title">Seating planner</strong>
                <span title={doc.name}>{planTitle(doc.name)}</span>
              </span>
              <span className={`inspector-access${doc.editable ? '' : ' is-readonly'}`}>
                {doc.editable ? 'Editable' : 'Read only'}
              </span>
              <button
                type="button"
                className="seating-window-close"
                onClick={() => closeOverlay('seating')}
                aria-label="Close seating planner"
                title="Close seating planner (Esc)"
              >
                ×
              </button>
            </header>
            <div className="seating-window-body">
              <RoomPanel
                mode="seating"
                doc={doc}
                onDoc={setDoc}
                onStatus={showStatus}
                onError={notify}
                inventoryVersion={inventoryVersion}
                drawingRoomOutline={isPressed(tool, roomOutlineChoice)}
                onDrawRoomOutline={() => {
                  closeOverlay('seating');
                  setShellMode('setup');
                  const { refusal } = dispatchTool({ type: 'toggle', choice: roomOutlineChoice });
                  if (refusal) notify(refusal);
                  else setSelectedIds([]);
                }}
                onRoomAuthored={async () => {
                  const persisted = await persistNewRoomOutlineIfNeeded();
                  if (persisted.doc) {
                    setDoc(persisted.doc);
                    showStatus('Room saved');
                  } else if (persisted.failed) {
                    notify(persisted.failed);
                  }
                }}
                onSeatingStatus={setSeatingClearances}
                onSeatingApplied={() =>
                  setSetupCompleted((current) => ({ ...current, seating: true }))
                }
                onSelect={(ids) => {
                  setSelectedIds(ids);
                  setSelection(null);
                }}
                showSightlineMarkers={showSightlineMarkers}
                onShowSightlineMarkersChange={(next) => {
                  setShowSightlineMarkers(next);
                  void api
                    .settingsPatch({ drawing: { showSightlineMarkers: next } })
                    .catch(() => undefined);
                }}
                planPath={doc.path}
                seatingStampArmed={
                  tool.tool.kind === 'stamp' && tool.tool.stamp.what === 'seating'
                }
                onDoneSeatingStamp={cancelPlacement}
                onSoloSeatingBank={(ids) => {
                  setSelectedIds(ids);
                  setIsolationFocusIds(ids);
                  showStatus('Showing only this section. Press Esc to show everything.', 3500);
                }}
                onSaveSeatingVariant={() => void saveSeatingLayoutVariant()}
                layoutVariants={seatingLayoutVariants}
                layoutVariantsBusy={kitsBusy}
                onApplyLayoutVariant={(kitId) => void applySeatingLayoutVariant(kitId)}
                onPlaceSingleFurniture={(prefer = 'chairs') => {
                  closeOverlay('seating');
                  setShellMode('place');
                  setEquipmentSource('inventory');
                  setAddCategory('furniture');
                  setPaletteQuery(prefer === 'tables' ? 'table' : 'chair');
                  showStatus(
                    prefer === 'tables'
                      ? 'Choose one table in Add gear. Seating is for full layouts.'
                      : 'Choose one chair in Add gear. Seating is for full layouts.',
                    4000,
                  );
                }}
                onInventoryChanged={inventoryChanged}
                onArmSeatingStamp={(request) => {
                  const useGrid =
                    request.kind === 'round' &&
                    (request.gridColumns ?? 0) >= 1 &&
                    (request.gridRows ?? 0) >= 1 &&
                    (request.gridColumns ?? 0) * (request.gridRows ?? 0) >= 2;
                  const anglePart = request.angle ? ` @ ${request.angle > 0 ? '+' : ''}${request.angle}°` : '';
                  const description = useGrid
                    ? `${request.gridColumns}×${request.gridRows} ${request.table} (${request.seats} seats)`
                    : request.kind === 'round'
                      ? `${request.table} with ${request.seats} seats`
                      : `${request.rows} × ${request.perRow} ${request.kind}${anglePart}`;
                  const { refusal } = dispatchTool({
                    type: 'pick',
                    choice: {
                      kind: 'stamp',
                      stamp: {
                        what: 'seating',
                        description,
                        request: {
                          kind: request.kind,
                          chair: request.chair,
                          table: request.table,
                          seats: request.seats,
                          rows: request.rows,
                          perRow: request.perRow,
                          angle: request.angle,
                          seatSpacing: request.seatSpacing,
                          rowSpacing: request.rowSpacing,
                          rowLengths: request.rowLengths,
                          gridColumns: request.gridColumns,
                          gridRows: request.gridRows,
                          tableSpacingX: request.tableSpacingX,
                          tableSpacingY: request.tableSpacingY,
                        },
                      },
                    },
                  });
                  if (refusal) notify(refusal);
                  else {
                    // Placement happens on the canvas, so reveal it as soon as
                    // the stamp tool is armed. Keeping the modal open made the
                    // primary instruction impossible to follow.
                    closeOverlay('seating');
                    showStatus(
                      useGrid
                        ? 'Click the plan to stamp the table grid · Esc ends'
                        : 'Click the plan to stamp · change settings and click again · Esc ends',
                      4200,
                    );
                  }
                }}
              />
            </div>
          </section>
        </div>
      )}

      {settingsOpen && (
        <SettingsDialog
          appPreferences={{
            appearance,
            density,
            showTooltips,
            railOpen,
            inspectorOpen,
            toolDockOpen,
            toolDockCompact,
            toolDockSide,
            uiScale,
          }}
          uiZoom={uiZoom}
          onAppPreferences={(change) => {
            if (change.uiScale != null) setUiScale(change.uiScale);
            if (change.appearance) setAppearance(change.appearance);
            if (change.density) setDensity(change.density);
            if (change.showTooltips != null) setShowTooltips(change.showTooltips);
            // Settings toggles a panel by asking for its mode, so a preference
            // cannot put the workspace into a shape the mode strip can't reach.
            if (change.railOpen != null) enterMode(change.railOpen ? 'place' : 'canvas');
            if (change.inspectorOpen != null) enterMode(change.inspectorOpen ? 'inspect' : 'canvas');
            if (change.toolDockOpen != null) enterMode(change.toolDockOpen ? 'draw' : 'canvas');
            if (change.toolDockCompact != null) setToolDockCompact(change.toolDockCompact);
            if (change.toolDockSide) setToolDockSide(change.toolDockSide);
          }}
          onClose={() => {
            setSettingsOpen(false);
            setSettingsSection(undefined);
            setSettingsVersion((v) => v + 1);
          }}
          onError={notify}
          initialSection={settingsSection}
        />
      )}

      {backgroundOpen && doc && (
        <BackgroundImageDialog
          background={planBackground}
          extent={doc.scene.roomExtent ?? doc.scene.extent}
          units={unitSystem}
          onPreview={setPlanBackground}
          onCommit={(background, message) => void commitPlanBackground(background, message)}
          onError={notify}
          onClose={() => setBackgroundOpen(false)}
          onStartTwoPointScale={() => {
            if (!planBackground) {
              notify('Add a site plan first');
              return;
            }
            if (planBackground.locked) {
              notify('Unlock the background placement first');
              return;
            }
            setBackgroundOpen(false);
            setBgCalibratePoints([]);
            showStatus('Click two ends of a known wall on the site plan', 6000);
          }}
        />
      )}

      {planFolderWorkspaceOpen && planFolders && (
        <PlanFolderWorkspace
          state={planFolders}
          initialFolderId={selectedPlanFolderId}
          currentPath={doc?.path}
          onState={acceptPlanFolderState}
          onOpenPlan={(path) => void load(path)}
          onClose={() => setPlanFolderWorkspaceOpen(false)}
          onError={notify}
          onStatus={showStatus}
        />
      )}

      {shortcutsOpen && (
        <div className="sheet-backdrop" onClick={() => setShortcutsOpen(false)} role="presentation">
          <div
            className="sheet shortcuts-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="shortcuts-title"
            onClick={(e) => e.stopPropagation()}
          >
            <SheetHeader
              eyebrow="Reference"
              title="Keyboard shortcuts"
              subtitle="Commands available in the current workspace"
              titleId="shortcuts-title"
              mark={<IconHelp size={18} />}
              onClose={() => setShortcutsOpen(false)}
            />
            <div className="shortcuts-body">
              {shortcutCheatSheet(api.platform).map((group) => (
                <section key={group.section}>
                  <h3>{group.section}</h3>
                  <dl>
                    {group.rows.map((row) => (
                      <div key={`${group.section}-${row.title}-${row.keys.join('+')}`}>
                        <dt>
                          {row.keys.map((key) => (
                            <kbd key={key}>{key}</kbd>
                          ))}
                        </dt>
                        <dd>{row.title}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
            <div className="sheet-actions">
              <button type="button" className="btn-primary" onClick={() => setShortcutsOpen(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}
      <header
        className={`toolbar is-plan-toolbar${view === 'plan' ? '' : ` is-${view}-toolbar`}${welcomeMode ? ' is-welcome-toolbar' : ''}${view === 'plan' && toolDockOpen ? ' is-tool-dock-open' : ''}${view === 'plan' && doc && !welcomeMode ? ' has-plan-doc' : ''}${!welcomeMode && (view !== 'plan' || !quickbarVisible) ? ' is-single-row' : ''}`}
      >
        <div className="ribbon-titlebar">
          {view === 'plan' && doc && !welcomeMode ? (
            <div className="titlebar-doc">
              <button
                type="button"
                className="titlebar-sidebar-toggle"
                aria-label={leftShown ? 'Hide library' : 'Show library'}
                aria-pressed={leftShown}
                data-tooltip={leftShown ? 'Hide library' : 'Show library'}
                onClick={() => runCommand(leftShown ? 'mode.none' : 'mode.place')}
              >
                <IconSidebarLeft size={16} />
              </button>
              <div className="doc-title">
                <strong>{planTitle(doc.name)}</strong>
                {!doc.editable ? (
                  <span className="doc-state is-readonly" title="This file does not reproduce byte for byte, so it cannot be saved">
                    <IconLock size={10} />
                    Read only · Room Viewer RV4
                  </span>
                ) : doc.dirty || textEditDirty ? (
                  <button
                    type="button"
                    className="doc-state is-edited"
                    onClick={() => save(false)}
                    data-tooltip={`Save plan (${shortcut('S')})`}
                  >
                    <span className="doc-state-dot" aria-hidden />
                    Edited · Save {shortcut('S')}
                  </button>
                ) : (
                  <span className="doc-state is-saved">
                    <span className="doc-state-dot" aria-hidden />
                    Saved · Room Viewer RV4
                  </span>
                )}
              </div>
            </div>
          ) : view === 'gear' && gear ? (
            <div className="titlebar-doc">
              <div className="doc-title">
                <strong>{gear.lists[gearIndex]?.title.replace(/^\d{8}-\d{2}_/, '') ?? 'Gear list'}</strong>
                <span className={`doc-state ${gear.dirty ? 'is-edited' : 'is-saved'}`}>
                  <span className="doc-state-dot" aria-hidden />
                  {gear.dirty ? 'Edited' : 'Saved'} · Gear list
                </span>
              </div>
            </div>
          ) : (
            <div className="brand">
              <BrandTile size={18} />
              <span>VenueDraft</span>
            </div>
          )}

          <div className="seg tabs workspace-tabs" role="tablist" aria-label="Workspace">
            <button
              role="tab"
              data-tooltip="Plan workspace"
              aria-selected={view === 'plan'}
              className={view === 'plan' ? 'active' : ''}
              onClick={() => showWorkspace('plan')}
            >
              Plan
            </button>
            <button
              role="tab"
              data-tooltip="The gear list for this show"
              aria-selected={view === 'gear'}
              className={view === 'gear' ? 'active' : ''}
              onClick={() => showWorkspace('gear')}
            >
              Gear list
              {gear && <span className="num">{gear.totals[gearIndex]?.pieces ?? 0}</span>}
            </button>
            <button
              role="tab"
              data-tooltip="All the gear you own"
              aria-selected={view === 'inventory'}
              className={view === 'inventory' ? 'active' : ''}
              onClick={() => showWorkspace('inventory')}
            >
              Inventory
            </button>
          </div>

          <div className="ribbon-title-actions">
            <button
              ref={helpMenuButtonRef}
              type="button"
              className={`titlebar-pill gp-guide-launcher titlebar-help${guideSeen ? '' : ' has-dot'}${guideOpen || toolbarMenu?.kind === 'help' ? ' is-on' : ''}`}
              data-tooltip="Tour, shortcuts, quick actions and your own AI"
              aria-haspopup="menu"
              aria-expanded={toolbarMenu?.kind === 'help'}
              onClick={() => toggleToolbarMenu('help', helpMenuButtonRef.current)}
            >
              <IconHelp size={14} />
              Help
            </button>
            <button
              type="button"
              className="titlebar-search command-palette-trigger"
              aria-label="Open command palette"
              data-tooltip={`Search commands, tools and gear (${shortcut('K')})`}
              onClick={() => setCommandPaletteOpen(true)}
            >
              <IconSearch size={13} />
              <span className="titlebar-search-label">Search</span>
              <kbd className="command-palette-trigger-label">{shortcut('K')}</kbd>
            </button>
            {view === 'inventory' ? (
              <span className="autosave-label" role="status">Changes save automatically</span>
            ) : view === 'gear' ? (
              <button
                className="btn-primary titlebar-primary"
                onClick={() => saveGear(false)}
                disabled={!gear?.dirty}
                data-tooltip={`Save gear list (${shortcut('S')})`}
              >
                Save
              </button>
            ) : (
              <button
                className="btn-primary titlebar-primary"
                onClick={() => runCommand('plan.print')}
                disabled={!doc}
                data-tooltip={`Export a PDF, print, DXF or SVG (${shortcut('P')})`}
              >
                Export
              </button>
            )}
            {/* The inspector's show/hide sits at the right edge of the title
                bar, mirroring the library toggle at the left edge — the way
                Finder, Xcode and Keynote place their sidebar buttons. It used
                to be a "Properties" entry in the tool rail, where it read as
                a fourth copy of the inspector's own Properties tab. */}
            {view === 'plan' && doc && !welcomeMode && (
              <button
                type="button"
                className="titlebar-sidebar-toggle is-right"
                aria-label={inspectorShown ? 'Hide inspector' : 'Show inspector'}
                aria-pressed={inspectorShown}
                data-tooltip={inspectorShown ? 'Hide properties and layers' : 'Show properties and layers'}
                onClick={() => {
                  if (inspectorShown) {
                    setRightPanel(false);
                    if (workspace.mode === 'inspect') runCommand('mode.none');
                  } else {
                    setRightPanel(true);
                  }
                }}
              >
                <IconSidebarRight size={16} />
              </button>
            )}
          </div>
        </div>

        <div className={`ribbon-panel${quickbarVisible ? '' : ' is-single-row'}`}>
        {view === 'plan' && doc && !welcomeMode && (
          <div className="tool-options" aria-label="Tool options">
            <span className="tool-options-name">
              {tool.tool.kind === 'stamp'
                ? 'Place'
                : tool.tool.kind === 'hand'
                  ? 'Pan'
                  : tool.tool.kind === 'direct-select'
                    ? 'Edit points'
                    : tool.tool.kind === 'path'
                      ? tool.tool.path.what === 'room'
                        ? 'Room outline'
                        : tool.tool.path.what === 'arc'
                          ? 'Arc'
                          : 'Run'
                      : tool.tool.kind === 'span'
                        ? tool.tool.span.what === 'measure'
                          ? 'Measure'
                          : tool.tool.span.what === 'dimension'
                            ? 'Dimension'
                            : tool.tool.span.shape === 'line'
                              ? 'Line'
                              : tool.tool.span.shape === 'rect'
                                ? 'Rectangle'
                                : tool.tool.span.shape === 'ellipse'
                                  ? 'Ellipse'
                                  : 'Draw'
                        : 'Select'}
            </span>
            <span className="tool-options-sep" aria-hidden />
            {tool.tool.kind === 'stamp' ? (
              <>
                <span className="tool-options-label">Item</span>
                <span className="tool-options-chip">{toolBannerState?.emphasis ?? 'Item'}</span>
                <span className="tool-options-label">Rotation</span>
                <button
                  type="button"
                  className="tool-options-chip is-mono"
                  onClick={() => turnWhilePlacing(15)}
                  data-tooltip="Turn the next copy 15° (R). Shift+R turns back, [ ] turns 90°"
                >
                  {placeTurn}°
                </button>
                <label className="tool-options-check">
                  <input type="checkbox" checked readOnly aria-label="Keep placing" />
                  Keep placing
                </label>
              </>
            ) : (
              <span className="tool-options-label">
                {/* The tool's own next step while one is in hand, so this
                    bar never tells someone drawing a rectangle to "click to
                    select". */}
                {tool.tool.kind === 'span'
                  ? tool.tool.span.what === 'draw'
                    ? tool.tool.span.shape === 'line'
                      ? 'Shift locks to 45° · ⌘/Ctrl ignores snaps · Esc stops'
                      : 'Shift keeps it square · ⌘/Ctrl ignores snaps · Esc stops'
                    : tool.tool.span.what === 'measure'
                      ? 'Shift locks to 45° · Enter finishes · Backspace removes a point'
                      : '⌘/Ctrl ignores snaps · Esc stops'
                  : tool.tool.kind === 'path'
                    ? 'Enter finishes · Backspace removes the last point · Esc stops'
                    : tool.tool.kind === 'hand'
                    ? 'Drag to pan · H or Esc to finish'
                    : tool.tool.kind === 'direct-select'
                      ? 'Drag an anchor, or select an item to show its anchors'
                      : selectedIds.length
                        ? `${selectedIds.length.toLocaleString()} selected`
                        : 'Click to select · drag to move · Alt-click picks what is underneath'}
              </span>
            )}
            <span className="tool-options-label">Snap</span>
            <span className="tool-options-seg" role="group" aria-label="Snap to">
              <button
                type="button"
                className={snapStep ? 'is-on' : ''}
                aria-pressed={snapStep > 0}
                onClick={toggleSnap}
                data-tooltip={`Snap to the grid (S)`}
              >
                Grid
              </button>
              <button
                type="button"
                className={objectSnap ? 'is-on' : ''}
                aria-pressed={objectSnap}
                onClick={() => setObjectSnap((on) => !on)}
                data-tooltip="Snap to edges and centers of other objects"
              >
                Objects
              </button>
            </span>
            <span className="tool-options-hint">
              {tool.tool.kind === 'stamp'
                ? `Click to place · drag a tile onto the plan · ${shortcut('Z')} to undo`
                : ''}
            </span>
          </div>
        )}
        <div className="seg ribbon-group file-controls" aria-label="File">
          <div className="ribbon-create">
            <button
              ref={createMenuButtonRef}
              className={`icon-btn ribbon-action${createMenuOpen ? ' is-on' : ''}`}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                const nextOpen = !createMenuOpen;
                if (nextOpen) {
                  setCreateMenuPos({
                    top: Math.round(rect.bottom + 6),
                    left: Math.max(8, Math.round(rect.left)),
                  });
                }
                setCreateMenuOpen(nextOpen);
              }}
              disabled={busy}
              data-tooltip="New plan, shape, or inventory item"
              aria-label="New"
              aria-haspopup="menu"
              aria-expanded={createMenuOpen}
            >
              <IconPlus />
              <span>New</span>
            </button>
            {createMenuOpen &&
              createMenuPos &&
              createPortal(
                <div
                  ref={createMenuRef}
                  className="ribbon-create-menu"
                  role="menu"
                  aria-label="New"
                  style={{ top: createMenuPos.top, left: createMenuPos.left }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setCreateMenuOpen(false);
                      void openNewPlanDialog();
                    }}
                  >
                    <span>New plan…</span>
                    <kbd>{shortcut('N')}</kbd>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openNewShapeDialog()}
                  >
                    <span>New shape…</span>
                    <small>Draw or trace an outline</small>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void openNewItemDialog()}
                  >
                    <span>New item…</span>
                    <small>Add to inventory</small>
                  </button>
                </div>,
                document.body,
              )}
          </div>
          <button
            className="icon-btn ribbon-action"
            onClick={openFile}
            disabled={busy}
            data-tooltip={`Open plan (${shortcut('O')})`}
            aria-label="Open plan"
          >
            <IconFile />
            <span>Open</span>
          </button>
        </div>

            {view === 'plan' && (
          <>
            <div className="seg ribbon-group history-controls" aria-label="Plan history">
              <button
                className="icon-btn ribbon-action"
                onClick={undo}
                disabled={!doc?.canUndo}
                data-tooltip={`Undo (${shortcut('Z')})`}
                aria-label="Undo plan edit"
              >
                <IconUndo />
                <span>Undo</span>
              </button>
              <button
                className="icon-btn ribbon-action"
                onClick={redo}
                disabled={!doc?.canRedo}
                data-tooltip={`Redo (${shortcut('Z', true)})`}
                aria-label="Redo plan edit"
              >
                <IconRedo />
                <span>Redo</span>
              </button>
              {/* Paste is the one clipboard action that works with nothing
                  selected, so it belongs with the other always-available edit
                  controls rather than in the contextual row below, which is
                  now only on screen when there IS a selection. */}
              <button
                className="icon-btn ribbon-action"
                onClick={() => void pastePlanSelection()}
                disabled={!doc?.editable}
                data-tooltip={
                  planClipboard
                    ? `Paste ${planClipboard.count} copied item${planClipboard.count === 1 ? '' : 's'} (${shortcut('V')})`
                    : `Paste copied shapes (${shortcut('V')})`
                }
                aria-label="Paste copied shapes"
              >
                <IconPaste />
                <span>Paste</span>
              </button>
            </div>

            <div className="seg ribbon-group plan-view-controls" aria-label="Plan view controls">
              <div className="seg tabs plan-view-mode" role="radiogroup" aria-label="Top, front, side, or 3D view">
                {(['top', 'front', 'side', '3d'] as const).map((view) => (
                  <button
                    key={view}
                    type="button"
                    role="radio"
                    aria-checked={planView === view}
                    className={planView === view ? 'active' : ''}
                    disabled={!doc}
                    title={planViewLabel(view)}
                    onClick={() => {
                      setPlanView(view);
                      showStatus(`${planViewLabel(view)} view`, 2200);
                    }}
                  >
                    {planViewLabel(view)}
                  </button>
                ))}
              </div>
              {/* Zoom to fit is not here any more. The floating zoom control
                  over the plan already carries it, right next to the zoom
                  percentage it changes, and this copy was 64px of a row that
                  had run out of room — "More" was being cut off at the window
                  edge to keep a second Fit button. It is still on the zoom
                  control, still on the command palette, and still on ⌘0. */}
              {/* Sheet, site plan, grid, stack markers and sightlines used to be
                  five unlabelled icons here. They are one named menu now, with
                  a tick beside whatever is on; the keys still work as before. */}
              <button
                ref={viewMenuButtonRef}
                type="button"
                className={`ribbon-menu-button${toolbarMenu?.kind === 'view' ? ' is-on' : ''}`}
                onClick={() => toggleToolbarMenu('view', viewMenuButtonRef.current)}
                disabled={!doc}
                data-tooltip="Grid, markers, sheet color, site plan and view turning"
                aria-label="View options"
                aria-haspopup="menu"
                aria-expanded={toolbarMenu?.kind === 'view'}
              >
                <IconEye size={14} />
                <span>View</span>
                <IconChevronDown size={11} />
              </button>
            </div>

            <div className="seg ribbon-group plan-snap-controls" aria-label="Snap">
              <button
                className={`icon-btn ribbon-action${snapStep ? ' is-on' : ''}`}
                onClick={() => toggleSnap()}
                disabled={!doc}
                data-tooltip={
                  snapStep
                    ? 'Snapping on: edits use 1″ (Shift = fine, Alt = free) (S)'
                    : 'Snapping off (S)'
                }
                aria-label={snapStep ? 'Disable snapping' : 'Enable snapping'}
                aria-pressed={!!snapStep}
              >
                <IconMagnet />
                <span>Snap</span>
              </button>
              <Select
                className="toolbar-select"
                value={SNAP_STEPS.some(([value]) => value === snapStep) ? snapStep : snapStep || 0}
                onChange={(e) => commitSnapStep(Number(e.target.value))}
                disabled={!doc}
                data-tooltip="Snap spacing"
                aria-label="Snap step"
              >
                {SNAP_STEPS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
                {!SNAP_STEPS.some(([value]) => value === snapStep) && snapStep > 0 && (
                  <option value={snapStep}>Custom</option>
                )}
              </Select>
            </div>

            {/* Event layout, drawing tools, and wall edit live in Setup / Draw / room.edit — not the ribbon. */}

            {/* The second row is contextual or it is not there.
                It used to be permanent, and permanently mixed: selection
                actions that were all disabled, three export buttons, a layer
                strip, a Show grid checkbox duplicating the Grid button above
                it, and an Advanced link. Thirty-eight pixels of the drawing,
                every second the application was open, for a row that answered
                no question. Now it appears when there is something for it to
                act on — text being edited, a wall being moved, or a selection —
                and the plan gets those pixels back the rest of the time. */}
            {quickbarVisible && (
            <div className={`ribbon-quickbar${textEditingId != null ? ' is-text-editing' : ''}${wallEditLive && textEditingId == null ? ' is-room-layout' : ''}${wallEditLive && selectedIds.length > 0 && textEditingId == null ? ' is-shared-context' : ''}`}>
            {textEditingId != null ? (
              <div className="text-context-toolbar" aria-label="Quick text formatting">
                <span className="text-context-mode"><IconText size={14} /><b>Editing text</b></span>
                <textarea
                  className="text-context-content"
                  value={labelDraft}
                  maxLength={254}
                  rows={1}
                  onChange={(event) => setLabelDraft(event.target.value)}
                  onBlur={() => void commitTextEditing(false)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                      event.preventDefault();
                      void commitTextEditing(true);
                    } else if (event.key === 'Escape') {
                      event.preventDefault();
                      cancelTextEditing();
                    }
                  }}
                  aria-label="Text content"
                />
                <label className="text-context-size">
                  <span>Size</span>
                  <input
                    type="number"
                    min={4}
                    max={144}
                    step={1}
                    value={textSizeDraft}
                    onChange={(event) => setTextSizeDraft(event.target.value)}
                    onBlur={() => {
                      const size = Number(textSizeDraft);
                      if (size >= 4 && size <= 144) void applyTextStyle({ size });
                      else notify('Text size must be between 4 and 144 points');
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
                    }}
                    aria-label="Text size in points"
                  />
                  <span>pt</span>
                </label>
                <div className="text-context-styles" role="group" aria-label="Text style">
                  <button className={textStyleDraft.bold ? 'is-on' : ''} onClick={() => void applyTextStyle({ bold: !textStyleDraft.bold })} aria-pressed={textStyleDraft.bold} title="Bold"><b>B</b></button>
                  <button className={textStyleDraft.italic ? 'is-on' : ''} onClick={() => void applyTextStyle({ italic: !textStyleDraft.italic })} aria-pressed={textStyleDraft.italic} title="Italic"><i>I</i></button>
                  <button className={textStyleDraft.underline ? 'is-on' : ''} onClick={() => void applyTextStyle({ underline: !textStyleDraft.underline })} aria-pressed={textStyleDraft.underline} title="Underline"><u>U</u></button>
                </div>
                <input
                  className="text-context-colour"
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(colorDraft) ? colorDraft : '#242424'}
                  onChange={(event) => {
                    const hex = event.target.value;
                    setColorDraft(hex);
                    void applyColor(hex);
                  }}
                  aria-label="Text color"
                  title="Text color"
                />
                <button className="text-context-advanced" onClick={() => { enterMode('inspect'); setInspectorTab('properties'); }}>
                  Advanced…
                </button>
                <span className="spacer" />
                <button onClick={cancelTextEditing}>Cancel</button>
                <button className="primary" onClick={() => void commitTextEditing(true)}>Done</button>
              </div>
            ) : (
              <>
            {selectedIds.length > 0 && (
            <div className="seg object-tools" aria-label="Arrange and transform">
              {/* Rotate, flip, align, distribute, order, group, duplicate and
                  delete all act ON a selection. Select all, Open properties and
                  Paste used to sit in front of them so that the row was never
                  empty — which meant the row was never meaningful either: six
                  unlabelled icons, a layer strip, a Show grid checkbox that
                  duplicated the Grid button one row above it, and an
                  "Advanced…" link, all held at full width whether or not
                  anything was selected.
                  Those five have gone to the places they belong (Paste to the
                  history group, the layer strip to Inspect, which already lists
                  every layer by name and count, Show grid to the Grid button it
                  duplicated, Advanced and the two exports to the More menu),
                  and what is left is genuinely contextual: the row appears with
                  the selection it acts on and reads as an answer to "what can I
                  do with this?" */}
              <span
                className="object-tools-count"
                aria-live="polite"
                title={selectedIds.length === 1 && selection ? selection.name ?? itemKind(selection.cls) : undefined}
              >
                {selectedIds.length === 1 && selection
                  ? selection.name ?? itemKind(selection.cls)
                  : `${selectedIds.length} selected`}
              </span>
              {/* Every group has a word on it, so the bar reads left to right
                  without hovering: Turn, Flip, Colour, Arrange, then the two
                  actions. Exact numbers live in the Properties panel. */}
              <div className="object-tools-group" role="group" aria-label="Turn">
                <span className="object-tools-caption" aria-hidden>Turn</span>
                <button
                  className="icon-btn"
                  onClick={() => void rotateSelection(-90)}
                  disabled={!doc?.editable || !selectedIds.length}
                  data-tooltip="Turn left 90° ([)"
                  aria-label="Rotate anticlockwise"
                >
                  <IconRotateLeft />
                </button>
                <button
                  className="icon-btn"
                  onClick={() => void rotateSelection(90)}
                  disabled={!doc?.editable || !selectedIds.length}
                  data-tooltip="Turn right 90° (])"
                  aria-label="Rotate clockwise"
                >
                  <IconRotateRight />
                </button>
                {selectedIds.length === 1 && selection && canTransformSelection && selection.angleDegrees != null && (
                  <div className="object-tools-angle" data-tooltip="Type an angle and press Enter, or drag the ° sign">
                    <input
                      className="num"
                      value={angleAbsoluteDraft}
                      onChange={(event) => setAngleAbsoluteDraft(event.target.value)}
                      disabled={!doc?.editable}
                      onBlur={() => void commitSelectionAngle()}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void commitSelectionAngle();
                      }}
                      aria-label="Rotation degrees"
                      inputMode="decimal"
                    />
                    <ScrubLabel
                      disabled={!doc?.editable}
                      pixelsPerUnit={3}
                      onDelta={(d) => {
                        beginTransformScrub();
                        setAngleAbsoluteDraft((prev) => {
                          const base = Number(prev);
                          const start = Number.isFinite(base) ? base : selection.angleDegrees ?? 0;
                          const next = String(Math.round((start + d) * 10) / 10);
                          angleAbsoluteDraftRef.current = next;
                          return next;
                        });
                        scrubRotatePending.current += d;
                        queueScrubCommit(flushScrubRotate);
                      }}
                      onScrubEnd={() => endTransformScrub(() => void flushScrubRotate())}
                    >
                      °
                    </ScrubLabel>
                  </div>
                )}
              </div>
              <div className="object-tools-group" role="group" aria-label="Flip">
                <span className="object-tools-caption" aria-hidden>Flip</span>
                <button
                  className="icon-btn"
                  onClick={() => void flipSelection('horizontal')}
                  disabled={!doc?.editable || !selectedIds.length}
                  data-tooltip="Flip left to right"
                  aria-label="Flip horizontal"
                >
                  <IconFlipHorizontal />
                </button>
                <button
                  className="icon-btn"
                  onClick={() => void flipSelection('vertical')}
                  disabled={!doc?.editable || !selectedIds.length}
                  data-tooltip="Flip top to bottom"
                  aria-label="Flip vertical"
                >
                  <IconFlipVertical />
                </button>
              </div>
              <label className="object-tools-group object-tools-colour">
                <span className="object-tools-caption">Color</span>
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(colorDraft) ? colorDraft : '#000000'}
                  onChange={(event) => {
                    const hex = event.target.value;
                    setColorDraft(hex);
                    void applyColor(hex);
                  }}
                  disabled={!doc?.editable}
                  aria-label={selection?.cls === 'RVLabel' ? 'Text color' : 'Line color'}
                />
              </label>
              <div className="object-tools-group">
                <Select
                  className="object-tools-arrange"
                  value=""
                  disabled={!doc?.editable}
                  aria-label="Arrange"
                  data-tooltip="Order, group, align and distribute"
                  onChange={(event) => {
                    const action = event.target.value;
                    if (action === 'front') void reorderSelection('bring-to-front');
                    else if (action === 'back') void reorderSelection('send-to-back');
                    else if (action === 'group') void groupPlanSelection();
                    else if (action === 'ungroup') void ungroupPlanSelection();
                    else if (action) void arrangeSelection(action as ArrangeMode);
                  }}
                >
                  <option value="" disabled>
                    Arrange
                  </option>
                  <optgroup label="Order">
                    <option value="front">Bring to front</option>
                    <option value="back">Send to back</option>
                  </optgroup>
                  <optgroup label="Group">
                    <option value="group" disabled={selectedIds.length < 2}>Group</option>
                    <option value="ungroup">Ungroup</option>
                  </optgroup>
                  <optgroup label={selectedIds.length < 2 ? 'Align (select 2 or more)' : 'Align'}>
                    <option value="align-left" disabled={selectedIds.length < 2}>Align left</option>
                    <option value="align-center" disabled={selectedIds.length < 2}>Align center</option>
                    <option value="align-right" disabled={selectedIds.length < 2}>Align right</option>
                    <option value="align-top" disabled={selectedIds.length < 2}>Align top</option>
                    <option value="align-middle" disabled={selectedIds.length < 2}>Align middle</option>
                    <option value="align-bottom" disabled={selectedIds.length < 2}>Align bottom</option>
                  </optgroup>
                  <optgroup label={selectedIds.length < 3 ? 'Distribute (select 3 or more)' : 'Distribute'}>
                    <option value="distribute-horizontal" disabled={selectedIds.length < 3}>Space evenly across</option>
                    <option value="distribute-vertical" disabled={selectedIds.length < 3}>Space evenly down</option>
                  </optgroup>
                </Select>
              </div>
              <div className="object-tools-group object-tools-actions">
                <button
                  className="object-tools-text-btn"
                  onClick={duplicateSelection}
                  disabled={!doc?.editable || !selectedIds.length}
                  data-tooltip={`Duplicate (${shortcut('D')})`}
                  aria-label="Duplicate"
                >
                  <IconDuplicate size={14} />
                  <span>Duplicate</span>
                </button>
                <button
                  className="object-tools-text-btn is-danger"
                  onClick={deleteSelection}
                  disabled={!doc?.editable || !selectedIds.length}
                  data-tooltip="Delete (Backspace)"
                  aria-label="Delete"
                >
                  <IconTrash size={14} />
                  <span>Delete</span>
                </button>
              </div>
            </div>
            )}
            {wallEditLive && (
              <WallEditToolbar
                compact={!refineRoomOpen}
                focus={refineRoomOpen ? roomWorkspaceFocus : 'walls'}
                onFocus={(focus) => {
                  if (focus === 'room') {
                    openRoomEditWorkspace('room');
                    return;
                  }
                  if (refineRoomOpen) {
                    setRoomWorkspaceFocus('walls');
                    return;
                  }
                  openOverlay('wall-edit');
                  setRoomWorkspaceFocus('walls');
                }}
                gesture={wallEditGesture}
                onGesture={setWallEditGesture}
                wallLabel={
                  wallPickIndex != null
                    ? `Wall ${wallPickIndex + 1}`
                    : wallEdit?.selected != null
                      ? `Wall ${wallEdit.selected + 1}`
                      : null
                }
                wallLengthText={(() => {
                  const index = wallPickIndex ?? wallEdit?.selected ?? null;
                  const wall =
                    index != null ? wallEdit?.walls.find((entry) => entry.index === index) : null;
                  return wall ? formatLength(wall.length, unitSystem) : null;
                })()}
                curved={(() => {
                  const index = wallPickIndex ?? wallEdit?.selected ?? null;
                  const wall =
                    index != null ? wallEdit?.walls.find((entry) => entry.index === index) : null;
                  return Boolean(wall?.curved);
                })()}
                editable={Boolean(doc?.editable)}
                onNudgeIn={() => wallActionsRef.current.nudge(-1)}
                onNudgeOut={() => wallActionsRef.current.nudge(1)}
                onStraighten={() => {
                  const index = wallPickIndex ?? wallEdit?.selected;
                  if (index == null) return;
                  void (async () => {
                    const reply = await api.roomCurve(index, 0);
                    if (!reply.ok) {
                      notify(reply.reason ?? 'That wall could not be straightened');
                      return;
                    }
                    if (reply.doc) setDoc(reply.doc as Doc);
                    showStatus(`Wall ${index + 1} straightened`);
                  })();
                }}
                onAddCorner={() => {
                  const index = wallPickIndex ?? wallEdit?.selected;
                  if (index == null) return;
                  void (async () => {
                    const reply = await api.roomCornerAdd(index);
                    if (!reply.ok) {
                      notify(reply.reason ?? 'Corner could not be added');
                      return;
                    }
                    if (reply.doc) setDoc(reply.doc as Doc);
                    showStatus(`Corner added on wall ${index + 1}`);
                  })();
                }}
                onRoundCorner={() => {
                  const index = wallPickIndex ?? wallEdit?.selected;
                  if (index == null) return;
                  void (async () => {
                    const reply = await api.roomCornerRound(index, 2 * 120);
                    if (!reply.ok) {
                      notify(reply.reason ?? 'Corner could not be rounded');
                      return;
                    }
                    if (reply.doc) setDoc(reply.doc as Doc);
                    showStatus(`Corner on wall ${index + 1} rounded`);
                  })();
                }}
                onDone={() => {
                  if (refineRoomOpen) {
                    closeRoomWorkspace();
                    closeOverlay('wall-edit');
                    showStatus('Room layout workspace closed');
                    return;
                  }
                  closeOverlay('wall-edit');
                  setWallPickIndex(null);
                  showStatus('Wall edit off');
                }}
              />
            )}
              </>
            )}
            </div>
            )}
          </>
        )}

        {/* Pinned to the right edge and out of the scroll, so the session
            controls a user does reach for are never the ones cut off. */}
        <div className="seg ribbon-group utility-controls" aria-label="More">
          <button
            ref={moreMenuButtonRef}
            type="button"
            className={`icon-btn ribbon-action${toolbarMenu?.kind === 'more' ? ' is-on' : ''}`}
            onClick={() => toggleToolbarMenu('more', moreMenuButtonRef.current)}
            data-tooltip="File, export, appearance, settings and shortcuts"
            aria-label="More"
            aria-haspopup="menu"
            aria-expanded={toolbarMenu?.kind === 'more'}
          >
            <IconMore />
            <span>More</span>
          </button>
        </div>

        </div>
      </header>

      {hoverTip && (
        <div
          className={`app-hover-tip is-${hoverTip.placement}`}
          role="tooltip"
          style={{ left: hoverTip.left, top: hoverTip.top }}
        >
          {hoverTip.text}
        </div>
      )}

      {/* One open plan needs no tab strip: the filename is already in the title
          bar, and Copy / Paste / New are on the quick bar, the inspector, and
          the keyboard. Showing a one-item tab row cost 34px of canvas and a
          third copy of the same three buttons. */}
      {view === 'plan' && !welcomeMode && planTabs.length >= 1 && (
        <nav className="plan-document-tabs" aria-label="Open plans">
          <div className="plan-document-tabs-scroll" role="tablist">
            {planTabs.map((tab) => {
              const active = activePlanPath === tab.path;
              return (
                <div className={`plan-document-tab${active ? ' is-active' : ''}`} key={tab.path}>
                  <button
                    type="button"
                    className="plan-document-tab-main"
                    role="tab"
                    aria-selected={active}
                    onClick={() => void switchPlanTab(tab.path)}
                    title={tab.path}
                    disabled={busy}
                  >
                    {tab.dirty ? <span className="plan-tab-dirty" title="Unsaved changes" /> : <IconFile size={13} />}
                    <span title={tab.name}>{planTitle(tab.name)}</span>
                    {!tab.editable && <IconLock size={11} />}
                  </button>
                  {!active && (
                    <button
                      type="button"
                      className="plan-document-tab-beside"
                      onClick={() =>
                        void openPlanBeside('open', tab.path).then((opened) => {
                          if (opened) setPlanTabs((current) => current.filter((t) => t.path !== tab.path));
                        })
                      }
                      aria-label={`Open ${tab.name} in a window beside this one`}
                      title="Open beside, in its own window"
                      disabled={busy}
                    >
                      <IconSideBySide size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="plan-document-tab-close"
                    onClick={() => void closePlanTab(tab.path)}
                    aria-label={`Close ${tab.name}`}
                    title={`Close ${tab.name}`}
                    disabled={busy}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
          <div className="plan-document-tab-actions">
            <button
              type="button"
              onClick={() => void openPlanBeside('open')}
              disabled={busy}
              title="Open a plan beside this one, in its own window (⌥⌘O)"
              aria-label="Open plan beside"
            >
              <IconSideBySide size={14} />
            </button>
            <button
              type="button"
              onClick={() => setOpenPlanChooserOpen(true)}
              disabled={busy}
              title="New plan, browse, or open a recent show"
              aria-label="New plan, browse, or open a recent show"
            >
              <IconPlus size={14} />
            </button>
          </div>
        </nav>
      )}

      <div
        className={`body${
          railOpen && !welcomeMode && !refineRoomOpen ? '' : ' is-rail-hidden'
        }${
          inspectorShown && !welcomeMode && !refineRoomOpen ? '' : ' is-inspector-hidden'
        }${createDialogOpen && doc && !welcomeMode ? ' is-create-open' : ''}${welcomeMode ? ' is-welcome' : ''}${calculatorOpen ? ' is-calculator-open' : ''}${
          refineRoomOpen ? ' is-refine-open' : ''
        }${planDock ? ' is-plan-dock' : ''}${planDock && !dockOpen ? ' is-dock-closed' : ''}${
          planDock && leftShown ? ' is-left-open' : ''
        }${planDock && inspectorShown ? ' is-right-open' : ''}`}
        style={
          planDock
            ? ({
                '--dock-w': `${Math.round(dockWidth)}px`,
                '--inspector-w': `${inspectorWidthFor(panelLayout)}px`,
              } as CSSProperties)
            : undefined
        }
      >
        {planDock && dockOpen && (
          <button
            ref={dockResizeRef}
            type="button"
            className={`dock-resize${dockResizing ? ' is-dragging' : ''}`}
            aria-label="Resize panel"
            data-tooltip="Drag to resize · arrow keys adjust"
            onPointerDown={beginDockResize}
            onKeyDown={(event) => {
              // The drag is a pointer gesture, so the width needs a keyboard
              // route too or the panel size is mouse-only.
              const step = event.shiftKey ? 32 : 8;
              if (event.key === 'ArrowLeft') {
                event.preventDefault();
                setDockWidth((w) => Math.min(DOCK_MAX_WIDTH, w + step));
              } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                setDockWidth((w) => Math.max(DOCK_MIN_WIDTH, w - step));
              }
            }}
          />
        )}
        {planDock && doc && (
          <EditorToolRail
            workspaces={[
              {
                id: 'layouts',
                group: 'Plan',
                label: 'Show Setup',
                icon: <IconGrid size={17} />,
                active: workspace.mode === 'setup',
                // Reachable without a room: the brief is what you write BEFORE
                // there is anything to draw, and gating it behind a room is
                // what made the headcount a throwaway value in New Plan.
                disabled: false,
                onClick: () => runCommand(workspace.mode === 'setup' ? 'mode.none' : 'mode.setup'),
              },
              {
                id: 'room-workspace',
                group: 'Plan',
                label: 'Room',
                icon: <IconRoomOutline size={17} />,
                active: workspace.mode === 'room-layout' || wallsEditArmed,
                disabled: !doc.editable,
                onClick: () => {
                  if (!doc.hasRoom) {
                    enterMode('canvas');
                    setAwaitingRoomOutline(true);
                    const { refusal } = dispatchTool({ type: 'pick', choice: roomOutlineChoice });
                    if (refusal) notify(refusal);
                    else showStatus('Click each room corner, then press Enter', 4500);
                    return;
                  }
                  toggleEditWalls();
                },
                secondary: doc.hasRoom
                  ? {
                      label: 'Room layout',
                      onClick: () => openRoomEditWorkspace('room'),
                    }
                  : undefined,
              },
              {
                id: 'stage-workspace',
                group: 'Plan',
                label: 'Stage',
                icon: <IconStageDeck size={17} />,
                active: buildStageOpen,
                disabled: !doc.editable || !doc.hasRoom,
                onClick: () => setBuildStageOpen(true),
              },
              {
                id: 'seating-workspace',
                group: 'Plan',
                label: 'Seating',
                icon: <IconChair size={17} />,
                active: seatingOpen,
                disabled: !doc.editable || !doc.hasRoom,
                onClick: () => openOverlay('seating'),
              },
              {
                id: 'assets',
                group: 'Library',
                label: 'Add gear',
                icon: <IconPlus size={17} />,
                active: workspace.mode === 'place',
                disabled: !doc.editable,
                onClick: () => runCommand(workspace.mode === 'place' ? 'mode.none' : 'mode.place'),
              },
              {
                id: 'files',
                group: 'Library',
                label: 'Files',
                icon: <IconFolder size={17} />,
                active: workspace.mode === 'browse',
                onClick: () => runCommand(workspace.mode === 'browse' ? 'mode.none' : 'mode.browse'),
              },
              {
                id: 'draw',
                group: 'More',
                label: 'All tools',
                icon: <IconDrawLine size={17} />,
                active: workspace.mode === 'draw',
                disabled: !doc.editable,
                onClick: () => runCommand(workspace.mode === 'draw' ? 'mode.none' : 'mode.draw'),
              },
              {
                id: 'calculator',
                group: 'More',
                label: 'Calculate',
                icon: <IconCalculator size={17} />,
                active: calculatorOpen,
                onClick: () => calculatorOpen ? closeOverlay('calculator') : openOverlay('calculator'),
              },
            ]}
            tools={[
              {
                id: 'select',
                label: 'Select / move',
                shortcut: 'V',
                icon: <IconPointer size={16} />,
                active: isPressed(tool, SELECT),
                onClick: () => {
                  enterMode('canvas');
                  setLastCommandId('tool.select');
                  dispatchTool({ type: 'pick', choice: SELECT });
                },
              },
              {
                id: 'direct-select',
                label: 'Edit points',
                shortcut: 'A',
                icon: <IconDirectSelect size={16} />,
                active: isPressed(tool, DIRECT_SELECT),
                onClick: () => {
                  if (workspace.mode !== 'draw' && workspace.mode !== 'inspect') enterMode('canvas');
                  const { refusal } = dispatchTool({ type: 'pick', choice: DIRECT_SELECT });
                  if (refusal) notify(refusal);
                },
              },
              {
                id: 'hand',
                label: 'Pan canvas',
                shortcut: 'H',
                icon: <IconHand size={16} />,
                active: isPressed(tool, HAND),
                onClick: () => {
                  enterMode('canvas');
                  const { refusal } = dispatchTool({ type: 'toggle', choice: HAND });
                  if (refusal) notify(refusal);
                },
              },
              {
                id: 'measure',
                label: 'Measure',
                shortcut: 'M',
                icon: <IconRuler size={16} />,
                active: isPressed(tool, MEASURE),
                onClick: () => {
                  if (workspace.mode !== 'draw' && workspace.mode !== 'inspect') enterMode('canvas');
                  toggleMeasure();
                },
              },
              ...(
                [
                  ['line', 'Line', 'L', IconDrawLine],
                  ['rect', 'Rectangle', 'R', IconDrawRect],
                  ['ellipse', 'Ellipse', 'E', IconDrawEllipse],
                ] as const
              ).map(([shape, label, key, Icon]) => ({
                id: shape,
                group: 'Draw',
                label,
                shortcut: key,
                icon: <Icon size={16} />,
                active: isPressed(tool, drawChoice(shape)),
                disabled: !doc.editable,
                onClick: () => {
                  enterMode('canvas');
                  const { refusal } = dispatchTool({ type: 'toggle', choice: drawChoice(shape) });
                  if (refusal) notify(refusal);
                },
              })),
              {
                id: 'arc',
                label: 'Arc',
                icon: <IconDrawArc size={16} />,
                active: isPressed(tool, arcChoice),
                disabled: !doc.editable,
                onClick: () => {
                  enterMode('canvas');
                  const { refusal } = dispatchTool({ type: 'toggle', choice: arcChoice });
                  if (refusal) notify(refusal);
                },
              },
              {
                id: 'add-text',
                label: 'Add text',
                shortcut: 'T',
                icon: <IconText size={16} />,
                active: isPressed(tool, labelChoice(annotationDraft.trim() || 'Text')),
                disabled: !doc.editable,
                onClick: () => {
                  enterMode('canvas');
                  setLastCommandId('tool.text');
                  activateTextTool();
                },
              },
              {
                id: 'dimension',
                group: 'Draw',
                label: 'Dimension',
                shortcut: 'D',
                icon: <IconDimension size={16} />,
                active: isPressed(tool, DIMENSION),
                disabled: !canCreateDimension,
                onClick: () => {
                  enterMode('canvas');
                  setLastCommandId('tool.dimension');
                  toggleDimension();
                },
              },
              {
                id: 'power-cable',
                group: 'Systems',
                label: 'Power run',
                icon: <IconCablePower size={16} />,
                active: isPressed(tool, powerCableChoice),
                disabled: !doc.editable,
                onClick: () => {
                  enterMode('canvas');
                  const { refusal } = dispatchTool({ type: 'toggle', choice: powerCableChoice });
                  if (refusal) notify(refusal);
                },
              },
              {
                id: 'signal-cable',
                label: 'Signal run',
                icon: <IconCableSignal size={16} />,
                active: isPressed(tool, signalCableChoice),
                disabled: !doc.editable,
                onClick: () => {
                  enterMode('canvas');
                  const { refusal } = dispatchTool({ type: 'toggle', choice: signalCableChoice });
                  if (refusal) notify(refusal);
                },
              },
              {
                id: 'av-pair',
                label: 'Projector + screen',
                icon: <IconStar size={16} />,
                active: isPressed(tool, avPairChoice),
                disabled: !doc.editable,
                onClick: () => {
                  enterMode('canvas');
                  const { refusal } = dispatchTool({ type: 'pick', choice: avPairChoice });
                  if (refusal) notify(refusal);
                  else showStatus('Click where the screen should sit; projector and throw follow', 5000);
                },
              },
            ]}
          />
        )}
        <aside className="rail" aria-hidden={!railOpen || refineRoomOpen}>
          {planDock && (
            <div className="panel-tabs" role="tablist" aria-label="Library">
              {(
                [
                  ['gear', 'Gear', 'Your inventory and stock gear, by category'],
                  ['lists', 'Lists', 'Gear lists from jobs'],
                  ['pull', 'Pull sheet', 'What this plan needs against stock'],
                  ['files', 'Files', 'Recent plans, collections and folders'],
                ] as const
              ).map(([id, label, tip]) => {
                const selected =
                  id === 'files'
                    ? workspace.mode !== 'place'
                    : workspace.mode === 'place' &&
                      equipmentSource === (id === 'gear' ? 'inventory' : id === 'lists' ? 'gear' : 'plan');
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    data-tooltip={tip}
                    onClick={() => {
                      if (id === 'files') {
                        enterMode('browse');
                        return;
                      }
                      setEquipmentSource(id === 'gear' ? 'inventory' : id === 'lists' ? 'gear' : 'plan');
                      enterMode('place');
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
          <div className="dock-body">
          {view === 'inventory' ? (
            <>
              <div className="search">
                <IconSearch size={13} />
                <input
                  aria-label="Search inventory"
                  placeholder="Search inventory…"
                  value={libQuery}
                  onChange={(e) => setLibQuery(e.target.value)}
                />
              </div>
              <div className="seg seg-wide">
                <button
                  className={libGrouping === 'category' ? 'is-on' : ''}
                  onClick={() => {
                    setLibGrouping('category');
                    setLibDept(null);
                  }}
                >
                  Category
                </button>
                <button
                  className={libGrouping === 'department' ? 'is-on' : ''}
                  onClick={() => {
                    setLibGrouping('department');
                    setLibCategory(null);
                  }}
                >
                  Department
                </button>
              </div>

              <ul className="file-list">
                <li>
                  <button
                    className={libDept === null && libCategory === null ? 'active' : ''}
                    onClick={() => {
                      setLibDept(null);
                      setLibCategory(null);
                    }}
                  >
                    <span className="fname">All items</span>
                    <span className="num" style={{ color: 'var(--ink-3)' }}>{inventory?.total ?? 0}</span>
                  </button>
                </li>

                {libGrouping === 'department'
                  ? (inventory?.departmentGroups ?? []).map((group) => (
                      <li key={group.group} className="rail-group">
                        <span className="rail-group-title">{group.group}</span>
                        <ul>
                          {group.departments.map((d) => (
                            <li key={d.name}>
                              <button className={libDept === d.name ? 'active' : ''} onClick={() => setLibDept(d.name)}>
                                <span className="fname">{d.name}</span>
                                <span className="num" style={{ color: 'var(--ink-3)' }}>{d.count}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))
                  : inventory?.groups.map((group) => (
                      <li key={group.layer} className="rail-group">
                        <span className="rail-group-title">{group.label}</span>
                        <ul>
                          {group.categories.map((c) => (
                            <li key={c.id}>
                              <button
                                className={libCategory === c.id ? 'active' : ''}
                                onClick={() => setLibCategory(libCategory === c.id ? null : c.id)}
                              >
                                <span className="fname">{c.label}</span>
                                <span className="num" style={{ color: 'var(--ink-3)' }}>{c.count}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
              </ul>
            </>
          ) : view === 'gear' ? (
            <>
              <div className="search">
                <IconSearch size={13} />
                <input
                  aria-label="Search gear list"
                  placeholder="Search gear…"
                  value={gearQuery}
                  onChange={(e) => setGearQuery(e.target.value)}
                />
              </div>
              {gear ? (
                <ul className="file-list">
                  {sortByGearGroup(gear.lists[gearIndex]?.departments ?? [], (d) => departmentGroup(d.name)).map((d) => (
                    <li key={d.id}>
                      <button
                        onClick={() => {
                          const el = document.getElementById(`dept-${d.id}`);
                          el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                      >
                        <span className="fname">{d.name}</span>
                        <span className="num" style={{ color: 'var(--ink-3)' }}>
                          {d.items.filter((i) => !i.note).length}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="file-list">
                  <li className="empty">
                    Import a gear list PDF from your rental system, or open one you have already saved.
                  </li>
                  <li style={{ padding: '8px 2px', display: 'grid', gap: 6 }}>
                    <button className="btn-outline" onClick={importGear} style={{ justifyContent: 'center' }}>
                      Import PDF…
                    </button>
                    <button className="btn-outline" onClick={openGear} style={{ justifyContent: 'center' }}>
                      Open gear list…
                    </button>
                    <button className="btn-outline" onClick={() => void newGear()} style={{ justifyContent: 'center' }}>
                      New blank list…
                    </button>
                  </li>
                </ul>
              )}
            </>
          ) : (
            <>
              {/* Four tabs in a 2x2 grid used to sit here, costing two rows
                  before the rail showed anything. They were also two different
                  kinds of control wearing one costume: "Equipment" called
                  `enterMode('place')` — it was the Place button from the mode
                  strip — while the other three pick a source WITHIN Browse.
                  `railSource === 'equipment'` is exactly `mode === 'place'`, so
                  the rail now shows the three real sources, on one row, only in
                  the mode they belong to. Switching between equipment and plans
                  is what the mode strip is for. */}
              {planRailSource !== 'equipment' && (
              <nav className="rail-source-tabs" aria-label="Plan browser source">
                <button
                  className={planRailSource === 'recent' ? 'active' : ''}
                  onClick={() => dispatchWorkspace({ type: 'browse-source', source: 'recent' })}
                  aria-pressed={planRailSource === 'recent'}
                >
                  Recent
                </button>
                <button
                  className={planRailSource === 'collections' ? 'active' : ''}
                  onClick={() => dispatchWorkspace({ type: 'browse-source', source: 'collections' })}
                  aria-pressed={planRailSource === 'collections'}
                  title="Organize plans without moving their files"
                >
                  Folders
                </button>
                <button
                  className={planRailSource === 'folder' ? 'active' : ''}
                  onClick={() => {
                    if (folder) dispatchWorkspace({ type: 'browse-source', source: 'folder' });
                    else void openFolder();
                  }}
                  aria-pressed={planRailSource === 'folder'}
                >
                  Browse
                </button>
              </nav>
              )}

              {planRailSource === 'collections' ? (
                <section className="plan-folders-panel" aria-label="Organized plan folders">
                  <div className="plan-folder-heading">
                    <nav className="plan-folder-breadcrumbs" aria-label="Plan folder location">
                      <button
                        className={!selectedPlanFolder ? 'current' : ''}
                        onClick={() => {
                          setSelectedPlanFolderId(null);
                          setPlanFolderEditor(null);
                        }}
                      >
                        Plan folders
                      </button>
                      {planFolderBreadcrumbs.map((crumb) => (
                        <span className="plan-folder-crumb" key={crumb.id}>
                          <span aria-hidden="true">›</span>
                          <button
                            className={crumb.id === selectedPlanFolder?.id ? 'current' : ''}
                            onClick={() => {
                              setSelectedPlanFolderId(crumb.id);
                              setPlanFolderEditor(null);
                            }}
                          >
                            {crumb.name}
                          </button>
                        </span>
                      ))}
                    </nav>
                    <button
                      className="icon-btn"
                      onClick={() => {
                        setPlanFolderDraft('');
                        setPlanFolderEditor({ kind: 'create' });
                      }}
                      title={selectedPlanFolder ? 'Create subfolder' : 'Create plan folder'}
                      aria-label={selectedPlanFolder ? 'Create subfolder' : 'Create plan folder'}
                      disabled={busy}
                    >
                      <IconPlus size={14} />
                    </button>
                  </div>

                  <p className="plan-folder-note">
                    {selectedPlanFolder
                      ? selectedPlanFolder.description || 'Plans stay in their original locations. A plan can be filed in more than one folder.'
                      : 'Organize by client, venue, quarter, or year without moving the original files.'}
                  </p>

                  <button
                    type="button"
                    className="plan-folder-workspace-launch"
                    onClick={() => setPlanFolderWorkspaceOpen(true)}
                    disabled={!planFolders || busy}
                  >
                    <span className="plan-folder-workspace-launch-icon"><IconFolder size={15} /></span>
                    <span>
                      <strong>Open Folder Workspace</strong>
                      <small>Virtual folders: search, notes, status; files stay on disk</small>
                    </span>
                    <span aria-hidden="true">↗</span>
                  </button>

                  {planFolders?.notice && (
                    <div className="plan-folder-warning" role="status">
                      <IconWarning size={13} />
                      <span>{planFolders.notice}</span>
                    </div>
                  )}

                  {planFolderEditor && (
                    <form className="plan-folder-editor" onSubmit={submitPlanFolder}>
                      <label htmlFor="plan-folder-name">
                        {planFolderEditor.kind === 'rename'
                          ? 'Rename folder'
                          : selectedPlanFolder
                            ? `New folder inside ${selectedPlanFolder.name}`
                            : 'New top-level folder'}
                      </label>
                      <input
                        id="plan-folder-name"
                        autoFocus
                        maxLength={80}
                        placeholder={
                          selectedPlanFolder ? 'Example: Q1 or Main Ballroom' : 'Example: 2026 or Acme Events'
                        }
                        value={planFolderDraft}
                        onChange={(event) => setPlanFolderDraft(event.target.value)}
                      />
                      <span className="plan-folder-editor-actions">
                        <button
                          className="btn-primary"
                          type="submit"
                          disabled={!planFolderDraft.trim() || busy}
                        >
                          {planFolderEditor.kind === 'rename' ? 'Rename' : 'Create'}
                        </button>
                        <button
                          className="btn-outline"
                          type="button"
                          onClick={() => {
                            setPlanFolderEditor(null);
                            setPlanFolderDraft('');
                          }}
                          disabled={busy}
                        >
                          Cancel
                        </button>
                      </span>
                    </form>
                  )}

                  {selectedPlanFolder && (
                    <>
                      <div className="plan-folder-actions">
                        <button className="btn-outline" onClick={addPlansToSelectedFolder} disabled={busy}>
                          <IconPlus size={13} />
                          Add plans…
                        </button>
                        <button
                          className="btn-outline"
                          onClick={addCurrentPlanToSelectedFolder}
                          disabled={!doc || busy}
                          title={doc ? `Add ${doc.name}` : 'Open a plan first'}
                        >
                          <IconFile size={13} />
                          Add open plan
                        </button>
                      </div>
                      <div className="plan-folder-manage">
                        <button
                          className="link-btn"
                          onClick={() => {
                            setPlanFolderDraft(selectedPlanFolder.name);
                            setPlanFolderEditor({
                              kind: 'rename',
                              folderId: selectedPlanFolder.id,
                            });
                          }}
                          disabled={busy}
                        >
                          <IconEdit size={12} />
                          Rename
                        </button>
                        <button className="link-btn is-danger" onClick={deletePlanFolder} disabled={busy}>
                          <IconTrash size={12} />
                          Remove
                        </button>
                      </div>
                    </>
                  )}

                  <div className="plan-folder-content">
                    <div className="section-title">
                      <span>{selectedPlanFolder ? 'Subfolders' : 'Folders'}</span>
                      {visiblePlanFolders.length > 0 && <span className="num">{visiblePlanFolders.length}</span>}
                    </div>
                    <ul className="file-list plan-folder-list">
                      {visiblePlanFolders.map((candidate) => {
                        const childCount =
                          planFolders?.folders.filter((folder) => folder.parentId === candidate.id).length ?? 0;
                        const planCount =
                          planFolders?.plans.filter((plan) => plan.folderId === candidate.id).length ?? 0;
                        return (
                          <li key={candidate.id}>
                            <button
                              className="plan-folder-entry"
                              onClick={() => {
                                setSelectedPlanFolderId(candidate.id);
                                setPlanFolderEditor(null);
                              }}
                              title={`Open ${candidate.name}`}
                            >
                              <span
                                className="plan-folder-entry-colour"
                                style={{ background: candidate.color ?? 'var(--ink-3)' }}
                                aria-hidden="true"
                              />
                              <IconFolder size={15} />
                              <span className="plan-folder-copy">
                                <span className="fname">{candidate.name}</span>
                                <span className="plan-folder-meta">
                                  {childCount
                                    ? `${childCount} subfolder${childCount === 1 ? '' : 's'}`
                                    : `${planCount} plan${planCount === 1 ? '' : 's'}`}
                                  {childCount > 0 && planCount > 0
                                    ? ` · ${planCount} plan${planCount === 1 ? '' : 's'}`
                                    : ''}
                                </span>
                              </span>
                              {candidate.favorite && <span className="plan-folder-favorite" title="Favorite folder"><IconStar size={12} filled /></span>}
                              <span className="plan-folder-chevron" aria-hidden="true">›</span>
                            </button>
                          </li>
                        );
                      })}
                      {visiblePlanFolders.length === 0 && (
                        <li className="empty">
                          {selectedPlanFolder
                            ? 'No subfolders here. Use + to create one.'
                            : 'No folders yet. Create one for a client, venue, quarter, or year.'}
                        </li>
                      )}
                    </ul>

                    {selectedPlanFolder && (
                      <>
                        <div className="section-title plan-folder-plans-title">
                          <span>Plans</span>
                          {visibleFolderPlans.length > 0 && <span className="num">{visibleFolderPlans.length}</span>}
                        </div>
                        <ul className="file-list plan-folder-plan-list">
                          {visibleFolderPlans.map((plan) => (
                            <li className={`plan-folder-plan${plan.missing ? ' is-missing' : ''}`} key={plan.path}>
                              <FileRow
                                path={plan.path}
                                name={plan.name}
                                extension={plan.extension}
                                size={plan.missing ? undefined : plan.size}
                                active={doc?.path === plan.path}
                                unavailable={plan.missing}
                                disabled={busy}
                                badge={
                                  <span className={`plan-folder-status is-${plan.status}`}>
                                    {plan.status === 'review'
                                      ? 'In review'
                                      : plan.status[0].toUpperCase() + plan.status.slice(1)}
                                  </span>
                                }
                                detail={plan.missing ? plan.unavailableMessage ?? 'Original file missing' : plan.sourceFolder}
                                title={
                                  plan.missing
                                    ? `${plan.unavailableMessage ?? 'Original file not found'}:\n${plan.path}`
                                    : `${plan.path}\n${formatBytes(plan.size)}`
                                }
                                onOpen={() => void load(plan.path)}
                                onReveal={plan.missing ? undefined : () => revealPath(plan.path)}
                                actions={[
                                  { id: 'duplicate', label: 'Start from this (open a copy)', disabled: plan.missing, onSelect: () => duplicateRecent(plan.path) },
                                  {
                                    id: 'remove-from-folder',
                                    label: `Remove from ${selectedPlanFolder.name}`,
                                    danger: true,
                                    disabled: busy,
                                    onSelect: () => void removePlanFromSelectedFolder(plan.path),
                                  },
                                ]}
                                trailing={
                                  <>
                                    {plan.starred && <span className="plan-folder-plan-star" title="Starred"><IconStar size={12} filled /></span>}
                                    <button
                                      className="plan-folder-remove-plan"
                                      onClick={() => void removePlanFromSelectedFolder(plan.path)}
                                      title="Remove from this folder (does not delete the file)"
                                      aria-label={`Remove ${plan.name} from ${selectedPlanFolder.name}`}
                                      disabled={busy}
                                    >
                                      <IconTrash size={12} />
                                    </button>
                                  </>
                                }
                              />
                            </li>
                          ))}
                          {visibleFolderPlans.length === 0 && (
                            <li className="empty">No plans filed here yet. Add files or the plan currently open.</li>
                          )}
                        </ul>
                      </>
                    )}
                  </div>
                </section>
              ) : planRailSource === 'folder' && folder ? (
                <>
                  <div className="folder-context">
                    <span className="folder-name" title={folder}>{folder.split(/[\\/]/).pop() || folder}</span>
                    <button
                      className="link-btn"
                      onClick={() => {
                        void api
                          .listDirectory(folder)
                          .then((list) => {
                            setEntries(list);
                            setFolderUnavailable(null);
                          })
                          .catch((err) => notify(err instanceof Error ? err.message : String(err)));
                      }}
                    >
                      Refresh
                    </button>
                    <button className="link-btn" onClick={openFolder}>Change…</button>
                  </div>
                  <div className="search">
                    <IconSearch size={13} />
                    <input
                      aria-label="Filter plans in folder"
                      placeholder="Filter plans…"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    />
                  </div>
                  <ul className="file-list">
                    {filtered.map((entry) => (
                      <li key={entry.path}>
                        <FileRow
                          path={entry.path}
                          name={entry.name}
                          extension={entry.extension}
                          size={entry.size}
                          active={doc?.path === entry.path}
                          onOpen={() => void load(entry.path)}
                          onReveal={() => revealPath(entry.path)}
                          actions={[{ id: 'duplicate', label: 'Start from this (open a copy)', onSelect: () => duplicateRecent(entry.path) }]}
                        />
                      </li>
                    ))}
                    {filtered.length === 0 && (
                      <li className="empty">{folderUnavailable ?? 'No plans match that filter.'}</li>
                    )}
                  </ul>
                </>
              ) : planRailSource === 'folder' ? (
                <div className="rail-empty-action">
                  <p className="empty">Choose a folder to browse its plans. Recent plans remain available in the Recent tab.</p>
                  <button className="btn-outline" onClick={openFolder}>
                    <IconFolder size={14} />
                    Choose folder…
                  </button>
                </div>
              ) : planRailSource === 'equipment' ? (
                <div className="equipment-panel">
                  <div className="equipment-source-tabs" role="tablist" aria-label="Gear source">
                    <button
                      type="button"
                      role="tab"
                      className={equipmentSource === 'inventory' ? 'active' : ''}
                      aria-selected={equipmentSource === 'inventory'}
                      onClick={() => setEquipmentSource('inventory')}
                      title={`Inventory (${inventory?.total ?? 0})`}
                    >
                      <span className="tab-label">Inventory</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className={equipmentSource === 'gear' ? 'active' : ''}
                      aria-selected={equipmentSource === 'gear'}
                      onClick={() => setEquipmentSource('gear')}
                      title={gear ? `Gear list (${gear.totals[gearIndex]?.pieces ?? 0})` : 'Gear list'}
                    >
                      <span className="tab-label">Gear list</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className={equipmentSource === 'plan' ? 'active' : ''}
                      aria-selected={equipmentSource === 'plan'}
                      onClick={() => setEquipmentSource('plan')}
                      title={`Pull sheet: what this plan needs against stock (${inventoryTotal.toLocaleString()})`}
                    >
                      <span className="tab-label">Pull sheet</span>
                    </button>
                  </div>
                  {/* Shown while something is actually armed, not always. This
                      explains what the NEXT click will do; with nothing armed
                      the next click does nothing, so the note was 50px of the
                      rail teaching a rule that wasn't in force — every session,
                      long after the gesture was learned. */}
                  {(armedInventoryId || armedGearDescription) && equipmentSource !== 'inventory' && (
                    <div className="equipment-gesture-hint" role="note">
                      <span><strong>Click</strong> to place &middot; <strong>drag</strong> a placed piece to adjust</span>
                      <span>Stays armed &middot; <kbd>Esc</kbd> ends</span>
                    </div>
                  )}
                  {equipmentSource === 'inventory' ? (
                    <AddPanel
                      items={addPanelItems}
                      recentNames={recentInventory.map((row) => row.name)}
                      planView={planView === '3d' ? 'top' : planView}
                      query={paletteQuery}
                      onQuery={setPaletteQuery}
                      category={addCategory}
                      onCategory={setAddCategory}
                      editable={!!doc?.editable}
                      onPlaceInventory={(id, name) => armInventory(id, name)}
                      onPlaceStock={armInsertLeaf}
                      armedInventoryId={armedInventoryId}
                      armedStockName={armedGearDescription}
                      onStopPlacement={cancelPlacement}
                      onCreateItem={() => void openNewItemDialog()}
                      onManageInventory={() => setView('inventory')}
                      units={unitSystem}
                    />
                  ) : equipmentSource === 'gear' ? (
                    <GearPalette
                      lists={gear?.lists ?? []}
                      activeIndex={gearIndex}
                      query={gearQuery}
                      onQuery={setGearQuery}
                      canPlace={!!doc?.editable}
                      armedDescription={armedGearDescription}
                      onPlace={armGear}
                      onManage={() => showWorkspace('gear')}
                    />
                  ) : (
                    <div className="plan-items-palette">
                      <div className="section-title">
                        <span>Pull sheet · live from this plan</span>
                        <span className="num">{inventoryTotal.toLocaleString()}</span>
                      </div>
                      {allocationSummary && (
                        <div className="pull-sheet-summary" role="status">
                          <span className={`pull-chip${allocationSummary.short ? ' is-short' : ' is-ok'}`}>
                            {allocationSummary.short
                              ? `${allocationSummary.short} short`
                              : 'Nothing short'}
                          </span>
                          <span className="pull-chip">{allocationSummary.ok} covered</span>
                          {allocationSummary.untracked > 0 && (
                            <span
                              className="pull-chip is-untracked"
                              title="Placed on the plan but no stock count is recorded in Inventory"
                            >
                              {allocationSummary.untracked} no stock count
                            </span>
                          )}
                        </div>
                      )}
                      <div className="search inv-search">
                        <IconSearch size={13} />
                        <input
                          aria-label="Search items in this plan"
                          placeholder="Search placed items…"
                          value={invQuery}
                          onChange={(event) => setInvQuery(event.target.value)}
                        />
                      </div>
                      {(doc?.scene.inventory.length ?? 0) > 0 ? (
                        <ul className="inventory">
                          {doc?.scene.inventory
                            .filter((item) =>
                              invQuery.trim()
                                ? item.name.toLowerCase().includes(invQuery.trim().toLowerCase()) ||
                                  (item.category ?? '').toLowerCase().includes(invQuery.trim().toLowerCase())
                                : true,
                            )
                            .map((item) => (
                              <li key={item.name}>
                                <button
                                  className="inv-add"
                                  disabled={!doc?.editable}
                                  draggable={!!doc?.editable}
                                  title={doc?.editable ? `Place another ${item.name}` : 'This plan is read-only'}
                                  onClick={() => armGear(item.name)}
                                  onDragStart={(event) => {
                                    event.dataTransfer.effectAllowed = 'copy';
                                    event.dataTransfer.setData('application/x-groundplan-gear', item.name);
                                    event.dataTransfer.setData('application/x-groundplan-label', item.name);
                                    event.dataTransfer.setData('text/plain', item.name);
                                  }}
                                >
                                  <span className="iname">
                                    {item.name}
                                    {item.category && <em className="icat">{item.category}</em>}
                                  </span>
                                  {(() => {
                                    const line = allocationLines.get(item.name.trim().toLowerCase());
                                    if (!line || line.state === 'conceptual') {
                                      return <span className="icount num">{item.count}</span>;
                                    }
                                    return (
                                      <span
                                        className={`icount num pull-need is-${line.state}`}
                                        title={
                                          line.owned == null
                                            ? `Need ${item.count} · no stock count recorded`
                                            : line.shortfall > 0
                                              ? `Need ${item.count} · own ${line.owned} · ${line.shortfall} short`
                                              : `Need ${item.count} · own ${line.owned}`
                                        }
                                      >
                                        {item.count}
                                        <small>/{line.owned ?? '?'}</small>
                                        {line.shortfall > 0 && <em>−{line.shortfall}</em>}
                                      </span>
                                    );
                                  })()}
                                  <IconPlus size={12} className="inv-plus" />
                                </button>
                              </li>
                            ))}
                        </ul>
                      ) : (
                        <div className="layer-no-results">
                          <strong>No placed items yet</strong>
                          <span>Drag gear from the library onto the plan.</span>
                        </div>
                      )}
                      <div className="plan-items-exports">
                        <button
                          type="button"
                          onClick={async () => {
                            const saved = await api.scheduleExport(true);
                            if (saved) showStatus(`Exported ${saved.split(/[\\/]/).pop()}`);
                          }}
                        >
                          Counts CSV
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const saved = await api.scheduleExport(false);
                            if (saved) showStatus(`Exported ${saved.split(/[\\/]/).pop()}`);
                          }}
                        >
                          Full schedule
                        </button>
                        <button
                          type="button"
                          className="is-primary"
                          onClick={() => {
                            void (async () => {
                              const owned = (catalogInventory?.items ?? [])
                                .filter((item) => typeof item.quantityOwned === 'number')
                                .map((item) => ({ name: item.name, quantity: item.quantityOwned as number }));
                              const reply = await api.pullSheetExport(owned);
                              if (reply.cancelled) return;
                              if (reply.ok)
                                showStatus(`Exported pull sheet${reply.path ? ` · ${reply.path.split(/[\\/]/).pop()}` : ''}`, 4000);
                              else notify(reply.reason ?? 'Could not export pull sheet');
                            })();
                          }}
                        >
                          Export pull sheet
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {recoveries.length > 0 && (
                    <section className="recovery-panel" aria-label="Recover unsaved work">
                      <div className="section-title">
                        <span>Recover unsaved work</span>
                        <span className="num">{recoveries.length}</span>
                      </div>
                      <ul className="recovery-list">
                        {recoveries.map((entry) => {
                          const updatedAt = Date.parse(entry.updatedAt);
                          return (
                            <li className="recovery-item" key={entry.id} title={entry.sourcePath}>
                              <IconWarning size={14} />
                              <span className="recovery-copy">
                                <strong>{entry.displayName}</strong>
                                <span>
                                  {entry.kind === 'plan' ? 'Plan' : 'Gear'} ·{' '}
                                  {Number.isFinite(updatedAt) ? formatRecentTime(updatedAt) : 'Recovered work'} ·{' '}
                                  {formatBytes(entry.byteLength)}
                                </span>
                              </span>
                              <span className="recovery-actions">
                                <button
                                  className="btn-outline"
                                  onClick={() => void openRecovery(entry)}
                                  disabled={busy}
                                  aria-label={`Open recovered ${entry.kind} ${entry.displayName}`}
                                >
                                  Open
                                </button>
                                <button
                                  className="btn-danger"
                                  onClick={() => void dismissRecovery(entry)}
                                  disabled={busy}
                                  aria-label={`Discard recovered ${entry.kind} ${entry.displayName}`}
                                >
                                  Dismiss
                                </button>
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  )}
                  <section className="recent-panel" aria-label="Recent plans">
                    <div className="section-title">
                      <span>Recent plans</span>
                      {recent.length > 0 && <span className="num">{recent.length}</span>}
                    </div>
                    <ul className="file-list recent-list">
                      {recent.map((entry) => (
                        <li key={entry.path}>
                          <FileRow
                            className="recent-file"
                            path={entry.path}
                            name={entry.name}
                            extension={entry.extension}
                            size={entry.unavailable ? undefined : entry.size}
                            detail={entry.unavailable ? entry.unavailableMessage : formatRecentTime(entry.openedAt)}
                            active={doc?.path === entry.path}
                            unavailable={!!entry.unavailable}
                            title={
                              entry.unavailable
                                ? `${entry.unavailableMessage}\n${entry.path}`
                                : `${entry.path}\n${entry.folder} · ${formatBytes(entry.size)} · Opened ${formatRecentTime(entry.openedAt).toLowerCase()}`
                            }
                            onOpen={() => void load(entry.path)}
                            onReveal={() => revealPath(entry.path)}
                            actions={[
                              { id: 'duplicate', label: 'Start from this (open a copy)', disabled: !!entry.unavailable, onSelect: () => duplicateRecent(entry.path) },
                              { id: 'forget', label: 'Remove from recent plans', danger: true, onSelect: () => forgetRecent(entry.path) },
                            ]}
                          />
                        </li>
                      ))}
                      {recent.length === 0 && (
                        <li className="empty">Nothing opened yet. Choose a plan or a folder to begin.</li>
                      )}
                    </ul>
                  </section>
                </>
              )}
            </>
          )}
          </div>
        </aside>

        <main
          className={
            `stage is-view-${view}${view === 'plan' && doc?.recovered ? ' has-recovery' : ''}` +
            `${view === 'plan' && doc?.dimensionWarning ? ' has-dimension-warning' : ''}`
          }
        >
          {view === 'plan' && doc && (chrome !== 'normal' || focusLayerId) && (
            <div className="canvas-mode-chips" role="status" aria-live="polite">
              {focusLayerId && (
                <span className="canvas-mode-chip is-focus">
                  <span className="canvas-mode-dot" aria-hidden />
                  Focus: {LAYERS.find((layer) => layer.id === focusLayerId)?.label ?? focusLayerId}
                  <button type="button" onClick={() => runCommand('view.focus-layer-exit')}>
                    Exit
                  </button>
                </span>
              )}
              {chrome !== 'normal' && (
                <span className="canvas-mode-chip">
                  {chrome === 'present' ? 'Presenting' : 'Panels hidden'}
                  <button type="button" onClick={() => setChrome('normal')}>
                    {chrome === 'present' ? 'Esc' : 'Tab'} to show
                  </button>
                </span>
              )}
            </div>
          )}
          {view === 'inventory' ? (
            <InventoryView
              inventory={inventory}
              query={libQuery}
              department={libDept}
              units={unitSystem}
              onChanged={inventoryChanged}
              onRemoved={(name) => setInventoryUndoNotice(`Removed “${name}” from inventory`)}
              canPlace={!!doc?.editable}
              onPlace={(id, name) => {
                armInventory(id, name);
                enterMode('place');
                setEquipmentSource('inventory');
                enterMode('place');
                setView('plan');
              }}
              onError={notify}
              onStatus={showStatus}
              newItemRequest={newAssetRequest}
              onNewItemOpened={clearNewAssetRequest}
              onDrawElevation={(request) => {
                setShapeWizardSeed({
                  baseName: request.baseName,
                  elevationView: request.view,
                  category: request.category as import('../../inventory/classify.js').Category | undefined,
                  planWidth: request.planWidth,
                  planDepth: request.planDepth,
                });
                setShapeWizardOpen(true);
              }}
            />
          ) : view === 'gear' ? (
            gear ? (
              <GearView
                lists={gear.lists}
                totals={gear.totals}
                activeIndex={gearIndex}
                onActiveIndex={setGearIndex}
                query={gearQuery}
                onApplied={(next) => setGear(next as typeof gear)}
                onError={notify}
                onStatus={showStatus}
                canPlace={!!doc?.editable}
                notice={gear.notice}
                onInventoryChanged={inventoryChanged}
                onPlace={(description) => {
                  armGear(description);
                  enterMode('place');
                  setEquipmentSource('gear');
                  enterMode('place');
                  setView('plan');
                }}
              />
            ) : (
              <div className="placeholder">
                <BrandTile size={44} className="placeholder-mark" />
                <h1>No gear list open</h1>
                <p>
                  Import a gear list from your rental system, or start a blank one.
                </p>
                <div className="placeholder-actions">
                  <button className="btn-outline" onClick={importGear}>
                    <IconFile />
                    Import PDF…
                  </button>
                  <button className="btn-outline" onClick={openGear}>
                    <IconFolder />
                    Open gear list…
                  </button>
                  <button className="btn-outline" onClick={() => void newGear()}>
                    <IconPlus />
                    New blank list…
                  </button>
                </div>
              </div>
            )
          ) : doc ? (
            <div className="canvas-with-palette">
              {shellMode === 'place' && (!railOpen || planRailSource !== 'equipment') && (
                <ObjectPalette
                  items={inventoryRows}
                  armedId={armedInventoryId}
                  disabled={!doc.editable}
                  onArm={armInventory}
                  onBrowse={(group) => {
                    setEquipmentSource('inventory');
                    setAddCategory(
                      group === 'tables' || group === 'chairs'
                        ? 'furniture'
                        : group === 'staging'
                          ? 'stage'
                          : group === 'screens' || group === 'projectors' || group === 'av'
                            ? 'production'
                            : group === 'drape'
                              ? 'room'
                              : 'all',
                    );
                    setPaletteQuery(
                      group === 'tables'
                        ? 'table'
                        : group === 'chairs'
                          ? 'chair'
                          : group === 'staging'
                            ? 'stage'
                            : '',
                    );
                    setShellMode('place');
                  }}
                />
              )}
              <div className="plan-canvas-host">
              {(planView === 'top' || planView === '3d') && doc && (
                <FloorsControl
                  info={floorsInfo}
                  units={unitSystem}
                  editable={!!doc.editable}
                  selectionCount={selectedIds.length}
                  open={floorsOpen}
                  onOpenChange={setFloorsOpen}
                  onActive={(id) => void switchFloor(id)}
                  onAdd={() => void editFloor({ op: 'add' })}
                  onUpdate={(id, patch) => void editFloor({ op: 'update', floor: id, ...patch })}
                  onRemove={(id) => void editFloor({ op: 'remove', floor: id })}
                  onAddLink={(kind) => void addFloorLink(kind)}
                  onMoveSelection={(id) => void moveSelectionToFloor(id)}
                  onArea={setFloorArea}
                />
              )}
              {placeOnParentId != null && (
                <div className="place-on-banner" role="status">
                  <div className="place-on-banner-visual" aria-hidden>
                    <span className="place-on-layer is-base">Deck</span>
                    <span className="place-on-layer is-next">Next</span>
                  </div>
                  <div className="place-on-banner-copy">
                    <strong>Building on: {placeOnParentName ?? 'selected surface'}</strong>
                    <span>
                      Insert or drop the next piece — it inherits this height and moves with the base.
                      Esc clears.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => {
                      setPlaceOnParentId(null);
                      setPlaceOnParentName(null);
                    }}
                  >
                    Clear
                  </button>
                </div>
              )}
              {doc.editable && selectedIds.length === 1 && !selectionIsMarkup && (
                <div className="selection-repeat-hud" role="toolbar" aria-label="Array selection">
                  <span className="selection-repeat-hud-label">Array</span>
                  <div className="seg repeat-dirs" role="group" aria-label="1-row direction">
                    {(
                      [
                        ['left', '←'],
                        ['up', '↑'],
                        ['down', '↓'],
                        ['right', '→'],
                      ] as const
                    ).map(([dir, glyph]) => (
                      <button
                        key={dir}
                        type="button"
                        className={arrayDirection === dir ? 'is-on' : ''}
                        aria-pressed={arrayDirection === dir}
                        aria-label={dir}
                        onClick={() => setArrayDirection(dir)}
                      >
                        {glyph}
                      </button>
                    ))}
                  </div>
                  <label className="array-hud-field">
                    <span>Cols</span>
                    <input
                      className="num"
                      value={arrayColsDraft}
                      onChange={(e) => setArrayColsDraft(e.target.value)}
                      aria-label="Array columns"
                    />
                  </label>
                  <span className="inv-x">×</span>
                  <label className="array-hud-field">
                    <span>Rows</span>
                    <input
                      className="num"
                      value={arrayRowsDraft}
                      onChange={(e) => setArrayRowsDraft(e.target.value)}
                      aria-label="Array rows"
                    />
                  </label>
                  <button
                    type="button"
                    className="btn-solid"
                    onClick={() => void arraySelectionGrid()}
                    title="Duplicate on a grid: leave gaps blank to use the item size"
                  >
                    {arrayColsDraft || '…'}×{arrayRowsDraft || '…'}
                  </button>
                </div>
              )}
              {doc.editable && planView === 'top' && selectedTableIds.length === 1 && (
                <div
                  className="table-quick-hud"
                  role="toolbar"
                  aria-label="Selected table seating"
                  data-table-id={selectedTableIds[0]}
                >
                  <span className="table-quick-hud-label">Table seating</span>
                  <div className="table-quick-count" role="group" aria-label="Chairs around selected table">
                    <button
                      type="button"
                      aria-label="Remove one chair"
                      disabled={Number(tableSeatsDraft) <= 0}
                      onClick={() => nudgeTableSeats(-1)}
                    >
                      −
                    </button>
                    <output aria-live="polite">{tableSeatsDraft || '0'} chairs</output>
                    <button
                      type="button"
                      aria-label="Add one chair"
                      disabled={Number(tableSeatsDraft) >= 24}
                      onClick={() => nudgeTableSeats(1)}
                    >
                      +
                    </button>
                  </div>
                  <label className="table-quick-gap">
                    <span>Gap</span>
                    <input
                      value={tableChairGapDraft}
                      onChange={(event) => setTableChairGapDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void applyTableSeats();
                      }}
                      aria-label="Chair gap around selected table"
                    />
                  </label>
                  <button
                    type="button"
                    className="btn-solid"
                    onClick={() => void applyTableSeats()}
                  >
                    Redistribute
                  </button>
                </div>
              )}
              {planView === '3d' && doc ? (
                <Suspense fallback={<div className="plan-3d" aria-busy="true" />}>
                  <Plan3DView
                    scene={doc.scene}
                    ceiling={roomCeilingHeight}
                    paper={paper}
                    selectedIds={selectedIds}
                    onSelect={setSelectedIds}
                    units={unitSystem}
                    warningIds={spaceWarningIds}
                    editable={doc.editable}
                    snapStep={snapStep}
                    objectSnap={objectSnap}
                    elevations={elevations3d}
                    floors={multiFloor ? floorsInfo : undefined}
                    onFloor={(id) => void switchFloor(id)}
                    aims={aims3d}
                    onArrange={(mode) => void arrangeSelection(mode)}
                    onCable={async (kind, points) => {
                      if (!doc?.editable) return;
                      // A plain name on purpose: a gear name in it ("to Truss") would
                      // make counts and checks read the run as that gear.
                      const base = kind === 'dmx' ? 'DMX' : kind === 'video' ? 'Video' : kind[0]!.toUpperCase() + kind.slice(1);
                      applied(await api.placeCablePath(`${base} run`, points, kind));
                    }}
                    cableRises={cableRises3d}
                    cableTool={isPressed(tool, powerCableChoice) ? 'power' : isPressed(tool, signalCableChoice) ? 'audio' : null}
                    onCableDone={() => {
                      const choice = isPressed(tool, powerCableChoice) ? powerCableChoice : isPressed(tool, signalCableChoice) ? signalCableChoice : null;
                      if (choice) dispatchTool({ type: 'toggle', choice });
                    }}
                    onAim={(ids, target) => aimInThreeD(ids, target)}
                    onMove={(dx, dy) => moveSelection(dx, dy)}
                    onCopy={(dx, dy) => copySelectionBy(dx, dy)}
                    onRotate={(degrees, pivot) =>
                      pivot && selectedIds.length === 1
                        ? rotateSelectionBy(selectedIds[0]!, degrees, pivot)
                        : rotateSelection(degrees)
                    }
                    onLift={liftInThreeD}
                    onDuplicate={() => void duplicateSelection()}
                    onDelete={() => void deleteSelection()}
                    onDropGear={dropGear}
                    onDropItem={dropItem}
                    followIds={followIds}
                    focusRequest={focusRequest}
                    frame={
                      selection && selectedIds.length === 1 && selection.nodeId === selectedIds[0] && selection.widthUnits > 0 && selection.heightUnits > 0
                        ? {
                            id: selection.nodeId,
                            x: selection.x,
                            y: selection.y,
                            width: selection.widthUnits,
                            height: selection.heightUnits,
                            angle: selection.angleDegrees ?? 0,
                          }
                        : null
                    }
                    onResize={(id, width, height) => resizeSelectionTo(id, width, height)}
                    onContextMenu={(info) => {
                      // Same rule as the plan: the menu acts on what is highlighted.
                      if (info.nodeId != null && !selectedIds.includes(info.nodeId)) {
                        setSelectedIds([info.nodeId]);
                      }
                      if (info.nodeId == null && selectedIds.length) setSelectedIds([]);
                      setContextMenu({
                        kind: 'plan',
                        at: { x: info.clientX, y: info.clientY },
                        nodeId: info.nodeId,
                        plan: { x: info.planX, y: info.planY },
                        stack: info.stack,
                      });
                    }}
                  />
                </Suspense>
              ) : planView !== 'top' && doc ? (
                <ElevationCanvas
                  planView={planView as 'front' | 'side'}
                  focusRequest={focusRequest}
                  paper={paper}
                  room={
                    doc.scene.roomExtent
                      ? { ...doc.scene.roomExtent, ceiling: roomCeilingHeight }
                      : null
                  }
                  selectedIds={selectedIds}
                  units={unitSystem}
                  onSelect={setSelectedIds}
                  warningIds={spaceWarningIds}
                  floors={multiFloor ? floorsInfo : undefined}
                  inventory={(inventory?.items ?? []).map((item) => ({
                    name: item.name,
                    view: item.view,
                  }))}
                  items={(() => {
                    const byOwner = new Map<number, ElevationItem>();
                    for (const prim of doc.scene.primitives) {
                      if (prim.layer === 'walls' || prim.layer === 'region' || prim.layer === 'annotation') {
                        continue;
                      }
                      const id = prim.selectId || prim.nodeId;
                      if (!id) continue;
                      // Flat drawing (bare lines, rectangles, arcs) and cable
                      // runs lie on the floor; they have nothing to stand up.
                      if (!prim.owner || /^(power|signal) run\b/i.test(prim.owner)) continue;
                      const pts = prim.pts;
                      if (!pts || pts.length < 4) continue;
                      let minX = Infinity;
                      let minY = Infinity;
                      let maxX = -Infinity;
                      let maxY = -Infinity;
                      for (let i = 0; i + 1 < pts.length; i += 2) {
                        const x = pts[i]!;
                        const y = pts[i + 1]!;
                        if (x < minX) minX = x;
                        if (y < minY) minY = y;
                        if (x > maxX) maxX = x;
                        if (y > maxY) maxY = y;
                      }
                      if (!Number.isFinite(minX)) continue;
                      const existing = byOwner.get(id);
                      const width = Math.max(120, maxX - minX);
                      const height = Math.max(120, maxY - minY);
                      const next: ElevationItem = {
                        id,
                        name: prim.owner || prim.cls || `Object ${id}`,
                        x: (minX + maxX) / 2,
                        y: (minY + maxY) / 2,
                        width,
                        height,
                        elevation: elevations3d.get(id) ?? 0,
                        floorBase: floorBase.get(id) ?? 0,
                      };
                      if (
                        !existing ||
                        next.width * next.height > existing.width * existing.height
                      ) {
                        byOwner.set(id, next);
                      }
                    }
                    return [...byOwner.values()];
                  })()}
                />
              ) : (
              <PlanCanvas
              lockedLayers={lockedLayers}
              onLockedClick={showLockedNotice}
              hiddenObjectIds={hiddenObjectIds}
              lockedObjectIds={lockedObjectIds}
              onUnlockLayer={(layer) => {
                setLockedLayers((current) => {
                  const next = new Set(current);
                  next.delete(layer);
                  return next;
                });
                const label = layer.charAt(0).toUpperCase() + layer.slice(1);
                showStatus(`${label} unlocked · lock it again in Layers`);
              }}
              onContextMenu={(info) => {
                // Right-clicking an object that is not in the selection selects
                // it first. Anything else means the menu acts on something the
                // user cannot see highlighted, which is how people delete the
                // wrong thing.
                if (info.nodeId != null && !selectedIds.includes(info.nodeId)) {
                  setSelectedIds([info.nodeId]);
                }
                if (info.nodeId == null && selectedIds.length) setSelectedIds([]);
                setContextMenu({
                  kind: 'plan',
                  at: { x: info.clientX, y: info.clientY },
                  nodeId: info.nodeId,
                  plan: { x: info.planX, y: info.planY },
                  stack: info.stack,
                });
              }}
              scene={doc.scene}
              visibleLayers={visible}
              floorArea={floorArea}
              focusIds={floorFocusIds}
              paper={paper}
              showGrid={showGrid}
              objectSnap={objectSnap}
              wheelPrimary={wheelPrimary}
              wheelInvertZoom={wheelInvertZoom}
              measureColor={measureColor}
              background={planBackground}
              sightlineMarkers={sightlineMarkers}
              fitToken={fitToken}
              zoomRequest={zoomRequest}
              focusRequest={focusRequest}
              viewRotation={viewRotation}
              onViewRotationChange={(degrees) => turnView(degrees)}
              levelLabels={levelLabels}
              selection={selectedIds}
              onSelect={(ids) => {
                if (
                  textEditingId != null &&
                  (ids.length !== 1 || ids[0] !== textEditingId)
                ) {
                  void commitTextEditing(true);
                }
                setSelectionScope(null);
                setSelectedIds(ids);
                if (ids.length > 1) {
                  showStatus(
                    `${ids.length.toLocaleString()} selected · Align, nudge, or drag together`,
                    2800,
                  );
                }
              }}
              onStackCandidates={(items) => {
                setStackCandidates(items);
                if (items.length < 2) return;
                const ids = items.map((item) => item.id);
                void api.selectionElevations(ids).then((rows) => {
                  const byId = new Map(rows.map((row) => [row.id, row.elevation]));
                  setStackCandidates((current) => {
                    if (
                      current.length !== items.length ||
                      current.some((item, index) => item.id !== items[index]?.id)
                    ) {
                      return current;
                    }
                    return current.map((item) => ({
                      ...item,
                      elevation: byId.get(item.id) ?? item.elevation,
                    }));
                  });
                });
              }}
              onStackCycle={(message) => showStatus(message, 2800)}
              placeOnParentId={placeOnParentId}
              warningIds={spaceWarningIds}
              placeOnLabel={placeOnParentName}
              stackSet={stackSet}
              showStackPeek={showStackPeek}
              stackPeekItems={stackCandidates.length >= 2 ? stackCandidates : null}
              onMoveSelection={moveSelection}
              followIds={followIds}
              onDragOutOfWindow={dragSelectionOut}
              clientToPlanRef={clientToPlanRef}
              transformTarget={transformTarget}
              onResizeTo={resizeSelectionTo}
              onRotateBy={rotateSelectionBy}
              editable={doc.editable}
              onCursor={setCursor}
              onDropItem={dropItem}
              onDropGear={dropGear}
              snapStep={snapStep}
              units={unitSystem}
              pointerMode={
                bgCalibratePoints
                  ? { mode: 'span', snap: 'none', associate: false, preview: 'measure', parity: bgCalibratePoints.length ? 'end' : 'start' }
                  : pointerMode
              }
              directPaths={tool.tool.kind === 'direct-select' ? selection?.pointPaths ?? [] : []}
              onMovePoint={(pathNodeId, pointIndex, x, y) => {
                void moveSelectionPoint(pathNodeId, pointIndex, x, y);
              }}
              textEditor={
                textEditingId != null
                  ? { nodeId: textEditingId, value: labelDraft }
                  : null
              }
              onEditText={startTextEditing}
              onTextEditorChange={setLabelDraft}
              onTextEditorCommit={() => void commitTextEditing(true)}
              onTextEditorBlur={() => void commitTextEditing(false)}
              onTextEditorCancel={cancelTextEditing}
              wallEdit={wallEditLive ? wallEdit : null}
              onPickWall={(index) => {
                setWallPickIndex(index);
                if (!refineRoomOpen) {
                  openOverlay('wall-edit');
                  setRoomWorkspaceFocus('walls');
                } else if (roomWorkspaceFocus !== 'walls') {
                  setRoomWorkspaceFocus('walls');
                }
                showStatus(
                  `Wall ${index + 1} selected · drag to ${wallEditGesture}`,
                  3200,
                );
              }}
              onWallGesture={(index, gesture, amount) => {
                void (async () => {
                  let reply;
                  if (gesture === 'push') {
                    reply = await api.roomWallOffset(index, amount);
                  } else if (gesture === 'length') {
                    const wall = wallEdit?.walls.find((entry) => entry.index === index);
                    if (!wall) {
                      notify('Select a wall first');
                      return;
                    }
                    reply = await api.roomWallLength(index, wall.length + amount);
                  } else {
                    // Curve through the dragged handle so the bow cannot invert.
                    const wall = wallEdit?.walls.find((entry) => entry.index === index);
                    if (!wall) {
                      notify('Select a wall first');
                      return;
                    }
                    const dx = wall.endX - wall.startX;
                    const dy = wall.endY - wall.startY;
                    const chord = Math.hypot(dx, dy) || 1;
                    const nx = dy / chord;
                    const ny = -dx / chord;
                    const midX = (wall.startX + wall.endX) / 2;
                    const midY = (wall.startY + wall.endY) / 2;
                    if (Math.abs(amount) <= 1) {
                      reply = await api.roomCurve(index, 0);
                    } else {
                      reply = await api.roomCurveThrough(index, {
                        x: midX + nx * amount,
                        y: midY + ny * amount,
                      });
                    }
                  }
                  if (!reply.ok) {
                    notify(reply.reason ?? 'That wall could not be changed');
                    return;
                  }
                  if (reply.doc) setDoc(reply.doc as Doc);
                  showStatus(
                    gesture === 'push'
                      ? `Wall ${index + 1} pushed`
                      : gesture === 'length'
                        ? `Wall ${index + 1} length set`
                        : `Wall ${index + 1} curved`,
                  );
                })();
              }}
              spanFrom={
                bgCalibratePoints
                  ? bgCalibratePoints.length === 1
                    ? bgCalibratePoints[0]!
                    : null
                  : tool.tool.kind === 'span'
                    ? tool.tool.from
                    : null
              }
              pathPoints={tool.tool.kind === 'path' ? tool.tool.points : []}
              pathGuide={
                tool.tool.kind === 'path' &&
                tool.tool.path.what === 'room' &&
                customRoomPrefs?.showGuide &&
                // A trace image is the guide once it is there.
                !planBackground?.visible
                  ? { width: customRoomPrefs.guideWidth, depth: customRoomPrefs.guideDepth }
                  : null
              }
              /*
               * The angle lock belongs to the ROOM being traced.
               *
               * It was applied to every path tool, and the path tool draws
               * cable runs too — so after creating a plan with "Draw custom"
               * (which sets ortho), every cable vertex was silently pulled onto
               * the room's ortho axis and landed somewhere other than the
               * cursor. Shift still constrains a cable by hand; a preference
               * chosen for a different drawing no longer does it invisibly.
               */
              pathAngleLock={
                tool.tool.kind === 'path' && tool.tool.path.what === 'room'
                  ? customRoomPrefs?.angleLock ?? 'free'
                  : 'free'
              }
              readout={
                bgCalibratePoints
                  ? bgCalibratePoints.length >= 2
                    ? { points: bgCalibratePoints }
                    : null
                  : tool.readout
              }
              onFinishMeasure={
                tool.tool.kind === 'span' && tool.tool.span.what === 'measure'
                  ? () => dispatchTool({ type: 'finish' })
                  : undefined
              }
              onCanvasClick={(at) => {
                if (bgCalibratePoints) {
                  if (bgCalibratePoints.length >= 2) return;
                  const next = [...bgCalibratePoints, at];
                  setBgCalibratePoints(next);
                  return;
                }
                const { effect, refusal } = dispatchTool({ type: 'click', at });
                void applyToolEffect(effect, refusal);
              }}
              onToggleHand={() => {
                const { refusal } = dispatchTool({ type: 'toggle', choice: HAND });
                if (refusal) notify(refusal);
              }}
            />
              )}
              {collisionPending && (
                <div className="room-outline-banner collision-banner" role="alertdialog" aria-label="Collision">
                  <IconWarning size={16} />
                  <span>
                    <strong>{formatCollisionPrompt(collisionPending.overlaps)}</strong>
                    <small>Red outline items are already occupying that space.</small>
                  </span>
                  <div className="room-outline-banner-actions">
                    <button
                      type="button"
                      className="btn-solid"
                      disabled={!collisionPending.suggested}
                      onClick={() => void collisionPending.retry({ nudge: true })}
                    >
                      Nudge beside
                    </button>
                    <button
                      type="button"
                      className="btn-outline"
                      onClick={() => void collisionPending.retry({ allowOverlap: true })}
                    >
                      Allow overlap
                    </button>
                    <button
                      type="button"
                      className="link-btn is-danger"
                      onClick={() => setCollisionPending(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {!bgCalibratePoints && ((awaitingRoomOutline && !doc.hasRoom) || isPressed(tool, roomOutlineChoice)) ? (
                <div className="room-outline-banner" role="status">
                  <IconDrawPolygon size={16} />
                  <span>
                    <strong>
                      {isPressed(tool, roomOutlineChoice)
                        ? 'Click corners to finish the room'
                        : 'Room outline still needed'}
                    </strong>
                    <small>
                      {isPressed(tool, roomOutlineChoice)
                        ? 'Click near the start or press Enter · Esc cancels'
                        : 'Draw corners, finish as a rectangle, or discard this empty plan'}
                    </small>
                  </span>
                  <div className="room-outline-banner-actions">
                    {!isPressed(tool, roomOutlineChoice) && (
                      <button
                        type="button"
                        className="btn-solid"
                        onClick={() => {
                          const { refusal } = dispatchTool({ type: 'toggle', choice: roomOutlineChoice });
                          if (refusal) notify(refusal);
                          else setSelectedIds([]);
                        }}
                      >
                        Draw outline
                      </button>
                    )}
                    {isPressed(tool, roomOutlineChoice) && (
                      <button type="button" className="btn-solid" onClick={finishRoomOutline}>
                        Finish
                      </button>
                    )}
                    {(awaitingRoomOutline || !doc.hasRoom) && (
                      <button type="button" className="btn-outline" onClick={() => void finishPendingRoomAsRectangle()}>
                        Finish as rectangle
                      </button>
                    )}
                    {awaitingRoomOutline && !doc.hasRoom && (
                      <button type="button" className="link-btn is-danger" onClick={() => void discardEmptyPlan()}>
                        Discard plan
                      </button>
                    )}
                  </div>
                </div>
              ) : null}
              {bgCalibratePoints && (
                <div className="room-outline-banner calibrate-banner" role="status">
                  <IconRuler size={16} />
                  <span>
                    <strong>
                      {bgCalibratePoints.length === 0
                        ? 'Scale the image: click one end of a wall you know'
                        : bgCalibratePoints.length === 1
                          ? 'Click the other end'
                          : 'How long is that wall?'}
                    </strong>
                    {bgCalibratePoints.length < 2 && (
                      <small>{traceSetup ? 'Skip if the image is already the right size' : 'Esc cancels'}</small>
                    )}
                  </span>
                  <div className="room-outline-banner-actions">
                    {bgCalibratePoints.length >= 2 && (
                      <form
                        className="calibrate-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          endBackgroundCalibrate(bgCalibrateLength);
                        }}
                      >
                        <input
                          ref={(input) => {
                            // The canvas takes focus on the click that set the
                            // second point, so focus once it has let go.
                            if (input && document.activeElement !== input && !input.dataset.focused) {
                              input.dataset.focused = '1';
                              window.setTimeout(() => input.focus(), 0);
                            }
                          }}
                          className="calibrate-length num"
                          aria-label="Real length"
                          placeholder={unitSystem === 'metric' ? '12 m' : "40'"}
                          value={bgCalibrateLength}
                          onChange={(event) => setBgCalibrateLength(event.target.value)}
                        />
                        <button type="submit" className="btn-solid" disabled={!bgCalibrateLength.trim()}>
                          Apply
                        </button>
                      </form>
                    )}
                    {bgCalibratePoints.length > 0 && (
                      <button type="button" className="btn-outline" onClick={() => setBgCalibratePoints([])}>
                        Redo
                      </button>
                    )}
                    <button
                      type="button"
                      className={traceSetup ? 'btn-outline' : 'link-btn is-danger'}
                      onClick={() => endBackgroundCalibrate(null)}
                    >
                      {traceSetup ? 'Skip' : 'Cancel'}
                    </button>
                  </div>
                </div>
              )}
              <WallEditHud
                open={wallEditLive}
                wallLabel={
                  wallPickIndex != null
                    ? `Wall ${wallPickIndex + 1}`
                    : wallEdit?.selected != null
                      ? `Wall ${wallEdit.selected + 1}`
                      : null
                }
                wallLengthText={(() => {
                  const index = wallPickIndex ?? wallEdit?.selected ?? null;
                  const wall =
                    index != null ? wallEdit?.walls.find((entry) => entry.index === index) : null;
                  return wall ? formatLength(wall.length, unitSystem) : null;
                })()}
                curved={(() => {
                  const index = wallPickIndex ?? wallEdit?.selected ?? null;
                  const wall =
                    index != null ? wallEdit?.walls.find((entry) => entry.index === index) : null;
                  return Boolean(wall?.curved);
                })()}
                wallIndex={wallPickIndex ?? wallEdit?.selected ?? null}
                wallCount={wallEdit?.walls.length ?? 0}
                onPrevWall={() => {
                  const walls = wallEdit?.walls ?? [];
                  if (!walls.length) return;
                  const current = wallPickIndex ?? wallEdit?.selected ?? walls[0]!.index;
                  const at = walls.findIndex((wall) => wall.index === current);
                  const prev = walls[(at - 1 + walls.length) % walls.length]!;
                  setWallPickIndex(prev.index);
                }}
                onNextWall={() => {
                  const walls = wallEdit?.walls ?? [];
                  if (!walls.length) return;
                  const current = wallPickIndex ?? wallEdit?.selected ?? walls[0]!.index;
                  const at = walls.findIndex((wall) => wall.index === current);
                  const next = walls[(at + 1) % walls.length]!;
                  setWallPickIndex(next.index);
                }}
              />
              </div>
            </div>
          ) : (
            <WelcomeHome
              recent={recent}
              folders={planFolders}
              onNewPlan={() => void openNewPlanDialog()}
              onOpenPlan={() => void openFile()}
              onOpenFolder={() => void openFolder()}
              onImportPdf={() => setPdfImportOpen(true)}
              onOpenPath={(path) => void load(path)}
              onDuplicatePath={duplicateRecent}
              onRevealPath={revealPath}
              onForgetPath={forgetRecent}
              onOpenFolderWorkspace={(folderId) => {
                if (folderId) setSelectedPlanFolderId(folderId);
                setPlanFolderWorkspaceOpen(true);
              }}
              onOpenShortcuts={() => void runCommand('help.shortcuts')}
              onOpenSettings={() => void runCommand('settings.open')}
              onOpenCommandPalette={() => void runCommand('palette.open')}
              onOpenGuide={() => void runCommand('guide.open')}
              onOpenHelp={(anchor) => toggleToolbarMenu('help', anchor)}
              commandPaletteShortcut={shortcut('K')}
            />
          )}
          {view === 'plan' && doc?.recovered && (
            <div className="recovered-plan-banner" role="alert">
              <IconWarning size={14} />
              <span>
                <strong>Recovered unsaved plan.</strong> Review this version, then save it to keep the work.
              </span>
              <button className="btn-outline" onClick={() => void save(true)}>
                Save a copy…
              </button>
            </div>
          )}
          {view === 'plan' && doc?.dimensionWarning && (
            <div className="dimension-warning-banner" role="alert">
              <IconWarning size={14} />
              <span>
                <strong>Dimension links need attention.</strong> {doc.dimensionWarning}
              </span>
            </div>
          )}
          {printOpen && doc && printPreview && (
            <div
              className="print-backdrop"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget && !printBusy) setPrintOpen(false);
              }}
            >
              <section className="print-dialog" role="dialog" aria-modal="true" aria-labelledby="print-dialog-title">
                <header className="print-dialog-header">
                  <span className="print-dialog-icon" aria-hidden><IconPrint size={18} /></span>
                  <span className="print-dialog-title">
                    <strong id="print-dialog-title">Print plan to PDF</strong>
                    <small title={doc.name}>{doc.name.replace(/\.[^.]+$/, '')}</small>
                  </span>
                  <button
                    type="button"
                    className="print-close"
                    onClick={() => setPrintOpen(false)}
                    disabled={printBusy}
                    aria-label="Close print setup"
                    title="Close print setup (Esc)"
                  >
                    ×
                  </button>
                </header>

                <div className="print-dialog-body">
                  <section className="print-preview-pane" aria-label="Sheet preview">
                    <div className="print-preview-heading">
                      <span>
                        <strong>Sheet preview</strong>
                        <small>Visible layers · {printPreview.visibleObjects.toLocaleString()} objects</small>
                      </span>
                      <span className="print-preview-sheet-badge">{printPaper} · {printLandscape ? 'Landscape' : 'Portrait'}</span>
                    </div>
                    <div className="print-preview-stage">
                      <div
                        className="print-sheet"
                        style={{ aspectRatio: `${printPreview.pageWidth} / ${printPreview.pageHeight}` }}
                      >
                        <div className="print-sheet-frame">
                          <div
                            className={`print-plan-footprint${printPreview.fits ? '' : ' is-cropped'}`}
                            style={{
                              width: `${printPreview.footprintWidth}%`,
                              height: `${printPreview.footprintHeight}%`,
                            }}
                          >
                            {printPreviewSvg ? (
                              <div
                                className="print-plan-render"
                                aria-hidden
                                dangerouslySetInnerHTML={{ __html: printPreviewSvg }}
                              />
                            ) : (
                              <span>PLAN</span>
                            )}
                          </div>
                        </div>
                        <div className="print-title-block">
                          <span className="print-title-plan">
                            <small>Plan</small>
                            <strong>{doc.scene.title ?? doc.name.replace(/\.[^.]+$/, '')}</strong>
                          </span>
                          <span>
                            <small>Scale</small>
                            <strong>{printPreview.scaleLabel}</strong>
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="print-preview-meta">
                      <span>
                        <small>Drawing</small>
                        <strong>
                          {formatLength(printPreview.drawingWidth, unitSystem)} ×{' '}
                          {formatLength(printPreview.drawingHeight, unitSystem)}
                        </strong>
                      </span>
                      <span>
                        <small>Paper</small>
                        <strong>{printPreview.paperLabel}</strong>
                      </span>
                    </div>
                    <div
                      className={`print-fit-callout${
                        printScale === 'fit' ? ' is-info' : printPreview.fits ? ' is-ok' : ' is-warning'
                      }`}
                      role="status"
                    >
                      <span className="print-fit-icon" aria-hidden>
                        {printScale !== 'fit' && !printPreview.fits ? <IconWarning size={15} /> : <IconFit size={15} />}
                      </span>
                      <span className="print-fit-copy">
                        <strong>
                          {printScale === 'fit'
                            ? 'Fits on one sheet, not to scale'
                            : printPreview.fits
                              ? 'Fits at this scale'
                              : `Drawing will crop by about ${Math.max(1, Math.round((printPreview.overBy - 1) * 100))}%`}
                        </strong>
                        <small>
                          {printScale === 'fit'
                            ? 'Overview only. Don’t measure it.'
                            : printPreview.fits
                              ? 'Measurable. Scale is on the title block.'
                              : 'Try a smaller scale, a bigger sheet, or Fit to page.'}
                        </small>
                      </span>
                      {printScale !== 'fit' && !printPreview.fits && (
                        <span className="print-fit-actions">
                          {printPreview.alternateFits && (
                            <button type="button" onClick={() => setPrintLandscape((current) => !current)}>
                              Use {printPreview.alternateOrientation.toLowerCase()}
                            </button>
                          )}
                          <button type="button" onClick={() => setPrintScale('fit')}>Fit to page</button>
                        </span>
                      )}
                    </div>
                  </section>

                  <section className="print-settings-pane" aria-label="Print settings">
                    <div className="print-settings-section">
                      <div className="print-settings-title">
                        <span className="num">1</span>
                        <span><strong>Sheet</strong></span>
                      </div>
                      <div className="field">
                        <label htmlFor="p-paper">Paper size</label>
                        <Select id="p-paper" value={printPaper} onChange={(event) => setPrintPaper(event.target.value)}>
                          {Object.entries(PRINT_PAPERS).map(([id, paper]) => (
                            <option value={id} key={id}>{paper.label}</option>
                          ))}
                        </Select>
                      </div>
                      <div className="print-orientation" role="group" aria-label="Page orientation">
                        {([false, true] as const).map((landscape) => (
                          <button
                            type="button"
                            key={String(landscape)}
                            className={printLandscape === landscape ? 'active' : ''}
                            aria-pressed={printLandscape === landscape}
                            onClick={() => setPrintLandscape(landscape)}
                          >
                            <span className={`print-orientation-page${landscape ? ' is-landscape' : ''}`} aria-hidden />
                            <span>{landscape ? 'Landscape' : 'Portrait'}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="print-settings-section">
                      <div className="print-settings-title">
                        <span className="num">2</span>
                        <span><strong>Scale</strong></span>
                      </div>
                      <div className="field">
                        <label htmlFor="p-scale" className="sr-only">Scale</label>
                        <Select id="p-scale" value={printScale} onChange={(event) => setPrintScale(event.target.value)}>
                          {PRINT_SCALES.map((scale) => (
                            <option value={scale.id} key={scale.id}>{scale.label}</option>
                          ))}
                        </Select>
                      </div>
                    </div>

                    <div className="print-settings-section">
                      <div className="print-settings-title">
                        <span className="num">3</span>
                        <span><strong>Title block</strong><small>Optional</small></span>
                      </div>
                      <div className="field">
                        <label htmlFor="p-subtitle">Subtitle</label>
                        <input
                          id="p-subtitle"
                          value={printSubtitle}
                          onChange={(event) => setPrintSubtitle(event.target.value)}
                          placeholder="Job number or issue note"
                          maxLength={80}
                        />
                      </div>
                      <div className="print-issue-row">
                        <div className="field">
                          <label htmlFor="p-drawn-by">Drawn by</label>
                          <input
                            id="p-drawn-by"
                            value={printDrawnBy}
                            onChange={(event) => setPrintDrawnBy(event.target.value)}
                            placeholder="Name or company"
                            maxLength={60}
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="p-revision">Revision</label>
                          <input
                            id="p-revision"
                            value={printRevision}
                            onChange={(event) => setPrintRevision(event.target.value)}
                            placeholder="A"
                            maxLength={12}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="print-layer-summary">
                      <span className="print-layer-summary-copy">
                        <IconLayers size={14} />
                        <span>
                          <strong>{visible.size} of {LAYERS.length} layers included</strong>
                          <small>{LAYERS.filter((layer) => visible.has(layer.id)).map((layer) => layer.label).join(' · ') || 'No visible layers'}</small>
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPrintOpen(false);
                          enterMode('inspect');
                          setInspectorTab('layers');
                        }}
                      >
                        Manage
                      </button>
                    </div>
                  </section>
                </div>

                <footer className="print-dialog-footer">
                  {/* The Export button promised DXF and SVG; they lived only in
                      the … menu. The other formats sit here, beside the PDF. */}
                  <div className="print-dialog-formats" role="group" aria-label="Other formats">
                    {visible.size === 0 ? (
                      <span>Show at least one layer before printing.</span>
                    ) : (
                      <>
                        <span>Or save as</span>
                        <button
                          type="button"
                          disabled={printBusy}
                          data-tooltip="CAD drawing for Vectorworks, AutoCAD or Spotlight"
                          onClick={() => {
                            setPrintOpen(false);
                            void exportDxf();
                          }}
                        >
                          DXF…
                        </button>
                        <button
                          type="button"
                          disabled={printBusy}
                          data-tooltip="Vector image for a website, Keynote or Illustrator"
                          onClick={() => {
                            setPrintOpen(false);
                            void exportSvg();
                          }}
                        >
                          SVG…
                        </button>
                      </>
                    )}
                  </div>
                  <div>
                    <button type="button" onClick={() => setPrintOpen(false)} disabled={printBusy}>Cancel</button>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => void printPdf()}
                      disabled={printBusy || visible.size === 0}
                    >
                      <IconPrint size={14} />
                      {printBusy ? 'Preparing PDF…' : 'Save PDF…'}
                    </button>
                  </div>
                </footer>
              </section>
            </div>
          )}
          {toolBannerState && !bgCalibratePoints && !(doc && ((awaitingRoomOutline && !doc.hasRoom) || isPressed(tool, roomOutlineChoice))) && !(planView === '3d' && (isPressed(tool, powerCableChoice) || isPressed(tool, signalCableChoice))) && (
            <div
              className={`arming${tool.tool.kind === 'path' ? ' is-path' : ''}${
                tool.tool.kind === 'span' && tool.tool.span.what === 'measure' ? ' is-measure' : ''
              }`}
              role="status"
              aria-live="polite"
            >
              {toolBannerState.badge && (
                <span
                  className={`tool-state-badge ${
                    toolBannerState.badge.tone === 'temporary' ? 'is-temporary' : 'is-persistent'
                  }`}
                >
                  {toolBannerState.badge.text}
                </span>
              )}
              <span className="tool-state-message">
                {toolBannerState.message}
                {toolBannerState.emphasis && <strong>{toolBannerState.emphasis}</strong>}
                {tool.tool.kind === 'span' && tool.tool.span.what === 'measure' && hasMeasurement(tool.readout) && (
                  <span className="tool-state-measure" data-testid="measure-total">
                    {measureSegments(tool.readout.points).length > 1
                      ? `${measureSegments(tool.readout.points).length} legs · `
                      : ''}
                    Total <strong>{formatLength(measureTotal(tool.readout.points), unitSystem)}</strong>
                  </span>
                )}
                {tool.tool.kind === 'stamp' && (
                  <small className="tool-state-hint">
                    {placeTurn ? ` · turned ${placeTurn}°` : ''} · R turns 15° · [ ] 90°
                  </small>
                )}
              </span>
              {toolBannerState.actions.map((action) =>
                action.id === 'save-dimension' ? (
                  <button
                    key={action.id}
                    className="btn-primary"
                    onClick={() => void keepMeasurement()}
                    disabled={!canCreateDimension}
                    title={
                      canCreateDimension
                        ? 'Keep this distance as an object-linked plan dimension'
                        : 'This plan is read-only'
                    }
                  >
                    {action.label}
                  </button>
                ) : action.id === 'finish-measure' ? (
                  <button
                    key={action.id}
                    className="btn-primary"
                    onClick={() => dispatchTool({ type: 'finish' })}
                    title="Stop adding points (Enter, or double-click the last point)"
                  >
                    {action.label}
                  </button>
                ) : action.id === 'finish-room' ? (
                  <button key={action.id} className="btn-primary" onClick={finishRoomOutline}>
                    {action.label}
                  </button>
                ) : action.id === 'finish-place' ? (
                  <button key={action.id} className="btn-primary" onClick={finishPlacement}>
                    {action.label}
                  </button>
                ) : action.id === 'undo-point' ? (
                  <button key={action.id} onClick={() => dispatchTool({ type: 'undo-point' })}>
                    {action.label}
                  </button>
                ) : (
                  <button key={action.id} onClick={cancelPlacement}>
                    {action.label}
                  </button>
                ),
              )}
            </div>
          )}
          {tool.tool.kind === 'path' &&
            tool.tool.path.what === 'arc' &&
            !tool.tool.closing &&
            tool.tool.points.length === 2 && (
              <ArcEntry
                key={`${tool.epoch}:${tool.tool.points[0]!.x},${tool.tool.points[0]!.y}:${tool.tool.points[1]!.x},${tool.tool.points[1]!.y}`}
                start={tool.tool.points[0]!}
                end={tool.tool.points[1]!}
                units={unitSystem}
                onPlace={(bulge) => {
                  const { effect, refusal } = dispatchTool({ type: 'arc-bulge', bulge });
                  void applyToolEffect(effect, refusal);
                }}
              />
            )}
          <div className="sr-only" role="status" aria-live="polite">{modeAnnouncement}</div>
          {busy && <div className="toast" role="status">{busyMessage ?? 'Working…'}</div>}
          {status && <div className="toast toast-ok" role="status">{status}</div>}
          {lockedNotice && (
            <div className="toast toast-ok toast-action" role="status">
              <span>
                {lockedNotice.itemLocked && !lockedLayers.has(lockedNotice.layer)
                  ? 'That item is locked'
                  : `${LAYERS.find((layer) => layer.id === lockedNotice.layer)?.label ?? 'That layer'} is locked`}
              </span>
              <button className="btn-outline" onClick={unlockFromNotice}>
                Unlock
              </button>
              <button onClick={() => setLockedNotice(null)}>Dismiss</button>
            </div>
          )}
          {inventoryUndoNotice && (
            <div className="toast toast-ok toast-action" role="status">
              <span>{inventoryUndoNotice}</span>
              <button className="btn-outline" onClick={() => void restoreInventoryItem()}>
                Undo
              </button>
              <button onClick={() => setInventoryUndoNotice(null)}>Dismiss</button>
            </div>
          )}
          {saveConflict && (
            <div className="toast toast-error toast-action" role="alert">
              <IconWarning />
              <span>{saveConflict}</span>
              <button className="btn-outline" onClick={() => void save(true)}>
                Save a copy…
              </button>
              <button onClick={() => setSaveConflict(null)}>Dismiss</button>
            </div>
          )}
          {error && (
            <div className="toast toast-error" role="alert">
              <IconWarning />
              {error}
            </div>
          )}
        </main>

      {doc && (
        <CreateDialog
          open={createDialogOpen}
          docked
          editable={!!doc.editable}
          hasRoom={Boolean(doc.hasRoom)}
          drawingRoomOutline={isPressed(tool, roomOutlineChoice)}
          selectedCount={selectedIds.length}
          roomSizeText={roomSizeText}
          completed={setupState}
          canCreateLabel={canCreateLabel}
          canCreateDimension={canCreateDimension}
          textActive={isPressed(tool, labelChoice(annotationDraft.trim() || 'Text'))}
          annotationDraft={annotationDraft}
          annotationColor={annotationColor}
          platform={api.platform}
          styleHint={annotationStyleHint}
          annotationInputRef={annotationInputRef}
          dimensionActive={isPressed(tool, DIMENSION)}
          onClose={() => enterMode('canvas')}
          onOpenRoom={openRoomPanel}
          onDrawRoomOutline={() => {
            setAwaitingRoomOutline(true);
            const { refusal } = dispatchTool({ type: 'toggle', choice: roomOutlineChoice });
            if (refusal) notify(refusal);
            else {
              setSelectedIds([]);
              showStatus(
                planBackground
                  ? 'Trace the room over the site plan. Click each corner, then Enter'
                  : 'Click each room corner on the plan, then press Enter',
                4500,
              );
            }
          }}
          onOpenBackground={() => setBackgroundOpen(true)}
          hasBackground={!!planBackground?.dataUrl}
          onFinishRoomAsRectangle={
            awaitingRoomOutline && !doc.hasRoom ? () => void finishPendingRoomAsRectangle() : undefined
          }
          onDiscardEmptyPlan={
            awaitingRoomOutline && !doc.hasRoom ? () => void discardEmptyPlan() : undefined
          }
          onBuildStage={() => {
            setStageRebuild(null);
            setBuildStageOpen(true);
          }}
          onInsert={() => {
            setShellMode('place');
            showStatus('Place · stamp from inventory or gear', 2800);
          }}
          onRepeat={() => {
            if (selectedIds.length !== 1) {
              showStatus('Select one item first, then Repeat');
              return;
            }
            enterMode('inspect');
            setInspectorTab('properties');
            showStatus('Set direction and count in Properties, then Repeat', 4500);
          }}
          onSeating={() => {
            openOverlay('seating');
          }}
          onPrint={() => {
            setPrintOpen(true);
          }}
          onText={editAnnotationDraft}
          onColor={editAnnotationColor}
          onStartText={armLabel}
          onDoneText={finishTextTool}
          onToggleDimension={() => {
            toggleDimension();
          }}
          onNewShape={openNewShapeDialog}
          onNewItem={() => void openNewItemDialog()}
          kits={layoutKits}
          kitsBusy={kitsBusy}
          appliedKitId={doc.path ? appliedKits[doc.path] : undefined}
          roomWidthFt={
            doc.scene.roomExtent
              ? (doc.scene.roomExtent.maxX - doc.scene.roomExtent.minX) / UNITS_PER_FOOT
              : undefined
          }
          roomDepthFt={
            doc.scene.roomExtent
              ? (doc.scene.roomExtent.maxY - doc.scene.roomExtent.minY) / UNITS_PER_FOOT
              : undefined
          }
          onRefreshKits={refreshLayoutKits}
          onApplyKit={(kitId, parts) => void applyShowKit(kitId, parts)}
          onImportKit={() => {
            void (async () => {
              const reply = await api.importLayoutKit();
              if (reply.cancelled) return;
              if (!reply.ok) {
                notify(reply.reason ?? 'Could not import recipe');
                return;
              }
              refreshLayoutKits();
              showStatus('Layout recipe imported', 3500);
            })();
          }}
          onExportRecipe={() => {
            void (async () => {
              const reply = await api.exportLayoutRecipe();
              if (reply.cancelled) return;
              if (!reply.ok) {
                notify(reply.reason ?? 'Could not export recipe');
                return;
              }
              refreshLayoutKits();
              showStatus(`Exported recipe${reply.path ? ` · ${reply.path.split(/[\\/]/).pop()}` : ''}`, 4500);
            })();
          }}
          kitNameSuggestion={planIdentityFields.event.trim() || planIdentityFields.venue.trim() || 'My layout'}
          onSaveAsKit={(name) => {
            void (async () => {
              const trimmed = name.trim();
              if (!trimmed) {
                notify('Enter a layout name');
                return;
              }
              const reply = await api.saveOpenPlanAsKit(trimmed);
              if (!reply.ok) {
                notify(reply.reason ?? 'Could not save the layout');
                return;
              }
              refreshLayoutKits();
              showStatus(`Saved layout “${trimmed}”`, 4000);
            })();
          }}
          onClearSeating={() => {
            void (async () => {
              if (!furnitureCounts.chairs && !furnitureCounts.tables) {
                showStatus('No seating to clear');
                return;
              }
              const ok = await api.confirm({
                title: 'Clear seating?',
                message: `Remove ${furnitureCounts.chairs.toLocaleString()} chairs and ${furnitureCounts.tables.toLocaleString()} tables from this plan?`,
                detail: 'Stage and other gear stay. This can be undone.',
                confirmLabel: 'Clear seating',
                danger: true,
              });
              if (ok !== true) return;
              const reply = await api.clearFurniture('seating');
              if (reply.ok && reply.doc) {
                setDoc(reply.doc as Doc);
                setSelectedIds([]);
                showStatus(reply.text ?? 'Seating cleared', 3500);
              } else {
                notify(reply.reason ?? 'Could not clear seating');
              }
            })();
          }}
          onClearGear={() => {
            void (async () => {
              const ok = await api.confirm({
                title: 'Clear gear?',
                message: 'Remove non-chair / non-table objects from the furniture layer?',
                detail: 'Seating and walls stay. This can be undone.',
                confirmLabel: 'Clear gear',
                danger: true,
              });
              if (ok !== true) return;
              const reply = await api.clearFurniture('gear');
              if (reply.ok && reply.doc) {
                setDoc(reply.doc as Doc);
                setSelectedIds([]);
                showStatus(reply.text ?? 'Gear cleared', 3500);
              } else {
                notify(reply.reason ?? 'Could not clear gear');
              }
            })();
          }}
          onPlaceDoor={() => {
            const match =
              inventoryRows.find((row) => /door.*single|single.*door/i.test(row.name)) ??
              inventoryRows.find((row) => /\bdoor\b/i.test(row.name));
            if (!match) {
              notify('No door found in inventory. Add one under Inventory');
              return;
            }
            armInventory(match.id, match.name);
            showStatus('Click a wall to place the door. It snaps to the perimeter', 4500);
          }}
          onPlaceOpening={() => {
            const match = inventoryRows.find((row) => /\bopening\b/i.test(row.name));
            if (!match) {
              notify('No opening found in inventory. Add an Opening item under Inventory');
              return;
            }
            armInventory(match.id, match.name);
            showStatus('Click a wall to place the opening', 4500);
          }}
          chairCount={furnitureCounts.chairs}
          tableCount={furnitureCounts.tables}
          onExportSchedule={() => {
            void (async () => {
              const saved = await api.scheduleExport(false);
              if (saved) showStatus(`Exported schedule · ${saved.split(/[\\/]/).pop()}`, 4000);
            })();
          }}
          onExportReport={() => {
            void (async () => {
              const owned = (catalogInventory?.items ?? [])
                .filter((item) => typeof item.quantityOwned === 'number')
                .map((item) => ({ name: item.name, quantity: item.quantityOwned as number }));
              const reply = await api.reportExport({
                units: unitSystem,
                scale: printScale,
                venue: planIdentityFields.venue || undefined,
                event: planIdentityFields.event || undefined,
                client: planIdentityFields.contact || undefined,
                date: planIdentityFields.date || undefined,
                owned,
              });
              if (reply.cancelled) return;
              if (reply.ok) showStatus(`Exported report${reply.path ? ` · ${reply.path.split(/[\\/]/).pop()}` : ''}`, 4000);
              else notify(reply.reason ?? 'Could not export report');
            })();
          }}
          onExportPullSheet={() => {
            void (async () => {
              const owned = (catalogInventory?.items ?? [])
                .filter((item) => typeof item.quantityOwned === 'number')
                .map((item) => ({ name: item.name, quantity: item.quantityOwned as number }));
              const reply = await api.pullSheetExport(owned);
              if (reply.cancelled) return;
              if (reply.ok) showStatus(`Exported pull sheet${reply.path ? ` · ${reply.path.split(/[\\/]/).pop()}` : ''}`, 4000);
              else notify(reply.reason ?? 'Could not export pull sheet');
            })();
          }}
          onExportHangPlot={() => {
            void (async () => {
              const reply = await api.hangPlotExport();
              if (reply.cancelled) return;
              if (reply.ok) showStatus(`Exported hang plot${reply.path ? ` · ${reply.path.split(/[\\/]/).pop()}` : ''}`, 4000);
              else notify(reply.reason ?? 'Could not export hang plot');
            })();
          }}
          allocationSummary={allocationSummary}
          brief={showBrief}
          briefBusy={briefBusy}
          onSaveBrief={(patch) => void saveShowBrief(patch)}
          onOpenGear={() => runCommand('workspace.gear')}
          hasScreens={screenCount > 0}
          stageSize={drawnStage}
          accessibleSeats={setupState.accessible}
          revision={printRevision}
          drawnBy={printDrawnBy}
          onRevision={setPrintRevision}
          onDrawnBy={setPrintDrawnBy}
        />
      )}

        {toolDockOpen && doc && (
              <PlanToolDock
                docked
                compact={toolDockCompact}
                groupLabels={['Navigate', 'Draw', 'Systems', 'Measure']}
                foreground={colorDraft}
                paper={paper}
                side={toolDockSide}
                position={toolDockPosition}
                order={toolDockOrder}
                hidden={toolDockHidden}
                onSide={setToolDockSide}
                onPosition={setToolDockPosition}
                onOrder={setToolDockOrder}
                onHidden={setToolDockHidden}
                onToggleCompact={() => setToolDockCompact((compact) => !compact)}
                onClose={() => enterMode('canvas')}
                onForeground={() => {
                  enterMode('inspect');
                  setInspectorTab('properties');
                }}
                onBackground={() => setPaper((current) => !current)}
                groups={[
                  [
                    {
                      id: 'select',
                      label: 'Select / move',
                      shortcut: 'V',
                      icon: <IconPointer />,
                      active: isPressed(tool, SELECT),
                      disabled: !doc,
                      onClick: () => {
                        setLastCommandId('tool.select');
                        dispatchTool({ type: 'pick', choice: SELECT });
                      },
                    },
                    {
                      id: 'direct-select',
                      label: 'Direct selection / edit points',
                      shortcut: 'A',
                      icon: <IconDirectSelect />,
                      active: isPressed(tool, DIRECT_SELECT),
                      disabled: !doc,
                      onClick: () => {
                        const { refusal } = dispatchTool({ type: 'pick', choice: DIRECT_SELECT });
                        if (refusal) notify(refusal);
                        else {
                          setLastCommandId('mode.inspect');
                          setShellMode('inspect');
                          setInspectorTab('properties');
                        }
                      },
                    },
                    {
                      id: 'hand',
                      label: 'Hand / pan',
                      shortcut: 'H',
                      icon: <IconHand />,
                      active: isPressed(tool, HAND),
                      disabled: !doc,
                      onClick: () => {
                        setLastCommandId('tool.hand');
                        const { refusal } = dispatchTool({ type: 'toggle', choice: HAND });
                        if (refusal) notify(refusal);
                      },
                    },
                  ],
                  [
                    ...(
                      [
                        ['line', 'Line', 'L', IconDrawLine],
                        ['rect', 'Rectangle', 'R', IconDrawRect],
                        ['ellipse', 'Ellipse', 'E', IconDrawEllipse],
                      ] as const
                    ).map(([shape, label, key, Icon]) => ({
                      id: shape,
                      label,
                      shortcut: key,
                      icon: <Icon />,
                      active: isPressed(tool, drawChoice(shape)),
                      disabled: !doc.editable,
                      onClick: () => {
                        const { refusal } = dispatchTool({ type: 'toggle', choice: drawChoice(shape) });
                        if (refusal) notify(refusal);
                      },
                    })),
                    {
                      id: 'arc',
                      label: 'Arc',
                      icon: <IconDrawArc />,
                      active: isPressed(tool, arcChoice),
                      disabled: !doc.editable,
                      onClick: () => {
                        const { refusal } = dispatchTool({ type: 'toggle', choice: arcChoice });
                        if (refusal) notify(refusal);
                      },
                    },
                    {
                      id: 'add-text',
                      label: 'Add text',
                      shortcut: 'T',
                      icon: <IconText />,
                      active: isPressed(tool, labelChoice(annotationDraft.trim() || 'Text')),
                      disabled: !doc.editable,
                      onClick: () => {
                        setLastCommandId('tool.text');
                        activateTextTool();
                      },
                    },
                  ],
                  [
                    {
                      id: 'power-cable',
                      label: 'Power run',
                      icon: <IconCablePower />,
                      active: isPressed(tool, powerCableChoice),
                      disabled: !doc.editable,
                      onClick: () => {
                        const { refusal } = dispatchTool({ type: 'toggle', choice: powerCableChoice });
                        if (refusal) notify(refusal);
                      },
                    },
                    {
                      id: 'signal-cable',
                      label: 'Signal run',
                      icon: <IconCableSignal />,
                      active: isPressed(tool, signalCableChoice),
                      disabled: !doc.editable,
                      onClick: () => {
                        const { refusal } = dispatchTool({ type: 'toggle', choice: signalCableChoice });
                        if (refusal) notify(refusal);
                      },
                    },
                    {
                      id: 'av-pair',
                      label: 'Projector + screen',
                      icon: <IconStar />,
                      active: isPressed(tool, avPairChoice),
                      disabled: !doc.editable,
                      onClick: () => {
                        const { refusal } = dispatchTool({ type: 'pick', choice: avPairChoice });
                        if (refusal) notify(refusal);
                        else showStatus('Click where the screen should sit; projector and throw follow', 5000);
                      },
                    },
                  ],
                  [
                    {
                      id: 'measure',
                      label: 'Measure',
                      shortcut: 'M',
                      icon: <IconRuler />,
                      active: isPressed(tool, MEASURE),
                      disabled: !doc,
                      onClick: () => {
                        setLastCommandId('tool.measure');
                        toggleMeasure();
                      },
                    },
                    {
                      id: 'dimension',
                      label: 'Dimension',
                      shortcut: 'D',
                      icon: <IconDimension />,
                      active: isPressed(tool, DIMENSION),
                      disabled: !canCreateDimension,
                      onClick: () => {
                        setLastCommandId('tool.dimension');
                        toggleDimension();
                      },
                    },
                    {
                      id: 'space-calculator',
                      label: 'Space calculator',
                      icon: <IconCalculator />,
                      disabled: !doc.hasRoom,
                      onClick: () => runCommand('calc.open'),
                    },
                  ],
                ]}
              />
        )}

        <aside
          ref={inspectorRef}
          className="inspector"
          aria-hidden={!(inspectorShown && !welcomeMode)}
          aria-label="Properties and layers inspector"
          tabIndex={inspectorShown && !welcomeMode ? 0 : -1}
        >
          <div className={`dock-body${view !== 'inventory' && view !== 'gear' && doc ? ' is-paned' : ''}`}>
          {view === 'inventory' ? (
            <>
              <div className="section">
                <div className="section-title">
                  <span>Gear inventory</span>
                </div>
                <dl className="facts">
                  <div>
                    <dt>Items</dt>
                    <dd className="num">{(inventory?.total ?? 0).toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt>Departments</dt>
                    <dd className="num">{inventory?.departments.length ?? 0}</dd>
                  </div>
                  <div>
                    <dt>Showing</dt>
                    <dd className="num">{(inventory?.items.length ?? 0).toLocaleString()}</dd>
                  </div>
                </dl>
                <p className="hint">
                  Kept for the company, not the job — it builds up as you import gear lists.
                </p>
              </div>

              <div className="section">
                <div className="section-title">
                  <span>Add to inventory</span>
                </div>
                <button
                  className="btn-outline"
                  style={{ width: '100%', justifyContent: 'center' }}
                  disabled={!gear}
                  title={gear ? 'Add every line of the open gear list' : 'Open a gear list first'}
                  onClick={async () => {
                    const reply = await api.inventoryAbsorbGear();
                    if (reply.ok) {
                      inventoryChanged();
                      showStatus(`Added ${reply.added} new, updated ${reply.updated}`);
                    } else if (reply.reason) notify(reply.reason);
                  }}
                >
                  <IconPlus size={14} />
                  Add the open gear list
                </button>
                <button
                  className="btn-outline"
                  style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}
                  title="Write a folder you can put on a USB stick or shared drive for other VenueDraft installs"
                  onClick={async () => {
                    const reply = await api.inventoryExportPack();
                    if (reply.cancelled) return;
                    if (reply.ok) {
                      showStatus(
                        `Exported ${reply.items ?? 0} items to ${reply.path?.split(/[\\/]/).pop() ?? 'folder'}`,
                      );
                    } else if (reply.reason) notify(reply.reason);
                  }}
                >
                  <IconExport size={14} />
                  Export pack for other computers…
                </button>
                <button
                  className="btn-outline"
                  style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}
                  title="Merge an inventory pack from USB or a shared folder into this computer"
                  onClick={async () => {
                    const reply = await api.inventoryImportPack();
                    if (reply.cancelled) return;
                    if (reply.ok) {
                      inventoryChanged();
                      showStatus(`Imported pack: ${reply.added} new, ${reply.updated} updated`);
                    } else if (reply.reason) notify(reply.reason);
                  }}
                >
                  <IconFolder size={14} />
                  Import pack from USB / folder…
                </button>
                <p className="hint">
                  Inventory is stored on this computer. To share it, export a pack and import it on the other machine.
                </p>
              </div>

              <div className="section">
                <div className="section-title">
                  <span>Sizes</span>
                </div>
                <p className="hint">
                  Blue sizes are yours. Others are guessed from the name. Click one to fix it.
                </p>
              </div>
            </>
          ) : view === 'gear' ? (
            gear && gear.lists[gearIndex] ? (
              <GearSummary
                list={gear.lists[gearIndex]}
                totals={gear.totals[gearIndex]}
                listIndex={gearIndex}
                onError={notify}
                hasPlan={!!doc}
                planName={doc?.name}
                planRevision={doc?.revision}
                planPath={doc?.path}
                gearPath={gear.path}
                gearDirty={gear.dirty}
              />
            ) : (
              <div className="section">
                <div className="section-title">
                  <span>No gear list</span>
                </div>
                <p className="hint">Open or import a gear list to see totals here.</p>
              </div>
            )
          ) : doc ? (
            <>
              <div className="inspector-chrome">
                {/* The heading that used to sit here said "Inspector" under a
                    titlebar that now says "Inspect", and repeated the plan's
                    name a third time — the window title and the ribbon both
                    carry it already. At 252px it was also the widest thing in
                    the panel, so the name it repeated was the one piece of
                    text guaranteed to be truncated. The editable badge it
                    carried moved to the titlebar's trailing slot. */}

                {/* Only when it has something to say: a tool at work or a
                    selection. With nothing selected it repeated "Nothing
                    selected" above every tab, Layers and Room included, and
                    the Properties tab already says so in its own words. */}
                {(inspectorShowsTool || selectedIds.length > 0) && (
                <div
                  className={`inspector-context${inspectorShowsTool ? ' is-tool-active' : ''}`}
                  aria-live="polite"
                >
                  <span className="inspector-context-marker" aria-hidden />
                  <span className="inspector-context-copy">
                    <strong>
                      {tool.tool.kind === 'stamp'
                        ? 'Placing'
                        : tool.tool.kind === 'direct-select'
                            ? 'Edit points active'
                          : tool.tool.kind === 'hand'
                            ? 'Hand tool active'
                            : selectedIds.length
                              ? selectionScopeMeta
                                ? `${selectionScopeMeta.label} selected`
                                : `${selectedIds.length.toLocaleString()} selected`
                              : 'Nothing selected'}
                    </strong>
                    <small>
                      {tool.tool.kind === 'stamp'
                        ? placeTurn
                          ? `Click to place more, turned ${placeTurn}° · R turns 15° · [ ] 90°`
                          : 'Click to place more · R turns 15° · [ ] 90° · drag a placed piece to adjust it'
                        : tool.tool.kind === 'direct-select'
                            ? selectedIds.length
                              ? 'Drag blue anchors on the plan or enter exact coordinates below'
                              : 'Select an item to reveal its anchors and Bézier handles'
                          : tool.tool.kind === 'hand'
                            ? 'Drag the plan to pan · press H to finish'
                            : selectedIds.length
                              ? selectionScopeMeta
                                ? `${selectedIds.length.toLocaleString()} objects will change together`
                                : selection?.name ?? (selection ? itemKind(selection.cls) : undefined) ?? 'Use the controls below to edit the selection'
                              : 'Select a shape on the plan to edit it here'}
                    </small>
                  </span>
                  {(inspectorShowsTool || selectedIds.length > 0) && (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        if (!inspectorShowsTool) {
                          setSelectedIds([]);
                          return;
                        }
                        if (tool.tool.kind === 'stamp') {
                          finishPlacement();
                          return;
                        }
                        // Leaving the path tool mid-outline must not drop the
                        // New Plan "save once the room exists" promise.
                        dispatchTool({ type: 'pick', choice: SELECT });
                        if (tool.tool.kind === 'select') setSelectedIds([]);
                      }}
                    >
                      {!inspectorShowsTool
                        ? 'Clear'
                        : tool.tool.kind === 'stamp'
                          ? 'Done placing'
                          : 'Done'}
                    </button>
                  )}
                </div>
                )}
              </div>
              {renderPaneColumns()}

              {paneSlots.properties && paneShown('properties') && createPortal(
                <>
              <div
                className={`section selected-item-section${selectedIds.length ? ' has-selection' : ''}`}
                onFocusCapture={() => {
                  propertiesEditingRef.current = true;
                }}
                onBlurCapture={(event) => {
                  const next = event.relatedTarget;
                  if (next instanceof Node && event.currentTarget.contains(next)) return;
                  propertiesEditingRef.current = false;
                }}
              >
                <InspectorSection
                  title={
                    selectedIds.length > 1
                      ? `Selection (${selectedIds.length})`
                      : selection?.name
                        ? selection.name
                        : 'Selected item'
                  }
                >
                {(() => {
                  // The kind the panel tailors itself to, said as a word, and
                  // not at all when it is the catch-all ("generic").
                  const kind = classifySelectionKind(
                      selectedIds.length
                        ? selectedIds.map((id) => {
                            const prim = doc.scene.primitives.find(
                              (p) => (p.selectId || p.nodeId) === id,
                            );
                            return prim?.owner || prim?.cls || selection?.name || 'Object';
                          })
                        : selection?.name
                          ? [selection.name]
                          : [],
                    );
                  const word = SELECTION_KIND_WORDS[kind];
                  return word ? (
                    <div className="section-title inspector-kind-chip">
                      <span>{word}</span>
                    </div>
                  ) : null;
                })()}

                {selectedIds.length > 0 && (
                  <div className="tool-group isolation-group">
                    <span className="tool-label">Isolation</span>
                    <div className="text-action-row">
                      <button
                        type="button"
                        className="text-action"
                        disabled={!selectedIds.length}
                        onClick={() => {
                          setIsolationFocusIds([...selectedIds]);
                          showStatus('Showing only this. Press Esc to show everything.', 3500);
                        }}
                      >
                        Show only this
                      </button>
                      <button
                        type="button"
                        className="text-action"
                        disabled={isolationFocusIds == null}
                        onClick={() => {
                          setIsolationFocusIds(null);
                          showStatus('Showing everything');
                        }}
                      >
                        Show everything
                      </button>
                    </div>
                    {isolationFocusIds != null && (
                      <p className="hint">
                        Working in {isolationFocusIds.length} object
                        {isolationFocusIds.length === 1 ? '' : 's'} · others dimmed
                      </p>
                    )}
                  </div>
                )}

                {selectedIds.length >= 1 &&
                  selectedIds.some((id) => {
                    const prim = doc.scene.primitives.find((p) => (p.selectId || p.nodeId) === id);
                    return /stage|stairs|stair/i.test(prim?.owner || prim?.cls || '');
                  }) && (
                  <div className="tool-group stage-ops-group">
                    <span className="tool-label">Stage</span>
                    <div className="text-action-row">
                      <button
                        type="button"
                        className="text-action"
                        disabled={!doc.editable}
                        onClick={() => void editStage()}
                      >
                        Edit stage
                      </button>
                      {selectedIds.length === 2 && (
                        <button
                          type="button"
                          className="text-action"
                          disabled={!doc.editable}
                          onClick={() => {
                            void (async () => {
                              const [a, b] = selectedIds;
                              if (a == null || b == null) return;
                              const nameOf = (id: number) => {
                                const prim = doc.scene.primitives.find(
                                  (p) => (p.selectId || p.nodeId) === id,
                                );
                                return prim?.owner || prim?.cls || '';
                              };
                              const aName = nameOf(a);
                              const bName = nameOf(b);
                              const aIsStage = /stage/i.test(aName) && !/stair/i.test(aName);
                              const bIsStage = /stage/i.test(bName) && !/stair/i.test(bName);
                              const aIsStairs = /stair/i.test(aName);
                              const bIsStairs = /stair/i.test(bName);
                              let stageId: number | null = null;
                              let stairsId: number | null = null;
                              if (aIsStage && bIsStairs) {
                                stageId = a;
                                stairsId = b;
                              } else if (bIsStage && aIsStairs) {
                                stageId = b;
                                stairsId = a;
                              }
                              if (stageId == null || stairsId == null) {
                                notify('Select one stage and one stairs piece');
                                return;
                              }
                              const reply = await api.attachStairs(stageId, stairsId);
                              if (!reply.ok) notify(reply.reason ?? 'Could not attach stairs');
                              else {
                                if (reply.doc) setDoc(reply.doc as Doc);
                                showStatus(reply.text ?? 'Stairs attached', 3000);
                              }
                            })();
                          }}
                        >
                          Attach stairs
                        </button>
                      )}
                    </div>
                    <p className="hint">
                      Edit rebuilds from the last build. Attach links unpaired stairs so they move with
                      the deck.
                    </p>
                  </div>
                )}

                {selectedTableIds.length > 0 && (
                  <div className="tool-group table-ops-group">
                    <span className="tool-label">
                      Tables{selectedTableIds.length > 1 ? ` (${selectedTableIds.length})` : ''}
                    </span>
                    <div className="field-row">
                      <div className="field">
                        <label htmlFor="table-seats">Chairs per table</label>
                        <input
                          id="table-seats"
                          className="num"
                          type="number"
                          min={0}
                          max={24}
                          value={tableSeatsDraft}
                          disabled={!doc.editable}
                          onChange={(e) => setTableSeatsDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void applyTableSeats();
                          }}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="table-chair-gap">Chair gap</label>
                        <input
                          id="table-chair-gap"
                          className="num"
                          value={tableChairGapDraft}
                          disabled={!doc.editable}
                          onChange={(e) => setTableChairGapDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void applyTableSeats();
                          }}
                          title="Distance from table edge to chair center"
                        />
                      </div>
                      <div className="field" style={{ justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn-outline"
                          disabled={!doc.editable}
                          onClick={() => void applyTableSeats()}
                        >
                          Redistribute
                        </button>
                      </div>
                    </div>
                    {selectedTableIds.length >= 2 && (
                      <div className="field-row" style={{ marginTop: 8 }}>
                        <div className="field">
                          <label htmlFor="table-spacing">Table spacing</label>
                          <input
                            id="table-spacing"
                            className="num"
                            value={tableSpacingDraft}
                            disabled={!doc.editable}
                            onChange={(e) => setTableSpacingDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void applyTableSpacing();
                            }}
                            title="Center-to-center spacing when re-gridding selected tables"
                          />
                        </div>
                        <div className="field" style={{ justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn-outline"
                            disabled={!doc.editable}
                            onClick={() => void applyTableSpacing()}
                          >
                            Space tables
                          </button>
                        </div>
                      </div>
                    )}
                    <div className="field-row" style={{ marginTop: 8 }}>
                      <div className="field">
                        <label htmlFor="table-num-start">Number from</label>
                        <input
                          id="table-num-start"
                          className="num"
                          type="number"
                          min={1}
                          value={tableNumberStartDraft}
                          disabled={!doc.editable}
                          onChange={(e) => setTableNumberStartDraft(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="table-num-prefix">Prefix</label>
                        <input
                          id="table-num-prefix"
                          className="num"
                          value={tableNumberPrefixDraft}
                          disabled={!doc.editable}
                          placeholder="VIP-"
                          onChange={(e) => setTableNumberPrefixDraft(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="table-num-suffix">Suffix</label>
                        <input
                          id="table-num-suffix"
                          className="num"
                          value={tableNumberSuffixDraft}
                          disabled={!doc.editable}
                          onChange={(e) => setTableNumberSuffixDraft(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="table-num-pad" title="Zero-pad width (2 → 01, 02)">
                          Digits
                        </label>
                        <input
                          id="table-num-pad"
                          className="num"
                          type="number"
                          min={0}
                          max={6}
                          value={tableNumberPadDraft}
                          disabled={!doc.editable}
                          onChange={(e) => setTableNumberPadDraft(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="table-num-order">Order</label>
                        <Select
                          id="table-num-order"
                          value={tableNumberOrder}
                          disabled={!doc.editable}
                          onChange={(e) =>
                            setTableNumberOrder(
                              e.target.value as
                                | 'left-right'
                                | 'top-bottom'
                                | 'right-left'
                                | 'bottom-top',
                            )
                          }
                        >
                          <option value="left-right">Left → right</option>
                          <option value="top-bottom">Top → bottom</option>
                          <option value="right-left">Right → left</option>
                          <option value="bottom-top">Bottom → top</option>
                        </Select>
                      </div>
                      <div className="field" style={{ justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn-outline"
                          disabled={!doc.editable}
                          onClick={() => void applyTableAutoNumber()}
                        >
                          Auto-number
                        </button>
                      </div>
                    </div>
                    <p className="hint">
                      Numbers are editable labels on the plan (e.g. VIP-01). Redistribute replaces
                      chairs around each table.
                    </p>
                  </div>
                )}

                {stackCandidates.length >= 2 && (
                  <div className="tool-group stack-pick-group stack-coach">
                    <span className="tool-label">What you’re pointing at</span>
                    <p className="hint">
                      Items stacked here, smallest first. Alt-click cycles through them.
                    </p>
                    <ol className="stack-pick-list stack-pick-ordered stack-hover-style-list">
                      {stackCandidates.map((item, index) => {
                        const accent = ['#7c5cfc', '#4a9eff', '#e8b84a', '#4fb879'][index % 4];
                        return (
                        <li key={item.id}>
                          <button
                            type="button"
                            className={selectedIds.includes(item.id) ? 'is-on' : ''}
                            style={{ ['--stack-accent' as string]: accent }}
                            onClick={() => {
                              setSelectedIds([item.id]);
                              setSelectionScope(null);
                              showStatus(`${index + 1} of ${stackCandidates.length} · ${item.name}`, 2500);
                            }}
                          >
                            <span className="stack-hover-accent" aria-hidden />
                            <span className="stack-hover-body">
                              <span className="stack-hover-label">Layer {index + 1}</span>
                              <strong className="stack-hover-name">{item.name}</strong>
                              <span className="stack-hover-meta">
                                {item.elevation != null && item.elevation > 0
                                  ? formatLength(item.elevation, unitSystem)
                                  : 'On the floor'}
                              </span>
                            </span>
                          </button>
                        </li>
                        );
                      })}
                    </ol>
                    <div className="text-action-row">
                      <button
                        type="button"
                        className="text-action"
                        disabled={!doc.editable || !selectedIds.length}
                        onClick={() => void reorderSelection('bring-to-front')}
                      >
                        Bring to front
                      </button>
                      <button
                        type="button"
                        className="text-action"
                        disabled={!doc.editable || !selectedIds.length}
                        onClick={() => void reorderSelection('send-to-back')}
                      >
                        Send to back
                      </button>
                      <button
                        type="button"
                        className="text-action"
                        disabled={!doc.editable || selectedIds.length < 1}
                        onClick={() => {
                          void (async () => {
                            const reply = (await api.detachStack(selectedIds)) as {
                              ok: boolean;
                              reason?: string;
                              text?: string;
                              doc?: Doc;
                            };
                            if (reply.ok) {
                              if (reply.doc) setDoc(reply.doc as Doc);
                              showStatus(reply.text ?? 'Detached', 3000);
                              setStackSet(null);
                            } else notify(reply.reason ?? 'Could not detach');
                          })();
                        }}
                      >
                        Detach stack
                      </button>
                    </div>
                  </div>
                )}

                {stackSet && stackSet.length >= 2 && (
                  <div className="tool-group stack-coach stack-set-coach">
                    <span className="tool-label">Digital stack (moves as one)</span>
                    <p className="hint">
                      Green outline on the plan. Heights are above the floor — same idea as legs under
                      a deck.
                    </p>
                    <ul className="stack-hierarchy">
                      {[...stackSet]
                        .sort((a, b) => a.elevation - b.elevation || a.name.localeCompare(b.name))
                        .map((item, index) => (
                          <li
                            key={item.id}
                            className={
                              item.kind === 'focus' || selectedIds.includes(item.id) ? 'is-focus' : ''
                            }
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedIds([item.id]);
                                setSelectionScope(null);
                              }}
                            >
                              <span className="stack-hierarchy-step">{index + 1}</span>
                              <span className="stack-hierarchy-body">
                                <strong>{item.name}</strong>
                                <small>
                                  {item.elevation > 0
                                    ? `${formatLength(item.elevation, unitSystem)} above floor`
                                    : 'On the floor'}
                                  {item.kind === 'focus' ? ' · selected' : ''}
                                </small>
                              </span>
                            </button>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}

                {selection && selectedIds.length === 1 && /shape/i.test(selection.cls) && (
                  <div className="tool-group place-on-group stack-coach">
                    <span className="tool-label">Build upward</span>
                    <p className="hint">
                      Stack the next piece on this one (deck → podium → table → mic); they then
                      move and rise together.
                    </p>
                    <button
                      type="button"
                      className={`btn-outline${placeOnParentId === selection.nodeId ? ' is-on' : ''}`}
                      disabled={!doc.editable}
                      aria-pressed={placeOnParentId === selection.nodeId}
                      onClick={() => {
                        if (placeOnParentId === selection.nodeId) {
                          setPlaceOnParentId(null);
                          setPlaceOnParentName(null);
                          showStatus('Place on cleared', 2000);
                          return;
                        }
                        setPlaceOnParentId(selection.nodeId);
                        setPlaceOnParentName(selection.name ?? itemKind(selection.cls));
                        showStatus(
                          `Place on: ${selection.name ?? 'item'}: insert podium, table, mic…`,
                          4500,
                        );
                      }}
                    >
                      {placeOnParentId === selection.nodeId
                        ? 'Armed: insert the next piece'
                        : 'Place next on this'}
                    </button>
                    {selectedIds.length === 1 && placeOnParentId != null && placeOnParentId !== selection.nodeId && (
                      <button
                        type="button"
                        className="text-action"
                        style={{ marginTop: 8 }}
                        disabled={!doc.editable}
                        onClick={() => {
                          void (async () => {
                            const reply = (await api.attachStack(placeOnParentId, selection.nodeId)) as {
                              ok: boolean;
                              reason?: string;
                              text?: string;
                              doc?: Doc;
                            };
                            if (reply.ok) {
                              if (reply.doc) setDoc(reply.doc as Doc);
                              showStatus(reply.text ?? 'Stacked', 3000);
                              void api.linkedSet([placeOnParentId, selection.nodeId]).then((rows) => {
                                setStackSet(rows.length >= 2 ? rows : null);
                              });
                            } else notify(reply.reason ?? 'Could not stack');
                          })();
                        }}
                      >
                        Attach selection to place-on parent
                      </button>
                    )}
                  </div>
                )}

                {selectedIds.length === 2 && doc.editable && (
                  <div className="tool-group stack-coach">
                    <span className="tool-label">Stack two items</span>
                    <p className="hint">First selected is the base (deck). Second sits on it.</p>
                    <button
                      type="button"
                      className="btn-outline"
                      onClick={() => {
                        void (async () => {
                          const parent = selectedIds[0]!;
                          const child = selectedIds[1]!;
                          const reply = (await api.attachStack(parent, child)) as {
                            ok: boolean;
                            reason?: string;
                            text?: string;
                            doc?: Doc;
                          };
                          if (reply.ok) {
                            if (reply.doc) setDoc(reply.doc as Doc);
                            showStatus(reply.text ?? 'Stacked', 3000);
                            void api.linkedSet([parent, child]).then((rows) => {
                              setStackSet(rows.length >= 2 ? rows : null);
                            });
                          } else notify(reply.reason ?? 'Could not stack');
                        })();
                      }}
                    >
                      Stack 2nd on 1st
                    </button>
                  </div>
                )}

                {selectionScopeMeta && selectedIds.length > 0 && (
                  <div className="layer-selection-scope-block">
                    <div
                      className="layer-selection-scope"
                      style={{ '--layer-scope-tint': selectionScopeMeta.tint } as React.CSSProperties}
                    >
                      <span className="layer-selection-scope-icon" aria-hidden>
                        <IconLayers size={16} />
                      </span>
                      <span className="layer-selection-scope-copy">
                        <small>{selectionScope?.kind === 'group' ? 'Layer group selected' : 'Whole layer selected'}</small>
                        <strong>{selectionScopeMeta.label}</strong>
                        <span>{selectedIds.length.toLocaleString()} objects · {selectionScopeMeta.description}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setInspectorTab('layers')}
                        title="Return to the layer list"
                      >
                        Layers
                      </button>
                    </div>
                    <div className="layer-selection-scope-toolbar" aria-label="Selected layer controls">
                      <button
                        type="button"
                        onClick={() => setSelectedScopeVisible(!selectionScopeMeta.allVisible)}
                      >
                        {selectionScopeMeta.allVisible ? 'Hide scope' : 'Show scope'}
                      </button>
                      <button type="button" onClick={showOnlySelectedScope}>Show only</button>
                      <button type="button" onClick={() => setSelectedIds([])}>Clear</button>
                    </div>
                  </div>
                )}

                {selectedIds.length === 0 ? (
                  <div className="selected-item-empty">
                    <span className="selected-item-empty-icon" aria-hidden>
                      <IconPointer size={18} />
                    </span>
                    <div className="selected-item-empty-copy">
                      <strong>
                        {tool.tool.kind === 'direct-select' ? 'Pick a path' : 'Nothing selected'}
                      </strong>
                      <span>
                        {tool.tool.kind === 'direct-select'
                          ? 'Click a line, room edge, drawn shape, or symbol to reveal its editable anchors.'
                          : doc.editable
                            ? 'Click an item on the plan to edit size, position, color, and repeats here.'
                            : 'This plan is read-only. Select an item to inspect it.'}
                      </span>
                    </div>
                  </div>
                ) : selectedIds.length > 1 ? (
                  <>
                    <div className="selection-multi-banner" role="status">
                      <strong>{selectedIds.length.toLocaleString()} objects</strong>
                      <span>Drag together · Shift-click to add · Align below</span>
                    </div>

                    <div className="selection-action-strip" aria-label="Selection actions">
                      <button
                        type="button"
                        onClick={() => arrangeSelection('align-left')}
                        disabled={!doc.editable}
                        title="Align left"
                        aria-label="Align left"
                      >
                        <IconAlignLeft size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => arrangeSelection('align-center')}
                        disabled={!doc.editable}
                        title="Align center"
                        aria-label="Align center"
                      >
                        <IconAlignCenter size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => arrangeSelection('align-right')}
                        disabled={!doc.editable}
                        title="Align right"
                        aria-label="Align right"
                      >
                        <IconAlignRight size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => arrangeSelection('align-top')}
                        disabled={!doc.editable}
                        title="Align top"
                        aria-label="Align top"
                      >
                        <IconAlignTop size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => arrangeSelection('align-middle')}
                        disabled={!doc.editable}
                        title="Align middle"
                        aria-label="Align middle"
                      >
                        <IconAlignMiddle size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => arrangeSelection('align-bottom')}
                        disabled={!doc.editable}
                        title="Align bottom"
                        aria-label="Align bottom"
                      >
                        <IconAlignBottom size={15} />
                      </button>
                      <span className="selection-action-strip-rule" aria-hidden />
                      <button
                        type="button"
                        onClick={() => arrangeSelection('distribute-horizontal')}
                        disabled={!doc.editable || selectedIds.length < 3}
                        title="Space evenly across"
                        aria-label="Space evenly across"
                      >
                        <IconDistributeHorizontal size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => arrangeSelection('distribute-vertical')}
                        disabled={!doc.editable || selectedIds.length < 3}
                        title="Space evenly down"
                        aria-label="Space evenly down"
                      >
                        <IconDistributeVertical size={15} />
                      </button>
                      <span className="selection-action-strip-rule" aria-hidden />
                      <button
                        type="button"
                        onClick={() => void copyPlanSelection()}
                        title="Copy selection"
                        aria-label="Copy selection"
                      >
                        <IconCopy size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void pastePlanSelection()}
                        disabled={!doc.editable}
                        title="Paste"
                        aria-label="Paste"
                      >
                        <IconPaste size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void groupPlanSelection()}
                        disabled={!doc.editable || selectedIds.length < 2}
                        title={`Group (${shortcut('G')})`}
                        aria-label="Group"
                      >
                        <IconGroup size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void ungroupPlanSelection()}
                        disabled={!doc.editable || !selectedIds.length}
                        title={`Ungroup (${shortcut('G', true)})`}
                        aria-label="Ungroup"
                      >
                        <IconUngroup size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={duplicateSelection}
                        disabled={!doc.editable}
                        title="Duplicate (⌘D)"
                        aria-label="Duplicate"
                      >
                        <IconDuplicate size={15} />
                      </button>
                      <button
                        type="button"
                        className="is-danger"
                        onClick={deleteSelection}
                        disabled={!doc.editable}
                        title="Delete"
                        aria-label="Delete"
                      >
                        <IconTrash size={15} />
                      </button>
                    </div>

                    <div className="tool-group layer-scope-move">
                      <span className="tool-label">Nudge</span>
                      <div className="layer-nudge-control" aria-label="Move selected group">
                        <span />
                        <button type="button" onClick={() => void moveSelection(0, -nudgeStep)} disabled={!doc.editable} aria-label="Move up">↑</button>
                        <span />
                        <button type="button" onClick={() => void moveSelection(-nudgeStep, 0)} disabled={!doc.editable} aria-label="Move left">←</button>
                        <strong>{formatLength(nudgeStep, unitSystem)}</strong>
                        <button type="button" onClick={() => void moveSelection(nudgeStep, 0)} disabled={!doc.editable} aria-label="Move right">→</button>
                        <span />
                        <button type="button" onClick={() => void moveSelection(0, nudgeStep)} disabled={!doc.editable} aria-label="Move down">↓</button>
                        <span />
                      </div>
                      <p className="hint">Arrow keys nudge · Shift fine · Alt 1′</p>
                    </div>
                    {canTransformSelection && (
                      <div className="tool-group">
                        <span className="tool-label">Rotate &amp; mirror</span>
                        <div className="text-action-row selection-rotate-row">
                          <button type="button" className="text-action" onClick={() => rotateSelection(-90)} disabled={!doc.editable}>
                            Turn group −90°
                          </button>
                          <button type="button" className="text-action" onClick={() => rotateSelection(90)} disabled={!doc.editable}>
                            Turn group +90°
                          </button>
                          <button type="button" className="text-action" onClick={() => flipSelection('horizontal')} disabled={!doc.editable}>
                            Flip horizontal
                          </button>
                          <button type="button" className="text-action" onClick={() => flipSelection('vertical')} disabled={!doc.editable}>
                            Flip vertical
                          </button>
                        </div>
                        <SnappySlider
                          label="Turn group by"
                          values={[-180, -90, -45, -30, -15, 15, 30, 45, 90, 180]}
                          defaultValue={15}
                          min={-180}
                          max={180}
                          step={1}
                          suffix="°"
                          compact
                          disabled={!doc.editable}
                          value={Number.isFinite(Number(rotationDraft)) ? Number(rotationDraft) : 15}
                          onChange={(next) => setRotationDraft(String(next))}
                          onChangeEnd={(next) => rotateByDraft(next)}
                        />
                        <p className="hint">
                          Turns the whole bank about its center (positions move). Use this for angled seating wings.
                        </p>
                        <span className="tool-label" style={{ marginTop: 10 }}>
                          Chair facing
                        </span>
                        <p className="hint">
                          Turns each item in place. Good for straightening chairs.
                        </p>
                        <div className="text-action-row selection-rotate-row">
                          <button
                            type="button"
                            className="text-action"
                            disabled={!doc.editable}
                            onClick={() => void orientSelection(0)}
                          >
                            Straighten to 0°
                          </button>
                          <button
                            type="button"
                            className="text-action"
                            disabled={!doc.editable}
                            onClick={() => void rotateEachSelection(-15)}
                          >
                            Each −15°
                          </button>
                          <button
                            type="button"
                            className="text-action"
                            disabled={!doc.editable}
                            onClick={() => void rotateEachSelection(15)}
                          >
                            Each +15°
                          </button>
                        </div>
                        <div className="text-angle-presets transform-angle-presets" style={{ marginTop: 6 }}>
                          {[0, 15, 30, 45, 90, -15, -30, -45, -90].map((deg) => (
                            <button
                              key={deg}
                              type="button"
                              disabled={!doc.editable}
                              aria-label={`Set chair facing to ${deg}°`}
                              title={`Set chair facing to ${deg}°`}
                              onClick={() => void orientSelection(deg)}
                            >
                              {deg}°
                            </button>
                          ))}
                        </div>
                        <SnappySlider
                          label="Rotate each by"
                          values={[-180, -90, -45, -30, -15, 15, 30, 45, 90, 180]}
                          defaultValue={15}
                          min={-180}
                          max={180}
                          step={1}
                          suffix="°"
                          compact
                          disabled={!doc.editable}
                          value={Number.isFinite(Number(facingDraft)) ? Number(facingDraft) : 15}
                          onChange={(next) => setFacingDraft(String(next))}
                          onChangeEnd={(next) => rotateEachByDraft(next)}
                        />
                      </div>
                    )}
                    <div className="tool-group">
                      <span className="tool-label">Distance from wall</span>
                      <div className="field-row">
                        <div className="field">
                          <label htmlFor="wall-setback-multi">Setback</label>
                          <input
                            id="wall-setback-multi"
                            className="num"
                            value={wallSetbackDraft}
                            disabled={!doc.editable}
                            onChange={(e) => setWallSetbackDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void applyWallSetback();
                            }}
                          />
                        </div>
                        <div className="field" style={{ justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn-outline"
                            disabled={!doc.editable}
                            onClick={() => void applyWallSetback()}
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                      <div className="seg" role="group" aria-label="Setback mode" style={{ marginTop: 6 }}>
                        <button
                          type="button"
                          className={wallSetbackMode === 'each' ? 'is-on' : ''}
                          aria-pressed={wallSetbackMode === 'each'}
                          onClick={() => setWallSetbackMode('each')}
                        >
                          Each
                        </button>
                        <button
                          type="button"
                          className={wallSetbackMode === 'group' ? 'is-on' : ''}
                          aria-pressed={wallSetbackMode === 'group'}
                          onClick={() => setWallSetbackMode('group')}
                        >
                          As group
                        </button>
                      </div>
                    </div>
                    {!selectionIsMarkup && (
                    <div className="tool-group repeat-group">
                      <span className="tool-label">Array</span>
                      <p className="hint selection-repeat-hint">
                        Array works on one object. Keep the first selected item, then set columns and rows.
                      </p>
                      <button
                        type="button"
                        className="text-action selection-keep-first"
                        disabled={!doc.editable}
                        onClick={() => {
                          const first = selectedIds[0];
                          if (first == null) return;
                          setSelectedIds([first]);
                          setSelectionScope(null);
                          showStatus('One item kept: set Array columns and rows');
                        }}
                      >
                        Keep first · enable Array
                      </button>
                    </div>
                    )}
                    <div className="tool-group">
                      <span className="tool-label">Order</span>
                      <div className="text-action-row">
                        <button type="button" className="text-action" onClick={() => void reorderSelection('bring-to-front')} disabled={!doc.editable}>
                          Bring to front
                        </button>
                        <button type="button" className="text-action" onClick={() => void reorderSelection('send-to-back')} disabled={!doc.editable}>
                          Send to back
                        </button>
                      </div>
                    </div>
                    <div className="tool-group">
                      <span className="tool-label">Line color</span>
                      <div className="colour-row">
                        <input
                          type="color"
                          value={/^#[0-9a-f]{6}$/i.test(colorDraft) ? colorDraft : '#000000'}
                          onChange={(event) => {
                            const hex = event.target.value;
                            setColorDraft(hex);
                            void applyColor(hex);
                          }}
                          aria-label="Line color"
                          disabled={!doc.editable}
                        />
                        <input
                          value={colorDraft}
                          onChange={(event) => setColorDraft(event.target.value)}
                          onBlur={() => void applyColor()}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') void applyColor();
                          }}
                          aria-label="Hex line color"
                          disabled={!doc.editable}
                        />
                        <button onClick={() => void applyColor()} disabled={!doc.editable}>
                          Apply
                        </button>
                      </div>
                    </div>
                    <button type="button" className="link-btn selection-clear-link" onClick={() => setSelectedIds([])}>
                      Clear selection
                    </button>
                  </>
                ) : selection ? (
                  <>
                    {/* The Transform grid below already shows size, centre and
                        angle as editable fields; this read-only list is only
                        for items that can't be transformed. */}
                    {!(canResizeSelection || canPositionSelection) && (
                    <dl className="facts selected-item-facts">
                      {/* A label's name is its text and its angle is Text
                          rotation below; repeating them read as two places
                          to edit the same thing, one of which could not. */}
                      {selection.cls !== 'RVLabel' && (
                        <div>
                          <dt>Name</dt>
                          <dd>{selection.name ?? itemKind(selection.cls)}</dd>
                        </div>
                      )}
                      <div>
                        <dt>Type</dt>
                        <dd>{itemKind(selection.cls)}</dd>
                      </div>
                      <div>
                        <dt>Size</dt>
                        <dd className="num">
                          {formatLength(selection.widthUnits, unitSystem)} ×{' '}
                          {formatLength(selection.heightUnits, unitSystem)}
                        </dd>
                      </div>
                      <div>
                        <dt>Center</dt>
                        <dd className="num">
                          {formatLength(selection.x, unitSystem)}, {formatLength(selection.y, unitSystem)}
                        </dd>
                      </div>
                      {selection.angleDegrees != null && selection.cls !== 'RVLabel' && (
                        <div>
                          <dt>Rotation</dt>
                          <dd className="num">{selection.angleDegrees}°</dd>
                        </div>
                      )}
                    </dl>
                    )}

                    {tool.tool.kind === 'direct-select' && (
                      <div className="tool-group point-editor-group">
                        <PointEditor
                          paths={selection.pointPaths}
                          units={unitSystem}
                          editable={doc.editable}
                          onMovePoint={moveSelectionPoint}
                          onSetPathKind={setSelectionPathKind}
                          onError={notify}
                        />
                      </div>
                    )}

                    {selection.dimension && (
                      <div className="tool-group">
                        <span className="tool-label">Dimension</span>
                        <div className="field-row">
                          <div className="field">
                            <label htmlFor="dim-length">Length</label>
                            <input
                              id="dim-length"
                              value={dimLengthDraft}
                              disabled={!doc.editable}
                              onChange={(e) => setDimLengthDraft(e.target.value)}
                            />
                          </div>
                          <div className="field">
                            <label htmlFor="dim-angle">Angle °</label>
                            <input
                              id="dim-angle"
                              value={dimAngleDraft}
                              disabled={!doc.editable}
                              onChange={(e) => setDimAngleDraft(e.target.value)}
                            />
                          </div>
                        </div>
                        <div className="actions-row">
                          <button
                            type="button"
                            disabled={!doc.editable}
                            onClick={async () => {
                              const length = parseLength(dimLengthDraft, unitSystem);
                              const angle = Number(dimAngleDraft);
                              if (!(length && length > 0) || !Number.isFinite(angle)) {
                                notify('Enter a length and angle');
                                return;
                              }
                              applied(
                                (await api.setDimensionProps(selection.nodeId, length, angle)) as {
                                  ok: boolean;
                                  reason?: string;
                                  doc?: Doc;
                                },
                              );
                            }}
                          >
                            Apply length / angle
                          </button>
                        </div>
                        <div className="field">
                          <label htmlFor="dim-scale">Scale drawing to dimension</label>
                          <input
                            id="dim-scale"
                            value={dimScaleDraft}
                            disabled={!doc.editable}
                            onChange={(e) => setDimScaleDraft(e.target.value)}
                            placeholder="Known real length"
                          />
                        </div>
                        <div className="actions-row">
                          <button
                            type="button"
                            disabled={!doc.editable}
                            title="Uniformly scale the whole plan so this dimension matches the known length"
                            onClick={async () => {
                              const known = parseLength(dimScaleDraft, unitSystem);
                              if (!(known && known > 0)) {
                                notify('Enter the known real length');
                                return;
                              }
                              applied(
                                (await api.scaleToDimension(selection.nodeId, known)) as {
                                  ok: boolean;
                                  reason?: string;
                                  doc?: Doc;
                                },
                              );
                            }}
                          >
                            Scale drawing to dimension
                          </button>
                        </div>
                      </div>
                    )}

                    {selection.canRelabel && (
                      <div className="field">
                        <label htmlFor="label-text">
                          {selection.cls === 'RVLabel' ? 'Text' : 'Name'}
                        </label>
                        {selection.cls === 'RVLabel' ? (
                          <textarea
                            id="label-text"
                            rows={3}
                            value={labelDraft}
                            onChange={(e) => setLabelDraft(e.target.value)}
                            onBlur={async () => {
                              if (
                                !selection ||
                                selectedId == null ||
                                selection.nodeId !== selectedId ||
                                labelDraft === (selection.text ?? '')
                              ) {
                                return;
                              }
                              applied(
                                (await api.relabel(selection.nodeId, labelDraft)) as {
                                  ok: boolean;
                                  reason?: string;
                                  doc?: Doc;
                                },
                              );
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                e.preventDefault();
                                (e.target as HTMLTextAreaElement).blur();
                              }
                            }}
                            disabled={!doc.editable}
                          />
                        ) : (
                          <input
                            id="label-text"
                            type="text"
                            value={labelDraft}
                            onChange={(e) => setLabelDraft(e.target.value)}
                            onBlur={async () => {
                              if (
                                !selection ||
                                selectedId == null ||
                                selection.nodeId !== selectedId ||
                                labelDraft.trim() === (selection.name ?? '').trim()
                              ) {
                                return;
                              }
                              applied(
                                (await api.relabel(selection.nodeId, labelDraft)) as {
                                  ok: boolean;
                                  reason?: string;
                                  doc?: Doc;
                                },
                              );
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                (e.target as HTMLInputElement).blur();
                              }
                            }}
                            disabled={!doc.editable}
                          />
                        )}
                        <span className="field-help">
                          {selection.cls === 'RVLabel'
                            ? `Press ${api.platform === 'darwin' ? '⌘' : 'Ctrl'}+Enter to apply.`
                            : 'Shown on the plan and in the pull sheet.'}
                        </span>
                      </div>
                    )}

                    {selection.cls === 'RVLabel' && selection.textStyle && (
                      <div className="tool-group text-format-inspector">
                        <span className="tool-label">Text formatting</span>
                        <div className="text-format-heading">
                          {textEditingId === selection.nodeId ? (
                            <button className="primary" onClick={() => void commitTextEditing(true)}>Done editing</button>
                          ) : (
                            <button onClick={() => startTextEditing(selection.nodeId)}>Edit on canvas</button>
                          )}
                        </div>
                        <div className="field-row">
                          <div className="field">
                            <label htmlFor="text-font-family">Font</label>
                            <input
                              id="text-font-family"
                              list="text-font-family-options"
                              value={textStyleDraft.family}
                              disabled={!doc.editable}
                              onChange={(event) => setTextStyleDraft((current) => ({ ...current, family: event.target.value }))}
                              onBlur={(event) => void applyTextStyle({ family: event.target.value })}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
                              }}
                            />
                            <datalist id="text-font-family-options">
                              {['Arial', 'Helvetica', 'Times New Roman', 'Georgia', 'Courier New', 'Verdana', 'Tahoma'].map((family) => (
                                  <option key={family} value={family}>{family}</option>
                              ))}
                            </datalist>
                          </div>
                          <div className="field text-format-size-field">
                            <label htmlFor="text-font-size">Size</label>
                            <div className="text-format-number">
                              <input
                                id="text-font-size"
                                className="num"
                                type="number"
                                min={4}
                                max={144}
                                step={1}
                                value={textSizeDraft}
                                disabled={!doc.editable}
                                onChange={(event) => setTextSizeDraft(event.target.value)}
                                onBlur={() => {
                                  const size = Number(textSizeDraft);
                                  if (size >= 4 && size <= 144) void applyTextStyle({ size });
                                  else notify('Text size must be between 4 and 144 points');
                                }}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
                                }}
                              />
                              <span>pt</span>
                            </div>
                          </div>
                        </div>
                        <div className="text-format-toggle-grid" role="group" aria-label="Text styles">
                          <button className={textStyleDraft.bold ? 'is-on' : ''} onClick={() => void applyTextStyle({ bold: !textStyleDraft.bold })} aria-pressed={textStyleDraft.bold}><b>B</b><span>Bold</span></button>
                          <button className={textStyleDraft.italic ? 'is-on' : ''} onClick={() => void applyTextStyle({ italic: !textStyleDraft.italic })} aria-pressed={textStyleDraft.italic}><i>I</i><span>Italic</span></button>
                          <button className={textStyleDraft.underline ? 'is-on' : ''} onClick={() => void applyTextStyle({ underline: !textStyleDraft.underline })} aria-pressed={textStyleDraft.underline}><u>U</u><span>Underline</span></button>
                          <button className={textStyleDraft.strikeOut ? 'is-on' : ''} onClick={() => void applyTextStyle({ strikeOut: !textStyleDraft.strikeOut })} aria-pressed={textStyleDraft.strikeOut}><s>S</s><span>Strike</span></button>
                        </div>
                        <div className="field">
                          <label htmlFor="text-rotation">Text rotation</label>
                          <div className="rotation-row">
                            <input
                              id="text-rotation"
                              className="num"
                              type="number"
                              min={-3600}
                              max={3600}
                              step={5}
                              value={textRotationDraft}
                              disabled={!doc.editable}
                              onChange={(event) => setTextRotationDraft(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') event.currentTarget.blur();
                              }}
                              // Applies on Enter or on leaving the field, like
                              // every other number in this panel; the Apply
                              // button it used to need was the odd one out.
                              onBlur={() => {
                                const angleDegrees = Number(textRotationDraft);
                                if (
                                  Number.isFinite(angleDegrees) &&
                                  angleDegrees !== (selection?.textStyle?.angleDegrees ?? 0)
                                ) {
                                  void applyTextStyle({ angleDegrees });
                                }
                              }}
                            />
                            <span>°</span>
                          </div>
                          <div className="text-angle-presets">
                            {[0, -45, 45, 90].map((angleDegrees) => (
                              <button
                                key={angleDegrees}
                                disabled={!doc.editable}
                                onClick={() => {
                                  setTextRotationDraft(String(angleDegrees));
                                  void applyTextStyle({ angleDegrees });
                                }}
                              >{angleDegrees}°</button>
                            ))}
                          </div>
                        </div>
                        <p className="hint">Double-click any label to edit it in place. Use {api.platform === 'darwin' ? '⌘' : 'Ctrl'}+Enter to apply or Esc to cancel.</p>
                      </div>
                    )}

                    {(canResizeSelection || canPositionSelection || canTransformSelection || elevationKey) && (
                      <div className="tool-group transform-panel">
                        <span className="tool-label">Position &amp; size</span>
                        <p className="hint transform-hint">
                          X and Y place its center; W and D are its footprint; Z lifts it off the floor.
                        </p>

                        {(canResizeSelection || canPositionSelection) && (
                          <div className="field">
                            <label htmlFor="drawing-units">Units</label>
                            <Select
                              id="drawing-units"
                              value={unitSystem}
                              onChange={(e) => setDrawingUnits(e.target.value === 'metric' ? 'metric' : 'imperial')}
                              title="How lengths are shown and how bare numbers are read."
                            >
                              <option value="imperial">Feet &amp; inches</option>
                              <option value="metric">Meters &amp; centimeters</option>
                            </Select>
                          </div>
                        )}

                        {canPositionSelection && (
                          <div className="field transform-row">
                            <div className="transform-labels" aria-hidden="true">
                              <ScrubLabel
                                disabled={!doc.editable}
                                pixelsPerUnit={2}
                                onDelta={(d) => {
                                  beginTransformScrub();
                                  const delta = d * UNITS_PER_INCH;
                                  setPositionDraft((c) => {
                                    const base = parseLength(c.x, unitSystem);
                                    if (base == null || !Number.isFinite(base)) return c;
                                    const next = {
                                      ...c,
                                      x: formatLength(Math.max(UNITS_PER_INCH / 4, base + delta), unitSystem),
                                    };
                                    positionDraftRef.current = next;
                                    return next;
                                  });
                                  scrubMovePending.current.dx += delta;
                                  queueScrubCommit(flushScrubMove);
                                }}
                                onScrubEnd={() => endTransformScrub(() => void flushScrubMove())}
                              >
                                X
                              </ScrubLabel>
                              <ScrubLabel
                                disabled={!doc.editable}
                                pixelsPerUnit={2}
                                onDelta={(d) => {
                                  beginTransformScrub();
                                  const delta = d * UNITS_PER_INCH;
                                  setPositionDraft((c) => {
                                    const base = parseLength(c.y, unitSystem);
                                    if (base == null || !Number.isFinite(base)) return c;
                                    const next = {
                                      ...c,
                                      y: formatLength(Math.max(UNITS_PER_INCH / 4, base + delta), unitSystem),
                                    };
                                    positionDraftRef.current = next;
                                    return next;
                                  });
                                  scrubMovePending.current.dy += delta;
                                  queueScrubCommit(flushScrubMove);
                                }}
                                onScrubEnd={() => endTransformScrub(() => void flushScrubMove())}
                              >
                                Y
                              </ScrubLabel>
                            </div>
                            <div className="size-row">
                              <input
                                id="pos-x"
                                className="num"
                                value={positionDraft.x}
                                onChange={(event) =>
                                  setPositionDraft((current) => ({ ...current, x: event.target.value }))
                                }
                                disabled={!doc.editable}
                                onBlur={() => void commitSelectionPosition()}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void commitSelectionPosition();
                                }}
                                aria-label="Center X"
                                placeholder="X"
                              />
                              <input
                                className="num"
                                value={positionDraft.y}
                                onChange={(event) =>
                                  setPositionDraft((current) => ({ ...current, y: event.target.value }))
                                }
                                disabled={!doc.editable}
                                onBlur={() => void commitSelectionPosition()}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void commitSelectionPosition();
                                }}
                                aria-label="Center Y"
                                placeholder="Y"
                              />
                            </div>
                          </div>
                        )}

                        {canResizeSelection && (
                          <div className="field transform-row">
                            <div className="transform-labels">
                              <ScrubLabel
                                disabled={!doc.editable}
                                pixelsPerUnit={2}
                                onDelta={(d) => {
                                  beginTransformScrub();
                                  const delta = d * UNITS_PER_INCH;
                                  setSizeDraft((c) => {
                                    const base = parseLength(c.width, unitSystem);
                                    if (base == null || !Number.isFinite(base)) return c;
                                    const next = {
                                      ...c,
                                      width: formatLength(Math.max(UNITS_PER_INCH / 4, base + delta), unitSystem),
                                    };
                                    sizeDraftRef.current = next;
                                    return next;
                                  });
                                }}
                                onScrubEnd={() => endTransformScrub(() => void commitSelectionSize())}
                              >
                                W
                              </ScrubLabel>
                              <ScrubLabel
                                disabled={!doc.editable}
                                pixelsPerUnit={2}
                                onDelta={(d) => {
                                  beginTransformScrub();
                                  const delta = d * UNITS_PER_INCH;
                                  setSizeDraft((c) => {
                                    const base = parseLength(c.height, unitSystem);
                                    if (base == null || !Number.isFinite(base)) return c;
                                    const next = {
                                      ...c,
                                      height: formatLength(Math.max(UNITS_PER_INCH / 4, base + delta), unitSystem),
                                    };
                                    sizeDraftRef.current = next;
                                    return next;
                                  });
                                }}
                                onScrubEnd={() => endTransformScrub(() => void commitSelectionSize())}
                              >
                                D
                              </ScrubLabel>
                              <button
                                type="button"
                                className={`transform-lock${sizeAspectLocked ? ' is-on' : ''}`}
                                disabled={!doc.editable}
                                aria-pressed={sizeAspectLocked}
                                title={
                                  sizeAspectLocked
                                    ? 'Proportions locked: unlock to stretch freely'
                                    : 'Lock proportions (keep aspect ratio)'
                                }
                                onClick={() => setSizeAspectLocked((on) => !on)}
                              >
                                {sizeAspectLocked ? 'Locked' : 'Free'}
                              </button>
                            </div>
                            <div className="size-row">
                              <input
                                id="size-w"
                                className="num"
                                value={sizeDraft.width}
                                onChange={(event) =>
                                  setSizeDraft((current) => ({ ...current, width: event.target.value }))
                                }
                                disabled={!doc.editable}
                                onBlur={() => void commitSelectionSize()}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void commitSelectionSize();
                                }}
                                aria-label="Width"
                                placeholder={unitSystem === 'metric' ? '120cm' : "4'"}
                              />
                              <input
                                className="num"
                                value={sizeDraft.height}
                                onChange={(event) =>
                                  setSizeDraft((current) => ({ ...current, height: event.target.value }))
                                }
                                disabled={!doc.editable}
                                onBlur={() => void commitSelectionSize()}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void commitSelectionSize();
                                }}
                                aria-label="Depth"
                                placeholder={unitSystem === 'metric' ? '80cm' : "3'"}
                              />
                            </div>
                          </div>
                        )}

                        {elevationKey && selection && /shape/i.test(selection.cls) && (
                          <div className="field transform-row">
                            <div className="transform-labels">
                              <ScrubLabel
                                disabled={!doc.editable}
                                pixelsPerUnit={2}
                                onDelta={(d) => {
                                  beginTransformScrub();
                                  setElevationDraft((prev) => {
                                    const base = parseLength(prev || "0'", unitSystem);
                                    if (base == null || !Number.isFinite(base)) return prev;
                                    const next = formatLength(
                                      Math.max(0, base + d * UNITS_PER_INCH),
                                      unitSystem,
                                    );
                                    elevationDraftRef.current = next;
                                    return next;
                                  });
                                  queueScrubCommit(() => void commitElevation());
                                }}
                                onScrubEnd={() => endTransformScrub(() => void commitElevation())}
                              >
                                Z height
                              </ScrubLabel>
                            </div>
                            <div className="size-row">
                              <input
                                id="elev-height"
                                className="num"
                                value={elevationDraft}
                                onChange={(event) => setElevationDraft(event.target.value)}
                                disabled={!doc.editable}
                                placeholder={unitSystem === 'metric' ? '1.2m' : "3'"}
                                title="Hang height above the floor"
                                onBlur={() => void commitElevation()}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void commitElevation();
                                }}
                              />
                            </div>
                            <p className="hint" style={{ marginTop: 4 }}>
                              Above floor — truss, screens, flown gear
                            </p>
                            {/truss/i.test(selection.name ?? '') && (
                              <div className="text-action-row" style={{ marginTop: 6 }}>
                                {[12, 16, 20].map((ft) => (
                                  <button
                                    key={ft}
                                    type="button"
                                    className="text-action"
                                    disabled={!doc.editable}
                                    onClick={() => {
                                      const next = formatLength(ft * UNITS_PER_FOOT, unitSystem);
                                      setElevationDraft(next);
                                      elevationDraftRef.current = next;
                                      void commitElevation();
                                    }}
                                  >
                                    {ft}′
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                      </div>
                    )}

                    {!selectionIsMarkup && (
                    <div className="tool-group repeat-group">
                      <span className="tool-label">Repeat in rows</span>
                      <p className="hint">
                        Copy this item into rows and columns (up to 200).
                      </p>
                      <div className="field-row">
                        <div className="field">
                          <label htmlFor="array-cols">Columns</label>
                          <input
                            id="array-cols"
                            className="num"
                            value={arrayColsDraft}
                            disabled={!doc.editable || selectedIds.length !== 1}
                            onChange={(e) => setArrayColsDraft(e.target.value)}
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="array-rows">Rows</label>
                          <input
                            id="array-rows"
                            className="num"
                            value={arrayRowsDraft}
                            disabled={!doc.editable || selectedIds.length !== 1}
                            onChange={(e) => setArrayRowsDraft(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="field-row">
                        <div className="field">
                          <label htmlFor="array-gap-x">Gap X</label>
                          <input
                            id="array-gap-x"
                            className="num"
                            value={arrayGapXDraft}
                            placeholder={selection ? formatLength(selection.widthUnits, unitSystem) : 'auto'}
                            disabled={!doc.editable || selectedIds.length !== 1}
                            onChange={(e) => setArrayGapXDraft(e.target.value)}
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="array-gap-y">Gap Y</label>
                          <input
                            id="array-gap-y"
                            className="num"
                            value={arrayGapYDraft}
                            placeholder={selection ? formatLength(selection.heightUnits, unitSystem) : 'auto'}
                            disabled={!doc.editable || selectedIds.length !== 1}
                            onChange={(e) => setArrayGapYDraft(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="repeat-row">
                        <div className="seg repeat-dirs" role="group" aria-label="1-row direction">
                          {(
                            [
                              ['left', '←'],
                              ['up', '↑'],
                              ['down', '↓'],
                              ['right', '→'],
                            ] as const
                          ).map(([dir, glyph]) => (
                            <button
                              key={dir}
                              type="button"
                              className={arrayDirection === dir ? 'is-on' : ''}
                              aria-pressed={arrayDirection === dir}
                              aria-label={dir}
                              disabled={!doc.editable || selectedIds.length !== 1}
                              onClick={() => setArrayDirection(dir)}
                            >
                              {glyph}
                            </button>
                          ))}
                        </div>
                        <button
                          className="btn-solid repeat-go"
                          onClick={() => void arraySelectionGrid()}
                          disabled={!doc.editable || selectedIds.length !== 1}
                          title="Duplicate on a grid: blank gaps use the item size"
                        >
                          {arrayColsDraft || '…'}×{arrayRowsDraft || '…'}
                        </button>
                      </div>
                    </div>
                    )}

                    {!selectionIsMarkup && (
                    <div className="tool-group">
                      <span className="tool-label">Keep off the wall</span>
                      <div className="field-row">
                        <div className="field">
                          <label htmlFor="wall-setback">Setback</label>
                          <input
                            id="wall-setback"
                            className="num"
                            value={wallSetbackDraft}
                            disabled={!doc.editable}
                            onChange={(e) => setWallSetbackDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void applyWallSetback();
                            }}
                            placeholder={unitSystem === 'metric' ? '0.6m' : "2'"}
                          />
                        </div>
                        <div className="field" style={{ justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn-outline"
                            disabled={!doc.editable || !selectedIds.length}
                            onClick={() => void applyWallSetback()}
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                      <div className="seg" role="group" aria-label="Setback mode" style={{ marginTop: 6 }}>
                        <button
                          type="button"
                          className={wallSetbackMode === 'each' ? 'is-on' : ''}
                          aria-pressed={wallSetbackMode === 'each'}
                          disabled={!doc.editable}
                          onClick={() => setWallSetbackMode('each')}
                        >
                          Each
                        </button>
                        <button
                          type="button"
                          className={wallSetbackMode === 'group' ? 'is-on' : ''}
                          aria-pressed={wallSetbackMode === 'group'}
                          disabled={!doc.editable}
                          onClick={() => setWallSetbackMode('group')}
                        >
                          As group
                        </button>
                      </div>
                      <label className="setting-check" style={{ marginTop: 8 }}>
                        <input
                          type="checkbox"
                          checked={wallSetbackFace}
                          disabled={!doc.editable || selectedIds.length !== 1}
                          onChange={(e) => setWallSetbackFace(e.target.checked)}
                        />
                        <span>Face wall (single item)</span>
                      </label>
                      <p className="hint">Moves it this far in from the nearest wall.</p>
                    </div>
                    )}

                    <p className="hint">Drag to move · arrows nudge (Shift fine, Alt 1′) · turn, flip, color and duplicate are in the bar above the plan.</p>
                  </>
                ) : null}
                </InspectorSection>
              </div>

              {selectedIds.length === 0 && (
              <div className="section">
                <div className="section-title">
                  <span>{doc.scene.title ?? 'Plan'}</span>
                </div>
                <dl className="facts">
                  <div>
                    <dt>Room</dt>
                    <dd className="num">
                      {extent
                        ? `${formatLength(extent.maxX - extent.minX, unitSystem)} × ${formatLength(extent.maxY - extent.minY, unitSystem)}`
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>Objects</dt>
                    <dd className="num">{doc.scene.primitives.length.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt>File</dt>
                    <dd className="num">{formatBytes(doc.byteLength)}</dd>
                  </div>
                </dl>

                {(doc.repaired || doc.warnings > 0 || !doc.editable) && (
                  <div className="notice" style={{ marginTop: 12 }}>
                    <IconWarning size={14} />
                    <div>
                      {doc.repaired && <p>Recovered from a damaged file. Some geometry may be missing.</p>}
                      {doc.warnings > 0 && (
                        <p>
                          {doc.warnings} object{doc.warnings === 1 ? '' : 's'} could not be decoded.
                        </p>
                      )}
                      {!doc.editable && <p>Read-only: this file does not reproduce byte for byte.</p>}
                    </div>
                  </div>
                )}
              </div>
              )}
                </>
              , paneSlots.properties)}

              {paneSlots.room && paneShown('room') && createPortal(
                <div className="section room-inspect-gate">
                  <div className="section-title">
                    <span>Room</span>
                  </div>
                  <p className="room-inspect-gate-lead">
                    {roomSizeText
                      ? `Current room · ${roomSizeText}`
                      : 'Room size appears after the outline is finished.'}
                  </p>
                  <p className="room-inspect-gate-copy">
                    Open room layout to resize or reshape. Edit walls works right on the plan.
                  </p>
                  <div className="show-setup-actions room-inspect-gate-actions">
                    <button
                      type="button"
                      className="btn-solid"
                      disabled={!doc.editable || !doc.hasRoom}
                      onClick={() => openRoomEditWorkspace('room')}
                    >
                      Open room layout
                    </button>
                    <button
                      type="button"
                      className="btn-outline"
                      disabled={!doc.editable || !doc.hasRoom}
                      onClick={() => openRoomEditWorkspace('walls')}
                    >
                      Edit walls
                    </button>
                    <button
                      type="button"
                      className="btn-outline"
                      disabled={!doc.editable}
                      onClick={() => {
                        setShellMode('setup');
                        const { refusal } = dispatchTool({ type: 'toggle', choice: roomOutlineChoice });
                        if (refusal) notify(refusal);
                        else setSelectedIds([]);
                      }}
                    >
                      {isPressed(tool, roomOutlineChoice) ? 'Cancel outline' : 'Draw room outline'}
                    </button>
                  </div>
                </div>
              , paneSlots.room)}

              {paneSlots.layers && paneShown('layers') && createPortal(
                <>
              <div className="section layer-manager">
                {/* Two stat tiles used to sit under this heading, in a 60px
                    banner. The first ("5/5 Visible layers") repeated the
                    summary already on this heading's right edge, verbatim; the
                    second ("0 of 0 objects shown") restated a number the group
                    rows below already carry per group. Both are gone; the
                    heading was always saying it. */}
                <div className="section-title">
                  <span>Drawing layers</span>
                  <span className="layer-summary">{visible.size}/{LAYERS.length} visible</span>
                </div>
                <div className="layer-bulk-actions" aria-label="Layer visibility controls">
                  <button type="button" onClick={() => setAllLayersVisible(true)} disabled={!doc}>
                    <IconLayers size={14} />
                    Show all
                  </button>
                  <button type="button" onClick={() => setAllLayersVisible(false)} disabled={!doc || visible.size === 0}>
                    Hide all
                  </button>
                </div>
                <div className="search layer-search">
                  <IconSearch size={13} />
                  <input
                    aria-label="Search layers"
                    placeholder="Find a layer or item…"
                    value={layerQuery}
                    onChange={(event) => setLayerQuery(event.target.value)}
                  />
                </div>
                <div className="layer-groups">
                  {organizedLayers.map((group) => {
                    const groupLayers = LAYERS.filter((layer) => layer.group === group.id);
                    const visibleInGroup = groupLayers.filter((layer) => visible.has(layer.id)).length;
                    const allGroupVisible = visibleInGroup === groupLayers.length;
                    const groupObjectCount = groupLayers.reduce(
                      (total, layer) => total + (layerCounts.get(layer.id) ?? 0),
                      0,
                    );
                    const emptyLayerCount = group.layers.filter(
                      (layer) => (layerCounts.get(layer.id) ?? 0) === 0,
                    ).length;
                    const groupOpen = !!layerQuery.trim() || openLayerGroups.has(group.id);
                    const groupPanelId = `layer-group-${group.id}`;
                    return (
                      <section className={`layer-group${groupOpen ? ' is-open' : ''}`} key={group.id}>
                        <header className="layer-group-heading">
                          <button
                            type="button"
                            className="layer-group-disclosure"
                            aria-expanded={groupOpen}
                            aria-controls={groupPanelId}
                            onClick={() => toggleLayerGroupOpen(group.id)}
                          >
                            <span className="layer-group-chevron" aria-hidden>›</span>
                            <span className="layer-group-copy">
                              <strong>{group.label}</strong>
                              <small>{group.description}</small>
                            </span>
                            <span className="layer-group-count num">
                              {groupLayers.length} layer{groupLayers.length === 1 ? '' : 's'}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="layer-group-select"
                            onClick={() => selectLayerGroup(group.id)}
                            disabled={!doc || groupObjectCount === 0}
                            title={`Select all ${groupObjectCount.toLocaleString()} objects in ${group.label}`}
                          >
                            Select
                            <span className="num">{groupObjectCount.toLocaleString()}</span>
                          </button>
                          <button
                            type="button"
                            className="layer-group-visibility"
                            onClick={() => setLayerGroupVisible(group.id, !allGroupVisible)}
                            title={`${allGroupVisible ? 'Hide' : 'Show'} every layer in ${group.label}`}
                          >
                            {allGroupVisible ? 'Hide' : 'Show'}
                            <span className="num">{visibleInGroup}/{groupLayers.length}</span>
                          </button>
                        </header>
                        <div className="layer-group-panel" id={groupPanelId} hidden={!groupOpen}>
                          <ul className="layers">
                            {group.layers.map((layer) => {
                              const count = layerCounts.get(layer.id) ?? 0;
                              const isVisible = visible.has(layer.id);
                              const query = layerQuery.trim().toLowerCase();
                              // Empty layers took most of the list as dimmed rows. They stay
                              // reachable through the "Show empty layers" toggle below.
                              if (count === 0 && !showEmptyLayers && !query) return null;
                              const items = layerItems.get(layer.id) ?? [];
                              const matchingItems = query
                                ? items.filter((item) => item.searchText.includes(query))
                                : items;
                              const hasItemSearchMatch = !!query && matchingItems.length > 0;
                              const displayedItems = hasItemSearchMatch ? matchingItems : items;
                              const itemsOpen = openItemLayers.has(layer.id) || hasItemSearchMatch;
                              const itemLimit = layerItemLimits[layer.id] ?? 50;
                              const shownItems = displayedItems.slice(0, itemLimit);
                              const itemPanelId = `layer-items-${layer.id}`;
                              return (
                                <li
                                  key={layer.id}
                                  className={`${isVisible ? 'is-visible' : 'is-hidden'}${count === 0 ? ' is-empty' : ''}${itemsOpen ? ' has-items-open' : ''}`}
                                  onContextMenu={(event) => {
                                    if (!doc) return;
                                    // The item rows inside an open layer have their own menu.
                                    if ((event.target as HTMLElement).closest('.layer-item-panel')) return;
                                    event.preventDefault();
                                    setContextMenu({ kind: 'layer', at: { x: event.clientX, y: event.clientY }, layerId: layer.id });
                                  }}
                                >
                                  <div className="layer-row-main">
                                    <button
                                      type="button"
                                      className={`layer-tree-toggle${itemsOpen ? ' is-open' : ''}`}
                                      onClick={() => toggleLayerItemsOpen(layer.id)}
                                      disabled={!doc || items.length === 0}
                                      aria-expanded={itemsOpen}
                                      aria-controls={itemPanelId}
                                      aria-label={`${itemsOpen ? 'Collapse' : 'Expand'} ${layer.label} items`}
                                      title={items.length ? `${items.length.toLocaleString()} items` : 'No items'}
                                    >
                                      <IconChevronDown size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      className="layer-eye"
                                      onClick={() => toggleLayer(layer.id)}
                                      aria-pressed={isVisible}
                                      title={`${isVisible ? 'Hide' : 'Show'} ${layer.label}`}
                                      aria-label={`${isVisible ? 'Hide' : 'Show'} ${layer.label}`}
                                    >
                                      <span className="layer-check" aria-hidden>
                                        {isVisible && <IconEye size={14} />}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      className="layer-select-surface"
                                      onClick={() => selectLayer(layer.id)}
                                      disabled={!doc || count === 0}
                                      title={`Select all ${count.toLocaleString()} objects on ${layer.label}`}
                                    >
                                      <span className="layer-thumbnail" style={{ color: layer.tint }} aria-hidden>
                                        {layer.id === 'measurements' ? (
                                          <IconDimension size={15} />
                                        ) : layer.id === 'annotation' ? (
                                          <IconText size={15} />
                                        ) : layer.id === 'architecture' ? (
                                          <IconDrawPolygon size={15} />
                                        ) : layer.id === 'staging' ? (
                                          <IconDrawRect size={15} />
                                        ) : layer.id === 'seating' ? (
                                          <IconChair size={15} />
                                        ) : (
                                          <IconLayers size={15} />
                                        )}
                                      </span>
                                      <span className="layer-copy">
                                        <strong>{layer.label}</strong>
                                        <small>{layer.description}</small>
                                      </span>
                                      <span className="layer-object-count num" title={`${count} objects`}>{count}</span>
                                    </button>
                                    <button
                                      type="button"
                                      className={`layer-lock${lockedLayers.has(layer.id) ? ' is-on' : ''}`}
                                      onClick={() => toggleLayerLock(layer.id)}
                                      disabled={!doc}
                                      aria-pressed={lockedLayers.has(layer.id)}
                                      title={
                                        lockedLayers.has(layer.id)
                                          ? `Unlock ${layer.label} — it can be selected and moved again`
                                          : `Lock ${layer.label} — still drawn and still snapped to, but not selectable`
                                      }
                                      aria-label={`${lockedLayers.has(layer.id) ? 'Unlock' : 'Lock'} ${layer.label}`}
                                    >
                                      <IconLock size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      className={`layer-print${unprintedLayers.has(layer.id) ? '' : ' is-on'}`}
                                      onClick={() => toggleLayerPrinted(layer.id)}
                                      disabled={!doc}
                                      aria-pressed={!unprintedLayers.has(layer.id)}
                                      title={
                                        unprintedLayers.has(layer.id)
                                          ? `${layer.label} is left off printed sheets and exports`
                                          : `${layer.label} is included on printed sheets and exports`
                                      }
                                      aria-label={`${unprintedLayers.has(layer.id) ? 'Include' : 'Leave'} ${layer.label} ${unprintedLayers.has(layer.id) ? 'on' : 'off'} printed sheets`}
                                    >
                                      <IconPrint size={13} />
                                    </button>
                                  </div>
                                  <div className="layer-row-actions">
                                    <button
                                      type="button"
                                      className="layer-items-disclosure"
                                      onClick={() => toggleLayerItemsOpen(layer.id)}
                                      disabled={!doc || items.length === 0}
                                      aria-expanded={itemsOpen}
                                      aria-controls={itemPanelId}
                                    >
                                      <span className="layer-items-chevron" aria-hidden>›</span>
                                      Items
                                      <span className="num">{items.length.toLocaleString()}</span>
                                    </button>
                                    <button
                                      type="button"
                                      className="layer-select"
                                      onClick={() => selectLayer(layer.id)}
                                      disabled={!doc || count === 0}
                                      title={`Select every object on the ${layer.label.toLowerCase()} layer`}
                                    >
                                      Select
                                    </button>
                                    <button
                                      type="button"
                                      className={`layer-only layer-focus${focusLayerId === layer.id ? ' is-on' : ''}`}
                                      onClick={() => focusLayer(layer.id)}
                                      disabled={!doc || count === 0}
                                      aria-pressed={focusLayerId === layer.id}
                                      title={
                                        focusLayerId === layer.id
                                          ? `Leave focus on ${layer.label}`
                                          : `Work on ${layer.label} only; other layers stay visible but dimmed`
                                      }
                                    >
                                      Focus
                                    </button>
                                    <button
                                      type="button"
                                      className="layer-only"
                                      onClick={() => showOnlyLayer(layer.id)}
                                      disabled={!doc || count === 0}
                                      title={`Hide every layer except ${layer.label}`}
                                    >
                                      Only
                                    </button>
                                  </div>
                                  <div className="layer-item-panel" id={itemPanelId} hidden={!itemsOpen}>
                                    <div className="layer-item-panel-heading">
                                      <span>
                                        <strong>{hasItemSearchMatch ? 'Matching items' : 'Every item'}</strong>
                                        <small>Choose a row to go to it</small>
                                      </span>
                                      <span className="num">{displayedItems.length.toLocaleString()}</span>
                                    </div>
                                    <div className="layer-item-list" role="list" aria-label={`Items on ${layer.label}`}>
                                      {shownItems.map((item, index) => (
                                        <div
                                          role="listitem"
                                          key={item.selectId}
                                          className={`layer-tree-item${hiddenObjectIds.has(item.selectId) ? ' is-hidden' : ''}${lockedObjectIds.has(item.selectId) ? ' is-locked' : ''}${selectedIds.includes(item.selectId) ? ' is-selected' : ''}`}
                                        >
                                          <button
                                            type="button"
                                            className={selectedIds.includes(item.selectId) ? 'is-selected' : ''}
                                            onClick={() => selectLayerItem(layer.id, item)}
                                            disabled={hiddenObjectIds.has(item.selectId) || lockedObjectIds.has(item.selectId)}
                                            onContextMenu={(event) => {
                                              event.preventDefault();
                                              if (!selectedIds.includes(item.selectId)) selectLayerItem(layer.id, item);
                                              setContextMenu({
                                                kind: 'plan',
                                                at: { x: event.clientX, y: event.clientY },
                                                nodeId: item.selectId,
                                                plan: { x: item.x ?? 0, y: item.y ?? 0 },
                                                stack: [],
                                              });
                                            }}
                                            aria-current={selectedIds.includes(item.selectId) ? 'true' : undefined}
                                          >
                                            <span className="layer-item-index num">{index + 1}</span>
                                            <span className="layer-item-icon" aria-hidden>
                                              {layerItemIcon(item.kind)}
                                            </span>
                                            <span className="layer-item-copy">
                                              <strong>{item.label}</strong>
                                              <small>
                                                {item.kind}
                                                {item.x !== undefined && item.y !== undefined
                                                  ? ` · ${formatLength(item.x, unitSystem)}, ${formatLength(item.y, unitSystem)}`
                                                  : ''}
                                              </small>
                                            </span>
                                          </button>
                                          <button
                                            type="button"
                                            className={`layer-item-lock${lockedObjectIds.has(item.selectId) ? ' is-on' : ''}`}
                                            onClick={() => toggleObjectLocked(item.selectId)}
                                            aria-pressed={lockedObjectIds.has(item.selectId)}
                                            aria-label={`${lockedObjectIds.has(item.selectId) ? 'Unlock' : 'Lock'} ${item.label}`}
                                            title={lockedObjectIds.has(item.selectId) ? 'Unlock' : 'Lock: still drawn and snapped to, but not selectable'}
                                          >
                                            <IconLock size={12} />
                                          </button>
                                          <button
                                            type="button"
                                            className={`layer-item-eye${hiddenObjectIds.has(item.selectId) ? ' is-off' : ''}`}
                                            onClick={() => toggleObjectHidden(item.selectId)}
                                            aria-pressed={!hiddenObjectIds.has(item.selectId)}
                                            aria-label={`${hiddenObjectIds.has(item.selectId) ? 'Show' : 'Hide'} ${item.label}`}
                                            title={hiddenObjectIds.has(item.selectId) ? 'Show' : 'Hide'}
                                          >
                                            <IconEye size={12} />
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                    {shownItems.length < displayedItems.length && (
                                      <button
                                        type="button"
                                        className="layer-items-more"
                                        onClick={() =>
                                          setLayerItemLimits((current) => ({
                                            ...current,
                                            [layer.id]: Math.min(displayedItems.length, itemLimit + 100),
                                          }))
                                        }
                                      >
                                        Show next {Math.min(100, displayedItems.length - shownItems.length).toLocaleString()}
                                        <span className="num">
                                          {(displayedItems.length - shownItems.length).toLocaleString()} remaining
                                        </span>
                                      </button>
                                    )}
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                          {!layerQuery.trim() && emptyLayerCount > 0 && (
                            <button
                              type="button"
                              className="layer-empty-toggle"
                              onClick={() => setShowEmptyLayers((value) => !value)}
                            >
                              {showEmptyLayers
                                ? 'Hide empty layers'
                                : `Show ${emptyLayerCount} empty layer${emptyLayerCount === 1 ? '' : 's'}`}
                            </button>
                          )}
                        </div>
                      </section>
                    );
                  })}
                  {organizedLayers.length === 0 && (
                    <div className="layer-no-results">
                      <strong>No matching layers. Clear the search.</strong>
                      <span>Try walls, gear, dimensions or shapes.</span>
                    </div>
                  )}
                </div>
              </div>
              <div className="section background-layer-section is-below-layers">
                <BackgroundLayerPanel
                  background={planBackground}
                  extent={doc.scene.roomExtent ?? doc.scene.extent}
                  units={unitSystem}
                  onPreview={setPlanBackground}
                  onCommit={(background, message) => void commitPlanBackground(background, message)}
                  onError={notify}
                  planHasContent={planHasDrawnContent}
                />
              </div>

                </>
              , paneSlots.layers)}
            </>
          ) : (
            <div className="inspector-empty">
              <span className="inspector-empty-icon" aria-hidden>
                <IconSidebarRight size={22} />
              </span>
              <div>
                <small>Inspector</small>
                <strong>Ready when your plan is</strong>
              </div>
              <p>Open or create a plan to see its properties here.</p>
              <ul>
                <li>Select an object to see exact controls</li>
                <li>Choose a tool to see its active state</li>
                <li>Manage visibility from Layers</li>
              </ul>
            </div>
          )}
          </div>
        </aside>
        {contextMenu && doc && (
          <PlanContextMenu
            at={contextMenu.at}
            onClose={closeContextMenu}
            label={contextMenu.kind === 'layer' ? 'Layer actions' : 'Plan actions'}
            items={contextMenu.kind === 'layer' ? layerMenuItems(contextMenu.layerId) : planMenuItems(contextMenu)}
          />
        )}
        {paneMenu && (
          <PlanContextMenu
            at={paneMenu.at}
            anchorEl={paneMenu.anchor}
            onClose={() => setPaneMenu(null)}
            label={`${PANE_LABELS[paneMenu.pane]} panel layout`}
            items={paneMenuItems(paneMenu.pane)}
          />
        )}
        {toolbarMenu && (
          <PlanContextMenu
            at={toolbarMenu.at}
            anchorEl={toolbarMenu.anchor}
            onClose={() => setToolbarMenu(null)}
            label={toolbarMenu.kind === 'view' ? 'View' : toolbarMenu.kind === 'help' ? 'Help' : 'More'}
            items={toolbarMenu.kind === 'view' ? viewMenuItems() : toolbarMenu.kind === 'help' ? helpMenuItems() : moreMenuItems()}
          />
        )}

        <SpaceCalculator
          open={calculatorOpen}
          units={unitSystem}
          roomWidth={doc?.scene.roomExtent ? doc.scene.roomExtent.maxX - doc.scene.roomExtent.minX : undefined}
          roomHeight={doc?.scene.roomExtent ? doc.scene.roomExtent.maxY - doc.scene.roomExtent.minY : undefined}
          onClose={() => closeOverlay('calculator')}
          onPlaceProjector={doc?.editable ? (placement) => void placeProjectionFromCalculator(placement) : undefined}
          placeProjectorHint={calculatorScreenHint}
          onPopOut={popOutCalculator}
        />
        {doc && wallsEditArmed && !refineRoomOpen && (
          <div className="wall-edit-bridge" hidden aria-hidden>
            <RoomPanel
              mode="room"
              editWallsMode
              doc={doc}
              onDoc={setDoc}
              onStatus={showStatus}
              onError={notify}
              onSelect={(ids) => {
                setSelectedIds(ids);
                setSelection(null);
              }}
              drawingRoomOutline={isPressed(tool, roomOutlineChoice)}
              onDrawRoomOutline={() => {
                closeOverlay('wall-edit');
                enterMode('inspect');
                setInspectorTab('room');
                const { refusal } = dispatchTool({ type: 'toggle', choice: roomOutlineChoice });
                if (refusal) notify(refusal);
                else setSelectedIds([]);
              }}
              onWallEditChange={setWallEdit}
              wallPickIndex={wallPickIndex}
              preferredWallAction={wallEditGesture}
              onPreferredWallActionChange={setWallEditGesture}
            />
          </div>
        )}
        {doc && (
          <RoomRefineWorkspace
            open={refineRoomOpen}
            focus={roomWorkspaceFocus}
            doc={doc}
            onDoc={setDoc}
            onStatus={showStatus}
            onError={notify}
            onSelect={(ids) => {
              setSelectedIds(ids);
              setSelection(null);
            }}
            drawingRoomOutline={isPressed(tool, roomOutlineChoice)}
            onDrawRoomOutline={() => {
              closeRoomWorkspace();
              enterMode('inspect');
              setInspectorTab('room');
              const { refusal } = dispatchTool({ type: 'toggle', choice: roomOutlineChoice });
              if (refusal) notify(refusal);
              else setSelectedIds([]);
            }}
            onRoomAuthored={async () => {
              const persisted = await persistNewRoomOutlineIfNeeded();
              if (persisted.doc) {
                setDoc(persisted.doc);
                showStatus('Room saved');
              } else if (persisted.failed) {
                notify(persisted.failed);
              }
            }}
            onWallEditChange={setWallEdit}
            wallPickIndex={wallPickIndex}
            wallEditGesture={wallEditGesture}
            onWallEditGestureChange={setWallEditGesture}
            onClose={() => {
              closeRoomWorkspace();
            }}
          />
        )}
      </div>

      <footer className={`statusbar${welcomeMode ? ' is-welcome-hidden' : ''}`}>
        {view === 'plan' && doc && (
          <span className="status-coords num" aria-label="Pointer position">
            <span>X {cursor ? formatLength(cursor.x, unitSystem) : '—'}</span>
            <span>Y {cursor ? formatLength(cursor.y, unitSystem) : '—'}</span>
          </span>
        )}
        {view === 'plan' && doc && (
          <span className={`status-snap num${snapStep ? ' is-on' : ''}`}>
            <span className="status-snap-dot" aria-hidden />
            {snapStep ? `Snap: grid${objectSnap ? ' + objects' : ''}` : 'Snap off'}
          </span>
        )}
        {view === 'plan' && doc && snapStep > 0 && (
          <span className="status-grid num">Grid {formatLength(snapStep, unitSystem)}</span>
        )}
        <span className="status-context" title={view === 'plan' ? doc?.path ?? undefined : gear?.path ?? undefined}>
          {view === 'plan'
            ? doc
              ? ''
              : 'No plan open'
            : view === 'gear'
              ? gear?.path ?? gear?.lists[gearIndex]?.title ?? 'No gear list open'
              : `${inventory?.total ?? 0} gear items · saved automatically`}
        </span>
        <div className="spacer" />
        {view === 'plan' && doc && shellMode !== 'none' && (
          <>
            <span className="num status-mode" title="Active shell mode">
              {shellMode}
            </span>
          </>
        )}
        {lastCommandId && (
          <>
            <span className="num status-command" title="Last command ID">
              {lastCommandId}
            </span>
          </>
        )}
        {/* Shown on the bare canvas too. The counts used to appear only while a
            panel was open, which was fine when a finished plan always landed in
            Setup; now that it lands on the drawing, hiding the headcount is
            hiding it exactly when the drawing is all you are looking at. */}
        {view === 'plan' &&
          doc &&
          (furnitureCounts.chairs > 0 || furnitureCounts.tables > 0) && (
          <>
            <span className="num">
              Chairs: {furnitureCounts.chairs} · Tables: {furnitureCounts.tables}
            </span>
            <span className="status-sep" />
          </>
        )}
        {view === 'plan' && seatingClearances && (
          <>
            <span className="num" title="Clearances from the last seating preview or place">
              Aisle C {formatLength(seatingClearances.centreAisle, unitSystem)} · S{' '}
              {formatLength(seatingClearances.side, unitSystem)} · W{' '}
              {formatLength(seatingClearances.wing, unitSystem)} · F{' '}
              {formatLength(seatingClearances.front, unitSystem)} · R{' '}
              {formatLength(seatingClearances.rear, unitSystem)}
            </span>
            <span className="status-sep" />
          </>
        )}
        {view === 'plan' && doc && (
          <span className="status-layers num">
            {LAYERS.filter((layer) => (layerCounts.get(layer.id) ?? 0) > 0 && layer.id !== 'architecture')
              .slice(0, 4)
              .map((layer) => `${layer.label} ${layerCounts.get(layer.id) ?? 0}`)
              .join(' · ')}
          </span>
        )}
        {view === 'plan' && doc && (
          <button
            type="button"
            className={`status-reload-gear${missingLibraryItems ? ' is-missing' : ''}`}
            onClick={() => runCommand('plan.reload-gear')}
            title={
              missingLibraryItems
                ? `${missingLibraryItems} ${missingLibraryItems === 1 ? 'item is' : 'items are'} not in any shape library and show as dashed boxes. Click to read the libraries again.`
                : 'Read the shape libraries again and redraw tables, chairs and gear'
            }
          >
            {missingLibraryItems ? `${missingLibraryItems} not found · Reload gear` : 'Reload gear'}
          </button>
        )}
        {view === 'plan' && doc && (
          <ShowHealthButton
            scene={doc.scene}
            onJump={(issue) => {
              setSelectionScope(null);
              setSelectedIds(issue.ids);
              setFocusRequest((r) => ({ x: issue.x, y: issue.y, span: 10 * UNITS_PER_FOOT, n: r.n + 1, ids: issue.ids }));
            }}
            onFix={() => runCommand('plan.fix-show')}
          />
        )}
        {view === 'plan' && doc && spaceWarnings.length > 0 && (
          <span className="status-space">
            <button
              type="button"
              className="status-space-button"
              aria-expanded={spaceWarningsOpen}
              onClick={() => setSpaceWarningsOpen((open) => !open)}
              title="Overloaded supports and gear that runs into other gear"
            >
              {spaceWarnings.length} {spaceWarnings.length === 1 ? 'warning' : 'warnings'}
            </button>
            {spaceWarningsOpen && (
              <div className="status-space-list" role="dialog" aria-label="Plan warnings">
                <div className="status-space-head">
                  <span>Plan warnings</span>
                  <span className="status-space-sub">Planning check, not a rigging sign-off</span>
                </div>
                <ul>
                  {spaceWarnings.map((warning, index) => (
                    <li key={`${warning.kind}-${warning.ids.join('-')}-${index}`}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectionScope(null);
                          setSelectedIds(warning.ids);
                        }}
                      >
                        <span className={`status-space-kind is-${warning.kind}`}>
                          {warning.kind === 'load' ? 'Load' : 'Clash'}
                        </span>
                        <span>{warning.text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </span>
        )}
        {view === 'plan' && doc && <span className="status-format num">RV4</span>}
        {view === 'plan' && selection && (
          <>
            <span>{selection.name ?? itemKind(selection.cls)} selected</span>
            <span className="status-sep" />
          </>
        )}
        {/* Zoom lives on the floating canvas pill, which shows the same number
            and can change it. A second read-only copy here was chrome. */}
      </footer>
    </div>
  );
}
