import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import type { Scene, ScenePrimitive } from '../../format/scene.js';
import { classify } from '../../inventory/classify.js';
import { resolveStyle, type DrawingStyle } from '../../format/style.js';
import { formatLength, UNITS_PER_METRE, type UnitSystem } from '../../format/units.js';
import {
  applySnap,
  collectSnapSegments,
  snapToFeaturePoint,
  type SnapFeatures,
  type SnapGuides,
  boundsOfMany,
  editSnapStep,
  snapDragDelta,
  snapPlanPoint,
  type Bounds,
  constrainSpanEnd,
  spanConstraintFor,
} from './snap.js';
import {
  collectJointItems,
  drapePivot,
  snapDrapeJoints,
  snapSwing,
  turnAbout,
  JOINED_EPSILON,
  type Point as JointPoint,
} from './item-joints.js';
import { IconPlus, IconMinus, IconFit, IconHand, IconRotateViewLeft, IconRotateViewRight } from './icons.js';
import type { PlanPoint, PointerSpec } from './tool/machine.js';
import type { EditablePointPath } from './PointEditor.js';
import type { PlanBackground } from '../../format/companion.js';
import { constrainRoomCorner, type CustomRoomAngleLock } from './custom-room.js';
import type { WallEditSession } from './wall-edit.js';
import { flattenWall } from '../../format/room.js';
import { bulgeThroughPoint, describeArc } from '../../format/curve.js';
import {
  angleAt,
  cursorFor,
  edgeHandleFits,
  frameCorners,
  handlePoints,
  hitHandle,
  resizeFrom,
  rotateFrom,
  HANDLE_HALF,
  type HandleId,
  type TransformFrame,
} from './transform-handles.js';
import { distanceToSegment, hitTest, hitTestCandidates } from './plan-hit.js';
import { findJoinedEnds, stretchedPoints, wallBodyUnder, type JoinedEnd, type JoinPrimitive } from './wall-joins.js';
import {
  frameToScreen,
  normalizeDegrees,
  readableDegrees,
  readsUpsideDown,
  rotateVector,
  screenToFrame,
  snapDegrees,
  visibleFrameBox,
  formatViewAngle,
  settleTwist,
  twoFingerView,
  bearingDegrees,
} from './view-rotation.js';

const UNITS_PER_FOOT = 120;
const UNITS_PER_INCH = 10;
/** Width of the ruler gutters along the top and left edges. */
const RULER = 22;
/** Hit-testing every pointer move gets expensive on very large plans. */
const HOVER_PRIMITIVE_LIMIT = 24000;
/** How far a press must travel, in screen pixels, before a two-click tool treats it as a drag. */
const DRAG_TO_DRAW_PX = 6;

export interface View {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Plan y grows UPWARD; screen y grows downward.
 *
 * Room Viewer stores a plan the way a drafter reads one — the stage at y=-57
 * sits at the foot of the sheet with the audience above it, which is exactly
 * how the printed drawing comes out. Feeding those coordinates straight into a
 * canvas drew every plan mirrored top to bottom: the stage jumped to the head
 * of the sheet and the raked banks fanned the wrong way. It went unnoticed
 * because a seating plan is very nearly symmetrical, and the text stayed the
 * right way up.
 *
 * The flip lives here, in the mapping, rather than in a canvas transform. A
 * `ctx.scale(1, -1)` would mirror the glyphs too, and every label would need
 * counter-rotating. It also keeps `screenY` and `planY` exact inverses, which
 * is what lets drags, hit-testing and every write keep working untouched: a
 * drag measured through `planY` produces a delta already in plan space.
 */
export const screenY = (view: View, y: number): number => -y * view.scale + view.offsetY;
export const planY = (view: View, sy: number): number => -(sy - view.offsetY) / view.scale;

interface Props {
  scene: Scene | null;
  /**
   * Production layers currently shown, by id.
   *
   * This was the five geometry layers — walls, furniture, annotation and so on
   * — which describe how the FILE stores a shape. It is now the ten layers a
   * production actually works in, which is what a user expects to switch off.
   */
  visibleLayers: Set<string>;
  /** Layers that cannot be selected or dragged, by id. */
  lockedLayers?: Set<string>;
  /** Single objects hidden from the Layers tree (by select id). */
  hiddenObjectIds?: Set<number>;
  /** Single objects locked from the Layers tree: drawn and snapped to, never picked. */
  lockedObjectIds?: Set<number>;
  /**
   * Unlocks a layer from the plan. When given, resting the pointer on an item
   * of a locked layer offers an Unlock button there, so a door on the locked
   * Architecture layer is one click from editable instead of a trip to Layers.
   */
  onUnlockLayer?: (layer: string) => void;
  paper: boolean;
  /** When false, the drawing grid is hidden (rulers stay). */
  showGrid?: boolean;
  /** When false, dragged objects only use grid snapping. */
  objectSnap?: boolean;
  /** Raster underlay rendered in plan coordinates below the editable geometry. */
  background?: PlanBackground | null;
  /** Seat dots tinted by A/V sightline verdict (clear / blocked / …). */
  sightlineMarkers?: Array<{ x: number; y: number; verdict: string }>;
  /** The active floor's part of the room (a balcony, a mezzanine): a dashed outline with its name. */
  floorArea?: { x: number; y: number; width: number; height: number; label: string } | null;
  fitToken: number;
  /** Zoom by `factor` each time `n` changes (deck Zoom In / Zoom Out buttons). */
  zoomRequest?: { factor: number; n: number };
  /** Centre the view on a point, zoomed so `span` (plan units) fills about a third of it, each time `n` changes. */
  focusRequest?: { x: number; y: number; span: number; n: number; ringSpan?: number } // ringSpan 0: glide only, no ring;
  /** Selected object ids. Empty means nothing is selected. */
  selection: number[];
  /**
   * When set, only these ids stay fully opaque and selectable — everything else
   * is dimmed (isolation / solo section). Empty array means “show nothing to pick”.
   * Null/undefined means no isolation.
   */
  focusIds?: number[] | null;
  onSelect: (ids: number[]) => void;
  /**
   * A right-click that did not pan, with whatever sits under it.
   *
   * The canvas reports the hit and the position; what the menu offers is the
   * shell's business, because the shell is what owns the commands.
   */
  onContextMenu?: (info: {
    planX: number;
    planY: number;
    clientX: number;
    clientY: number;
    nodeId: number | null;
    /** Everything selectable under the pointer, nearest first (for "Items here ▸"). */
    stack: Array<{ id: number; name: string }>;
  }) => void;
  /**
   * Objects under the pointer when ≥2 overlap (for the Properties stack list).
   * Cleared when the pointer leaves a stack or selection starts elsewhere.
   */
  onStackCandidates?: (items: Array<{ id: number; name: string }>) => void;
  /**
   * A plain click landed on something that is locked (its layer, or the item
   * itself), so nothing was selected. Lets the app say why and offer Unlock
   * instead of the click silently doing nothing.
   */
  onLockedClick?: (hit: { id: number; layer: string; itemLocked: boolean }) => void;
  /** Enriched stack peek for the hover card (elevations filled by App). */
  stackPeekItems?: Array<{ id: number; name: string; elevation?: number }> | null;
  /** Status line when Alt-click cycles the stack. */
  onStackCycle?: (message: string) => void;
  showStackPeek?: boolean;
  /** Surface armed for “Place next on this” — drawn as a warm target. */
  placeOnParentId?: number | null;
  /** Items with an overload or a clash (status bar warnings): drawn with a red outline. */
  warningIds?: number[];
  placeOnLabel?: string | null;
  /** Linked stack set for the current selection (parent + children). */
  stackSet?: Array<{ id: number; name: string; elevation: number; kind: string }> | null;
  /** Fired once a drag ends, with the total movement in logical units. */
  /**
   * Commit a drag of the selection. `joined` lists corners of neighbouring
   * walls that follow the drag, so walls that met at a corner stay joined.
   */
  onMoveSelection: (dx: number, dy: number, joined?: JoinedEnd[]) => void;
  /** Items that move with the selection (chairs around a selected table), shown moving live. */
  followIds?: number[];
  /**
   * A selection drag was let go outside this window. The caller can hand the
   * items to whichever plan window is under that screen point.
   */
  onDragOutOfWindow?: (screenX: number, screenY: number) => void;
  /** Filled with a converter from window (client) pixels to plan units. */
  clientToPlanRef?: { current: ((clientX: number, clientY: number) => { x: number; y: number } | null) | null };
  /**
   * The selected object's own rectangle, when exactly one thing is selected and
   * it can be transformed. Drives the on-canvas resize and rotate handles; null
   * falls back to the plain bounds highlight.
   */
  transformTarget?: {
    nodeId: number;
    width: number;
    height: number;
    /** Absolute angle when the file stores one; null = rotate-by only. */
    angleDegrees: number | null;
    canResize: boolean;
    canRotate: boolean;
  } | null;
  /** Commit an absolute size from a handle drag, in logical units. */
  onResizeTo?: (nodeId: number, width: number, height: number) => void;
  /** Commit a relative rotation from the rotate grip, in degrees. */
  onRotateBy?: (nodeId: number, degrees: number, pivot?: { x: number; y: number }) => void;
  editable: boolean;
  /** Reports the pointer position in logical units, or null when outside. */
  onCursor?: (position: { x: number; y: number } | null) => void;
  onZoom?: (scale: number) => void;
  /** Fired when a inventory item is dropped onto the drawing. */
  onDropItem?: (id: string, x: number, y: number) => void;
  /** Fired when a gear-list line is dragged onto the drawing. */
  onDropGear?: (description: string, x: number, y: number) => void;
  /** Grid step to snap to, in logical units. Zero disables snapping. */
  snapStep?: number;
  /**
   * Unmodified scroll wheel / trackpad swipe on the plan.
   * `pan` (default) or `zoom`. Ctrl/⌘+wheel and pinch always zoom.
   */
  wheelPrimary?: 'pan' | 'zoom';
  /** When true, scroll-up zooms out. */
  wheelInvertZoom?: boolean;
  /** The Measurements default colour, `#rrggbb`. Red when not given. */
  measureColor?: string;
  /**
   * How far the VIEW is turned, in degrees clockwise on screen. The plan itself
   * never turns; see view-rotation.ts.
   */
  viewRotation?: number;
  /** Asks to turn the view (the compass, its buttons, a trackpad rotate). */
  onViewRotationChange?: (degrees: number) => void;
  /**
   * Plan labels keep the angle they have north-up instead of turning with the
   * view. Off, they turn with the plan (and flip rather than read upside down).
   */
  levelLabels?: boolean;
  /** How rulers and temporary measurements are labelled. */
  units?: UnitSystem;
  /**
   * How to read the next click.
   *
   * The canvas used to take eight tool props and work out what a click meant by
   * testing them in a fixed order, two of them pre-mixed at the call site to
   * squeeze three tools through two slots. It now reads one projection of one
   * value: what mode, whether to snap, whether to hit-test, what to rubber-band.
   * The ordering in `onPointerDown` no longer carries any weight, because the
   * modes are exclusive by construction.
   */
  pointerMode: PointerSpec;
  /** The start point of a half-made span, for the rubber band. */
  spanFrom?: PlanPoint | null;
  /** Corners already clicked for a multi-point room outline. */
  pathPoints?: PlanPoint[];
  /** Optional dashed W×D guide while tracing a custom room. */
  pathGuide?: { width: number; depth: number } | null;
  /** Corner angle lock while tracing a custom room. */
  pathAngleLock?: CustomRoomAngleLock;
  /** The measured chain; stays visible until the tool is put down. */
  readout?: { points: PlanPoint[] } | null;
  /** Set only while measuring: a double-click stops adding points. */
  onFinishMeasure?: () => void;
  /** A click that the pointer mode says means something. Already snapped. */
  onCanvasClick?: (at: PlanPoint) => void;
  /** The Hand button and H both ask for the same tool, which App owns. */
  onToggleHand?: () => void;
  /** Geometry exposed while the Direct Selection tool is active. */
  directPaths?: EditablePointPath[];
  /** Commits one dragged anchor/control point in plan coordinates. */
  onMovePoint?: (pathNodeId: number, pointIndex: number, x: number, y: number) => void;
  /** Active in-place editor opened by double-clicking a text label. */
  textEditor?: { nodeId: number; value: string } | null;
  onEditText?: (nodeId: number) => void;
  onTextEditorChange?: (value: string) => void;
  onTextEditorCommit?: () => void;
  onTextEditorBlur?: () => void;
  onTextEditorCancel?: () => void;
  /**
   * When set (Room → Outline → One wall), wall segments become clickable and
   * show a mid-edge handle so furniture near the perimeter does not steal edits.
   */
  wallEdit?: WallEditSession | null;
  onPickWall?: (index: number) => void;
  /** Commit a push (perpendicular), curve (bow), or length (chord) drag on one wall. */
  onWallGesture?: (index: number, gesture: 'push' | 'curve' | 'length', amount: number) => void;
}

/**
 * A pen grade in screen pixels.
 *
 * Deliberately independent of zoom: a pen has one thickness, and a wall should
 * read as heavier than a chair whether the plan is at 2% or 200%. The floor
 * keeps the finest grade visible on a normal display.
 */
const SCREEN_PIXELS_PER_POINT = 1.7;
function pointsToScreenPixels(points: number): number {
  return Math.max(0.9, points * SCREEN_PIXELS_PER_POINT);
}

interface PreparedPrimitive extends Bounds {
  primitive: ScenePrimitive;
  paperColor: string;
  darkColor: string;
  /** Appearance from the shared drafting vocabulary the export also reads. */
  style: DrawingStyle;
}

function wallChordMeta(wall: { startX: number; startY: number; endX: number; endY: number; bulge?: number }) {
  const dx = wall.endX - wall.startX;
  const dy = wall.endY - wall.startY;
  const length = Math.hypot(dx, dy) || 1;
  // Outward normal for CCW outlines (same convention as offsetWall).
  const nx = dy / length;
  const ny = -dx / length;
  const midX = (wall.startX + wall.endX) / 2;
  const midY = (wall.startY + wall.endY) / 2;
  // Positive bulge is a CCW arc whose centre sits inward; the wall itself bows
  // outward (opposite the centre). Sagitta = bulge × half-chord.
  const bulge = wall.bulge ?? 0;
  const existingOutward = bulge ? (bulge * length) / 2 : 0;
  return {
    dx,
    dy,
    length,
    nx,
    ny,
    midX,
    midY,
    handleX: midX + nx * existingOutward,
    handleY: midY + ny * existingOutward,
    existingOutward,
  };
}

function hitTestWall(
  walls: WallEditSession['walls'],
  x: number,
  y: number,
  tolerance: number,
): number | null {
  let best: { index: number; distance: number } | null = null;
  for (const wall of walls) {
    const meta = wallChordMeta(wall);
    const handleDist = Math.hypot(x - meta.handleX, y - meta.handleY);
    let distance = distanceToSegment(x, y, wall.startX, wall.startY, wall.endX, wall.endY);
    // Deep bays sit far off the chord — hit the flattened arc too.
    if (wall.curved && wall.bulge) {
      const pts = flattenWall(
        {
          id: 'hit',
          start: { x: wall.startX, y: wall.startY },
          end: { x: wall.endX, y: wall.endY },
          bulge: wall.bulge,
        },
        Math.max(2, meta.length / 32),
      );
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        distance = Math.min(distance, distanceToSegment(x, y, a.x, a.y, b.x, b.y));
      }
    }
    const d = Math.min(distance, handleDist);
    if (d <= tolerance && (!best || d < best.distance)) best = { index: wall.index, distance: d };
  }
  return best?.index ?? null;
}

/** COLORREF (0x00BBGGRR) to a CSS colour. */
/**
 * On-screen size of a label, in pixels.
 *
 * Room Viewer draws a label at its LOGFONT height in logical units — a
 * `-400` dimension string is 40in tall in the room — so text keeps its size
 * relative to the walls at every zoom. `size` is that height in tenths
 * (`scene.ts`). This used to be `max(9, 130·scale)·size/9`, whose floor grew
 * with the font: zoomed out to a whole ballroom, a 40in label drew at 40px and
 * covered the room. The floor here is the same for every label, and only
 * keeps small text readable at overview zoom.
 */
const LABEL_MIN_PX = 9;
function labelFontPx(size: number | undefined, scale: number): number {
  return Math.min(4000, Math.max(LABEL_MIN_PX, (size ?? 9) * 10 * scale));
}

function colorRefToCss(color: number, paper: boolean): string {
  const r = color & 0xff;
  const g = (color >> 8) & 0xff;
  const b = (color >> 16) & 0xff;
  // White strokes vanish on a light sheet and near-black vanishes on a dark
  // one; flip only those two extremes so plans stay legible either way.
  if (paper && r > 235 && g > 235 && b > 235) return '#353535';
  if (!paper && r < 40 && g < 40 && b < 40) return '#ffffff';
  if (!paper) {
    // Dark pens (navy, maroon, forest green) all but vanish on the black
    // sheet. Lift them toward white, keeping the hue, until they read.
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    // A full-strength red or orange already reads on black. Lifting it turned
    // the red of a dimension into pink. Pure blue still needs the lift.
    const vivid = Math.max(r, g, b) >= 200 && lum >= 0.2;
    if (lum < 0.45 && !vivid) {
      const t = Math.min(0.6, (0.45 - lum) / (1 - lum) + 0.15);
      const lift = (c: number) => Math.round(c + (255 - c) * t);
      return `rgb(${lift(r)},${lift(g)},${lift(b)})`;
    }
  }
  return `rgb(${r},${g},${b})`;
}

/** Picks a grid step so lines land roughly `target` pixels apart. */
/** Returns a ruler/grid major step in logical units for the current zoom. */
function gridStepUnits(scale: number, targetPx: number, system: UnitSystem): number {
  if (system === 'metric') {
    const metres = [0.1, 0.2, 0.5, 1, 2, 5, 10, 25, 50];
    return metres.map((m) => m * UNITS_PER_METRE).find((u) => u * scale > targetPx) ?? 100 * UNITS_PER_METRE;
  }
  const feet = [1, 2, 5, 10, 25, 50, 100, 250];
  return feet.map((f) => f * UNITS_PER_FOOT).find((u) => u * scale > targetPx) ?? 500 * UNITS_PER_FOOT;
}

function rulerLabel(logical: number, system: UnitSystem): string {
  if (system === 'metric') {
    const metres = logical / UNITS_PER_METRE;
    if (Math.abs(metres) < 1) return `${Math.round(metres * 100)}cm`;
    return Number.isInteger(metres) ? `${metres}m` : `${metres.toFixed(1)}m`;
  }
  return `${Math.round(logical / UNITS_PER_FOOT)}′`;
}

