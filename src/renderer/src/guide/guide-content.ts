/**
 * Content for the in-app Guide: a quick-draw walkthrough and a tour of every
 * tool. Pure data so it can be tested without a DOM and reused by the AI
 * drawing assistant (which can read the same steps to explain what it did).
 *
 * Targets are CSS selectors for the control a step talks about. The rail's
 * canvas tools carry a stable `data-tool-id`; workspace buttons are found by
 * their label. A target that is not on screen (no plan open, panel closed)
 * simply gets no spotlight: the step text still says where to look.
 */

import type { CommandId } from '../commands.js';

/** What the Guide can see about the editor, passed in from App. */
export interface GuideContext {
  hasDoc: boolean;
  editable: boolean;
  hasRoom: boolean;
  /** Bumps on every edit, so "the user drew something" is `revision > start`. */
  revision: number;
  lastCommandId: CommandId | null;
}

/** How "Show me" acts: run a command, or press the on-screen control. */
export type GuideAction =
  | { kind: 'command'; id: CommandId }
  | { kind: 'click'; selector: string };

export interface GuideStep {
  id: string;
  title: string;
  /** One or two plain sentences: what to do and why. */
  body: string;
  /** Short how-to lines shown as a list under the body. */
  tips?: string[];
  /** Keyboard shortcut text for the main tool of this step. */
  shortcut?: string;
  target?: string;
  action?: GuideAction;
  actionLabel?: string;
  /**
   * When true the step is complete and the Guide ticks it. `start` is the
   * context captured when the user arrived on the step.
   */
  done?: (ctx: GuideContext, start: GuideContext) => boolean;
}

export const railTool = (id: string): string => `.editor-tool-rail [data-tool-id="${id}"]`;
export const railWorkspace = (label: string): string =>
  `.editor-workspace-actions [aria-label="${label}"]`;

const drewSomething = (ctx: GuideContext, start: GuideContext): boolean =>
  ctx.hasDoc && ctx.revision > start.revision;

/**
 * Quick draw: redraw a sectioned ballroom (the Charlotte Marriott City Center
 * master diagram is the model) from a blank plan to a printed PDF. Each step
 * uses one tool, in the order a person would actually draw the room.
 */
export const QUICK_DRAW_STEPS: GuideStep[] = [
  {
    id: 'new-plan',
    title: 'Start a plan with the room size',
    body: 'Every diagram starts from the room. In New plan, skip or fill in the show details, then on Room pick Rectangle and type the outside size: 70′ wide by 132′ deep for a full ballroom.',
    tips: [
      'Leave "Dimension the room automatically" ticked to get wall lengths for free.',
      'Choose Empty room on the last page to draw everything yourself.',
      'Have the venue PDF open beside VenueDraft so you can read sizes off it.',
    ],
    shortcut: '⌘N',
    action: { kind: 'command', id: 'plan.new' },
    actionLabel: 'New plan',
    done: (ctx) => ctx.hasDoc,
  },
  {
    id: 'room-outline',
    title: 'Check the outline, or draw an odd-shaped room',
    body: 'Rooms that are not a plain rectangle are drawn corner by corner. Click each corner, then press Enter to close the shape.',
    tips: [
      'Hold Shift to keep a wall square to the last one.',
      'Room → Edit walls lets you drag, lengthen or curve a wall after.',
    ],
    target: railWorkspace('Room'),
    action: { kind: 'click', selector: railWorkspace('Room') },
    actionLabel: 'Open Room',
    done: (ctx) => ctx.hasRoom,
  },
  {
    id: 'airwalls',
    title: 'Split the room into sections',
    body: 'Airwalls are straight lines across the room. Pick Line, click where the wall starts and click again where it ends.',
    tips: [
      'Hold Shift for a perfectly straight or 45° line.',
      'Snap (toolbar) keeps ends on the grid so sections line up. Dragged items also catch on nearby edges, centers, walls and line ends; hold ⌘ (Ctrl on Windows) to drag past them, or Alt to drag freely.',
      'Draw one, then ⌘D duplicates it for the next section.',
    ],
    shortcut: 'L',
    target: railTool('line'),
    action: { kind: 'click', selector: railTool('line') },
    actionLabel: 'Pick Line',
    done: drewSomething,
  },
  {
    id: 'doors',
    title: 'Add doors from the library',
    body: 'Doors, columns and other fixed features come from the asset library. Search "door", pick single or double, then click on a wall to place it.',
    tips: ['With the door selected, ] and [ turn it 90° so it faces into the room.'],
    target: railWorkspace('Add gear'),
    action: { kind: 'command', id: 'insert.open' },
    actionLabel: 'Find a door',
    done: drewSomething,
  },
  {
    id: 'labels',
    title: 'Name the sections',
    body: 'Pick Text and click inside each section to type its letter (A, B, C…). Use the same tool for notes like ceiling heights.',
    tips: ['Change size, color and boldness in Properties after placing.'],
    shortcut: 'T',
    target: railTool('add-text'),
    action: { kind: 'command', id: 'tool.text' },
    actionLabel: 'Pick Text',
    done: drewSomething,
  },
  {
    id: 'fixtures',
    title: 'Mark fixtures such as chandeliers',
    body: 'Pick Ellipse and click two corners to draw one. Hold Shift for a true circle.',
    tips: ['Select it and press ⌘D to copy it into the next section.'],
    target: railTool('ellipse'),
    action: { kind: 'click', selector: railTool('ellipse') },
    actionLabel: 'Pick Ellipse',
    done: drewSomething,
  },
  {
    id: 'dimensions',
    title: 'Add dimensions',
    body: 'Pick Dimension and click two points to size a span, such as the width of each section. Every wall can also be dimensioned in one go.',
    tips: [
      'If New plan dimensioned the room already, only add the section widths.',
      'Search "Dimension the room" in ⌘K to dimension every wall at once.',
      'Measure (M) checks a distance without drawing anything.',
    ],
    shortcut: 'D',
    target: railTool('dimension'),
    action: { kind: 'command', id: 'tool.dimension' },
    actionLabel: 'Pick Dimension',
    done: drewSomething,
  },
  {
    id: 'finish',
    title: 'Save and print',
    body: 'Save keeps the plan as an RV4 file Room Viewer can still open. Print makes a PDF you can send to the client.',
    tips: ['⌘S saves, ⌘P prints, ⌘E exports SVG.'],
    shortcut: '⌘P',
    action: { kind: 'command', id: 'plan.print' },
    actionLabel: 'Print / PDF',
    done: (ctx) => ctx.lastCommandId === 'plan.print' || ctx.lastCommandId === 'plan.save',
  },
];

