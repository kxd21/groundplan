/**
 * Unified Add surface for Place mode.
 *
 * One searchable, category-bucketed list of inventory (and name-only gear)
 * rows, filtered to the active plan view so elevation drawings never stamp
 * into a top-down plan.
 */

import { useEffect, useMemo, useState } from 'react';

import { classify, type ItemView } from '../../inventory/classify.js';
import { formatLength, type UnitSystem } from '../../format/units.js';
import { UNITS_PER_INCH } from '../../format/constants.js';
import {
  addBucket,
  type AddCategoryId,
} from './add-categories.js';
import { IconCheck, IconEdit, IconPlus, IconSearch } from './icons.js';
import { GEAR_GROUPS, gearGroup, type GearGroup } from '../../inventory/groups.js';
import { MOUNTING_LABELS, mountingOf, mountingRank } from '../../inventory/mounting.js';

export type PlanViewMode = 'top' | 'front' | 'side';

export interface AddPanelItem {
  id?: string;
  /** Insert-catalog fallback when this is a stock shape, not an inventory row. */
  leafId?: string;
  name: string;
  /** Actual stamped name; stock rows may have a friendlier browser label. */
  placeName?: string;
  category?: string | null;
  /** Room Viewer / inventory department, used for the subgroup heading. */
  department?: string | null;
  /** How many the company owns, when recorded. */
  quantityOwned?: number | null;
  view?: string | null;
  width?: number;
  height?: number;
  symbolPath?: string;
  tracedIcon?: {
    paths: Array<{ points: number[]; closed: boolean }>;
    width: number;
    height: number;
  };
}

interface Props {
  items: AddPanelItem[];
  recentNames: string[];
  planView: PlanViewMode;
  query: string;
  onQuery: (q: string) => void;
  category: string;
  onCategory: (c: string) => void;
  onPlaceInventory: (id: string, name: string) => void;
  onPlaceStock: (leafId: string) => void;
  armedInventoryId?: string | null;
  armedStockName?: string | null;
  onStopPlacement: () => void;
  onCreateItem: () => void;
  onManageInventory: () => void;
  units: UnitSystem;
  editable: boolean;
}

const PAGE_SIZE = 120;

const OPEN_GROUPS_KEY = 'groundplan.addPanel.openGroups';

/** One colour dot per gear group, used wherever a group is shown. */
export const GEAR_GROUP_COLORS: Record<GearGroup, string> = {
  Venue: '#0a84ff',
  Staging: '#ff375f',
  Drape: '#da8fff',
  Tables: '#5e5ce6',
  'Seating & furniture': '#30d158',
  Audio: '#64d2ff',
  Video: '#bf5af2',
  Lighting: '#ff9f0a',
  'Rigging & truss': '#989898',
  'Power & cable': '#ffd60a',
  Catering: '#ff6961',
  'Décor & games': '#ff9fb2',
  Other: '#8e8e8e',
};

function readOpenGroups(): Set<string> {
  try {
    const raw = localStorage.getItem(OPEN_GROUPS_KEY);
    if (raw) return new Set(JSON.parse(raw) as string[]);
  } catch {
    /* fall through to the default */
  }
  return new Set<string>(['Video']);
}

function writeOpenGroups(groups: Set<string>): void {
  try {
    localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify([...groups]));
  } catch {
    /* only the remembered open state is lost */
  }
}


const FRONT_VIEWS: ReadonlySet<ItemView> = new Set(['front', 'front-side', 'rear']);
const SIDE_VIEWS: ReadonlySet<ItemView> = new Set(['side', 'front-side']);

function resolveView(item: AddPanelItem): ItemView {
  const raw = item.view;
  if (raw === 'plan' || raw === 'front' || raw === 'side' || raw === 'rear' || raw === 'front-side') {
    return raw;
  }
  // Missing / unknown → infer from the name suffix; bare names are plan.
  return classify(item.name).view;
}

function baseNameOf(item: AddPanelItem): string {
  return classify(item.name).baseName;
}

/**
 * Keeps drawings that belong in the active viewport.
 *
 * Top is plan-only. Front / side prefer elevation siblings (FV, SV, FV-SV, R);
 * a plan row is kept only when that object has no elevation twin in the list.
 */
