/**
 * Top-level gear groups for palettes and pickers.
 *
 * An item's `department` comes from wherever it was imported from, so the
 * values don't line up. Room Viewer's libraries bring their rvtss.mdb
 * categories ("Projectors", "Buffet Lines", "Front Views"), the catalog and
 * modern gear bring coarse departments ("Video", "Lighting"), and a gear list
 * brings whatever the shop typed. Grouping on department as-is puts projectors
 * in two places and a buffet line next to a truss.
 *
 * `gearGroup` maps all of them onto one fixed set of groups. The original
 * department is kept as the subgroup, so nothing the source said is lost.
 */

import { classify, type Category } from "./classify.js";

/**
 * In the order a crew builds a room: the venue itself, then the stage, drape,
 * tables and seating that set the floor, then the audio, video and lighting
 * that go on and above it, the truss it hangs from and the power that feeds
 * it. Catering and décor come after the production gear; Other is always last.
 */
export const GEAR_GROUPS = [
  "Venue",
  "Staging",
  "Drape",
  "Tables",
  "Seating & furniture",
  "Audio",
  "Video",
  "Lighting",
  "Rigging & truss",
  "Power & cable",
  "Catering",
  "Décor & games",
  "Other",
] as const;

export type GearGroup = (typeof GEAR_GROUPS)[number];

export interface GearGrouping {
  group: GearGroup;
  /** The item's own department, or the group itself when it has none. */
  subgroup: string;
}

/**
 * Which group each drawing category belongs to, listed in the order the
 * categories are shown inside their group.
 */
export const CATEGORY_GROUP: Partial<Record<Category, GearGroup>> = {
  door: "Venue",
  person: "Venue",
  riser: "Staging",
  stairs: "Staging",
  podium: "Staging",
  ladder: "Staging",
  lift: "Staging",
  drape: "Drape",
  "drape-upright": "Drape",
  "table-round": "Tables",
  "table-rect": "Tables",
  chair: "Seating & furniture",
  desk: "Seating & furniture",
  speaker: "Audio",
  subwoofer: "Audio",
  mixer: "Audio",
  screen: "Video",
  projector: "Video",
  "flat-panel": "Video",
  camera: "Video",
  "moving-light": "Lighting",
  ellipsoidal: "Lighting",
  "par-light": "Lighting",
  "light-batten": "Lighting",
  "light-tree": "Lighting",
  "lighting-console": "Lighting",
  truss: "Rigging & truss",
  "truss-base": "Rigging & truss",
};

const BY_CATEGORY = CATEGORY_GROUP;

/**
 * Catch-all departments whose items a definite drawing category places
 * better. A catalog "Furniture" department holds banquet tables as well as
 * chairs, and Room Viewer's "Other A/V" holds pipe and drape, a lectern and a
 * technician; those belong with the tables, drape, staging and crew.
 */
const CATCH_ALL_OVERRIDES: Array<[RegExp, Partial<Record<Category, GearGroup>>]> = [
  [/^furniture$/, { "table-round": "Tables", "table-rect": "Tables" }],
  [
    /^other a\/v$/,
    { drape: "Drape", "drape-upright": "Drape", podium: "Staging", person: "Venue" },
  ],
];

const VAGUE_DEPARTMENT =
  /^(front views?|side views?|rear views?|table elevations?|chair front view|(other )?miscellaneous|equipment|unfiled)$/;

/** Department names, lower-cased, matched as whole words in this order. */
const BY_DEPARTMENT: Array<[RegExp, GearGroup]> = [
  [
    /\b(video|projection|projectors?|screens?|monitors?|cameras?|displays?|led wall|other a\/v|a\/v|av)\b/,
    "Video",
  ],
  [
    /\b(audio|sound|speakers?|microphones?|mics?|mixers?|instruments?)\b/,
    "Audio",
  ],
  [/\b(lighting|lights?|fixtures?)\b/, "Lighting"],
  [/\b(rigging|truss|scaffolding|motors?)\b/, "Rigging & truss"],
  [/\b(staging|stages?|risers?|dance floors?|scenic)\b/, "Staging"],
  [/\b(drape|pipe and drape|soft goods)\b/, "Drape"],
  [/\b(power|cables?|outlets?|electrics?|distro)\b/, "Power & cable"],
  [
    /\b(round tables|rectangular tables|square tables|other tables|serpentines|tables?)\b/,
    "Tables",
  ],
  [/\b(chairs?|furniture|booths?|seating|lounge)\b/, "Seating & furniture"],
  [
    /\b(catering|buffet lines?|servingware|utensils|dishware|glassware|bottles|cookware|bars?|bar miscellaneous|bar utensils|family style|food)\b/,
    "Catering",
  ],
  [/\b(games?|casino|plants?|decor|décor|florals?)\b/, "Décor & games"],
  [
    /\b(doors?|windows?|obstructions?|columns?|other room features|venue|crew|signs?)\b/,
    "Venue",
  ],
  [/\b(production|production office|office|cases?)\b/, "Other"],
];

/**
 * Which top-level group an item belongs in.
 *
 * The department wins when it says something definite, because it is what
 * the source called the item; the drawing category decides otherwise.
 */
