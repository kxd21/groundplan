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

/**
 * A key press the app types into its own window instead of running a command:
 * the number pad (into the calculator or any number field) and the arrow
 * nudges (move the selection, or push the picked wall).
 */
export interface ControlKeystroke {
  /** Electron accelerator-style key name: '7', '.', 'Enter', 'Up'. */
  keyCode: string;
  /** The character it types, when it types one. */
  char?: string;
  shift?: boolean;
  alt?: boolean;
}

export interface ControlSurfaceAction {
  /** Stable button key: the last part of the link and of the Stream Deck action UUID. */
  key: string;
  /** The command it runs; absent for a keystroke button. */
  command?: CommandId;
  keystroke?: ControlKeystroke;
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

  // Item page: what you do to a selected item.
  { key: 'rotate-15', command: 'edit.rotate-15', title: 'Turn\n15° R', tooltip: 'Turn the selection 15° right' },
  { key: 'rotate-left-15', command: 'edit.rotate-ccw-15', title: 'Turn\n15° L', tooltip: 'Turn the selection 15° left' },
  { key: 'duplicate', command: 'edit.duplicate', title: 'Dupli-\ncate', tooltip: 'Duplicate the selection' },
  { key: 'flip-h', command: 'edit.flip-horizontal', title: 'Flip\n↔', tooltip: 'Flip the selection left to right' },
  { key: 'flip-v', command: 'edit.flip-vertical', title: 'Flip\n↕', tooltip: 'Flip the selection top to bottom' },
  { key: 'to-front', command: 'edit.bring-to-front', title: 'To\nFront', tooltip: 'Bring the selection to the front' },
  { key: 'to-back', command: 'edit.send-to-back', title: 'To\nBack', tooltip: 'Send the selection to the back' },
  { key: 'group', command: 'edit.group', title: 'Group', tooltip: 'Group the selection' },
  { key: 'ungroup', command: 'edit.ungroup', title: 'Un-\ngroup', tooltip: 'Ungroup the selection' },
  { key: 'nudge-up', keystroke: { keyCode: 'Up' }, title: 'Nudge\n↑', tooltip: 'Move the selection (or the picked wall) up a step' },
  { key: 'nudge-down', keystroke: { keyCode: 'Down' }, title: 'Nudge\n↓', tooltip: 'Move the selection (or the picked wall) down a step' },
  { key: 'nudge-left', keystroke: { keyCode: 'Left' }, title: 'Nudge\n←', tooltip: 'Move the selection (or the picked wall) left a step' },
  { key: 'nudge-right', keystroke: { keyCode: 'Right' }, title: 'Nudge\n→', tooltip: 'Move the selection (or the picked wall) right a step' },
  { key: 'nudge-big-up', keystroke: { keyCode: 'Up', alt: true }, title: 'Move\n1 ft ↑', tooltip: 'Move the selection a foot up' },
  { key: 'nudge-big-down', keystroke: { keyCode: 'Down', alt: true }, title: 'Move\n1 ft ↓', tooltip: 'Move the selection a foot down' },
  { key: 'nudge-big-left', keystroke: { keyCode: 'Left', alt: true }, title: 'Move\n1 ft ←', tooltip: 'Move the selection a foot left' },
  { key: 'nudge-big-right', keystroke: { keyCode: 'Right', alt: true }, title: 'Move\n1 ft →', tooltip: 'Move the selection a foot right' },
  { key: 'deselect', keystroke: { keyCode: 'Escape' }, title: 'Done', tooltip: 'Deselect / close (Esc)' },

  // Wall page: editing the room's walls.
  { key: 'wall-push', command: 'wall.push', title: 'Push\nWall', tooltip: 'Wall editing: move the wall in or out' },
  { key: 'wall-length', command: 'wall.length', title: 'Wall\nLength', tooltip: 'Wall editing: make the wall longer or shorter' },
  { key: 'wall-curve', command: 'wall.curve', title: 'Curve\nWall', tooltip: 'Wall editing: bow the wall' },
  { key: 'wall-out', command: 'wall.nudge-out', title: 'Wall\n+1″', tooltip: 'Push, lengthen or curve the picked wall by 1 inch' },
  { key: 'wall-in', command: 'wall.nudge-in', title: 'Wall\n−1″', tooltip: 'Pull, shorten or straighten the picked wall by 1 inch' },
  { key: 'wall-next', command: 'wall.next', title: 'Next\nWall', tooltip: 'Pick the next wall' },
  { key: 'wall-prev', command: 'wall.previous', title: 'Prev\nWall', tooltip: 'Pick the previous wall' },
  { key: 'edit-room', command: 'room.edit', title: 'Edit\nRoom', tooltip: 'Open room editing' },

