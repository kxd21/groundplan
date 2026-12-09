/**
 * Writes the Stream Deck plugin's manifest and button art from the one list
 * of control-surface buttons (src/shell/control-surface.ts).
 *
 *   npm run make:stream-deck            rewrite resources/stream-deck/…
 *   npm run make:stream-deck -- --check fail if the committed files are stale
 *   npm run pack:stream-deck            also zip VenueDraft.streamDeckPlugin into release/
 *
 * Art follows the app: black keys, white line icons, the accent blue only as a
 * thin mark so a VenueDraft key is recognisable among other apps' keys.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { CONTROL_CONTEXTS, CONTROL_SURFACE_ACTIONS, type ControlContext } from '../src/shell/control-surface.js';
import { buildStreamDeckPlugin, profilePageFolder, zip } from '../src/main/stream-deck.js';

const root = join(__dirname, '..');
const pluginDir = join(root, 'resources', 'stream-deck', 'com.groundplan.controls.sdPlugin');
const check = process.argv.includes('--check');
const pack = process.argv.includes('--pack');

/** 24×24 line icons (stroke, round caps), drawn for this plugin. */
const GLYPHS: Record<string, string[]> = {
  'new-plan': [
    'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z',
    'M14 2v4a2 2 0 0 0 2 2h4',
    'M9 15h6',
    'M12 18v-6',
  ],
  hand: [
    'M18 11V6a2 2 0 0 0-4 0',
    'M14 10V4a2 2 0 0 0-4 0v2',
    'M10 10.5V6a2 2 0 0 0-4 0v8',
    'M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15',
  ],
  rotate: ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
  'rotate-left': ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5'],
  export: ['M12 15V3', 'M7 8l5-5 5 5', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4'],
  'export-dxf': ['M12 15V3', 'M7 8l5-5 5 5', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 18h10'],
  'new-asset': [
    'M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z',
    'M12 22V12',
    'M3.29 7 12 12l8.71-5',
  ],
  calculator: [
    'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z',
    'M8 6h8',
    'M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h.01M16 19h.01',
  ],
  select: ['M4 4l7.07 17 2.51-7.39L21 11.07z'],
  undo: ['M9 14 4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11'],
  redo: ['m15 14 5-5-5-5', 'M20 9H9.5a5.5 5.5 0 0 0 0 11H13'],
  fit: [
    'M8 3H5a2 2 0 0 0-2 2v3',
    'M21 8V5a2 2 0 0 0-2-2h-3',
    'M3 16v3a2 2 0 0 0 2 2h3',
    'M16 21h3a2 2 0 0 0 2-2v-3',
  ],
  save: [
    'M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
    'M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7',
    'M7 3v4a1 1 0 0 0 1 1h7',
  ],
  'place-gear': ['M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z', 'M12 10a4 4 0 1 0 0 8a4 4 0 1 0 0-8z', 'M12 6h.01'],
  'open-plan': [
    'M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2',
  ],
  palette: ['M11 3a8 8 0 1 0 0 16a8 8 0 1 0 0-16z', 'm21 21-4.3-4.3'],
  'rotate-15': ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5', 'M12 12l4-2'],
  'rotate-left-15': ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M12 12l-4-2'],
  duplicate: ['M8 8h12v12H8z', 'M4 16V4h12'],
  'flip-h': ['M12 3v18', 'M8 7 3 12l5 5', 'M16 7l5 5-5 5'],
  'flip-v': ['M3 12h18', 'M7 8l5-5 5 5', 'M7 16l5 5 5-5'],
  'to-front': ['M4 4h10v10H4z', 'M10 10h10v10H10z', 'M10 4v0'],
  'to-back': ['M10 10h10v10H10z', 'M4 4h10v10H4z'],
  group: ['M3 3h7v7H3z', 'M14 14h7v7h-7z', 'M10 6h4v4', 'M6 10v4h4'],
  ungroup: ['M3 3h7v7H3z', 'M14 14h7v7h-7z'],
  'nudge-up': ['M12 19V5', 'M5 12l7-7 7 7'],
  'nudge-down': ['M12 5v14', 'M19 12l-7 7-7-7'],
  'nudge-left': ['M19 12H5', 'M12 19l-7-7 7-7'],
  'nudge-right': ['M5 12h14', 'M12 5l7 7-7 7'],
  'nudge-big-up': ['M12 21V7', 'M5 14l7-7 7 7', 'M5 3h14'],
  'nudge-big-down': ['M12 3v14', 'M19 10l-7 7-7-7', 'M5 21h14'],
  'nudge-big-left': ['M21 12H7', 'M14 19l-7-7 7-7', 'M3 5v14'],
  'nudge-big-right': ['M3 12h14', 'M10 5l7 7-7 7', 'M21 5v14'],
  deselect: ['M20 6 9 17l-5-5'],
  'wall-push': ['M4 3v18', 'M10 12h10', 'M16 8l4 4-4 4'],
  'wall-length': ['M3 12h18', 'M7 8l-4 4 4 4', 'M17 8l4 4-4 4'],
  'wall-curve': ['M4 18Q12 2 20 18'],
  'wall-out': ['M3 20h18', 'M12 4v12', 'M6 10h12'],
  'wall-in': ['M3 20h18', 'M6 10h12'],
  'wall-next': ['M3 20h18', 'M9 15l6-5-6-5'],
  'wall-prev': ['M3 20h18', 'M15 15l-6-5 6-5'],
  'edit-room': ['M3 3h18v18H3z', 'M3 12h7', 'M14 3v6'],
  'zoom-in': ['M11 3a8 8 0 1 0 0 16a8 8 0 1 0 0-16z', 'm21 21-4.3-4.3', 'M11 8v6', 'M8 11h6'],
  'zoom-out': ['M11 3a8 8 0 1 0 0 16a8 8 0 1 0 0-16z', 'm21 21-4.3-4.3', 'M8 11h6'],
  'view-left': ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M9 9h6v6H9z'],
  'view-right': ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5', 'M9 9h6v6H9z'],
  'view-north': ['M12 2l5 11h-10z', 'M12 13v9'],
  'view-3d': [
    'M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z',
    'M12 22V12',
    'M3.29 7 12 12l8.71-5',
  ],
  'view-top': ['M4 4h16v16H4z', 'M4 12h16', 'M12 4v16'],
  grid: ['M3 3h18v18H3z', 'M9 3v18', 'M15 3v18', 'M3 9h18', 'M3 15h18'],
  snap: ['M6 3v8a6 6 0 0 0 12 0V3', 'M6 7h4', 'M14 7h4'],
  'num-backspace': ['M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z', 'M18 9l-6 6', 'M12 9l6 6'],
  'num-enter': ['M9 10l-5 5 5 5', 'M20 4v7a4 4 0 0 1-4 4H4'],
  'num-tab': ['M3 12h14', 'M13 8l4 4-4 4', 'M21 6v12'],
};

/** Keys that show their title large instead of a glyph: the number pad. */
function isTextKey(key: string): boolean {
  return key.startsWith('num-') && !GLYPHS[key];
}

/** A plain key face for the number pad: Stream Deck draws the digit as a big title. */
function textKeyImage(): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#232327"/><stop offset="1" stop-color="#0b0b0d"/></linearGradient></defs>` +
    `<rect width="144" height="144" fill="url(#g)"/>` +
    `<rect x="62" y="8" width="20" height="4" rx="2" fill="#5e5ce6"/>` +
    `</svg>\n`
  );
}

