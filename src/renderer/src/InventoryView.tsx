import { useEffect, useMemo, useState } from 'react';

import { formatLength, parseLength, type UnitSystem } from '../../format/units.js';
import { isListOnly } from '../../inventory/classify.js';
import {
  IconPlus,
  IconTrash,
  IconFit,
  IconExport,
  IconWarning,
  IconFolder,
  IconEdit,
  IconMore,
} from './icons.js';
import InventoryItemEditor from './InventoryItemEditor.js';
import ItemViews from './ItemViews.js';
import { gearGroup, gearGroupRank } from '../../inventory/groups.js';
import { MOUNTING_LABELS, mountingOf, mountingRank, type Mounting } from '../../inventory/mounting.js';
import AddGearPanel from './AddGearPanel.js';

const api = window.groundplan;
const PAGE_SIZE = 200;
const SORT_KEY = 'venuedraft.inventory.sort';

type InventorySort = 'department' | 'name';

function readSort(): InventorySort {
  try {
    return localStorage.getItem(SORT_KEY) === 'name' ? 'name' : 'department';
  } catch {
    return 'department';
  }
}

interface InventoryItem {
  id: string;
  name: string;
  department?: string;
  category?: string;
  /**
   * Which drawing of the object this row is: the plan view, or a front / side /
   * rear elevation. 39% of a stock catalogue is elevations, and none of them
   * belong in a top-down plan.
   */
  view?: string;
  width?: number;
  height?: number;
  sizeSource: 'parsed' | 'user' | 'unknown' | 'symbol';
  symbolPath?: string;
  symbolName?: string;
  mappedBy?: 'auto' | 'user';
  mapReason?: string;
  tracedIcon?: { paths: Array<{ points: number[]; closed: boolean }>; width: number; height: number };
  photoDataUrl?: string;
  /** True when a photo exists but was omitted from the list payload. */
  hasPhoto?: boolean;
  timesSeen: number;
  peakQuantity: number;
  quantityOwned?: number | null;
  notes?: string;
  addedAt: string;
}

export interface InventoryState {
  items: InventoryItem[];
  departments: Array<{ name: string; count: number }>;
  /** The same departments under gear groups, in crew order, for the rail. */
  departmentGroups?: Array<{ group: string; departments: Array<{ name: string; count: number }> }>;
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

interface Props {
  inventory: InventoryState | null;
  query: string;
  department: string | null;
  /** Drawing units — footprints accept ft/in/cm/m with this as the bare-number default. */
  units: UnitSystem;
  onChanged: () => void;
  onRemoved: (name: string) => void;
  onPlace: (id: string, name: string) => void;
  canPlace: boolean;
  onError: (message: string) => void;
  onStatus: (message: string) => void;
  /** Changes each time something (the New asset command) asks for the new-item form. */
  newItemRequest?: number;
  /** Called once the form is open, so returning to the inventory later does not reopen it. */
  onNewItemOpened?: () => void;
  onDrawElevation?: (request: {
    baseName: string;
    view: 'front' | 'side';
    category?: string;
    planWidth?: number;
    planDepth?: number;
  }) => void;
}

interface HarvestProgress {
  scanned: number;
  processed?: number;
  total: number;
  added: number;
  failed?: number;
  cancelled?: boolean;
}

function sizeLabel(width?: number, height?: number, system: UnitSystem = 'imperial'): string {
  if (!width || !height) return '—';
  // Gear sizes read in whole inches: 6' 0.3" is noise on a rental list.
  const opts = system === 'metric' ? {} : { precision: 0 };
  return `${formatLength(width, system, opts)} × ${formatLength(height, system, opts)}`;
}

function sizeHint(system: UnitSystem): string {
  return system === 'metric'
    ? 'Enter sizes like 120cm, 1.2m (or 4\', 48")'
    : 'Enter sizes like 4\', 48", 4\' 6" (or 120cm, 1.2m)';
}

type InventoryReadiness = 'all' | 'placeable' | 'needs-size' | 'needs-shape' | 'elevations';

const READINESS_FILTERS: Array<{ id: InventoryReadiness; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'placeable', label: 'Ready to place' },
  { id: 'needs-size', label: 'Needs size' },
  { id: 'needs-shape', label: 'No symbol yet' },
  { id: 'elevations', label: 'Elevations' },
];

function isPlaceable(item: InventoryItem): boolean {
  return Boolean(
    (item.view ?? 'plan') === 'plan' &&
      ((item.tracedIcon?.paths.length ?? 0) > 0 || item.symbolPath || (item.width && item.height)),
  );
}