export function gearGroup(item: {
  name?: string;
  department?: string | null;
  category?: Category | string | null;
}): GearGrouping {
  const department = item.department?.trim() ?? "";
  const lower = department.toLowerCase();
  let category = item.category as Category | undefined;
  if ((!category || category === "not-drawn") && item.name)
    category = classify(item.name).category;
  for (const [pattern, overrides] of CATCH_ALL_OVERRIDES) {
    const group = category && pattern.test(lower) ? overrides[category] : undefined;
    if (group) return { group, subgroup: department };
  }
  // "Front Views" or "Miscellaneous" says how it is drawn or nothing at all,
  // not what it is, so those fall through to the category.
  if (lower && !VAGUE_DEPARTMENT.test(lower)) {
    for (const [pattern, group] of BY_DEPARTMENT) {
      if (pattern.test(lower)) return { group, subgroup: department };
    }
  }
  const fromCategory = category ? BY_CATEGORY[category] : undefined;
  const group = fromCategory ?? "Other";
  return { group, subgroup: department || group };
}

/**
 * Whether an item belongs in a plan palette.
 *
 * Room Viewer draws many objects from the front, side and rear as well
 * ("Front Views", "Table Elevations"); those are for elevations, not plans.
 * Items with no view recorded are treated as plan drawings.
 */
export function isPlanDrawing(item: {
  name?: string;
  view?: string | null;
}): boolean {
  if (item.view) return item.view === "plan";
  return item.name ? classify(item.name).view === "plan" : true;
}

/** Position of a group in GEAR_GROUPS, for sorting. */
export function gearGroupRank(group: GearGroup): number {
  return GEAR_GROUPS.indexOf(group);
}

/**
 * Orders things the way GEAR_GROUPS does, keeping their own order within a
 * group. Used for gear-list departments, whose order inside a group is the
 * order the shop wrote them in.
 */
export function sortByGearGroup<T>(things: readonly T[], groupOf: (thing: T) => GearGroup): T[] {
  return things
    .map((thing, index) => ({ thing, index, rank: gearGroupRank(groupOf(thing)) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ thing }) => thing);
}

/** The group a gear-list or inventory department belongs to, from its name alone. */
export function departmentGroup(name: string): GearGroup {
  return gearGroup({ department: name }).group;
}

/** Rail heading for items that never appear on a plan (cable, cases, spares). */
export const NOT_DRAWN_GROUP = "Not drawn";

/**
 * Category counts for the Inventory rail, under the same groups and in the
 * same order as the plan's gear list. Inside a group, categories keep the
 * order CATEGORY_GROUP lists them in (screens before projectors, speakers
 * before mixers), not the count, so a category stays put as gear is added.
 */
export function categoryRailGroups(
  counts: ReadonlyArray<{ id: Category; count: number }>,
  labelOf: (id: Category) => string,
): Array<{ layer: string; label: string; categories: Array<{ id: string; label: string; count: number }> }> {
  const order = Object.keys(CATEGORY_GROUP) as Category[];
  const rank = (id: Category) => {
    const at = order.indexOf(id);
    return at < 0 ? order.length : at;
  };
  const byGroup = new Map<string, Array<{ id: Category; count: number }>>();
  for (const entry of counts) {
    const group = entry.id === "not-drawn" ? NOT_DRAWN_GROUP : (CATEGORY_GROUP[entry.id] ?? "Other");
    const list = byGroup.get(group) ?? [];
    list.push(entry);
    byGroup.set(group, list);
  }
  return [...GEAR_GROUPS, NOT_DRAWN_GROUP]
    .filter((group) => byGroup.has(group))
    .map((group) => ({
      layer: group,
      label: group,
      categories: byGroup
        .get(group)!
        .sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id))
        .map((c) => ({ id: c.id, label: labelOf(c.id), count: c.count })),
    }));
}

/**
 * Inventory departments under gear groups, in crew order, by what the
 * department's name says ("Round Tables" is Tables, "Furniture" is Seating &
 * furniture). A name that says nothing about the gear, such as a shop's own
 * "Misc A", joins the group most of its items land in. Names that only say
 * how things are drawn ("Front Views", "Table Elevations") go under Other.
 * Inside a group, departments are alphabetical.
 */
export function departmentRailGroups(
  items: ReadonlyArray<{ name: string; department?: string | null; category?: string | null }>,
): Array<{ group: GearGroup; departments: Array<{ name: string; count: number }> }> {
  const votes = new Map<string, Map<GearGroup, number>>();
  const counts = new Map<string, number>();
  for (const item of items) {
    const name = item.department ?? "Unfiled";
    counts.set(name, (counts.get(name) ?? 0) + 1);
    const { group } = gearGroup(item);
    const tally = votes.get(name) ?? new Map<GearGroup, number>();
    tally.set(group, (tally.get(group) ?? 0) + 1);
    votes.set(name, tally);
  }
  const byGroup = new Map<GearGroup, Array<{ name: string; count: number }>>();
  for (const [name, tally] of votes) {
    const lower = name.trim().toLowerCase();
    const named = VAGUE_DEPARTMENT.test(lower) ? "Other" : departmentGroup(name);
    const group =
      named !== "Other" || VAGUE_DEPARTMENT.test(lower)
        ? named
        : [...tally.entries()].sort(
            (a, b) => b[1] - a[1] || gearGroupRank(a[0]) - gearGroupRank(b[0]),
          )[0]![0];
    const list = byGroup.get(group) ?? [];
    list.push({ name, count: counts.get(name)! });
    byGroup.set(group, list);
  }
  return GEAR_GROUPS.filter((group) => byGroup.has(group)).map((group) => ({
    group,
    departments: byGroup.get(group)!.sort((a, b) => a.name.localeCompare(b.name)),
  }));
}