/** Title styling: big and centred for the number pad, small under the glyph otherwise. */
function titleStyle(key: string): { FontSize: number; TitleAlignment: string } {
  return isTextKey(key) ? { FontSize: 30, TitleAlignment: 'middle' } : { FontSize: 12, TitleAlignment: 'bottom' };
}

/** The plan mark from the app icon, as a white line icon. */
const MARK = ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M7.6 15.6V8.6h5.8v7', 'M13.4 12h3.3'];

const ACCENT = '#0a84ff';

function paths(d: string[], width: number): string {
  return d
    .map(
      (path) =>
        `<path d="${path}" fill="none" stroke="#ffffff" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join('');
}

/** Monochrome white on transparent: the Stream Deck action list draws these. */
function listIcon(d: string[]): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24">${paths(d, 2)}</svg>\n`;
}

/** The key face: 144×144, glyph in the upper part, title drawn by Stream Deck below. */
function keyImage(d: string[]): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#232327"/><stop offset="1" stop-color="#0b0b0d"/></linearGradient></defs>` +
    `<rect width="144" height="144" fill="url(#g)"/>` +
    `<rect x="62" y="8" width="20" height="4" rx="2" fill="${ACCENT}"/>` +
    `<g transform="translate(50 22) scale(1.8333)">${paths(d, 1.9)}</g>` +
    `</svg>\n`
  );
}