export function filterItemsForPlanView<T extends AddPanelItem>(
  items: T[],
  planView: PlanViewMode,
): T[] {
  if (planView === 'top') {
    return items.filter((item) => resolveView(item) === 'plan');
  }

  const elevationViews = planView === 'front' ? FRONT_VIEWS : SIDE_VIEWS;
  const hasElevation = new Set<string>();
  for (const item of items) {
    if (elevationViews.has(resolveView(item))) hasElevation.add(baseNameOf(item));
  }

  return items.filter((item) => {
    const view = resolveView(item);
    if (elevationViews.has(view)) return true;
    if (view === 'plan') return !hasElevation.has(baseNameOf(item));
    return false;
  });
}

function itemBucket(item: AddPanelItem): AddCategoryId {
  const category = item.category ?? classify(item.name).category;
  return addBucket(category);
}

function placeItem(
  item: AddPanelItem,
  onPlaceInventory: Props['onPlaceInventory'],
  onPlaceStock: Props['onPlaceStock'],
) {
  if (item.id) onPlaceInventory(item.id, item.name);
  else if (item.leafId) onPlaceStock(item.leafId);
}

/** "flat-panel" or "FLAT PANELS" → "Flat panels", for a quiet subgroup heading. */
function subgroupLabel(raw: string): string {
  const text = raw.replace(/[-_]+/g, ' ').trim().toLowerCase();
  return text ? text[0]!.toUpperCase() + text.slice(1) : 'Other';
}

function itemLabel(item: AddPanelItem): string {
  return item.category ? item.category.replace(/-/g, ' ') : itemBucket(item);
}

function itemSize(item: AddPanelItem, units: UnitSystem): string | null {
  if (!item.width || !item.height) return null;
  return `${formatLength(item.width, units)} × ${formatLength(item.height, units)}`;
}

/** Footprint for the list column: whole inches, no spaces (`5'-11"×7'-5"`). */
function compactSize(item: AddPanelItem, units: UnitSystem): string | null {
  if (!item.width || !item.height) return null;
  const one = (value: number) => {
    if (units === 'metric') return formatLength(value, units, { precision: 1 }).replace(' ', '');
    const inches = Math.round(value / UNITS_PER_INCH);
    const feet = Math.floor(inches / 12);
    const rest = inches - feet * 12;
    if (feet === 0) return `${rest}\u2033`;
    return rest === 0 ? `${feet}\u2032` : `${feet}\u2032-${rest}\u2033`;
  };
  return `${one(item.width)}\u00d7${one(item.height)}`;
}

/** Draw the outline that will be stamped; fall back to a quiet category tile. */
function AssetPreview({ item }: { item: AddPanelItem }) {
  const icon = item.tracedIcon;
  if (icon?.paths.length && icon.width > 0 && icon.height > 0) {
    return (
      <svg
        className="add-item-preview has-outline"
        viewBox={`${-icon.width / 2} ${-icon.height / 2} ${icon.width} ${icon.height}`}
        aria-hidden
        focusable={false}
      >
        {icon.paths.map((path, index) => {
          const points: string[] = [];
          for (let i = 0; i < path.points.length; i += 2) {
            points.push(`${path.points[i]},${path.points[i + 1]}`);
          }
          return path.closed ? (
            <polygon key={index} points={points.join(' ')} />
          ) : (
            <polyline key={index} points={points.join(' ')} />
          );
        })}
      </svg>
    );
  }

  const bucket = itemBucket(item);
  const glyph: Record<AddCategoryId, string> = {
    all: '•',
    room: 'R',
    furniture: 'F',
    stage: 'S',
    production: 'AV',
    annotations: 'T',
    custom: '+',
  };
  return (
    <span className={`add-item-preview is-${bucket}`} aria-hidden>
      {glyph[bucket]}
    </span>
  );
}

/**
 * Place-mode Add panel: search, recent chips, category buckets, and a
 * click-to-place list filtered by Top / Front / Side.
 */
