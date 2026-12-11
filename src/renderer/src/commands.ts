/**
 * Stable command IDs for UI, shortcuts, and agent/automation callers.
 * Keep IDs kebab-stable — never rename without an alias.
 */

import { type CommandId } from '../../shell/command-ids.js';

export type { CommandId } from '../../shell/command-ids.js';
export { COMMAND_IDS, isCommandId, MENU_TO_COMMAND } from '../../shell/command-ids.js';

export type ShellMode = 'browse' | 'place' | 'inspect' | 'setup' | 'draw';

export interface CommandDef {
  id: CommandId;
  title: string;
  subtitle?: string;
  /** Extra search tokens */
  keywords?: string[];
  section: 'Plan' | 'Workspace' | 'Mode' | 'View' | 'Tool' | 'Edit' | 'Show' | 'Help';
  /** Display-only shortcut hint (platform-neutral text OK) */
  shortcut?: string;
  /** Hide from palette when false */
  when?: (ctx: CommandContext) => boolean;
}

export interface CommandContext {
  hasDoc: boolean;
  editable: boolean;
  workspace: 'plan' | 'gear' | 'inventory';
  welcome: boolean;
  shellMode: ShellMode | 'none';
}

export const COMMAND_CATALOG: CommandDef[] = [
  {
    id: 'palette.open',
    title: 'Command palette',
    subtitle: 'Search every action',
    section: 'Help',
    shortcut: '⌘K',
    keywords: ['search', 'ai', 'actions'],
  },
  {
    id: 'plan.new',
    title: 'New plan',
    subtitle: 'Room-first show setup',
    section: 'Plan',
    shortcut: '⌘N',
    keywords: ['create', 'show'],
  },
  {
    id: 'plan.open',
    title: 'Open plan',
    section: 'Plan',
    shortcut: '⌘O',
    keywords: ['file'],
  },
  {
    id: 'plan.import-pdf',
    title: 'Build plan from PDF…',
    subtitle: 'Walls, scale and furniture from a venue floor plan',
    section: 'Plan',
    keywords: ['import', 'pdf', 'floor plan', 'underlay', 'trace', 'background', 'venue'],
  },
  {
    id: 'window.open-beside',
    title: 'Open plan beside…',
    subtitle: 'A second plan in a window next to this one',
    section: 'Plan',
    shortcut: '⌥⌘O',
    keywords: ['side by side', 'split', 'window', 'compare', 'two plans', 'new window'],
  },
  {
    id: 'window.new-beside',
    title: 'New plan beside',
    subtitle: 'Start a plan in a window next to this one',
    section: 'Plan',
    shortcut: '⌥⌘N',
    keywords: ['side by side', 'split', 'window', 'new window', 'two plans'],
  },
  {
    id: 'window.next',
    title: 'Switch to the other plan window',
    section: 'Plan',
    shortcut: '⌘`',
    keywords: ['window', 'side by side', 'cycle'],
  },
  {
    id: 'plan.open-folder',
    title: 'Open folder',
    section: 'Plan',
    shortcut: '⇧⌘O',
    keywords: ['browse', 'directory'],
  },
  {
    id: 'plan.save',
    title: 'Save',
    section: 'Plan',
    shortcut: '⌘S',
    when: (c) => c.hasDoc || c.workspace === 'gear',
  },
  {
    id: 'plan.save-as',
    title: 'Save as…',
    section: 'Plan',
    shortcut: '⇧⌘S',
    when: (c) => c.hasDoc || c.workspace === 'gear',
  },
  {
    id: 'plan.fix-show',
    title: 'Fix this show…',
    section: 'Plan',
    keywords: ['repair', 'old', 'room viewer', 'duplicates', 'copy', 'scott'],
    when: (c) => c.hasDoc,
  },
  {
    id: 'plan.print',
    title: 'Print / PDF',
    section: 'Plan',
    shortcut: '⌘P',
    when: (c) => c.hasDoc,
  },
  {
    id: 'plan.export-dxf',
    title: 'Export DXF',
    section: 'Plan',
    shortcut: '⇧⌘D',
    keywords: ['cad'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'plan.export-svg',
    title: 'Export SVG',
    section: 'Plan',
    shortcut: '⌘E',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'workspace.plan',
    title: 'Workspace: Plan',
    section: 'Workspace',
    keywords: ['floor', 'canvas'],
  },
  {
    id: 'workspace.gear',
    title: 'Workspace: Gear',
    section: 'Workspace',
    keywords: ['packing', 'list'],
  },
  {
    id: 'workspace.inventory',
    title: 'Workspace: Inventory',
    section: 'Workspace',
    keywords: ['catalog', 'shapes'],
  },
  {
    id: 'mode.browse',
    title: 'Files',
    subtitle: 'Recent plans and folders',
    section: 'Workspace',
    shortcut: '⌘B',
    keywords: ['browser', 'files', 'rail'],
    when: (c) => c.workspace === 'plan' && c.hasDoc,
  },
  {
    id: 'mode.place',
    title: 'Add gear',
    subtitle: 'Place gear from your inventory',
    section: 'Workspace',
    keywords: ['assets', 'equipment', 'insert', 'stamp', 'library'],
    when: (c) => c.workspace === 'plan' && c.hasDoc,
  },
  {
    id: 'mode.inspect',
    title: 'Properties',
    subtitle: 'Layers and properties',
    section: 'Workspace',
    shortcut: '⌘⇧B',
    keywords: ['inspector', 'properties', 'layers'],
    when: (c) => c.workspace === 'plan' && c.hasDoc,
  },
  {
    id: 'mode.setup',
    title: 'Show Setup',
    subtitle: 'The brief, the room, the layout, and what the plan still needs',
    section: 'Workspace',
    // "layout" and "kit" stay searchable: the panel still does both, and
    // somebody who learned the old name should still find it.
    keywords: ['create', 'layout', 'kit', 'brief', 'show', 'readiness'],
    when: (c) => c.workspace === 'plan' && c.hasDoc,
  },
  {
    id: 'mode.draw',
    title: 'All canvas tools',
    subtitle: 'Expanded drawing and measurement list',
    section: 'Workspace',
    keywords: ['tools', 'dock', 'line', 'rect'],
    when: (c) => c.workspace === 'plan' && c.hasDoc,
  },
  {
    id: 'mode.none',
    title: 'Hide side panels',
    subtitle: 'Full canvas',
    section: 'Mode',
    when: (c) => c.workspace === 'plan' && c.hasDoc,
  },
  {
    id: 'view.fit',
    title: 'Zoom to fit',
    section: 'View',
    shortcut: '⌘0',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.zoom-selection',
    title: 'Go to selection',
    subtitle: 'Center and frame the selected items',
    section: 'View',
    keywords: ['zoom to selection', 'find', 'focus', 'jump', 'frame', 'center'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.zoom-in',
    title: 'Zoom in',
    section: 'View',
    keywords: ['magnify', 'closer'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.zoom-out',
    title: 'Zoom out',
    section: 'View',
    keywords: ['magnify', 'further'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'edit.rotate-15',
    title: 'Rotate right 15°',
    section: 'Edit',
    keywords: ['turn', 'clockwise'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.rotate-ccw-15',
    title: 'Rotate left 15°',
    section: 'Edit',
    keywords: ['turn', 'counterclockwise'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'wall.push',
    title: 'Wall editing: push',
    section: 'Show',
    keywords: ['walls', 'move wall'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'wall.length',
    title: 'Wall editing: length',
    section: 'Show',
    keywords: ['walls', 'stretch'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'wall.curve',
    title: 'Wall editing: curve',
    section: 'Show',
    keywords: ['walls', 'bow', 'arc'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'wall.nudge-out',
    title: 'Picked wall +1 inch',
    section: 'Show',
    keywords: ['walls', 'nudge'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'wall.nudge-in',
    title: 'Picked wall −1 inch',
    section: 'Show',
    keywords: ['walls', 'nudge'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'wall.next',
    title: 'Pick the next wall',
    section: 'Show',
    keywords: ['walls'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'wall.previous',
    title: 'Pick the previous wall',
    section: 'Show',
    keywords: ['walls'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'view.appearance',
    title: 'Switch between light and dark interface',
    section: 'View',
    keywords: ['dark mode', 'light mode', 'theme', 'appearance', 'night', 'black'],
  },
  {
    id: 'view.rotate-left',
    title: 'Turn view left 90°',
    subtitle: 'Turns the screen, not the plan',
    section: 'View',
    shortcut: '⌥[',
    keywords: ['rotate', 'canvas', 'orientation', 'spin'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.rotate-right',
    title: 'Turn view right 90°',
    subtitle: 'Turns the screen, not the plan',
    section: 'View',
    shortcut: '⌥]',
    keywords: ['rotate', 'canvas', 'orientation', 'spin'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.rotate-reset',
    title: 'Reset view to north up',
    section: 'View',
    shortcut: '⌥0',
    keywords: ['rotate', 'canvas', 'north', 'orientation', 'straighten'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'floors.add',
    title: 'Add a floor',
    subtitle: 'Another level above the top floor',
    section: 'View',
    keywords: ['floor', 'level', 'storey', 'story', 'mezzanine', 'upstairs', 'multi-level', 'elevation change'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'floors.manage',
    title: 'Floors…',
    subtitle: 'Name floors, set their heights, add stairs and elevators',
    section: 'View',
    keywords: ['floor', 'level', 'storey', 'story', 'heights', 'mezzanine', 'raised area'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'floors.up',
    title: 'Floor up',
    subtitle: 'Edit the floor above',
    section: 'View',
    shortcut: 'PgUp',
    keywords: ['floor', 'level', 'upstairs', 'next floor'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'floors.down',
    title: 'Floor down',
    subtitle: 'Edit the floor below',
    section: 'View',
    shortcut: 'PgDn',
    keywords: ['floor', 'level', 'downstairs', 'previous floor'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'floors.add-stairs',
    title: 'Add stairs between floors',
    subtitle: 'A staircase from this floor to the next',
    section: 'View',
    keywords: ['stair', 'staircase', 'steps', 'floor', 'level'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'floors.add-elevator',
    title: 'Add elevator',
    subtitle: 'An elevator joining the floors',
    section: 'View',
    keywords: ['elevator', 'lift', 'floor', 'level'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.labels-level',
    title: 'Keep labels level when the view turns',
    subtitle: 'On: text keeps its north-up angle. Off: text turns with the plan',
    section: 'View',
    keywords: ['rotate', 'text', 'upright', 'readable', 'labels'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.grid',
    title: 'Toggle grid',
    section: 'View',
    shortcut: 'G',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.stack',
    title: 'Toggle stack markers',
    section: 'View',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.sight',
    title: 'Toggle sightline markers',
    section: 'View',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.top',
    title: 'Top view',
    subtitle: 'Floor plan viewport',
    section: 'View',
    keywords: ['plan', 'floor'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.front',
    title: 'Front elevation',
    section: 'View',
    keywords: ['fv', 'elevation'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.side',
    title: 'Side elevation',
    section: 'View',
    keywords: ['sv', 'elevation'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.3d',
    title: '3D view',
    subtitle: 'Walk round the room and its gear',
    section: 'View',
    keywords: ['3d', 'perspective', 'model', 'render', 'orbit'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'isolation.exit',
    title: 'Show everything',
    section: 'View',
    keywords: ['solo', 'dim', 'focus'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'seating.variant-save',
    title: 'Save seating layout variant',
    section: 'Show',
    keywords: ['kit', 'layout', 'variant'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'tool.select',
    title: 'Select tool',
    section: 'Tool',
    shortcut: 'V',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'tool.hand',
    title: 'Hand tool',
    section: 'Tool',
    shortcut: 'H',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'tool.line',
    title: 'Line tool',
    section: 'Tool',
    shortcut: 'L',
    keywords: ['draw'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'tool.rect',
    title: 'Rectangle tool',
    section: 'Tool',
    shortcut: 'R',
    keywords: ['draw', 'box', 'square'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'tool.ellipse',
    title: 'Ellipse tool',
    section: 'Tool',
    shortcut: 'E',
    keywords: ['draw', 'circle', 'oval'],
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'tool.text',
    title: 'Text tool',
    section: 'Tool',
    shortcut: 'T',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'tool.measure',
    title: 'Measure tool',
    section: 'Tool',
    shortcut: 'M',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'tool.dimension',
    title: 'Dimension tool',
    section: 'Tool',
    shortcut: 'D',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'room.edit',
    title: 'Edit room',
    subtitle: 'Focused room layout workspace',
    section: 'Show',
    shortcut: 'W',
    keywords: ['walls', 'outline'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'room.walls',
    title: 'Edit walls',
    subtitle: 'Push, curve, or stretch walls on the plan',
    section: 'Show',
    keywords: ['push', 'curve'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'room.outline',
    title: 'Draw room outline',
    section: 'Show',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'seating.planner',
    title: 'Seating planner',
    section: 'Show',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'stage.build',
    title: 'Build stage',
    section: 'Show',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'insert.open',
    title: 'Insert / Place',
    section: 'Show',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'shape.wizard',
    title: 'Shape wizard',
    section: 'Show',
    keywords: ['trace', 'custom'],
    when: (c) => c.workspace === 'plan',
  },
  {
    id: 'calc.open',
    title: 'Space calculator',
    section: 'Show',
    when: (c) => c.workspace === 'plan',
  },
  {
    id: 'calc.pop-out',
    title: 'Calculator in its own window',
    subtitle: 'Move the calculator beside the plan',
    section: 'Show',
    keywords: ['calculator', 'window', 'pop out', 'detach', 'beside', 'math'],
  },
  {
    id: 'calc.quick',
    title: 'Quick calculator',
    subtitle: 'Calculator in the plan, or in its own window when no plan is open',
    section: 'Show',
    keywords: ['calculator', 'math', 'stream deck', 'loupedeck'],
  },
  {
    id: 'inventory.new-item',
    title: 'New asset',
    subtitle: 'Add a piece of gear to the inventory',
    section: 'Workspace',
    keywords: ['gear', 'equipment', 'inventory', 'item', 'asset', 'create'],
  },
  {
    id: 'edit.undo',
    title: 'Undo',
    section: 'Edit',
    shortcut: '⌘Z',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.redo',
    title: 'Redo',
    section: 'Edit',
    shortcut: '⌘⇧Z',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.select-all',
    title: 'Select all',
    section: 'Edit',
    shortcut: '⌘A',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'edit.duplicate',
    title: 'Duplicate selection',
    section: 'Edit',
    shortcut: '⌘D',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.delete',
    title: 'Delete selection',
    section: 'Edit',
    shortcut: '⌫',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.group',
    title: 'Group selection',
    section: 'Edit',
    shortcut: '⌘G',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.ungroup',
    title: 'Ungroup selection',
    section: 'Edit',
    shortcut: '⌘⇧G',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  /*
   * Everything below was reachable only by finding the right panel. The palette
   * covered 44 actions against roughly 180 the app can actually do, which meant
   * a user who could not find a panel did not have the feature — align,
   * distribute, flip, reorder and auto-dimension were all in that gap.
   */
  {
    id: 'edit.copy',
    title: 'Copy selection',
    section: 'Edit',
    shortcut: '⌘C',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'edit.paste',
    title: 'Paste',
    section: 'Edit',
    shortcut: '⌘V',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.rotate-cw',
    title: 'Rotate right 90°',
    keywords: ['turn', 'clockwise'],
    section: 'Edit',
    shortcut: ']',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.rotate-ccw',
    title: 'Rotate left 90°',
    keywords: ['turn', 'anticlockwise', 'counterclockwise'],
    section: 'Edit',
    shortcut: '[',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.flip-horizontal',
    title: 'Flip horizontally',
    keywords: ['mirror'],
    section: 'Edit',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.flip-vertical',
    title: 'Flip vertically',
    keywords: ['mirror'],
    section: 'Edit',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.align-left',
    title: 'Align left',
    section: 'Edit',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.align-center',
    title: 'Align centers horizontally',
    section: 'Edit',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.align-right',
    title: 'Align right',
    section: 'Edit',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.align-top',
    title: 'Align top',
    section: 'Edit',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.align-middle',
    title: 'Align middles vertically',
    section: 'Edit',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.align-bottom',
    title: 'Align bottom',
    section: 'Edit',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.distribute-horizontal',
    title: 'Distribute evenly across',
    keywords: ['space', 'spread'],
    section: 'Edit',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.distribute-vertical',
    title: 'Distribute evenly down',
    keywords: ['space', 'spread'],
    section: 'Edit',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.bring-to-front',
    title: 'Bring to front',
    keywords: ['order', 'raise'],
    section: 'Edit',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'edit.send-to-back',
    title: 'Send to back',
    keywords: ['order', 'lower'],
    section: 'Edit',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'plan.dimension-room',
    title: 'Dimension the room',
    subtitle: 'A dimension on every wall',
    keywords: ['measure', 'auto'],
    section: 'Plan',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'plan.dimension-room-corners',
    title: 'Dimension the room and its corner angles',
    subtitle: 'Adds the angle at every corner that is not square',
    keywords: ['measure', 'auto', 'angle'],
    section: 'Plan',
    when: (c) => c.hasDoc && c.editable && c.workspace === 'plan',
  },
  {
    id: 'view.layers-show-all',
    title: 'Show all layers',
    section: 'View',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.layers-hide-all',
    title: 'Hide all layers',
    section: 'View',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.snap',
    title: 'Toggle snapping',
    keywords: ['grid', 'snap'],
    section: 'View',
    shortcut: 'S',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.panels',
    title: 'Hide or show all panels',
    subtitle: 'Just the plan; press Tab again to bring them back',
    keywords: ['panels', 'hide', 'full canvas', 'clean', 'tab'],
    section: 'View',
    shortcut: 'Tab',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.present',
    title: 'Present mode',
    subtitle: 'Plan only, no toolbars; Esc leaves',
    keywords: ['present', 'client', 'fullscreen', 'show', 'review'],
    section: 'View',
    shortcut: 'F',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.panels-reset',
    title: 'Reset panel layout',
    subtitle: 'Properties, Layers and Room back in one column',
    keywords: ['panels', 'layout', 'dock', 'reset', 'columns', 'side by side', 'layers', 'properties', 'room'],
    section: 'View',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'view.focus-layer-exit',
    title: 'Exit layer focus',
    keywords: ['layer', 'focus', 'dim', 'solo'],
    section: 'View',
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'settings.open',
    title: 'Settings',
    section: 'Help',
    keywords: [
      'preferences', 'options', 'theme', 'appearance', 'dark mode', 'light mode', 'units', 'metric',
      'imperial', 'grid size', 'scroll', 'zoom direction', 'density', 'updates', 'ai assistant', 'stream deck',
    ],
  },
  {
    id: 'help.shortcuts',
    title: 'Keyboard shortcuts',
    section: 'Help',
    shortcut: '?',
  },
  {
    id: 'help.whats-new',
    title: "What's new",
    subtitle: 'Changelog: what each VenueDraft release added, improved and fixed',
    section: 'Help',
    keywords: ['changelog', 'release notes', 'version', 'update', 'new', 'improved', 'fixed', 'history'],
  },
  {
    id: 'guide.open',
    title: 'Take the tour',
    subtitle: 'Draw a plan step by step, and learn every tool',
    section: 'Help',
    keywords: ['help', 'guide', 'tutorial', 'tour', 'learn', 'onboarding', 'getting started', 'how'],
  },
  {
    id: 'plan.reload-gear',
    title: 'Reload gear and shapes',
    subtitle: 'Read the shape libraries again and redraw tables, chairs and gear',
    section: 'Plan',
    keywords: ['reload', 'refresh', 'missing', 'tables', 'chairs', 'gear', 'items', 'library', 'shapes', 'redraw'],
    when: (c) => c.hasDoc && c.workspace === 'plan',
  },
  {
    id: 'ai.draw',
    title: 'Quick actions',
    subtitle: 'Type a short request, or connect your own AI',
    section: 'Help',
    keywords: ['ai', 'ask ai', 'assistant', 'claude', 'generate', 'auto', 'draw for me'],
  },
];

/** Section order for the Help → Keyboard shortcuts sheet. */
export const SHORTCUT_SECTION_ORDER: CommandDef['section'][] = [
  'Plan',
  'Edit',
  'Mode',
  'View',
  'Tool',
  'Show',
  'Workspace',
  'Help',
];

/** Canvas gestures that are not (yet) first-class command IDs. */
export const EXTRA_SHORTCUTS: Array<{
  keys: string[];
  title: string;
  section: CommandDef['section'];
}> = [
  { keys: ['S'], title: 'Toggle snap', section: 'Tool' },
  { keys: ['['], title: 'Rotate 90° left', section: 'Edit' },
  { keys: [']'], title: 'Rotate 90° right', section: 'Edit' },
  { keys: ['Arrow keys'], title: 'Nudge selection', section: 'Edit' },
  { keys: ['⌘C'], title: 'Copy items between plan tabs', section: 'Edit' },
  { keys: ['⌘V'], title: 'Paste copied plan items', section: 'Edit' },
];

export function localizeShortcutHint(hint: string, platform: string): string {
  if (platform === 'darwin') return hint;
  return hint
    .replaceAll('⌘⇧', 'Ctrl+Shift+')
    .replaceAll('⇧⌘', 'Ctrl+Shift+')
    .replaceAll('⌘', 'Ctrl+')
    .replaceAll('⇧', 'Shift+')
    .replaceAll('⌥', 'Alt+')
    .replaceAll('⌫', 'Backspace');
}

/** Build the Help shortcuts sheet from the command catalog (+ a few canvas extras). */
export function shortcutCheatSheet(platform: string): Array<{
  section: string;
  rows: Array<{ keys: string[]; title: string }>;
}> {
  const buckets = new Map<string, Array<{ keys: string[]; title: string }>>();
  const push = (section: string, keys: string[], title: string) => {
    const list = buckets.get(section) ?? [];
    list.push({
      keys: keys.map((key) => localizeShortcutHint(key, platform)),
      title,
    });
    buckets.set(section, list);
  };

  for (const cmd of COMMAND_CATALOG) {
    if (!cmd.shortcut) continue;
    push(cmd.section, [cmd.shortcut], cmd.title);
  }
  for (const extra of EXTRA_SHORTCUTS) {
    push(extra.section, extra.keys, extra.title);
  }

  const ordered: Array<{ section: string; rows: Array<{ keys: string[]; title: string }> }> =
    SHORTCUT_SECTION_ORDER.filter((section) => buckets.has(section)).map((section) => ({
      section,
      rows: buckets.get(section)!,
    }));
  for (const [section, rows] of buckets) {
    if (!SHORTCUT_SECTION_ORDER.includes(section as CommandDef['section'])) {
      ordered.push({ section, rows });
    }
  }
  return ordered;
}

export function deriveShellMode(flags: {
  createDialogOpen: boolean;
  toolDockOpen: boolean;
  inspectorOpen: boolean;
  railOpen: boolean;
  planRailSource: string;
}): ShellMode | 'none' {
  if (flags.createDialogOpen) return 'setup';
  if (flags.toolDockOpen) return 'draw';
  if (flags.inspectorOpen) return 'inspect';
  if (flags.railOpen && flags.planRailSource === 'equipment') return 'place';
  if (flags.railOpen) return 'browse';
  return 'none';
}

/**
 * The commands a query finds, best first.
 *
 * Each word typed must start a word somewhere in the command (its title,
 * subtitle, section, keywords or id), or appear inside its title. Plain
 * substring matching over everything found "rect" inside "directory", so
 * Open folder used to come first for "rect". Ranking puts title matches
 * ahead of keyword matches, and a title that starts with the query first.
 */
export function filterCommands(
  catalog: CommandDef[],
  ctx: CommandContext,
  query: string,
): CommandDef[] {
  const q = query.trim().toLowerCase();
  const visible = catalog.filter((cmd) => (!cmd.when || cmd.when(ctx)) && cmd.id !== 'palette.open');
  if (!q) return visible;
  const parts = q.split(/\s+/).filter(Boolean);
  const wordsOf = (text: string) => text.toLowerCase().split(/[^a-z0-9°/]+/).filter(Boolean);
  const scored: Array<{ cmd: CommandDef; score: number; index: number }> = [];
  visible.forEach((cmd, index) => {
    const title = cmd.title.toLowerCase();
    const titleWords = wordsOf(cmd.title);
    const keywordText = (cmd.keywords ?? []).join(' ');
    const keywordWords = wordsOf(keywordText);
    const otherWords = wordsOf([cmd.subtitle ?? '', cmd.section, cmd.id].join(' '));
    let score = 0;
    for (const part of parts) {
      const starts = (words: string[]) => words.some((word) => word.startsWith(part));
      if (titleWords.some((word) => word.startsWith(part))) score += 40;
      else if (title.includes(part)) score += 25;
      else if (starts(keywordWords) || keywordText.toLowerCase().includes(` ${part}`) || keywordText.toLowerCase().startsWith(part)) score += 15;
      else if (starts(otherWords)) score += 5;
      else return;
    }
    if (title.startsWith(q)) score += 60;
    else if (title.includes(q)) score += 20;
    scored.push({ cmd, score, index });
  });
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((row) => row.cmd);
}

/**
 * Help text as this platform reads it: "⌘D duplicates" becomes "Ctrl+D
 * duplicates" on Windows and Linux, and "(Ctrl on Windows)" asides go.
 */
export function platformText(text: string, platform: string): string {
  if (platform === 'darwin') return text;
  return text
    .replace(/ \((?:Ctrl|Alt) on Windows\)/g, '')
    .replace(/[⌘⇧⌥⌃]+(?:[A-Z0-9⌫\[\]]|(?=\s|$|[.,)]))/g, (chord) => formatShortcut(chord, platform));
}

/**
 * A shortcut as this platform writes it. The catalogue is written with Mac
 * glyphs; Windows and Linux read Ctrl+Shift+O, not ⇧⌘O or ⌥[.
 */
export function formatShortcut(shortcut: string, platform: string): string {
  if (platform === 'darwin') return shortcut;
  const names: Record<string, string> = { '⌘': 'Ctrl', '⇧': 'Shift', '⌥': 'Alt', '⌃': 'Ctrl' };
  const order = ['Ctrl', 'Alt', 'Shift'];
  const mods = new Set<string>();
  let key = '';
  for (const char of shortcut) {
    if (names[char]) mods.add(names[char]!);
    else key += char;
  }
  if (!mods.size) return shortcut.replace('⌫', 'Backspace');
  const keyName = key.replace('⌫', 'Backspace');
  return [...order.filter((mod) => mods.has(mod)), keyName].filter(Boolean).join('+');
}