/**
 * Ready-made "VenueDraft" profiles, one per Stream Deck size. The plugin
 * switches the deck to the one that fits when VenueDraft starts, and back
 * when it quits. People can still rearrange the keys (not read-only).
 *
 * Format copied from profiles Elgato's own plugins bundle (Stream Deck 6.5+:
 * profile Version 2.0, one page, "col,row" keys, Image "" = the plugin's art).
 */
interface ProfilePage {
  /** Rows of button keys (control-surface keys); '' leaves a key empty. */
  rows: string[][];
  /** Fixed id so the generated file is the same every time. */
  id: string;
}

interface ProfileLayout {
  /** File name under profiles/, without .streamDeckProfile; also the switchToProfile name. */
  name: string;
  /** Stream Deck device type: 0 Stream Deck (15 keys), 1 Mini, 2 XL. */
  deviceType: number;
  /** Device model code Stream Deck writes for that size. */
  model: string;
  /**
   * One page per thing the person can be doing, in CONTROL_CONTEXTS order
   * (main, item, wall, view, numbers): the plugin shows page N for context N.
   */
  pages: Record<ControlContext, ProfilePage>;
  /** Fixed id so the generated file is the same every time. */
  profileId: string;
}

// 1.4.1 profiles have a page for each context, so they carry new names: a
// deck that has the one-page "Groundplan" profiles imports these beside them
// (one "Install Profile(s)" prompt); the old ones can be deleted.
const PROFILE_LAYOUTS: ProfileLayout[] = [
  {
    name: 'VenueDraft XL',
    deviceType: 2,
    model: '20GAT9901',
    profileId: '3D8A61F2-5B0C-4E97-A1D3-7C42E9B05F18',
    pages: {
      main: {
        id: '5a6e2c41-8d3b-4f07-9e1a-c2b47d90e316',
        rows: [
          ['new-plan', 'open-plan', 'save', 'export', 'export-dxf', 'new-asset', 'place-gear', 'palette'],
          ['select', 'hand', 'rotate-left', 'rotate', 'undo', 'redo', 'fit', 'calculator'],
          ['zoom-out', 'zoom-in', 'view-left', 'view-right', 'view-north', 'view-3d', 'view-top', 'edit-room'],
          ['grid', 'snap', '', '', '', '', '', ''],
        ],
      },
      item: {
        id: '6b7f3d52-9e4c-4018-8f2b-d3c58ea1f427',
        rows: [
          ['rotate-left', 'rotate', 'rotate-left-15', 'rotate-15', 'flip-h', 'flip-v', 'duplicate', 'deselect'],
          ['', 'nudge-up', '', '', '', 'nudge-big-up', '', 'to-front'],
          ['nudge-left', 'nudge-down', 'nudge-right', '', 'nudge-big-left', 'nudge-big-down', 'nudge-big-right', 'to-back'],
          ['undo', 'redo', 'group', 'ungroup', 'zoom-out', 'zoom-in', 'fit', 'select'],
        ],
      },
      wall: {
        id: '7c804e63-af5d-4129-902c-e4d69fb20538',
        rows: [
          ['wall-push', 'wall-length', 'wall-curve', '', 'wall-prev', 'wall-next', '', 'deselect'],
          ['wall-in', 'wall-out', '', '', '', 'nudge-up', '', 'edit-room'],
          ['', '', '', '', 'nudge-left', 'nudge-down', 'nudge-right', ''],
          ['undo', 'redo', 'zoom-out', 'zoom-in', 'fit', 'view-left', 'view-right', 'view-north'],
        ],
      },
      view: {
        id: '8d915f74-b06e-423a-a13d-f57a0ac31649',
        rows: [
          ['zoom-out', 'zoom-in', 'fit', 'view-north', 'view-left', 'view-right', 'view-3d', 'view-top'],
          ['hand', 'select', 'grid', 'snap', '', '', '', ''],
          ['', '', '', '', '', '', '', ''],
          ['undo', 'redo', '', '', '', '', '', 'palette'],
        ],
      },
      numbers: {
        id: '9ea26085-c17f-434b-b24e-a68b1bd4275a',
        rows: [
          ['num-7', 'num-8', 'num-9', 'num-divide', 'num-feet', 'num-inches', 'num-backspace', 'deselect'],
          ['num-4', 'num-5', 'num-6', 'num-times', '', '', 'num-tab', ''],
          ['num-1', 'num-2', 'num-3', 'num-minus', '', '', '', ''],
          ['num-0', 'num-dot', 'num-enter', 'num-plus', '', '', '', ''],
        ],
      },
    },
  },
  {
    name: 'VenueDraft',
    deviceType: 0,
    model: '20GBA9901',
    profileId: '4E9B7203-6C1D-4FA8-B2E4-8D53FA16A029',
    pages: {
      main: {
        id: 'a0b37196-d280-445c-835f-b79c2ce5386b',
        rows: [
          ['new-plan', 'hand', 'rotate', 'export', 'new-asset'],
          ['calculator', 'select', 'undo', 'redo', 'fit'],
          ['save', 'place-gear', 'zoom-out', 'zoom-in', 'palette'],
        ],
      },
      item: {
        id: 'b1c482a7-e391-456d-946a-c8ad3df6497c',
        rows: [
          ['rotate-left', 'nudge-up', 'rotate', 'duplicate', 'deselect'],
          ['nudge-left', 'nudge-down', 'nudge-right', 'flip-h', 'undo'],
          ['rotate-left-15', 'rotate-15', 'to-front', 'to-back', 'redo'],
        ],
      },
      wall: {
        id: 'c2d593b8-f4a2-467e-a57b-d9be4e07508d',
        rows: [
          ['wall-push', 'wall-length', 'wall-curve', 'wall-prev', 'wall-next'],
          ['wall-in', 'wall-out', 'nudge-up', 'undo', 'deselect'],
          ['nudge-left', 'nudge-down', 'nudge-right', 'redo', 'fit'],
        ],
      },
      view: {
        id: 'd3e6a4c9-05b3-478f-b68c-eacf5f18619e',
        rows: [
          ['zoom-out', 'zoom-in', 'fit', 'view-left', 'view-right'],
          ['view-north', 'view-3d', 'view-top', 'grid', 'snap'],
          ['hand', 'select', 'undo', 'redo', 'palette'],
        ],
      },
      numbers: {
        id: 'e4f7b5da-16c4-48a0-879d-fbd06029720f',
        rows: [
          ['num-7', 'num-8', 'num-9', 'num-backspace', 'deselect'],
          ['num-4', 'num-5', 'num-6', 'num-dot', 'num-enter'],
          ['num-1', 'num-2', 'num-3', 'num-0', 'num-tab'],
        ],
      },
    },
  },
  {
    name: 'VenueDraft Mini',
    deviceType: 1,
    model: '20GAI9901',
    profileId: '5FAC8314-7D2E-40B9-83F5-9E64AB27B13A',
    pages: {
      main: { id: 'f508c6eb-27d5-49b1-98ae-0ce1713a8320', rows: [['new-plan', 'hand', 'rotate'], ['export', 'new-asset', 'calculator']] },
      item: { id: '0619d7fc-38e6-4ac2-a9bf-1df2824b9431', rows: [['rotate-left', 'rotate', 'duplicate'], ['undo', 'redo', 'deselect']] },
      wall: { id: '172ae80d-49f7-4bd3-bac0-2e03935caa42', rows: [['wall-in', 'wall-out', 'wall-next'], ['wall-push', 'wall-length', 'deselect']] },
      view: { id: '283bf91e-5a08-4ce4-8bd1-3f14a46dbb53', rows: [['zoom-out', 'zoom-in', 'fit'], ['view-left', 'view-right', 'hand']] },
      numbers: { id: '394c0a2f-6b19-4df5-9ce2-4025b57ecc64', rows: [['num-1', 'num-2', 'num-3'], ['num-0', 'num-backspace', 'num-enter']] },
    },
  },
];

