import { readFileSync } from "node:fs";
import {
  GEAR_GROUPS,
  categoryRailGroups,
  departmentGroup,
  departmentRailGroups,
  gearGroup,
  isPlanDrawing,
  sortByGearGroup,
} from "../src/inventory/groups.js";
import { mountingOf } from "../src/inventory/mounting.js";

let failed = 0;
function check(name: string, ok: boolean, detail = ""): void {
  if (!ok) failed++;
  console.log(
    `${ok ? "pass" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`,
  );
}

check(
  "Room Viewer projectors join Video",
  gearGroup({ department: "Projectors" }).group === "Video",
);
check(
  "catalog Video stays Video",
  gearGroup({ department: "Video", category: "projector" }).group === "Video",
);
check(
  "subgroup keeps the source department",
  gearGroup({ department: "Projectors" }).subgroup === "Projectors",
);
check(
  "buffet lines are catering",
  gearGroup({ department: "Buffet Lines" }).group === "Catering",
);
check(
  "round tables are tables",
  gearGroup({ department: "Round Tables" }).group === "Tables",
);
check(
  "truss is rigging",
  gearGroup({ department: "Truss" }).group === "Rigging & truss",
);
check(
  "casino is décor & games",
  gearGroup({ department: "Casino" }).group === "Décor & games",
);
check("doors are venue", gearGroup({ department: "Doors" }).group === "Venue");
check(
  "no department falls back to category",
  gearGroup({ category: "moving-light" }).group === "Lighting",
);
check(
  "unknown is Other",
  gearGroup({ department: "Zzz", category: "not-drawn" }).group === "Other",
);
check(
  "elevations are not plan drawings",
  !isPlanDrawing({ view: "front" }) &&
    isPlanDrawing({}) &&
    isPlanDrawing({ view: "plan" }),
);

// Every bundled starter item lands in a known group, and few land in Other.
const starter = JSON.parse(
  readFileSync("resources/starter-inventory/inventory.json", "utf8"),
) as {
  items: Array<{
    name: string;
    department?: string;
    category?: string;
    view?: string;
  }>;
};
const counts = new Map<string, number>();
const other: string[] = [];
for (const item of starter.items) {
  const { group } = gearGroup(item);
  counts.set(group, (counts.get(group) ?? 0) + 1);
  if (group === "Other" && isPlanDrawing(item))
    other.push(`${item.name} (${item.department ?? "-"})`);
}
check(
  "every starter item has a known group",
  [...counts.keys()].every((g) =>
    (GEAR_GROUPS as readonly string[]).includes(g),
  ),
);
check(
  "few plan drawings fall in Other",
  other.length <= 20,
  `${other.length}: ${other.slice(0, 8).join(", ")}`,
);
// Crew order: the room first, then the floor, then production gear.
check(
  "groups run in crew order",
  GEAR_GROUPS.join(" > ") ===
    "Venue > Staging > Drape > Tables > Seating & furniture > Audio > Video > Lighting > Rigging & truss > Power & cable > Catering > Décor & games > Other",
);
check(
  "catalog banquet tables are tables, not furniture",
  gearGroup({ department: "Furniture", category: "table-rect" }).group === "Tables" &&
    gearGroup({ department: "Furniture", category: "table-round" }).group === "Tables",
);
check(
  "catalog chairs stay with seating",
  gearGroup({ department: "Furniture", category: "chair" }).group === "Seating & furniture",
);
check(
  "pipe and drape in Other A/V joins Drape",
  gearGroup({ name: "Pipe and Drape", department: "Other A/V", category: "drape" }).group === "Drape",
);
check(
  "a lectern in Other A/V is staging",
  gearGroup({ name: "Podium/Lectern", department: "Other A/V", category: "podium" }).group === "Staging",
);
check(
  "other A/V carts stay in Video",
  gearGroup({ name: "Cart - 30\"", department: "Other A/V", category: "table-rect" }).group === "Video",
);
check("doors with no department are venue", gearGroup({ category: "door" }).group === "Venue");
for (const [name, group] of [
  ["Airwall 12' run (16' tall)", "Venue"],
  ["Airwall Pass Door Panel", "Venue"],
  ["Yamaha Rio1608-D2 Stage Box", "Audio"],
  ["L-Acoustics Kiva II", "Audio"],
  ["Modern Acrylic Podium", "Staging"],
  ["Tech Drape Upright 3'-5'", "Drape"],
] as const) {
  const item = starter.items.find((i) => i.name === name);
  check(`new gear: ${name} is ${group}`, !!item && gearGroup(item).group === group, item ? gearGroup(item).group : "missing");
}