  // View page: getting around the canvas.
  { key: 'zoom-in', command: 'view.zoom-in', title: 'Zoom\nIn', tooltip: 'Zoom in' },
  { key: 'zoom-out', command: 'view.zoom-out', title: 'Zoom\nOut', tooltip: 'Zoom out' },
  { key: 'view-left', command: 'view.rotate-left', title: 'Turn\nView ⟲', tooltip: 'Turn the view a quarter turn left' },
  { key: 'view-right', command: 'view.rotate-right', title: 'Turn\nView ⟳', tooltip: 'Turn the view a quarter turn right' },
  { key: 'view-north', command: 'view.rotate-reset', title: 'North\nUp', tooltip: 'Put the view back with north up' },
  { key: 'view-3d', command: 'view.3d', title: '3D\nView', tooltip: 'Show the 3D view' },
  { key: 'view-top', command: 'view.top', title: 'Plan\nView', tooltip: 'Back to the plan from above' },
  { key: 'grid', command: 'view.grid', title: 'Grid', tooltip: 'Show or hide the grid' },
  { key: 'snap', command: 'view.snap', title: 'Snap', tooltip: 'Snapping on or off' },

  // Numbers page: a number pad typing into the calculator or the focused field.
  ...['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].map(
    (digit): ControlSurfaceAction => ({
      key: `num-${digit}`,
      keystroke: { keyCode: digit, char: digit },
      title: digit,
      tooltip: `Type ${digit}`,
    }),
  ),
  { key: 'num-dot', keystroke: { keyCode: '.', char: '.' }, title: '.', tooltip: 'Type a decimal point' },
  { key: 'num-plus', keystroke: { keyCode: 'Plus', char: '+' }, title: '+', tooltip: 'Type +' },
  { key: 'num-minus', keystroke: { keyCode: '-', char: '-' }, title: '−', tooltip: 'Type −' },
  { key: 'num-times', keystroke: { keyCode: '*', char: '*' }, title: '×', tooltip: 'Type ×' },
  { key: 'num-divide', keystroke: { keyCode: '/', char: '/' }, title: '÷', tooltip: 'Type ÷' },
  { key: 'num-feet', keystroke: { keyCode: "'", char: "'" }, title: "ft '", tooltip: 'Type a feet mark' },
  { key: 'num-inches', keystroke: { keyCode: '"', char: '"' }, title: 'in "', tooltip: 'Type an inch mark' },
  { key: 'num-enter', keystroke: { keyCode: 'Enter', char: '\r' }, title: 'Enter', tooltip: 'Enter / equals' },
  { key: 'num-backspace', keystroke: { keyCode: 'Backspace' }, title: '⌫', tooltip: 'Delete the last character typed' },
  { key: 'num-tab', keystroke: { keyCode: 'Tab' }, title: 'Next\nField', tooltip: 'Move to the next field (Tab)' },
];

/**
 * What the person is doing, so a deck can show the buttons for it. The app
 * reports it as it changes; the Stream Deck plugin switches its profile page.
 */
export type ControlContext = 'main' | 'item' | 'wall' | 'view' | 'numbers';
export const CONTROL_CONTEXTS: readonly ControlContext[] = ['main', 'item', 'wall', 'view', 'numbers'];

/** The order of profile pages; a page index is its place here. */
export function controlContextPage(context: ControlContext): number {
  return Math.max(0, CONTROL_CONTEXTS.indexOf(context));
}

/** Which page fits what is on screen; the most specific wins. */
export function pickControlContext(state: {
  calculator: boolean;
  wallEditing: boolean;
  selection: number;
  panning: boolean;
}): ControlContext {
  if (state.calculator) return 'numbers';
  if (state.wallEditing) return 'wall';
  if (state.selection > 0) return 'item';
  if (state.panning) return 'view';
  return 'main';
}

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