function pageActions(layout: ProfileLayout, page: ProfilePage): Record<string, unknown> {
  const actions: Record<string, unknown> = {};
  page.rows.forEach((row, y) =>
    row.forEach((key, x) => {
      if (!key) return;
      const action = CONTROL_SURFACE_ACTIONS.find((candidate) => candidate.key === key);
      if (!action) throw new Error(`Profile ${layout.name}: no button ${key}`);
      actions[`${x},${y}`] = {
        Name: action.title.replace('\n', ' '),
        Settings: {},
        State: 0,
        States: [
          {
            FontSize: titleStyle(action.key).FontSize,
            FontUnderline: false,
            Image: '',
            ShowTitle: true,
            Title: action.title,
            TitleAlignment: titleStyle(action.key).TitleAlignment,
            TitleColor: '#ffffff',
          },
        ],
        UUID: `com.groundplan.controls.${action.key}`,
      };
    }),
  );
  return actions;
}

function profileFile(layout: ProfileLayout): Buffer {
  const root = `${layout.profileId}.sdProfile`;
  const json = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8');
  const empty = Buffer.alloc(0);
  const pages = CONTROL_CONTEXTS.map((context) => layout.pages[context]);
  const entries = [
    { name: `${root}/`, data: empty },
    { name: `${root}/Images/`, data: empty },
    {
      name: `${root}/manifest.json`,
      data: json({
        Device: { Model: layout.model, UUID: '' },
        InstalledByPluginUUID: 'com.groundplan.controls',
        Name: layout.name,
        Pages: { Current: pages[0].id, Default: pages[0].id, Pages: pages.map((page) => page.id) },
        PreconfiguredName: layout.name,
        Version: '2.0',
      }),
    },
    { name: `${root}/Profiles/`, data: empty },
  ];
  CONTROL_CONTEXTS.forEach((context) => {
    const page = layout.pages[context];
    const folder = `${root}/Profiles/${profilePageFolder(page.id)}`;
    entries.push(
      { name: `${folder}/`, data: empty },
      { name: `${folder}/Images/`, data: empty },
      {
        name: `${folder}/manifest.json`,
        data: json({
          Controllers: [{ Actions: pageActions(layout, page), Type: 'Keypad' }],
          Icon: '',
          Name: context === 'main' ? '' : context[0].toUpperCase() + context.slice(1),
        }),
      },
    );
  });
  return zip(entries);
}

