/**
 * What changed in each VenueDraft release, newest first.
 *
 * Read by Help → What's New, by the one-time banner after an update, and by
 * tools/app-release.ts, which copies the entry for the version being published
 * into the signed update manifest so the update prompt can say what is coming.
 *
 * Add the next release's entry at the top as work lands. An entry whose version
 * is newer than the running app is not shown in the app, so it is safe to
 * write ahead; rename it if the release ends up with a different number.
 */

export type ChangeKind = 'new' | 'improved' | 'fixed';

export interface ChangeEntry {
  kind: ChangeKind;
  text: string;
}

export interface ReleaseEntry {
  version: string;
  /** yyyy-mm-dd */
  date: string;
  /** One line, shown as the release's heading and in the after-update banner. */
  title: string;
  changes: ChangeEntry[];
}

export const CHANGELOG: ReleaseEntry[] = [
  {
    version: '1.4.6',
    date: '2026-12-11',
    title: 'Floors, stairs and elevators, 3D the right way round, jump to items',
    changes: [
      { kind: 'new', text: 'Floors: add a balcony, mezzanine or second storey, link floors with stairs and elevators, and walk through them in 3D.' },
      { kind: 'new', text: 'Front and side views show each floor and the height between them.' },
      { kind: 'new', text: 'New plan: trace over a floor plan image or PDF, and set its scale by clicking a wall you know.' },
      { kind: 'improved', text: 'Click an item in Layers to glide to it in the plan, Front, Side and 3D.' },
      { kind: 'fixed', text: 'The 3D view was a mirror image of the plan. Saved 3D views turn the right way round on open.' },
      { kind: 'fixed', text: 'In 3D Edit from the top, pressing an item to move it could lift it instead.' },
      { kind: 'fixed', text: 'Selected items were hard to see in Front, Side and 3D in light mode.' },
      { kind: 'fixed', text: 'Save as layout did nothing. It now asks for a name in the panel.' },
    ],
  },
  {
    version: '1.4.5',
    date: '2026-12-10',
    title: 'Real lighting trees, Loupedeck key icons, seat view always reachable',
    changes: [
      { kind: 'new', text: 'Lighting trees look like real ones: crank-up stand by default, or a truss or Schedule 40 pipe tree when the name says so. Lights hang under the crossbar.' },
      { kind: 'new', text: "Set a tree's height in its name, such as Light Tree 16'." },
      { kind: 'new', text: 'Loupedeck: an icon on every key and knob, and a Loupedeck Live preview in Settings. Knob 6 zooms and fits.' },
      { kind: 'improved', text: 'Hung lekos look like Source Fours, and lights dragged onto a tree spread along the bar.' },
      { kind: 'improved', text: 'Shorter Loupedeck setup steps.' },
      { kind: 'fixed', text: 'In seat view, the Array bar no longer covers Face stage and Done on small windows.' },
    ],
  },
  {
    version: '1.4.4',
    date: '2026-12-10',
    title: 'Seat view, aim lights and run cable in 3D, easier Settings, gear in crew order',
    changes: [
      { kind: 'new', text: 'Aim lights in 3D: drag the aim ring onto the stage and a beam shows where it points. Aims are saved with the plan.' },
      { kind: 'new', text: 'Cable runs in 3D: Power run and Signal run lie on the floor, climb truss and plug into gear, with the length and the stock cable to pull.' },
      { kind: 'new', text: 'Line up and space out the selection in 3D.' },
      { kind: 'new', text: 'Seat view: sit in any chair in 3D, look around, and see distances to the stage and screens. Rate seats and find the worst one.' },
      { kind: 'new', text: 'Each gear item has a details page with Top, Front, Side and 3D views.' },
      { kind: 'improved', text: 'Easier to start: a first-run Home that shows where to begin, one Help button, and plain words and numbers throughout.' },
      { kind: 'improved', text: 'Settings has smaller sections and a search that jumps to the setting.' },
      { kind: 'improved', text: 'Gear categories run in the order a crew builds a room, from Venue and Staging to Catering and Décor. Inventory can sort by department.' },
      { kind: 'improved', text: 'One set of text and button sizes across the window.' },
      { kind: 'improved', text: 'Clearer wording: empty lists say what to do next, and notes are shorter.' },
      { kind: 'fixed', text: 'The title bar logo was cropped.' },
      { kind: 'new', text: 'Moving gear in 3D warns when it blocks seats from seeing the stage or screens.' },
      { kind: 'improved', text: 'The small logo is bigger and clearer.' },
      { kind: 'fixed', text: 'The 3D view no longer goes blank on slow graphics, and it recovers after a graphics reset.' },
      { kind: 'fixed', text: 'VenueDraft 1.4.3 showed a JavaScript error and would not open.' },
    ],
  },
  {
    version: '1.4.3',
    date: '2026-12-10',
    title: 'Edit in 3D, show health, and AI assistants that can do more',
    changes: [
      { kind: 'new', text: 'Edit in 3D: move, turn and lift items, drag lights onto truss to hang them, Option-drag to copy, and type exact distances.' },
      { kind: 'new', text: 'Show health: a score in the status bar with a "Needs a look" list (loose drape, chairs facing away, items drawn twice). Click a row to jump to it.' },
      { kind: 'new', text: 'Plan warnings: overloaded supports and gear that runs into other gear are outlined in red on the plan, in Front/Side and in 3D.' },
      { kind: 'new', text: 'AI assistants can check clashes and weights, export the pull sheet, hang plot and report, use layout kits, import a gear list from a pull sheet PDF and work with plan folders. Gemini, Grok, Copilot and LM Studio can connect.' },
      { kind: 'improved', text: 'A cleaner look everywhere: black main buttons, bordered inputs, underline tabs and US spelling.' },
      { kind: 'improved', text: 'Interface size follows your display, with a setting to make it bigger or smaller.' },
      { kind: 'improved', text: 'Old shows: drape panels with gaps join into one line, drape runs up to the screens, and matching screens get the same size and direction.' },
      { kind: 'improved', text: 'A drape section placed near the end of a run snaps onto it.' },
      { kind: 'fixed', text: 'The inspector tab highlight showed the wrong tab.' },
    ],
  },
  {
    version: '1.4.2',
    date: '2026-12-10',
    title: 'Old shows look right in 3D: lifts, truss, drape, lights and speakers',
    changes: [
      { kind: 'new', text: 'Genie lifts are crank-up towers: truss rides on them, and line arrays hang from a speaker arm at the top. Scissor lifts keep their own model.' },
      { kind: 'new', text: 'Lights drawn over truss hang under it, lights on a light tree sit on its bar, and all of them aim at the stage.' },
      { kind: 'new', text: 'Fix this show… removes items drawn twice and saves the plan as a copy. The original is never overwritten.' },
      { kind: 'improved', text: 'Drape: "P&D" sections, overlapping sections and sections split by a screen join into one line, 12″ over the screen with a valance and skirt, at most 16 ft.' },
      { kind: 'improved', text: 'Tech drape (3–5 ft) is its own item and never joins regular drape. Drape sections are 10 ft wide.' },
      { kind: 'improved', text: 'Speakers drawn on a sub stand on it, subs stack, big boxes like the KF850 sit on the floor, and EAW SB and Meyer 650 draw as subs.' },
      { kind: 'improved', text: '4′ × 4′ and 3′ × 3′ draw as stage decks. Cyberlight, Follow Spot, Borderlight, DLP and Sanyo projectors, mics and tripod screens get proper models.' },
      { kind: 'improved', text: 'Panning in 3D keeps what you grabbed under the pointer at any zoom.' },
      { kind: 'improved', text: 'Stream Deck restarts after an update to load the new plugin, and Loupedeck profiles refresh. Settings → Deck profiles can download every profile.' },
      { kind: 'fixed', text: 'Light trees were drawn as plants, side-view symbols were drawn as gear, and chairs turned toward carts and cocktail rounds.' },
    ],
  },
  {
    version: '1.4.1',
    date: '2026-12-10',
    title: 'Dockable panels, airwalls and doors, smarter decks, clearer updates',
    changes: [
      { kind: 'new', text: 'Properties, Layers and Room panels dock to any side of the window; Layers sits under Properties.' },
      { kind: 'new', text: 'Airwalls and overhead roll-up and sectional doors.' },
      {
        kind: 'new',
        text: 'Stream Deck and Loupedeck pages follow what you are doing: the selected item, a wall, the view, or typed numbers.',
      },
      {
        kind: 'new',
        text: 'Gear drawn from set photos: wooden floor monitor stands, column PA, line arrays and a clear podium, with depth in Front and Side views.',
      },
      { kind: 'improved', text: '3D opens old Room Viewer plans, works with trackpad gestures, pans faster and shows more gear.' },
      { kind: 'improved', text: 'Every dropdown, button group and file list has a cleaner, consistent look.' },
      { kind: 'improved', text: 'A new update prompt shows the version, its release date and what changed in it.' },
      {
        kind: 'new',
        text: 'Install now, restart later: the update downloads and checks itself now and goes in the next time you quit.',
      },
      {
        kind: 'improved',
        text: 'Before an update restarts VenueDraft, open plans are saved for you. Anything left unsaved is kept and offered when the app reopens.',
      },
      { kind: 'new', text: "Help → What's New lists every release, with New, Improved and Fixed filters." },
      { kind: 'new', text: 'After an update, a short banner says what is new, once.' },
      { kind: 'fixed', text: 'Updating no longer skips the save question for a plan open in a second window.' },
      { kind: 'fixed', text: 'On Windows, Update Now reopens VenueDraft once the installer finishes.' },
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-09',
    title: 'VenueDraft, a 3D view and real gear symbols',
    changes: [
      {
        kind: 'new',
        text: 'Groundplan is now VenueDraft. New plans save as VD.<name>; Room Viewer .rv4 files still open and save as before.',
      },
      { kind: 'new', text: 'A 3D view with real gear models. Joined drape runs stay straight with screens cut in.' },
      { kind: 'improved', text: 'Front and Side views draw as CAD sections, with line-art gear profiles.' },
      { kind: 'improved', text: 'Inventory items that still had no shape now draw one.' },
      { kind: 'improved', text: 'Loupedeck: the profile saves to Downloads with step-by-step import help.' },
    ],
  },
  {
    version: '1.3.9',
    date: '2026-12-09',
    title: 'Walls that move together, and undo that rewinds everything',
    changes: [
      { kind: 'improved', text: 'Moving a wall brings its corners along, and the Line tool moves a wall instead of drawing over it.' },
      { kind: 'fixed', text: 'Undo now rewinds everything an edit changed, including room, links and labels.' },
      { kind: 'improved', text: 'Calmer menus and side panels: a grouped tool rail, one View menu and a tidier menu bar.' },
      { kind: 'improved', text: 'Refined view controls and top bar, with two-finger rotation.' },
      { kind: 'new', text: 'Stream Deck and Loupedeck set up in one click, with a profile on each deck.' },
      { kind: 'new', text: '12″ and 20.5″ box truss, corner blocks and circle truss that snap at their joints.' },
      { kind: 'improved', text: 'Pipe and drape sections lock together at their uprights and stay level.' },
      { kind: 'improved', text: 'Measure lines are red with arrowheads, and default colors live in Settings.' },
      { kind: 'new', text: 'Connect an AI app in one click, and your own AI can do everything a person can.' },
      { kind: 'improved', text: 'Drag to draw, hints on locked items, Export that fits the page, and better search.' },
      { kind: 'improved', text: 'Items turn and face the way Room Viewer does.' },
      { kind: 'improved', text: 'Required updates: very old copies are asked to update before they carry on.' },
    ],
  },
  {
    version: '1.3.8',
    date: '2026-12-08',
    title: 'Smart snapping, PDF import and a new icon',
    changes: [
      { kind: 'new', text: 'Smart snapping: dragged items catch on edges, walls and line ends, with blue guides and live distances.' },
      { kind: 'new', text: 'Build a plan from a PDF of the venue.' },
      { kind: 'new', text: 'Measure across several points with a running total.' },
      { kind: 'new', text: 'Turn the plan view: 90° steps, any angle, trackpad rotate and a north-up reset.' },
      { kind: 'new', text: 'Stream Deck and Loupedeck buttons for common commands.' },
      { kind: 'new', text: 'Right-click menus on the plan and in Layers.' },
      { kind: 'improved', text: 'A new app icon, a calmer Layers panel, and dialogs that follow dark mode.' },
      { kind: 'improved', text: 'Shows on external drives stay listed and refresh when a drive is plugged in.' },
      { kind: 'fixed', text: 'Delete works again, chair and table counts are right, and Edit stage rebuilds in place.' },
    ],
  },
  {
    version: '1.3.7',
    date: '2026-12-08',
    title: 'Two plans side by side, and AV calculators',
    changes: [
      { kind: 'new', text: 'Open a second plan beside the first, and pop the calculator out into its own window.' },
      { kind: 'new', text: 'Projector lens and screen size calculators in Calculate.' },
      { kind: 'improved', text: "Chairs and tables from Room Viewer's shape libraries draw the way Room Viewer drew them." },
      { kind: 'fixed', text: 'The Layers tab lines up, and the tool rail no longer runs off small screens.' },
    ],
  },
  {
    version: '1.3.6',
    date: '2026-12-08',
    title: 'The new plan window',
    changes: [
      { kind: 'improved', text: 'The plan window matches the new design: top bar, tool row, Room panel and New Plan dialog.' },
      { kind: 'new', text: 'Updates show their progress: percent downloaded, then Verify and Restart.' },
      { kind: 'improved', text: 'VenueDraft remembers the files you open, so it does not ask for them again.' },
      { kind: 'fixed', text: 'Open plan works again, and a plan can no longer get stuck on Opening.' },
      { kind: 'fixed', text: 'Quit brings the save prompt to the front, and group moves work after Undo.' },
    ],
  },
  {
    version: '1.3.5',
    date: '2026-12-08',
    title: 'Room Viewer plans open as Room Viewer drew them',
    changes: [
      { kind: 'fixed', text: "Walls, doors and dashed lines use each line's own Room Viewer pen." },
      { kind: 'new', text: "Room Viewer's 828 library shapes come with the app as starter equipment." },
      { kind: 'fixed', text: 'Catalog updates download again, and starter icons no longer drop in tilted.' },
      { kind: 'improved', text: 'Every panel is readable in the light theme, with new single-key tools L, R, E and V.' },
    ],
  },
];

function parts(version: string): number[] {
  return version.split('.').map((part) => Number.parseInt(part, 10) || 0);
}

/** Negative when a is older than b. */
export function compareReleaseVersions(a: string, b: string): number {
  const left = parts(a);
  const right = parts(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Releases up to and including `current`, newest first. */
export function releasesUpTo(current: string, log: ReleaseEntry[] = CHANGELOG): ReleaseEntry[] {
  return log
    .filter((entry) => compareReleaseVersions(entry.version, current) <= 0)
    .sort((a, b) => compareReleaseVersions(b.version, a.version));
}

export function releaseFor(version: string, log: ReleaseEntry[] = CHANGELOG): ReleaseEntry | undefined {
  return log.find((entry) => compareReleaseVersions(entry.version, version) === 0);
}

/** Every kind a release carries, in New, Improved, Fixed order. */
export function kindsIn(entry: Pick<ReleaseEntry, 'changes'>): ChangeKind[] {
  const order: ChangeKind[] = ['new', 'improved', 'fixed'];
  return order.filter((kind) => entry.changes.some((change) => change.kind === kind));
}

/** Releases with at least one change of `kind`, each trimmed to those changes. */
export function filterReleases(log: ReleaseEntry[], kind: ChangeKind | 'all'): ReleaseEntry[] {
  if (kind === 'all') return log;
  return log
    .map((entry) => ({ ...entry, changes: entry.changes.filter((change) => change.kind === kind) }))
    .filter((entry) => entry.changes.length > 0);
}

/**
 * Whether the after-update banner should show, and for which version.
 *
 * `seen` is the version the banner was last shown (or silently recorded) for;
 * empty when never set. A copy that has never recorded one only gets the
 * banner when it really did update itself to this version (`updatedTo`).
 */
export function whatsNewBanner(
  current: string,
  seen: string,
  updatedTo: string | null,
): { show: boolean; record: boolean } {
  if (!seen) {
    const show = !!updatedTo && compareReleaseVersions(updatedTo, current) === 0;
    return { show, record: !show };
  }
  if (compareReleaseVersions(seen, current) < 0) return { show: true, record: false };
  return { show: false, record: false };
}
