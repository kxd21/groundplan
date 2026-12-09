/**
 * Where the right-hand panels sit: Properties, Layers and Room.
 *
 * The inspector is a row of columns, and each column is a stack of tab
 * groups (top to bottom). A group holds one or more panels with one showing.
 * Dragging a tab onto another group's tabs joins that group; onto a group's
 * left or right edge opens a new column beside it; onto its top or bottom
 * edge stacks a new group above or below it in the same column.
 *
 * When Properties is showing and Layers is not visible anywhere, Layers is
 * drawn under Properties in the same group (`layersUnderProperties`).
 *
 * Pure functions only: App.tsx keeps the state and saves it to localStorage.
 */

export type PaneId = 'properties' | 'layers' | 'room';

export const PANE_IDS: readonly PaneId[] = ['properties', 'layers', 'room'];

export const PANE_LABELS: Record<PaneId, string> = {
  properties: 'Properties',
  layers: 'Layers',
  room: 'Room',
};

export interface PanelGroup {
  panes: PaneId[];
  active: PaneId;
}

export interface PanelLayout {
  version: 2;
  /** Left to right; each column's groups run top to bottom. */
  columns: PanelGroup[][];
  /** Show Layers under Properties when Layers isn't visible on its own. */
  layersUnderProperties: boolean;
  /** Layers-under-Properties folded to its heading. */
  attachedLayersFolded: boolean;
}

/** Where a group sits: column, then row within the column. */
export interface GroupAt {
  col: number;
  row: number;
}

/** Width of one inspector column, matching the shell's single panel. */
export const COLUMN_WIDTH = 276;

export const PANEL_LAYOUT_KEY = 'groundplan.panelLayout';

export function defaultPanelLayout(): PanelLayout {
  return {
    version: 2,
    columns: [[{ panes: ['properties', 'layers', 'room'], active: 'layers' }]],
    layersUnderProperties: true,
    attachedLayersFolded: false,
  };
}

function isPaneId(value: unknown): value is PaneId {
  return typeof value === 'string' && (PANE_IDS as readonly string[]).includes(value);
}

function readGroup(raw: unknown, seen: Set<PaneId>): PanelGroup | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as PanelGroup).panes)) return null;
  const panes: PaneId[] = [];
  for (const pane of (raw as PanelGroup).panes as unknown[]) {
    if (!isPaneId(pane) || seen.has(pane)) continue;
    seen.add(pane);
    panes.push(pane);
  }
  if (!panes.length) return null;
  const wanted = (raw as PanelGroup).active;
  return { panes, active: isPaneId(wanted) && panes.includes(wanted) ? wanted : panes[0] };
}

/**
 * Repairs anything read back from storage: unknown or repeated panels are
 * dropped, missing ones join the last group, empty groups and columns go.
 * A version 1 layout (one group per column) is read as columns of one group.
 */
export function normalizePanelLayout(raw: unknown): PanelLayout {
  const fallback = defaultPanelLayout();
  if (!raw || typeof raw !== 'object') return fallback;
  const input = raw as Partial<PanelLayout> & { groups?: unknown };
  const seen = new Set<PaneId>();
  const columns: PanelGroup[][] = [];
  const rawColumns: unknown[][] = Array.isArray(input.columns)
    ? input.columns.map((column) => (Array.isArray(column) ? column : []))
    : Array.isArray(input.groups)
      ? input.groups.map((group) => [group])
      : [];
  for (const rawColumn of rawColumns) {
    const column = rawColumn.map((group) => readGroup(group, seen)).filter((g): g is PanelGroup => !!g);
    if (column.length) columns.push(column);
  }
  const missing = PANE_IDS.filter((pane) => !seen.has(pane));
  if (missing.length) {
    const last = columns[columns.length - 1];
    if (last) last[last.length - 1].panes.push(...missing);
    else columns.push([{ panes: [...missing], active: missing[0] }]);
  }
  return {
    version: 2,
    columns,
    layersUnderProperties:
      typeof input.layersUnderProperties === 'boolean' ? input.layersUnderProperties : fallback.layersUnderProperties,
    attachedLayersFolded: typeof input.attachedLayersFolded === 'boolean' ? input.attachedLayersFolded : false,
  };
}