function manifest(): Record<string, unknown> {
  return {
    $schema: 'https://schemas.elgato.com/streamdeck/plugins/manifest.json',
    UUID: 'com.groundplan.controls',
    Name: 'VenueDraft',
    Version: '1.0.0.0',
    Author: 'VenueDraft',
    Description:
      'Shortcut buttons for VenueDraft event floor plans: new plan, hand tool, quick rotate, export, new asset, quick calculator and more.',
    Category: 'VenueDraft',
    CategoryIcon: 'imgs/plugin/category',
    Icon: 'imgs/plugin/icon',
    CodePath: 'bin/plugin.js',
    SDKVersion: 2,
    Software: { MinimumVersion: '6.6' },
    Nodejs: { Version: '20' },
    OS: [
      { Platform: 'mac', MinimumVersion: '12' },
      { Platform: 'windows', MinimumVersion: '10' },
    ],
    // Stream Deck tells the plugin when VenueDraft starts and quits, so it can
    // bring up the VenueDraft profile.
    // Groundplan.exe is the program name before 1.4, for copies not yet updated.
    ApplicationsToMonitor: { mac: ['com.groundplan.app'], windows: ['VenueDraft.exe', 'Groundplan.exe'] },
    Profiles: PROFILE_LAYOUTS.map((layout) => ({
      Name: `profiles/${layout.name}`,
      DeviceType: layout.deviceType,
      Readonly: false,
      DontAutoSwitchWhenInstalled: true,
      AutoInstall: true,
    })),
    Actions: CONTROL_SURFACE_ACTIONS.map((action) => ({
      UUID: `com.groundplan.controls.${action.key}`,
      Name: action.title.replace('\n', ' '),
      Tooltip: action.tooltip,
      Icon: `imgs/actions/${action.key}`,
      Controllers: ['Keypad'],
      SupportedInMultiActions: true,
      States: [
        {
          Image: `imgs/actions/${action.key}-key`,
          Title: action.title,
          ShowTitle: true,
          ...titleStyle(action.key),
          TitleColor: '#ffffff',
        },
      ],
    })),
  };
}

