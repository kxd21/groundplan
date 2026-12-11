/**
 * The plan's model, as the window sees it.
 *
 * Everything the format layer learned to do — rooms, curves, parametric
 * seating, stage builds, sightlines, allocation — reaches the UI through here.
 * The renderer never sees a `RoomModel` or a `SeatingPlan`; it sees numbers and
 * text it can put on screen, and sends back intents.
 *
 * Two pieces of state live for as long as the document is open:
 *
 *   - **The companion.** Loaded when a plan opens, written when it saves. A
 *     plan with none gets a room derived from its own wall geometry, so every
 *     one of the files that already exist has area, perimeter and capacity on
 *     first open without anyone redrawing anything.
 *   - **What was last drawn.** The room as it was rendered, and the object ids
 *     the seating produced. Both are what make redrawing replace rather than
 *     accumulate, and neither can be recovered from the `.rv4`, which is why
 *     they are held here and persisted beside it.
 */

import { allocate, summariseAllocation, type Allocation } from '../format/allocation.js';
import { createDimension } from '../format/annotate.js';
import { defaultColor } from './default-colors.js';
import { placeGear } from '../format/place.js';
import {
  checkSightlines,
  recommendImageWidth,
  screensFromItems,
  summariseSightlines,
  type Screen,
  type SightlineSummary,
  type SightlineVerdict,
} from '../format/av.js';
import type { CompanionDocument, CompanionSeating, PlanBackground } from '../format/companion.js';
import { createCompanion, parsePlanBackground } from '../format/companion.js';
import { parsePins, parseSavedViews, type SavedPin, type SavedView } from '../format/saved-views.js';
import { instanceKey, resolveInstances, SpecLibrary, type InstanceOverride, type PlacedItem } from '../format/definition.js';
import {
  angleDimension,
  arcDimension,
  diameterDimension,
  dimensionCorners,
  dimensionRoom as dimensionRoomDrawings,
  radiusDimension,
  type DimensionDrawing,
} from '../format/dimension.js';
import { renderDimensions } from '../format/dimension-render.js';
import { buildLegend, defaultLayers, summariseLoad, titleBlockFor } from '../format/layers.js';
import { solveWall, wallBuildList } from '../format/led.js';
import { planIdentity, setPlanIdentity } from '../format/plan-skeleton.js';
import {
  briefFromIdentity,
  identityFromBrief,
  patchShowBrief,
  type ShowBrief,
} from '../format/show-brief.js';
import { diffPlans, type PlanDiff } from '../format/versions.js';
import {
  cableSchedule,
  cableSpec,
  classifyCable,
  toStockLength,
  type CableKind,
  type CableRun,
} from '../format/cable.js';
import { buildNewRoom, type NewRoomSpec } from '../format/new-room.js';
import { buildReport } from '../format/report.js';
import {
  allCapacities,
  arcOf,
  circularRoom,
  deriveRoom,
  describeRoom,
  rectangularRoom,
  roomArea,
  roomBounds,
  roomFromPolygon,
  roomPerimeter,
  simplifyCollinear,
  wallLength,
  type RoomModel,
} from '../format/room.js';
import {
  addCorner,
  combineRooms,
  curveWall,
  fitWallThroughPoint,
  isAxisAligned,
  moveCorner,
  rectRoom,
  removeCorner,
  roundAllCorners,
  roomProblems,
  roundCorner,
  setWallLength,
  setWallRadius,
  setWallSagitta,
  setWallAngle,
  setWallArcLength,
  offsetWall,
  type RoomEditResult,
} from '../format/room-edit.js';
import { applyRoom } from '../format/room-render.js';
import {
  createSeatingPlan,
  solveOptimum,
  solveSeating,
  STYLE_DEFAULTS,
  type SeatingPlan,
  type SeatingSolution,
  type SeatingStyle,
} from '../format/seating-plan.js';
import { estimateLayoutCapacity } from '../format/seating-capacity.js';
import { renderSeating } from '../format/seating-render.js';
import {
  simpleStage,
  solveStage,
  stageBuildList,
  stageReservedAreas,
  stageWarnings,
  stairDeckOutlines,
  multiLevelStage,
  tieredStage,
  type StageBuild,
} from '../format/stage.js';
import { formatArea, formatLength, type UnitSystem } from '../format/units.js';
import { loadBuffer } from '../format/index.js';
import { UNITS_PER_FOOT, type Point, type RVDocument, UNITS_PER_INCH } from '../format/rv.js';
import { addRoot, appendChild, indexDocument, rotateNode, type DocumentIndex } from '../format/edit.js';
import { planBody, planName } from '../format/plan-skeleton.js';
import { createSegment, createShape } from '../format/synthesize.js';
import {
  ELEVATOR_SIZE,
  STAIR_WIDTH,
  elevatorOutline,
  feetText,
  findFloor,
  floorsByHeight,
  mainFloor,
  newFloorId,
  nextFloorElevation,
  nextFloorName,
  floorBases,
  itemFloors,
  parseFloorArea,
  stairOutline,
  stairPlan,
  turnOutline,
  type Floor,
  type FloorItem,
  type FloorsInfo,
} from '../format/floors.js';
import { companionPathFor, loadCompanion, saveCompanion } from './companion-store.js';
import type { Session } from './session.js';

// ---------------------------------------------------------------------------
// State that belongs to the open document
// ---------------------------------------------------------------------------

interface PlanModelState {
  companion: CompanionDocument | null;
  freshness: 'fresh' | 'stale' | 'missing';
  reason?: string;
  derived: boolean;
  /** The room as it was last drawn, so redrawing can find and move it. */
  rendered: RoomModel | null;
  /**
   * How a room that nobody authored was arrived at.
   *
   * A derived room is put in the companion so everything downstream has one to
   * work with, but it must not then claim to have come from the companion — the
   * difference between "traced off the walls" and "the extent of the drawing"
   * is exactly what the user needs to judge the area by.
   */
  derivedSource: 'walls' | 'region' | 'extent' | 'none';
  /** Objects created by every currently managed seating section. */
  seatingIds: number[];
  /** Named seating banks (append creates a new bank; replace resets to one). */
  seatingBanks: Array<{ id: string; label: string; ids: number[] }>;
  /** Counts for managed seating on the drawing (preview counts are separate). */
  placedSeatCounts: { chairs: number; tables: number } | null;
  /** Clearances from the last seating preview/apply, for the status bar. */
  lastClearances: {
    front: number;
    side: number;
    wing: number;
    rear: number;
    centreAisle: number;
    perimeter: number;
    aisle: number;
    frontWall: number;
  } | null;
  lastSeatCounts: { chairs: number; tables: number } | null;
  /** The stage as last built, for the report. */
  stage: StageBuild | null;
  /** Stage + stairs node ids from the last build (for rebuild / clear). */
  stageIds: number[];
  /** Multi-floor plans: the floor being edited (new items go on it). */
  activeFloor?: string | null;
}

const EMPTY: PlanModelState = {
  companion: null,
  freshness: 'missing',
  derived: true,
  derivedSource: 'none',
  rendered: null,
  seatingIds: [],
  seatingBanks: [],
  placedSeatCounts: null,
  lastClearances: null,
  lastSeatCounts: null,
  stage: null,
  stageIds: [],
};

let state: PlanModelState = { ...EMPTY };

/** Ceiling entered at New Plan before walls exist (custom / site-plan path). */
let pendingCeilingHeight: number | undefined;

export function resetPlanModel(): void {
  state = { ...EMPTY };
  pendingCeilingHeight = undefined;
}

/** The model's state for the open plan, so a second plan window can park it. */
export interface PlanModelSnapshot {
  state: PlanModelState;
  pendingCeilingHeight: number | undefined;
}

/** Hands back the live model state (not a copy); pair with restorePlanModel. */
export function capturePlanModel(): PlanModelSnapshot {
  return { state, pendingCeilingHeight };
}

/** Makes a parked plan's model state live again. */
export function restorePlanModel(snapshot: PlanModelSnapshot): void {
  state = snapshot.state;
  pendingCeilingHeight = snapshot.pendingCeilingHeight;
}

/** A copy of the model for an undo step; see captureModelForUndo. */
export interface PlanModelUndoState {
  state: PlanModelState;
  pendingCeilingHeight: number | undefined;
}

/**
 * Copies the model so an undo step can put it back.
 *
 * The background image is left out: it can be megabytes of data URL, it is
 * not changed by any edit that takes an undo step, and restoring an old copy
 * would make an image placed after that step vanish on undo.
 */
export function captureModelForUndo(): PlanModelUndoState {
  const background = state.companion?.background;
  if (!background) return { state: structuredClone(state), pendingCeilingHeight };
  const companion = state.companion!;
  delete companion.background;
  try {
    return { state: structuredClone(state), pendingCeilingHeight };
  } finally {
    companion.background = background;
  }
}

/** Puts back a model copied by captureModelForUndo, keeping today's background. */
export function restoreModelFromUndo(saved: PlanModelUndoState): boolean {
  const background = state.companion?.background;
  const next = structuredClone(saved.state);
  if (next.companion) {
    if (background) next.companion.background = background;
    else delete next.companion.background;
  }
  const changed = !sameModel(state, next);
  state = next;
  pendingCeilingHeight = saved.pendingCeilingHeight;
  return changed;
}