export function loadPanelLayout(storage: Pick<Storage, 'getItem'> | undefined): PanelLayout {
  try {
    const text = storage?.getItem(PANEL_LAYOUT_KEY);
    return text ? normalizePanelLayout(JSON.parse(text)) : defaultPanelLayout();
  } catch {
    return defaultPanelLayout();
  }
}

/** Every group, left to right then top to bottom. */
export function allGroups(layout: PanelLayout): PanelGroup[] {
  return layout.columns.flat();
}

export function groupOf(layout: PanelLayout, pane: PaneId): GroupAt | null {
  for (let col = 0; col < layout.columns.length; col++) {
    const row = layout.columns[col].findIndex((group) => group.panes.includes(pane));
    if (row >= 0) return { col, row };
  }
  return null;
}

export function groupAt(layout: PanelLayout, at: GroupAt): PanelGroup | undefined {
  return layout.columns[at.col]?.[at.row];
}

/** The panel shows as the front tab of its group. */
export function isPaneShowing(layout: PanelLayout, pane: PaneId): boolean {
  return allGroups(layout).some((group) => group.active === pane);
}

/**
 * The group whose Properties gets Layers drawn underneath, or null. Only when
 * Layers isn't already showing somewhere of its own.
 */
export function attachedLayersGroup(layout: PanelLayout): GroupAt | null {
  if (!layout.layersUnderProperties || isPaneShowing(layout, 'layers')) return null;
  for (let col = 0; col < layout.columns.length; col++) {
    const row = layout.columns[col].findIndex((group) => group.active === 'properties');
    if (row >= 0) return { col, row };
  }
  return null;
}

/** Layers is on screen, either as its own tab or under Properties. */
export function isLayersVisible(layout: PanelLayout): boolean {
  return isPaneShowing(layout, 'layers') || attachedLayersGroup(layout) !== null;
}

function mapGroups(layout: PanelLayout, fn: (group: PanelGroup) => PanelGroup): PanelLayout {
  return { ...layout, columns: layout.columns.map((column) => column.map(fn)) };
}

/** Bring a panel to the front of its group. Returns the same object when nothing changes. */
export function activatePane(layout: PanelLayout, pane: PaneId): PanelLayout {
  const at = groupOf(layout, pane);
  if (!at || groupAt(layout, at)!.active === pane) return layout;
  return mapGroups(layout, (group) => (group.panes.includes(pane) ? { ...group, active: pane } : group));
}

export type PaneDropTarget =
  /** Join group (col,row) as a tab, before tab `index` (end when omitted). */
  | { kind: 'tab'; col: number; row: number; index?: number }
  /** A new column, placed before column `at` (`columns.length` = far right). */
  | { kind: 'column'; at: number }
  /** A new group in column `col`, placed before row `at` (column length = bottom). */
  | { kind: 'row'; col: number; at: number };

export type DockSide = 'left' | 'right' | 'top' | 'bottom';

export const DOCK_SIDES: readonly DockSide[] = ['left', 'right', 'top', 'bottom'];

/** The target for docking against one side of group (col,row). */
export function sideTarget(at: GroupAt, side: DockSide): PaneDropTarget {
  if (side === 'left') return { kind: 'column', at: at.col };
  if (side === 'right') return { kind: 'column', at: at.col + 1 };
  if (side === 'top') return { kind: 'row', col: at.col, at: at.row };
  return { kind: 'row', col: at.col, at: at.row + 1 };
}

