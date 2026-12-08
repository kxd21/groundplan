/**
 * The contract between Groundplan and an AI assistant the user already has.
 *
 * Groundplan ships no model and holds no API key. A person who wants help
 * drawing brings their own assistant (Claude Desktop, ChatGPT desktop, Cursor,
 * anything that speaks MCP), switches on Settings → AI assistants, and that
 * assistant draws in the open window through the same handlers a click uses.
 * Every token is on the person's own account.
 *
 * This file has no Electron imports so the stdio MCP server can run from plain
 * Node (`npm run mcp:live`) as well as from inside the packaged app
 * (`Groundplan --mcp`).
 *
 * Units: every length an assistant sends or reads is in FEET, measured from
 * the top-left corner of the room's bounding box as it appears on screen, x to
 * the right and y down, so a screenshot and the numbers agree. The front of the
 * room (stage end, the way seating faces) is the bottom wall, y = room depth:
 * that is where the Room panel already builds stages and points seating.
 *
 * Every tool that edits answers with `changes`: the counts that went up or
 * down by name and, for a handful of new objects, where each one landed. An
 * assistant can carry on from that without reading the whole plan again.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Logical units per foot: the file format stores tenths of an inch. */
export const UNITS_PER_FOOT = 120;

export const BRIDGE_FILE_NAME = 'agent-bridge.json';

/** What the app writes to its user-data folder while the bridge is listening. */
export interface BridgeInfo {
  format: 'groundplan-agent-bridge';
  version: 1;
  port: number;
  /** Random per launch; required as a bearer token on every request. */
  token: string;
  pid: number;
  appVersion: string;
  startedAt: string;
}

export interface BridgeCallRequest {
  tool: string;
  args?: Record<string, unknown>;
}

export interface BridgeCallReply {
  ok: boolean;
  /** Human-readable refusal, written for the assistant to relay or act on. */
  reason?: string;
  result?: unknown;
  /** A PNG, base64, for tools that return a picture of the plan. */
  imagePng?: string;
}

export interface AgentToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const num = (description: string) => ({ type: 'number', description });
const str = (description: string) => ({ type: 'string', description });
const ids = { type: 'array', items: { type: 'number' }, description: 'Object ids from get_plan' };

const ROOM_SHAPES = ['rectangle', 'rounded', 'circle', 'stadium', 'l-shape', 'u-shape'];
const SEATING_STYLES = [
  'theatre',
  'theatre-curved',
  'chevron',
  'schoolroom',
  'banquet',
  'cabaret',
  'crescent',
  'conference',
  'u-shape',
  'hollow-square',
  'reception',
  'perimeter',
];

const roomFields = {
  shape: { type: 'string', enum: ROOM_SHAPES, description: 'Default rectangle' },
  widthFt: num('Room width (left to right) in feet'),
  depthFt: num('Room depth (front to back) in feet'),
  diameterFt: num('Circle rooms only'),
  cornerRadiusFt: num('Rounded rooms only'),
  notchWidthFt: num('L- and U-shaped rooms: width of the cut-out'),
  notchDepthFt: num('L- and U-shaped rooms: depth of the cut-out'),
};

/**
 * Every tool an assistant can call.
 *
 * Descriptions are written for a model that has never seen the app: they say
 * what the tool does on screen, the unit, and which tool to reach for next.
 */