const rail = categoryRailGroups(
  [
    { id: "not-drawn", count: 400 },
    { id: "table-rect", count: 176 },
    { id: "projector", count: 11 },
    { id: "screen", count: 100 },
    { id: "door", count: 17 },
    { id: "truss", count: 60 },
  ],
  (id) => id,
);
check(
  "category rail follows crew order with Not drawn last",
  rail.map((g) => g.label).join(",") === "Venue,Tables,Video,Rigging & truss,Not drawn",
  rail.map((g) => g.label).join(","),
);
check(
  "categories keep a fixed order inside a group, not by count",
  rail.find((g) => g.label === "Video")!.categories.map((c) => c.id).join(",") === "screen,projector",
);
const depts = departmentRailGroups([
  { name: "Fastfold 10x10 (FV)", department: "Front Views", category: "screen" },
  { name: "Fastfold 10x14 (FV)", department: "Front Views", category: "screen" },
  { name: "Bar (FV-RV)", department: "Front Views", category: "not-drawn" },
  { name: "Round 60", department: "Round Tables", category: "table-round" },
  { name: "Door", department: "Doors", category: "door" },
  { name: "Banquet 6", department: "Furniture", category: "table-rect" },
  { name: "Banquet 8", department: "Furniture", category: "table-rect" },
  { name: "Chiavari", department: "Furniture", category: "chair" },
  { name: "Speaker", department: "Shop Misc", category: "speaker" },
]);
check(
  "departments sit under the group their name says; vague names by their items; view names under Other",
  depts.map((g) => `${g.group}:${g.departments.map((d) => d.name).join("+")}`).join(" ") ===
    "Venue:Doors Tables:Round Tables Seating & furniture:Furniture Audio:Shop Misc Other:Front Views",
  depts.map((g) => `${g.group}:${g.departments.map((d) => d.name).join("+")}`).join(" "),
);
check(
  "gear-list departments sort by crew order, keeping their own order within a group",
  sortByGearGroup(["LIGHTING", "Video", "AUDIO", "Labor", "Projection", "Staging"], departmentGroup).join(",") ===
    "Staging,AUDIO,Video,Projection,LIGHTING,Labor",
);

// Ground supported vs flown (Prince: a floor Kiva and a flown Kiva are separate sections).
for (const [name, category, want] of [
  ["L-Acoustics Kiva II", "speaker", "flown"],
  ["L-Acoustics Kiva II Ground Stack", "speaker", "ground"],
  ["Meyer Sound LEOPARD Ground Stack", "speaker", "ground"],
  ["RCF EVOX 12 Array System", "speaker", "ground"],
  ["QSC K8.2 Flown", "speaker", "flown"],
  ["EAW KF850 on Genie Lift", "speaker", "ground"],
  ["Genie Lift", "lift", "ground"],
  ['20.5" Box Truss Tower with 36" Base', "truss-base", "ground"],
  ['12" Box Truss 10 ft', "truss", "flown"],
  ["Fastfold 16:9 10'6\" x 18'8\"", "screen", "ground"],
  ["Tripod 6'x6'", "not-drawn", "ground"],
  ["Flown Screen 12x21", "screen", "flown"],
  ['55" Display on Floor Stand', "flat-panel", "ground"],
  ['Plasma - 50" Wall Mount', "flat-panel", "flown"],
  ["Chauvet Freedom Flex H4 IP", "par-light", "ground"],
  ["Chauvet Maverick MK3 Spot", "moving-light", null],
  ["Chauvet Maverick MK3 Spot on Truss", "moving-light", "flown"],
  ["Source Four on Floor Stand", "ellipsoidal", "ground"],
  ["Light Tree", "light-tree", "ground"],
  ["Pipe and Drape", "drape", "ground"],
  ["Kabuki Drop", "drape", "flown"],
  ["Barco UDX-4K32", "projector", null],
  ["Barco UDX-4K32 Flown", "projector", "flown"],
  ["Chiavari Chair", "chair", null],
  ["CM Lodestar 1 Ton Chain Motor", "not-drawn", "flown"],
] as const) {
  check(`mounting: ${name} is ${want ?? "unsaid"}`, mountingOf({ name, category }) === want, String(mountingOf({ name, category })));
}
for (const name of ["L-Acoustics Kiva II Ground Stack", "L-Acoustics K2 Ground Stack", "Meyer Sound LEOPARD Ground Stack"]) {
  check(`starter has ${name}`, starter.items.some((i) => i.name === name));
}

console.log([...counts.entries()].map(([g, n]) => `${g} ${n}`).join(" · "));

console.log(failed ? `${failed} failed` : "no failures");
process.exit(failed ? 1 : 0);