export function PlanCanvas({
  scene,
  visibleLayers,
  lockedLayers,
  hiddenObjectIds,
  lockedObjectIds,
  onUnlockLayer,
  paper,
  showGrid = true,
  objectSnap = true,
  background = null,
  sightlineMarkers = [],
  floorArea = null,
  fitToken,
  zoomRequest,
  focusRequest,
  selection,
  focusIds = null,
  onSelect,
  onContextMenu,
  onStackCandidates,
  onLockedClick,
  stackPeekItems = null,
  onStackCycle,
  showStackPeek = true,
  placeOnParentId = null,
  warningIds,
  placeOnLabel = null,
  stackSet = null,
  onMoveSelection,
  followIds,
  onDragOutOfWindow,
  clientToPlanRef,
  transformTarget = null,
  onResizeTo,
  onRotateBy,
  editable,
  onCursor,
  onZoom,
  onDropItem,
  onDropGear,
  snapStep = 0,
  wheelPrimary = 'pan',
  wheelInvertZoom = false,
  measureColor,
  viewRotation = 0,
  onViewRotationChange,
  levelLabels = false,
  units = 'imperial',
  pointerMode,
  spanFrom,
  pathPoints = [],
  pathGuide = null,
  pathAngleLock = 'free',
  readout,
  onFinishMeasure,
  onCanvasClick,
  onToggleHand,
  directPaths = [],
  onMovePoint,
  textEditor = null,
  onEditText,
  onTextEditorChange,
  onTextEditorCommit,
  onTextEditorBlur,
  onTextEditorCancel,
  wallEdit = null,
  onPickWall,
  onWallGesture,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<View>({ scale: 0.05, offsetX: 0, offsetY: 0 });
  const [size, setSize] = useState({ width: 800, height: 600 });
  /**
   * The view angle actually on screen. A quarter-turn step eases over a few
   * frames so it reads as the sheet turning rather than a jump cut; a trackpad
   * twist or a compass drag is followed directly.
   */
  const [rotation, setShownRotation] = useState(() => normalizeDegrees(viewRotation));
  const rotationRef = useRef(rotation);
  rotationRef.current = rotation;
  /** Where the view is heading, so a fit during a turn fits the final angle. */
  const targetRotationRef = useRef(normalizeDegrees(viewRotation));
  targetRotationRef.current = normalizeDegrees(viewRotation);
  /** Set while the compass or a trackpad drives the angle: follow it directly. */
  const followRotationRef = useRef(false);
  useEffect(() => {
    const target = normalizeDegrees(viewRotation);
    const from = rotationRef.current;
    const delta = normalizeDegrees(target - from);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (Math.abs(delta) < 30 || reduce || followRotationRef.current) {
      if (from !== target) setShownRotation(target);
      return;
    }
    const start = performance.now();
    let frame = window.requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - start) / 200);
      const eased = 1 - Math.pow(1 - t, 3);
      setShownRotation(t >= 1 ? target : normalizeDegrees(from + delta * eased));
      if (t < 1) frame = window.requestAnimationFrame(step);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [viewRotation]);
  /**
   * The compass: click puts north back up, drag turns the view freely
   * (Shift steps 15°). The drag measures the pointer's bearing about the
   * compass's own centre, so it turns like a dial under the finger.
   */
  const compassDragRef = useRef<{
    cx: number;
    cy: number;
    grab: number;
    from: number;
    moved: boolean;
  } | null>(null);
  const bearing = (x: number, y: number, cx: number, cy: number) =>
    (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
  const onCompassPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    compassDragRef.current = {
      cx,
      cy,
      grab: bearing(e.clientX, e.clientY, cx, cy),
      from: targetRotationRef.current,
      moved: false,
    };
  };
  const onCompassPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = compassDragRef.current;
    if (!drag) return;
    // A press that barely moves is a click (reset), not a turn.
    if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 4) return;
    const turned = drag.from + normalizeDegrees(bearing(e.clientX, e.clientY, drag.cx, drag.cy) - drag.grab);
    drag.moved = true;
    followRotationRef.current = true;
    onViewRotationChange?.(snapDegrees(turned, e.shiftKey ? 15 : 0));
  };
  const onCompassPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = compassDragRef.current;
    compassDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    followRotationRef.current = false;
    if (drag && !drag.moved) onViewRotationChange?.(0);
  };

  /** The view turns about the middle of the canvas. */
  const pivot = useMemo(() => ({ x: size.width / 2, y: size.height / 2 }), [size.width, size.height]);
  /** A client point as a point of the upright frame the plan mapping works in. */
  const clientToFrame = (clientX: number, clientY: number, rect: DOMRect) =>
    screenToFrame({ x: clientX - rect.left, y: clientY - rect.top }, pivot, rotation);
  const [backgroundImage, setBackgroundImage] = useState<HTMLImageElement | null>(null);
  const panRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  /**
   * How far the pointer travelled since the last right-button press.
   *
   * Right-drag pans and right-click opens the menu, and the only thing that
   * separates them is whether the pointer moved. Without this the menu would
   * appear at the end of every pan, which is why it was easier to suppress the
   * menu entirely than to get this right.
   */
  const rightPressRef = useRef<{ x: number; y: number; moved: number } | null>(null);
  const moveRef = useRef<{
    startX: number;
    startY: number;
    /** What is being dragged; the selection prop can lag a render behind. */
    ids?: number[];
    /** Corners of neighbouring walls that follow, worked out on the first move. */
    joined?: JoinedEnd[];
    /** Snap targets without those neighbours, which are moving too. */
    snapBounds?: Map<number, Bounds>;
    snapFeats?: SnapFeatures;
  } | null>(null);
  /**
   * A press with the Line tool on the body of an existing wall. It stays a
   * click (the start of a new line) unless it drags, and then it moves that
   * wall instead of drawing a second one over it.
   */
  const wallGrabRef = useRef<{ id: number; clientX: number; clientY: number; plan: PlanPoint; resolved: PlanPoint } | null>(null);
  const pointMoveRef = useRef<{
    pathNodeId: number;
    pointIndex: number;
    x: number;
    y: number;
  } | null>(null);
  const wallDragRef = useRef<{
    index: number;
    gesture: 'push' | 'curve' | 'length';
    originX: number;
    originY: number;
    nx: number;
    ny: number;
    tx: number;
    ty: number;
    baseLength: number;
    baseAmount: number;
    amount: number;
  } | null>(null);
  const [wallDragPreview, setWallDragPreview] = useState<{
    index: number;
    amount: number;
    baseAmount: number;
    baseLength: number;
    nx: number;
    ny: number;
    tx: number;
    ty: number;
    gesture: 'push' | 'curve' | 'length';
  } | null>(null);
  const [pointPreview, setPointPreview] = useState<{
    pathNodeId: number;
    pointIndex: number;
    x: number;
    y: number;
  } | null>(null);
  const [nudge, setNudge] = useState<{ dx: number; dy: number } | null>(null);
  /** A live resize/rotate drag on the transform handles. */
  const transformRef = useRef<{
    nodeId: number;
    handle: HandleId;
    /** The frame as it stood when the handle was grabbed. */
    frame: TransformFrame;
    startX: number;
    startY: number;
    /** Pointer bearing when a rotate grip was grabbed. */
    grabAngle: number;
    width: number;
    height: number;
    rotateBy: number;
    /** A joined drape section swings about its joint rather than its middle. */
    pivot?: JointPoint;
    /** That section's other joint, which can click onto a joint it swings past. */
    free?: JointPoint | null;
  } | null>(null);
  const [transformPreview, setTransformPreview] = useState<{
    handle: HandleId;
    width: number;
    height: number;
    rotateBy: number;
    pivot?: JointPoint;
    /** The joint the free end has clicked onto, while it holds. */
    caught?: JointPoint | null;
  } | null>(null);
  /** The handle under the pointer, so the cursor can say what a drag would do. */
  const [hoverHandle, setHoverHandle] = useState<HandleId | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [peekStack, setPeekStack] = useState<Array<{ id: number; name: string }>>([]);
  const [peekCardPos, setPeekCardPos] = useState<{ x: number; y: number } | null>(null);
  /** A locked item under the pointer, offered for unlocking. */
  const [lockedHover, setLockedHover] = useState<{ x: number; y: number; layer: string; name: string } | null>(
    null,
  );
  const lockedHoverTimerRef = useRef<number | null>(null);
  const keepLockedHover = useCallback(() => {
    if (lockedHoverTimerRef.current != null) window.clearTimeout(lockedHoverTimerRef.current);
    lockedHoverTimerRef.current = null;
  }, []);
  const dropLockedHover = useCallback(() => {
    // A short grace so the pointer can travel from the item onto the button.
    if (lockedHoverTimerRef.current != null) return;
    lockedHoverTimerRef.current = window.setTimeout(() => {
      lockedHoverTimerRef.current = null;
      setLockedHover(null);
    }, 700);
  }, []);
  const pointerScreenRef = useRef<{ x: number; y: number } | null>(null);
  const measureClickRef = useRef<{ t: number; x: number; y: number } | null>(null);
  /** The press that started a two-click tool, so a drag can finish it on release. */
  const dragSpanRef = useRef<{ x: number; y: number; from: PlanPoint } | null>(null);
  /** A press on a locked item, reported on release if it stayed a click. */
  const lockedPressRef = useRef<{ id: number; layer: string; itemLocked: boolean } | null>(null);
  const stackCycleRef = useRef<{ key: string; index: number; ids: number[] } | null>(null);
  const [dropping, setDropping] = useState<{
    kind: 'inventory' | 'gear';
    label: string;
    x: number;
    y: number;
  } | null>(null);
  /**
   * Held space pans, so navigating never fights the selection tools.
   *
   * Deliberately NOT part of the tool machine: Space is a transient modifier
   * held during another operation, and the tool value describes what the *next*
   * click will do. Folding one into the other is the kind of coupling this
   * rebuild removed. The persistent Hand tool, which is a tool, lives in the
   * machine — it used to be a fourteenth cell here, force-cleared from an
   * effect because nothing enforced its exclusivity.
   */
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [shiftHeld, setShiftHeld] = useState(false);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  /** The wall corner, line end or object corner a drawing click would land on. */
  const [pointSnap, setPointSnap] = useState<{ x: number; y: number } | null>(null);
  /** Rubber-band rectangle, in plan units, while dragging on empty space. */
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const marqueeRef = useRef<{ x0: number; y0: number } | null>(null);
  /** Guides shown while a snap is holding, in plan coordinates. */
  const [guides, setGuides] = useState<SnapGuides>({});
  const viewRef = useRef(view);
  const queuedViewRef = useRef<View | null>(null);
  /**
   * The sheet size the current view was laid out for. A fit records the size
   * it fitted to, so a resize that lands after it is not shifted twice.
   */
  const sheetSizeRef = useRef({ width: 0, height: 0 });
  const viewFrameRef = useRef<number | null>(null);
  const hoverFrameRef = useRef<number | null>(null);
  const hoverPointRef = useRef<{ x: number; y: number } | null>(null);

  /**
   * Geometry bounds and display colours change only with the document. Keeping
   * them out of the animation loop makes hit-testing and viewport culling cheap.
   */
  const preparedAll = useMemo<PreparedPrimitive[]>(() => {
    if (!scene) return [];
    return scene.primitives.map((primitive) => {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < primitive.pts.length; i += 2) {
        minX = Math.min(minX, primitive.pts[i]);
        minY = Math.min(minY, primitive.pts[i + 1]);
        maxX = Math.max(maxX, primitive.pts[i]);
        maxY = Math.max(maxY, primitive.pts[i + 1]);
      }
      if (primitive.type === 'text' && primitive.text && primitive.pts.length >= 2) {
        const lines = primitive.text.replace(/\r/g, '').split('\n');
        const height = Math.max(40, (primitive.textStyle?.size ?? 9) * 10);
        const width = Math.max(
          height,
          ...lines.map((line) => Math.max(1, line.length) * height * 0.58),
        );
        const totalHeight = Math.max(height, lines.length * height * 1.2);
        const angle = ((primitive.textStyle?.angleDegrees ?? 0) * Math.PI) / 180;
        const rotatedWidth = Math.abs(width * Math.cos(angle)) + Math.abs(totalHeight * Math.sin(angle));
        const rotatedHeight = Math.abs(width * Math.sin(angle)) + Math.abs(totalHeight * Math.cos(angle));
        minX = primitive.pts[0] - rotatedWidth / 2;
        maxX = primitive.pts[0] + rotatedWidth / 2;
        minY = primitive.pts[1] - rotatedHeight / 2;
        maxY = primitive.pts[1] + rotatedHeight / 2;
      }
      return {
        primitive,
        minX,
        minY,
        maxX,
        maxY,
        paperColor: colorRefToCss(primitive.color, true),
        darkColor: colorRefToCss(primitive.color, false),
        style: resolveStyle(primitive),
      };
    });
  }, [scene]);

  /** What is drawn: everything except objects hidden one by one in Layers. */
  const prepared = useMemo(
    () =>
      hiddenObjectIds?.size
        ? preparedAll.filter((item) => !hiddenObjectIds.has(item.primitive.selectId))
        : preparedAll,
    [preparedAll, hiddenObjectIds],
  );

  /** What can be clicked: drawn objects minus the ones locked one by one. */
  const pickable = useMemo(
    () =>
      lockedObjectIds?.size
        ? prepared.filter((item) => !lockedObjectIds.has(item.primitive.selectId))
        : prepared,
    [prepared, lockedObjectIds],
  );

  const selectionSet = useMemo(() => new Set(selection), [selection]);
  const followSet = useMemo(() => new Set(followIds ?? []), [followIds]);
  const focusSet = useMemo(
    () => (focusIds == null ? null : new Set(focusIds)),
    [focusIds],
  );

  /** Selectable ids on a locked layer, so a rubber band can skip them. */
  const lockedIds = useMemo(() => {
    const out = new Set<number>(lockedObjectIds ?? []);
    if (!lockedLayers?.size) return out;
    for (const item of prepared) {
      if (lockedLayers.has(item.primitive.discipline)) out.add(item.primitive.selectId);
    }
    return out;
  }, [prepared, lockedLayers, lockedObjectIds]);

  /**
   * One combined bound per selectable object, rebuilt only when layers change.
   *
   * Locked objects are deliberately still in here. Locking a layer means "do
   * not let me move this by accident", not "pretend it is not there" — snapping
   * a deck flush to a locked wall is exactly why the wall got locked.
   */
  const objectBounds = useMemo(() => {
    const result = new Map<number, Bounds>();
    for (const item of prepared) {
      const p = item.primitive;
      if (!visibleLayers.has(p.discipline) || !Number.isFinite(item.minX)) continue;
      const current = result.get(p.selectId);
      if (current) {
        current.minX = Math.min(current.minX, item.minX);
        current.minY = Math.min(current.minY, item.minY);
        current.maxX = Math.max(current.maxX, item.maxX);
        current.maxY = Math.max(current.maxY, item.maxY);
      } else {
        result.set(p.selectId, {
          minX: item.minX,
          minY: item.minY,
          maxX: item.maxX,
          maxY: item.maxY,
        });
      }
    }
    return result;
  }, [prepared, visibleLayers]);

  /**
   * Walls, free lines and dimension ends a drag or a drawing click can snap
   * to. Built once per layer change, like `objectBounds`.
   */
  const snapFeatures = useMemo<SnapFeatures>(
    () => ({
      segments: collectSnapSegments(
        prepared.map((item) => ({
          type: item.primitive.type,
          pts: item.primitive.pts,
          selectId: item.primitive.selectId,
          layer: item.primitive.layer,
          owner: item.primitive.owner,
          penWidth: item.primitive.penWidth,
          visible: visibleLayers.has(item.primitive.discipline),
        })),
      ),
    }),
    [prepared, visibleLayers],
  );

  /** Visible drawn geometry, for keeping wall corners joined on a drag. */
  const joinPrimitives = useMemo<JoinPrimitive[]>(
    () =>
      prepared
        .filter((item) => visibleLayers.has(item.primitive.discipline))
        .map((item) => item.primitive),
    [prepared, visibleLayers],
  );

  /**
   * Drape sections and uprights with their joints (the upright circles), so a
   * drag can lock one section's end onto the next. Rebuilt with the layers.
   */
  const jointItems = useMemo(
    () =>
      collectJointItems(
        prepared.map((item) => ({
          type: item.primitive.type,
          pts: item.primitive.pts,
          selectId: item.primitive.selectId,
          owner: item.primitive.owner,
          visible: visibleLayers.has(item.primitive.discipline),
        })),
      ),
    [prepared, visibleLayers],
  );

  /** Round tables use a circular selection ring instead of a square AABB. */
  const roundSelectionIds = useMemo(() => {
    const round = new Set<number>();
    for (const item of prepared) {
      const name = item.primitive.owner ?? item.primitive.cls ?? '';
      const cat = classify(name).category;
      if (cat === 'table-round') {
        round.add(item.primitive.selectId);
        continue;
      }
      if (/\bhalf.?round\b|\bquarter.?round\b/i.test(name)) continue;
      if (/\b(circular|round)\b/i.test(name) && /\b(table|top)\b/i.test(name)) {
        round.add(item.primitive.selectId);
      } else if (/\bround\b/i.test(name) && /\d/.test(name) && /\btable\b/i.test(name)) {
        round.add(item.primitive.selectId);
      }
    }
    return round;
  }, [prepared]);

  /**
   * The transform frame for the one selected object, or null.
   *
   * Centre comes from the drawn bounds so the handles sit on what is on screen;
   * width, height, and angle come from the document, because the world-aligned
   * bounding box of a rotated object is not its rectangle.
   */
  const transformFrame = useMemo<TransformFrame | null>(() => {
    if (!editable || !transformTarget || selection.length !== 1) return null;
    if (selection[0] !== transformTarget.nodeId) return null;
    if (!(transformTarget.width > 0) || !(transformTarget.height > 0)) return null;
    const b = objectBounds.get(transformTarget.nodeId);
    if (!b) return null;
    return {
      cx: (b.minX + b.maxX) / 2,
      cy: (b.minY + b.maxY) / 2,
      width: transformTarget.width,
      height: transformTarget.height,
      angle: transformTarget.angleDegrees ?? 0,
    };
  }, [editable, transformTarget, selection, objectBounds]);

  /** Handles are a select-mode affordance; they must not fight another tool. */
  const handlesLive = transformFrame != null && pointerMode.mode === 'select' && !wallEdit?.editable;

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useEffect(() => {
    if (!background?.dataUrl) {
      setBackgroundImage(null);
      return;
    }
    let live = true;
    const image = new Image();
    image.onload = () => {
      if (live) setBackgroundImage(image);
    };
    image.onerror = () => {
      if (live) setBackgroundImage(null);
    };
    image.src = background.dataUrl;
    return () => {
      live = false;
    };
  }, [background?.dataUrl]);

  /** Coalesce high-frequency input so React and the canvas render at most once per frame. */
  const scheduleView = useCallback((update: (current: View) => View) => {
    queuedViewRef.current = update(queuedViewRef.current ?? viewRef.current);
    if (viewFrameRef.current != null) return;
    viewFrameRef.current = window.requestAnimationFrame(() => {
      viewFrameRef.current = null;
      const next = queuedViewRef.current;
      queuedViewRef.current = null;
      if (!next) return;
      viewRef.current = next;
      setView(next);
    });
  }, []);

  const cursorFrameRef = useRef<number | null>(null);
  const queuedCursorRef = useRef<{ x: number; y: number } | null | undefined>(undefined);
  const scheduleCursor = useCallback(
    (position: { x: number; y: number } | null) => {
      if (!onCursor) return;
      queuedCursorRef.current = position;
      if (cursorFrameRef.current != null) return;
      cursorFrameRef.current = window.requestAnimationFrame(() => {
        cursorFrameRef.current = null;
        const next = queuedCursorRef.current;
        queuedCursorRef.current = undefined;
        if (next === undefined) return;
        onCursor(next);
      });
    },
    [onCursor],
  );

  const stackPeekTimerRef = useRef<number | null>(null);
  const lastStackPeekKeyRef = useRef('');
  const publishStackCandidates = useCallback(
    (peek: Array<{ id: number; name: string }>) => {
      if (!onStackCandidates) return;
      const key = peek.map((item) => item.id).join(',');
      if (key === lastStackPeekKeyRef.current) return;
      lastStackPeekKeyRef.current = key;
      if (stackPeekTimerRef.current != null) window.clearTimeout(stackPeekTimerRef.current);
      // Keep the hover card local and snappy; only lift to App after the set settles.
      stackPeekTimerRef.current = window.setTimeout(() => {
        stackPeekTimerRef.current = null;
        onStackCandidates(peek);
      }, peek.length >= 2 ? 120 : 0);
    },
    [onStackCandidates],
  );

  const nudgeFrameRef = useRef<number | null>(null);
  const queuedNudgeRef = useRef<{ dx: number; dy: number; guides: SnapGuides } | null>(null);
  const scheduleNudge = useCallback((next: { dx: number; dy: number }, guides: SnapGuides) => {
    queuedNudgeRef.current = { ...next, guides };
    if (nudgeFrameRef.current != null) return;
    nudgeFrameRef.current = window.requestAnimationFrame(() => {
      nudgeFrameRef.current = null;
      const queued = queuedNudgeRef.current;
      queuedNudgeRef.current = null;
      if (!queued) return;
      setGuides(queued.guides);
      setNudge({ dx: queued.dx, dy: queued.dy });
    });
  }, []);

  useEffect(
    () => () => {
      if (viewFrameRef.current != null) window.cancelAnimationFrame(viewFrameRef.current);
      if (hoverFrameRef.current != null) window.cancelAnimationFrame(hoverFrameRef.current);
      if (cursorFrameRef.current != null) window.cancelAnimationFrame(cursorFrameRef.current);
      if (nudgeFrameRef.current != null) window.cancelAnimationFrame(nudgeFrameRef.current);
      if (stackPeekTimerRef.current != null) window.clearTimeout(stackPeekTimerRef.current);
    },
    [],
  );

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    // Opening or closing a side panel resizes the sheet. The view used to keep
    // its top-left offset, so the plan slid sideways (half of it off screen
    // when the gear library opened). Shift the offset by half the change so the
    // point at the middle of the sheet stays at the middle.
    sheetSizeRef.current = { width: el.clientWidth, height: el.clientHeight };
    const observer = new ResizeObserver(() => {
      const next = { width: el.clientWidth, height: el.clientHeight };
      const last = sheetSizeRef.current;
      const dx = (next.width - last.width) / 2;
      const dy = (next.height - last.height) / 2;
      const settled = last.width >= 10 && last.height >= 10 && next.width >= 10 && next.height >= 10;
      sheetSizeRef.current = next;
      if (settled && (dx || dy)) {
        const moved = rotateVector({ x: dx, y: dy }, -targetRotationRef.current);
        const shift = (v: View): View => ({ ...v, offsetX: v.offsetX + moved.x, offsetY: v.offsetY + moved.y });
        // From React's latest state, not viewRef: a fit earlier in this same
        // frame may not have reached the ref's sync effect yet.
        if (queuedViewRef.current) queuedViewRef.current = shift(queuedViewRef.current);
        setView((current) => {
          const shifted = shift(current);
          viewRef.current = shifted;
          return shifted;
        });
      }
      setSize(next);
    });
    observer.observe(el);
    setSize(sheetSizeRef.current);
    return () => observer.disconnect();
  }, []);

  /** Fits the whole room on the sheet. Returns false when there is nothing to fit to yet. */
  const fit = useCallback((): boolean => {
    const room = scene?.roomExtent ?? scene?.extent;
    if (!room) return false;

    // Fit the room plus what is drawn just outside it. Fitting the walls alone
    // put the room's own dimension strings, which sit outside the walls, half
    // off the sheet on every freshly opened plan. Anything further than a
    // fifth of the room away (a stray object, a title block) is still ignored
    // so one outlier cannot shrink the room to a speck. A small margin on top
    // leaves room for the dimension text itself, which the extent cannot see.
    const roomW = Math.max(room.maxX - room.minX, 1);
    const roomH = Math.max(room.maxY - room.minY, 1);
    const reach = Math.max(roomW, roomH) * 0.2;
    const all = scene?.extent ?? room;
    const near = {
      minX: Math.max(Math.min(room.minX, all.minX), room.minX - reach),
      minY: Math.max(Math.min(room.minY, all.minY), room.minY - reach),
      maxX: Math.min(Math.max(room.maxX, all.maxX), room.maxX + reach),
      maxY: Math.min(Math.max(room.maxY, all.maxY), room.maxY + reach),
    };
    const margin = Math.max(near.maxX - near.minX, near.maxY - near.minY) * 0.04;
    const target = {
      minX: near.minX - margin,
      minY: near.minY - margin,
      maxX: near.maxX + margin,
      maxY: near.maxY + margin,
    };

    // Measure the sheet here rather than trusting `size`.
    //
    // `size` starts at a placeholder and only becomes real once the
    // ResizeObserver's update has been rendered — a render later than the
    // first fit, which React flushes while the placeholder is still in state.
    // Fitting to that placeholder left every freshly mounted plan at the wrong
    // zoom and off centre until the Fit button was pressed a second time. The
    // element knows its own size at every one of those moments, so ask it.
    const el = wrapRef.current;
    const width = el ? el.clientWidth : size.width;
    const height = el ? el.clientHeight : size.height;
    if (width < 10 || height < 10) return false;
    sheetSizeRef.current = { width, height };

    // A turned view is fitted by the room's footprint as it shows on screen,
    // and centred on the point the view turns about. Rulers are hidden while
    // turned, so their gutter is not reserved.
    const turned = targetRotationRef.current;
    const gutter = turned ? 0 : RULER;
    const padX = Math.max(width - gutter - 72, 1);
    const padY = Math.max(height - gutter - 72, 1);
    const rawW = Math.max(target.maxX - target.minX, 1);
    const rawH = Math.max(target.maxY - target.minY, 1);
    const r = (turned * Math.PI) / 180;
    const w = Math.abs(rawW * Math.cos(r)) + Math.abs(rawH * Math.sin(r));
    const h = Math.abs(rawW * Math.sin(r)) + Math.abs(rawH * Math.cos(r));
    const scale = Math.min(4, Math.max(0.0015, Math.min(padX / w, padY / h)));
    const cx = (target.minX + target.maxX) / 2;
    const cy = (target.minY + target.maxY) / 2;
    const next = {
      scale,
      offsetX: (width + gutter) / 2 - cx * scale,
      offsetY: (height + gutter) / 2 + cy * scale,
    };
    viewRef.current = next;
    setView(next);
    return true;
  }, [scene, size.width, size.height]);

  // Space temporarily pans and H toggles a persistent Hand tool. Both are
  // ignored while typing, so navigation never eats text-field input.
  //
  // H asks the machine for the Hand tool rather than setting local state, so
  // picking it puts down whatever else was in hand — the exclusivity that used
  // to be patched in by an effect further down this file.
  const toggleHandRef = useRef(onToggleHand);
  toggleHandRef.current = onToggleHand;
  useEffect(() => {
    const typing = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpaceHeld(true);
      } else if (e.key.toLowerCase() === 'h' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat) {
        e.preventDefault();
        toggleHandRef.current?.();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false);
    };
    // Releasing space outside the window would otherwise leave panning stuck on.
    const blur = () => setSpaceHeld(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);

  /**
   * Fits the view, but only when asked.
   *
   * `fit` is rebuilt whenever the scene object changes, and every edit produces
   * a new scene — so depending on it here meant each change re-fitted the view.
   * Zoom in on a corner, move one chair, and you were thrown back out to the
   * whole room before the change appeared. The view is the user's; nothing but
   * an explicit request may move it.
   *
   * `fitToken` is bumped when a plan is opened and by the Fit command, which
   * covers both times a fit is actually wanted. The first fit still happens on
   * its own, once the canvas has a size and something to show.
   */
  const fitRef = useRef(fit);
  fitRef.current = fit;
  const fittedFor = useRef<number | null>(null);

  useEffect(() => {
    if (fittedFor.current === fitToken) return;
    if (!scene) return;
    // Only record the token once a fit actually happened, so a canvas that has
    // no size yet is fitted on the render that gives it one.
    if (fitRef.current()) fittedFor.current = fitToken;
  }, [fitToken, scene, size.width]);

  useEffect(() => {
    onZoom?.(view.scale);
  }, [view.scale, onZoom]);

  const zoomBy = (factor: number) => {
    // The middle of the screen, which is also the point a turned view turns about.
    const cx = rotation ? pivot.x : (size.width + RULER) / 2;
    const cy = rotation ? pivot.y : (size.height + RULER) / 2;
    scheduleView((v) => {
      const scale = Math.min(4, Math.max(0.0015, v.scale * factor));
      const k = scale / v.scale;
      return { scale, offsetX: cx - (cx - v.offsetX) * k, offsetY: cy - (cy - v.offsetY) * k };
    });
  };

  const zoomByRef = useRef(zoomBy);
  zoomByRef.current = zoomBy;
  // Jump to an item or a problem: glide there, then pulse a ring round it.
  const focusSeen = useRef(focusRequest?.n ?? 0);
  const [pulse, setPulse] = useState<{ n: number; x: number; y: number; d: number } | null>(null);
  useEffect(() => {
    if (!focusRequest || focusRequest.n === focusSeen.current) return;
    focusSeen.current = focusRequest.n;
    const el = wrapRef.current;
    const width = el ? el.clientWidth : size.width;
    const height = el ? el.clientHeight : size.height;
    if (width < 10 || height < 10) return;
    const gutter = targetRotationRef.current ? 0 : RULER;
    const span = Math.max(focusRequest.span, 120);
    const scale = Math.min(4, Math.max(0.0015, Math.min(width - gutter, height - gutter) / (span * 3)));
    const next = {
      scale,
      offsetX: (width + gutter) / 2 - focusRequest.x * scale,
      offsetY: (height + gutter) / 2 + focusRequest.y * scale,
    };
    const from = viewRef.current;
    const ring = {
      n: focusRequest.n,
      x: (width + gutter) / 2,
      y: (height + gutter) / 2,
      d: Math.max(36, (focusRequest.ringSpan ?? focusRequest.span) * scale + 24),
    };
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !from.scale) {
      viewRef.current = next;
      setView(next);
      if (focusRequest.ringSpan !== 0) setPulse(ring);
      return;
    }
    // Ease scale in log space and keep the target point moving in a straight
    // line on screen, so the item slides in rather than swinging.
    const fx = (width + gutter) / 2;
    const fy = (height + gutter) / 2;
    const startX = (fx - from.offsetX) / from.scale;
    const startY = (from.offsetY - fy) / from.scale;
    const start = performance.now();
    let done = false;
    let frame = window.requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - start) / 280);
      const e = 1 - Math.pow(1 - t, 3);
      const k = Math.exp(Math.log(from.scale) + (Math.log(scale) - Math.log(from.scale)) * e);
      const cx = startX + (focusRequest.x - startX) * e;
      const cy = startY + (focusRequest.y - startY) * e;
      const v = t >= 1 ? next : { scale: k, offsetX: fx - cx * k, offsetY: fy + cy * k };
      viewRef.current = v;
      setView(v);
      if (t < 1) frame = window.requestAnimationFrame(step);
      else {
        done = true;
        if (focusRequest.ringSpan !== 0) setPulse(ring);
      }
    });
    return () => {
      window.cancelAnimationFrame(frame);
      // Cut short (a resize): land on the item rather than stop halfway.
      if (!done) {
        viewRef.current = next;
        setView(next);
        if (focusRequest.ringSpan !== 0) setPulse(ring);
      }
    };
  }, [focusRequest, size.width, size.height]);
  useEffect(() => {
    if (!pulse) return;
    const timer = window.setTimeout(() => setPulse((p) => (p === pulse ? null : p)), 1300);
    return () => window.clearTimeout(timer);
  }, [pulse]);

  const zoomSeen = useRef(zoomRequest?.n ?? 0);
  useEffect(() => {
    if (!zoomRequest || zoomRequest.n === zoomSeen.current) return;
    zoomSeen.current = zoomRequest.n;
    zoomByRef.current(zoomRequest.factor);
  }, [zoomRequest]);

  // Resize the backing store only when the CSS size or DPR changes — reallocating
  // on every hover/nudge paint was a major stutter with dense seating.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const nextW = Math.floor(size.width * dpr);
    const nextH = Math.floor(size.height * dpr);
    if (canvas.width !== nextW) canvas.width = nextW;
    if (canvas.height !== nextH) canvas.height = nextH;
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;
  }, [size.width, size.height]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const sheet = paper ? '#fbfbfb' : '#030303';
    ctx.fillStyle = sheet;
    ctx.fillRect(0, 0, size.width, size.height);

    if (!scene) {
      drawRulers(ctx, size, view, paper, units);
      return;
    }

    // Everything below draws in the upright frame. A turned view turns the
    // whole frame about the middle of the canvas, so the drawing code needs no
    // change; only what can be seen (the corners reach further) and which way
    // text faces have to know.
    const box = visibleFrameBox(size.width, size.height, pivot, rotation);
    ctx.save();
    let restoreText: (() => void) | null = null;
    if (rotation) {
      ctx.translate(pivot.x, pivot.y);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.translate(-pivot.x, -pivot.y);
      restoreText = keepTextReadable(ctx);
    }

    const { scale, offsetX } = view;
    const tx = (x: number) => x * scale + offsetX;
    const ty = (y: number) => screenY(view, y);
    // Leave a screen-space margin for strokes and labels; everything beyond it
    // is invisible and need not be sent through the canvas drawing pipeline.
    const viewportPad = 36 / scale;
    const viewport = {
      minX: (box.x - offsetX - 36) / scale,
      minY: planY(view, box.y + box.height + 36),
      maxX: (box.x + box.width - offsetX + 36) / scale,
      maxY: planY(view, box.y - 36),
    };

    if (background?.visible && backgroundImage) {
      const centreX = tx(background.x + background.width / 2);
      const centreY = ty(background.y + background.height / 2);
      ctx.save();
      ctx.globalAlpha = background.opacity;
      ctx.globalCompositeOperation = background.blendMode === 'normal' ? 'source-over' : background.blendMode;
      ctx.filter =
        `brightness(${background.brightness}) contrast(${background.contrast}) ` +
        `saturate(${background.saturation}) grayscale(${background.grayscale})`;
      ctx.translate(centreX, centreY);
      ctx.rotate((background.rotation * Math.PI) / 180);
      ctx.scale(background.flipX ? -1 : 1, background.flipY ? -1 : 1);
      ctx.drawImage(
        backgroundImage,
        (-background.width * scale) / 2,
        (-background.height * scale) / 2,
        background.width * scale,
        background.height * scale,
      );
      ctx.restore();
    }

    if (rotation) {
      // The grid fills the visible part of the frame, not just the canvas
      // rectangle, or the corners of a turned view would have no dots.
      ctx.save();
      ctx.translate(box.x, box.y);
      drawGrid(
        ctx,
        { width: box.width, height: box.height },
        { ...view, offsetX: view.offsetX - box.x, offsetY: view.offsetY - box.y },
        paper,
        showGrid,
        units,
        0,
      );
      ctx.restore();
    } else {
      drawGrid(ctx, size, view, paper, showGrid, units);
    }

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Neighbouring walls stretch live while a wall they meet is dragged.
    const joinedNow = nudge ? moveRef.current?.joined : undefined;
    const stretchByPrimitive = new Map<number, JoinedEnd[]>();
    for (const end of joinedNow ?? []) {
      const list = stretchByPrimitive.get(end.primitiveId);
      if (list) list.push(end);
      else stretchByPrimitive.set(end.primitiveId, [end]);
    }

    for (const item of prepared) {
      const stretch = nudge ? stretchByPrimitive.get(item.primitive.id) : undefined;
      const p = stretch
        ? { ...item.primitive, pts: stretchedPoints(item.primitive.pts, stretch, nudge!.dx, nudge!.dy) }
        : item.primitive;
      if (!visibleLayers.has(p.discipline)) continue;
      const isSelected = selectionSet.has(p.selectId);
      const isFollowing = !!nudge && followSet.has(p.selectId);
      const isIsolatedOut = focusSet != null && !focusSet.has(p.selectId);
      const ox = (isSelected || isFollowing) && nudge ? nudge.dx : 0;
      const oy = (isSelected || isFollowing) && nudge ? nudge.dy : 0;
      if (
        !stretch &&
        (item.maxX + ox < viewport.minX - viewportPad ||
          item.minX + ox > viewport.maxX + viewportPad ||
          item.maxY + oy < viewport.minY - viewportPad ||
          item.minY + oy > viewport.maxY + viewportPad)
      ) {
        continue;
      }

      const isHovered = !isSelected && hover != null && p.selectId === hover;

      ctx.save();
      if (isIsolatedOut) ctx.globalAlpha = 0.22;

      // A door opening is drawn in the sheet's colour, which is what makes it
      // a gap in the wall rather than a box over it.
      const ink = p.paperInk ? sheet : paper ? item.paperColor : item.darkColor;
      ctx.strokeStyle = isSelected ? '#4d94ff' : isHovered ? '#8bb9ff' : ink;
      ctx.fillStyle = ctx.strokeStyle;
      // The same pen grades the export uses. A point of paper is a different
      // number of screen pixels at every zoom, so it is converted here rather
      // than each renderer inventing its own widths — that divergence is why
      // the canvas and the print never matched.
      ctx.lineWidth = isSelected
        ? 2.2
        : isHovered
          ? 1.6
          : Math.max(
              pointsToScreenPixels(item.style.strokePoints),
              (item.style.strokeUnits ?? 0) * scale,
              // Hairlines on the black sheet read as grey; give them body.
              paper ? 0 : 1.35,
            );

      switch (p.type) {
        case 'text': {
          if (!p.text || textEditor?.nodeId === p.nodeId) break;
          const style = p.textStyle;
          const fontPx = labelFontPx(style?.size, scale);
          const family = (style?.family || 'Arial').replace(/["\\]/g, '');
          const lines = p.text.replace(/\r/g, '').split('\n');
          const lineHeight = fontPx * 1.2;
          ctx.save();
          ctx.translate(tx(p.pts[0] + ox), ty(p.pts[1] + oy));
          // In a turned view a label turns with the plan until it would read
          // upside down, then flips half a turn, so it can always be read from
          // the foot of the screen.
          // With level labels on, a label cancels the view's turn and keeps
          // the angle it has north-up.
          {
            const own = style?.angleDegrees ?? 0;
            const local = rotation && levelLabels ? own - rotation : own;
            const flip = rotation && readsUpsideDown(rotation + local) ? 180 : 0;
            ctx.rotate(((local + flip) * Math.PI) / 180);
          }
          ctx.font = `${style?.italic ? 'italic ' : ''}${style?.bold ? '700' : '400'} ${fontPx}px "${family}", -apple-system, "Segoe UI", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          // A dimension's value sits on the middle of its own line. Room
          // Viewer breaks the line behind the number; without that the line
          // ran straight through it and read as struck out.
          const knockout = p.discipline === 'measurements' && !isSelected && !isHovered;
          lines.forEach((line, index) => {
            const y = (index - (lines.length - 1) / 2) * lineHeight;
            if (knockout) {
              const width = ctx.measureText(line).width;
              const pad = fontPx * 0.25;
              const ink = ctx.fillStyle;
              ctx.fillStyle = sheet;
              ctx.fillRect(-width / 2 - pad, y - fontPx * 0.6, width + pad * 2, fontPx * 1.2);
              ctx.fillStyle = ink;
            }
            ctx.fillText(line, 0, y);
            if (style?.underline || style?.strikeOut) {
              const half = ctx.measureText(line).width / 2;
              ctx.beginPath();
              ctx.lineWidth = Math.max(1, fontPx / 14);
              if (style.underline) {
                ctx.moveTo(-half, y + fontPx * 0.52);
                ctx.lineTo(half, y + fontPx * 0.52);
              }
              if (style.strikeOut) {
                ctx.moveTo(-half, y);
                ctx.lineTo(half, y);
              }
              ctx.stroke();
            }
          });
          ctx.restore();
          break;
        }
        case 'bezier': {
          if (p.pts.length < 8) break;
          ctx.beginPath();
          ctx.moveTo(tx(p.pts[0] + ox), ty(p.pts[1] + oy));
          ctx.bezierCurveTo(
            tx(p.pts[2] + ox),
            ty(p.pts[3] + oy),
            tx(p.pts[4] + ox),
            ty(p.pts[5] + oy),
            tx(p.pts[6] + ox),
            ty(p.pts[7] + oy),
          );
          ctx.stroke();
          break;
        }
        case 'dimension': {
          ctx.save();
          // Solid, like the export and like a drawing. The dashes here were a
          // hardcoded consequence of the primitive's type, with no way to ask
          // for anything else.
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.moveTo(tx(p.pts[0] + ox), ty(p.pts[1] + oy));
          for (let i = 2; i < p.pts.length; i += 2) ctx.lineTo(tx(p.pts[i] + ox), ty(p.pts[i + 1] + oy));
          ctx.stroke();
          // An arrowhead at each end, pointing out to what is measured. Drawn
          // here only: the file has no arrow of its own to change, so this
          // costs nothing on save.
          const n = p.pts.length;
          if (n >= 4) {
            const head = dimensionArrowPx(scale);
            drawArrowhead(ctx, tx(p.pts[0] + ox), ty(p.pts[1] + oy), tx(p.pts[2] + ox), ty(p.pts[3] + oy), head);
            drawArrowhead(
              ctx,
              tx(p.pts[n - 2] + ox),
              ty(p.pts[n - 1] + oy),
              tx(p.pts[n - 4] + ox),
              ty(p.pts[n - 3] + oy),
              head,
            );
          }
          ctx.restore();
          break;
        }
        default: {
          ctx.beginPath();
          ctx.moveTo(tx(p.pts[0] + ox), ty(p.pts[1] + oy));
          for (let i = 2; i < p.pts.length; i += 2) ctx.lineTo(tx(p.pts[i] + ox), ty(p.pts[i + 1] + oy));
          if (p.type === 'polygon') ctx.closePath();
          // A deck is a surface. Nothing was ever filled here: fillStyle was set
          // for text and `fill()` was never called for geometry, so a stage read
          // as an empty outline.
          if (item.style.fill && !isSelected && !isHovered) {
            ctx.fillStyle = item.style.fill;
            ctx.fill();
            ctx.fillStyle = ctx.strokeStyle;
          } else if (p.paperInk && p.type === 'polygon' && !isSelected && !isHovered) {
            ctx.fillStyle = sheet;
            ctx.fill();
          }
          // Dashed and dotted pens, from the file or a cable's convention.
          if (item.style.dash) ctx.setLineDash(item.style.dash.map(pointsToScreenPixels));
          ctx.stroke();
          if (item.style.dash) ctx.setLineDash([]);
          break;
        }
      }
      ctx.restore();
    }

    // Overloads and clashes: a red outline, so problems show without the list.
    if (warningIds?.length) drawWarningFrames(ctx, objectBounds, warningIds, view);

    // One editable object in select mode gets the real transform frame; every
    // other case keeps the plain highlight.
    const soloTransform = handlesLive && transformFrame && selection.length === 1;
    if (soloTransform && transformFrame) {
      drawTransformFrame(
        ctx,
        transformFrame,
        view,
        transformPreview,
        nudge,
        units,
        transformTarget?.canRotate ?? false,
      );
    }
    // A selected drape section shows its joints: hollow where the run is free
    // to carry on, filled where it already shares an upright.
    if (selection.length && selection.length <= 40 && jointItems.size) {
      const marks: Array<{ x: number; y: number; joined: boolean }> = [];
      for (const id of selection) {
        const item = jointItems.get(id);
        if (!item) continue;
        for (const j of item.joints) {
          let joined = false;
          for (const [other, o] of jointItems) {
            if (other === id || o.family !== item.family) continue;
            if (o.joints.some((k) => Math.hypot(k.x - j.x, k.y - j.y) <= JOINED_EPSILON)) {
              joined = true;
              break;
            }
          }
          marks.push({ x: j.x, y: j.y, joined });
        }
      }
      // While swinging about a joint the marks would sit on the old position.
      if (marks.length && !(transformPreview?.handle === 'rotate')) drawJointMarks(ctx, marks, view, nudge);
    }
    for (const id of selection) {
      if (soloTransform) break;
      const b = objectBounds.get(id);
      if (!b) continue;
      // Crowded multi-select: light per-item frames only when the set is small.
      if (selection.length === 1 || selection.length <= 12) {
        drawSelectionFrame(
          ctx,
          b,
          view,
          nudge,
          selection.length > 1 ? 'item' : 'solo',
          roundSelectionIds.has(id) ? 'circle' : 'rect',
        );
      }
    }
    if (selection.length > 1) {
      const group = boundsOfMany(objectBounds, selection);
      if (group) drawSelectionFrame(ctx, group, view, nudge, 'group', 'rect', selection.length);
    }

    if (placeOnParentId != null) {
      const b = objectBounds.get(placeOnParentId);
      if (b) {
        drawPlaceOnSurface(ctx, b, view, paper, placeOnLabel ?? 'Place on this');
      }
    }

    if (stackSet && stackSet.length >= 2) {
      drawStackSetOverlay(ctx, objectBounds, stackSet, view, nudge, paper, units, showStackPeek);
    }

    if (wallEdit && wallEdit.walls.length) {
      for (const wall of wallEdit.walls) {
        const selected = wall.index === wallEdit.selected;
        const meta = wallChordMeta(wall);
        const preview =
          wallDragPreview && wallDragPreview.index === wall.index ? wallDragPreview : null;
        const ox = preview && preview.gesture === 'push' ? preview.nx * preview.amount : 0;
        const oy = preview && preview.gesture === 'push' ? preview.ny * preview.amount : 0;
        const curveOff =
          preview && preview.gesture === 'curve'
            ? preview.amount
            : wall.curved
              ? meta.existingOutward
              : 0;
        const lengthOff =
          preview && preview.gesture === 'length' ? preview.amount : 0;
        const ex = wall.endX + ox + (preview?.tx ?? meta.dx / meta.length) * lengthOff;
        const ey = wall.endY + oy + (preview?.ty ?? meta.dy / meta.length) * lengthOff;
        ctx.save();
        ctx.strokeStyle = selected
          ? paper
            ? 'rgba(11, 110, 203, 0.95)'
            : 'rgba(120, 190, 255, 0.95)'
          : paper
            ? 'rgba(11, 110, 203, 0.28)'
            : 'rgba(120, 190, 255, 0.35)';
        ctx.lineWidth = selected ? 3 : 1.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tx(wall.startX + ox), ty(wall.startY + oy));
        if (preview?.gesture === 'curve' || (wall.curved && preview?.gesture !== 'length')) {
          // Circular arc through the handle — same geometry the model stores.
          const sag = curveOff;
          const chord = Math.hypot(ex - (wall.startX + ox), ey - (wall.startY + oy)) || meta.length;
          const bulge = chord > 0 ? (2 * sag) / chord : 0;
          if (Math.abs(bulge) < 1e-9) {
            ctx.lineTo(tx(ex), ty(ey));
          } else {
            const pts = flattenWall(
              {
                id: 'preview',
                start: { x: wall.startX + ox, y: wall.startY + oy },
                end: { x: ex, y: ey },
                bulge,
              },
              // Keep the overlay smooth even when the sheet is zoomed far out.
              Math.min(meta.length / 48, Math.max(0.5, 2 / Math.max(view.scale, 0.02))),
            );
            for (let i = 1; i < pts.length; i++) ctx.lineTo(tx(pts[i]!.x), ty(pts[i]!.y));
          }
        } else {
          ctx.lineTo(tx(ex), ty(ey));
        }
        ctx.stroke();
        if (selected && wallEdit.editable) {
          const hx =
            preview?.gesture === 'length'
              ? (wall.startX + ex) / 2 + ox
              : meta.midX + ox + meta.nx * curveOff;
          const hy =
            preview?.gesture === 'length'
              ? (wall.startY + ey) / 2 + oy
              : meta.midY + oy + meta.ny * curveOff;
          ctx.fillStyle = paper ? '#0b6ecb' : '#8ec5ff';
          ctx.strokeStyle = paper ? '#fff' : '#141414';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(tx(hx), ty(hy), 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = paper ? 'rgba(11, 110, 203, 0.92)' : 'rgba(180, 220, 255, 0.95)';
          ctx.font = '600 11px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          const tip =
            wallEdit.gesture === 'curve'
              ? 'Curve'
              : wallEdit.gesture === 'length'
                ? 'Length'
                : 'Push';
          let measure = '';
          if (preview) {
            const delta = preview.amount - preview.baseAmount;
            if (preview.gesture === 'length') {
              measure = formatLength(preview.baseLength + preview.amount, units);
            } else if (preview.gesture === 'curve') {
              const bow = formatLength(Math.abs(preview.amount), units);
              measure = `${preview.amount >= 0 ? 'out' : 'in'} ${bow}`;
              // The numbers a curved wall is specified by, live, so the drag
              // can stop on a radius rather than on a bow depth.
              const chord = meta.length;
              if (chord > 0 && Math.abs(preview.amount) > 0.5) {
                const arc = describeArc(
                  { x: 0, y: 0 },
                  { x: chord, y: 0 },
                  (2 * preview.amount) / chord,
                );
                if (arc.radius) {
                  measure += ` · R ${formatLength(arc.radius, units)} · arc ${formatLength(arc.length, units)}`;
                }
              }
            } else {
              const signed = `${delta >= 0 ? '+' : '−'}${formatLength(Math.abs(delta), units)}`;
              measure = signed;
            }
          }
          ctx.fillText(measure ? `${tip} · ${measure}` : `Drag · ${tip}`, tx(hx), ty(hy) - 14);
          if (!preview) {
            ctx.font = '500 9px Inter, system-ui, sans-serif';
            ctx.fillText('Shift fine · Alt free', tx(hx), ty(hy) - 26);
          }
        }
        ctx.restore();
      }
    }

    if (pointerMode.mode === 'direct-select') {
      for (const path of directPaths) {
        const points = path.points.map((point) =>
          pointPreview && pointPreview.pathNodeId === path.nodeId && pointPreview.pointIndex === point.index
            ? { ...point, x: pointPreview.x, y: pointPreview.y }
            : point,
        );
        if (points.length >= 2) {
          ctx.save();
          ctx.strokeStyle = paper ? 'rgba(40, 111, 213, .55)' : 'rgba(116, 175, 255, .7)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(tx(points[0]!.x), ty(points[0]!.y));
          for (let index = 1; index < points.length; index++) {
            ctx.lineTo(tx(points[index]!.x), ty(points[index]!.y));
          }
          if (path.closed) ctx.closePath();
          ctx.stroke();
          ctx.restore();
        }
        for (const point of points) {
          const px = tx(point.x);
          const py = ty(point.y);
          ctx.save();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = path.canEdit ? '#1677e8' : '#929292';
          ctx.fillStyle = point.role === 'control' ? (paper ? '#ffffff' : '#1a1a1a') : '#1677e8';
          if (point.role === 'control') {
            ctx.beginPath();
            ctx.arc(px, py, 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillRect(px - 4.5, py - 4.5, 9, 9);
            ctx.strokeRect(px - 4.5, py - 4.5, 9, 9);
          }
          ctx.restore();
        }
      }
    }

    if (marquee) drawMarquee(ctx, marquee, view);
    if (guides.lines?.length || guides.gaps?.length || guides.points?.length) {
      drawSmartGuides(ctx, guides, view, paper, units, rotation);
    } else if (guides.x != null || guides.y != null) {
      drawGuides(
        ctx,
        guides,
        rotation
          ? { x0: box.x, y0: box.y, x1: box.x + box.width, y1: box.y + box.height }
          : { x0: RULER, y0: RULER, x1: size.width, y1: size.height },
        view,
      );
    }
    if (pointSnap && (pointerMode.mode === 'span' || pointerMode.mode === 'path')) {
      drawPointSnap(ctx, pointSnap, view);
    }

    // One rubber band, chosen by the tool rather than by testing three cells:
    // a draw tool previews its own shape, a measure or dimension previews the
    // measurement, and a line wants no dimension text because it is drawing.
    if (spanFrom && pointerMode.preview !== 'none') {
      const to = constrainSpanEnd(
        spanFrom,
        pointer ?? spanFrom,
        spanConstraintFor(String(pointerMode.preview), shiftHeld),
      );
      if (pointerMode.preview === 'measure') {
        // Measure chains its legs (the readout holds them); dimension is one pair.
        const chain = readout?.points.length ? readout.points : [spanFrom];
        drawMeasureChain(ctx, [...chain, to], view, paper, units, measureColor);
      } else if (pointerMode.preview !== 'room' && pointerMode.preview !== 'cable' && pointerMode.preview !== 'arc') {
        drawShapePreview(ctx, spanFrom, to, pointerMode.preview, view);
      }
    } else if (pointerMode.preview === 'arc') {
      drawArcPreview(ctx, pathPoints, pointer, view, paper, units, shiftHeld);
    } else if (pointerMode.preview === 'room' || pointerMode.preview === 'cable') {
      const cable = pointerMode.preview === 'cable';
      // The working-size guide belongs to room tracing; a cable run has no
      // footprint to trace inside.
      if (!cable && pathGuide && pathGuide.width > 0 && pathGuide.depth > 0) {
        drawRoomPathGuide(ctx, pathGuide, view);
      }
      const live =
        pointer && pathPoints.length
          ? constrainRoomCorner(pathPoints[pathPoints.length - 1]!, pointer, pathAngleLock, shiftHeld)
          : pointer;
      drawRoomPathPreview(ctx, pathPoints, live, view, { closed: !cable });
    } else if (readout && readout.points.length >= 2) {
      drawMeasureChain(ctx, readout.points, view, paper, units, measureColor);
    }

    if (floorArea) {
      const x0 = floorArea.x * view.scale + view.offsetX;
      const x1 = (floorArea.x + floorArea.width) * view.scale + view.offsetX;
      const y0 = screenY(view, floorArea.y + floorArea.height);
      const y1 = screenY(view, floorArea.y);
      ctx.save();
      ctx.strokeStyle = paper ? 'rgba(0, 98, 204, 0.9)' : 'rgba(77, 163, 255, 0.95)';
      ctx.fillStyle = paper ? 'rgba(0, 98, 204, 0.05)' : 'rgba(77, 163, 255, 0.07)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([8, 5]);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.setLineDash([]);
      ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.textBaseline = 'top';
      ctx.fillText(floorArea.label, x0 + 6, y0 + 5);
      ctx.restore();
    }

    if (sightlineMarkers.length) {
      for (const marker of sightlineMarkers) {
        const sx = marker.x * view.scale + view.offsetX;
        const sy = screenY(view, marker.y);
        const fill =
          marker.verdict === 'clear'
            ? 'rgba(46, 160, 67, 0.55)'
            : marker.verdict === 'blocked'
              ? 'rgba(207, 34, 46, 0.65)'
              : marker.verdict === 'too-far' || marker.verdict === 'too-close'
                ? 'rgba(210, 153, 34, 0.6)'
                : 'rgba(95, 95, 95, 0.5)';
        ctx.beginPath();
        ctx.fillStyle = fill;
        ctx.arc(sx, sy, Math.max(3, 4 * view.scale * 12), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    restoreText?.();
    ctx.restore();

    // Rulers measure along the screen edges, which no longer run along the
    // plan's axes once the view is turned, so they step aside until it is
    // turned back. The compass in the zoom cluster says which way is north.
    if (!rotation) drawRulers(ctx, size, view, paper, units);
  }, [
    rotation,
    pivot,
    levelLabels,
    scene,
    prepared,
    objectBounds,
    view,
    size,
    visibleLayers,
    paper,
    showGrid,
    units,
    selection,
    selectionSet,
    followSet,
    focusSet,
    hover,
    nudge,
    spanFrom,
    pathPoints,
    pathGuide,
    pathAngleLock,
    shiftHeld,
    readout,
    measureColor,
    sightlineMarkers,
    floorArea,
    pointerMode,
    pointer,
    pointPreview,
    directPaths,
    marquee,
    guides,
    pointSnap,
    background,
    backgroundImage,
    textEditor,
    wallEdit,
    wallDragPreview,
    placeOnParentId,
    placeOnLabel,
    warningIds,
    stackSet,
    showStackPeek,
    handlesLive,
    transformFrame,
    transformPreview,
    transformTarget,
    jointItems,
  ]);

  const editingTextPrimitive = useMemo(
    () =>
      textEditor && scene
        ? scene.primitives.find(
            (primitive) => primitive.type === 'text' && primitive.nodeId === textEditor.nodeId,
          ) ?? null
        : null,
    [scene, textEditor],
  );

  const inlineTextStyle = useMemo<CSSProperties | undefined>(() => {
    if (!editingTextPrimitive) return undefined;
    const style = editingTextPrimitive.textStyle;
    const fontPx = Math.max(12, labelFontPx(style?.size, view.scale));
    const longest = Math.max(8, ...textEditor!.value.replace(/\r/g, '').split('\n').map((line) => line.length));
    const at = frameToScreen(
      {
        x: editingTextPrimitive.pts[0] * view.scale + view.offsetX,
        y: screenY(view, editingTextPrimitive.pts[1]),
      },
      pivot,
      rotation,
    );
    const angle = rotation
      ? levelLabels
        ? (style?.angleDegrees ?? 0)
        : readableDegrees(rotation + (style?.angleDegrees ?? 0))
      : (style?.angleDegrees ?? 0);
    return {
      left: at.x,
      top: at.y,
      width: Math.max(180, Math.min(560, longest * fontPx * 0.68 + 42)),
      minHeight: Math.max(42, textEditor!.value.replace(/\r/g, '').split('\n').length * fontPx * 1.25 + 18),
      transform: `translate(-50%, -50%) rotate(${angle}deg)`,
      fontFamily: `"${(style?.family || 'Arial').replace(/["\\]/g, '')}", sans-serif`,
      fontSize: `${fontPx}px`,
      fontWeight: style?.bold ? 700 : 400,
      fontStyle: style?.italic ? 'italic' : 'normal',
      textDecoration: [style?.underline ? 'underline' : '', style?.strikeOut ? 'line-through' : '']
        .filter(Boolean)
        .join(' ') || 'none',
      color: colorRefToCss(editingTextPrimitive.color, paper),
    };
  }, [editingTextPrimitive, paper, textEditor, view, pivot, rotation, levelLabels]);

  // Lets the window place items dragged in from another plan window.
  useEffect(() => {
    if (!clientToPlanRef) return;
    clientToPlanRef.current = (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
      const f = screenToFrame({ x: clientX - rect.left, y: clientY - rect.top }, pivot, rotation);
      return {
        x: (f.x - view.offsetX) / view.scale,
        y: planY(view, f.y),
      };
    };
    return () => {
      clientToPlanRef.current = null;
    };
  }, [clientToPlanRef, view, pivot, rotation]);

  /** Screen pixels to plan coordinates. */
  const toPlan = (e: { clientX: number; clientY: number; currentTarget: Element }) => {
    const f = clientToFrame(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
    return {
      x: (f.x - view.offsetX) / view.scale,
      y: planY(view, f.y),
    };
  };

  /**
   * Wheel and trackpad.
   *
   * Default: two-finger scroll pans; pinch or Ctrl/⌘+wheel zooms. Users who
   * prefer a mouse-wheel zoom (CAD style) set Scroll wheel → Zoom in Settings;
   * Alt then pans so the plan is never stuck without a pan gesture.
   */
  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const { x: mx, y: my } = clientToFrame(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
    const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? Math.max(size.width, size.height) : 1;
    const deltaX = e.deltaX * unit;
    const deltaY = e.deltaY * unit;

    const zoomGesture = e.ctrlKey || e.metaKey || (wheelPrimary === 'zoom' && !e.altKey);
    if (zoomGesture) {
      scheduleView((v) => {
        const signed = wheelInvertZoom ? deltaY : -deltaY;
        const factor = Math.exp(signed * 0.0015);
        const scale = Math.min(4, Math.max(0.0015, v.scale * factor));
        const k = scale / v.scale;
        return { scale, offsetX: mx - (mx - v.offsetX) * k, offsetY: my - (my - v.offsetY) * k };
      });
      return;
    }

    // Shift + a conventional mouse wheel pans sideways on both platforms.
    const screenPanX = e.shiftKey && Math.abs(deltaX) < Math.abs(deltaY) ? deltaY : deltaX;
    const screenPanY = e.shiftKey && Math.abs(deltaX) < Math.abs(deltaY) ? 0 : deltaY;
    // A swipe moves the sheet the way the fingers moved on screen, whichever
    // way the view is turned.
    const { x: panX, y: panY } = rotateVector({ x: screenPanX, y: screenPanY }, -rotation);
    scheduleView((v) => ({ ...v, offsetX: v.offsetX - panX, offsetY: v.offsetY - panY }));
  };

  /**
   * Where a press or release lands for the tool in hand: the item under it
   * (for dimensions that follow what they measure), then the feature or grid
   * snap, then Shift's square / circle / 45° constraint measured from `from`.
   * Shared by the press and by the release of a drag-to-draw, so both ends of
   * a dragged shape snap exactly as two clicks would.
   */
  const resolveToolPoint = (
    e: React.PointerEvent<HTMLCanvasElement>,
    from: PlanPoint | null | undefined,
  ): PlanPoint => {
    const point = toPlan(e);
    // Association is decided at the actual click location, before optional
    // grid snapping changes the coordinate. This lets a dimension follow the
    // object that was clicked instead of becoming a detached drawing line.
    const nodeId = pointerMode.associate
      ? (hitTest(pickable, visibleLayers, point.x, point.y, 8 / view.scale, lockedLayers, focusSet) ?? undefined)
      : undefined;
    // A wall corner, line end or object corner within reach wins over the
    // grid, the way an endpoint snap does in any CAD tool. Stamps are left
    // to the grid: a stamped item is placed by its centre, and its centre
    // on a wall corner is never what was meant.
    const caught =
      pointerMode.mode !== 'stamp' && !e.altKey && !e.metaKey && !e.ctrlKey
        ? snapToFeaturePoint(point, objectBounds, snapFeatures, view.scale)
        : null;
    const coordinate = caught
      ? caught
      : pointerMode.snap === 'grid'
        ? snapPlanPoint(point, snapStep, units, { shift: e.shiftKey, alt: e.altKey })
        : point;
    const constrained =
      pointerMode.mode === 'path' && pathPoints.length
        ? constrainRoomCorner(
            pathPoints[pathPoints.length - 1]!,
            coordinate,
            pathAngleLock,
            e.shiftKey,
          )
        : // Shift regularises the second click of a span — square, circle, or
          // a run locked to 45°. Only the far end: the first click sets the
          // origin the constraint is measured from.
          pointerMode.mode === 'span' && from
          ? constrainSpanEnd(
              from,
              coordinate,
              spanConstraintFor(String(pointerMode.preview), e.shiftKey),
            )
          : coordinate;
    return nodeId == null ? constrained : { ...constrained, nodeId };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);

    // Two decisions, in this order, and the order is now inert: navigation
    // overrides first — holding Space, the Hand tool, a middle/right button or
    // Alt must never place an item or record a point — then whatever the one
    // tool value says. There is no third case to get wrong, because a stamp and
    // a span cannot both be live.
    const wantsPan =
      pointerMode.mode === 'pan' ||
      e.button === 1 ||
      e.button === 2 ||
      (e.altKey && pointerMode.mode !== 'direct-select') ||
      spaceHeld ||
      !scene;
    if (wantsPan) {
      if (e.button === 2) rightPressRef.current = { x: e.clientX, y: e.clientY, moved: 0 };
      panRef.current = { x: e.clientX, y: e.clientY, ox: view.offsetX, oy: view.offsetY };
      return;
    }

    if (pointerMode.mode === 'direct-select' && editable && onMovePoint && e.button === 0) {
      const at = toPlan(e);
      let nearest: { pathNodeId: number; pointIndex: number; x: number; y: number; distance: number } | null = null;
      for (const path of directPaths) {
        if (!path.canEdit) continue;
        for (const point of path.points) {
          const distance = Math.hypot(point.x - at.x, point.y - at.y);
          if (distance <= 10 / view.scale && (!nearest || distance < nearest.distance)) {
            nearest = {
              pathNodeId: path.nodeId,
              pointIndex: point.index,
              x: point.x,
              y: point.y,
              distance,
            };
          }
        }
      }
      if (nearest) {
        pointMoveRef.current = nearest;
        setPointPreview(nearest);
        return;
      }
    }

    // Transform handles beat object hit-testing: a corner grip sits on top of
    // the object it belongs to, and a click there means resize, not re-select.
    if (handlesLive && transformFrame && transformTarget && e.button === 0) {
      const rect = e.currentTarget.getBoundingClientRect();
      const handle = hitHandle(
        transformFrame,
        view,
        clientToFrame(e.clientX, e.clientY, rect).x,
        clientToFrame(e.clientX, e.clientY, rect).y,
        transformTarget.canRotate,
      );
      const usable = handle === 'rotate' ? transformTarget.canRotate : transformTarget.canResize;
      if (handle && usable) {
        const at = toPlan(e);
        // A drape section joined at one end swings about that joint. Alt
        // turns it about its middle as before.
        const swing = handle === 'rotate' && !e.altKey ? drapePivot(jointItems, transformTarget.nodeId, at) : null;
        transformRef.current = {
          nodeId: transformTarget.nodeId,
          handle,
          frame: transformFrame,
          startX: at.x,
          startY: at.y,
          grabAngle: swing
            ? (Math.atan2(at.y - swing.pivot.y, at.x - swing.pivot.x) * 180) / Math.PI
            : angleAt(transformFrame, at.x, at.y),
          width: transformFrame.width,
          height: transformFrame.height,
          rotateBy: 0,
          pivot: swing?.pivot,
          free: swing?.free,
        };
        setTransformPreview({
          handle,
          width: transformFrame.width,
          height: transformFrame.height,
          rotateBy: 0,
          pivot: swing?.pivot,
        });
        return;
      }
    }

    // Room wall editing beats furniture hit-testing so chairs along a wall
    // cannot steal the click meant for push / curve.
    if (wallEdit && wallEdit.editable && e.button === 0 && pointerMode.mode === 'select') {
      const at = toPlan(e);
      const wallHit = hitTestWall(wallEdit.walls, at.x, at.y, 14 / view.scale);
      if (wallHit != null) {
        onPickWall?.(wallHit);
        onSelect([]);
        const wall = wallEdit.walls.find((entry) => entry.index === wallHit);
        if (wall && (!wall.curved || wallEdit.gesture === 'curve')) {
          const meta = wallChordMeta(wall);
          const nearHandle =
            Math.hypot(at.x - meta.handleX, at.y - meta.handleY) <= 16 / view.scale ||
            wallHit === wallEdit.selected;
          if (nearHandle) {
            const gesture =
              wall.curved && wallEdit.gesture !== 'curve' ? 'curve' : wallEdit.gesture;
            // Length needs a straight chord; curved walls stay on curve drag.
            const activeGesture =
              gesture === 'length' && wall.curved ? 'curve' : gesture;
            wallDragRef.current = {
              index: wallHit,
              gesture: activeGesture,
              originX: at.x,
              originY: at.y,
              nx: meta.nx,
              ny: meta.ny,
              tx: meta.dx / meta.length,
              ty: meta.dy / meta.length,
              baseLength: meta.length,
              baseAmount: activeGesture === 'curve' ? meta.existingOutward : 0,
              amount: activeGesture === 'curve' ? meta.existingOutward : 0,
            };
            setWallDragPreview({
              index: wallHit,
              amount: activeGesture === 'curve' ? meta.existingOutward : 0,
              baseAmount: activeGesture === 'curve' ? meta.existingOutward : 0,
              baseLength: meta.length,
              nx: meta.nx,
              ny: meta.ny,
              tx: meta.dx / meta.length,
              ty: meta.dy / meta.length,
              gesture: activeGesture,
            });
          }
        }
        return;
      }
    }

    // While a stamp stays armed, pressing on something that is ALREADY selected
    // — which is exactly what you just dropped — grabs it to nudge into place
    // instead of stamping a second copy. Everything else still stamps, so
    // placing onto a surface ("Place next on this") is untouched, and you never
    // have to end placing just to move the piece you only just put down.
    const grabArmedSelection =
      pointerMode.mode === 'stamp' &&
      editable &&
      e.button === 0 &&
      !e.shiftKey &&
      selection.length > 0 &&
      (() => {
        // Bounds, not the stroke-distance hit test. `hitTest` measures to the
        // nearest drawn SEGMENT with an 8-screen-pixel tolerance, which at 8%
        // zoom is 0.8 ft — so pressing the middle of a 5.5 ft round table is
        // 2.75 ft from its outline and registers as empty canvas. Testing the
        // press against the bounding box of what is already selected is both
        // generous and safe: it can only ever grab a piece the user just put
        // down, never unrelated geometry, so stamping onto a surface still
        // works everywhere else.
        const p = toPlan(e);
        const slack = 2 / view.scale;
        for (const id of selection) {
          const b = objectBounds.get(id);
          if (!b) continue;
          if (
            p.x >= b.minX - slack &&
            p.x <= b.maxX + slack &&
            p.y >= b.minY - slack &&
            p.y <= b.maxY + slack
          ) {
            return true;
          }
        }
        return false;
      })();

    if (
      (pointerMode.mode === 'stamp' || pointerMode.mode === 'span' || pointerMode.mode === 'path') &&
      onCanvasClick &&
      e.button === 0 &&
      !grabArmedSelection
    ) {
      const resolved = resolveToolPoint(e, spanFrom);
      // Line tool, no line started, pressing the middle of a wall that is
      // already there: hold off. A drag moves that wall; a plain click still
      // starts a line here. Corners are left alone, because starting the next
      // wall from the last one's corner is how a run of walls is drawn.
      if (
        pointerMode.mode === 'span' &&
        pointerMode.preview === 'line' &&
        !spanFrom &&
        editable &&
        !e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey
      ) {
        const at = toPlan(e);
        const wall = wallBodyUnder(joinPrimitives, at, 6 / view.scale, 12 / view.scale, lockedIds);
        if (wall != null) {
          wallGrabRef.current = { id: wall, clientX: e.clientX, clientY: e.clientY, plan: at, resolved };
          dragSpanRef.current = null;
          return;
        }
      }
      // Pressing with a two-click tool and no start point yet also lets the
      // user drag the shape out: the release becomes the second click.
      dragSpanRef.current =
        pointerMode.mode === 'span' && !spanFrom ? { x: e.clientX, y: e.clientY, from: resolved } : null;
      // A second click on the same spot in quick succession finishes a
      // measurement. Judged on screen, so it works at any zoom.
      if (onFinishMeasure) {
        const last = measureClickRef.current;
        const now = performance.now();
        measureClickRef.current = { t: now, x: e.clientX, y: e.clientY };
        if (spanFrom && last && now - last.t < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) <= 6) {
          measureClickRef.current = null;
          onFinishMeasure();
          return;
        }
      }
      onCanvasClick(resolved);
      return;
    }

    if (scene) {
      const { x, y } = toPlan(e);
      const tolerance = 8 / view.scale;
      const candidates = hitTestCandidates(pickable, visibleLayers, x, y, tolerance, lockedLayers, focusSet);

      if (candidates.length >= 2) {
        onStackCandidates?.(candidates.map((c) => ({ id: c.id, name: c.name })));
      } else {
        onStackCandidates?.([]);
      }

      if (e.altKey && candidates.length >= 1) {
        e.preventDefault();
        const key = `${Math.round(x / 20)}:${Math.round(y / 20)}:${candidates.map((c) => c.id).join(',')}`;
        let cycle = stackCycleRef.current;
        if (!cycle || cycle.key !== key) {
          cycle = { key, index: 0, ids: candidates.map((c) => c.id) };
        } else {
          cycle = { ...cycle, index: (cycle.index + 1) % cycle.ids.length };
        }
        stackCycleRef.current = cycle;
        const pick = cycle.ids[cycle.index]!;
        const name = candidates.find((c) => c.id === pick)?.name ?? `Object ${pick}`;
        const next = e.shiftKey
          ? selection.includes(pick)
            ? selection.filter((id) => id !== pick)
            : [...selection, pick]
          : [pick];
        onSelect(next);
        onStackCycle?.(
          `${cycle.index + 1} of ${cycle.ids.length} under cursor · ${name}`,
        );
        if (editable && next.length && pointerMode.mode !== 'direct-select' && !e.shiftKey) {
          moveRef.current = { startX: x, startY: y, ids: next };
          setNudge({ dx: 0, dy: 0 });
        }
        return;
      }

      const hit = candidates[0]?.id ?? null;

      if (hit != null) {
        // Shift extends the selection; a plain click replaces it. Clicking
        // inside an existing selection keeps it, so a group can be dragged.
        const next = e.shiftKey
          ? selection.includes(hit)
            ? selection.filter((id) => id !== hit)
            : [...selection, hit]
          : selection.includes(hit)
            ? selection
            : [hit];
        onSelect(next);
        stackCycleRef.current = null;

        if (editable && next.length && pointerMode.mode !== 'direct-select') {
          moveRef.current = { startX: x, startY: y, ids: next };
          setNudge({ dx: 0, dy: 0 });
          return;
        }
      } else if (e.shiftKey || e.button === 0) {
        // Nothing selectable here. If that is because what is under the
        // pointer is locked, remember it: if this turns out to be a click
        // rather than a rubber band, the release says why nothing happened.
        lockedPressRef.current = null;
        if (!e.shiftKey && onLockedClick && lockedIds.size) {
          const lockedHit = hitTestCandidates(prepared, visibleLayers, x, y, tolerance, undefined, focusSet).find(
            (c) => lockedIds.has(c.id),
          );
          if (lockedHit) {
            const item = prepared.find((p) => p.primitive.selectId === lockedHit.id);
            lockedPressRef.current = {
              id: lockedHit.id,
              layer: item?.primitive.discipline ?? '',
              itemLocked: Boolean(lockedObjectIds?.has(lockedHit.id)),
            };
          }
        }
        // Empty space: start a rubber band rather than panning.
        marqueeRef.current = { x0: x, y0: y };
        setMarquee({ x0: x, y0: y, x1: x, y1: y });
        if (!e.shiftKey) onSelect([]);
        onStackCandidates?.([]);
        stackCycleRef.current = null;
        return;
      }
    }

    panRef.current = { x: e.clientX, y: e.clientY, ox: view.offsetX, oy: view.offsetY };
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!editable || !onEditText || !scene || pointerMode.mode !== 'select') return;
    const { x, y } = toPlan(e);
    const hit = hitTest(
      prepared.filter((item) => item.primitive.type === 'text'),
      visibleLayers,
      x,
      y,
      10 / view.scale,
      lockedLayers,
      focusSet,
    );
    if (hit == null) return;
    const textPrimitive = prepared.find(
      (item) => item.primitive.type === 'text' && item.primitive.selectId === hit,
    )?.primitive;
    if (!textPrimitive) return;
    e.preventDefault();
    moveRef.current = null;
    setNudge(null);
    onEditText(textPrimitive.nodeId);
  };

  const clearStackPeek = useCallback(() => {
    setPeekStack([]);
    setPeekCardPos(null);
    lastStackPeekKeyRef.current = '';
    if (stackPeekTimerRef.current != null) {
      window.clearTimeout(stackPeekTimerRef.current);
      stackPeekTimerRef.current = null;
    }
    onStackCandidates?.([]);
  }, [onStackCandidates]);

  const peekCardItems = useMemo(() => {
    if (peekStack.length < 2) return [];
    const byId = new Map((stackPeekItems ?? []).map((item) => [item.id, item]));
    return peekStack.map((item) => ({
      id: item.id,
      name: item.name,
      elevation: byId.get(item.id)?.elevation,
    }));
  }, [peekStack, stackPeekItems]);

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointerScreenRef.current = { x: e.clientX, y: e.clientY };
    const pan = panRef.current;
    if (pan) {
      const right = rightPressRef.current;
      if (right) {
        right.moved = Math.max(right.moved, Math.hypot(e.clientX - right.x, e.clientY - right.y));
      }
      const moved = rotateVector({ x: e.clientX - pan.x, y: e.clientY - pan.y }, -rotation);
      scheduleView((v) => ({
        ...v,
        offsetX: pan.ox + moved.x,
        offsetY: pan.oy + moved.y,
      }));
      return;
    }

    const plan = toPlan(e);
    scheduleCursor(plan);
    setShiftHeld(e.shiftKey);
    if (pointerMode.mode === 'span' || pointerMode.mode === 'path') {
      const caught =
        e.altKey || e.metaKey || e.ctrlKey
          ? null
          : snapToFeaturePoint(plan, objectBounds, snapFeatures, view.scale);
      setPointSnap(caught);
      setPointer(caught ?? plan);
    } else if (pointSnap) {
      setPointSnap(null);
    }

    const transforming = transformRef.current;
    if (transforming) {
      if (transforming.handle === 'rotate') {
        const pivot = transforming.pivot;
        let rotateBy = rotateFrom(
          transforming.frame,
          transforming.grabAngle,
          pivot
            ? (Math.atan2(plan.y - pivot.y, plan.x - pivot.x) * 180) / Math.PI
            : angleAt(transforming.frame, plan.x, plan.y),
          e.shiftKey,
        );
        let caught: JointPoint | null = null;
        if (pivot && transforming.free && objectSnap && !e.metaKey && !e.ctrlKey) {
          // The free end clicks onto a joint it swings past: closing a corner.
          const swung = snapSwing(jointItems, transforming.nodeId, pivot, transforming.free, rotateBy, view.scale);
          rotateBy = swung.degrees;
          caught = swung.joint;
        }
        transforming.rotateBy = rotateBy;
        setTransformPreview({ handle: 'rotate', width: transforming.width, height: transforming.height, rotateBy, pivot, caught });
      } else {
        const size = resizeFrom(
          transforming.frame,
          transforming.handle,
          plan.x - transforming.startX,
          plan.y - transforming.startY,
          {
            lockAspect: e.shiftKey,
            snapStep: editSnapStep(snapStep, units, { shift: false, alt: e.altKey }),
          },
        );
        transforming.width = size.width;
        transforming.height = size.height;
        setTransformPreview({ handle: transforming.handle, ...size, rotateBy: 0 });
      }
      return;
    }

    if (pointMoveRef.current) {
      const next = snapPlanPoint(plan, snapStep, units, { shift: e.shiftKey, alt: e.altKey });
      setPointPreview({ ...pointMoveRef.current, ...next });
      return;
    }

    if (wallDragRef.current) {
      const drag = wallDragRef.current;
      const dx = plan.x - drag.originX;
      const dy = plan.y - drag.originY;
      let delta =
        drag.gesture === 'length'
          ? dx * drag.tx + dy * drag.ty
          : dx * drag.nx + dy * drag.ny;
      delta = snapDragDelta(delta, snapStep, units, { shift: e.shiftKey, alt: e.altKey });
      if (drag.gesture === 'length') {
        // Keep a minimal positive chord (~0.1″).
        delta = Math.max(delta, UNITS_PER_INCH / 10 - drag.baseLength);
      }
      let amount = drag.baseAmount + delta;
      if (drag.gesture === 'curve') {
        // Past half-chord the three-point fit becomes a major arc and the room
        // balloons. Keep canvas drags on the minor (bay) side of a semicircle.
        const maxSag = Math.max(0, drag.baseLength / 2 - 1);
        amount = Math.max(-maxSag, Math.min(maxSag, amount));
      }
      drag.amount = amount;
      setWallDragPreview({
        index: drag.index,
        amount,
        baseAmount: drag.baseAmount,
        baseLength: drag.baseLength,
        nx: drag.nx,
        ny: drag.ny,
        tx: drag.tx,
        ty: drag.ty,
        gesture: drag.gesture,
      });
      return;
    }

    const grab = wallGrabRef.current;
    if (grab && Math.hypot(e.clientX - grab.clientX, e.clientY - grab.clientY) > DRAG_TO_DRAW_PX) {
      wallGrabRef.current = null;
      measureClickRef.current = null;
      onSelect([grab.id]);
      moveRef.current = { startX: grab.plan.x, startY: grab.plan.y, ids: [grab.id] };
      setNudge({ dx: 0, dy: 0 });
    }

    const band = marqueeRef.current;
    if (band) {
      setMarquee({ x0: band.x0, y0: band.y0, x1: plan.x, y1: plan.y });
      return;
    }

    const moving = moveRef.current;
    if (moving) {
      const raw = { dx: plan.x - moving.startX, dy: plan.y - moving.startY };
      if (!moving.joined) {
        // Worked out once per drag: which neighbouring wall corners sit on a
        // corner of what is moving, and so follow it. Those neighbours are
        // moving too, so they stop being snap targets for this drag.
        const ids = new Set(moving.ids ?? selection);
        moving.joined = findJoinedEnds(joinPrimitives, ids, lockedIds, Math.min(3 / view.scale, 60));
        if (moving.joined.length) {
          const neighbours = new Set(moving.joined.map((end) => end.selectId));
          moving.snapBounds = new Map([...objectBounds].filter(([id]) => !neighbours.has(id)));
          moving.snapFeats = { segments: snapFeatures.segments.filter((seg) => !neighbours.has(seg.owner)) };
        }
      }
      const dragIds = moving.ids ?? selection;
      // Drape locks end to end before anything else is considered: a
      // section's upright landing on the next section's upright is the whole
      // point of dragging it there. Alt and Command/Control drag past.
      const joint =
        scene && objectSnap && !e.altKey && !e.metaKey && !e.ctrlKey
          ? snapDrapeJoints(jointItems, dragIds, raw, view.scale)
          : null;
      const snapped = joint
        ? { dx: joint.dx, dy: joint.dy, guides: { points: [joint.joint], joints: [joint.joint] } as SnapGuides }
        : scene
        ? applySnap(
            moving.snapBounds ?? objectBounds,
            dragIds,
            raw,
            snapStep,
            view.scale,
            objectSnap,
            units,
            // Hold Command (Mac) or Control (Windows) to drag past nearby
            // things without catching on them; the grid still applies.
            { shift: e.shiftKey, alt: e.altKey, smartOff: e.metaKey || e.ctrlKey },
            moving.snapFeats ?? snapFeatures,
          )
        : { ...raw, guides: {} };
      scheduleNudge({ dx: snapped.dx, dy: snapped.dy }, snapped.guides);
      return;
    }

    // Cheap, and it has to run before object hover so the cursor over a corner
    // grip says "resize" rather than "select the thing underneath".
    if (handlesLive && transformFrame && transformTarget) {
      const rect = e.currentTarget.getBoundingClientRect();
      const over = hitHandle(
        transformFrame,
        view,
        clientToFrame(e.clientX, e.clientY, rect).x,
        clientToFrame(e.clientX, e.clientY, rect).y,
        transformTarget.canRotate,
      );
      const usable = over === 'rotate' ? transformTarget.canRotate : transformTarget.canResize;
      setHoverHandle(over && usable ? over : null);
    } else if (hoverHandle) {
      setHoverHandle(null);
    }

    if (scene && editable && scene.primitives.length <= HOVER_PRIMITIVE_LIMIT) {
      hoverPointRef.current = plan;
      if (hoverFrameRef.current == null) {
        hoverFrameRef.current = window.requestAnimationFrame(() => {
          hoverFrameRef.current = null;
          const point = hoverPointRef.current;
          if (!point) return;
          const candidates = hitTestCandidates(
            pickable,
            visibleLayers,
            point.x,
            point.y,
            8 / viewRef.current.scale,
            lockedLayers,
            focusSet,
          );
          setHover(candidates[0]?.id ?? null);
          if (!candidates.length && onUnlockLayer && lockedLayers?.size && pointerMode.mode === 'select') {
            const under = hitTestCandidates(
              prepared,
              visibleLayers,
              point.x,
              point.y,
              8 / viewRef.current.scale,
              undefined,
              focusSet,
            )[0];
            const item = under ? prepared.find((entry) => entry.primitive.selectId === under.id) : undefined;
            const layer = item?.primitive.discipline;
            // Walls and the room outline are locked on purpose and run under
            // everything; offering to unlock them on every pass is noise.
            const structural = item?.primitive.layer === 'walls' || item?.primitive.layer === 'region';
            if (under && layer && lockedLayers.has(layer) && !structural && wrapRef.current) {
              keepLockedHover();
              const rect = wrapRef.current.getBoundingClientRect();
              const client = pointerScreenRef.current;
              const x = client ? client.x - rect.left + 10 : point.x * viewRef.current.scale + viewRef.current.offsetX + 10;
              const y = client ? client.y - rect.top + 10 : point.y * viewRef.current.scale + viewRef.current.offsetY + 10;
              setLockedHover((current) =>
                current && current.layer === layer && current.name === under.name
                  ? current
                  : {
                      x: Math.max(8, Math.min(rect.width - 230, x)),
                      y: Math.max(8, Math.min(rect.height - 40, y)),
                      layer,
                      name: under.name,
                    },
              );
            } else {
              dropLockedHover();
            }
          } else {
            dropLockedHover();
          }
          const peek =
            candidates.length >= 2 ? candidates.map((c) => ({ id: c.id, name: c.name })) : [];
          setPeekStack(peek);
          publishStackCandidates(peek);
          if (peek.length >= 2 && wrapRef.current) {
            const rect = wrapRef.current.getBoundingClientRect();
            const client = pointerScreenRef.current;
            const rawX = client ? client.x - rect.left + 14 : point.x * viewRef.current.scale + viewRef.current.offsetX + 14;
            const rawY = client ? client.y - rect.top + 10 : point.y * viewRef.current.scale + viewRef.current.offsetY + 10;
            const cardW = 188;
            const cardH = 28 + peek.length * 28;
            setPeekCardPos({
              x: Math.max(8, Math.min(rect.width - cardW - 8, rawX)),
              y: Math.max(8, Math.min(rect.height - cardH - 8, rawY)),
            });
          } else {
            setPeekCardPos(null);
          }
        });
      }
    }
  };

  /**
   * Two fingers on a touch screen (or a Windows touchpad that reports touch):
   * spread to zoom, slide to pan, twist to turn the view, all at once, the
   * way a map moves. A twist only starts turning past a few degrees, so a
   * plain pinch never tilts the plan, and it settles on a right angle when
   * the fingers lift near one. One finger keeps working like the mouse.
   */
  const touchesRef = useRef(new Map<number, { x: number; y: number }>());
  const touchGestureRef = useRef<{
    ids: [number, number];
    start: { scale: number; offsetX: number; offsetY: number; rotation: number };
    from: { a: { x: number; y: number }; b: { x: number; y: number } };
    turning: boolean;
    /** The bearing the twist is measured from once it starts turning. */
    turnFrom: number;
    turnedBy: number;
  } | null>(null);
  /** After a two-finger gesture, the finger left down must not start a drag. */
  const touchQuietRef = useRef(false);
  const TWIST_START_DEGREES = 8;

  const cancelSinglePointer = () => {
    panRef.current = null;
    rightPressRef.current = null;
    moveRef.current = null;
    pointMoveRef.current = null;
    wallDragRef.current = null;
    transformRef.current = null;
    dragSpanRef.current = null;
    marqueeRef.current = null;
    lockedPressRef.current = null;
    setNudge(null);
    setMarquee(null);
    setTransformPreview(null);
    setPointPreview(null);
    setWallDragPreview(null);
  };

  const touchLocal = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      touchesRef.current.set(e.pointerId, touchLocal(e));
      if (touchesRef.current.size === 2 && scene) {
        e.currentTarget.setPointerCapture(e.pointerId);
        cancelSinglePointer();
        const [[idA, a], [idB, b]] = [...touchesRef.current.entries()];
        touchGestureRef.current = {
          ids: [idA!, idB!],
          start: { ...viewRef.current, rotation: targetRotationRef.current },
          from: { a: { ...a! }, b: { ...b! } },
          turning: false,
          turnFrom: bearingDegrees(a!, b!),
          turnedBy: 0,
        };
        return;
      }
      if (touchesRef.current.size > 2 || touchGestureRef.current || touchQuietRef.current) return;
    }
    onPointerDown(e);
  };

  const onCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch' && touchesRef.current.has(e.pointerId)) {
      touchesRef.current.set(e.pointerId, touchLocal(e));
      const g = touchGestureRef.current;
      if (g) {
        const a = touchesRef.current.get(g.ids[0]);
        const b = touchesRef.current.get(g.ids[1]);
        if (!a || !b) return;
        const bearing = bearingDegrees(a, b);
        if (!g.turning && Math.abs(normalizeDegrees(bearing - g.turnFrom)) > TWIST_START_DEGREES) {
          // Start turning from here, so crossing the threshold is not a jump.
          g.turning = true;
          g.turnFrom = bearing;
        }
        g.turnedBy = g.turning ? normalizeDegrees(bearing - g.turnFrom) : 0;
        const next = twoFingerView(g.start, g.from, { a, b }, pivot, g.turnedBy);
        scheduleView(() => ({ scale: next.scale, offsetX: next.offsetX, offsetY: next.offsetY }));
        if (g.turning) {
          followRotationRef.current = true;
          onViewRotationChange?.(next.rotation);
        }
        return;
      }
      if (touchQuietRef.current) return;
    }
    onPointerMove(e);
  };

  const onCanvasPointerEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      touchesRef.current.delete(e.pointerId);
      const g = touchGestureRef.current;
      if (g) {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        if (touchesRef.current.size < 2) {
          touchGestureRef.current = null;
          touchQuietRef.current = touchesRef.current.size > 0;
          if (g.turning) {
            const settled = settleTwist(g.start.rotation + g.turnedBy);
            onViewRotationChange?.(settled);
          }
          followRotationRef.current = false;
        }
        return;
      }
      if (touchQuietRef.current) {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        if (touchesRef.current.size === 0) touchQuietRef.current = false;
        return;
      }
    }
    endDrag(e);
  };

  const endDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);

    // Drag to draw: a Rectangle, Ellipse, Line, Dimension or Measure pressed
    // and dragged past a few pixels ends where it is let go, the same as
    // clicking the opposite corner. A press that barely moves stays a click,
    // so click-click drawing works exactly as before.
    if (wallGrabRef.current) {
      // Pressed on a wall with the Line tool and let go without dragging:
      // that was an ordinary click, so it starts a line there.
      const grab = wallGrabRef.current;
      wallGrabRef.current = null;
      if (pointerMode.mode === 'span' && onCanvasClick) onCanvasClick(grab.resolved);
      return;
    }

    if (dragSpanRef.current) {
      const press = dragSpanRef.current;
      dragSpanRef.current = null;
      if (
        pointerMode.mode === 'span' &&
        onCanvasClick &&
        Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG_TO_DRAW_PX
      ) {
        measureClickRef.current = null;
        onCanvasClick(resolveToolPoint(e, press.from));
        return;
      }
    }

    if (transformRef.current) {
      const drag = transformRef.current;
      transformRef.current = null;
      setTransformPreview(null);
      if (drag.handle === 'rotate') {
        // Below a twentieth of a degree this was a click on the grip.
        if (Math.abs(drag.rotateBy) >= 0.05) onRotateBy?.(drag.nodeId, drag.rotateBy, drag.pivot);
      } else if (
        Math.abs(drag.width - drag.frame.width) >= 1 ||
        Math.abs(drag.height - drag.frame.height) >= 1
      ) {
        onResizeTo?.(drag.nodeId, drag.width, drag.height);
      }
      return;
    }

    if (pointMoveRef.current) {
      const moved = pointPreview ?? pointMoveRef.current;
      pointMoveRef.current = null;
      setPointPreview(null);
      onMovePoint?.(moved.pathNodeId, moved.pointIndex, moved.x, moved.y);
      return;
    }

    if (wallDragRef.current) {
      const drag = wallDragRef.current;
      wallDragRef.current = null;
      setWallDragPreview(null);
      // Commit on a real move (0.1″ / 1 unit), comparing against the pre-drag value.
      if (Math.abs(drag.amount - drag.baseAmount) >= 1) {
        onWallGesture?.(drag.index, drag.gesture, drag.amount);
      }
      return;
    }

    if (marqueeRef.current && marquee && scene) {
      const box = {
        minX: Math.min(marquee.x0, marquee.x1),
        maxX: Math.max(marquee.x0, marquee.x1),
        minY: Math.min(marquee.y0, marquee.y1),
        maxY: Math.max(marquee.y0, marquee.y1),
      };
      marqueeRef.current = null;
      setMarquee(null);

      // A band smaller than a few pixels is a stray click, not a selection.
      if ((box.maxX - box.minX) * view.scale > 4 || (box.maxY - box.minY) * view.scale > 4) {
        const caught = new Set<number>(e.shiftKey ? selection : []);
        const crossing = marquee.x1 < marquee.x0;
        for (const [id, bounds] of objectBounds) {
          if (lockedIds.has(id)) continue;
          const intersects =
            bounds.maxX >= box.minX &&
            bounds.minX <= box.maxX &&
            bounds.maxY >= box.minY &&
            bounds.minY <= box.maxY;
          const enclosed =
            bounds.minX >= box.minX &&
            bounds.maxX <= box.maxX &&
            bounds.minY >= box.minY &&
            bounds.maxY <= box.maxY;
          // Drafting convention: left-to-right is a containing window;
          // right-to-left is a crossing window.
          if (crossing ? intersects : enclosed) caught.add(id);
        }
        onSelect([...caught]);
      } else if (lockedPressRef.current) {
        onLockedClick?.(lockedPressRef.current);
      }
      lockedPressRef.current = null;
      return;
    }

    if (moveRef.current) {
      const moved = nudge;
      const joined = moveRef.current.joined;
      moveRef.current = null;
      setNudge(null);
      setGuides({});
      const outside =
        e.clientX < 0 || e.clientY < 0 || e.clientX > window.innerWidth || e.clientY > window.innerHeight;
      if (outside && onDragOutOfWindow) {
        // Let go over another window: the items are offered to the plan there
        // and stay where they were here.
        onDragOutOfWindow(e.screenX, e.screenY);
      } else if (moved && Math.hypot(moved.dx, moved.dy) * view.scale > 3) {
        // Ignore the incidental movement of an ordinary click.
        onMoveSelection(moved.dx, moved.dy, joined?.length ? joined : undefined);
      }
    }
    panRef.current = null;

    /*
     * A right-button release that did not travel is a right CLICK, and that is
     * what opens the menu. Right-drag stays what it has always been: a pan.
     */
    if (e.button === 2) {
      const travelled = rightPressRef.current?.moved ?? 0;
      rightPressRef.current = null;
      if (onContextMenu && scene && travelled <= 4) {
        const at = toPlan(e);
        onContextMenu({
          planX: at.x,
          planY: at.y,
          clientX: e.clientX,
          clientY: e.clientY,
          nodeId: hitTest(pickable, visibleLayers, at.x, at.y, 8 / view.scale, lockedLayers, focusSet),
          stack: hitTestCandidates(pickable, visibleLayers, at.x, at.y, 8 / view.scale, lockedLayers, focusSet)
            .slice(0, 12)
            .map((candidate) => ({ id: candidate.id, name: candidate.name })),
        });
      }
    }
  };

  // The one place the tool's mode becomes the CSS cursor token, plus the two
  // transient overrides the canvas owns: a held Space and a drag in progress.
  const mode =
    pointerMode.mode === 'span' || pointerMode.mode === 'path'
      ? 'measure'
      : pointerMode.mode === 'stamp'
        ? 'place'
        : pointerMode.mode === 'direct-select'
          ? 'direct-select'
        : pointerMode.mode === 'pan' || panRef.current
          ? 'pan'
          : 'select';

  // Which half of a two-point tool the next click completes. It is the same
  // thing the on-sheet prompt says in words, published where it can be read
  // without parsing copy: after every click it must flip, and a run of clicks
  // that does not flip it has had one taken from it by something over the
  // sheet.
  const twoPoint: 'start' | 'end' | undefined = pointerMode.parity;

  // A drag in progress keeps its cursor even when the pointer runs off the grip.
  const activeHandle = transformPreview?.handle ?? hoverHandle;

  return (
    <div
      className="canvas-wrap"
      ref={wrapRef}
      // A grip under the pointer (or held in a drag) owns the cursor: the arrow
      // has to agree with what a drag from here would actually do.
      style={
        activeHandle && transformFrame
          ? ({ '--canvas-cursor': cursorFor(activeHandle, transformFrame.angle - rotation) } as CSSProperties)
          : undefined
      }
      data-handle={activeHandle ? 'on' : undefined}
      data-mode={spaceHeld ? 'pan' : mode}
      data-two-point={twoPoint}
      data-path-points={pointerMode.mode === 'path' ? pathPoints.length : undefined}
      data-dropping={dropping?.kind}
      onPointerLeave={(e) => {
        const related = e.relatedTarget;
        if (related instanceof Node && e.currentTarget.contains(related)) return;
        scheduleCursor(null);
        setHover(null);
        clearStackPeek();
        setPointSnap(null);
        dropLockedHover();
      }}
    >
      <canvas
        ref={canvasRef}
        role="application"
        aria-label={
          wheelPrimary === 'zoom'
            ? 'Plan canvas. Click to select, drag to move, press H for the Hand tool, hold Space to pan, scroll to zoom, and hold Alt while scrolling to pan.'
            : 'Plan canvas. Click to select, drag to move, press H for the Hand tool, hold Space to pan, and use Control or Command plus the wheel to zoom.'
        }
        tabIndex={0}
        onWheel={onWheel}
        onPointerDown={onCanvasPointerDown}
        onDoubleClick={onDoubleClick}
        onPointerMove={onCanvasPointerMove}
        onPointerUp={onCanvasPointerEnd}
        onPointerCancel={onCanvasPointerEnd}
        /*
         * Only ever suppress the browser's own menu here. The decision about
         * OUR menu cannot be made in this handler: on macOS `contextmenu`
         * fires on right-button PRESS, before the pointer has moved, so there
         * is nothing yet to distinguish a click from the start of a pan. That
         * happens on release instead — see `onPointerUp`.
         */
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={(e) => {
          const inventoryDrop =
            !!onDropItem && e.dataTransfer.types.includes('application/x-groundplan-item');
          const gearDrop =
            !!onDropGear && e.dataTransfer.types.includes('application/x-groundplan-gear');
          if (!inventoryDrop && !gearDrop) return;
          // Without this the browser refuses the drop and no drop event fires.
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          const rect = e.currentTarget.getBoundingClientRect();
          const cueWidth = 230;
          const cueHeight = 64;
          setDropping({
            kind: gearDrop ? 'gear' : 'inventory',
            label:
              e.dataTransfer.getData('application/x-groundplan-label') ||
              (gearDrop ? 'Gear item' : 'Inventory item'),
            x: Math.max(8, Math.min(rect.width - cueWidth, e.clientX - rect.left)),
            y: Math.max(8, Math.min(rect.height - cueHeight, e.clientY - rect.top)),
          });
        }}
        onDragLeave={() => setDropping(null)}
        onDrop={(e) => {
          setDropping(null);
          const id = e.dataTransfer.getData('application/x-groundplan-item');
          const description = e.dataTransfer.getData('application/x-groundplan-gear');
          if ((!id || !onDropItem) && (!description || !onDropGear)) return;
          e.preventDefault();
          const { x, y } = toPlan(e);
          const snapped = snapPlanPoint({ x, y }, snapStep, units, {
            shift: e.shiftKey,
            alt: e.altKey,
          });
          if (description && onDropGear) onDropGear(description, snapped.x, snapped.y);
          else if (id && onDropItem) onDropItem(id, snapped.x, snapped.y);
        }}
      />
      {pulse && (
        <span
          key={pulse.n}
          className="plan-focus-pulse"
          aria-hidden
          style={{ left: pulse.x, top: pulse.y, width: pulse.d, height: pulse.d }}
        />
      )}
      {textEditor && editingTextPrimitive && inlineTextStyle && (
        <textarea
          className="canvas-inline-text-editor"
          aria-label="Edit text on plan"
          autoFocus
          rows={Math.max(1, Math.min(8, textEditor.value.replace(/\r/g, '').split('\n').length))}
          maxLength={254}
          value={textEditor.value}
          style={inlineTextStyle}
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => onTextEditorChange?.(event.target.value)}
          onBlur={() => onTextEditorBlur?.()}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              onTextEditorCancel?.();
            } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              onTextEditorCommit?.();
            }
          }}
        />
      )}
      {dropping && (
        <div
          className="canvas-drop-cue"
          role="status"
          aria-live="polite"
          style={{ left: dropping.x, top: dropping.y }}
        >
          <span className="canvas-drop-icon" aria-hidden><IconPlus size={15} /></span>
          <span>
            <strong>{dropping.label}</strong>
            <small>Release to place{snapStep ? ' · grid snap on' : ''}</small>
          </span>
        </div>
      )}
      {lockedHover && onUnlockLayer && lockedLayers?.has(lockedHover.layer) && (
        <div
          className="locked-hover-chip"
          role="group"
          aria-label={`${lockedHover.name} is on a locked layer`}
          style={{ left: lockedHover.x, top: lockedHover.y }}
          onPointerEnter={keepLockedHover}
          onPointerLeave={dropLockedHover}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <span className="locked-hover-text">
            <strong>{lockedHover.name}</strong>
            <small>{lockedHover.layer.charAt(0).toUpperCase() + lockedHover.layer.slice(1)} is locked</small>
          </span>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              onUnlockLayer(lockedHover.layer);
              keepLockedHover();
              setLockedHover(null);
            }}
          >
            Unlock
          </button>
        </div>
      )}
      {/* Not while clicking out points: the card sits under the pointer and would swallow the next click. */}
      {showStackPeek &&
        pointerMode.mode !== 'span' &&
        pointerMode.mode !== 'path' &&
        peekCardItems.length >= 2 &&
        peekCardPos && (
        <div
          className="stack-hover-card"
          role="dialog"
          aria-label="Stacked items under pointer"
          style={{ left: peekCardPos.x, top: peekCardPos.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <div className="stack-hover-card-header">
            <strong>{peekCardItems.length} stacked</strong>
          </div>
          <ul className="stack-hover-card-list">
            {peekCardItems.map((item, index) => {
              const accent = STACK_PEEK_ACCENTS[index % STACK_PEEK_ACCENTS.length];
              const elev =
                item.elevation != null && item.elevation > 0
                  ? formatLength(item.elevation, units)
                  : 'floor';
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={selection.includes(item.id) ? 'is-on' : undefined}
                    style={{ ['--stack-accent' as string]: accent }}
                    onClick={() => {
                      onSelect([item.id]);
                      onStackCycle?.(`${index + 1} of ${peekCardItems.length} · ${item.name}`);
                    }}
                  >
                    <span className="stack-hover-accent" aria-hidden />
                    <span className="stack-hover-body">
                      <strong className="stack-hover-name">{item.name}</strong>
                      <span className="stack-hover-meta">{elev}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="zoom-cluster" role="toolbar" aria-label="View controls">
        <button
          className={`icon-btn${pointerMode.mode === 'pan' ? ' is-on' : ''}`}
          onClick={() => onToggleHand?.()}
          title="Hand tool: drag to pan (H)"
          aria-label="Hand tool: drag to pan (H)"
          aria-pressed={pointerMode.mode === 'pan'}
        >
          <IconHand />
        </button>
        <span className="zoom-divider" aria-hidden />
        <button className="icon-btn" onClick={() => zoomBy(1 / 1.3)} title="Zoom out" aria-label="Zoom out">
          <IconMinus />
        </button>
        <span
          className="zoom-level num"
          aria-label={`Scale on screen ${formatViewScale(view.scale, units ?? 'imperial')}, zoom ${formatZoomPercent(view.scale)}%`}
          title={`Zoom ${formatZoomPercent(view.scale)}%`}
        >
          {formatViewScale(view.scale, units ?? 'imperial')}
        </span>
        <button className="icon-btn" onClick={() => zoomBy(1.3)} title="Zoom in" aria-label="Zoom in">
          <IconPlus />
        </button>
        <button className="icon-btn" onClick={fit} title="Zoom to fit (Cmd/Ctrl+0)" aria-label="Zoom to fit">
          <IconFit />
        </button>
        {onViewRotationChange && (
          <span className="view-turn" role="group" aria-label="Turn the view">
            <span className="zoom-divider" aria-hidden />
            <button
              className="icon-btn"
              onClick={() => onViewRotationChange(normalizeDegrees(targetRotationRef.current - 90))}
              title="Turn view left 90° (Option/Alt+[)"
              aria-label="Turn view left"
              aria-keyshortcuts="Alt+BracketLeft"
            >
              <IconRotateViewLeft />
            </button>
            {/*
              One control, one fixed width: the needle points at plan north and
              the angle sits beside it at every angle, 0° included, so turning
              never makes the cluster grow or shift under the pointer.
            */}
            <button
              className={`view-compass${rotation ? ' is-turned' : ''}`}
              onPointerDown={onCompassPointerDown}
              onPointerMove={onCompassPointerMove}
              onPointerUp={onCompassPointerUp}
              onPointerCancel={onCompassPointerUp}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onViewRotationChange(0);
                }
              }}
              title={
                rotation
                  ? `View turned ${formatViewAngle(rotation)}. Click for north up; drag to turn (Shift steps 15°)`
                  : 'North is up. Drag to turn the view (Shift steps 15°)'
              }
              aria-label={rotation ? `Reset view to north up, now turned ${formatViewAngle(rotation)}` : 'View compass, north up'}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden style={{ transform: `rotate(${rotation}deg)` }}>
                <circle cx="8" cy="8" r="6.75" fill="none" stroke="currentColor" strokeWidth="1.2" opacity="0.45" />
                <path className="view-compass-north" d="M8 2.6 10 8H6Z" />
                <path d="M8 13.4 10 8H6Z" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
              </svg>
              <span className="view-turn-angle num" aria-hidden>
                {formatViewAngle(rotation).replace('°', '')}
                <span className="readout-unit">°</span>
              </span>
            </button>
            <button
              className="icon-btn"
              onClick={() => onViewRotationChange(normalizeDegrees(targetRotationRef.current + 90))}
              title="Turn view right 90° (Option/Alt+])"
              aria-label="Turn view right"
              aria-keyshortcuts="Alt+BracketRight"
            >
              <IconRotateViewRight />
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Adjusts a drag so it lands on something meaningful.
 *
 * Two kinds of snap, in order of usefulness: lining up with an object already
 * on the plan, and landing on the grid. Aligning two hundred chairs by eye is
 * the difference between a drawing that looks drafted and one that looks
 * nudged, so object alignment wins when both are in range.
 */
/**
 * Keeps every overlay label readable while the view is turned.
 *
 * Measurements, size chips and wall readouts are drawn in the upright frame,
 * so a turned view turns them too. Each call checks the angle it would really
 * show at; past a quarter turn either way it is drawn half a turn round
 * instead, with its alignment mirrored so it still sits in the same place
 * beside its mark. Returns the function that puts the context back.
 */
function keepTextReadable(ctx: CanvasRenderingContext2D): () => void {
  const flipAlign: Record<string, CanvasTextAlign> = {
    left: 'right',
    right: 'left',
    start: 'end',
    end: 'start',
    center: 'center',
  };
  const flipBaseline: Record<string, CanvasTextBaseline> = {
    top: 'bottom',
    hanging: 'alphabetic',
    bottom: 'top',
    alphabetic: 'hanging',
    ideographic: 'top',
    middle: 'middle',
  };
  const wrap = (draw: CanvasRenderingContext2D['fillText']): CanvasRenderingContext2D['fillText'] =>
    function readable(this: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth?: number) {
      const m = ctx.getTransform();
      const screenDeg = (Math.atan2(m.b, m.a) * 180) / Math.PI;
      const call = (px: number, py: number) =>
        maxWidth === undefined ? draw.call(ctx, text, px, py) : draw.call(ctx, text, px, py, maxWidth);
      if (!readsUpsideDown(screenDeg)) {
        call(x, y);
        return;
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI);
      ctx.textAlign = flipAlign[ctx.textAlign] ?? ctx.textAlign;
      ctx.textBaseline = flipBaseline[ctx.textBaseline] ?? ctx.textBaseline;
      call(0, 0);
      ctx.restore();
    };
  const fill = ctx.fillText;
  const stroke = ctx.strokeText;
  ctx.fillText = wrap(fill);
  ctx.strokeText = wrap(stroke);
  return () => {
    // The wrappers are own properties over the prototype's methods.
    delete (ctx as { fillText?: unknown }).fillText;
    delete (ctx as { strokeText?: unknown }).strokeText;
  };
}

/** The snap colour (Apple system blue), per the app's colour rules. */
const SNAP_BLUE = '#0a84ff';

/**
 * Smart guides: a solid blue line from the thing a drag caught to the
 * selection, a live distance across every clear gap, and a ring where a corner
 * landed on a corner. Drawn in the upright frame, so a turned view turns them
 * with the plan, and their labels stay readable through `keepTextReadable`.
 */
function drawSmartGuides(
  ctx: CanvasRenderingContext2D,
  guides: SnapGuides,
  view: View,
  paper: boolean,
  units: UnitSystem,
  rotation = 0,
): void {
  const sx = (x: number) => x * view.scale + view.offsetX;
  const sy = (y: number) => screenY(view, y);
  const labels: { x: number; y: number; text: string }[] = [];
  // A guide's gap and a neighbour's gap are often the same span measured
  // twice (the item lined up with the thing beside it); label it once. With
  // neighbour distances showing, the guides stay unlabelled so the chips
  // never outnumber the four sides of the selection.
  const measured = new Set((guides.gaps ?? []).map((gap) => gap.distance.toFixed(3)));
  const labelGap = (gap: { distance: number }) => !measured.has(gap.distance.toFixed(3));

  ctx.save();
  ctx.strokeStyle = SNAP_BLUE;
  ctx.fillStyle = SNAP_BLUE;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.beginPath();
  for (const line of guides.lines ?? []) {
    if (line.axis === 'x') {
      const x = Math.round(sx(line.at)) + 0.5;
      ctx.moveTo(x, sy(line.from));
      ctx.lineTo(x, sy(line.to));
      if (line.gap && labelGap(line.gap) && !guides.gaps?.length) labels.push({ x, y: sy((line.gap.from + line.gap.to) / 2), text: formatLength(line.gap.distance, units) });
    } else {
      const y = Math.round(sy(line.at)) + 0.5;
      ctx.moveTo(sx(line.from), y);
      ctx.lineTo(sx(line.to), y);
      if (line.gap && labelGap(line.gap) && !guides.gaps?.length) labels.push({ x: sx((line.gap.from + line.gap.to) / 2), y, text: formatLength(line.gap.distance, units) });
    }
  }
  ctx.stroke();

  // Gaps: a measured span with end ticks, like a tape between the two.
  ctx.setLineDash([4, 3]);
  for (const gap of guides.gaps ?? []) {
    ctx.beginPath();
    if (gap.axis === 'x') {
      const y = Math.round(sy(gap.across)) + 0.5;
      const x0 = sx(gap.from);
      const x1 = sx(gap.to);
      if (Math.abs(x1 - x0) < 6) continue;
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x0, y - 4);
      ctx.lineTo(x0, y + 4);
      ctx.moveTo(x1, y - 4);
      ctx.lineTo(x1, y + 4);
      ctx.stroke();
      ctx.setLineDash([4, 3]);
      labels.push({ x: (x0 + x1) / 2, y, text: formatLength(gap.distance, units) });
    } else {
      const x = Math.round(sx(gap.across)) + 0.5;
      const y0 = sy(gap.from);
      const y1 = sy(gap.to);
      if (Math.abs(y1 - y0) < 6) continue;
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y1);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x - 4, y0);
      ctx.lineTo(x + 4, y0);
      ctx.moveTo(x - 4, y1);
      ctx.lineTo(x + 4, y1);
      ctx.stroke();
      ctx.setLineDash([4, 3]);
      labels.push({ x, y: (y0 + y1) / 2, text: formatLength(gap.distance, units) });
    }
  }
  ctx.setLineDash([]);

  const lockedJoints = guides.joints ?? [];
  for (const point of guides.points ?? []) {
    if (lockedJoints.some((j) => j.x === point.x && j.y === point.y)) continue;
    ctx.beginPath();
    ctx.arc(sx(point.x), sy(point.y), 5, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const joint of lockedJoints) drawJointLock(ctx, sx(joint.x), sy(joint.y));

  // Distance chips: blue fill, white text, so they read on either sheet.
  ctx.font = '600 11px -apple-system, "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // The chips stay level on screen however the view is turned: a distance
  // is read at a glance mid-drag, not studied sideways.
  for (const label of labels) {
    const width = ctx.measureText(label.text).width + 10;
    ctx.save();
    ctx.translate(label.x, label.y);
    if (rotation) ctx.rotate((-rotation * Math.PI) / 180);
    ctx.fillStyle = paper ? '#0062cc' : SNAP_BLUE;
    ctx.beginPath();
    ctx.roundRect(-width / 2, -9, width, 18, 9);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label.text, 0, 0.5);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Two joints locked together: a filled blue dot in a ring, bigger than a
 * corner snap, so it reads as "these share an upright" at a glance.
 */
function drawJointLock(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = SNAP_BLUE;
  ctx.fillStyle = SNAP_BLUE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * The joints of a selected drape section: a hollow ring on a free end, a
 * filled one where it shares an upright with the next section.
 */
function drawJointMarks(
  ctx: CanvasRenderingContext2D,
  marks: Array<{ x: number; y: number; joined: boolean }>,
  view: View,
  nudge: { dx: number; dy: number } | null,
): void {
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = SNAP_BLUE;
  ctx.fillStyle = SNAP_BLUE;
  for (const mark of marks) {
    const x = (mark.x + (nudge?.dx ?? 0)) * view.scale + view.offsetX;
    const y = screenY(view, mark.y + (nudge?.dy ?? 0));
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    if (mark.joined) ctx.fill();
    else ctx.stroke();
  }
  ctx.restore();
}

/** A blue ring on the corner or line end a drawing click will land on. */
function drawPointSnap(ctx: CanvasRenderingContext2D, point: { x: number; y: number }, view: View): void {
  const x = point.x * view.scale + view.offsetX;
  const y = screenY(view, point.y);
  ctx.save();
  ctx.strokeStyle = SNAP_BLUE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = SNAP_BLUE;
  ctx.beginPath();
  ctx.arc(x, y, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Two significant figures, so the scale reads like a drawing scale. */
function roundScale(value: number): string {
  if (value >= 100) return String(Math.round(value / 10) * 10);
  if (value >= 10) return String(Math.round(value));
  if (value >= 1) return String(Math.round(value * 10) / 10);
  return String(Math.round(value * 100) / 100);
}

/**
 * The zoom readout as a drawing scale: what one inch of screen covers
 * (1" = 8'), or 1:100 in metric. A screen inch is 96 CSS pixels.
 */
function formatViewScale(scale: number, system: UnitSystem): string {
  if (!(scale > 0)) return '—';
  const unitsPerScreenInch = 96 / scale;
  if (system === 'metric') {
    const ratio = unitsPerScreenInch / (25.4 * (UNITS_PER_METRE / 1000));
    return ratio >= 1 ? `1:${roundScale(ratio)}` : `${roundScale(1 / ratio)}:1`;
  }
  const feet = unitsPerScreenInch / 120;
  return feet >= 1 ? `1" = ${roundScale(feet)}'` : `1" = ${roundScale(feet * 12)}"`;
}

/**
 * The zoom percent (now in the readout's tooltip): whole percent from 10% up, one decimal below, so the
 * figure keeps a steady length as the wheel turns.
 */
function formatZoomPercent(scale: number): string {
  const percent = scale * 100;
  return percent >= 10 ? String(Math.round(percent)) : (Math.round(percent * 10) / 10).toFixed(1);
}

/** Alignment guides, drawn only while a snap is actually holding. */
function drawGuides(
  ctx: CanvasRenderingContext2D,
  guides: SnapGuides,
  area: { x0: number; y0: number; x1: number; y1: number },
  view: View,
): void {
  ctx.save();
  ctx.strokeStyle = SNAP_BLUE;
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  if (guides.x != null) {
    const x = Math.round(guides.x * view.scale + view.offsetX) + 0.5;
    ctx.moveTo(x, area.y0);
    ctx.lineTo(x, area.y1);
  }
  if (guides.y != null) {
    const y = Math.round(screenY(view, guides.y)) + 0.5;
    ctx.moveTo(area.x0, y);
    ctx.lineTo(area.x1, y);
  }
  ctx.stroke();
  ctx.restore();
}

/** The rubber-band rectangle drawn while selecting a group. */
function drawMarquee(
  ctx: CanvasRenderingContext2D,
  band: { x0: number; y0: number; x1: number; y1: number },
  view: View,
): void {
  const x = Math.min(band.x0, band.x1) * view.scale + view.offsetX;
  const y = screenY(view, Math.max(band.y0, band.y1));
  const w = Math.abs(band.x1 - band.x0) * view.scale;
  const h = Math.abs(band.y1 - band.y0) * view.scale;

  ctx.save();
  ctx.fillStyle = 'rgba(77,148,255,0.12)';
  ctx.strokeStyle = 'rgba(77,148,255,0.7)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
  ctx.restore();
}

/**
 * Previews the shape a draw tool is about to create.
 *
 * The same dashed accent as the marquee, because both mean the same thing: this
 * is not on the drawing yet.
 */
function drawShapePreview(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  to: { x: number; y: number },
  tool: 'line' | 'rect' | 'ellipse',
  view: View,
): void {
  const x0 = from.x * view.scale + view.offsetX;
  const y0 = screenY(view, from.y);
  const x1 = to.x * view.scale + view.offsetX;
  const y1 = screenY(view, to.y);

  ctx.save();
  ctx.strokeStyle = 'rgba(77,148,255,0.9)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 3]);
  ctx.beginPath();

  if (tool === 'line') {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  } else if (tool === 'rect') {
    ctx.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
  } else {
    // Drawn from corner to corner, like the rectangle it is inscribed in.
    ctx.ellipse(
      (x0 + x1) / 2,
      (y0 + y1) / 2,
      Math.abs(x1 - x0) / 2,
      Math.abs(y1 - y0) / 2,
      0,
      0,
      Math.PI * 2,
    );
  }

  ctx.stroke();
  ctx.restore();
}

/**
 * The Arc tool's rubber band: a measured chord after the first click, then the
 * live curve through the pointer with every number it is specified by.
 */
function drawArcPreview(
  ctx: CanvasRenderingContext2D,
  points: PlanPoint[],
  pointer: { x: number; y: number } | null,
  view: View,
  paper: boolean,
  units: UnitSystem,
  shiftHeld: boolean,
): void {
  if (!points.length || !pointer) return;
  if (points.length === 1) {
    // Shift keeps the chord level or plumb, like the line tool.
    const to = constrainSpanEnd(points[0]!, pointer, spanConstraintFor('line', shiftHeld));
    drawMeasurement(ctx, points[0]!, to, view, paper, units);
    return;
  }
  const start = points[0]!;
  const end = points[1]!;
  const bulge = bulgeThroughPoint(start, pointer, end);
  const sx = (p: { x: number }) => p.x * view.scale + view.offsetX;
  const sy = (p: { y: number }) => screenY(view, p.y);

  ctx.save();
  ctx.strokeStyle = 'rgba(77,148,255,0.95)';
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  ctx.beginPath();
  const pts = flattenWall(
    { id: 'arc-preview', start, end, bulge: bulge || undefined },
    Math.max(0.1, 0.3 / Math.max(view.scale, 1e-3)),
  );
  ctx.moveTo(sx(pts[0]!), sy(pts[0]!));
  for (let i = 1; i < pts.length; i++) ctx.lineTo(sx(pts[i]!), sy(pts[i]!));
  ctx.stroke();

  // The chord, faint, so the bow reads against it.
  ctx.strokeStyle = 'rgba(77,148,255,0.35)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(sx(start), sy(start));
  ctx.lineTo(sx(end), sy(end));
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(77,148,255,0.95)';
  for (const p of [start, end]) {
    ctx.beginPath();
    ctx.arc(sx(p), sy(p), 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const read = describeArc(start, end, bulge ?? 0);
  const lines = read.radius
    ? [
        `R ${formatLength(read.radius, units)} · bow ${formatLength(Math.abs(read.sagitta), units)}`,
        `arc ${formatLength(read.length, units)} · chord ${formatLength(read.chord, units)} · ${Math.abs(read.angle).toFixed(1)}°`,
      ]
    : [`straight · ${formatLength(read.chord, units)}`];
  ctx.font = '600 12px -apple-system, "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'left';
  const x = sx(pointer) + 14;
  let y = sy(pointer) - 8 - (lines.length - 1) * 15;
  const width = Math.max(...lines.map((line) => ctx.measureText(line).width)) + 12;
  ctx.fillStyle = paper ? 'rgba(255,255,255,0.92)' : 'rgba(20,20,20,0.88)';
  ctx.fillRect(x - 6, y - 13, width, lines.length * 15 + 6);
  ctx.fillStyle = paper ? '#0b4f9c' : '#bcdcff';
  for (const line of lines) {
    ctx.fillText(line, x, y);
    y += 15;
  }
  ctx.restore();
}

/** Dashed working-size guide for custom room tracing. */
function drawRoomPathGuide(
  ctx: CanvasRenderingContext2D,
  guide: { width: number; depth: number },
  view: View,
): void {
  const hw = guide.width / 2;
  const hd = guide.depth / 2;
  const x0 = (-hw) * view.scale + view.offsetX;
  const y0 = screenY(view, -hd);
  const x1 = hw * view.scale + view.offsetX;
  const y1 = screenY(view, hd);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.strokeStyle = 'rgba(77, 148, 255, 0.45)';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([7, 5]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(77, 148, 255, 0.04)';
  ctx.fill();
  ctx.restore();
}

/** Live preview for the click-by-click custom room tool. */
/**
 * The live multi-point path.
 *
 * `closed` is what separates a room from a cable run: a room previews the floor
 * it is about to enclose and the leg that will close it, and a cable run is an
 * open polyline that does neither. Drawing a cable with the room preview filled
 * a blue floor under it and hung a dashed line back to the first point, which
 * is a picture of a room, not of a cable.
 */
function drawRoomPathPreview(
  ctx: CanvasRenderingContext2D,
  points: PlanPoint[],
  pointer: { x: number; y: number } | null,
  view: View,
  options: { closed: boolean } = { closed: true },
): void {
  if (!points.length) return;
  const sx = (point: { x: number }) => point.x * view.scale + view.offsetX;
  const sy = (point: { y: number }) => screenY(view, point.y);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // The committed corners read as the future room floor; the pointer leg and
  // closing leg stay dashed so it is clear they have not been committed yet.
  if (options.closed && points.length >= 3) {
    ctx.beginPath();
    ctx.moveTo(sx(points[0]), sy(points[0]));
    for (let index = 1; index < points.length; index++) ctx.lineTo(sx(points[index]), sy(points[index]));
    ctx.closePath();
    ctx.fillStyle = 'rgba(77, 148, 255, 0.1)';
    ctx.fill();
  }

  ctx.beginPath();
  ctx.moveTo(sx(points[0]), sy(points[0]));
  for (let index = 1; index < points.length; index++) ctx.lineTo(sx(points[index]), sy(points[index]));
  ctx.strokeStyle = 'rgba(77, 148, 255, 0.95)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const last = points.at(-1)!;
  const live = pointer ?? last;
  ctx.beginPath();
  ctx.moveTo(sx(last), sy(last));
  ctx.lineTo(sx(live), sy(live));
  if (options.closed && points.length >= 2) ctx.lineTo(sx(points[0]), sy(points[0]));
  ctx.strokeStyle = 'rgba(77, 148, 255, 0.72)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.stroke();
  ctx.setLineDash([]);

  for (const [index, point] of points.entries()) {
    ctx.beginPath();
    ctx.arc(sx(point), sy(point), index === 0 ? 5 : 4, 0, Math.PI * 2);
    ctx.fillStyle = index === 0 ? '#1678d3' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#1678d3';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * How long a dimension's arrowhead is on screen: grows a little as you zoom in,
 * but never so small it reads as a smudge or so big it swamps a short line.
 */
function dimensionArrowPx(scale: number): number {
  return Math.min(18, Math.max(11, 24 * scale));
}

/**
 * A filled arrowhead with its tip at (tipX, tipY), pointing away from
 * (fromX, fromY). Never longer than a third of the line it ends, so a short
 * dimension still shows its line between the two heads.
 */
function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  fromX: number,
  fromY: number,
  length: number,
): void {
  const dx = tipX - fromX;
  const dy = tipY - fromY;
  const span = Math.hypot(dx, dy);
  if (span < 1e-6) return;
  const size = Math.min(length, span / 3);
  if (size < 2) return;
  const ux = dx / span;
  const uy = dy / span;
  const half = size * 0.36;
  const bx = tipX - ux * size;
  const by = tipY - uy * size;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(bx - uy * half, by + ux * half);
  ctx.lineTo(bx + uy * half, by - ux * half);
  ctx.closePath();
  ctx.fill();
}

/**
 * The live Measure readout's colour. The default red is tuned for the sheet it
 * is drawn on; a colour picked in Settings is used as it is, so the readout
 * matches the dimensions it will save.
 */
function measureRed(paper: boolean, chosen?: string): string {
  if (chosen && chosen.toLowerCase() !== '#ff0000') return chosen;
  return paper ? '#d70015' : '#ff453a';
}

/**
 * Draws a measured chain: every leg labelled with its own length, and once
 * there is more than one leg, a running total beside the last point.
 */
function drawMeasureChain(
  ctx: CanvasRenderingContext2D,
  points: readonly { x: number; y: number }[],
  view: View,
  paper: boolean,
  system: UnitSystem,
  color?: string,
): void {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    drawMeasurement(ctx, points[i - 1]!, points[i]!, view, paper, system, color);
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  }
  if (points.length < 3) return;
  const end = points[points.length - 1]!;
  const x = end.x * view.scale + view.offsetX;
  const y = screenY(view, end.y);
  const label = `Total ${formatLength(total, system)}`;
  ctx.save();
  ctx.font = '700 12px -apple-system, "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(label).width + 16;
  const left = x + 12;
  const top = y + 12;
  ctx.fillStyle = measureRed(paper, color);
  ctx.beginPath();
  ctx.roundRect(left, top, width, 22, 11);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, left + 8, top + 11);
  ctx.restore();
}

/**
 * Draws a measurement between two points, labelled in the drawing unit system.
 */
function drawMeasurement(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  to: { x: number; y: number },
  view: View,
  paper: boolean,
  system: UnitSystem,
  color?: string,
): void {
  const x0 = from.x * view.scale + view.offsetX;
  const y0 = screenY(view, from.y);
  const x1 = to.x * view.scale + view.offsetX;
  const y1 = screenY(view, to.y);

  const span = Math.hypot(to.x - from.x, to.y - from.y);
  const label = formatLength(span, system);

  const red = measureRed(paper, color);
  ctx.save();
  ctx.strokeStyle = red;
  ctx.fillStyle = red;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();

  // Arrowheads, as the saved dimension will have them.
  ctx.setLineDash([]);
  drawArrowhead(ctx, x0, y0, x1, y1, 10);
  drawArrowhead(ctx, x1, y1, x0, y0, 10);

  // Keep the readout upright and legible against either sheet colour.
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  ctx.font = '600 12px -apple-system, "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(label).width + 12;
  ctx.fillStyle = paper ? 'rgba(255,255,255,0.92)' : 'rgba(16,16,16,0.92)';
  ctx.fillRect(mx - width / 2, my - 10, width, 20);
  ctx.strokeStyle = red;
  ctx.lineWidth = 1;
  ctx.strokeRect(mx - width / 2, my - 10, width, 20);
  ctx.fillStyle = red;
  ctx.fillText(label, mx, my);
  ctx.restore();
}

/**
 * Two-tier grid: a fine step for reading small offsets and a heavier line
 * every five, which is how a drafting sheet is ruled.
 */
function drawGrid(
  ctx: CanvasRenderingContext2D,
  size: { width: number; height: number },
  view: View,
  paper: boolean,
  visible = true,
  system: UnitSystem = 'imperial',
  /** Dots stop short of the ruler gutter; a turned view has none. */
  gutter = RULER,
): void {
  if (!visible) return;
  const minor = gridStepUnits(view.scale, 9, system);
  const spacing = minor * view.scale;
  if (spacing < 5) return;

  // A drafting table, not graph paper: dots at the grid intersections, with
  // the major ones a little stronger, so the plan's own lines are the only
  // lines on screen. Same on the white sheet, in grey.
  {
    const ink = paper ? '0,0,0' : '255,255,255';
    const dots = (step: number, color: string, radius: number) => {
      const gap = step * view.scale;
      if (gap < 7) return;
      ctx.save();
      ctx.fillStyle = color;
      const startX = view.offsetX % gap;
      const startY = view.offsetY % gap;
      for (let x = startX; x < size.width; x += gap) {
        if (x < gutter) continue;
        for (let y = startY; y < size.height; y += gap) {
          if (y < gutter) continue;
          ctx.fillRect(Math.round(x) - radius / 2, Math.round(y) - radius / 2, radius, radius);
        }
      }
      ctx.restore();
    };
    const fine = spacing >= 14 ? minor : minor * 5;
    dots(fine, `rgba(${ink},${paper ? 0.2 : 0.2})`, 1.5);
    if (fine === minor && spacing * 5 < Math.max(size.width, size.height)) dots(minor * 5, `rgba(${ink},${paper ? 0.36 : 0.38})`, 2);
  }
}

/**
 * The transform frame: the object's own rectangle with live handles.
 *
 * Drawn instead of the plain bounds highlight whenever exactly one editable
 * object is selected in select mode. The rectangle is the object's, not the
 * world-aligned box, so the grips sit on the real corners of a rotated riser.
 */
function drawTransformFrame(
  ctx: CanvasRenderingContext2D,
  frame: TransformFrame,
  view: View,
  preview: {
    handle: HandleId;
    width: number;
    height: number;
    rotateBy: number;
    pivot?: { x: number; y: number };
    caught?: { x: number; y: number } | null;
  } | null,
  nudge: { dx: number; dy: number } | null,
  units: UnitSystem,
  canRotate: boolean,
): void {
  // A live drag paints the size and angle it is asking for, not the committed
  // ones, or the frame would lag a whole IPC round-trip behind the pointer.
  // A drape section swinging about its joint orbits that joint.
  const centre =
    preview?.pivot && preview.handle === 'rotate'
      ? turnAbout({ x: frame.cx, y: frame.cy }, preview.pivot, preview.rotateBy)
      : { x: frame.cx, y: frame.cy };
  const live: TransformFrame = {
    cx: centre.x + (nudge?.dx ?? 0),
    cy: centre.y + (nudge?.dy ?? 0),
    width: preview && preview.handle !== 'rotate' ? preview.width : frame.width,
    height: preview && preview.handle !== 'rotate' ? preview.height : frame.height,
    angle: frame.angle + (preview?.rotateBy ?? 0),
  };

  const corners = frameCorners(live, view);
  ctx.save();
  ctx.strokeStyle = 'rgba(77,148,255,0.85)';
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.beginPath();
  corners.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  });
  ctx.closePath();
  ctx.stroke();

  const points = handlePoints(live, view, canRotate);

  for (const point of points) {
    if (!edgeHandleFits(live, view, point.id)) continue;
    const active = preview?.handle === point.id;
    if (point.id === 'rotate') {
      // A stem to the top edge, so the grip reads as attached to the object.
      const top = points.find((p) => p.id === 'n');
      if (top) {
        ctx.beginPath();
        ctx.moveTo(top.x, top.y);
        ctx.lineTo(point.x, point.y);
        ctx.strokeStyle = 'rgba(77,148,255,0.55)';
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = active ? 'rgba(22,135,248,1)' : '#fff';
      ctx.fill();
      ctx.strokeStyle = 'rgba(22,135,248,0.95)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      continue;
    }
    ctx.beginPath();
    ctx.rect(point.x - HANDLE_HALF, point.y - HANDLE_HALF, HANDLE_HALF * 2, HANDLE_HALF * 2);
    ctx.fillStyle = active ? 'rgba(22,135,248,1)' : '#fff';
    ctx.fill();
    ctx.strokeStyle = 'rgba(22,135,248,0.95)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  if (preview?.pivot && preview.handle === 'rotate') {
    drawJointLock(ctx, preview.pivot.x * view.scale + view.offsetX, screenY(view, preview.pivot.y));
    if (preview.caught) {
      drawJointLock(ctx, preview.caught.x * view.scale + view.offsetX, screenY(view, preview.caught.y));
    }
  }

  if (preview) {
    const label =
      preview.handle === 'rotate'
        ? `${(((live.angle % 360) + 360) % 360).toFixed(1)}°`
        : `${formatLength(live.width, units)} × ${formatLength(live.height, units)}`;
    ctx.font = '600 11px -apple-system, "Segoe UI", system-ui, sans-serif';
    const textWidth = ctx.measureText(label).width;
    const chipW = textWidth + 14;
    const chipH = 20;
    const centre = {
      x: live.cx * view.scale + view.offsetX,
      y: screenY(view, live.cy),
    };
    const lowest = Math.max(...corners.map((c) => c.y));
    const chipX = Math.round(centre.x - chipW / 2);
    const chipY = Math.round(Math.max(RULER + 4, lowest + 10));
    ctx.fillStyle = 'rgba(22,135,248,0.95)';
    ctx.fillRect(chipX, chipY, chipW, chipH);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(label, chipX + 7, chipY + chipH / 2);
  }
  ctx.restore();
}

/** Red dashed outlines round items the plan warns about. */
function drawWarningFrames(
  ctx: CanvasRenderingContext2D,
  bounds: Map<number, { minX: number; minY: number; maxX: number; maxY: number }>,
  ids: number[],
  view: View,
): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 59, 48, 0.95)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  for (const id of ids) {
    const b = bounds.get(id);
    if (!b) continue;
    const pad = 4;
    const x0 = b.minX * view.scale + view.offsetX - pad;
    const x1 = b.maxX * view.scale + view.offsetX + pad;
    const y0 = screenY(view, b.maxY) - pad;
    const y1 = screenY(view, b.minY) + pad;
    ctx.strokeRect(Math.round(x0) + 0.5, Math.round(y0) + 0.5, Math.round(x1 - x0), Math.round(y1 - y0));
  }
  ctx.restore();
}

/** An honest bounds highlight, for anything the transform frame does not cover. */
function drawSelectionFrame(
  ctx: CanvasRenderingContext2D,
  b: { minX: number; minY: number; maxX: number; maxY: number },
  view: View,
  nudge: { dx: number; dy: number } | null,
  kind: 'solo' | 'item' | 'group' = 'solo',
  shape: 'rect' | 'circle' = 'rect',
  count?: number,
): void {
  const dx = nudge?.dx ?? 0;
  const dy = nudge?.dy ?? 0;
  const pad = kind === 'group' ? 8 : 5;
  const cx = ((b.minX + b.maxX) / 2 + dx) * view.scale + view.offsetX;
  const cy = screenY(view, (b.minY + b.maxY) / 2 + dy);
  const x0 = (b.minX + dx) * view.scale + view.offsetX - pad;
  const y0 = screenY(view, b.maxY + dy) - pad;
  const x1 = (b.maxX + dx) * view.scale + view.offsetX + pad;
  const y1 = screenY(view, b.minY + dy) + pad;
  const w = Math.round(x1 - x0);
  const h = Math.round(y1 - y0);
  const left = Math.round(x0) + 0.5;
  const top = Math.round(y0) + 0.5;
  const radius = Math.min(w, h) / 2;

  ctx.save();
  if (kind === 'group') {
    ctx.strokeStyle = 'rgba(77,148,255,0.92)';
    ctx.lineWidth = 2;
    ctx.setLineDash([]);
    ctx.strokeRect(left, top, w, h);
    const label = `${count ?? 0} selected`;
    ctx.font = '600 11px -apple-system, "Segoe UI", system-ui, sans-serif';
    const tw = ctx.measureText(label).width;
    const chipW = tw + 12;
    const chipH = 18;
    const chipX = left;
    const chipY = Math.max(RULER + 4, top - chipH - 4);
    ctx.fillStyle = 'rgba(22,135,248,0.95)';
    ctx.fillRect(chipX, chipY, chipW, chipH);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, chipX + 6, chipY + chipH / 2);
  } else if (shape === 'circle' && kind === 'solo') {
    ctx.strokeStyle = 'rgba(77,148,255,0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(Math.round(cx) + 0.5, Math.round(cy) + 0.5, Math.max(4, radius), 0, Math.PI * 2);
    ctx.stroke();
  } else if (kind === 'item') {
    ctx.strokeStyle = 'rgba(77,148,255,0.28)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(left, top, w, h);
  } else {
    ctx.strokeStyle = 'rgba(77,148,255,0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(left, top, w, h);
  }
  ctx.restore();
}

/** Warm surface ring — the digital “floor” the next piece will sit on. */
function drawPlaceOnSurface(
  ctx: CanvasRenderingContext2D,
  b: { minX: number; minY: number; maxX: number; maxY: number },
  view: View,
  paper: boolean,
  label: string,
): void {
  const pad = 10;
  const left = Math.round(b.minX * view.scale + view.offsetX - pad) + 0.5;
  const top = Math.round(screenY(view, b.maxY) - pad) + 0.5;
  const w = Math.round((b.maxX - b.minX) * view.scale + pad * 2);
  const h = Math.round((b.maxY - b.minY) * view.scale + pad * 2);
  ctx.save();
  ctx.fillStyle = paper ? 'rgba(230, 167, 61, 0.14)' : 'rgba(230, 167, 61, 0.18)';
  ctx.fillRect(left, top, w, h);
  ctx.strokeStyle = paper ? 'rgba(184, 120, 20, 0.95)' : 'rgba(255, 196, 90, 0.95)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([8, 5]);
  ctx.strokeRect(left, top, w, h);
  ctx.setLineDash([]);

  const chip = `PLACE ON · ${label}`;
  ctx.font = '700 11px -apple-system, "Segoe UI", system-ui, sans-serif';
  const tw = ctx.measureText(chip).width;
  const chipW = tw + 16;
  const chipH = 22;
  const chipX = left;
  const chipY = Math.max(RULER + 4, top - chipH - 6);
  ctx.fillStyle = paper ? 'rgba(184, 120, 20, 0.96)' : 'rgba(230, 167, 61, 0.96)';
  roundRect(ctx, chipX, chipY, chipW, chipH, 6);
  ctx.fill();
  ctx.fillStyle = paper ? '#fff8e8' : '#1a1408';
  ctx.textBaseline = 'middle';
  ctx.fillText(chip, chipX + 8, chipY + chipH / 2);
  ctx.restore();
}

/** Dashed enclosure + height chips for a linked stack set. */
function drawStackSetOverlay(
  ctx: CanvasRenderingContext2D,
  objectBounds: Map<number, { minX: number; minY: number; maxX: number; maxY: number }>,
  stackSet: Array<{ id: number; name: string; elevation: number; kind: string }>,
  view: View,
  nudge: { dx: number; dy: number } | null,
  paper: boolean,
  units: UnitSystem,
  showMarkers: boolean,
): void {
  const ids = stackSet.map((s) => s.id);
  const group = boundsOfMany(objectBounds, ids);
  if (!group) return;
  const dx = nudge?.dx ?? 0;
  const dy = nudge?.dy ?? 0;
  const pad = 12;
  const left = Math.round((group.minX + dx) * view.scale + view.offsetX - pad) + 0.5;
  const top = Math.round(screenY(view, group.maxY + dy) - pad) + 0.5;
  const w = Math.round((group.maxX - group.minX) * view.scale + pad * 2);
  const h = Math.round((group.maxY - group.minY) * view.scale + pad * 2);

  ctx.save();
  ctx.strokeStyle = paper ? 'rgba(79, 184, 121, 0.85)' : 'rgba(110, 210, 150, 0.9)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(left, top, w, h);
  ctx.setLineDash([]);

  const title = `STACK · ${stackSet.length} pieces move together`;
  ctx.font = '700 11px -apple-system, "Segoe UI", system-ui, sans-serif';
  const tw = ctx.measureText(title).width;
  const chipW = tw + 14;
  const chipH = 20;
  const chipX = left;
  const chipY = Math.max(RULER + 4, top - chipH - 4);
  ctx.fillStyle = paper ? 'rgba(40, 140, 85, 0.95)' : 'rgba(70, 170, 110, 0.95)';
  roundRect(ctx, chipX, chipY, chipW, chipH, 5);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, chipX + 7, chipY + chipH / 2);

  if (!showMarkers) {
    ctx.restore();
    return;
  }

  // Height callouts at each member centre, sorted low→high digitally.
  const ordered = [...stackSet].sort((a, b) => a.elevation - b.elevation || a.name.localeCompare(b.name));
  ordered.forEach((member, index) => {
    const b = objectBounds.get(member.id);
    if (!b) return;
    const cx = ((b.minX + b.maxX) / 2 + dx) * view.scale + view.offsetX;
    const cy = screenY(view, (b.minY + b.maxY) / 2 + dy);
    const elev =
      member.elevation > 0 ? formatLength(member.elevation, units) : 'floor';
    const tag = `${index + 1}  ${elev}`;
    ctx.font = '600 10px -apple-system, "Segoe UI", system-ui, sans-serif';
    const tagW = ctx.measureText(tag).width + 12;
    const tagH = 16;
    const tagX = cx - tagW / 2;
    const tagY = cy - tagH / 2;
    ctx.fillStyle =
      member.kind === 'focus'
        ? paper
          ? 'rgba(22,135,248,0.95)'
          : 'rgba(77,148,255,0.95)'
        : paper
          ? 'rgba(40, 140, 85, 0.92)'
          : 'rgba(70, 170, 110, 0.92)';
    roundRect(ctx, tagX, tagY, tagW, tagH, 4);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, tagX + 6, tagY + tagH / 2);
  });
  ctx.restore();
}

const STACK_PEEK_ACCENTS = ['#7c5cfc', '#4a9eff', '#e8b84a', '#4fb879'];

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Rulers along the top and left edges, marked in the drawing unit system.
 *
 * They occlude a strip of the sheet, which is the usual trade in drafting
 * software: knowing the scale at a glance is worth more than the pixels.
 */
function drawRulers(
  ctx: CanvasRenderingContext2D,
  size: { width: number; height: number },
  view: View,
  paper: boolean,
  system: UnitSystem,
): void {
  const bg = paper ? '#f1f1ef' : '#0a0a0a';
  const line = paper ? 'rgba(25,25,25,0.16)' : 'rgba(255,255,255,0.2)';
  const text = paper ? 'rgba(25,25,25,0.78)' : 'rgba(235,235,235,0.9)';

  ctx.save();
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size.width, RULER);
  ctx.fillRect(0, 0, RULER, size.height);

  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, RULER + 0.5);
  ctx.lineTo(size.width, RULER + 0.5);
  ctx.moveTo(RULER + 0.5, 0);
  ctx.lineTo(RULER + 0.5, size.height);
  ctx.stroke();

  const step = gridStepUnits(view.scale, 54, system);
  const gap = step * view.scale;
  if (gap < 12) {
    ctx.restore();
    return;
  }

  ctx.fillStyle = text;
  ctx.font = '9.5px "SF Mono", "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
  ctx.strokeStyle = line;

  // Horizontal ruler.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const firstX = Math.ceil((RULER - view.offsetX) / gap) * gap + view.offsetX;
  for (let x = firstX; x < size.width; x += gap) {
    const logical = Math.round((x - view.offsetX) / view.scale / step) * step;
    ctx.beginPath();
    ctx.moveTo(Math.round(x) + 0.5, RULER - 5);
    ctx.lineTo(Math.round(x) + 0.5, RULER);
    ctx.stroke();
    ctx.fillText(rulerLabel(logical, system), Math.round(x) + 3, 11);
  }

  // Vertical ruler, labels rotated to read along the edge.
  const firstY = Math.ceil((RULER - view.offsetY) / gap) * gap + view.offsetY;
  for (let y = firstY; y < size.height; y += gap) {
    const logical = Math.round(planY(view, y) / step) * step;
    ctx.beginPath();
    ctx.moveTo(RULER - 5, Math.round(y) + 0.5);
    ctx.lineTo(RULER, Math.round(y) + 0.5);
    ctx.stroke();
    ctx.save();
    ctx.translate(11, Math.round(y) + 3);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(rulerLabel(logical, system), 0, 0);
    ctx.restore();
  }

  // Mask the corner where the two rulers meet.
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, RULER, RULER);
  ctx.strokeStyle = line;
  ctx.beginPath();
  ctx.moveTo(0, RULER + 0.5);
  ctx.lineTo(RULER + 0.5, RULER + 0.5);
  ctx.lineTo(RULER + 0.5, 0);
  ctx.stroke();
  ctx.restore();
}