const files = new Map<string, string>();
files.set('manifest.json', JSON.stringify(manifest(), null, 2) + '\n');
files.set('imgs/plugin/category.svg', listIcon(MARK).replace('width="20" height="20"', 'width="28" height="28"'));
for (const action of CONTROL_SURFACE_ACTIONS) {
  if (isTextKey(action.key)) {
    files.set(`imgs/actions/${action.key}.svg`, listIcon(GLYPHS.calculator!));
    files.set(`imgs/actions/${action.key}-key.svg`, textKeyImage());
    continue;
  }
  const glyph = GLYPHS[action.key];
  if (!glyph) throw new Error(`No Stream Deck icon for ${action.key}`);
  files.set(`imgs/actions/${action.key}.svg`, listIcon(glyph));
  files.set(`imgs/actions/${action.key}-key.svg`, keyImage(glyph));
}

let stale = 0;
for (const [name, text] of files) {
  const target = join(pluginDir, name);
  // Windows checkouts may turn LF into CRLF; that is not a stale file.
  const current = existsSync(target) ? readFileSync(target, 'utf8').replace(/\r\n/g, '\n') : null;
  if (current === text) continue;
  stale++;
  if (check) {
    console.error(`stale: ${name}`);
    continue;
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
}

for (const layout of PROFILE_LAYOUTS) {
  const name = `profiles/${layout.name}.streamDeckProfile`;
  const target = join(pluginDir, name);
  const data = profileFile(layout);
  if (existsSync(target) && readFileSync(target).equals(data)) continue;
  stale++;
  if (check) {
    console.error(`stale: ${name}`);
    continue;
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
}

// The plugin's own icon must be PNG; the app icon already exists at both sizes.
for (const [from, to] of [
  ['icon_256x256.png', 'icon.png'],
  ['icon_256x256@2x.png', 'icon@2x.png'],
] as const) {
  const target = join(pluginDir, 'imgs', 'plugin', to);
  const source = join(root, 'build', 'icon.iconset', from);
  const same = existsSync(target) && readFileSync(target).equals(readFileSync(source));
  if (same) continue;
  stale++;
  if (check) console.error(`stale: imgs/plugin/${to}`);
  else copyFileSync(source, target);
}

if (check && stale) {
  console.error('Run `npm run make:stream-deck` and commit the result.');
  process.exit(1);
}
console.log(check ? 'Stream Deck plugin files are current.' : `Stream Deck plugin: ${stale} file(s) written.`);

if (pack) {
  const version = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version;
  void buildStreamDeckPlugin(pluginDir, join(root, 'release'), version).then((file) => console.log(`Packed ${file}`));
}