function sameModel(a: PlanModelState, b: PlanModelState): boolean {
  const strip = (m: PlanModelState) => ({
    ...m,
    companion: m.companion ? { ...m.companion, background: undefined } : null,
  });
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

/** A fresh, empty model state for a new plan window. */
export function emptyPlanModel(): PlanModelSnapshot {
  return { state: structuredClone(EMPTY), pendingCeilingHeight: undefined };
}

/** Remember a ceiling height until the first authored room lands. */
export function setPendingCeilingHeight(height: number | undefined): void {
  pendingCeilingHeight =
    typeof height === 'number' && Number.isFinite(height) && height > 0 ? height : undefined;
}

function takePendingCeiling(room: RoomModel): RoomModel {
  if (room.ceilingHeight && room.ceilingHeight > 0) return room;
  if (!pendingCeilingHeight) return room;
  const height = pendingCeilingHeight;
  pendingCeilingHeight = undefined;
  return { ...room, ceilingHeight: height };
}

/** Reads the companion beside a plan, or derives one from the drawing. */
export async function openPlanModel(planPath: string, doc: RVDocument, units: UnitSystem): Promise<void> {
  const loaded = await loadCompanion(planPath, doc, units);
  const spine = loaded.companion.seating;
  const liveIds = spine ? liveSeatingNodeIds(doc, spine.nodeIds, [spine.chairName, spine.tableName]) : [];
  const liveIdSet = new Set(liveIds);
  state = {
    companion: loaded.companion,
    freshness: loaded.freshness,
    reason: loaded.reason,
    derived: loaded.derived,
    derivedSource: loaded.derived ? deriveRoom(doc).source : 'none',
    // A companion that is fresh describes what is drawn, so its room is also
    // what was last rendered. A derived one was read back off the drawing,
    // which amounts to the same thing.
    rendered: loaded.companion.rooms[0] ?? null,
    seatingIds: liveIds,
    seatingBanks: spine
      ? spine.banks
          .map((bank) => ({
            id: bank.id,
            label: bank.label,
            ids: bank.ids.filter((id) => liveIdSet.has(id)),
          }))
          .filter((bank) => bank.ids.length > 0)
      : [],
    placedSeatCounts:
      spine && (spine.chairs > 0 || spine.tables > 0)
        ? { chairs: spine.chairs, tables: spine.tables }
        : null,
    lastClearances: spine?.clearances ?? null,
    lastSeatCounts:
      spine && (spine.chairs > 0 || spine.tables > 0)
        ? { chairs: spine.chairs, tables: spine.tables }
        : null,
    stage: loaded.companion.stage ?? null,
    stageIds: [],
  };
}

/** Keeps only seating node ids that still exist in the open document. */
/**
 * The managed seating's object ids in this parse.
 *
 * Ids follow parse order, so the ids saved beside a plan are the ids the
 * objects had while it was being edited, not the ones they get when it is
 * opened again: after a reopen they can name the room's walls. Re-applying the
 * seating then "replaced" the walls. So an id only counts if it still names a
 * chair or table of the managed kind; when any does not, the ids are stale and
 * the managed seating is found again by name.
 */
function liveSeatingNodeIds(doc: RVDocument, ids: number[], names: Array<string | undefined> = []): number[] {
  if (!ids.length) return [];
  const wanted = new Set(names.filter((n): n is string => !!n?.trim()).map((n) => n.trim().toLowerCase()));
  if (!wanted.size) {
    const index = indexDocument(doc);
    return ids.filter((id) => index.byId.has(id));
  }
  const byId = new Map(placedItems(doc).map((item) => [item.nodeId, item.name.trim().toLowerCase()]));
  if (ids.every((id) => wanted.has(byId.get(id) ?? ''))) return ids;
  return [...byId].filter(([, name]) => wanted.has(name)).map(([id]) => id);
}

/**
 * Writes the companion, if there is anything worth keeping.
 *
 * Takes the archive body that was written rather than the document, because the
 * fingerprint has to describe what reached disk.
 */
export async function savePlanModel(planPath: string, body: Buffer): Promise<void> {
  const companion = state.companion;
  if (!companion) return;
  // Nothing has been authored: the room in there was read off the drawing and
  // can be read off it again, so writing a sidecar would only litter the folder
  // beside a plan the user never touched.
  const worthKeeping =
    !state.derived ||
    !!companion.background ||
    !!companion.stage ||
    !!companion.seating ||
    // The brief is authored, not derived. Without this line a plan whose room
    // was read off the drawing — which is every plan started with "Draw
    // custom" — wrote no sidecar at all, so a show somebody had described in
    // full lost its name, client, venue and headcount on the next save with no
    // warning and nothing in the file to recover it from.
    !!companion.showBrief ||
    !!companion.savedViews?.length ||
    !!companion.seatPins?.length ||
    !!companion.floors?.length ||
    companion.overrides.length > 0 ||
    companion.library.length > 0;
  if (!worthKeeping) return;
  await saveCompanion(planPath, body, companion);
  state.freshness = 'fresh';
}

/** In-memory companion for crash journals (may include unsaved room/meta). */
export function companionSnapshot(): CompanionDocument | null {
  return state.companion ? structuredClone(state.companion) : null;
}

/** Restores a companion recovered from the crash journal. */
export function adoptCompanionSnapshot(companion: CompanionDocument): void {
  state.companion = companion;
  state.derived = companion.roomIsDerived === true;
  state.freshness = 'fresh';
  state.reason = undefined;
  state.rendered = companion.rooms[0] ?? null;
  state.derivedSource = state.derived ? state.derivedSource : 'none';
  state.stage = companion.stage ?? null;
  const spine = companion.seating;
  if (spine) {
    state.seatingIds = [...spine.nodeIds];
    state.seatingBanks = spine.banks.map((bank) => ({
      id: bank.id,
      label: bank.label,
      ids: [...bank.ids],
    }));
    state.placedSeatCounts = { chairs: spine.chairs, tables: spine.tables };
    state.lastSeatCounts = { chairs: spine.chairs, tables: spine.tables };
    state.lastClearances = spine.clearances ?? null;
  }
}

/** Clears managed seating tracking and the companion spine (after Clear seating / kit replace). */
export function clearManagedSeating(): void {
  state.seatingIds = [];
  state.seatingBanks = [];
  state.placedSeatCounts = null;
  state.lastClearances = null;
  state.lastSeatCounts = null;
  if (state.companion?.seating) delete state.companion.seating;
}

function persistSeatingSpine(
  doc: RVDocument,
  request: SeatingRequestView,
  chair: string,
  table: string | undefined,
): void {
  if (!state.companion) state.companion = createCompanion(doc, 'imperial');
  const spine: CompanionSeating = {
    style: request.style,
    chairName: chair,
    ...(table?.trim() ? { tableName: table.trim() } : {}),
    focusX: request.focusX,
    focusY: request.focusY,
    seatSpacing: request.seatSpacing,
    rowSpacing: request.rowSpacing,
    front: request.front,
    perimeter: request.perimeter,
    aisle: request.aisle,
    rowsPerBlock: request.rowsPerBlock,
    centreAisle: request.centreAisle,
    side: request.side,
    wing: request.wing,
    rear: request.rear,
    frontWall: request.frontWall,
    ...(typeof request.stagger === 'boolean' ? { stagger: request.stagger } : {}),
    splay: request.splay,
    seatsPerTable: request.seatsPerTable,
    ...(typeof request.optimum === 'boolean' ? { optimum: request.optimum } : {}),
    ...(typeof request.crescent === 'boolean' ? { crescent: request.crescent } : {}),
    ...(typeof request.banquetEndChairs === 'boolean'
      ? { banquetEndChairs: request.banquetEndChairs }
      : {}),
    ...(typeof request.banquetRotate90 === 'boolean'
      ? { banquetRotate90: request.banquetRotate90 }
      : {}),
    ...(typeof request.chairsBothSides === 'boolean'
      ? { chairsBothSides: request.chairsBothSides }
      : {}),
    tablesAcross: request.tablesAcross,
    sectionCentre: request.sectionCentre,
    sectionWing: request.sectionWing,
    nodeIds: [...state.seatingIds],
    banks: state.seatingBanks.map((bank) => ({
      id: bank.id,
      label: bank.label,
      ids: [...bank.ids],
    })),
    chairs: state.placedSeatCounts?.chairs ?? 0,
    tables: state.placedSeatCounts?.tables ?? 0,
    ...(state.lastClearances ? { clearances: { ...state.lastClearances } } : {}),
  };
  state.companion.seating = spine;
}

/** The current room, from the companion or derived from the drawing. */
function currentRoom(doc: RVDocument): RoomModel | null {
  const saved = state.companion?.rooms[0];
  if (saved && saved.walls.length >= 3 && state.freshness !== 'stale') return saved;
  const derived = deriveRoom(doc);
  return derived.room.walls.length >= 3 ? derived.room : null;
}

function setRoom(doc: RVDocument, room: RoomModel, units: UnitSystem): void {
  if (!state.companion) state.companion = createCompanion(doc, units);
  state.companion.rooms = [room];
  state.companion.roomIsDerived = false;
  state.derived = false;
}

/**
 * Marks geometry created by New Plan as authored, preserving its exact arcs in
 * the companion instead of re-deriving only the flattened RV polylines.
 */
export function adoptAuthoredRoom(session: Session, room: RoomModel, units: UnitSystem): void {
  const next = takePendingCeiling(room);
  setRoom(session.loaded.document, next, units);
  state.rendered = next;
  state.derivedSource = 'none';
  state.reason = undefined;
}

/** Uniformly scales the companion underlay about the plan origin (same as RV geometry). */
export function scaleCompanionBackground(factor: number): PlanBackground | null {
  const background = state.companion?.background;
  if (!background) return null;
  if (!Number.isFinite(factor) || factor <= 0) return background;
  const next: PlanBackground = {
    ...background,
    x: background.x * factor,
    y: background.y * factor,
    width: background.width * factor,
    height: background.height * factor,
  };
  state.companion!.background = next;
  return next;
}

/** Sets or removes the raster underlay and persists it without dirtying the RV file. */
export async function updatePlanBackground(
  session: Session,
  value: unknown,
  units: UnitSystem,
): Promise<{ ok: boolean; reason?: string; background?: PlanBackground | null }> {
  const background = value == null ? null : parsePlanBackground(value);
  if (value != null && !background) return { ok: false, reason: 'that background image is invalid' };
  if (!state.companion) state.companion = createCompanion(session.loaded.document, units);
  state.companion.background = background ?? undefined;
  state.companion.roomIsDerived = state.derived;
  // Fingerprint the last disk revision, never dirty in-memory edits — otherwise
  // a background-only write would claim the companion matches unsaved RV bytes.
  await saveCompanion(session.path, session.savedArchiveBody(), state.companion);
  state.freshness = 'fresh';
  return { ok: true, background };
}

/** Renames the room and/or sets ceiling height on the companion model. */
export function updateRoomMeta(
  session: Session,
  patch: { name?: string; ceilingHeight?: number },
  units: UnitSystem,
): ModelEdit {
  const doc = session.loaded.document;
  const room = currentRoom(doc);
  if (!room) return { ok: false, reason: 'there is no room to update yet' };
  const next: RoomModel = { ...room };
  if (typeof patch.name === 'string' && patch.name.trim()) next.name = patch.name.trim();
  if (patch.ceilingHeight != null) {
    next.ceilingHeight = patch.ceilingHeight > 0 ? patch.ceilingHeight : undefined;
  }
  setRoom(doc, next, units);
  return { ok: true };
}

export interface AvSummaryView {
  screens: number;
  seatsGraded: number;
  clear: number;
  blocked: number;
  tooFar: number;
  tooClose: number;
  offAxis: number;
  notes: string[];
  recommendWidthText: string;
}

/** Sightline / screen summary for the Event Room Data A/V tab. */
export function avSummary(session: Session, units: UnitSystem): AvSummaryView {
  const doc = session.loaded.document;
  const items = placedItems(doc);
  const screens = screensFromItems(items);
  const seats = items
    .filter((item) => /chair|seat/i.test(item.name) || /chair/i.test(item.spec?.category ?? ''))
    .map((item, index) => ({
      x: item.x,
      y: item.y,
      rotation: item.rotation,
      row: 0,
      seat: index,
      section: 0,
    }));
  if (!screens.length) {
    return {
      screens: 0,
      seatsGraded: 0,
      clear: 0,
      blocked: 0,
      tooFar: 0,
      tooClose: 0,
      offAxis: 0,
      notes: ['No screen targets on the plan yet. Place a screen or mark a stage as a sight target.'],
      recommendWidthText: '',
    };
  }
  const primary = screens[0]!;
  const summary = summariseSightlines(checkSightlines(seats, primary, items));
  const recommend = recommendImageWidth(seats, primary);
  return {
    screens: screens.length,
    seatsGraded: summary.total,
    clear: summary.clear,
    blocked: summary.blocked,
    tooFar: summary.tooFar,
    tooClose: summary.tooClose,
    offAxis: summary.offAxis,
    notes: summary.notes,
    recommendWidthText: recommend > 0 ? formatLength(recommend, units) : '',
  };
}

// ---------------------------------------------------------------------------
// What the renderer is given
// ---------------------------------------------------------------------------

export interface RoomWallSummary {
  index: number;
  /** The corner that begins this wall, for outline editing controls. */
  startX: number;
  startY: number;
  startXText: string;
  startYText: string;
  /** The corner that ends this wall. */
  endX: number;
  endY: number;
  /** Chord / arc length in logical units. */
  length: number;
  lengthText: string;
  curved: boolean;
  /** Arc radius in logical units when curved; otherwise 0. */
  radius: number;
  radiusText: string;
  /** Signed bulge (0 when straight). Used for mid-wall curve handles. */
  bulge: number;
}

export interface RoomSummary {
  name: string;
  /** Best description of the authored boundary, for safe redraw defaults. */
  shape: 'rectangle' | 'circle' | 'custom';
  /** How the outline was arrived at, so the UI can be honest about it. */
  source: 'companion' | 'walls' | 'region' | 'extent' | 'none';
  closed: boolean;
  walls: number;
  /** Per-wall facts for curve / reshape controls. */
  wallDetails: RoomWallSummary[];
  holes: number;
  curved: number;
  /** True when every wall is axis-aligned and straight — required for Add/Cut rectangle. */
  axisAligned: boolean;
  /** Raw logical units, for anything that needs to compute. */
  area: number;
  perimeter: number;
  width: number;
  height: number;
  /** Ceiling height in logical units, when known. */
  ceilingHeight: number;
  /** Top-left of the room's bounds, so callers can position against it. */
  x: number;
  y: number;
  /** Ready to display in the user's units. */
  areaText: string;
  perimeterText: string;
  sizeText: string;
  ceilingText: string;
  summary: string;
  problems: string[];
  capacities: Array<{ layout: string; low: number; high: number; squareFeetEach: number }>;
}

export interface PlanModelView {
  units: UnitSystem;
  room: RoomSummary | null;
  companion: {
    freshness: 'fresh' | 'stale' | 'missing';
    reason?: string;
    derived: boolean;
    path: string;
  };
  /** Raster site plan or venue image drawn below the plot. */
  background: PlanBackground | null;
  /** Layout styles the seating panel offers. */
  seatingStyles: Array<{ id: SeatingStyle; label: string; needsTable: boolean }>;
  /** Placed items, summarised — what the allocation and legend are built from. */
  itemCount: number;
  /**
   * Everything drawn, including the geometry that carries no inventory
   * identity: lines, rectangles, ellipses, dimensions, cable runs.
   *
   * `itemCount` counts PLACED ITEMS, so it cannot move when somebody draws a
   * line — which made "did the draw tool do anything?" unanswerable from
   * outside the renderer, and left the drawing tools untestable.
   */
  primitiveCount: number;
  /** Last seating clearances / counts for the status bar. */
  seatingStatus: {
    clearances: NonNullable<PlanModelState['lastClearances']>;
    chairs: number;
    tables: number;
  } | null;
  /** Managed seating banks for isolation / section work. */
  seatingBanks: Array<{ id: string; label: string; ids: number[] }>;
  /**
   * Parametric seating spine from the companion — restores planner controls and
   * marks that Update placed seating will replace managed nodes.
   */
  seatingSpine: {
    style: SeatingStyle;
    chairName: string;
    tableName?: string;
    focusX: number;
    focusY: number;
    seatSpacing?: number;
    rowSpacing?: number;
    front?: number;
    perimeter?: number;
    aisle?: number;
    rowsPerBlock?: number;
    centreAisle?: number;
    side?: number;
    wing?: number;
    rear?: number;
    frontWall?: number;
    stagger?: boolean;
    splay?: number;
    seatsPerTable?: number;
    optimum?: boolean;
    crescent?: boolean;
    banquetEndChairs?: boolean;
    banquetRotate90?: boolean;
    chairsBothSides?: boolean;
    tablesAcross?: number;
    sectionCentre?: number;
    sectionWing?: number;
    managedIds: number[];
  } | null;
  stage: {
    present: boolean;
    buildList: Array<{ item: string; quantity: number; detail?: string }>;
    warnings: string[];
    /** The largest level's footprint and the highest surface, for the brief. */
    widthFt?: number;
    depthFt?: number;
    heightIn?: number;
    /** Raw build for Edit stage rebuild. */
    build?: StageBuild;
    /** Deck + stairs node ids from last place. */
    nodeIds?: number[];
  } | null;
}

const STYLE_LABELS: Record<SeatingStyle, string> = {
  theatre: 'Theatre',
  'theatre-curved': 'Theatre, curved',
  chevron: 'Chevron',
  schoolroom: 'Classroom',
  banquet: 'Banquet rounds',
  cabaret: 'Cabaret',
  crescent: 'Crescent rounds',
  conference: 'Conference',
  'u-shape': 'U-shape',
  'hollow-square': 'Hollow square',
  reception: 'Reception',
  perimeter: 'Perimeter',
};

const TABLE_STYLES = new Set<SeatingStyle>([
  'banquet',
  'cabaret',
  'crescent',
  'schoolroom',
  'conference',
  'u-shape',
  'hollow-square',
  'reception',
]);

function summarise(room: RoomModel | null, source: RoomSummary['source'], units: UnitSystem): RoomSummary | null {
  const wholeInches = units === 'metric' ? {} : { precision: 0 };
  if (!room || room.walls.length < 3) return null;
  const bounds = roomBounds(room);
  const width = bounds ? bounds.maxX - bounds.minX : 0;
  const height = bounds ? bounds.maxY - bounds.minY : 0;
  const arcs = room.walls.map((segment) => arcOf(segment));
  const looksCircular =
    room.walls.length === 4 &&
    arcs.every((arc) => !!arc && Math.abs(Math.abs(arc.sweep) - Math.PI / 2) < 1e-6) &&
    arcs.every((arc) => !arc || Math.abs(arc.radius - (arcs[0]?.radius ?? 0)) <= 1);
  const lengths = room.walls.map((segment) => wallLength(segment));
  const looksRectangular =
    room.walls.length === 4 &&
    room.walls.every((segment) => !segment.bulge) &&
    room.walls.every((segment, index) => {
      const next = room.walls[(index + 1) % room.walls.length];
      const ax = segment.end.x - segment.start.x;
      const ay = segment.end.y - segment.start.y;
      const bx = next.end.x - next.start.x;
      const by = next.end.y - next.start.y;
      return Math.abs(ax * bx + ay * by) <= Math.max(1, lengths[index] * lengths[(index + 1) % 4] * 1e-6);
    }) &&
    Math.abs(lengths[0] - lengths[2]) <= 1 &&
    Math.abs(lengths[1] - lengths[3]) <= 1;

  return {
    name: room.name,
    shape: looksCircular ? 'circle' : looksRectangular ? 'rectangle' : 'custom',
    source,
    closed: roomProblems(room).length === 0,
    walls: room.walls.length,
    wallDetails: room.walls.map((segment, index) => {
      const arc = arcOf(segment);
      const length = wallLength(segment);
      return {
        index,
        startX: segment.start.x,
        startY: segment.start.y,
        startXText: formatLength(segment.start.x, units),
        startYText: formatLength(segment.start.y, units),
        endX: segment.end.x,
        endY: segment.end.y,
        length,
        lengthText: formatLength(length, units),
        curved: Boolean(segment.bulge),
        radius: arc?.radius ?? 0,
        radiusText: arc ? formatLength(arc.radius, units) : '',
        bulge: segment.bulge ?? 0,
      };
    }),
    holes: room.holes.length,
    curved: room.walls.filter((w) => w.bulge).length,
    axisAligned: isAxisAligned(room.walls),
    area: roomArea(room),
    perimeter: roomPerimeter(room),
    width,
    height,
    ceilingHeight: room.ceilingHeight && room.ceilingHeight > 0 ? room.ceilingHeight : 0,
    x: bounds ? bounds.minX : 0,
    y: bounds ? bounds.minY : 0,
    areaText: formatArea(roomArea(room), units),
    perimeterText: formatLength(roomPerimeter(room), units),
    // A summary, so whole inches: 69' 0.2" reads as noise.
    sizeText:
      room.ceilingHeight && room.ceilingHeight > 0
        ? `${formatLength(width, units, wholeInches)} × ${formatLength(height, units, wholeInches)} × ${formatLength(room.ceilingHeight, units, wholeInches)} ceiling`
        : `${formatLength(width, units, wholeInches)} × ${formatLength(height, units, wholeInches)}`,
    ceilingText:
      room.ceilingHeight && room.ceilingHeight > 0 ? formatLength(room.ceilingHeight, units) : '',
    summary: describeRoom(room),
    problems: roomProblems(room),
    capacities: allCapacities(room),
  };
}

export function planModelView(session: Session, units: UnitSystem): PlanModelView {
  const doc = session.loaded.document;
  const roomResolved = resolvePlanRoom(doc);
  const room = roomResolved.room;
  const source: RoomSummary['source'] = roomResolved.source;

  const stageSolution = state.stage ? solveStage(state.stage) : null;

  return {
    units,
    room: summarise(room, source, units),
    companion: {
      freshness: state.freshness,
      reason:
        state.reason ??
        (roomResolved.derivedDetail ? describeSource(roomResolved.derivedDetail) : undefined),
      derived: state.derived,
      path: companionPathFor(session.path),
    },
    background: state.companion?.background ?? null,
    seatingStyles: (Object.keys(STYLE_DEFAULTS) as SeatingStyle[]).map((id) => ({
      id,
      label: STYLE_LABELS[id],
      needsTable: TABLE_STYLES.has(id),
    })),
    itemCount: placedItems(doc).length,
    primitiveCount: session.scene.primitives.length,
    seatingStatus:
      state.lastClearances && state.lastSeatCounts
        ? {
            clearances: state.lastClearances,
            chairs: state.lastSeatCounts.chairs,
            tables: state.lastSeatCounts.tables,
          }
        : null,
    seatingBanks: state.seatingBanks.map((bank) => ({
      id: bank.id,
      label: bank.label,
      ids: [...bank.ids],
    })),
    seatingSpine: (() => {
      const spine = state.companion?.seating;
      if (!spine) return null;
      return {
        style: spine.style,
        chairName: spine.chairName,
        tableName: spine.tableName,
        focusX: spine.focusX,
        focusY: spine.focusY,
        seatSpacing: spine.seatSpacing,
        rowSpacing: spine.rowSpacing,
        front: spine.front,
        perimeter: spine.perimeter,
        aisle: spine.aisle,
        rowsPerBlock: spine.rowsPerBlock,
        centreAisle: spine.centreAisle,
        side: spine.side,
        wing: spine.wing,
        rear: spine.rear,
        frontWall: spine.frontWall,
        stagger: spine.stagger,
        splay: spine.splay,
        seatsPerTable: spine.seatsPerTable,
        optimum: spine.optimum,
        crescent: spine.crescent,
        banquetEndChairs: spine.banquetEndChairs,
        banquetRotate90: spine.banquetRotate90,
        chairsBothSides: spine.chairsBothSides,
        tablesAcross: spine.tablesAcross,
        sectionCentre: spine.sectionCentre,
        sectionWing: spine.sectionWing,
        managedIds: [...state.seatingIds],
      };
    })(),
    stage:
      state.stage && stageSolution
        ? {
            present: true,
            buildList: stageBuildList(state.stage, stageSolution),
            warnings: [...stageSolution.notes, ...stageWarnings(state.stage)],
            // The biggest level is the deck somebody means when they say "the
            // stage is forty by twenty-four", and the highest surface is the
            // number the brief asks for. Reported so the readiness check can
            // compare what was ASKED for against what is drawn — a plan with a
            // 12ft riser on it satisfies "a stage exists" and satisfies nothing
            // a general session needs.
            ...stageExtent(state.stage),
            build: structuredClone(state.stage),
            nodeIds: [...state.stageIds],
          }
        : null,
  };
}

/** The drawn stage's headline dimensions, in the units a brief is written in. */
function stageExtent(build: StageBuild): { widthFt?: number; depthFt?: number; heightIn?: number } {
  let best: { width: number; depth: number } | null = null;
  let highest = 0;
  for (const level of build.levels) {
    const area = level.width * level.depth;
    if (!best || area > best.width * best.depth) best = { width: level.width, depth: level.depth };
    if (level.height > highest) highest = level.height;
  }
  if (!best) return {};
  return {
    widthFt: Math.round((best.width / UNITS_PER_FOOT) * 10) / 10,
    depthFt: Math.round((best.depth / UNITS_PER_FOOT) * 10) / 10,
    heightIn: Math.round(highest / UNITS_PER_INCH),
  };
}

/**
 * Authored companion room when fresh, otherwise the room derived from walls.
 * Shared by seating, wall setback, and the model view.
 */
export function resolvePlanRoom(doc: RVDocument): {
  room: RoomModel;
  source: RoomSummary['source'];
  derivedDetail?: ReturnType<typeof deriveRoom>['source'];
} {
  const saved = state.companion?.rooms[0];
  const usingSaved = !!saved && saved.walls.length >= 3 && state.freshness !== 'stale';
  if (usingSaved) {
    return {
      room: saved!,
      source: state.derived ? state.derivedSource : 'companion',
    };
  }
  const derived = deriveRoom(doc);
  return {
    room: derived.room,
    source: derived.source,
    derivedDetail: derived.source,
  };
}

function describeSource(source: 'walls' | 'region' | 'extent' | 'none'): string | undefined {
  if (source === 'extent') {
    return 'No wall outline could be traced, so this is the extent of the drawing. Treat the area as an over-estimate.';
  }
  if (source === 'none') return 'This plan has no wall geometry, so it has no room outline yet.';
  return undefined;
}

export function placedItems(doc: RVDocument): PlacedItem[] {
  const library = new SpecLibrary(state.companion?.library ?? []);
  return resolveInstances(doc, library, state.companion?.overrides ?? []);
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

export interface ModelEdit {
  ok: boolean;
  reason?: string;
  created?: number[];
  /** Something worth telling the user that is not a failure. */
  note?: string;
}

/** Replaces the authored room while preserving conflict reporting and undo. */
function replaceAuthoredRoom(session: Session, room: RoomModel, units: UnitSystem): ModelEdit {
  const doc = session.loaded.document;
  // Prefer the companion's last render; if missing (opened plan, no sidecar),
  // fall back to the derived current room so Redraw replaces walls instead of stacking.
  const previous = state.rendered ?? currentRoom(doc) ?? undefined;
  // Keep ceiling / name across redraws unless the new room already sets them.
  const next: RoomModel = takePendingCeiling({
    ...room,
    name: room.name || previous?.name || 'Room',
    ceilingHeight: room.ceilingHeight ?? previous?.ceilingHeight,
  });
  const drawn = applyRoom(doc, next, previous);
  if (!drawn.ok) return { ok: false, reason: drawn.reason };

  state.rendered = next;
  setRoom(doc, next, units);
  return {
    ok: true,
    created: drawn.createdIds,
    note:
      drawn.unmatched > 0
        ? `${drawn.unmatched} wall${drawn.unmatched === 1 ? '' : 's'} from the previous room could not be found and ${
            drawn.unmatched === 1 ? 'was' : 'were'
          } left alone.`
        : undefined,
  };
}

/** Draws a rectangular room, replacing whatever this drew before. */
export function createRectangularRoom(
  session: Session,
  width: number,
  height: number,
  units: UnitSystem,
): ModelEdit {
  if (!(width > 0) || !(height > 0)) return { ok: false, reason: 'enter a width and a depth' };
  if (width > 2000 * UNITS_PER_FOOT || height > 2000 * UNITS_PER_FOOT) {
    return { ok: false, reason: 'that is larger than any room this format can hold' };
  }

  const bounds = state.rendered ? roomBounds(state.rendered) : null;
  const origin = bounds ? { x: bounds.minX, y: bounds.minY } : { x: 0, y: 0 };
  const room = rectangularRoom(width, height, state.rendered?.name ?? planName(session.loaded.document) ?? 'Room', origin);

  return replaceAuthoredRoom(session, room, units);
}

/** Draws a true circular room, replacing the previously authored outline. */
export function createCircularRoom(session: Session, diameter: number, units: UnitSystem): ModelEdit {
  if (!(diameter > 0)) return { ok: false, reason: 'enter a positive diameter' };
  if (diameter > 2000 * UNITS_PER_FOOT) {
    return { ok: false, reason: 'that is larger than any room this format can hold' };
  }

  const bounds = state.rendered ? roomBounds(state.rendered) : null;
  const origin = bounds ? { x: bounds.minX, y: bounds.minY } : { x: 0, y: 0 };
  const room = circularRoom(diameter, state.rendered?.name ?? planName(session.loaded.document) ?? 'Room', origin);
  return replaceAuthoredRoom(session, room, units);
}

/** Draws advanced New Plan geometry (L/U/stadium/rounded/curves) onto the open plan. */
export function createRoomFromSpec(session: Session, spec: NewRoomSpec, units: UnitSystem): ModelEdit {
  const name = state.rendered?.name ?? planName(session.loaded.document) ?? 'Room';
  const built = buildNewRoom(spec, name);
  if (!built.ok || !built.room) return { ok: false, reason: built.reason ?? 'that room could not be built' };
  return replaceAuthoredRoom(session, built.room, units);
}

const OUTLINE_TOLERANCE = 1;

function orientation(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function onSegment(a: Point, b: Point, point: Point): boolean {
  return (
    Math.abs(orientation(a, b, point)) <= OUTLINE_TOLERANCE &&
    point.x >= Math.min(a.x, b.x) - OUTLINE_TOLERANCE &&
    point.x <= Math.max(a.x, b.x) + OUTLINE_TOLERANCE &&
    point.y >= Math.min(a.y, b.y) - OUTLINE_TOLERANCE &&
    point.y <= Math.max(a.y, b.y) + OUTLINE_TOLERANCE
  );
}

function segmentsMeet(a: Point, b: Point, c: Point, d: Point): boolean {
  const abC = orientation(a, b, c);
  const abD = orientation(a, b, d);
  const cdA = orientation(c, d, a);
  const cdB = orientation(c, d, b);
  const abStraddles =
    (abC > OUTLINE_TOLERANCE && abD < -OUTLINE_TOLERANCE) ||
    (abC < -OUTLINE_TOLERANCE && abD > OUTLINE_TOLERANCE);
  const cdStraddles =
    (cdA > OUTLINE_TOLERANCE && cdB < -OUTLINE_TOLERANCE) ||
    (cdA < -OUTLINE_TOLERANCE && cdB > OUTLINE_TOLERANCE);
  if (abStraddles && cdStraddles) return true;
  return (
    onSegment(a, b, c) ||
    onSegment(a, b, d) ||
    onSegment(c, d, a) ||
    onSegment(c, d, b)
  );
}

function outlineCrossesItself(points: Point[]): boolean {
  for (let first = 0; first < points.length; first++) {
    const firstNext = (first + 1) % points.length;
    for (let second = first + 1; second < points.length; second++) {
      const secondNext = (second + 1) % points.length;
      // Neighbouring walls are meant to share one corner.
      if (first === second || firstNext === second || secondNext === first) continue;
      if (segmentsMeet(points[first], points[firstNext], points[second], points[secondNext])) return true;
    }
  }
  return false;
}

/** Draws a closed room from corners clicked in order on the plan. */
export function createPolygonalRoom(session: Session, input: Point[], units: UnitSystem): ModelEdit {
  if (!Array.isArray(input)) return { ok: false, reason: 'the room outline is invalid' };
  if (input.length > 512) return { ok: false, reason: 'this outline has too many corners' };

  const clean: Point[] = [];
  for (const point of input) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      return { ok: false, reason: 'every room corner needs a valid position' };
    }
    const previous = clean[clean.length - 1];
    if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) > OUTLINE_TOLERANCE) {
      clean.push({ x: point.x, y: point.y });
    }
  }
  if (
    clean.length > 1 &&
    Math.hypot(clean[0].x - clean.at(-1)!.x, clean[0].y - clean.at(-1)!.y) <= OUTLINE_TOLERANCE
  ) {
    clean.pop();
  }

  const corners = simplifyCollinear(clean, OUTLINE_TOLERANCE);
  if (corners.length < 3) return { ok: false, reason: 'click at least three different corners' };
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  if (
    Math.max(...xs) - Math.min(...xs) > 2000 * UNITS_PER_FOOT ||
    Math.max(...ys) - Math.min(...ys) > 2000 * UNITS_PER_FOOT
  ) {
    return { ok: false, reason: 'that is larger than any room this format can hold' };
  }
  if (outlineCrossesItself(corners)) {
    return { ok: false, reason: 'the room outline crosses itself. Undo a corner and trace around the edge in order' };
  }

  const room = roomFromPolygon(corners, state.rendered?.name ?? planName(session.loaded.document) ?? 'Room');
  if (roomArea(room) <= 1) return { ok: false, reason: 'the room outline does not enclose any floor' };
  return replaceAuthoredRoom(session, room, units);
}