export const AGENT_TOOLS: AgentToolDefinition[] = [
  {
    name: 'get_plan',
    description:
      'Read the plan open in Groundplan: file, room size, what is on it, and object ids. ' +
      'All positions are FEET from the top-left corner of the room as seen on screen (x right, y down). ' +
      'The front of the room (stage end, where seating faces) is the BOTTOM wall, y = room depth. ' +
      'Call this first. Every edit already reports what it changed, so call it again only to look around.',
    inputSchema: {
      type: 'object',
      properties: {
        nameContains: str('Only list objects whose name contains this (case-insensitive)'),
        nearXFt: num('With nearYFt: only list objects within radiusFt of this point'),
        nearYFt: num('With nearXFt: only list objects within radiusFt of this point'),
        radiusFt: num('Search radius for nearXFt/nearYFt (default 5)'),
        limit: num('Most objects to list (default 150)'),
      },
    },
  },
  {
    name: 'get_plan_image',
    description:
      'A PNG screenshot of the Groundplan window as the user sees it. Use it to check your drawing looks right.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'new_plan',
    description:
      'Start a new plan with a room already drawn, saved under Documents/Groundplan. ' +
      'If the open plan has unsaved changes the user is asked first.',
    inputSchema: {
      type: 'object',
      properties: {
        name: str('Plan and room name, e.g. "Grand Ballroom"'),
        ...roomFields,
        ceilingFt: num('Ceiling height in feet (optional)'),
      },
      required: ['name'],
    },
  },
  {
    name: 'open_plan',
    description: 'Open an existing .rv4 plan file by its full path.',
    inputSchema: { type: 'object', properties: { path: str('Full path to the .rv4 file') }, required: ['path'] },
  },
  {
    name: 'open_plan_beside',
    description:
      'Open a second plan in its own window beside the current one (the screen splits left/right), so two plans ' +
      'can be worked on side by side. Give a full .rv4 path, or leave it out for an empty window. Your later calls ' +
      'go to the new window until you call use_window.',
    inputSchema: { type: 'object', properties: { path: str('Full path to the .rv4 file (optional)') } },
  },
  {
    name: 'list_windows',
    description:
      'List the open plan windows: windowId, which plan each shows, unsaved changes, and which one your calls go to.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'use_window',
    description:
      'Send your later calls to another plan window (from list_windows). Copy items in one window with the app, ' +
      'then use_window and paste to move work between plans.',
    inputSchema: { type: 'object', properties: { windowId: num('windowId from list_windows') }, required: ['windowId'] },
  },
  {
    name: 'set_room',
    description:
      'Redraw the room outline on the open plan as a standard shape (rectangle, rounded, circle, stadium, L or U).',
    inputSchema: { type: 'object', properties: roomFields },
  },
  {
    name: 'set_room_outline',
    description:
      'Redraw the room outline as any polygon. Give the corners in order, in feet, as you would walk the walls. ' +
      'The outline is centred on the sheet, so later positions are measured from its new top-left corner.',
    inputSchema: {
      type: 'object',
      properties: {
        points: {
          type: 'array',
          items: {
            type: 'object',
            properties: { xFt: { type: 'number' }, yFt: { type: 'number' } },
            required: ['xFt', 'yFt'],
          },
          description: 'At least three corners',
        },
      },
      required: ['points'],
    },
  },
  {
    name: 'search_library',
    description:
      'Search the equipment and shape library (chairs, tables, doors, staging, AV, lighting, decor). ' +
      'Returns names and sizes to pass to place_items or fill_seating.',
    inputSchema: {
      type: 'object',
      properties: { query: str('Words to look for, e.g. "60in round", "double door", "8x4 riser"'), limit: num('Default 25') },
      required: ['query'],
    },
  },
  {
    name: 'place_items',
    description:
      'Place one or more library items by name at positions in feet (the centre of each item). ' +
      'Doors and windows snap to the nearest wall and turn to face it. Unknown names are drawn as a labelled box at the size given. ' +
      'Each item is one Undo step in the app.',
    inputSchema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          maxItems: 200,
          items: {
            type: 'object',
            properties: {
              name: str('Library name from search_library, or a description like "6ft banquet table"'),
              xFt: { type: 'number' },
              yFt: { type: 'number' },
              rotationDeg: num('Clockwise; optional'),
            },
            required: ['name', 'xFt', 'yFt'],
          },
        },
      },
      required: ['items'],
    },
  },
  {
    name: 'fill_seating',
    description:
      'Lay out a whole seating plan in the room the way the Room panel does: theatre rows, banquet rounds, classroom, ' +
      'cabaret and so on, kept clear of walls and the front. Choose chair (and table, for table styles) from search_library. ' +
      'Use maxSeats or a table count via seatsPerTable to hit a target, e.g. 20 rounds of 10 = maxSeats 200, seatsPerTable 10.',
    inputSchema: {
      type: 'object',
      properties: {
        style: { type: 'string', enum: SEATING_STYLES },
        chair: str('Chair name from search_library'),
        table: str('Table name, for banquet, cabaret, crescent, schoolroom, conference, u-shape, hollow-square, reception'),
        seatsPerTable: num('Chairs at each table'),
        maxSeats: num('Stop once this many seats are placed'),
        frontClearanceFt: num('Gap between the front wall/stage and the first row'),
        sideClearanceFt: num('Gap along the side walls'),
        rearClearanceFt: num('Gap along the back wall'),
        aisleFt: num('Aisle width between blocks'),
        centreAisleFt: num('Centre aisle width (0 for none)'),
        add: { type: 'boolean', description: 'Add as another section instead of replacing existing managed seating' },
      },
      required: ['style', 'chair'],
    },
  },
  {
    name: 'add_stage',
    description:
      'Build a stage from stock decks with stairs. x is the centre of the stage; y is the edge that sits against the front wall, ' +
      'and the stage extends up the screen from there. To put it against the front (bottom) wall use yFt = room depth.',
    inputSchema: {
      type: 'object',
      properties: {
        xFt: num('Centre, left to right'),
        yFt: num('Edge against the front wall; room depth = flush with the bottom wall'),
        widthFt: { type: 'number' },
        depthFt: { type: 'number' },
        heightIn: num('Deck height in inches (default 24)'),
        stairs: {
          type: 'array',
          items: { type: 'string', enum: ['front', 'back', 'left', 'right'] },
          description: 'Default front',
        },
      },
      required: ['xFt', 'yFt', 'widthFt', 'depthFt'],
    },
  },
  {
    name: 'add_label',
    description: 'Write text on the plan, e.g. a room name, "Air wall", "Registration".',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' }, xFt: { type: 'number' }, yFt: { type: 'number' } },
      required: ['text', 'xFt', 'yFt'],
    },
  },
  {
    name: 'draw',
    description:
      'Draw a line, rectangle or ellipse between two points in feet. Lines are good for air walls and partitions; ' +
      'rectangles for areas like a dance floor outline.',
    inputSchema: {
      type: 'object',
      properties: {
        shape: { type: 'string', enum: ['line', 'rect', 'ellipse'] },
        x1Ft: { type: 'number' },
        y1Ft: { type: 'number' },
        x2Ft: { type: 'number' },
        y2Ft: { type: 'number' },
      },
      required: ['shape', 'x1Ft', 'y1Ft', 'x2Ft', 'y2Ft'],
    },
  },
  {
    name: 'add_dimension',
    description: 'Add a measured dimension line between two points in feet.',
    inputSchema: {
      type: 'object',
      properties: {
        x1Ft: { type: 'number' },
        y1Ft: { type: 'number' },
        x2Ft: { type: 'number' },
        y2Ft: { type: 'number' },
      },
      required: ['x1Ft', 'y1Ft', 'x2Ft', 'y2Ft'],
    },
  },
  {
    name: 'set_object',
    description:
      'Set one object exactly, the way the Properties panel does: its centre (xFt, yFt), its facing ' +
      '(rotationDeg, absolute, clockwise), its size (widthFt, depthFt) or its name. Give only what should change.',
    inputSchema: {
      type: 'object',
      properties: {
        id: num('Object id from get_plan'),
        xFt: num('Centre, feet from the left wall'),
        yFt: num('Centre, feet down from the top wall'),
        rotationDeg: num('Absolute facing in degrees, clockwise'),
        widthFt: num('New width in feet (give depthFt too)'),
        depthFt: num('New depth in feet (give widthFt too)'),
        name: str('New name for a shape'),
      },
      required: ['id'],
    },
  },
  {
    name: 'edit_text',
    description:
      'Change a text label (id from get_plan or add_label): its wording, size in points, bold, italic, underline, ' +
      'or rotation (absolute degrees, e.g. 90 to run it up a wall).',
    inputSchema: {
      type: 'object',
      properties: {
        id: num('Label id'),
        text: str('New wording'),
        sizePt: num('Font size in points'),
        bold: { type: 'boolean' },
        italic: { type: 'boolean' },
        underline: { type: 'boolean' },
        rotationDeg: num('Absolute rotation in degrees'),
      },
      required: ['id'],
    },
  },
  {
    name: 'add_cable_run',
    description:
      'Draw a cable run through two or more points in feet, like the Power run and Signal run tools. ' +
      'kind is power (default), audio, video, network, fiber or dmx.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['power', 'audio', 'video', 'network', 'fiber', 'dmx'] },
        name: str('Label for the run, e.g. "Power run" or "Signal run"'),
        points: {
          type: 'array',
          items: { type: 'object', properties: { xFt: { type: 'number' }, yFt: { type: 'number' } }, required: ['xFt', 'yFt'] },
        },
      },
      required: ['points'],
    },
  },
  {
    name: 'move_objects',
    description: 'Move objects by a distance in feet (positive x moves right, positive y moves down the screen).',
    inputSchema: {
      type: 'object',
      properties: { ids, dxFt: { type: 'number' }, dyFt: { type: 'number' } },
      required: ['ids', 'dxFt', 'dyFt'],
    },
  },
  {
    name: 'rotate_objects',
    description: 'Rotate each object about its own centre, clockwise, in degrees.',
    inputSchema: {
      type: 'object',
      properties: { ids, degrees: { type: 'number' } },
      required: ['ids', 'degrees'],
    },
  },
  {
    name: 'duplicate_objects',
    description: 'Copy objects, offset by a distance in feet. Returns the new ids.',
    inputSchema: {
      type: 'object',
      properties: { ids, dxFt: { type: 'number' }, dyFt: { type: 'number' } },
      required: ['ids', 'dxFt', 'dyFt'],
    },
  },
  {
    name: 'array_grid',
    description:
      'Repeat one object in a grid of columns × rows (including the original). Gaps are the space between copies in feet; omit for a tight grid.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number' },
        columns: { type: 'number' },
        rows: { type: 'number' },
        gapXFt: { type: 'number' },
        gapYFt: { type: 'number' },
      },
      required: ['id', 'columns', 'rows'],
    },
  },
  {
    name: 'copy_objects',
    description:
      'Copy objects (ids from get_plan) to the clipboard that every Groundplan window shares, ready to paste into ' +
      'this plan or another one (see use_window).',
    inputSchema: { type: 'object', properties: { ids }, required: ['ids'] },
  },
  {
    name: 'paste_objects',
    description:
      'Paste what copy_objects (or the user) copied into the plan your calls go to. Give xFt/yFt to centre the ' +
      'pasted items on that spot, in feet from the room\'s top-left; leave them out to paste just offset from the copy.',
    inputSchema: { type: 'object', properties: { xFt: num('Feet from the left wall'), yFt: num('Feet down from the top wall') } },
  },
  {
    name: 'delete_objects',
    description: 'Remove objects from the plan (ids from get_plan). The user can undo this.',
    inputSchema: { type: 'object', properties: { ids }, required: ['ids'] },
  },
  {
    name: 'undo',
    description: 'Undo the last change in Groundplan, exactly like pressing Undo. Pass steps to undo several.',
    inputSchema: { type: 'object', properties: { steps: num('Default 1, at most 50') } },
  },
  {
    name: 'redo',
    description: 'Redo the last change that undo took back, exactly like pressing Redo.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'read_pdf_plan',
    description:
      'Read a venue floor plan PDF without changing anything: page count, whether the page is drawn lines or only a picture, ' +
      'and, for drawn plans, the room size, scale (from its dimension labels), airwalls, round tables with seat counts, stages ' +
      'and screens, in feet. A picture page needs roomPoints (where the room is) and roomWidthFt (one real length) to be read.',
    inputSchema: {
      type: 'object',
      properties: {
        path: str('Absolute path to the .pdf on this computer'),
        page: num('Page number, from 1 (default 1)'),
        roomPoints: {
          type: 'array',
          description:
            'For a picture page, or to pick a different room: points inside the room, as percentages of the page ' +
            'from its top-left corner. Two points either side of an airwall join both halves.',
          items: {
            type: 'object',
            properties: { xPct: num('0 = left edge, 100 = right edge'), yPct: num('0 = top edge, 100 = bottom edge') },
            required: ['xPct', 'yPct'],
          },
        },
        roomWidthFt: num('The room’s real width, left to right on the page; sets the scale when the page has no dimension labels'),
      },
      required: ['path'],
    },
  },
  {
    name: 'build_from_pdf',
    description:
      'Build a plan from a venue floor plan PDF, the same as File → Build Plan from PDF: walls from the room outline at true ' +
      'size, the PDF locked underneath, airwall lines, and the tables, chairs and stage drawn on it. Opens a new plan unless ' +
      'intoOpenPlan is true. Call read_pdf_plan first to check what will be built.',
    inputSchema: {
      type: 'object',
      properties: {
        path: str('Absolute path to the .pdf on this computer'),
        page: num('Page number, from 1 (default 1)'),
        roomPoints: {
          type: 'array',
          items: {
            type: 'object',
            properties: { xPct: { type: 'number' }, yPct: { type: 'number' } },
            required: ['xPct', 'yPct'],
          },
        },
        roomWidthFt: { type: 'number' },
        name: str('Plan name (default: the room name on the page, or the file name)'),
        intoOpenPlan: { type: 'boolean', description: 'Replace the open plan’s room instead of starting a new plan' },
        underlay: { type: 'boolean', description: 'Place the PDF underneath (default true)' },
        furniture: { type: 'boolean', description: 'Tables, chairs and stages from the drawing (default true)' },
        screens: { type: 'boolean', description: 'Screens named on the page, e.g. "9 x 16 SCREEN" (default false)' },
      },
      required: ['path'],
    },
  },
  {
    name: 'save_plan',
    description: 'Save the open plan to its file on disk. Ask the user before saving over a plan they opened.',
    inputSchema: { type: 'object', properties: {} },
  },
];