/** Whether dropping `pane` on `target` would change anything. */
export function canDropPane(layout: PanelLayout, pane: PaneId, target: PaneDropTarget): boolean {
  const from = groupOf(layout, pane);
  if (!from) return false;
  const source = groupAt(layout, from)!;
  const alone = source.panes.length === 1;
  if (target.kind === 'tab') {
    const dest = groupAt(layout, target);
    if (!dest) return false;
    if (target.col !== from.col || target.row !== from.row) return true;
    // Reordering inside its own group only matters with company.
    return source.panes.length > 1 && target.index !== undefined;
  }
  if (target.kind === 'column') {
    if (target.at < 0 || target.at > layout.columns.length) return false;
    // A panel that is its column's only group, moving to that column's own
    // edge, stays where it is.
    const onlyInColumn = alone && layout.columns[from.col].length === 1;
    return !(onlyInColumn && (target.at === from.col || target.at === from.col + 1));
  }
  const column = layout.columns[target.col];
  if (!column || target.at < 0 || target.at > column.length) return false;
  // A lone panel moving to its own top or bottom edge stays where it is.
  return !(alone && target.col === from.col && (target.at === from.row || target.at === from.row + 1));
}

/**
 * Move a panel to a group (as a tab), a new column or a new row. The moved
 * panel ends up in front; the group it left shows its neighbour, and an
 * emptied group or column closes.
 */
export function movePane(layout: PanelLayout, pane: PaneId, target: PaneDropTarget): PanelLayout {
  if (!canDropPane(layout, pane, target)) return activatePane(layout, pane);
  const from = groupOf(layout, pane)!;
  // Copies, so the target can still be found after the source shrinks: the
  // emptied group is only removed at the end.
  const columns = layout.columns.map((column) => column.map((group) => ({ ...group, panes: [...group.panes] })));
  const source = columns[from.col][from.row];
  const oldIndex = source.panes.indexOf(pane);
  source.panes.splice(oldIndex, 1);
  if (source.active === pane && source.panes.length) {
    source.active = source.panes[Math.min(oldIndex, source.panes.length - 1)];
  }

  if (target.kind === 'tab') {
    const dest = columns[target.col][target.row];
    let index = target.index ?? dest.panes.length;
    // The tab's own slot vanished above, so later slots shifted left by one.
    if (dest === source && target.index !== undefined && target.index > oldIndex) index -= 1;
    dest.panes.splice(Math.max(0, Math.min(index, dest.panes.length)), 0, pane);
    dest.active = pane;
  } else if (target.kind === 'column') {
    columns.splice(target.at, 0, [{ panes: [pane], active: pane }]);
  } else {
    columns[target.col].splice(target.at, 0, { panes: [pane], active: pane });
  }

  return {
    ...layout,
    columns: columns.map((column) => column.filter((group) => group.panes.length)).filter((column) => column.length),
  };
}

export function setLayersUnderProperties(layout: PanelLayout, on: boolean): PanelLayout {
  return layout.layersUnderProperties === on ? layout : { ...layout, layersUnderProperties: on };
}

export function setAttachedLayersFolded(layout: PanelLayout, folded: boolean): PanelLayout {
  return layout.attachedLayersFolded === folded ? layout : { ...layout, attachedLayersFolded: folded };
}

/** Same arrangement as a fresh install (which panel is in front doesn't count). */
export function isDefaultPanelLayout(layout: PanelLayout): boolean {
  const fresh = defaultPanelLayout();
  const shape = (l: PanelLayout) => l.columns.map((column) => column.map((g) => g.panes.join('+')).join('/')).join('|');
  return layout.layersUnderProperties === fresh.layersUnderProperties && shape(layout) === shape(fresh);
}

/** Reset the arrangement, keeping whichever panel the user was looking at in front. */
export function resetPanelLayout(layout: PanelLayout): PanelLayout {
  const fresh = defaultPanelLayout();
  const front = layout.columns[0]?.[0]?.active;
  return front ? activatePane(fresh, front) : fresh;
}

/** The inspector's total width for this many columns, with 1px rules between them. */
export function inspectorWidthFor(layout: PanelLayout): number {
  const n = Math.max(1, layout.columns.length);
  return n * COLUMN_WIDTH + (n - 1);
}