function commitRoomEdit(
  session: Session,
  current: RoomModel,
  edited: RoomEditResult,
  units: UnitSystem,
): ModelEdit {
  if (!edited.ok || !edited.room) return { ok: false, reason: edited.reason };
  const doc = session.loaded.document;
  const drawn = applyRoom(doc, edited.room, state.rendered ?? current);
  if (!drawn.ok) return { ok: false, reason: drawn.reason };
  state.rendered = edited.room;
  setRoom(doc, edited.room, units);
  return {
    ok: true,
    created: drawn.createdIds,
    note:
      drawn.unmatched > 0
        ? `${drawn.unmatched} wall${drawn.unmatched === 1 ? '' : 's'} from the previous room could not be found and ${
            drawn.unmatched === 1 ? 'was' : 'were'
          } left alone.`
        : undefined,
  };
}

/** Moves one outline corner and stretches its adjoining plot lines. */
export function moveRoomCorner(
  session: Session,
  index: number,
  x: number,
  y: number,
  units: UnitSystem,
): ModelEdit {
  const room = currentRoom(session.loaded.document);
  if (!room) return { ok: false, reason: 'there is no room to adjust yet' };
  return commitRoomEdit(session, room, moveCorner(room, index, { x, y }), units);
}

/** Splits one wall at its midpoint, adding a corner and another plot line. */
export function addRoomCorner(session: Session, wallIndex: number, units: UnitSystem): ModelEdit {
  const room = currentRoom(session.loaded.document);
  if (!room) return { ok: false, reason: 'there is no room to adjust yet' };
  return commitRoomEdit(session, room, addCorner(room, wallIndex), units);
}

/** Removes one corner and joins its neighbouring plot lines. */
export function removeRoomCorner(session: Session, index: number, units: UnitSystem): ModelEdit {
  const room = currentRoom(session.loaded.document);
  if (!room) return { ok: false, reason: 'there is no room to adjust yet' };
  return commitRoomEdit(session, room, removeCorner(room, index), units);
}

/** Trims the adjoining walls and inserts a tangent rounded corner. */
export function roundRoomCorner(session: Session, index: number, radius: number, units: UnitSystem): ModelEdit {
  const room = currentRoom(session.loaded.document);
  if (!room) return { ok: false, reason: 'there is no room to adjust yet' };
  return commitRoomEdit(session, room, roundCorner(room, index, radius), units);
}

/** Applies one consistent radius to every sharp corner in the outline. */
export function roundAllRoomCorners(session: Session, radius: number, units: UnitSystem): ModelEdit {
  const room = currentRoom(session.loaded.document);
  if (!room) return { ok: false, reason: 'there is no room to adjust yet' };
  return commitRoomEdit(session, room, roundAllCorners(room, radius), units);
}

/** Adds or cuts a rectangle from the current room. */
export function reshapeRoom(
  session: Session,
  op: 'union' | 'difference',
  x: number,
  y: number,
  width: number,
  height: number,
  units: UnitSystem,
): ModelEdit {
  const doc = session.loaded.document;
  const room = currentRoom(doc);
  if (!room) return { ok: false, reason: 'there is no room to change yet' };
  if (!(width > 0) || !(height > 0)) return { ok: false, reason: 'enter a width and a depth' };

  const combined = combineRooms(room, rectRoom(x, y, width, height), op);
  if (!combined.ok || !combined.room) return { ok: false, reason: combined.reason };

  const drawn = applyRoom(doc, combined.room, state.rendered ?? room);
  if (!drawn.ok) return { ok: false, reason: drawn.reason };

  state.rendered = combined.room;
  setRoom(doc, combined.room, units);
  return { ok: true, created: drawn.createdIds };
}

/** How a wall curve is measured when authoring from the Room panel. */
export type RoomCurveMethod = 'radius' | 'sagitta' | 'angle' | 'arc-length';

