/**
 * Where the right-hand panels sit: Properties, Layers and Room.
 *
 * The inspector is a row of columns. Each column is a tab group holding one or
 * more panels, with one of them showing. Dragging a tab onto another column's
 * tabs joins that group; dragging it to a column's left or right edge opens a
 * new column there, so two (or all three) panels show side by side.
 *
 * When Properties is showing and Layers is not visible anywhere, Layers is
 * drawn under Properties in the same column (`layersUnderProperties`), so a
 * selection and the layer it sits on can be worked on together without
 * splitting the panel.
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
  version: 1;
  groups: PanelGroup[];
  /** Show Layers under Properties when Layers isn't visible on its own. */
  layersUnderProperties: boolean;
  /** Layers-under-Properties folded to its heading. */
  attachedLayersFolded: boolean;
}

/** One column per panel at most. */
export const MAX_GROUPS = PANE_IDS.length;

/** Width of one inspector column, matching the shell's single panel. */
export const COLUMN_WIDTH = 276;

export const PANEL_LAYOUT_KEY = 'groundplan.panelLayout';

export function defaultPanelLayout(): PanelLayout {
  return {
    version: 1,
    groups: [{ panes: ['properties', 'layers', 'room'], active: 'layers' }],
    layersUnderProperties: true,
    attachedLayersFolded: false,
  };
}

function isPaneId(value: unknown): value is PaneId {
  return typeof value === 'string' && (PANE_IDS as readonly string[]).includes(value);
}

/**
 * Repairs anything read back from storage: unknown or repeated panels are
 * dropped, missing ones join the last column, empty columns go, and a
 * column's active panel is always one of its own.
 */
export function normalizePanelLayout(raw: unknown): PanelLayout {
  const fallback = defaultPanelLayout();
  if (!raw || typeof raw !== 'object') return fallback;
  const input = raw as Partial<PanelLayout>;
  const seen = new Set<PaneId>();
  const groups: PanelGroup[] = [];
  if (Array.isArray(input.groups)) {
    for (const group of input.groups) {
      if (!group || typeof group !== 'object' || !Array.isArray(group.panes)) continue;
      const panes: PaneId[] = [];
      for (const pane of group.panes as unknown[]) {
        if (!isPaneId(pane) || seen.has(pane)) continue;
        seen.add(pane);
        panes.push(pane);
      }
      if (!panes.length) continue;
      const active = isPaneId(group.active) && panes.includes(group.active) ? group.active : panes[0];
      groups.push({ panes, active });
    }
  }
  const missing = PANE_IDS.filter((pane) => !seen.has(pane));
  if (missing.length) {
    if (groups.length) groups[groups.length - 1].panes.push(...missing);
    else groups.push({ panes: [...missing], active: missing[0] });
  }
  return {
    version: 1,
    groups: groups.slice(0, MAX_GROUPS),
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

export function groupOf(layout: PanelLayout, pane: PaneId): number {
  return layout.groups.findIndex((group) => group.panes.includes(pane));
}

/** The panel shows as the front tab of its column. */
export function isPaneShowing(layout: PanelLayout, pane: PaneId): boolean {
  return layout.groups.some((group) => group.active === pane);
}

/**
 * The column whose Properties gets Layers drawn underneath, or -1. Only when
 * Layers isn't already showing somewhere of its own.
 */
export function attachedLayersGroup(layout: PanelLayout): number {
  if (!layout.layersUnderProperties || isPaneShowing(layout, 'layers')) return -1;
  return layout.groups.findIndex((group) => group.active === 'properties');
}

/** Layers is on screen, either as its own tab or under Properties. */
export function isLayersVisible(layout: PanelLayout): boolean {
  return isPaneShowing(layout, 'layers') || attachedLayersGroup(layout) >= 0;
}

/** Bring a panel to the front of its column. Returns the same object when nothing changes. */
export function activatePane(layout: PanelLayout, pane: PaneId): PanelLayout {
  const index = groupOf(layout, pane);
  if (index < 0 || layout.groups[index].active === pane) return layout;
  return {
    ...layout,
    groups: layout.groups.map((group, i) => (i === index ? { ...group, active: pane } : group)),
  };
}

export type PaneDropTarget =
  /** Join column `group` as a tab, before tab `index` (end when omitted). */
  | { kind: 'tab'; group: number; index?: number }
  /** Open a new column, placed before column `at` (`groups.length` = far right). */
  | { kind: 'split'; at: number };

/** Whether dropping `pane` on `target` would do anything. */
export function canDropPane(layout: PanelLayout, pane: PaneId, target: PaneDropTarget): boolean {
  const from = groupOf(layout, pane);
  if (from < 0) return false;
  if (target.kind === 'tab') {
    if (target.group < 0 || target.group >= layout.groups.length) return false;
    if (target.group !== from) return true;
    // Reordering inside its own column only matters with company.
    return layout.groups[from].panes.length > 1 && target.index !== undefined;
  }
  if (target.at < 0 || target.at > layout.groups.length) return false;
  const alone = layout.groups[from].panes.length === 1;
  // A panel alone in its column moving to its own edge stays where it is.
  if (alone && (target.at === from || target.at === from + 1)) return false;
  // A new column is only possible while there's room for one.
  return alone || layout.groups.length < MAX_GROUPS;
}

/**
 * Move a panel to a column (as a tab) or into a new column. The moved panel
 * ends up in front; the column it left shows its neighbour, and an emptied
 * column closes.
 */
export function movePane(layout: PanelLayout, pane: PaneId, target: PaneDropTarget): PanelLayout {
  if (!canDropPane(layout, pane, target)) return activatePane(layout, pane);
  const from = groupOf(layout, pane);
  // Work on copies tagged with their original index, so the target can be
  // found again after the source column shrinks or disappears.
  const working = layout.groups.map((group, original) => ({ original, panes: [...group.panes], active: group.active }));
  const source = working[from];
  const oldIndex = source.panes.indexOf(pane);
  source.panes.splice(oldIndex, 1);
  if (source.active === pane && source.panes.length) {
    source.active = source.panes[Math.min(oldIndex, source.panes.length - 1)];
  }

  if (target.kind === 'tab') {
    const dest = working[target.group];
    let index = target.index ?? dest.panes.length;
    // The tab's own slot vanished above, so later slots shifted left by one.
    if (target.group === from && target.index !== undefined && target.index > oldIndex) index -= 1;
    dest.panes.splice(Math.max(0, Math.min(index, dest.panes.length)), 0, pane);
    dest.active = pane;
  } else {
    working.splice(target.at, 0, { original: -1, panes: [pane], active: pane });
  }

  return {
    ...layout,
    groups: working.filter((group) => group.panes.length).map(({ panes, active }) => ({ panes, active })),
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
  return (
    layout.layersUnderProperties === fresh.layersUnderProperties &&
    layout.groups.length === fresh.groups.length &&
    layout.groups.every((group, i) => group.panes.join() === fresh.groups[i].panes.join())
  );
}

/** Reset the arrangement, keeping whichever panel the user was looking at in front. */
export function resetPanelLayout(layout: PanelLayout): PanelLayout {
  const fresh = defaultPanelLayout();
  const front = layout.groups[0]?.active;
  return front ? activatePane(fresh, front) : fresh;
}

/** The inspector's total width for this many columns, with 1px rules between them. */
export function inspectorWidthFor(layout: PanelLayout): number {
  const n = Math.max(1, layout.groups.length);
  return n * COLUMN_WIDTH + (n - 1);
}
