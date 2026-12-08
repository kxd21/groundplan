/**
 * The Guide: walkthrough content and the "Ask AI" entry point.
 *
 *   npx tsx tools/guide-test.ts
 *
 * Content is data that names commands and on-screen controls, so the checks
 * that matter are that every command it runs exists, every step can tell when
 * it is done, and the built-in assistant maps plain requests onto commands
 * without running anything the plan is not ready for.
 */

import { COMMAND_IDS, type CommandId } from "../src/shell/command-ids.js";
import { COMMAND_CATALOG } from "../src/renderer/src/commands.js";
import {
  QUICK_DRAW_STEPS,
  TOOL_TOUR,
  firstOpenStep,
  type GuideContext,
} from "../src/renderer/src/guide/guide-content.js";
import {
  BUILT_IN_ASSISTANT,
  activeDrawAssistant,
  planFromPrompt,
  registerDrawAssistant,
} from "../src/renderer/src/guide/draw-assist.js";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) {
    passed++;
    console.log(`  pass  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? `: ${detail}` : ""}`);
  }
}

const ids = new Set<string>(COMMAND_IDS);
const blank: GuideContext = {
  hasDoc: false,
  editable: false,
  hasRoom: false,
  revision: 0,
  lastCommandId: null,
};
const withRoom: GuideContext = {
  hasDoc: true,
  editable: true,
  hasRoom: true,
  revision: 3,
  lastCommandId: null,
};

console.log("Guide content");
for (const step of QUICK_DRAW_STEPS) {
  if (step.action?.kind === "command")
    check(
      `step ${step.id} runs a real command`,
      ids.has(step.action.id),
      step.action.id,
    );
  check(
    `step ${step.id} can tell when it is done`,
    typeof step.done === "function",
  );
}
check(
  "step ids are unique",
  new Set(QUICK_DRAW_STEPS.map((s) => s.id)).size === QUICK_DRAW_STEPS.length,
);
for (const group of TOOL_TOUR) {
  for (const tool of group.tools) {
    if (tool.action?.kind === "command")
      check(
        `tour ${tool.id} runs a real command`,
        ids.has(tool.action.id),
        tool.action.id,
      );
  }
}
check(
  "guide.open is in the palette",
  COMMAND_CATALOG.some((c) => c.id === "guide.open"),
);
check(
  "ai.draw is in the palette",
  COMMAND_CATALOG.some((c) => c.id === "ai.draw"),
);

console.log("Step progress");
check(
  "a fresh user starts at step 1",
  firstOpenStep(QUICK_DRAW_STEPS, blank, new Set()) === 0,
);
check(
  "with a room open, the plan and outline steps are already done",
  QUICK_DRAW_STEPS[firstOpenStep(QUICK_DRAW_STEPS, withRoom, new Set())]!.id ===
    "airwalls",
);
const airwalls = QUICK_DRAW_STEPS.find((s) => s.id === "airwalls")!;
check(
  "drawing a line ticks the airwall step",
  airwalls.done!({ ...withRoom, revision: 4 }, withRoom),
);
check(
  "arriving does not tick the airwall step",
  !airwalls.done!(withRoom, withRoom),
);

console.log("Ask AI: built-in quick actions");
const first = (prompt: string): CommandId | undefined =>
  planFromPrompt(prompt)[0]?.command;
check(
  '"dimension the room"',
  first("Dimension the room") === "plan.dimension-room",
);
check(
  '"seating for 200 guests"',
  first("Seating for 200 guests in rounds") === "seating.planner",
);
check(
  '"build a stage"',
  first("Build a stage on the short wall") === "stage.build",
);
check('"add a double door"', first("Add a double door") === "insert.open");
check('"new ballroom"', first("Start a new ballroom 70 by 132") === "plan.new");
check("nonsense maps to nothing", planFromPrompt("make it pop").length === 0);

async function main(): Promise<void> {
  const ran: CommandId[] = [];
  const helpers = {
    runCommand: (id: CommandId) => ran.push(id),
    notify: () => undefined,
  };
  const early = await BUILT_IN_ASSISTANT.draw(
    { prompt: "seating for 200", context: blank, source: "guide" },
    helpers,
  );
  check(
    "seating without a room runs nothing",
    !early.ok && ran.length === 0,
    JSON.stringify(early),
  );
  check(
    "and says what is missing",
    (early.next ?? []).some((n) => n.includes("room outline")),
  );
  const ok = await BUILT_IN_ASSISTANT.draw(
    { prompt: "dimension the room", context: withRoom, source: "guide" },
    helpers,
  );
  check(
    "dimension with a room runs it",
    ok.ok && ran[0] === "plan.dimension-room",
  );
  const miss = await BUILT_IN_ASSISTANT.draw(
    { prompt: "make it pop", context: withRoom, source: "guide" },
    helpers,
  );
  check(
    "an unknown request points to the user's own AI",
    !miss.ok && /AI assistants in Settings/.test(miss.summary),
  );

  console.log("Ask AI: registration");
  check(
    "built-in is active by default",
    activeDrawAssistant() === BUILT_IN_ASSISTANT,
  );
  const off = registerDrawAssistant({
    id: "test",
    label: "Test AI",
    ai: true,
    draw: async () => ({ ok: true, summary: "drew" }),
  });
  check(
    "a registered assistant takes over",
    activeDrawAssistant().id === "test",
  );
  off();
  check(
    "unregistering restores the built-in one",
    activeDrawAssistant() === BUILT_IN_ASSISTANT,
  );

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

void main();