/** Bows one wall. Pass value 0 (any method) to straighten. */
export function curveRoomWall(
  session: Session,
  wallIndex: number,
  value: number,
  units: UnitSystem,
  options: { major?: boolean; method?: RoomCurveMethod; outward?: boolean } = {},
): ModelEdit {
  const doc = session.loaded.document;
  const room = currentRoom(doc);
  if (!room) return { ok: false, reason: 'there is no room to change yet' };

  let curved;
  if (!value || !Number.isFinite(value)) {
    curved = curveWall(room, wallIndex, 0);
  } else {
    const method = options.method ?? 'radius';
    const direction = options.outward ? 1 : -1;
    if (method === 'radius') {
      curved = setWallRadius(room, wallIndex, direction * Math.abs(value), options.major === true);
    } else if (method === 'sagitta') {
      curved = setWallSagitta(room, wallIndex, direction * Math.abs(value));
    } else if (method === 'angle') {
      curved = setWallAngle(room, wallIndex, direction * Math.abs(value));
    } else {
      curved = setWallArcLength(room, wallIndex, Math.abs(value));
      if (curved.ok && curved.room) {
        const bulge = curved.room.walls[wallIndex]?.bulge ?? 0;
        curved = curveWall(curved.room, wallIndex, direction * Math.abs(bulge));
      }
    }
  }
  if (!curved.ok || !curved.room) return { ok: false, reason: curved.reason };

  const drawn = applyRoom(doc, curved.room, state.rendered ?? room);
  if (!drawn.ok) return { ok: false, reason: drawn.reason };

  state.rendered = curved.room;
  setRoom(doc, curved.room, units);
  return {
    ok: true,
    created: drawn.createdIds,
    note:
      drawn.unmatched > 0
        ? `${drawn.unmatched} wall${drawn.unmatched === 1 ? '' : 's'} from the previous room could not be found and ${
            drawn.unmatched === 1 ? 'was' : 'were'
          } left alone.`
        : undefined,
  };
}

/**
 * Bows a wall so the arc passes through a plan point (canvas drag handle).
 * Direction cannot invert relative to the handle — the curve must hit it.
 */
export function curveRoomWallThrough(
  session: Session,
  wallIndex: number,
  through: { x: number; y: number },
  units: UnitSystem,
): ModelEdit {
  const doc = session.loaded.document;
  const room = currentRoom(doc);
  if (!room) return { ok: false, reason: 'there is no room to change yet' };
  if (!Number.isFinite(through.x) || !Number.isFinite(through.y)) {
    return { ok: false, reason: 'that curve point is not valid' };
  }

  const target = room.walls[wallIndex];
  if (!target) return { ok: false, reason: 'no such wall' };
  // Keep canvas through-points on the minor arc unless the panel asks for major.
  const chord = Math.hypot(target.end.x - target.start.x, target.end.y - target.start.y);
  const mid = { x: (target.start.x + target.end.x) / 2, y: (target.start.y + target.end.y) / 2 };
  const dx = target.end.x - target.start.x;
  const dy = target.end.y - target.start.y;
  const nx = chord > 0 ? dy / chord : 0;
  const ny = chord > 0 ? -dx / chord : 0;
  const sag = (through.x - mid.x) * nx + (through.y - mid.y) * ny;
  const maxSag = Math.max(0, chord / 2 - 1);
  const clamped =
    Math.abs(sag) > maxSag && maxSag > 0
      ? { x: mid.x + nx * Math.sign(sag) * maxSag, y: mid.y + ny * Math.sign(sag) * maxSag }
      : through;

  const curved = fitWallThroughPoint(room, wallIndex, clamped);
  if (!curved.ok || !curved.room) return { ok: false, reason: curved.reason };

  const drawn = applyRoom(doc, curved.room, state.rendered ?? room);
  if (!drawn.ok) return { ok: false, reason: drawn.reason };

  state.rendered = curved.room;
  setRoom(doc, curved.room, units);
  return {
    ok: true,
    created: drawn.createdIds,
    note:
      drawn.unmatched > 0
        ? `${drawn.unmatched} wall${drawn.unmatched === 1 ? '' : 's'} from the previous room could not be found and ${
            drawn.unmatched === 1 ? 'was' : 'were'
          } left alone.`
        : undefined,
  };
}

/** Sets one wall's length, keeping its start corner fixed. */
export function lengthenRoomWall(session: Session, wallIndex: number, length: number, units: UnitSystem): ModelEdit {
  const doc = session.loaded.document;
  const room = currentRoom(doc);
  if (!room) return { ok: false, reason: 'there is no room to change yet' };

  const next = setWallLength(room, wallIndex, length);
  if (!next.ok || !next.room) return { ok: false, reason: next.reason };

  const drawn = applyRoom(doc, next.room, state.rendered ?? room);
  if (!drawn.ok) return { ok: false, reason: drawn.reason };

  state.rendered = next.room;
  setRoom(doc, next.room, units);
  return { ok: true, created: drawn.createdIds };
}

/**
 * Pushes or pulls one straight wall perpendicular to itself.
 * Positive distance grows the room (outward for a CCW outline).
 */
export function offsetRoomWall(
  session: Session,
  wallIndex: number,
  distance: number,
  units: UnitSystem,
): ModelEdit {
  const doc = session.loaded.document;
  const room = currentRoom(doc);
  if (!room) return { ok: false, reason: 'there is no room to change yet' };

  const next = offsetWall(room, wallIndex, distance);
  if (!next.ok || !next.room) return { ok: false, reason: next.reason };

  const drawn = applyRoom(doc, next.room, state.rendered ?? room);
  if (!drawn.ok) return { ok: false, reason: drawn.reason };

  state.rendered = next.room;
  setRoom(doc, next.room, units);
  return { ok: true, created: drawn.createdIds };
}

/** Dimensions every wall of the room. */
export function dimensionTheRoom(
  session: Session,
  units: UnitSystem,
  options: { corners?: boolean } = {},
): ModelEdit {
  const doc = session.loaded.document;
  const room = currentRoom(doc);
  if (!room) return { ok: false, reason: 'there is no room outline to dimension' };

  const drawings = [...dimensionRoomDrawings(room, units)];

  /*
   * Corner angles, for a room that is not square.
   *
   * `dimensionCorners` skips the 90-degree corners on its own, because a right
   * angle is the assumption and annotating it is noise. What is left is the
   * information a carpenter actually needs off the drawing: the splay on an
   * angled house, the cut on a canted wall.
   */
  if (options.corners) drawings.push(...dimensionCorners(room));

  if (!drawings.length) return { ok: false, reason: 'this room has no walls to dimension' };

  const drawn = renderDimensions(doc, drawings, defaultColor('measurements'));
  if (!drawn.ok) return { ok: false, reason: drawn.reason, created: drawn.created };
  return { ok: true, created: drawn.created, note: `${drawings.length} dimensions added.` };
}

/** How a single wall can be called out. */
export type WallDimensionKind = 'radius' | 'diameter' | 'arc' | 'length' | 'angle';

/**
 * Dimensions one wall the way a drafter would call it out.
 *
 * A curved wall has three legitimate readings and they are not
 * interchangeable: a rigger wants the radius, a fabricator wants the diameter,
 * and whoever is buying the drape wants the arc length. The room's automatic
 * pass picks radius because it has to pick one; this is how a user asks for
 * the other two, or for the angle at a corner.
 */
export function dimensionOneWall(
  session: Session,
  index: number,
  kind: WallDimensionKind,
  units: UnitSystem,
): ModelEdit {
  const doc = session.loaded.document;
  const room = currentRoom(doc);
  if (!room) return { ok: false, reason: 'there is no room outline to dimension' };

  const wall = room.walls[index];
  if (!wall) return { ok: false, reason: 'that wall is no longer part of the room' };

  let drawing: DimensionDrawing | null = null;

  if (kind === 'angle') {
    const incoming = room.walls[(index - 1 + room.walls.length) % room.walls.length];
    if (!incoming) return { ok: false, reason: 'that corner has no incoming wall' };
    if (incoming.bulge || wall.bulge) {
      return { ok: false, reason: 'an angle needs two straight walls meeting at the corner' };
    }
    // Ask for THIS corner rather than filtering the whole-room pass, which
    // would hand back whichever angled corner happened to come first — and
    // which deliberately drops right angles. A user pointing at one corner has
    // said what they want, so a square corner gets its 90 drawn.
    drawing = angleDimension(wall.start, incoming.start, wall.end);
    if (!drawing) return { ok: false, reason: 'that corner has no measurable angle' };
  } else if (kind === 'radius' || kind === 'diameter' || kind === 'arc') {
    if (!wall.bulge) return { ok: false, reason: 'that wall is straight — use a length dimension' };
    drawing =
      kind === 'radius'
        ? radiusDimension(wall, units)
        : kind === 'diameter'
          ? diameterDimension(wall, units)
          : arcDimension(wall, units);
  } else {
    const straight = dimensionRoomDrawings({ ...room, walls: [wall] }, units);
    drawing = straight[0] ?? null;
  }

  if (!drawing) return { ok: false, reason: 'that wall could not be dimensioned' };

  const drawn = renderDimensions(doc, [drawing], defaultColor('measurements'));
  if (!drawn.ok) return { ok: false, reason: drawn.reason, created: drawn.created };
  return { ok: true, created: drawn.created, note: `${drawing.text} added.` };
}

// ---------------------------------------------------------------------------
// Seating
// ---------------------------------------------------------------------------

export interface SeatingRequestView {
  style: SeatingStyle;
  focusX: number;
  focusY: number;
  /** Selected catalogue assets, so preview math uses their real footprints. */
  chairName?: string;
  tableName?: string;
  /** Inventory footprints in logical units — beat name parsing and defaults. */
  chairWidth?: number;
  chairDepth?: number;
  tableWidth?: number;
  tableDepth?: number;
  seatSpacing?: number;
  rowSpacing?: number;
  front?: number;
  perimeter?: number;
  aisle?: number;
  rowsPerBlock?: number;
  centreAisle?: number;
  side?: number;
  wing?: number;
  rear?: number;
  frontWall?: number;
  stagger?: boolean;
  splay?: number;
  tableDiameter?: number;
  seatsPerTable?: number;
  maxSeats?: number;
  /** Prefer denser packing within clearances. */
  optimum?: boolean;
  /** Crescent open-side for round layouts (also available as a style). */
  crescent?: boolean;
  banquetEndChairs?: boolean;
  banquetRotate90?: boolean;
  chairsBothSides?: boolean;
  tablesAcross?: number;
  /** Seats/tables across the centre bank when sectioning is on. */
  sectionCentre?: number;
  /** Seats/tables across each wing when sectioning is on. */
  sectionWing?: number;
  /** Keep managed seating and add this solution as another independent bank. */
  append?: boolean;
}

interface FurnitureFootprint {
  width: number;
  depth: number;
}