export interface ToolTourEntry {
  id: string;
  name: string;
  what: string;
  shortcut?: string;
  target?: string;
  action?: GuideAction;
}

export interface ToolTourGroup {
  id: string;
  title: string;
  blurb: string;
  tools: ToolTourEntry[];
}

/**
 * Every tool, grouped the way the screen is laid out: the workspaces at the
 * top of the left rail, the canvas tools under them, then editing and view
 * commands that live in menus and the command palette.
 */
export const TOOL_TOUR: ToolTourGroup[] = [
  {
    id: 'workspaces',
    title: 'Workspaces',
    blurb: 'The big buttons on the left. Each one opens a panel for a whole job.',
    tools: [
      { id: 'files', name: 'Files', what: 'Recent plans, folders and opening files.', shortcut: '⌘B', target: railWorkspace('Files'), action: { kind: 'command', id: 'mode.browse' } },
      { id: 'assets', name: 'Add gear', what: 'The library of tables, chairs, staging, AV and doors. Search, then click the plan to place.', target: railWorkspace('Add gear'), action: { kind: 'command', id: 'mode.place' } },
      { id: 'room', name: 'Room', what: 'Draw or reshape the room outline: resize, add cut-outs, curve walls.', shortcut: 'W', target: railWorkspace('Room'), action: { kind: 'click', selector: railWorkspace('Room') } },
      { id: 'stage', name: 'Stage', what: 'Build a stage from deck sizes with skirting and steps.', target: railWorkspace('Stage'), action: { kind: 'command', id: 'stage.build' } },
      { id: 'seating', name: 'Seating', what: 'Fill the floor with rounds, theatre or classroom seating from a head count.', target: railWorkspace('Seating'), action: { kind: 'command', id: 'seating.planner' } },
      { id: 'setup', name: 'Show Setup', what: 'The show brief and a checklist of what the plan still needs.', target: railWorkspace('Show Setup'), action: { kind: 'command', id: 'mode.setup' } },
      { id: 'properties', name: 'Properties', what: 'Size, color, text style, layer and rotation of whatever is selected.', shortcut: '⌘⇧B', target: railWorkspace('Properties'), action: { kind: 'command', id: 'mode.inspect' } },
      { id: 'calculate', name: 'Calculate', what: 'Capacity and space maths: how many fit, how much room is left.', target: railWorkspace('Calculate'), action: { kind: 'command', id: 'calc.open' } },
    ],
  },
  {
    id: 'canvas',
    title: 'Canvas tools',
    blurb: 'The small grid under "Tools". A tool decides what your next click on the plan does.',
    tools: [
      { id: 'select', name: 'Select / move', what: 'Click to select, drag to move, drag a box to select many. Shift-click adds.', shortcut: 'Esc', target: railTool('select'), action: { kind: 'command', id: 'tool.select' } },
      { id: 'direct-select', name: 'Edit points', what: 'Drag the individual corners and curve handles of a shape or wall.', shortcut: 'A', target: railTool('direct-select'), action: { kind: 'click', selector: railTool('direct-select') } },
      { id: 'hand', name: 'Pan canvas', what: 'Drag to move around the plan. Space held down does the same.', shortcut: 'H', target: railTool('hand'), action: { kind: 'command', id: 'tool.hand' } },
      { id: 'line', name: 'Line', what: 'Two clicks draw a line: airwalls, soffits, leader lines.', target: railTool('line'), action: { kind: 'click', selector: railTool('line') } },
      { id: 'rect', name: 'Rectangle', what: 'Two corners draw a box. Shift makes a square.', target: railTool('rect'), action: { kind: 'click', selector: railTool('rect') } },
      { id: 'ellipse', name: 'Ellipse', what: 'Two corners draw an oval. Shift makes a circle.', target: railTool('ellipse'), action: { kind: 'click', selector: railTool('ellipse') } },
      { id: 'text', name: 'Text', what: 'Click to type a label or note anywhere on the plan.', shortcut: 'T', target: railTool('add-text'), action: { kind: 'command', id: 'tool.text' } },
      { id: 'power', name: 'Power run', what: 'Click along a route to lay a power cable and get its length.', target: railTool('power-cable'), action: { kind: 'click', selector: railTool('power-cable') } },
      { id: 'signal', name: 'Signal run', what: 'Same as Power run, for audio, video and data cable.', target: railTool('signal-cable'), action: { kind: 'click', selector: railTool('signal-cable') } },
      { id: 'measure', name: 'Measure', what: 'Click two points to read a distance. Nothing is added to the plan.', shortcut: 'M', target: railTool('measure'), action: { kind: 'command', id: 'tool.measure' } },
      { id: 'dimension', name: 'Dimension', what: 'Click two points to add a dimension line that prints with the plan.', shortcut: 'D', target: railTool('dimension'), action: { kind: 'command', id: 'tool.dimension' } },
    ],
  },
  {
    id: 'editing',
    title: 'Editing',
    blurb: 'Work on what is selected. All of these are in the command palette too.',
    tools: [
      { id: 'undo', name: 'Undo / Redo', what: 'Step back or forward through every change.', shortcut: '⌘Z / ⇧⌘Z', action: { kind: 'command', id: 'edit.undo' } },
      { id: 'duplicate', name: 'Duplicate', what: 'Copy the selection beside itself. Fast for repeated tables or fixtures.', shortcut: '⌘D', action: { kind: 'command', id: 'edit.duplicate' } },
      { id: 'group', name: 'Group / Ungroup', what: 'Treat several objects as one, or split them again.', shortcut: '⌘G', action: { kind: 'command', id: 'edit.group' } },
      { id: 'rotate', name: 'Rotate and flip', what: 'Turn by 90° or mirror the selection.', shortcut: '] / [', action: { kind: 'command', id: 'edit.rotate-cw' } },
      { id: 'align', name: 'Align and distribute', what: 'Line up a row of objects or space them evenly.', action: { kind: 'command', id: 'edit.distribute-horizontal' } },
      { id: 'order', name: 'Bring to front / Send to back', what: 'Choose what draws on top.', action: { kind: 'command', id: 'edit.bring-to-front' } },
      { id: 'auto-dim', name: 'Dimension the room', what: 'Add a dimension to every wall in one step.', action: { kind: 'command', id: 'plan.dimension-room' } },
    ],
  },
  {
    id: 'view',
    title: 'View and output',
    blurb: 'Getting around, and getting the plan out of VenueDraft.',
    tools: [
      { id: 'fit', name: 'Zoom to fit', what: 'Show the whole plan. Pinch or ⌘-scroll to zoom.', shortcut: '0', action: { kind: 'command', id: 'view.fit' } },
      { id: 'grid', name: 'Grid and Snap', what: 'Show the grid, and make clicks land on it.', shortcut: 'G', action: { kind: 'command', id: 'view.grid' } },
      { id: 'layers', name: 'Layers', what: 'Show or hide groups of objects, e.g. hide seating to see the room.', action: { kind: 'command', id: 'mode.inspect' } },
      { id: 'print', name: 'Print / PDF', what: 'Print or save a PDF at a chosen scale.', shortcut: '⌘P', action: { kind: 'command', id: 'plan.print' } },
      { id: 'export', name: 'Export SVG / DXF', what: 'Send the plan to CAD or design tools.', shortcut: '⌘E', action: { kind: 'command', id: 'plan.export-svg' } },
      { id: 'palette', name: 'Command palette', what: 'Search every action by name. If you can not find a tool, start here.', shortcut: '⌘K', action: { kind: 'command', id: 'palette.open' } },
      { id: 'shortcuts', name: 'Keyboard shortcuts', what: 'The full cheat sheet.', shortcut: '?', action: { kind: 'command', id: 'help.shortcuts' } },
    ],
  },
];

/** Index of the first step not yet done, or the last step when all are done. */
export function firstOpenStep(
  steps: GuideStep[],
  ctx: GuideContext,
  completed: ReadonlySet<string>,
): number {
  const at = steps.findIndex((step) => !completed.has(step.id) && !(step.done?.(ctx, ctx) ?? false));
  return at === -1 ? steps.length - 1 : at;
}