export function AddPanel({
  items,
  planView,
  query,
  onQuery,
  category,
  onPlaceInventory,
  onPlaceStock,
  armedInventoryId,
  armedStockName,
  onStopPlacement,
  onCreateItem,
  onManageInventory,
  units,
  editable,
}: Props) {
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => readOpenGroups());
  const [groupLimits, setGroupLimits] = useState<Record<string, number>>({});
  const toggleGroup = (group: string) => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      writeOpenGroups(next);
      return next;
    });
  };

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [query, category, planView]);

  const viewItems = useMemo(() => filterItemsForPlanView(items, planView), [items, planView]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const bucket = (category || 'all') as AddCategoryId;
    return viewItems.filter((item) => {
      if (bucket !== 'all' && itemBucket(item) !== bucket) return false;
      if (!needle) return true;
      return (
        item.name.toLowerCase().includes(needle) ||
        (item.category ?? '').toLowerCase().replace(/-/g, ' ').includes(needle)
      );
    });
  }, [viewItems, query, category]);

  // Browsing "All" with no search shows the gear in fixed groups (Video, Audio,
  // Lighting…) the way a shop thinks about it, each collapsible, instead of one
  // long alphabetical list. A search or a category chip still gives the flat list.
  const grouped = useMemo(() => {
    if (query.trim() || (category && category !== 'all')) return null;
    const byGroup = new Map<GearGroup, Array<{ item: AddPanelItem; subgroup: string; base: string; mount: number }>>();
    for (const item of filtered) {
      const { group, subgroup } = gearGroup({
        name: item.name,
        category: item.category ?? null,
        department: item.department ?? null,
      });
      const base = subgroupLabel(subgroup === group ? itemLabel(item) : subgroup);
      // A ground-stacked Kiva and a flown one are different jobs: split them.
      const mounting = mountingOf({ name: item.name, category: item.category ?? null });
      const label = mounting ? `${base} · ${MOUNTING_LABELS[mounting].toLowerCase()}` : base;
      const row = { item, subgroup: label, base, mount: mountingRank(mounting) };
      const list = byGroup.get(group);
      if (list) list.push(row);
      else byGroup.set(group, [row]);
    }
    return GEAR_GROUPS.filter((group) => byGroup.has(group)).map((group) => {
      const rows = byGroup.get(group)!;
      rows.sort(
        (a, b) =>
          a.base.localeCompare(b.base) || a.mount - b.mount || a.item.name.localeCompare(b.item.name),
      );
      return { group, rows, items: rows.map((row) => row.item) };
    });
  }, [filtered, query, category]);

  const rowsByGroup = useMemo(
    () => new Map((grouped ?? []).map((entry) => [entry.group, entry.rows])),
    [grouped],
  );

  // Reset pagination when the visible set shrinks for a new filter.
  const shown = filtered.slice(0, visibleCount);

  const armedItem = viewItems.find(
    (item) =>
      (item.id != null && item.id === armedInventoryId) ||
      (item.leafId != null && item.placeName === armedStockName),
  );

  const renderRow = (item: AddPanelItem) => {
          const key = item.id ?? item.leafId ?? item.name;
          const armed =
            (item.id != null && item.id === armedInventoryId) ||
            (item.leafId != null && item.placeName === armedStockName);
          const size = itemSize(item, units);
          return (
            <li
              key={key}
              className={`palette-row add-item-row${armed ? ' is-armed' : ''}${draggingKey === key ? ' is-dragging' : ''}`}
            >
              <button
                type="button"
                className="palette-place"
                draggable={editable && Boolean(item.id)}
                disabled={!editable}
                title={
                  editable
                    ? `Drag ${item.name} onto the plan, or click to place it`
                    : 'Open an editable plan to place items'
                }
                aria-pressed={armed}
                onClick={() => editable && placeItem(item, onPlaceInventory, onPlaceStock)}
                onDragStart={(e) => {
                  if (item.id) {
                    e.dataTransfer.setData('application/x-groundplan-item', item.id);
                  }
                  e.dataTransfer.setData('application/x-groundplan-label', item.name);
                  e.dataTransfer.setData('text/plain', item.name);
                  e.dataTransfer.effectAllowed = 'copy';
                  setDraggingKey(key);
                }}
                onDragEnd={() => setDraggingKey(null)}
              >
                <AssetPreview item={item} />
                <span className="add-item-copy">
                  <span className="fname">{item.name}</span>
                </span>
                <span className="add-item-size num" title={size ? `Footprint ${size}` : 'No size recorded'}>
                  {compactSize(item, units) ?? '—'}
                </span>
                <span
                  className="add-item-stock num"
                  title={
                    typeof item.quantityOwned === 'number'
                      ? `${item.quantityOwned} in stock`
                      : item.leafId
                        ? 'Stock shape from the library'
                        : 'No stock count recorded'
                  }
                >
                  {typeof item.quantityOwned === 'number' ? item.quantityOwned : ''}
                </span>
              </button>
            </li>
          );
  };

  return (
    <div className="add-panel">
      {armedItem && (
        <div className="add-placement-status" role="status">
          <span className="add-placement-status-icon" aria-hidden>
            <IconCheck size={13} />
          </span>
          <span className="add-placement-status-copy">
            <strong>{armedItem.name}</strong>
            <small>Click the plan to place. Esc stops.</small>
          </span>
          <button type="button" onClick={onStopPlacement}>
            Stop
          </button>
        </div>
      )}

      <div className="search inventory-palette-search">
        <IconSearch size={13} />
        <input
          aria-label="Search items to add"
          placeholder={`Search ${viewItems.length.toLocaleString()} items`}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
      </div>

      <ul className="file-list palette">
        {grouped
          ? grouped.map(({ group, items: groupItems }) => {
              const open = openGroups.has(group);
              const limit = groupLimits[group] ?? PAGE_SIZE;
              const groupShown = groupItems.slice(0, limit);
              return (
                <li key={`group:${group}`} className={`palette-group${open ? ' is-open' : ''}`}>
                  <button
                    type="button"
                    className="palette-group-head"
                    aria-expanded={open}
                    onClick={() => toggleGroup(group)}
                  >
                    <span className="palette-group-caret" aria-hidden="true">
                      {open ? '▾' : '▸'}
                    </span>
                    <span
                      className="palette-group-dot"
                      aria-hidden="true"
                      style={{ background: GEAR_GROUP_COLORS[group], color: GEAR_GROUP_COLORS[group] }}
                    />
                    <span className="palette-group-name">{group}</span>
                    <span className="palette-group-count num">{groupItems.length}</span>
                  </button>
                  {open && (
                    <ul className="palette-group-items">
                      {groupShown.map((item, index) => {
                        const subgroup = grouped
                          ? (rowsByGroup.get(group)?.[index]?.subgroup ?? '')
                          : '';
                        const previous = index > 0 ? (rowsByGroup.get(group)?.[index - 1]?.subgroup ?? '') : null;
                        return subgroup && subgroup !== previous ? (
                          [
                            <li key={`sub:${group}:${subgroup}`} className="palette-subgroup" aria-hidden>
                              {subgroup}
                            </li>,
                            renderRow(item),
                          ]
                        ) : (
                          renderRow(item)
                        );
                      })}
                      {groupShown.length < groupItems.length && (
                        <li className="list-more">
                          <button
                            type="button"
                            onClick={() =>
                              setGroupLimits((prev) => ({ ...prev, [group]: limit + PAGE_SIZE }))
                            }
                          >
                            Show {Math.min(PAGE_SIZE, groupItems.length - groupShown.length)} more
                            <span className="num">
                              {groupShown.length} of {groupItems.length}
                            </span>
                          </button>
                        </li>
                      )}
                    </ul>
                  )}
                </li>
              );
            })
          : shown.map(renderRow)}

        {!grouped && shown.length < filtered.length && (
          <li className="list-more">
            <button type="button" onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}>
              Show {Math.min(PAGE_SIZE, filtered.length - shown.length)} more
              <span className="num">
                {shown.length} of {filtered.length}
              </span>
            </button>
          </li>
        )}

        {items.length === 0 && <li className="empty">Nothing to add yet. Import a gear list or add an item in Inventory.</li>}
        {items.length > 0 && filtered.length === 0 && (
          <li className="empty">Nothing matches. Try another word or category.</li>
        )}
      </ul>

      <div className="add-panel-footer">
        <button type="button" onClick={onCreateItem}>
          <IconPlus size={13} />
          New custom item
        </button>
        <button type="button" onClick={onManageInventory}>
          <IconEdit size={13} />
          Manage inventory
        </button>
      </div>
    </div>
  );
}

export default AddPanel;
