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
import {
  CONTROL_GLYPHS as GLYPHS,
  isTextKey,
  keyImage,
  listIcon,
  MARK,
  textKeyImage,
} from '../src/shell/control-glyphs.js';
import { buildStreamDeckPlugin, profilePageFolder, zip } from '../src/main/stream-deck.js';

const root = join(__dirname, '..');
const pluginDir = join(root, 'resources', 'stream-deck', 'com.groundplan.controls.sdPlugin');
const check = process.argv.includes('--check');
const pack = process.argv.includes('--pack');

/** Title styling: big and centred for the number pad, small under the glyph otherwise. */
function titleStyle(key: string): { FontSize: number; TitleAlignment: string } {
  return isTextKey(key) ? { FontSize: 30, TitleAlignment: 'middle' } : { FontSize: 12, TitleAlignment: 'bottom' };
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
