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

export const GEAR_GROUPS = [
  "Video",
  "Audio",
  "Lighting",
  "Rigging & truss",
  "Staging",
  "Drape",
  "Power & cable",
  "Furniture",
  "Tables",
  "Catering",
  "Décor & games",
  "Venue",
  "Other",
] as const;

export type GearGroup = (typeof GEAR_GROUPS)[number];

export interface GearGrouping {
  group: GearGroup;
  /** The item's own department, or the group itself when it has none. */
  subgroup: string;
}

const BY_CATEGORY: Partial<Record<Category, GearGroup>> = {
  projector: "Video",
  screen: "Video",
  "flat-panel": "Video",
  camera: "Video",
  "moving-light": "Lighting",
  "par-light": "Lighting",
  ellipsoidal: "Lighting",
  "light-batten": "Lighting",
  "light-tree": "Lighting",
  "lighting-console": "Lighting",
  speaker: "Audio",
  subwoofer: "Audio",
  mixer: "Audio",
  truss: "Rigging & truss",
  "truss-base": "Rigging & truss",
  riser: "Staging",
  stairs: "Staging",
  lift: "Staging",
  ladder: "Staging",
  drape: "Drape",
  "drape-upright": "Drape",
  podium: "Staging",
  chair: "Furniture",
  desk: "Furniture",
  "table-round": "Tables",
  "table-rect": "Tables",
  person: "Venue",
};

const VAGUE_DEPARTMENT =
  /^(front views?|side views?|rear views?|table elevations?|chair front view|(other )?miscellaneous|equipment|unfiled)$/;

/** Department names, lower-cased, matched as whole words in this order. */
const BY_DEPARTMENT: Array<[RegExp, GearGroup]> = [
  [
    /\b(video|projectors?|screens?|monitors?|cameras?|displays?|led wall|other a\/v|a\/v|av)\b/,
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
  [/\b(chairs?|furniture|booths?|seating|lounge)\b/, "Furniture"],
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
  // "Front Views" or "Miscellaneous" says how it is drawn or nothing at all,
  // not what it is, so those fall through to the category.
  if (lower && !VAGUE_DEPARTMENT.test(lower)) {
    for (const [pattern, group] of BY_DEPARTMENT) {
      if (pattern.test(lower)) return { group, subgroup: department };
    }
  }
  let category = item.category as Category | undefined;
  if ((!category || category === "not-drawn") && item.name)
    category = classify(item.name).category;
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