function matchesReadiness(item: InventoryItem, filter: InventoryReadiness): boolean {
  if (filter === 'all') return true;
  if (filter === 'placeable') return isPlaceable(item);
  if (filter === 'needs-size') return !item.width || !item.height;
  if (filter === 'needs-shape') {
    // Cable, cases and consumables are never drawn, so they never need one.
    return (
      (item.view ?? 'plan') === 'plan' &&
      !item.symbolPath &&
      !(item.tracedIcon?.paths.length ?? 0) &&
      !isListOnly(item)
    );
  }
  return (item.view ?? 'plan') !== 'plan';
}

function InventoryPreview({ item, photo }: { item: InventoryItem; photo?: string | null }) {
  if (photo) return <img src={photo} alt="" />;
  const icon = item.tracedIcon;
  if (icon?.paths.length && icon.width > 0 && icon.height > 0) {
    return (
      <svg
        className="inv-thumb-outline"
        viewBox={`${-icon.width / 2} ${-icon.height / 2} ${icon.width} ${icon.height}`}
        aria-hidden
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
  return (
    <span
      className={`inv-thumb-dot${item.symbolPath ? ' has-symbol' : ' missing'}`}
      title={item.symbolPath ? 'Has plan symbol' : 'No outline'}
    />
  );
}

/**
 * The company's equipment inventory.
 *
 * Separate from a job's gear list: this accumulates across jobs so a new plan
 * can be built from the real inventory. Footprints corrected here are
 * remembered and used by every later placement.
 */
export function InventoryView({
  inventory,
  query,
  department,
  units,
  onChanged,
  onRemoved,
  onPlace,
  canPlace,
  onError,
  onStatus,
  newItemRequest = 0,
  onNewItemOpened,
  onDrawElevation,
}: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [editorId, setEditorId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [wDraft, setWDraft] = useState('');
  const [hDraft, setHDraft] = useState('');
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (newItemRequest <= 0) return;
    setAdding(true);
    onNewItemOpened?.();
  }, [newItemRequest, onNewItemOpened]);
  const [showAddGear, setShowAddGear] = useState(false);
  const [newName, setNewName] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [harvestProgress, setHarvestProgress] = useState<HarvestProgress | null>(null);
  const [photos, setPhotos] = useState<Record<string, string | null>>({});
  const [health, setHealth] = useState<Awaited<ReturnType<typeof api.inventoryHealth>> | null>(null);
  const [readiness, setReadiness] = useState<InventoryReadiness>('all');
  const [sort, setSort] = useState<InventorySort>(() => readSort());
  const [detailId, setDetailId] = useState<string | null>(null);
  const [mountFilter, setMountFilter] = useState<Mounting | 'all'>('all');
  const changeSort = (next: InventorySort) => {
    setSort(next);
    try {
      localStorage.setItem(SORT_KEY, next);
    } catch {
      /* only the remembered choice is lost */
    }
  };

  useEffect(() => {
    setEditing(null);
    setVisibleCount(PAGE_SIZE);
  }, [query, department, readiness, mountFilter]);
  // Picking a department or searching from the rail goes back to the list.
  useEffect(() => setDetailId(null), [query, department]);

  useEffect(() => api.onHarvestProgress(setHarvestProgress), []);

  const items = inventory?.items ?? [];
  // Grouped the way the rail and the plan's Gear tab are (Venue, Staging,
  // Drape, Tables, Seating, Audio, Video…), then by department, then name.
  const groupOf = useMemo(() => {
    const map = new Map<string, { group: string; rank: number; department: string; mounting: Mounting | null }>();
    for (const item of items) {
      const { group } = gearGroup(item);
      map.set(item.id, {
        group,
        rank: gearGroupRank(group),
        department: item.department ?? 'Unfiled',
        mounting: mountingOf(item),
      });
    }
    return map;
  }, [items]);
  const filteredItems = useMemo(() => {
    const kept = items.filter(
      (item) =>
        matchesReadiness(item, readiness) && (mountFilter === 'all' || groupOf.get(item.id)?.mounting === mountFilter),
    );
    if (sort === 'name') return kept;
    return [...kept].sort((a, b) => {
      const ga = groupOf.get(a.id)!;
      const gb = groupOf.get(b.id)!;
      return (
        ga.rank - gb.rank ||
        ga.department.localeCompare(gb.department) ||
        mountingRank(ga.mounting) - mountingRank(gb.mounting) ||
        a.name.localeCompare(b.name, undefined, { numeric: true })
      );
    });
  }, [items, readiness, sort, groupOf, mountFilter]);
  const mountCounts = useMemo(() => {
    const counts = { ground: 0, flown: 0 };
    for (const item of items) {
      const m = groupOf.get(item.id)?.mounting;
      if (m) counts[m]++;
    }
    return counts;
  }, [items, groupOf]);
  const sectionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of filteredItems) {
      const g = groupOf.get(item.id)!;
      const key = `${g.group}\u0000${g.department}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      const mkey = `${key}\u0000${g.mounting ?? ''}`;
      counts.set(mkey, (counts.get(mkey) ?? 0) + 1);
    }
    return counts;
  }, [filteredItems, groupOf]);
  const shownItems = filteredItems.slice(0, visibleCount);

  const readinessCounts = useMemo(() => {
    const counts = new Map<InventoryReadiness, number>();
    for (const filter of READINESS_FILTERS) {
      counts.set(filter.id, items.filter((item) => matchesReadiness(item, filter.id)).length);
    }
    return counts;
  }, [items]);

  useEffect(() => {
    let live = true;
    void api
      .inventoryHealth()
      .then((report) => {
        if (live) setHealth(report);
      })
      .catch(() => {
        if (live) setHealth(null);
      });
    return () => {
      live = false;
    };
  }, [inventory?.total, inventory?.path, inventory?.notice, items.length]);

  const mergeStarter = async () => {
    const reply = await api.inventoryMergeStarter();
    if (!reply.ok) {
      if (reply.reason) onError(reply.reason);
      return;
    }
    onChanged();
    onStatus(
      reply.seeded
        ? `Loaded ${reply.items ?? 0} starter gear items`
        : `Merged ${reply.toppedUp ?? 0} starter shapes into the library`,
    );
  };

  useEffect(() => {
    const wanted = shownItems.filter((i) => i.hasPhoto && !(i.id in photos)).map((i) => i.id);
    if (wanted.length === 0) return;
    let live = true;
    void Promise.all(
      wanted.slice(0, 60).map(async (id) => {
        const reply = await api.inventoryGetPhoto(id);
        return [id, reply.ok && reply.photoDataUrl ? reply.photoDataUrl : null] as const;
      }),
    ).then((pairs) => {
      if (!live) return;
      setPhotos((prev) => {
        const next = { ...prev };
        for (const [id, url] of pairs) next[id] = url;
        return next;
      });
    });
    return () => {
      live = false;
    };
  }, [shownItems, photos]);
  const sized = useMemo(() => items.filter((i) => i.width && i.height).length, [items]);
  const editorItem = editorId ? items.find((i) => i.id === editorId) ?? null : null;
  const detailItem = detailId ? items.find((i) => i.id === detailId) ?? null : null;
  const departmentNames = useMemo(
    () => [...new Set(items.map((i) => i.department).filter((d): d is string => !!d))].sort(),
    [items],
  );

  const beginSizeEdit = (item: InventoryItem) => {
    setEditing(item.id);
    setWDraft(item.width ? formatLength(item.width, units) : '');
    setHDraft(item.height ? formatLength(item.height, units) : '');
  };

  const commitSize = async (item: InventoryItem) => {
    const width = parseLength(wDraft, units);
    const height = parseLength(hDraft, units);
    setEditing(null);
    if (width == null || height == null || width <= 0 || height <= 0) {
      if (wDraft.trim() || hDraft.trim()) onError(sizeHint(units));
      return;
    }
    const reply = await api.inventoryUpdate(item.id, { width, height });
    if (reply.ok) {
      onChanged();
      onStatus(`${item.name} is now ${sizeLabel(width, height, units)}`);
    } else if (reply.reason) onError(reply.reason);
  };

  const rename = async (item: InventoryItem) => {
    const wanted = nameDraft.trim();
    setRenaming(null);
    if (!wanted || wanted === item.name) return;
    const reply = await api.inventoryUpdate(item.id, { name: wanted });
    if (reply.ok) {
      onChanged();
      onStatus(`Renamed to ${wanted}`);
    } else if (reply.reason) onError(reply.reason);
  };

  /** Copies an item so variations of the same thing can live side by side. */
  const duplicate = async (item: InventoryItem) => {
    const reply = await api.inventoryDuplicate(item.id);
    if (reply.ok) {
      onChanged();
      onStatus(`Copied ${item.name}: rename the copy to tell them apart`);
      if (reply.id) setDetailId(reply.id);
    } else if (reply.reason) onError(reply.reason);
  };

  /** Copies an item as its floor or flown twin, and opens the copy. */
  const otherMounting = async (item: InventoryItem, current: Mounting) => {
    const base = item.name.replace(/\s+(flown|ground\s*stack(ed)?|ground\s*supported)$/i, '');
    const speakerArray = /\bkiva\b|\bkara\b|\bk[123]\b|\bvtx\b|\bleopard\b|line\s*array/i.test(base);
    const name =
      current === 'flown' ? `${base} ${speakerArray ? 'Ground Stack' : 'Ground Supported'}` : `${base} Flown`;
    const existing = items.find((row) => row.name.trim().toLowerCase() === name.toLowerCase());
    if (existing) {
      setDetailId(existing.id);
      return;
    }
    const reply = await api.inventoryDuplicate(item.id, name);
    if (reply.ok) {
      onChanged();
      onStatus(`Added ${name}`);
      if (reply.id) setDetailId(reply.id);
    } else if (reply.reason) onError(reply.reason);
  };

  const remove = async (item: InventoryItem) => {
    try {
      const approved = await api.confirm({
        title: 'Remove inventory item',
        message: `Remove “${item.name}” from the company inventory?`,
        detail: 'Plans that already use this item are not changed. You can undo this until your next inventory edit.',
        confirmLabel: 'Remove Item',
        danger: true,
      });
      if (approved !== true) return;
      const reply = await api.inventoryRemove(item.id);
      if (reply.ok) {
        if (detailId === item.id) setDetailId(null);
        onChanged();
        if (reply.undoAvailable) onRemoved(item.name);
      } else if (reply.reason) onError(reply.reason);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  /**
   * Pulls drawn symbols out of existing plans.
   *
   * Items that arrive from a gear list have a name and a size but no shape, so
   * they place as plain boxes. The plans hold the outlines someone actually
   * drew — this is what makes a projector place as a projector.
   */
  const harvest = async () => {
    if (harvestProgress) return;
    setHarvestProgress({ scanned: 0, processed: 0, total: 0, added: 0, failed: 0 });
    try {
      const reply = await api.inventoryHarvest();
      if (!reply) return;
      if (!reply.ok) {
        if (reply.reason) onError(reply.reason);
        return;
      }
      onChanged();
      if (reply.cancelled) {
        onStatus(
          `Scan canceled after ${reply.processed ?? reply.scanned} of ${reply.plans} plans: kept ${reply.added} new symbols`,
        );
      } else {
        onStatus(
          `Read ${reply.scanned.toLocaleString()} plans: ${reply.added} new symbols, ${reply.updated} items now have real geometry`,
        );
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setHarvestProgress(null);
    }
  };

  const cancelHarvest = async () => {
    if (!harvestProgress || harvestProgress.cancelled) return;
    const reply = await api.cancelInventoryHarvest();
    if (reply.ok) {
      setHarvestProgress((progress) => (progress ? { ...progress, cancelled: true } : progress));
    } else if (reply.reason) {
      onError(reply.reason);
    }
  };

  /**
   * Gives every unshaped item the closest drawn symbol.
   *
   * Matching several hundred gear-list descriptions to shapes by hand is not
   * realistic, so each is classified by what it is — projector, speaker,
   * truss — and matched to a symbol harvested from real plans.
   */
  const mapShapes = async () => {
    const reply = await api.inventoryMapSymbols();
    if (!reply.ok) {
      if (reply.reason) onError(reply.reason);
      return;
    }
    onChanged();
    onStatus(
      `Matched ${reply.mapped} items to a shape · ${reply.alreadyHad} already had one · ` +
        `${reply.notDrawn} are cable or hardware that is never drawn`,
    );
  };

  const add = async () => {
    const name = newName.trim();
    setAdding(false);
    setNewName('');
    if (!name) return;
    const reply = await api.inventoryAdd(name, department ?? undefined);
    if (reply.ok) {
      onChanged();
      onStatus(`Added ${name}`);
    } else if (reply.reason) onError(reply.reason);
  };

  const harvestProcessed = harvestProgress
    ? (harvestProgress.processed ?? harvestProgress.scanned + (harvestProgress.failed ?? 0))
    : 0;
  const harvestStatus = harvestProgress ? (
    <div className="harvest-progress" role="status" aria-live="polite">
      <div className="harvest-progress-copy">
        <strong>{harvestProgress.cancelled ? 'Cancelling symbol scan…' : 'Importing symbols from plans…'}</strong>
        <span>
          {harvestProgress.total > 0
            ? `${harvestProcessed.toLocaleString()} of ${harvestProgress.total.toLocaleString()} processed · ` +
              `${harvestProgress.scanned.toLocaleString()} read · ${harvestProgress.added.toLocaleString()} symbols added`
            : 'Preparing the selected folder…'}
        </span>
      </div>
      <progress
        aria-label="Plan symbol import progress"
        value={harvestProcessed}
        max={Math.max(harvestProgress.total, 1)}
      />
      <button
        className="btn-outline"
        onClick={() => void cancelHarvest()}
        disabled={harvestProgress.cancelled || harvestProgress.total === 0}
      >
        {harvestProgress.cancelled ? 'Cancelling…' : 'Cancel'}
      </button>
    </div>
  ) : null;

  const upload = async () => {
    const reply = await api.inventoryImport();
    if (!reply) return;
    if (!reply.ok) {
      if (reply.reason) onError(reply.reason);
      return;
    }
    onChanged();
    setShowAddGear(false);
    const from =
      reply.inventoryName != null
        ? ` from ${reply.inventoryName}`
        : reply.inventoryNames && reply.inventoryNames.length > 1
          ? ` from ${reply.inventoryNames.length} inventories`
          : '';
    onStatus(
      `Added ${reply.added} new, updated ${reply.updated} from ${reply.files} file${reply.files === 1 ? '' : 's'}${from}`,
    );
  };

  const importPack = async () => {
    const reply = await api.inventoryImportPack();
    if (reply.cancelled) return;
    if (reply.ok) {
      onChanged();
      setShowAddGear(false);
      onStatus(`Imported pack: ${reply.added} new, ${reply.updated} updated`);
    } else if (reply.reason) onError(reply.reason);
  };

  const addGearPanel = (onClose?: () => void) => (
    <AddGearPanel
      busy={!!harvestProgress}
      onUpload={() => void upload()}
      onHarvest={() => {
        setShowAddGear(false);
        void harvest();
      }}
      onImportPack={() => void importPack()}
      onAddItem={() => {
        setShowAddGear(false);
        setAdding(true);
      }}
      onClose={onClose}
    />
  );

  if (!inventory || inventory.total === 0) {
    return (
      <div className="placeholder">
        {harvestStatus}
        <h1>Your gear inventory is empty</h1>
        <div className="placeholder-actions">
          <button className="btn-primary" onClick={() => void mergeStarter()}>
            <IconPlus size={14} />
            Restore starter gear
          </button>
        </div>
        {addGearPanel()}
        {adding && (
          <div className="field" style={{ width: 300, marginTop: 8 }}>
            <input
              autoFocus
              value={newName}
              placeholder="Item name"
              onChange={(e) => setNewName(e.target.value)}
              onBlur={add}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setAdding(false);
              }}
            />
          </div>
        )}
      </div>
    );
  }

  if (detailItem) {
    const g = groupOf.get(detailItem.id);
    const dark = document.documentElement.dataset.theme === 'dark';
    return (
      <div className="gear item-detail-wrap">
        <InventoryItemEditor
          key={detailItem.id}
          layout="page"
          item={detailItem}
          subtitle={[
            g?.group,
            detailItem.department !== g?.group ? detailItem.department : undefined,
            detailItem.category?.replace(/-/g, ' '),
            g?.mounting ? MOUNTING_LABELS[g.mounting].toLowerCase() : undefined,
            `used on ${detailItem.timesSeen} job${detailItem.timesSeen === 1 ? '' : 's'}`,
          ]
            .filter(Boolean)
            .join(' · ')}
          departments={departmentNames}
          catalogNames={items.map((row) => row.name)}
          units={units}
          onClose={() => setDetailId(null)}
          onSaved={onChanged}
          onError={onError}
          onStatus={onStatus}
          onDrawElevation={onDrawElevation}
          headerActions={
            <>
              <button
                type="button"
                className="btn-outline"
                disabled={!canPlace}
                title={canPlace ? 'Place on the plan' : 'Open a plan first'}
                onClick={() => onPlace(detailItem.id, detailItem.name)}
              >
                <IconFit size={13} /> Place
              </button>
              <button type="button" className="btn-outline" onClick={() => void duplicate(detailItem)}>
                <IconPlus size={13} /> Variation
              </button>
              {g?.mounting && (
                <button
                  type="button"
                  className="btn-outline"
                  title={
                    g.mounting === 'flown'
                      ? 'Add a copy of this item that stands on the floor (stack, stand or lift), filed under Ground supported'
                      : 'Add a copy of this item that hangs from truss or motors, filed under Flown'
                  }
                  onClick={() => void otherMounting(detailItem, g.mounting!)}
                >
                  {g.mounting === 'flown' ? 'Ground-supported version' : 'Flown version'}
                </button>
              )}
              <button type="button" className="btn-outline btn-danger" onClick={() => void remove(detailItem)}>
                <IconTrash size={13} /> Remove
              </button>
            </>
          }
          aside={(draft) => (
            <ItemViews
              id={detailItem.id}
              name={draft.name}
              width={draft.width}
              depth={draft.height}
              tracedIcon={draft.tracedIcon}
              hasSymbol={Boolean(detailItem.symbolPath)}
              units={units}
              dark={dark}
            />
          )}
        />
      </div>
    );
  }

  return (
    <div className="gear">
      {inventory.notice && (
        <div className="recovery-notice" role="status">
          <IconWarning size={14} />
          <span>{inventory.notice}</span>
        </div>
      )}
      {harvestStatus}
      {health && !health.ok && health.issues.length > 0 && health.issues[0] !== inventory.notice && (
        <div className="recovery-notice" role="status">
          <IconWarning size={14} />
          <span>{health.issues[0]}</span>
          {health.missingOutline > 0 && readiness !== 'needs-shape' && (
            <button type="button" className="btn-outline" onClick={() => setReadiness('needs-shape')}>
              Show them
            </button>
          )}
        </div>
      )}
      <header className="inventory-workspace-head">
        <div className="inventory-workspace-title">
          <span className="inventory-workspace-eyebrow">Company library</span>
          <strong>Gear inventory</strong>
          <span>
            {inventory.total.toLocaleString()} items · {sized.toLocaleString()} sized
            {health ? ` · ${health.placeable.toLocaleString()} placeable` : ''}
          </span>
        </div>
        <div className="inventory-primary-actions">
          <button className="btn-primary" onClick={() => setAdding(true)}>
            <IconPlus size={13} />
            New item
          </button>
          <button
            className={showAddGear ? 'btn-outline is-active' : 'btn-outline'}
            onClick={() => setShowAddGear((open) => !open)}
            aria-expanded={showAddGear}
            title="Upload pull sheets, spreadsheets, Spotlight inventories, DXF symbol libraries or Room Viewer shapes"
          >
            <IconExport size={13} />
            Add gear…
          </button>
          <details className="inventory-more-actions">
            <summary className="btn-outline">
              <IconMore size={13} />
              More
            </summary>
            <div className="inventory-more-menu" role="menu">
              <button
                role="menuitem"
                onClick={() => void mergeStarter()}
                title="Adds back missing starter items. Nothing you have changes."
              >
                <IconPlus size={13} />
                Add missing starter gear
              </button>
              <button
                role="menuitem"
                onClick={async () => {
                  const reply = await api.inventoryImportPack();
                  if (reply.cancelled) return;
                  if (reply.ok) {
                    onChanged();
                    onStatus(`Imported pack: ${reply.added} new, ${reply.updated} updated`);
                  } else if (reply.reason) onError(reply.reason);
                }}
              >
                <IconFolder size={13} />
                Import inventory pack…
              </button>
              <button
                role="menuitem"
                onClick={async () => {
                  const reply = await api.inventoryExportPack();
                  if (reply.cancelled) return;
                  if (reply.ok) onStatus(`Exported ${reply.items ?? 0} items for other computers`);
                  else if (reply.reason) onError(reply.reason);
                }}
              >
                <IconExport size={13} />
                Export inventory pack…
              </button>
              <span className="inventory-menu-divider" />
              <button role="menuitem" onClick={harvest} disabled={!!harvestProgress}>
                <IconFit size={13} />
                Import outlines from plans…
              </button>
              <button role="menuitem" onClick={mapShapes}>
                <IconFit size={13} />
                Match missing outlines
              </button>
            </div>
          </details>
        </div>
      </header>

      {showAddGear && addGearPanel(() => setShowAddGear(false))}

      <div className="inventory-readiness" aria-label="Inventory readiness filters">
        {READINESS_FILTERS.map((filter) => (
          <button
            key={filter.id}
            type="button"
            className={readiness === filter.id ? 'active' : ''}
            aria-pressed={readiness === filter.id}
            onClick={() => setReadiness(filter.id)}
          >
            <span>{filter.label}</span>
            <small className="num">{readinessCounts.get(filter.id) ?? 0}</small>
          </button>
        ))}
        <div className="seg inventory-mount" role="group" aria-label="Filter by mounting">
          {(
            [
              ['all', 'Any mounting', 'Floor and flown gear'],
              ['ground', `${MOUNTING_LABELS.ground}`, 'On the floor: stacks, stands, tripods, fast-folds, trees, Genie lifts, towers'],
              ['flown', MOUNTING_LABELS.flown, 'Hung from truss, a bumper, motors or a clamp'],
            ] as const
          ).map(([id, label, tip]) => (
            <button
              key={id}
              type="button"
              className={mountFilter === id ? 'is-on' : ''}
              aria-pressed={mountFilter === id}
              title={tip}
              onClick={() => setMountFilter(id)}
            >
              {label}
              {id !== 'all' && <small className="num">{mountCounts[id]}</small>}
            </button>
          ))}
        </div>
        <div className="seg inventory-sort" role="group" aria-label="Sort inventory">
          <button
            type="button"
            className={sort === 'department' ? 'is-on' : ''}
            aria-pressed={sort === 'department'}
            title="Group by department, in crew order"
            onClick={() => changeSort('department')}
          >
            By department
          </button>
          <button
            type="button"
            className={sort === 'name' ? 'is-on' : ''}
            aria-pressed={sort === 'name'}
            title="One list, A to Z"
            onClick={() => changeSort('name')}
          >
            A–Z
          </button>
        </div>
        {health && (
          <span className={`inventory-health-chip${health.seatingReady ? ' is-ready' : ' is-warning'}`}>
            Seating {health.seatingReady ? 'ready' : 'needs furniture'}
          </span>
        )}
      </div>

      <div className="inventory-column-head" aria-hidden>
        <span>Item</span>
        <span>Footprint</span>
        <span>Shows</span>
        <span>Actions</span>
      </div>

      <div className="gear-scroll">
        {adding && (
          <div className="gear-row">
            <input
              className="gear-desc-input"
              autoFocus
              value={newName}
              placeholder="Item name"
              onChange={(e) => setNewName(e.target.value)}
              onBlur={add}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setAdding(false);
              }}
            />
          </div>
        )}

        {filteredItems.length === 0 ? (
          <p className="empty" style={{ padding: 24 }}>
            Nothing matches this search or readiness filter.
          </p>
        ) : (
          shownItems.map((item, index) => {
            const g = groupOf.get(item.id)!;
            const prev = index > 0 ? groupOf.get(shownItems[index - 1]!.id) : undefined;
            const newGroup = sort === 'department' && (!prev || prev.group !== g.group);
            const newDept = sort === 'department' && (newGroup || prev!.department !== g.department);
            const newMount =
              sort === 'department' && g.mounting !== null && (newDept || prev!.mounting !== g.mounting);
            return [
              newGroup && (
                <div className="inv-group-head" key={`g:${g.group}`} role="heading" aria-level={2}>
                  {g.group}
                </div>
              ),
              newDept && (
                <div className="inv-dept-head" key={`d:${g.group}:${g.department}`} role="heading" aria-level={3}>
                  <span>{g.department}</span>
                  <span className="num">{sectionCounts.get(`${g.group}\u0000${g.department}`) ?? 0}</span>
                </div>
              ),
              newMount && (
                <div className={`inv-mount-head is-${g.mounting}`} key={`m:${g.group}:${g.department}:${g.mounting}`}>
                  <span>{MOUNTING_LABELS[g.mounting!]}</span>
                  <span className="num">
                    {sectionCounts.get(`${g.group}\u0000${g.department}\u0000${g.mounting}`) ?? 0}
                  </span>
                </div>
              ),
            <div
              className="gear-row inv-row is-openable"
              key={item.id}
              title="Open details"
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('button, input, textarea, a, [role="button"]')) return;
                setDetailId(item.id);
              }}
            >
              <span className="inv-thumb" aria-hidden>
                <InventoryPreview item={item} photo={photos[item.id]} />
              </span>
              {renaming === item.id ? (
                <input
                  autoFocus
                  className="gear-desc-input"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={() => rename(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                />
              ) : (
                <span className="inv-item-copy">
                  <span
                    className="inv-name"
                    role="button"
                    tabIndex={0}
                    title="Open details"
                    onClick={() => setDetailId(item.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setDetailId(item.id);
                      if (e.key === 'F2') {
                        setRenaming(item.id);
                        setNameDraft(item.name);
                      }
                    }}
                  >
                    {item.name}
                  </span>
                  <span className="inv-item-meta">
                    {item.category && <span>{item.category.replace(/-/g, ' ')}</span>}
                    <span>{(item.view ?? 'plan').replace('front-side', 'front + side')}</span>
                    {item.department && <span>{item.department}</span>}
                    {item.quantityOwned != null && <span className="num">{item.quantityOwned} owned</span>}
                    {item.symbolPath && (
                      <span
                        className={`inv-symbol${item.mappedBy === 'auto' ? ' is-auto' : ''}`}
                        title={
                          item.mappedBy === 'auto'
                            ? `Matched automatically to "${item.symbolName}": ${item.mapReason}.`
                            : 'Places as the real drawn symbol'
                        }
                      >
                        {item.mappedBy === 'auto' ? `Looks like ${item.symbolName}` : 'Symbol ready'}
                      </span>
                    )}
                  </span>
                </span>
              )}

              {editing === item.id ? (
                <span
                  className="inv-size-edit"
                  onBlur={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                    commitSize(item);
                  }}
                >
                  <input
                    autoFocus
                    className="gear-qty-input num"
                    value={wDraft}
                    placeholder={units === 'metric' ? 'w cm/m' : "w ' / \""}
                    aria-label={`Width for ${item.name}`}
                    onChange={(e) => setWDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitSize(item);
                      if (e.key === 'Escape') setEditing(null);
                    }}
                  />
                  <span className="inv-x">×</span>
                  <input
                    className="gear-qty-input num"
                    value={hDraft}
                    placeholder={units === 'metric' ? 'h cm/m' : "h ' / \""}
                    aria-label={`Height for ${item.name}`}
                    onChange={(e) => setHDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setEditing(null);
                    }}
                  />
                </span>
              ) : (
                <button
                  className={`inv-size num${item.sizeSource === 'user' ? ' is-set' : ''}`}
                  title={
                    item.sizeSource === 'user'
                      ? 'Size you set: used when placing'
                      : item.width
                        ? 'Size guessed from the name. Click to correct it.'
                        : 'No size yet. Click to set one.'
                  }
                  onClick={() => beginSizeEdit(item)}
                >
                  {item.width ? sizeLabel(item.width, item.height, units) : 'set size'}
                </button>
              )}

              <span className="inv-seen num" title={`Used on ${item.timesSeen} job${item.timesSeen === 1 ? '' : 's'}`}>
                {item.timesSeen}
              </span>

              <span className="gear-actions">
                <button
                  className="icon-btn"
                  title="Open details: edit name, department, size, icon; see top, front, side and 3D"
                  aria-label={`Edit ${item.name}`}
                  onClick={() => setDetailId(item.id)}
                >
                  <IconEdit size={13} />
                </button>
                <button
                  className="icon-btn"
                  disabled={!canPlace}
                  title={canPlace ? 'Place on the plan' : 'Open a plan first'}
                  aria-label={`Place ${item.name} on the plan`}
                  onClick={() => onPlace(item.id, item.name)}
                >
                  <IconFit size={13} />
                </button>
                <button
                  className="icon-btn"
                  title="Make a variation of this item"
                  aria-label={`Make a variation of ${item.name}`}
                  onClick={() => duplicate(item)}
                >
                  <IconPlus size={13} />
                </button>
                <button
                  className="icon-btn btn-danger"
                  title="Remove from inventory"
                  aria-label={`Remove ${item.name} from inventory`}
                  onClick={() => remove(item)}
                >
                  <IconTrash size={13} />
                </button>
              </span>
            </div>,
            ];
          })
        )}
        {shownItems.length < filteredItems.length && (
          <div className="inventory-more">
            <button className="btn-outline" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
              Show {Math.min(PAGE_SIZE, filteredItems.length - shownItems.length)} more
              <span className="num">{shownItems.length} of {filteredItems.length}</span>
            </button>
          </div>
        )}
      </div>

      {editorItem && (
        <InventoryItemEditor
          item={editorItem}
          catalogNames={(inventory?.items ?? []).map((row) => row.name)}
          units={units}
          onClose={() => setEditorId(null)}
          onSaved={onChanged}
          onError={onError}
          onStatus={onStatus}
          onDrawElevation={onDrawElevation}
        />
      )}
    </div>
  );
}
