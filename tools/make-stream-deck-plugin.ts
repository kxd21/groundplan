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

import { CONTROL_SURFACE_ACTIONS } from '../src/shell/control-surface.js';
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
};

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
interface ProfileLayout {
  /** File name under profiles/, without .streamDeckProfile; also the switchToProfile name. */
  name: string;
  /** Stream Deck device type: 0 Stream Deck (15 keys), 1 Mini, 2 XL. */
  deviceType: number;
  /** Device model code Stream Deck writes for that size. */
  model: string;
  /** Rows of button keys (control-surface keys); '' leaves a key empty. */
  rows: string[][];
  /** Fixed ids so the generated file is the same every time. */
  profileId: string;
  pageId: string;
}

// Profile names keep the app's old name (Groundplan, before 1.4): Stream Deck
// files profiles by name, so a new name would import a second copy of each on
// decks that already have them, behind another "Install Profile(s)" prompt.
const PROFILE_LAYOUTS: ProfileLayout[] = [
  {
    name: 'Groundplan XL',
    deviceType: 2,
    model: '20GAT9901',
    rows: [
      ['new-plan', 'hand', 'rotate', 'rotate-left', 'export', 'new-asset', 'calculator', 'palette'],
      ['select', 'undo', 'redo', 'fit', 'save', 'place-gear', 'export-dxf', 'open-plan'],
    ],
    profileId: '6F1C2B7E-3A41-4C2D-9B6E-0D5A8E1F4C21',
    pageId: '2b0f7c9e-5d1a-4e3b-8c6f-91a4d7e2b305',
  },
  {
    name: 'Groundplan',
    deviceType: 0,
    model: '20GBA9901',
    rows: [
      ['new-plan', 'hand', 'rotate', 'export', 'new-asset'],
      ['calculator', 'select', 'undo', 'redo', 'fit'],
      ['save', 'place-gear', 'rotate-left', 'export-dxf', 'palette'],
    ],
    profileId: '9A3E5D10-7B2C-4F61-A8D4-3C7E1B9F0A52',
    pageId: '7e4d1a2b-9c3f-4b8e-a1d6-5f2c8e0b9a47',
  },
  {
    name: 'Groundplan Mini',
    deviceType: 1,
    model: '20GAI9901',
    rows: [
      ['new-plan', 'hand', 'rotate'],
      ['export', 'new-asset', 'calculator'],
    ],
    profileId: 'C4B2E8F1-0D6A-4E39-B7C5-2A9F1E6D3B84',
    pageId: 'd3a9e6b1-2f7c-4a0d-9e5b-8c1f4a7d2e60',
  },
];

function profileFile(layout: ProfileLayout): Buffer {
  const actions: Record<string, unknown> = {};
  layout.rows.forEach((row, y) =>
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
            FontSize: 12,
            FontUnderline: false,
            Image: '',
            ShowTitle: true,
            Title: action.title,
            TitleAlignment: 'bottom',
            TitleColor: '#ffffff',
          },
        ],
        UUID: `com.groundplan.controls.${action.key}`,
      };
    }),
  );
  const root = `${layout.profileId}.sdProfile`;
  const json = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8');
  const empty = Buffer.alloc(0);
  return zip([
    { name: `${root}/`, data: empty },
    { name: `${root}/Images/`, data: empty },
    {
      name: `${root}/manifest.json`,
      data: json({
        Device: { Model: layout.model, UUID: '' },
        InstalledByPluginUUID: 'com.groundplan.controls',
        Name: layout.name,
        Pages: { Current: layout.pageId, Default: layout.pageId, Pages: [layout.pageId] },
        PreconfiguredName: layout.name,
        Version: '2.0',
      }),
    },
    { name: `${root}/Profiles/`, data: empty },
    { name: `${root}/Profiles/${profilePageFolder(layout.pageId)}/`, data: empty },
    { name: `${root}/Profiles/${profilePageFolder(layout.pageId)}/Images/`, data: empty },
    {
      name: `${root}/Profiles/${profilePageFolder(layout.pageId)}/manifest.json`,
      data: json({ Controllers: [{ Actions: actions, Type: 'Keypad' }], Icon: '', Name: '' }),
    },
  ]);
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
          TitleAlignment: 'bottom',
          FontSize: 12,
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
