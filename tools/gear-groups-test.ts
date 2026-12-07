import { readFileSync } from "node:fs";
import {
  GEAR_GROUPS,
  gearGroup,
  isPlanDrawing,
} from "../src/inventory/groups.js";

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
console.log([...counts.entries()].map(([g, n]) => `${g} ${n}`).join(" · "));

console.log(failed ? `${failed} failed` : "no failures");
process.exit(failed ? 1 : 0);