function dimensionToken(token: string): number | null {
  const cleaned = token.trim().toLowerCase();
  const value = Number.parseFloat(cleaned);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (/\b(?:ft|feet|foot)\b|'/.test(cleaned)) return value * UNITS_PER_FOOT;
  if (/\b(?:cm|centimet)/.test(cleaned)) return value * 3.937007874;
  if (/\b(?:mm|millimet)/.test(cleaned)) return value * 0.3937007874;
  if (/\b(?:m|metre|meter)\b/.test(cleaned) && !/mm|cm/.test(cleaned)) return value * 393.7007874;
  return value * UNITS_PER_INCH;
}

/** Best available footprint: the actual plan symbol first, then its trade name. */
function furnitureFootprint(session: Session, name: string | undefined, kind: 'chair' | 'table'): FurnitureFootprint {
  const fallback = kind === 'chair' ? 18 * UNITS_PER_INCH : 60 * UNITS_PER_INCH;
  if (!name?.trim()) return { width: fallback, depth: fallback };

  const actual = placedItems(session.loaded.document).find(
    (item) => item.name.localeCompare(name, undefined, { sensitivity: 'base' }) === 0 && item.width > 0 && item.depth > 0,
  );
  if (actual) return { width: actual.width, depth: actual.depth };

  const pair = name.match(
    /(\d+(?:\.\d+)?\s*(?:ft|feet|foot|in|inch(?:es)?|cm|mm|m|['"])?)[ \t]*[x×][ \t]*(\d+(?:\.\d+)?\s*(?:ft|feet|foot|in|inch(?:es)?|cm|mm|m|['"])?)/i,
  );
  if (pair) {
    const width = dimensionToken(pair[1]!);
    const depth = dimensionToken(pair[2]!);
    if (width && depth) return { width, depth };
  }

  if (kind === 'table' && /\bround\b/i.test(name)) {
    const diameter = name.match(/\bround\s*[-–—:]?\s*(\d+(?:\.\d+)?)\s*(?:in|inch(?:es)?|["”])?/i);
    const parsed = diameter ? dimensionToken(`${diameter[1]}in`) : null;
    if (parsed) return { width: parsed, depth: parsed };
  }
  return { width: fallback, depth: fallback };
}

/** Ground-level objects already on the drawing are unavailable floor. */
function placedObjectReservations(session: Session, append: boolean): SeatingPlan['reserved'] {
  const replacing = append ? new Set<number>() : new Set(state.seatingIds);
  return placedItems(session.loaded.document)
    .filter((item) => !replacing.has(item.nodeId))
    .filter((item) => item.width > 0 && item.depth > 0)
    // Overhead truss and flown fixtures do not consume seating floor.
    .filter((item) => item.spec.obstacle || item.elevation < 7 * UNITS_PER_FOOT)
    .map((item) => {
      const margin = item.spec.clearance ?? 0;
      return {
        x: item.x - item.width / 2 - margin,
        y: item.y - item.depth / 2 - margin,
        width: item.width + margin * 2,
        height: item.depth + margin * 2,
        label: item.name,
      };
    });
}

function planFrom(session: Session, request: SeatingRequestView): SeatingPlan {
  const plan = createSeatingPlan(request.style, { x: request.focusX, y: request.focusY });
  const chairFootprint = furnitureFootprint(session, request.chairName, 'chair');
  const tableFootprint = furnitureFootprint(session, request.tableName, 'table');
  // Inventory sizes from the renderer/main enricher win over plan/name guesses.
  plan.chairWidth =
    request.chairWidth && request.chairWidth > 0 ? request.chairWidth : chairFootprint.width;
  plan.chairDepth =
    request.chairDepth && request.chairDepth > 0 ? request.chairDepth : chairFootprint.depth;
  plan.tableWidth =
    request.tableWidth && request.tableWidth > 0 ? request.tableWidth : tableFootprint.width;
  plan.tableDepth =
    request.tableDepth && request.tableDepth > 0 ? request.tableDepth : tableFootprint.depth;
  if (request.seatSpacing && request.seatSpacing > 0) plan.seatSpacing = request.seatSpacing;
  if (request.rowSpacing && request.rowSpacing > 0) plan.rowSpacing = request.rowSpacing;
  if (request.front != null) plan.clearances.front = Math.max(0, request.front);
  if (request.perimeter != null) plan.clearances.perimeter = Math.max(0, request.perimeter);
  if (request.aisle != null) plan.clearances.aisle = Math.max(0, request.aisle);
  if (request.rowsPerBlock != null) plan.clearances.rowsPerBlock = Math.max(0, Math.floor(request.rowsPerBlock));
  if (request.centreAisle != null) plan.clearances.centreAisle = Math.max(0, request.centreAisle);
  if (request.side != null) plan.clearances.side = Math.max(0, request.side);
  if (request.wing != null) plan.clearances.wing = Math.max(0, request.wing);
  if (request.rear != null) plan.clearances.rear = Math.max(0, request.rear);
  if (request.frontWall != null) plan.clearances.frontWall = Math.max(0, request.frontWall);
  if (request.stagger != null) plan.stagger = request.stagger;
  if (request.tableDiameter && request.tableDiameter > 0) plan.tableDiameter = request.tableDiameter;
  else if (request.tableName && /\bround\b/i.test(request.tableName)) {
    plan.tableDiameter = Math.max(plan.tableWidth ?? 0, plan.tableDepth ?? 0);
  }
  if (request.seatsPerTable && request.seatsPerTable > 0) plan.seatsPerTable = request.seatsPerTable;
  if (request.maxSeats && request.maxSeats > 0) plan.maxSeats = request.maxSeats;
  if (request.optimum != null) plan.optimum = request.optimum;
  if (request.crescent != null) plan.crescent = request.crescent;
  if (!plan.banquet) plan.banquet = { stagger: 'none', endChairs: 0, rotate90: false };
  if (request.banquetEndChairs != null) plan.banquet.endChairs = request.banquetEndChairs ? 2 : 0;
  if (request.banquetRotate90 != null) plan.banquet.rotate90 = request.banquetRotate90;
  if (request.stagger) plan.banquet.stagger = 'half';
  if (!plan.block) plan.block = { chairsBothSides: false, tablesAcross: 0 };
  if (request.chairsBothSides != null) plan.block.chairsBothSides = request.chairsBothSides;
  if (request.tablesAcross != null && request.tablesAcross > 0) {
    plan.block.tablesAcross = Math.floor(request.tablesAcross);
  }
  if (request.sectionCentre != null || request.sectionWing != null) {
    plan.sectioning = {
      enabled: true,
      centre: request.sectionCentre != null && request.sectionCentre > 0 ? Math.floor(request.sectionCentre) : 8,
      wing: request.sectionWing != null && request.sectionWing > 0 ? Math.floor(request.sectionWing) : 4,
    };
  }

  if (request.splay && Math.abs(request.splay) > 0.5) {
    plan.sections = [
      { splay: -Math.abs(request.splay), gap: 2 * UNITS_PER_FOOT },
      { splay: 0, gap: 0 },
      { splay: Math.abs(request.splay), gap: 2 * UNITS_PER_FOOT },
    ];
  }

  // A stage and every other ground-level object already on the drawing take
  // their real footprints out of the available seating floor.
  plan.reserved = placedObjectReservations(session, request.append === true);
  if (state.stage) plan.reserved.push(...stageReservedAreas(state.stage));
  return plan;
}

export interface SeatingPreview {
  seats: number;
  tables: number;
  rows: number;
  dropped: number;
  notes: string[];
  /** Room ceiling at current clearances (solver without maxSeats cap). */
  capacity?: {
    maxTables: number;
    maxSeats: number;
    summary: string | null;
  };
  clearances: {
    front: number;
    side: number;
    wing: number;
    rear: number;
    centreAisle: number;
    perimeter: number;
    aisle: number;
    frontWall: number;
  };
}

/** Solves without drawing, so the panel can show the count as sliders move. */
export function previewSeating(session: Session, request: SeatingRequestView): SeatingPreview {
  const room = currentRoom(session.loaded.document);
  const emptyClearances = {
    front: 0,
    side: 0,
    wing: 0,
    rear: 0,
    centreAisle: 0,
    perimeter: 0,
    aisle: 0,
    frontWall: 0,
  };
  if (!room) {
    return {
      seats: 0,
      tables: 0,
      rows: 0,
      dropped: 0,
      notes: ['This plan has no room outline yet.'],
      clearances: emptyClearances,
    };
  }

  const plan = planFrom(session, request);
  const solution = plan.optimum ? solveOptimum(plan, room) : solveSeating(plan, room);
  const capacity = estimateLayoutCapacity(plan, room, {
    seats: solution.seats.length,
    tables: solution.tables.length,
    dropped: solution.dropped,
  });
  // Preview must not write shared plan-model state — rapid slider updates would
  // race applySeating / planModelView seatingStatus. Return clearances locally.
  const clearances = {
    front: plan.clearances.front,
    side: plan.clearances.side,
    wing: plan.clearances.wing,
    rear: plan.clearances.rear,
    centreAisle: plan.clearances.centreAisle,
    perimeter: plan.clearances.perimeter,
    aisle: plan.clearances.aisle,
    frontWall: plan.clearances.frontWall,
  };
  return {
    seats: solution.seats.length,
    tables: solution.tables.length,
    rows: solution.rowCount,
    dropped: solution.dropped,
    notes: solution.notes,
    capacity: {
      maxTables: capacity.maxTables,
      maxSeats: capacity.maxSeats,
      summary: capacity.summary,
    },
    clearances,
  };
}

/** Draws a seating layout, replacing managed seating or adding another bank. */
export function applySeating(
  session: Session,
  request: SeatingRequestView,
  chair: string,
  table?: string,
): ModelEdit {
  const doc = session.loaded.document;
  const room = currentRoom(doc);
  if (!room) return { ok: false, reason: 'draw or trace a room outline first' };
  if (!chair.trim()) return { ok: false, reason: 'choose a chair to place' };

  const plan = planFrom(session, { ...request, chairName: chair, tableName: table ?? request.tableName });
  const solution: SeatingSolution = plan.optimum ? solveOptimum(plan, room) : solveSeating(plan, room);
  if (!solution.seats.length && !solution.tables.length) {
    return { ok: false, reason: 'that layout does not fit in this room' };
  }
  if (solution.tables.length && !table?.trim()) {
    return { ok: false, reason: 'this layout needs a table as well as a chair' };
  }

  const append = request.append === true;
  const drawn = renderSeating(
    doc,
    indexDocument(doc),
    solution,
    {
      chair,
      table,
      chairWidth: plan.chairWidth,
      chairDepth: plan.chairDepth,
    },
    append ? [] : state.seatingIds,
  );
  if (!drawn.ok) return { ok: false, reason: drawn.reason, created: drawn.created };

  state.seatingIds = append ? [...state.seatingIds, ...drawn.created] : drawn.created;
  const bankLabel = STYLE_LABELS[request.style] ?? request.style ?? 'Seating';
  const bank = {
    id: `bank-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label: append
      ? `${bankLabel} ${state.seatingBanks.length + 1}`
      : bankLabel,
    ids: [...(drawn.created ?? [])],
  };
  state.seatingBanks = append ? [...state.seatingBanks, bank] : [bank];
  const previousPlaced = append ? state.placedSeatCounts : null;
  state.placedSeatCounts = {
    chairs: (previousPlaced?.chairs ?? 0) + solution.seats.length,
    tables: (previousPlaced?.tables ?? 0) + solution.tables.length,
  };
  state.lastClearances = {
    front: plan.clearances.front,
    side: plan.clearances.side,
    wing: plan.clearances.wing,
    rear: plan.clearances.rear,
    centreAisle: plan.clearances.centreAisle,
    perimeter: plan.clearances.perimeter,
    aisle: plan.clearances.aisle,
    frontWall: plan.clearances.frontWall,
  };
  state.lastSeatCounts = { ...state.placedSeatCounts };
  persistSeatingSpine(doc, request, chair, table);
  const notes = [...solution.notes];
  if (drawn.removed) notes.unshift(`Replaced the previous layout (${drawn.removed} items).`);
  else if (append) notes.unshift(`Added a seating section (${drawn.chairs} chairs${drawn.tables ? `, ${drawn.tables} tables` : ''}).`);
  return { ok: true, created: drawn.created, note: notes.join(' ') || undefined };
}

// ---------------------------------------------------------------------------
// Stage
// ---------------------------------------------------------------------------

export function addStage(
  session: Session,
  x: number,
  y: number,
  width: number,
  depth: number,
  height: number,
  options?: {
    /** Second tier behind the front deck (tiered house-riser builds). */
    back?: { depth: number; height: number };
    /** Which edges get stair units. Default: front for single, left+right for tiered. */
    stairs?: Array<'front' | 'back' | 'left' | 'right'>;
    /**
     * Every level front to back, when there are more than two.
     *
     * Supersedes `depth`/`height`/`back` when given. Those stay because a
     * single deck and a house-riser pair are still the two commonest builds
     * and neither should have to be described as a list.
     */
    levels?: Array<{ depth: number; height: number; label?: string }>;
    /** Edges that get an accessible ramp. */
    ramps?: Array<'front' | 'back' | 'left' | 'right'>;
    /** Edges that get a guardrail. */
    rails?: Array<'front' | 'back' | 'left' | 'right'>;
    /** Force a stock deck size, by its label in `DECK_SIZES`. */
    deckSize?: string;
    /** Skirt the visible edges. Defaults on. */
    skirted?: boolean;
  },
): ModelEdit & { buildList?: Array<{ item: string; quantity: number; detail?: string }>; warnings?: string[] } {
  const levelSpecs = options?.levels?.filter((l) => l.depth > 0) ?? [];
  if (!(width > 0)) return { ok: false, reason: 'enter a stage width' };
  if (!levelSpecs.length && !(depth > 0)) return { ok: false, reason: 'enter a stage width and depth' };

  const doc = session.loaded.document;
  const stairEdges =
    options?.stairs ??
    (options?.back ? (['left', 'right'] as const) : (['front'] as const));

  const build = levelSpecs.length
    ? multiLevelStage(x, y, width, levelSpecs, {
        stairEdges: [...stairEdges],
        rampEdges: options?.ramps ?? [],
        railEdges: options?.rails ?? [],
        preferredDeck: options?.deckSize,
        skirted: options?.skirted,
      })
    : options?.back
      ? tieredStage(
          x,
          y,
          width,
          { depth, height },
          { depth: options.back.depth, height: options.back.height },
          [...stairEdges],
        )
      : simpleStage(x, y, width, depth, height, 'Stage', [...stairEdges]);

  // The single- and two-level builders predate ramps, rails and forced deck
  // sizes, so those are applied on top rather than duplicated into each.
  if (!levelSpecs.length) {
    if (options?.deckSize) build.preferredDeck = options.deckSize;
    if (options?.skirted === false) build.skirted = false;
    const tallest = build.levels.reduce(
      (best, level, index) => (level.height > (build.levels[best]?.height ?? 0) ? index : best),
      0,
    );
    const target = build.levels[tallest];
    if (target) {
      const along = (edge: 'front' | 'back' | 'left' | 'right') =>
        edge === 'left' || edge === 'right' ? target.depth : target.width;
      for (const edge of options?.ramps ?? []) {
        build.ramps.push({
          id: `ramp-${edge}-${build.ramps.length}`,
          level: tallest,
          edge,
          offset: Math.max(0, along(edge) / 2 - 2 * UNITS_PER_FOOT),
          width: 4 * UNITS_PER_FOOT,
          slope: 12,
          handrail: target.height > 30 * UNITS_PER_INCH,
        });
      }
      for (const edge of options?.rails ?? []) {
        build.rails.push({
          id: `rail-${edge}-${build.rails.length}`,
          level: tallest,
          edge,
          length: 0,
          offset: 0,
        });
      }
    }
  }
  const solution = solveStage(build);
  if (!solution.decks.length) return { ok: false, reason: 'no stock deck fits a stage that size' };

  // Drawn as one placed shape whose outline is the footprint plus every deck
  // and stair tread, so the crew can see the build while the stage stays a
  // single object that can be selected, moved and counted like anything else.
  const levels = build.levels;
  const minX = Math.min(...levels.map((l) => l.x));
  const minY = Math.min(...levels.map((l) => l.y));
  const maxX = Math.max(...levels.map((l) => l.x + l.width));
  const maxY = Math.max(...levels.map((l) => l.y + l.depth));
  const centre = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  const rect = (rx: number, ry: number, rw: number, rd: number) => [
    { x: rx - centre.x, y: ry - centre.y },
    { x: rx + rw - centre.x, y: ry - centre.y },
    { x: rx + rw - centre.x, y: ry + rd - centre.y },
    { x: rx - centre.x, y: ry + rd - centre.y },
    { x: rx - centre.x, y: ry - centre.y },
  ];

  const footprint = levels.map((l) => rect(l.x, l.y, l.width, l.depth));
  const decks = solution.decks.map((d) => rect(d.x, d.y, d.width, d.depth));
  const outline = [...footprint, ...decks];
  const totalDepth = maxY - minY;
  const name = options?.back
    ? `Tiered stage ${(width / UNITS_PER_FOOT).toFixed(0)}' x ${(totalDepth / UNITS_PER_FOOT).toFixed(0)}'`
    : `Stage ${(width / UNITS_PER_FOOT).toFixed(0)}' x ${(depth / UNITS_PER_FOOT).toFixed(0)}' x ${(height / 10).toFixed(0)}"`;

  const shape = createShape(doc, { name, x: centre.x, y: centre.y, outline });
  if (!shape.ok || !shape.node) return { ok: false, reason: shape.reason };

  const host = planBody(doc);
  const added = host ? appendChild(doc, host, shape.node) : addRoot(doc, shape.node);
  if (!added.ok) return { ok: false, reason: added.reason };

  const created = [shape.node.id];

  // Stairs stay a sibling so the stage still measures as its deck footprint
  // (resize / inventory counts stay honest). They are linked in the editor so
  // move / delete / duplicate keep the pair together.
  const stairPolys = stairDeckOutlines(build);
  if (stairPolys.length) {
    const xs = stairPolys.flatMap((poly) => poly.map((p) => p.x));
    const ys = stairPolys.flatMap((poly) => poly.map((p) => p.y));
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const local = stairPolys.map((poly) => poly.map((p) => ({ x: p.x - cx, y: p.y - cy })));
    const stair = createShape(doc, {
      name: `Stairs · ${name}`,
      x: cx,
      y: cy,
      outline: local,
    });
    if (stair.ok && stair.node) {
      const placed = host ? appendChild(doc, host, stair.node) : addRoot(doc, stair.node);
      if (placed.ok) created.push(stair.node.id);
    }
  }

  state.stage = build;
  state.stageIds = [...created];
  if (!state.companion) state.companion = createCompanion(doc, 'imperial');
  state.companion.stage = structuredClone(build);
  return {
    ok: true,
    created,
    buildList: stageBuildList(build, solution),
    warnings: [...solution.notes, ...stageWarnings(build)],
    note: `${solution.decks.length} decks${build.stairs.length ? `, ${build.stairs.length} stair unit${build.stairs.length === 1 ? '' : 's'}` : ''}.`,
  };
}

export function clearStage(): void {
  state.stage = null;
  state.stageIds = [];
  if (state.companion) delete state.companion.stage;
}

/** Ids of the last built stage + stairs (empty if none / unknown). */
export function stageNodeIds(): number[] {
  return [...state.stageIds];
}

/** Current stage build for Edit stage, if any. */
export function currentStageBuild(): StageBuild | null {
  return state.stage ? structuredClone(state.stage) : null;
}

/**
 * Elevations for DXF INSERT Z — companion overrides / inferred specs, with
 * stage deck height applied to stage / stair shapes.
 */
export function placementElevations(session: Session): Map<string, number> {
  const items = placedItems(session.loaded.document);
  const map = new Map<string, number>();
  const stageTop = state.stage
    ? Math.max(0, ...state.stage.levels.map((level) => level.height))
    : 0;
  for (const item of items) {
    let elev = item.elevation;
    if (stageTop > 0 && /\b(stage|riser|deck|platform|stair)/i.test(item.name)) {
      elev = Math.max(elev, stageTop);
    }
    if (elev > 0) map.set(item.key, elev);
  }
  return map;
}

/** Writes a per-placement elevation (AFF) into the companion overrides. */
export function setInstanceElevation(
  session: Session,
  key: string,
  elevation: number | null,
  units: UnitSystem,
): ModelEdit {
  const doc = session.loaded.document;
  if (!state.companion) state.companion = createCompanion(doc, units);
  const trimmed = key.trim();
  if (!trimmed) return { ok: false, reason: 'no placement selected' };
  // Keep the item's other overrides (label, layer, aim); change only the height.
  const prior = state.companion.overrides.find((o) => o.key === trimmed);
  const next = state.companion.overrides.filter((o) => o.key !== trimmed);
  const merged: InstanceOverride = { ...(prior ?? {}), key: trimmed };
  if (elevation != null && elevation >= 0) merged.elevation = elevation;
  else delete merged.elevation;
  if (Object.keys(merged).some((k) => k !== 'key' && merged[k as keyof InstanceOverride] != null)) next.push(merged);
  state.companion.overrides = next;
  return {
    ok: true,
    note:
      elevation != null && elevation >= 0
        ? `Height set to ${(elevation / UNITS_PER_FOOT).toFixed(2)} ft above floor`
        : 'Height cleared',
  };
}

/**
 * Heights the user set by hand (the companion overrides), by item id. The 3D
 * view lifts these items to the height; items without one keep standing on
 * the floor or on the deck under them.
 */
export function elevationOverrides(session: Session): Array<{ id: number; elevation: number }> {
  const overrides = state.companion?.overrides ?? [];
  if (!overrides.length) return [];
  const byKey = new Map<string, number>();
  for (const o of overrides) if (o.elevation != null && o.elevation >= 0) byKey.set(o.key, o.elevation);
  if (!byKey.size) return [];
  const out: Array<{ id: number; elevation: number }> = [];
  for (const item of placedItems(session.loaded.document)) {
    const elevation = byKey.get(item.key);
    if (elevation != null) out.push({ id: item.nodeId, elevation });
  }
  return out;
}

/**
 * Sets one height (above floor) on several placed items at once, so a lift in
 * the 3D view is one undo step however many items are selected. `null`
 * clears the hand-set height.
 */
export function setElevations(
  session: Session,
  ids: number[],
  elevation: number | null,
  units: UnitSystem,
): ModelEdit {
  const wanted = new Set(ids);
  const keys = placedItems(session.loaded.document)
    .filter((item) => wanted.has(item.nodeId))
    .map((item) => item.key);
  if (!keys.length) return { ok: false, reason: 'nothing selected can take a height' };
  let last: ModelEdit = { ok: true };
  for (const key of keys) {
    last = setInstanceElevation(session, key, elevation, units);
    if (!last.ok) return last;
  }
  return keys.length === 1 ? last : { ok: true, note: `${last.note ?? 'Height set'} · ${keys.length} items` };
}

/**
 * Hand-set overrides (height, aim, label) are keyed by an item's name and
 * position, so moving it would strand them. Note each overridden item's key
 * before an edit and call rekeyOverrides after it, so they follow the item.
 */
export function overrideKeysById(session: Session): Map<number, string> | null {
  const keys = new Set((state.companion?.overrides ?? []).map((o) => o.key));
  if (!keys.size) return null;
  const out = new Map<number, string>();
  for (const item of placedItems(session.loaded.document)) if (keys.has(item.key)) out.set(item.nodeId, item.key);
  return out.size ? out : null;
}

export function rekeyOverrides(session: Session, before: Map<number, string>): number {
  const companion = state.companion;
  if (!companion) return 0;
  const now = new Map(placedItems(session.loaded.document).map((item) => [item.nodeId, item.key] as const));
  let moved = 0;
  for (const [id, oldKey] of before) {
    const newKey = now.get(id);
    if (!newKey || newKey === oldKey) continue;
    const override = companion.overrides.find((o) => o.key === oldKey);
    if (!override) continue;
    companion.overrides = companion.overrides.filter((o) => o.key !== newKey);
    override.key = newKey;
    moved++;
  }
  return moved;
}

/** Where lights are pointed, by item id (plan units; z is height above the floor). */
export function aimOverrides(session: Session): Array<{ id: number; x: number; y: number; z: number }> {
  const byKey = new Map<string, { x: number; y: number; z: number }>();
  for (const o of state.companion?.overrides ?? []) if (o.aim) byKey.set(o.key, o.aim);
  if (!byKey.size) return [];
  const out: Array<{ id: number; x: number; y: number; z: number }> = [];
  for (const item of placedItems(session.loaded.document)) {
    const aim = byKey.get(item.key);
    if (aim) out.push({ id: item.nodeId, ...aim });
  }
  return out;
}

/** Heights along each cable run that leaves the floor (id → z per point, plan units). */
export function cableRises(session: Session): Array<{ id: number; z: number[] }> {
  const byKey = new Map<string, number[]>();
  for (const o of state.companion?.overrides ?? []) if (o.rise?.length) byKey.set(o.key, o.rise);
  if (!byKey.size) return [];
  const out: Array<{ id: number; z: number[] }> = [];
  for (const item of placedItems(session.loaded.document)) {
    const z = byKey.get(item.key);
    if (z) out.push({ id: item.nodeId, z });
  }
  return out;
}

/** Point lights at one spot (plan units, z above the floor), or clear their aim with null. */
export function setAim(
  session: Session,
  ids: number[],
  target: { x: number; y: number; z: number } | null,
  units: UnitSystem,
): ModelEdit {
  const wanted = new Set(ids);
  const keys = placedItems(session.loaded.document)
    .filter((item) => wanted.has(item.nodeId))
    .map((item) => item.key);
  if (!keys.length) return { ok: false, reason: 'Nothing selected can be aimed. Select a light first.' };
  if (!state.companion) state.companion = createCompanion(session.loaded.document, units);
  for (const key of keys) {
    const prior = state.companion.overrides.find((o) => o.key === key);
    const rest = state.companion.overrides.filter((o) => o.key !== key);
    const merged: InstanceOverride = { ...(prior ?? {}), key };
    if (target) merged.aim = { x: target.x, y: target.y, z: Math.max(0, target.z) };
    else delete merged.aim;
    if (Object.keys(merged).some((k) => k !== 'key' && merged[k as keyof InstanceOverride] != null)) rest.push(merged);
    state.companion.overrides = rest;
  }
  return { ok: true, note: target ? `Aimed ${keys.length === 1 ? 'the light' : `${keys.length} lights`}` : 'Aim cleared' };
}

/** Selection helper — elevation for the inspector. */
export function selectionElevation(
  session: Session,
  nodeId: number,
): { key: string; elevation: number; inferred: boolean } | null {
  const item = placedItems(session.loaded.document).find((p) => p.nodeId === nodeId);
  if (!item) return null;
  const override = state.companion?.overrides.find((o) => o.key === item.key);
  return {
    key: item.key,
    elevation: item.elevation,
    inferred: item.estimated && override?.elevation == null,
  };
}

/**
 * Places a named open polyline (power / data run) that counts on the schedule.
 */
export function addCablePath(
  session: Session,
  name: string,
  /** Plan points; z (height above the floor) counts rises up a truss or a wall in the length. */
  points: Array<{ x: number; y: number; z?: number }>,
  kind?: CableKind,
): ModelEdit {
  if (points.length < 2) return { ok: false, reason: 'click at least two points for a cable run' };
  const rawLabel = name.trim() || 'Power run';
  // The kind is either stated or read out of the name. Either way it ends up in
  // the label, so the drawing says what the run is without a legend and the
  // schedule can group it without guessing twice.
  const runKind = kind ?? classifyCable(rawLabel);
  const spec = cableSpec(runKind);
  const label = new RegExp(`\\b${spec.shortLabel}\\b`, 'i').test(rawLabel)
    ? rawLabel
    : `${rawLabel} (${spec.shortLabel})`;
  const doc = session.loaded.document;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const local = points.map((p) => ({ x: p.x - cx, y: p.y - cy }));
  // Open polyline: do not close back to start.
  const shape = createShape(doc, {
    name: label,
    x: cx,
    y: cy,
    outline: [local],
  });
  if (!shape.ok || !shape.node) return { ok: false, reason: shape.reason };
  const host = planBody(doc);
  const added = host ? appendChild(doc, host, shape.node) : addRoot(doc, shape.node);
  if (!added.ok) return { ok: false, reason: added.reason };

  // Length note on companion library for the schedule.
  const length = points.slice(1).reduce((sum, p, i) => {
    const prev = points[i]!;
    return sum + Math.hypot(p.x - prev.x, p.y - prev.y, (p.z ?? 0) - (prev.z ?? 0));
  }, 0);
  if (!state.companion) state.companion = createCompanion(doc, 'imperial');
  const existing = state.companion.library.find((s) => s.name.toLowerCase() === label.toLowerCase());
  if (!existing) {
    state.companion.library.push({
      id: `path:${label.toLowerCase().replace(/\s+/g, '-')}`,
      name: label,
      category: 'power',
      height: 0,
      elevation: 0,
      notes: `${spec.label} run, ~${(length / UNITS_PER_FOOT).toFixed(1)} ft as drawn`,
    });
  }
  state.companion.overrides = [
    ...state.companion.overrides.filter((o) => o.key !== instanceKey(label, cx, cy)),
    {
      key: instanceKey(label, cx, cy),
      layer: 'power',
      label: `${(length / UNITS_PER_FOOT).toFixed(1)} ft`,
      ...(points.some((p) => (p.z ?? 0) > 0) ? { rise: points.map((p) => Math.max(0, p.z ?? 0)) } : {}),
    },
  ];

  return {
    ok: true,
    created: [shape.node.id],
    note:
      `Placed ${label} · ${(length / UNITS_PER_FOOT).toFixed(1)} ft as drawn · ` +
      `order ${toStockLength(length / UNITS_PER_FOOT)} ft`,
  };
}

/**
 * Places a Fastfold-style screen and a projector at a typical throw distance,
 * then a throw dimension between them.
 */
export function placeScreenProjectorPair(
  session: Session,
  at: { x: number; y: number },
  screenName = 'Fastfold Screen',
  projectorName = 'Projector',
): ModelEdit {
  const doc = session.loaded.document;
  const index = indexDocument(doc);
  const imageWidth = 16 * UNITS_PER_FOOT;
  const throwDist = 1.5 * imageWidth;
  const screen = placeGear(doc, index, screenName, at.x, at.y);
  if (!screen.ok) return { ok: false, reason: screen.reason ?? 'could not place the screen' };
  const nextIndex = indexDocument(doc);
  const projector = placeGear(doc, nextIndex, projectorName, at.x, at.y + throwDist);
  if (!projector.ok) {
    return {
      ok: true,
      created: screen.created,
      note: 'Screen placed: no projector match in inventory; place one and set throw manually',
    };
  }
  const created = [...(screen.created ?? []), ...(projector.created ?? [])];
  const dimIndex = indexDocument(doc);
  const dim = createDimension(doc, dimIndex, at.x, at.y, at.x, at.y + throwDist, undefined, {
    color: defaultColor('measurements'),
  });
  if (dim.ok && dim.created?.length) created.push(...dim.created);
  return {
    ok: true,
    created,
    note: `Placed ${screenName} + ${projectorName} with throw dimension`,
  };
}

export interface ProjectionRequest {
  /** The selected item, used as the screen when it looks like one. */
  screenNodeId?: number | null;
  projectorName: string;
  /** Projector footprint in logical units. */
  body: { width: number; depth: number };
  /** Lens to screen surface, logical units. */
  throwDistance: number;
  screenWidth: number;
  screenHeight: number;
  aspectLabel?: string;
}

const SCREEN_LIKE = /screen|fast\s*fold|e-?z\s*fold|projection|led\s*wall|monitor|display/i;

/**
 * Puts a projector at a computed throw distance in front of a screen, with a
 * throw dimension between them, as one undo step.
 *
 * The screen is the selected item when it looks like a screen; otherwise a
 * screen of the calculated width goes at the head of the room. Facing follows
 * the av module's convention: an unrotated item faces down the page (+y), so
 * the projector sits that way, turned to match the screen. `placeProjector`
 * lets the caller use the gear library's real symbol when it has one.
 */
export function placeProjection(
  session: Session,
  request: ProjectionRequest,
  placeProjector?: (doc: RVDocument, index: DocumentIndex, x: number, y: number) => ModelEdit,
): ModelEdit & { primary?: number[] } {
  const doc = session.loaded.document;
  const throwDistance = Number(request.throwDistance);
  if (!Number.isFinite(throwDistance) || throwDistance <= 0) return { ok: false, reason: 'the throw distance is not set' };
  const created: number[] = [];

  const room = currentRoom(doc);
  const bounds = room ? roomBounds(room) : null;
  const roomCentre = bounds ? { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 } : { x: 0, y: 0 };

  // Which way the image throws: perpendicular to the screen's long side, into
  // the room. Read from the drawn outline rather than the stored rotation,
  // which depends on how the symbol was drawn in its library.
  let screen: { x: number; y: number; name: string; facing: { x: number; y: number } } | null = null;
  if (request.screenNodeId != null) {
    const item = placedItems(doc).find((p) => p.nodeId === request.screenNodeId);
    const node = indexDocument(doc).byId.get(Number(request.screenNodeId));
    if (item && node && (SCREEN_LIKE.test(item.name) || item.aspect)) {
      const b = node.bounds;
      const cx = (b.left + b.right) / 2;
      const cy = (b.top + b.bottom) / 2;
      const alongX = Math.abs(b.right - b.left) >= Math.abs(b.bottom - b.top);
      const facing = alongX
        ? { x: 0, y: roomCentre.y >= cy ? 1 : -1 }
        : { x: roomCentre.x >= cx ? 1 : -1, y: 0 };
      screen = { x: cx, y: cy, name: item.name, facing };
    }
  }

  if (!screen) {
    // Head of the room: the bottom of the drawing, facing up the page, which is
    // how an unrotated screen faces in the sightline checks.
    const x = roomCentre.x;
    const y = bounds ? bounds.minY + 3 * UNITS_PER_FOOT : 0;
    const w = request.screenWidth;
    const h = request.screenHeight;
    const ft = (v: number) => {
      const inches = Math.round(v / UNITS_PER_INCH);
      const feet = Math.floor(inches / 12);
      const rest = inches - feet * 12;
      return rest ? `${feet}' ${rest}"` : `${feet}'`;
    };
    const name = `Screen ${ft(h)} x ${ft(w)}${request.aspectLabel ? ` ${request.aspectLabel}` : ''}`;
    const placed = placeGear(doc, indexDocument(doc), name, x, y, { width: w + 8 * UNITS_PER_INCH, height: 30 });
    if (!placed.ok) return { ok: false, reason: placed.reason ?? 'could not place the screen' };
    created.push(...(placed.created ?? []));
    screen = { x, y, name, facing: { x: 0, y: 1 } };
  }

  const facing = screen.facing;
  const lens = { x: screen.x + facing.x * throwDistance, y: screen.y + facing.y * throwDistance };
  const centre = {
    x: lens.x + facing.x * (request.body.depth / 2),
    y: lens.y + facing.y * (request.body.depth / 2),
  };
  // Turn the projector so its depth runs along the throw.
  const radians = facing.x !== 0 ? Math.PI / 2 : facing.y < 0 ? Math.PI : 0;

  const index = indexDocument(doc);
  const projector = placeProjector
    ? placeProjector(doc, index, centre.x, centre.y)
    : placeGear(doc, index, request.projectorName, centre.x, centre.y, { width: request.body.width, height: request.body.depth });
  if (!projector.ok || !projector.created?.length) {
    return { ok: false, reason: projector.reason ?? 'could not place the projector' };
  }
  created.push(...projector.created);
  if (radians) {
    const node = indexDocument(doc).byId.get(projector.created[0]!);
    if (node) rotateNode(doc, node, radians);
  }

  const dim = createDimension(doc, indexDocument(doc), screen.x, screen.y, lens.x, lens.y, undefined, {
    color: defaultColor('measurements'),
  });
  if (dim.ok && dim.created?.length) created.push(...dim.created);

  const feet = (throwDistance / UNITS_PER_FOOT).toFixed(1);
  return {
    ok: true,
    created,
    primary: projector.created,
    note: `Placed ${request.projectorName} ${feet} ft from ${screen.name} (lens to screen)`,
  };
}

export interface SightlineMarker {
  x: number;
  y: number;
  verdict: SightlineVerdict;
}

/** Seat markers for canvas tint from the current sightline check. */
export function sightlineMarkers(session: Session): SightlineMarker[] {
  const items = placedItems(session.loaded.document);
  const screens = screensFromItems(items);
  if (!screens.length) return [];
  const screen = screens[0]!;
  const seats = items
    .filter((item) => /chair|seat/i.test(item.name) || /chair/i.test(item.spec?.category ?? ''))
    .map((item, index) => ({
      x: item.x,
      y: item.y,
      rotation: item.rotation,
      row: 0,
      seat: index,
      section: 0,
    }));
  if (!seats.length) return [];
  const views = checkSightlines(seats, screen, items);
  return views.map((view) => ({
    x: view.seat.x,
    y: view.seat.y,
    verdict: view.verdict,
  }));
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

export type DrawTool = 'line' | 'rect' | 'ellipse';

/** How finely an ellipse is drawn, in segments around the full turn. */
const ELLIPSE_SEGMENTS = 64;

/**
 * Draws a line, rectangle or ellipse from two corners.
 *
 * The synthesis layer has been able to write all three since the spike; what
 * was missing was any way for a person to ask for one. An ellipse becomes a
 * closed polyline, because Room Viewer's own arc class carries four points of
 * construction data whose meaning was never recovered — a polyline is certainly
 * right where a half-guessed arc would only probably be.
 */
export function drawShape(
  session: Session,
  tool: DrawTool,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): ModelEdit {
  if (![x1, y1, x2, y2].every((n) => Number.isFinite(n))) {
    return { ok: false, reason: 'those points are not on the plan' };
  }

  const doc = session.loaded.document;
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  const top = Math.min(y1, y2);
  const bottom = Math.max(y1, y2);

  if (tool !== 'line' && (right - left < 1 || bottom - top < 1)) {
    return { ok: false, reason: 'drag out a shape with some size to it' };
  }
  if (tool === 'line' && Math.hypot(x2 - x1, y2 - y1) < 1) {
    return { ok: false, reason: 'those two points are the same' };
  }

  let built;
  if (tool === 'line') {
    built = createSegment(doc, {
      cls: 'RVSegmentLine',
      points: [{ x: x1, y: y1 }, { x: x2, y: y2 }],
      color: defaultColor('lines'),
    });
  } else if (tool === 'rect') {
    built = createSegment(doc, {
      cls: 'RVSegmentRect',
      points: [
        { x: left, y: top },
        { x: right, y: top },
        { x: right, y: bottom },
        { x: left, y: bottom },
      ],
      color: defaultColor('lines'),
    });
  } else {
    const cx = (left + right) / 2;
    const cy = (top + bottom) / 2;
    const rx = (right - left) / 2;
    const ry = (bottom - top) / 2;
    const points = [];
    for (let i = 0; i <= ELLIPSE_SEGMENTS; i++) {
      const angle = (i / ELLIPSE_SEGMENTS) * 2 * Math.PI;
      points.push({ x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) });
    }
    built = createSegment(doc, { cls: 'RVSegmentPoly', points, color: defaultColor('lines') });
  }

  if (!built.ok || !built.node) return { ok: false, reason: built.reason };

  const host = planBody(doc);
  const added = host ? appendChild(doc, host, built.node) : addRoot(doc, built.node);
  if (!added.ok) return { ok: false, reason: added.reason };

  return { ok: true, created: [built.node.id] };
}

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

export interface ReportOptions {
  units: UnitSystem;
  scale: string;
  venue?: string;
  client?: string;
  event?: string;
  date?: string;
  drawnBy?: string;
  revision?: string;
  /** Stock levels by item name, for the allocation section. */
  owned?: Array<{ name: string; quantity: number }>;
  /** A screen to check sightlines against. */
  screen?: {
    x: number;
    y: number;
    facing: number;
    imageWidth: number;
    aspectW: number;
    aspectH: number;
    bottomHeight: number;
  };
  seating?: SeatingRequestView;
}

/** Builds the plan report as Markdown. */
export function planReport(session: Session, options: ReportOptions): string {
  const doc = session.loaded.document;
  const room = currentRoom(doc);
  const items = placedItems(doc);

  let allocation: Allocation[] | undefined;
  if (options.owned?.length) {
    allocation = allocate(items, new Map(options.owned.map((o) => [o.name, o.quantity])));
  }

  let seating: SeatingSolution | undefined;
  if (options.seating && room) seating = solveSeating(planFrom(session, options.seating), room);

  let sightlines: SightlineSummary | undefined;
  if (options.screen && seating?.seats.length) {
    const screen: Screen = {
      id: 'screen',
      x: options.screen.x,
      y: options.screen.y,
      facing: options.screen.facing,
      imageWidth: options.screen.imageWidth,
      aspect: { w: options.screen.aspectW, h: options.screen.aspectH },
      bottomHeight: options.screen.bottomHeight,
    };
    sightlines = summariseSightlines(checkSightlines(seating.seats, screen, items));
  }

  const stageSolution = state.stage ? solveStage(state.stage) : null;

  return buildReport({
    title: titleBlockFor(session.scene.title ?? session.loaded.name, options.scale, {
      venue: options.venue,
      client: options.client,
      event: options.event,
      date: options.date,
      drawnBy: options.drawnBy,
      revision: options.revision,
    }),
    units: options.units,
    room: room ?? undefined,
    items,
    seating,
    stage: state.stage && stageSolution ? { build: state.stage, solution: stageSolution } : undefined,
    allocation,
    sightlines,
    legend: buildLegend(items, defaultLayers(), {}),
    load: summariseLoad(items, defaultLayers(), {}),
    cable: planCableSchedule(session),
    warnings: [
      ...(state.freshness === 'stale' && state.reason ? [state.reason] : []),
      ...(room ? roomProblems(room) : []),
    ],
  });
}

/**
 * The sheet legend: what is drawn, by layer, with counts.
 *
 * Built here rather than passed in from the window, because the drawing is the
 * source and the main process is the one holding it. The report has had this
 * for a while; the printed sheet went without.
 */
export function planLegend(session: Session): Array<{ layer: string; name: string; count: number }> {
  const items = placedItems(session.loaded.document);
  return buildLegend(items, defaultLayers(), {}).map(({ layer, name, count }) => ({
    layer,
    name,
    count,
  }));
}

/**
 * Every cable run on the plan, with its kind and its drawn length.
 *
 * Runs are recognised by the note the placement wrote into the companion
 * library, which is where the length has always been kept. Reading it back is
 * what turns a set of lines on a drawing into something the warehouse can pull
 * against.
 */
export function planCableRuns(session: Session): CableRun[] {
  const items = placedItems(session.loaded.document);
  const runs: CableRun[] = [];

  for (const item of items) {
    const spec = item.spec;
    // Only placements the cable tool made carry a run note; anything else with
    // a cable-ish name is a piece of equipment, not a run.
    const match = /~([\d.]+) ft as drawn/.exec(spec.notes ?? '');
    if (!match) continue;
    runs.push({
      name: item.name,
      kind: classifyCable(item.name),
      length: Number(match[1]) * UNITS_PER_FOOT,
    });
  }

  return runs;
}

/** The cable schedule: how much of what goes on the truck. */
export function planCableSchedule(session: Session): ReturnType<typeof cableSchedule> {
  return cableSchedule(planCableRuns(session));
}

/**
 * Places an LED wall as the panels it is built from.
 *
 * Drawn as a grid of cabinets rather than one rectangle, because that is what
 * is on the truck and what the crew counts on site. The outline is the wall;
 * the divisions are the panels.
 */
export function addLedWall(
  session: Session,
  x: number,
  y: number,
  request: { panel: string; columns: number; rows: number; name?: string },
): ModelEdit & {
  wall?: ReturnType<typeof solveWall>;
  buildList?: Array<{ item: string; quantity: number; detail?: string }>;
  warnings?: string[];
} {
  const wall = solveWall(request);
  if (!wall) return { ok: false, reason: 'choose an LED panel type' };

  const doc = session.loaded.document;
  const label = request.name?.trim() || `LED wall ${wall.columns}×${wall.rows}`;

  // One closed outline per cabinet, in the shape's own local space.
  const outline: Array<Array<{ x: number; y: number }>> = [];
  const cw = wall.width / wall.columns;
  const ch = wall.height / wall.rows;
  const left = -wall.width / 2;
  const top = -wall.height / 2;
  for (let row = 0; row < wall.rows; row++) {
    for (let col = 0; col < wall.columns; col++) {
      const px = left + col * cw;
      const py = top + row * ch;
      outline.push([
        { x: px, y: py },
        { x: px + cw, y: py },
        { x: px + cw, y: py + ch },
        { x: px, y: py + ch },
        { x: px, y: py },
      ]);
    }
  }

  const shape = createShape(doc, { name: label, x, y, outline });
  if (!shape.ok || !shape.node) return { ok: false, reason: shape.reason };
  const host = planBody(doc);
  const added = host ? appendChild(doc, host, shape.node) : addRoot(doc, shape.node);
  if (!added.ok) return { ok: false, reason: added.reason };

  // The wall's real numbers go on the definition, so the weight and power
  // rollups pick it up without anybody retyping them.
  if (!state.companion) state.companion = createCompanion(doc, 'imperial');
  const existing = state.companion.library.findIndex(
    (item) => item.name.toLowerCase() === label.toLowerCase(),
  );
  const spec = {
    id: `led:${label.toLowerCase().replace(/\s+/g, '-')}`,
    name: label,
    category: 'video',
    width: wall.width,
    depth: 6 * UNITS_PER_INCH,
    height: wall.height,
    elevation: 0,
    weightLb: wall.weightLb,
    powerW: wall.powerW,
    notes:
      `${wall.panels} × ${wall.panel.label} · ${wall.pixelsWide}×${wall.pixelsHigh} px · ` +
      `${wall.aspectLabel} · ${(wall.widthMm / 304.8).toFixed(1)}×${(wall.heightMm / 304.8).toFixed(1)} ft`,
  };
  if (existing >= 0) state.companion.library[existing] = spec;
  else state.companion.library.push(spec);

  return {
    ok: true,
    created: [shape.node.id],
    wall,
    buildList: wallBuildList(wall),
    warnings: wall.warnings,
    note: `${label} · ${wall.panels} panels · ${wall.pixelsWide}×${wall.pixelsHigh} px · ${wall.aspectLabel}`,
  };
}

/**
 * Compares the open plan against a snapshot.
 *
 * Both sides are read as PLACEMENTS rather than bytes, so the answer is about
 * furniture and equipment rather than about the file. Two saves of an untouched
 * drawing differ in ways nobody cares about; this reports the ones somebody
 * does.
 */
export function comparePlanWith(session: Session, snapshot: Buffer): PlanDiff {
  const before = loadBuffer(snapshot, session.path);
  return diffPlans(placedItems(before.document), placedItems(session.loaded.document));
}

/* ── Saved 3D views ──────────────────────────────────────────────────────── */

/** The plan's saved 3D views, in order. */
export function planSavedViews(): SavedView[] {
  return state.companion?.savedViews ?? [];
}

/** Replaces the plan's saved views (the caller runs this inside applyEdit). */
export function setSavedViews(session: Session, views: unknown, units: UnitSystem): ModelEdit & { views?: SavedView[] } {
  if (!state.companion) state.companion = createCompanion(session.loaded.document, units);
  const next = parseSavedViews(views);
  if (next.length) state.companion.savedViews = next;
  else delete state.companion.savedViews;
  return { ok: true, views: next };
}

/** Measurements kept in the 3D view. */
export function planSeatPins(): SavedPin[] {
  return state.companion?.seatPins ?? [];
}

/**
 * Keeps the 3D view's measurements with the plan. Not an undo step: the 3D
 * view owns them (Backspace and Clear all take them off), this only remembers.
 */
export async function setSeatPins(session: Session, pins: unknown, units: UnitSystem): Promise<SavedPin[]> {
  const next = parsePins(pins);
  if (!state.companion) {
    if (!next.length) return next;
    state.companion = createCompanion(session.loaded.document, units);
  }
  if (next.length) state.companion.seatPins = next;
  else delete state.companion.seatPins;
  await persistSavedViews(session);
  return next;
}

/**
 * Writes the views to the sidecar now, like the show brief: they live only
 * there, and a view saved in a meeting must not wait for a plan save.
 */
export async function persistSavedViews(session: Session): Promise<void> {
  if (!state.companion) return;
  state.companion.roomIsDerived = state.derived;
  try {
    await saveCompanion(session.path, session.savedArchiveBody(), state.companion);
    state.freshness = 'fresh';
  } catch {
    // Kept in memory; the next save tries again.
  }
}

/* ── The show brief ──────────────────────────────────────────────────────── */

/** The brief this plan carries, or null when it has never had one. */
export function planShowBrief(): ShowBrief | null {
  return state.companion?.showBrief ?? null;
}

/**
 * Writes a patch to the brief and keeps the legacy trailer in step.
 *
 * The trailer is the only place the original Room Viewer and the title block
 * can read a show's identity from, so the brief cannot be the sole record. The
 * sync runs one way — brief to trailer — so there is a single author and the
 * two can never disagree about which is right.
 *
 * Failing to write the trailer does NOT fail the edit: the brief is the record
 * that matters, and a plan whose geometry is too damaged for a strict trailer
 * write should still be describable.
 */
export function setShowBrief(
  session: Session,
  patch: Partial<ShowBrief>,
  units: UnitSystem,
): ModelEdit & { brief?: ShowBrief } {
  const doc = session.loaded.document;
  if (!state.companion) state.companion = createCompanion(doc, units);

  const next = patchShowBrief(state.companion.showBrief ?? null, patch);
  state.companion.showBrief = next;

  const identity = identityFromBrief(next);
  if (Object.keys(identity).length) {
    const written = setPlanIdentity(doc, identity);
    if (!written.ok) {
      return { ok: true, brief: next, note: `Saved. ${written.reason ?? 'Title block not updated.'}` };
    }
  }

  return { ok: true, brief: next };
}

/**
 * Flushes the brief to the sidecar now, without waiting for a plan save.
 *
 * The brief is sidecar data — the .rv4 does not hold it — and every other
 * sidecar-only write in this file (`updatePlanBackground`) persists on the
 * spot for the same reason. Leaving it in memory until somebody saves the
 * document meant a brief typed into New Plan lived only in RAM: the plan was
 * autosaved BEFORE the brief was written, so a force quit, a crash, or simply
 * closing without saving left an autosaved plan on disk with no record of the
 * show at all, and nothing to warn the user it had gone.
 *
 * Fingerprints the last body that reached disk, never the dirty in-memory one,
 * so a brief-only write cannot claim the sidecar matches unsaved geometry.
 */
export async function persistShowBrief(session: Session): Promise<void> {
  if (!state.companion?.showBrief) return;
  state.companion.roomIsDerived = state.derived;
  try {
    await saveCompanion(session.path, session.savedArchiveBody(), state.companion);
    state.freshness = 'fresh';
  } catch {
    // A sidecar that cannot be written must not fail the edit — the brief is
    // still in memory and the next save will try again.
  }
}

/**
 * Seeds a brief from what a legacy plan already carries.
 *
 * Only ever called for a plan that has no brief, and only writes one when the
 * trailer actually holds something — opening an old file must not start
 * inventing sidecars for plans nobody has described.
 */
export function seedBriefFromPlan(session: Session, units: UnitSystem): ShowBrief | null {
  if (state.companion?.showBrief) return state.companion.showBrief;
  const identity = planIdentity(session.loaded.document);
  const seeded = briefFromIdentity(identity ?? {});
  if (!seeded) return null;
  if (!state.companion) state.companion = createCompanion(session.loaded.document, units);
  state.companion.showBrief = seeded;
  return seeded;
}

/** Weight and power by layer, for the panel and the rigging conversation. */
export function planLoad(session: Session): ReturnType<typeof summariseLoad> {
  return summariseLoad(placedItems(session.loaded.document), defaultLayers(), {});
}

/** The allocation table on its own, for the equipment panel. */
export function planAllocation(
  session: Session,
  owned: Array<{ name: string; quantity: number }>,
): { lines: Allocation[]; summary: ReturnType<typeof summariseAllocation> } {
  const items = placedItems(session.loaded.document);
  const lines = allocate(items, new Map(owned.map((o) => [o.name, o.quantity])));
  return { lines, summary: summariseAllocation(lines) };
}


/* ── Floors (multi-level plans) ──────────────────────────────────────────── */

function planCeiling(session: Session): number {
  const room = resolvePlanRoom(session.loaded.document).room;
  return room.ceilingHeight && room.ceilingHeight > 0 ? room.ceilingHeight : 0;
}

/** The plan's floors as entered (first = the floor unassigned items stand on). */
export function planFloors(): Floor[] {
  return state.companion?.floors ?? [];
}

/** The floor being edited, when the plan has more than one. */
export function activeFloorId(): string | null {
  const floors = planFloors();
  if (floors.length < 2) return null;
  const id = state.activeFloor;
  return id && floors.some((f) => f.id === id) ? id : mainFloor(floors)!.id;
}

/** Floors, the active one, and which floor every placed item is on. */
export function floorsInfo(session: Session): FloorsInfo {
  const floors = planFloors();
  if (floors.length < 2) return { floors: floorsByHeight(floors), active: null, items: [] };
  const main = mainFloor(floors)!.id;
  const known = new Set(floors.map((f) => f.id));
  const byKey = new Map<string, InstanceOverride>();
  for (const o of state.companion?.overrides ?? []) if (o.floor || o.toFloor || o.link) byKey.set(o.key, o);
  const items: FloorItem[] = [];
  for (const item of placedItems(session.loaded.document)) {
    const o = byKey.get(item.key);
    const floor = o?.floor && known.has(o.floor) ? o.floor : main;
    const row: FloorItem = { id: item.nodeId, floor };
    if (o?.toFloor && known.has(o.toFloor) && o.toFloor !== floor) {
      row.toFloor = o.toFloor;
      row.link = o.link ?? 'stair';
      // Stairs climb along their own +x: the drawn arrow (elevators: the door is
      // on their −y). Room Viewer stores the turn with the opposite sign (see rotateNode).
      row.climb = (-item.rotation * Math.PI) / 180;
    }
    items.push(row);
  }
  return { floors: floorsByHeight(floors), active: activeFloorId(), items };
}

/**
 * Which floors each item stands on (stairs and elevators: every floor they
 * reach), and how high its floor is. Null on a one-floor plan. Clash checks use
 * this so a balcony table never collides with the chairs below it.
 */
export function floorMembership(session: Session): { floors: Map<number, Set<string>>; base: Map<number, number>; active: string | null } | null {
  const info = floorsInfo(session);
  if (info.floors.length < 2) return null;
  const floors = new Map<number, Set<string>>();
  for (const it of info.items) floors.set(it.id, itemFloors(it, info.floors));
  return { floors, base: floorBases(info), active: info.active };
}

function mergeOverride(key: string, patch: Partial<InstanceOverride>): void {
  const companion = state.companion!;
  const prior = companion.overrides.find((o) => o.key === key);
  const rest = companion.overrides.filter((o) => o.key !== key);
  const merged: InstanceOverride = { ...(prior ?? {}), ...patch, key };
  for (const k of Object.keys(merged) as Array<keyof InstanceOverride>) if (merged[k] == null) delete merged[k];
  if (Object.keys(merged).some((k) => k !== 'key')) rest.push(merged);
  companion.overrides = rest;
}

/** Switches the floor being edited. Not an undo step: it is a view choice. */
export function setActiveFloor(key: unknown): ModelEdit & { active?: string } {
  const floor = findFloor(planFloors(), key);
  if (!floor) return { ok: false, reason: 'No such floor. Add a floor first.' };
  state.activeFloor = floor.id;
  return { ok: true, active: floor.id, note: `Editing ${floor.name}` };
}

export interface FloorEdit {
  op: 'add' | 'update' | 'remove';
  /** update / remove: id, name or number. */
  floor?: string | number;
  name?: string;
  /** Above the ground floor, plan units. */
  elevation?: number;
  /** Floor to ceiling, plan units; 0 clears it. */
  height?: number;
  /** Part of the room it covers; null makes it the whole room. */
  area?: unknown;
}

/**
 * Adds, changes or removes a floor (run inside applyEdit, sidecar only).
 * The first floor added to a plain plan also makes "Floor 1" for what is
 * already drawn, so a plan goes from one floor to two in one step.
 */
export function editFloors(session: Session, edit: FloorEdit, units: UnitSystem): ModelEdit & { floor?: Floor } {
  const doc = session.loaded.document;
  if (!state.companion) state.companion = createCompanion(doc, units);
  const companion = state.companion;
  const floors = [...(companion.floors ?? [])];
  if (edit.op === 'add') {
    if (!floors.length) floors.push({ id: 'floor-1', name: 'Floor 1', elevation: 0 });
    if (floors.length >= 20) return { ok: false, reason: 'A plan can have 20 floors at most.' };
    const elevation = Number.isFinite(edit.elevation) ? Number(edit.elevation) : nextFloorElevation(floors, planCeiling(session));
    const floor: Floor = { id: newFloorId(floors), name: edit.name?.trim().slice(0, 60) || nextFloorName(floors), elevation };
    if (edit.height && edit.height > 0) floor.height = edit.height;
    const area = parseFloorArea(edit.area);
    if (area) floor.area = area;
    floors.push(floor);
    companion.floors = floors;
    state.activeFloor = floor.id;
    return { ok: true, floor, note: `Added ${floor.name} at ${feetText(floor.elevation)}` };
  }
  const floor = findFloor(floors, edit.floor);
  if (!floor) return { ok: false, reason: 'No such floor.' };
  const at = floors.findIndex((f) => f.id === floor.id);
  if (edit.op === 'remove') {
    if (floors.length <= 1) return { ok: false, reason: 'A plan keeps at least one floor.' };
    // Items on it are not deleted: they go to the floor that takes over.
    floors.splice(at, 1);
    // Unassigned items stand on the first floor, so items on the removed
    // floor (and on the new first floor) simply lose their floor.
    const fallback = mainFloor(floors)!.id;
    let moved = 0;
    for (const o of companion.overrides) {
      if (o.floor === floor.id) moved++;
      if (o.floor === floor.id || o.floor === fallback) delete o.floor;
      if (o.toFloor === floor.id) {
        delete o.toFloor;
        delete o.link;
      }
    }
    companion.overrides = companion.overrides.filter((o) => Object.keys(o).some((k) => k !== 'key' && o[k as keyof InstanceOverride] != null));
    // One floor left is a plain plan again.
    if (floors.length === 1 && floors[0]!.elevation === 0 && !floors[0]!.area) {
      delete companion.floors;
      for (const o of companion.overrides) delete o.floor;
    } else companion.floors = floors;
    if (state.activeFloor === floor.id) state.activeFloor = null;
    return { ok: true, note: `Removed ${floor.name}${moved ? `; ${moved} item${moved === 1 ? '' : 's'} moved to ${mainFloor(floors)?.name ?? 'the floor below'}` : ''}` };
  }
  const next: Floor = { ...floor };
  if (typeof edit.name === 'string' && edit.name.trim()) next.name = edit.name.trim().slice(0, 60);
  if (edit.elevation != null && Number.isFinite(Number(edit.elevation))) next.elevation = Number(edit.elevation);
  if (edit.height != null && Number.isFinite(Number(edit.height))) {
    if (Number(edit.height) > 0) next.height = Number(edit.height);
    else delete next.height;
  }
  if (edit.area === null) delete next.area;
  else if (edit.area !== undefined) {
    const area = parseFloorArea(edit.area);
    if (!area) return { ok: false, reason: 'That area is too small. Use at least 1 ft by 1 ft.' };
    next.area = area;
  }
  floors[at] = next;
  companion.floors = floors;
  return { ok: true, floor: next, note: `${next.name} updated` };
}

/** Puts items on a floor (one undo step). */
export function assignFloor(session: Session, ids: number[], key: unknown, units: UnitSystem): ModelEdit {
  const floors = planFloors();
  const floor = findFloor(floors, key);
  if (!floor) return { ok: false, reason: 'No such floor.' };
  const wanted = new Set(ids);
  const items = placedItems(session.loaded.document).filter((item) => wanted.has(item.nodeId));
  if (!items.length) return { ok: false, reason: 'Nothing selected can go on a floor. Walls belong to every floor.' };
  if (!state.companion) state.companion = createCompanion(session.loaded.document, units);
  const main = mainFloor(floors)!.id;
  for (const item of items) {
    const prior = state.companion.overrides.find((o) => o.key === item.key);
    // A stair keeps its rise: moving it moves both ends.
    let toFloor = prior?.toFloor;
    if (toFloor && prior?.floor !== floor.id) {
      const from = floors.find((f) => f.id === (prior?.floor ?? main));
      const to = floors.find((f) => f.id === toFloor);
      if (from && to) {
        const want = floor.elevation + (to.elevation - from.elevation);
        toFloor = floorsByHeight(floors).find((f) => f.id !== floor.id && Math.abs(f.elevation - want) < UNITS_PER_INCH)?.id ?? toFloor;
      }
    }
    mergeOverride(item.key, { floor: floor.id === main ? undefined : floor.id, toFloor: toFloor === floor.id ? undefined : toFloor });
  }
  return { ok: true, note: `${items.length === 1 ? items[0]!.name : `${items.length} items`} on ${floor.name}` };
}

/**
 * New items go on the floor being edited. applyEdit passes the ids that
 * existed before the edit; anything new gets the active floor.
 */
export function placedIdsForFloors(session: Session): Set<number> | null {
  const active = activeFloorId();
  if (!active || active === mainFloor(planFloors())?.id) return null;
  return new Set(placedItems(session.loaded.document).map((item) => item.nodeId));
}

export function tagNewItemsWithFloor(session: Session, before: Set<number>): number {
  const active = activeFloorId();
  if (!active || !state.companion) return 0;
  let tagged = 0;
  for (const item of placedItems(session.loaded.document)) {
    if (before.has(item.nodeId)) continue;
    const prior = state.companion.overrides.find((o) => o.key === item.key);
    if (prior?.floor || prior?.toFloor) continue;
    mergeOverride(item.key, { floor: active });
    tagged++;
  }
  return tagged;
}

export interface FloorLinkSpec {
  kind: 'stair' | 'elevator';
  /** Bottom and top floor (id, name or number). Defaults: the active floor and the one above it. */
  from?: unknown;
  to?: unknown;
  /** Centre, plan units. */
  x: number;
  y: number;
  /** Stair: width across the treads; elevator: shaft width. Plan units. */
  width?: number;
  /** Elevator: shaft depth. Stair: length of the flight (default from the rise). */
  length?: number;
  /** Plan direction of travel going up (stair) or of the door (elevator), degrees clockwise on screen from +x. */
  rotationDeg?: number;
}

/** Draws a stair or an elevator between two floors and links it to them. */
export function addFloorLink(session: Session, spec: FloorLinkSpec, units: UnitSystem): ModelEdit {
  const doc = session.loaded.document;
  const floors = planFloors();
  if (floors.length < 2) return { ok: false, reason: 'Add a second floor first.' };
  const sorted = floorsByHeight(floors);
  const fromFloor = findFloor(floors, spec.from) ?? floors.find((f) => f.id === activeFloorId()) ?? sorted[0]!;
  const above = sorted.filter((f) => f.elevation > fromFloor.elevation);
  const below = sorted.filter((f) => f.elevation < fromFloor.elevation);
  const toFloor = findFloor(floors, spec.to) ?? above[0] ?? below[below.length - 1];
  if (!toFloor || toFloor.id === fromFloor.id) return { ok: false, reason: 'Pick two different floors.' };
  // Always store bottom to top.
  const [lo, hi] = fromFloor.elevation <= toFloor.elevation ? [fromFloor, toFloor] : [toFloor, fromFloor];
  const rise = hi.elevation - lo.elevation;
  if (!(spec.x === spec.x && spec.y === spec.y)) return { ok: false, reason: 'Say where it goes.' };
  // The same turn as set_object's rotationDeg, so get_object reads it back unchanged.
  const turn = ((Number(spec.rotationDeg) || 0) * Math.PI) / 180;
  let outline: Array<Array<{ x: number; y: number }>>;
  let name: string;
  if (spec.kind === 'stair') {
    if (rise < 6 * UNITS_PER_INCH) return { ok: false, reason: 'Those floors are less than 6" apart. Use a ramp or a step instead.' };
    const plan = stairPlan(rise);
    const width = spec.width && spec.width > 0 ? spec.width : STAIR_WIDTH;
    const run = spec.length && spec.length > 0 ? spec.length : plan.run;
    outline = turnOutline(stairOutline(width, run, plan.steps), turn);
    name = `Staircase ${feetText(width)} x ${feetText(run)} (${plan.steps} steps)`;
  } else {
    const width = spec.width && spec.width > 0 ? spec.width : ELEVATOR_SIZE;
    const depth = spec.length && spec.length > 0 ? spec.length : width;
    outline = turnOutline(elevatorOutline(width, depth), turn);
    name = `Elevator ${feetText(width)} x ${feetText(depth)}`;
  }
  const shape = createShape(doc, { name, x: spec.x, y: spec.y, outline, angle: -turn });
  if (!shape.ok || !shape.node) return { ok: false, reason: shape.reason };
  const host = planBody(doc);
  const added = host ? appendChild(doc, host, shape.node) : addRoot(doc, shape.node);
  if (!added.ok) return { ok: false, reason: added.reason };
  if (!state.companion) state.companion = createCompanion(doc, units);
  const item = placedItems(doc).find((p) => p.nodeId === shape.node!.id);
  if (item) {
    mergeOverride(item.key, {
      floor: lo.id === mainFloor(floors)!.id ? undefined : lo.id,
      toFloor: hi.id,
      link: spec.kind,
    });
  }
  return {
    ok: true,
    created: [shape.node.id],
    note: `${spec.kind === 'stair' ? 'Stairs' : 'Elevator'} from ${lo.name} to ${hi.name} (${feetText(rise)})`,
  };
}

/** Joins an item that is already drawn (a stair symbol, a lift) to two floors, or unlinks it with to = null. */
export function linkFloors(session: Session, id: number, kind: 'stair' | 'elevator', from: unknown, to: unknown, units: UnitSystem): ModelEdit {
  const floors = planFloors();
  const item = placedItems(session.loaded.document).find((p) => p.nodeId === id);
  if (!item) return { ok: false, reason: 'Select one stair or elevator.' };
  if (!state.companion) state.companion = createCompanion(session.loaded.document, units);
  if (to === null) {
    mergeOverride(item.key, { toFloor: undefined, link: undefined });
    return { ok: true, note: `${item.name} no longer joins floors` };
  }
  const a = findFloor(floors, from);
  const b = findFloor(floors, to);
  if (!a || !b || a.id === b.id) return { ok: false, reason: 'Pick two different floors.' };
  const [lo, hi] = a.elevation <= b.elevation ? [a, b] : [b, a];
  mergeOverride(item.key, { floor: lo.id === mainFloor(floors)!.id ? undefined : lo.id, toFloor: hi.id, link: kind });
  return { ok: true, note: `${item.name} joins ${lo.name} and ${hi.name}` };
}