export function isAgentTool(name: string): boolean {
  return AGENT_TOOLS.some((tool) => tool.name === name);
}

/** Where Electron keeps user data for this app, for both builds. */
export function bridgeFileCandidates(): string[] {
  const env = process.env.GROUNDPLAN_BRIDGE_FILE;
  if (env) return [env];
  const home = homedir();
  const appData =
    process.platform === 'darwin'
      ? join(home, 'Library', 'Application Support')
      : process.platform === 'win32'
        ? process.env.APPDATA || join(home, 'AppData', 'Roaming')
        : process.env.XDG_CONFIG_HOME || join(home, '.config');
  return [
    join(appData, 'Groundplan', BRIDGE_FILE_NAME),
    join(appData, 'groundplan-development', BRIDGE_FILE_NAME),
  ];
}

/** The newest bridge file that parses, or null when Groundplan is not listening. */
export function readBridgeInfo(candidates = bridgeFileCandidates()): BridgeInfo | null {
  let best: { info: BridgeInfo; mtime: number } | null = null;
  for (const path of candidates) {
    try {
      if (!existsSync(path)) continue;
      const info = JSON.parse(readFileSync(path, 'utf8')) as BridgeInfo;
      if (info?.format !== 'groundplan-agent-bridge' || !Number.isInteger(info.port) || !info.token) continue;
      const mtime = statSync(path).mtimeMs;
      if (!best || mtime > best.mtime) best = { info, mtime };
    } catch {
      // A half-written or stale file is the same as no file.
    }
  }
  return best?.info ?? null;
}

export const NOT_LISTENING =
  'Groundplan is not accepting AI assistants right now. Ask the user to open Groundplan and turn on ' +
  'Settings → AI assistants → "Let an AI assistant on this computer draw in Groundplan", then try again.';

export const feetToUnits = (feet: unknown): number => Math.round(Number(feet) * UNITS_PER_FOOT);
export const unitsToFeet = (units: number): number => Math.round((units / UNITS_PER_FOOT) * 100) / 100;
