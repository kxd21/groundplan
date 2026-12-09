/**
 * Buttons for hardware control surfaces: Elgato Stream Deck, Loupedeck, Logi
 * MX Creative Console, Razer Stream Controller, X-keys, Bitfocus Companion…
 *
 * Every one of those can open a link, so VenueDraft registers the
 * `groundplan://` link type and each button is one link:
 *
 *     groundplan://run/new-plan
 *
 * Pressing it brings VenueDraft forward (launching it if needed) and runs the
 * same command as the menu or ⌘K. Nothing to sign in to, no port, no token.
 *
 * A web page can also ask the browser to open a `groundplan://` link (the
 * browser asks the user first), so only the short list below is reachable
 * this way: commands that open something or change the tool, plus rotate,
 * Undo and Redo, all of which the user can see and undo. Nothing here deletes,
 * overwrites a file without the user's own Save, or reaches the AI bridge.
 *
 * No Electron imports: the Stream Deck plugin packer and the tests use this.
 */

import type { CommandId } from './command-ids.js';

/**
 * The scheme buttons are generated with. It predates the rename to VenueDraft
 * and stays, because Stream Deck and Loupedeck profiles people already have
 * press `groundplan://` links.
 */
export const CONTROL_URL_SCHEME = 'groundplan';
/** `venuedraft://run/<key>` works too, for buttons people make by hand. */
export const VENUEDRAFT_URL_SCHEME = 'venuedraft';
/** Every scheme this app registers and answers. */
export const CONTROL_URL_SCHEMES: readonly string[] = [CONTROL_URL_SCHEME, VENUEDRAFT_URL_SCHEME];

export interface ControlSurfaceAction {
  /** Stable button key: the last part of the link and of the Stream Deck action UUID. */
  key: string;
  command: CommandId;
  /** Short title for a key (two lines of about 7 characters fit a Stream Deck key). */
  title: string;
  /** One line for Settings and the Stream Deck action list. */
  tooltip: string;
  /** In the starter set Prince asked for (shown first). */
  starter?: boolean;
}

export const CONTROL_SURFACE_ACTIONS: readonly ControlSurfaceAction[] = [
  { key: 'new-plan', command: 'plan.new', title: 'New\nPlan', tooltip: 'Start a new plan', starter: true },
  { key: 'hand', command: 'tool.hand', title: 'Hand\nTool', tooltip: 'Pan the plan (press again for Select)', starter: true },
  { key: 'rotate', command: 'edit.rotate-cw', title: 'Quick\nRotate', tooltip: 'Turn the selection 90° right', starter: true },
  { key: 'export', command: 'plan.print', title: 'Export', tooltip: 'Print or export the plan as a PDF', starter: true },
  { key: 'new-asset', command: 'inventory.new-item', title: 'New\nAsset', tooltip: 'Add a piece of gear to the inventory', starter: true },
  { key: 'calculator', command: 'calc.quick', title: 'Quick\nCalc', tooltip: 'Open the quick calculator', starter: true },
  { key: 'rotate-left', command: 'edit.rotate-ccw', title: 'Rotate\nLeft', tooltip: 'Turn the selection 90° left' },
  { key: 'select', command: 'tool.select', title: 'Select', tooltip: 'Select tool' },
  { key: 'undo', command: 'edit.undo', title: 'Undo', tooltip: 'Undo the last change' },
  { key: 'redo', command: 'edit.redo', title: 'Redo', tooltip: 'Redo' },
  { key: 'fit', command: 'view.fit', title: 'Zoom\nto Fit', tooltip: 'Fit the whole plan in the window' },
  { key: 'save', command: 'plan.save', title: 'Save', tooltip: 'Save the plan' },
  { key: 'place-gear', command: 'mode.place', title: 'Place\nGear', tooltip: 'Open the gear list to place items' },
  { key: 'export-dxf', command: 'plan.export-dxf', title: 'Export\nDXF', tooltip: 'Export the plan for CAD' },
  { key: 'open-plan', command: 'plan.open', title: 'Open\nPlan', tooltip: 'Open a plan' },
  { key: 'palette', command: 'palette.open', title: 'Search', tooltip: 'Command palette: search every action' },
];

export function controlUrl(key: string): string {
  return `${CONTROL_URL_SCHEME}://run/${key}`;
}

export function controlActionByKey(key: string): ControlSurfaceAction | undefined {
  return CONTROL_SURFACE_ACTIONS.find((action) => action.key === key);
}

/**
 * The button a `groundplan://` link names, or null for anything else.
 *
 * Accepts `groundplan://run/<key>` and, because some launchers mangle the
 * double slash, `groundplan:run/<key>` and `groundplan:///run/<key>`. A
 * trailing slash, query or fragment is ignored. Keys are case-insensitive.
 */
export function parseControlUrl(raw: unknown): ControlSurfaceAction | null {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  const match = /^(?:groundplan|venuedraft):\/{0,3}run\/([a-z0-9-]+)\/?(?:[?#].*)?$/i.exec(raw.trim());
  if (!match) return null;
  return controlActionByKey(match[1].toLowerCase()) ?? null;
}

/** The first `groundplan://` link in a command line (Windows and Linux pass it this way). */
export function controlUrlFromArgv(argv: readonly string[]): string | null {
  for (const arg of argv) {
    if (typeof arg !== 'string') continue;
    const lower = arg.toLowerCase();
    if (CONTROL_URL_SCHEMES.some((scheme) => lower.startsWith(`${scheme}:`))) return arg;
  }
  return null;
}
