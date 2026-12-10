/**
 * The VenueDraft profile for Loupedeck CT and Loupedeck Live.
 *
 * Loupedeck's software (now Logi Plugin Service, part of Logi Options+) keeps
 * one folder per app it has a profile for:
 *
 *     …/LogiPluginService/Applications/<device>/<app id>/
 *         ApplicationInfo.json                    which app (bundle id or .exe)
 *         Profiles/<32 hex>/ProfileInfo.json      the whole layout
 *         Profiles/<32 hex>/metadata/LoupedeckPackage.yaml
 *
 * It switches to an app's profile by itself whenever that app is in front,
 * so writing this folder is all it takes for the VenueDraft layout to come up
 * with VenueDraft. Each button is a macro that opens a `groundplan://run/…`
 * link, the same as the Stream Deck keys; nothing to build or sign.
 *
 * The format was read from profiles the Loupedeck app itself wrote (6.x).
 * The service must not be running while its files change, so installing
 * stops it, writes, and starts it again.
 *
 * No Electron imports: the tests use this.
 */

import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CONTROL_SURFACE_ACTIONS, controlUrl } from '../shell/control-surface.js';
import { zip, type ZipEntry } from './stream-deck.js';
import {
  LOUPEDECK_KNOB_TITLES,
  LOUPEDECK_KNOBS,
  LOUPEDECK_PAGES,
  LOUPEDECK_ROUND_BUTTONS,
  LOUPEDECK_TOUCH_KEYS,
} from '../shell/loupedeck-layout.js';

export { LOUPEDECK_KNOB_TITLES, LOUPEDECK_KNOBS, LOUPEDECK_ROUND_BUTTONS, LOUPEDECK_TOUCH_KEYS };

/**
 * Loupedeck's own device folder names. Loupedeck20 is the Live (seen on a real
 * Live); Loupedeck30 is the CT. Both have 12 touch keys, 6 knobs and 8 round
 * buttons, and the CT adds a wheel and 12 square buttons, so one layout fits both.
 */
export const LOUPEDECK_DEVICES = {
  Loupedeck20: 'Loupedeck Live',
  Loupedeck30: 'Loupedeck CT',
} as const;
export type LoupedeckDevice = keyof typeof LOUPEDECK_DEVICES;

export const LOUPEDECK_MAC_APP_ID = 'com.groundplan.app';
/** The name Loupedeck shows for the app and its profile (the bundle id keeps the old one). */
export const LOUPEDECK_APP_NAME = 'VenueDraft';
export const LOUPEDECK_WINDOWS_APP_ID = 'groundplan';

/** Fixed ids, so installing again replaces the same profile. */
const PROFILE_ID = '6A0D2F8C4B1E4E7A9C35D1F0B2E8A417';
const PACKAGE_ID = '3E9B7C1D5A2F4C68B04E9D7A1C5F2B83';
const PAGE_IDS = {
  touch: 'B47E1C9A2D5F4A0E8C3B6F1D9E2A7C50',
  touchItem: 'B47E1C9A2D5F4A0E8C3B6F1D9E2A7C51',
  touchWall: 'B47E1C9A2D5F4A0E8C3B6F1D9E2A7C52',
  touchView: 'B47E1C9A2D5F4A0E8C3B6F1D9E2A7C53',
  touchNumbers: 'B47E1C9A2D5F4A0E8C3B6F1D9E2A7C54',
  encoder: 'C58F2DAB3E604B1F9D4C7A2E0F3B8D61',
  wheel: 'D69A3EBC4F715C2A0E5D8B3F1A4C9E72',
  round: 'E7AB4FCD50826D3B1F6E9C4A2B5DAF83',
  square: 'F8BC50DE61937E4C2A7FAD5B3C6EB094',
  workspace: 'A936E1F0728A4F5D3B80BE6C4D7FC1A5',
};

/** Where Logi Plugin Service keeps its data for this user, or null. */
export function logiPluginServiceDir(home: string, platform: NodeJS.Platform): string | null {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'Logi', 'LogiPluginService');
  if (platform === 'win32') {
    return join(process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), 'Logi', 'LogiPluginService');
  }
  return null;
}

/** Whether the Loupedeck / Logi Plugin Service software is on this computer. */
export function loupedeckInstalled(home: string, platform: NodeJS.Platform): boolean {
  const dir = logiPluginServiceDir(home, platform);
  return dir !== null && existsSync(join(dir, 'Applications'));
}

/**
 * The Loupedeck CT / Live device folders to write. The service makes one per
 * device it has seen; with none yet, write both so the profile is there the
 * day one is plugged in.
 */
export function loupedeckDevices(home: string, platform: NodeJS.Platform): LoupedeckDevice[] {
  const dir = logiPluginServiceDir(home, platform);
  if (!dir) return [];
  const known = Object.keys(LOUPEDECK_DEVICES) as LoupedeckDevice[];
  let present: string[] = [];
  try {
    present = readdirSync(join(dir, 'Applications'));
  } catch {
    return [];
  }
  const seen = known.filter((device) => present.includes(device));
  return seen.length ? seen : known;
}

function appId(platform: NodeJS.Platform): string {
  return platform === 'win32' ? LOUPEDECK_WINDOWS_APP_ID : LOUPEDECK_MAC_APP_ID;
}

/** Whether every Loupedeck CT / Live seen here has a VenueDraft profile. */
export function loupedeckProfileInstalled(home: string, platform: NodeJS.Platform): boolean {
  const dir = logiPluginServiceDir(home, platform);
  if (!dir) return false;
  const devices = loupedeckDevices(home, platform);
  return (
    devices.length > 0 &&
    devices.every((device) => {
      // An imported profile may get a new folder name; any profile counts.
      try {
        return readdirSync(join(dir, 'Applications', device, appId(platform), 'Profiles')).some((name) =>
          existsSync(join(dir, 'Applications', device, appId(platform), 'Profiles', name, 'ProfileInfo.json')),
        );
      } catch {
        return false;
      }
    })
  );
}

const macroName = (key: string) => {
  // 32 hex characters, stable per button: "6A0D…" prefix + key bytes.
  const hex = Buffer.from(key, 'utf8').toString('hex').toUpperCase();
  return `1A${hex}`.padEnd(32, '0').slice(0, 32);
};
const adjustmentName = (key: string) => `2B${macroName(key).slice(2)}`;
const press = (key: string | null) => (key ? `$@Generic___@Macro___${macroName(key)}` : null);
const link = (key: string) => `$@Generic___@ExecuteApplication___${controlUrl(key)}`;

const button = (key: string | null) => ({
  $type: 'Loupedeck.Service.ProfileLayoutButton, LoupedeckService',
  pressAction: press(key),
  fnPressAction: null,
});

const PAGE_ID_LIST = [PAGE_IDS.touch, PAGE_IDS.touchItem, PAGE_IDS.touchWall, PAGE_IDS.touchView, PAGE_IDS.touchNumbers];
/** The touch pages with the fixed ids Loupedeck knows them by. */
export const LOUPEDECK_TOUCH_PAGES: ReadonlyArray<{ id: string; title: string; keys: readonly string[] }> =
  LOUPEDECK_PAGES.map((touchPage, index) => ({
    id: PAGE_ID_LIST[index]!,
    title: index === 0 ? LOUPEDECK_APP_NAME : touchPage.title,
    keys: touchPage.keys,
  }));

const knobTitle = (key: string) => (LOUPEDECK_KNOB_TITLES[key] ?? key).replace('\n', ' / ');

/**
 * The picture on each touch key and beside each knob: PNG key art drawn from
 * the same icons as the Stream Deck keys (resources/loupedeck/tiles.json,
 * made by `npm run make:loupedeck`). Key → base64 PNG.
 */
export type LoupedeckTiles = Record<string, string>;
let tiles: LoupedeckTiles = {};

/** Reads tiles.json; an unreadable file leaves the keys plain (text only). */
export function loadLoupedeckTiles(file: string): LoupedeckTiles {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { tiles?: LoupedeckTiles };
    return parsed.tiles ?? {};
  } catch {
    return {};
  }
}

/** The key art every profile written from now on carries. */
export function setLoupedeckTiles(next: LoupedeckTiles): void {
  tiles = next;
}

/** Every key that gets a picture: touch keys, knob presses and knob turns. */
export function loupedeckTileKeys(): string[] {
  return [
    ...new Set([
      ...LOUPEDECK_TOUCH_PAGES.flatMap((touchPage) => touchPage.keys),
      ...LOUPEDECK_ROUND_BUTTONS,
      ...LOUPEDECK_KNOBS.flatMap((knob) => [...(knob.press ? [knob.press] : []), ...(knob.turn ? [knob.turn[0]] : [])]),
    ]),
  ];
}

/**
 * Loupedeck's icon file for one action (`ActionIcons/<action id>.ict`): a
 * picture filling the key. Area is in percent of the key, colors are ARGB.
 */
function actionIcon(key: string, png: string): Record<string, unknown> {
  return {
    backgroundColor: 4278190080,
    items: [
      {
        itemType: 'Image',
        image: png,
        imageFileName: `${key}.png`,
        imageColor: 4294967295,
        imageRotation: 'None',
        isVisible: true,
        area: { x: 0, y: 0, width: 100, height: 100 },
      },
    ],
  };
}

/** `ActionIcons/<file>.ict` → its JSON, for every button that has art. */
export function loupedeckActionIcons(): Map<string, string> {
  const out = new Map<string, string>();
  for (const key of loupedeckTileKeys()) {
    const png = tiles[key];
    if (!png) continue;
    const id = LOUPEDECK_KNOB_TITLES[key] ? `$@Generic___@MacroAdjustment___${adjustmentName(key)}` : press(key)!;
    out.set(`${id}.ict`, JSON.stringify(actionIcon(key, png)));
  }
  return out;
}

/** Writes the key art beside a ProfileInfo.json. `onlyMissing` keeps icons the person changed. */
function writeActionIcons(profileDir: string, onlyMissing = false): void {
  const icons = loupedeckActionIcons();
  if (!icons.size) return;
  const dir = join(profileDir, 'ActionIcons');
  mkdirSync(dir, { recursive: true });
  for (const [name, json] of icons) {
    const file = join(dir, name);
    if (onlyMissing && existsSync(file)) continue;
    writeFileSync(file, json);
  }
}

/** Whether a profile folder lacks any of this version's key art. */
function missingActionIcons(profileDir: string): boolean {
  for (const name of loupedeckActionIcons().keys()) {
    if (!existsSync(join(profileDir, 'ActionIcons', name))) return true;
  }
  return false;
}

/** ProfileInfo.json for one device. */
export function loupedeckProfileInfo(device: LoupedeckDevice, platform: NodeJS.Platform): Record<string, unknown> {
  const used = new Set<string>([
    ...LOUPEDECK_TOUCH_PAGES.flatMap((touchPage) => touchPage.keys),
    ...LOUPEDECK_ROUND_BUTTONS,
    ...LOUPEDECK_KNOBS.flatMap((knob) => (knob.press ? [knob.press] : [])),
  ]);
  const actions = CONTROL_SURFACE_ACTIONS.filter((action) => used.has(action.key));
  const group = {
    $type: 'Loupedeck.Service.ApplicationProfileMacroCommand, LoupedeckService',
    isCommand: true,
    name: '0A47524F554E44504C414E0000000000',
    displayName: '___GROUP___',
    description: '',
    groupName: LOUPEDECK_APP_NAME,
    superGroupName: '@macro',
    supportedOs: 'All',
    supportedModes: ['main'],
    showAsSingleAction: false,
    actionEditorCommands: [],
    isMultiState: false,
    actions: [],
  };
  const macroCommands = [
    group,
    ...actions.map((action) => ({
      ...group,
      name: macroName(action.key),
      displayName: action.title.replace(/\n/g, ' '),
      description: action.tooltip,
      showAsSingleAction: true,
      actions: [link(action.key)],
    })),
  ];
  const macroAdjustments = LOUPEDECK_KNOBS.flatMap((knob) =>
    knob.turn
      ? [
          {
            $type: 'Loupedeck.Service.ApplicationProfileMacroAdjustment, LoupedeckService',
            isCommand: false,
            name: adjustmentName(knob.turn[0]),
            displayName: knobTitle(knob.turn[0]),
            description: '',
            groupName: LOUPEDECK_APP_NAME,
            superGroupName: '@Macro',
            supportedOs: 'All',
            supportedModes: ['main'],
            showAsSingleAction: false,
            actionEditorCommands: [],
            actionsBefore: [''],
            actionsLeft: [link(knob.turn[1])],
            actionsRight: [link(knob.turn[2])],
            actionsReset: [],
          },
        ]
      : [],
  );
  const page = (name: string, displayName: string, controls: unknown[]) => ({
    $type: 'Loupedeck.Service.ProfileLayoutButtonPage, LoupedeckService',
    name,
    displayName,
    description: null,
    controls,
    dynamicPageName: null,
    dynamicPagePluginName: null,
    dynamicPageNumber: 0,
  });
  const layout = {
    $type: 'Loupedeck.Service.ProfileLayout20, LoupedeckService',
    deviceType: device,
    profileFlags: 'None',
    layoutModes: [
      {
        $type: 'Loupedeck.Service.ProfileLayoutMode20, LoupedeckService',
        deviceType: 'None',
        modeName: 'main',
        parentModeName: null,
        actions: null,
        dynamicButtonPages: null,
        dynamicEncoderPages: null,
        touchPages: LOUPEDECK_TOUCH_PAGES.map((touchPage) => page(touchPage.id, touchPage.title, touchPage.keys.map(button))),
        encoderPages: [
          {
            $type: 'Loupedeck.Service.ProfileLayoutEncoderPage, LoupedeckService',
            name: PAGE_IDS.encoder,
            displayName: LOUPEDECK_APP_NAME,
            description: null,
            controls: LOUPEDECK_KNOBS.map((knob) => ({
              $type: 'Loupedeck.Service.ProfileLayoutEncoder, LoupedeckService',
              pressAction: press(knob.press),
              fnPressAction: null,
              rotateAction: knob.turn ? `$@Generic___@MacroAdjustment___${adjustmentName(knob.turn[0])}` : null,
              fnRotateAction: null,
            })),
            dynamicPageName: null,
            dynamicPagePluginName: null,
            dynamicPageNumber: 0,
          },
        ],
        wheelPages: [
          {
            $type: 'Loupedeck.Service.ProfileLayoutWheelPage, LoupedeckService',
            name: PAGE_IDS.wheel,
            displayName: 'Clock',
            description: null,
            templateName: 'WheelToolAnalogClock',
            parameters: {
              $type: 'Loupedeck.StringDictionaryNoCase, PluginApi',
              actions: '$@Generic___@ButtonClock',
              adjustment: '$@Generic___@MouseWheel',
            },
          },
        ],
        workspaces: [
          {
            $type: 'Loupedeck.Service.ProfileLayoutWorkspace20, LoupedeckService',
            name: PAGE_IDS.workspace,
            displayName: LOUPEDECK_APP_NAME,
            description: '',
            touchPageNames: LOUPEDECK_TOUCH_PAGES.map((touchPage) => touchPage.id),
            encoderPageNames: [PAGE_IDS.encoder],
            wheelPageNames: [PAGE_IDS.wheel],
            activationActions: [],
          },
        ],
        homeWorkspaceName: PAGE_IDS.workspace,
      },
    ],
    roundPage: page(PAGE_IDS.round, '', LOUPEDECK_ROUND_BUTTONS.map(button)),
    // Loupedeck CT's square buttons: left free for the person's own.
    squarePage: page(PAGE_IDS.square, '', Array.from({ length: 12 }, () => button(null))),
  };
  return {
    $type: 'Loupedeck.Service.ApplicationProfile, LoupedeckService',
    name: PROFILE_ID,
    profileFlags: 'None',
    displayName: LOUPEDECK_APP_NAME,
    description: null,
    deviceType: device,
    applicationName: appId(platform),
    nativePluginName: null,
    hasNativePlugin: false,
    additionalNativePluginNames: [],
    lastModifiedTimeUtc: '2026-12-09T00:00:00.000000Z',
    profileSettings: { $type: 'Loupedeck.DictionaryNoCase`1[[System.String, System.Private.CoreLib]], PluginApi' },
    actionImages90: null,
    actionImages60: null,
    wheelImages: null,
    actionColors: null,
    layout,
    macroCommands,
    macroAdjustments,
    profileCommands: [],
    profileAdjustments: [],
    conversionHistory: '',
    packageName: PACKAGE_ID,
    packageVersion: '1.0.0.0',
    profileActions: [],
  };
}

export function loupedeckApplicationInfo(device: LoupedeckDevice, platform: NodeJS.Platform): Record<string, unknown> {
  const id = appId(platform);
  return {
    $type: 'Loupedeck.Service.SupportedApplicationInfo, LoupedeckService',
    name: id,
    displayName: LOUPEDECK_APP_NAME,
    description: null,
    deviceType: device,
    nativePluginName: null,
    hasNativePlugin: false,
    processOrBundleName: platform === 'win32' ? 'VenueDraft' : LOUPEDECK_MAC_APP_ID,
    modes: [
      { $type: 'Loupedeck.Service.ApplicationMode, LoupedeckService', name: 'main', parentModeName: null, displayName: 'Main' },
    ],
    defaultProfileName: PROFILE_ID,
    isEnabled: true,
  };
}

const PACKAGE_YAML = `type: Profile5
name: ${PACKAGE_ID}
displayName: ${LOUPEDECK_APP_NAME}
version: 1.0.0.0
description: ''
author: ${LOUPEDECK_APP_NAME}
copyright: ''
license: ''
licenseUrl: ''
homePageUrl: ''
supportPageUrl: ''
moreContentUrl: ''
icon16x16: ''
icon32x32: ''
icon48x48: ''
icon256x256: ''
`;

/**
 * Writes the VenueDraft app profile for each Loupedeck CT / Live. Call with
 * Logi Plugin Service stopped. Returns the app folders written.
 */
export function writeLoupedeckProfile(home: string, platform: NodeJS.Platform, icon?: Buffer): string[] {
  const dir = logiPluginServiceDir(home, platform);
  if (!dir) return [];
  const written: string[] = [];
  for (const device of loupedeckDevices(home, platform)) {
    const target = join(dir, 'Applications', device, appId(platform));
    const staging = `${target}.installing`;
    rmSync(staging, { recursive: true, force: true });
    const profile = join(staging, 'Profiles', PROFILE_ID);
    mkdirSync(join(profile, 'metadata'), { recursive: true });
    // Loupedeck writes these with the BOM-less UTF-8 JSON it reads back.
    writeFileSync(join(staging, 'ApplicationInfo.json'), JSON.stringify(loupedeckApplicationInfo(device, platform)));
    writeFileSync(join(profile, 'ProfileInfo.json'), JSON.stringify(loupedeckProfileInfo(device, platform)));
    writeFileSync(join(profile, 'metadata', 'LoupedeckPackage.yaml'), PACKAGE_YAML);
    writeActionIcons(profile);
    if (icon) writeFileSync(join(staging, 'ApplicationIcon.png'), icon);
    rmSync(target, { recursive: true, force: true });
    renameSync(staging, target);
    written.push(target);
  }
  return written;
}

function run(command: string, args: string[]): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 15_000, windowsHide: true }, (error, stdout) => {
      const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
      resolve({ code, stdout: String(stdout ?? '') });
    });
  });
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function serviceRunning(platform: NodeJS.Platform): Promise<boolean> {
  if (platform === 'darwin') return (await run('/usr/bin/pgrep', ['-x', 'LogiPluginService'])).code === 0;
  if (platform === 'win32') {
    const { stdout } = await run('tasklist', ['/FI', 'IMAGENAME eq LogiPluginService.exe', '/NH']);
    return /LogiPluginService\.exe/i.test(stdout);
  }
  return false;
}

/** Where the service's app lives, for starting it again. */
function serviceApp(platform: NodeJS.Platform): string | null {
  const candidates =
    platform === 'darwin'
      ? ['/Applications/Utilities/LogiPluginService.app', '/Applications/LogiPluginService.app']
      : platform === 'win32'
        ? [
            join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Logi', 'LogiPluginService', 'LogiPluginService.exe'),
            join(process.env.ProgramFiles ?? 'C:\\Program Files', 'LogiOptionsPlus', 'LogiPluginService', 'LogiPluginService.exe'),
          ]
        : [];
  return candidates.find((path) => existsSync(path)) ?? null;
}

/** Stops Logi Plugin Service; returns whether it was running. */
async function stopService(platform: NodeJS.Platform): Promise<boolean> {
  const wasRunning = await serviceRunning(platform);
  if (wasRunning) {
    if (platform === 'darwin') await run('/usr/bin/pkill', ['-x', 'LogiPluginService']);
    else if (platform === 'win32') await run('taskkill', ['/IM', 'LogiPluginService.exe']);
    for (let i = 0; i < 40 && (await serviceRunning(platform)); i++) await wait(250);
    if (await serviceRunning(platform)) {
      if (platform === 'darwin') await run('/usr/bin/pkill', ['-9', '-x', 'LogiPluginService']);
      else if (platform === 'win32') await run('taskkill', ['/F', '/IM', 'LogiPluginService.exe']);
      await wait(500);
    }
  }
  return wasRunning;
}

async function startService(platform: NodeJS.Platform, wasRunning: boolean): Promise<boolean> {
  // Logi Options+ usually starts the service again by itself; give it a moment.
  for (let i = 0; i < 12 && !(await serviceRunning(platform)); i++) await wait(250);
  if (!(await serviceRunning(platform))) {
    const app = serviceApp(platform);
    if (app && platform === 'darwin') await run('/usr/bin/open', ['-g', app]);
    else if (app && platform === 'win32') spawn(app, [], { detached: true, stdio: 'ignore' }).unref();
  }
  for (let i = 0; i < 40; i++) {
    if (await serviceRunning(platform)) return true;
    await wait(250);
  }
  return !wasRunning;
}

/**
 * Stops Logi Plugin Service, writes the VenueDraft profile, starts the service
 * again. Returns the folders written and whether the service is back up.
 */
export async function installLoupedeckProfile(
  home: string,
  platform: NodeJS.Platform,
): Promise<{ written: string[]; restarted: boolean }> {
  const wasRunning = await stopService(platform);
  const written = writeLoupedeckProfile(home, platform);
  return { written, restarted: await startService(platform, wasRunning) };
}

/**
 * What a VenueDraft profile's buttons do, page by page: two profiles with the
 * same fingerprint have the same layout, whatever else Loupedeck re-saved.
 */
export function loupedeckLayoutFingerprint(profile: unknown): string {
  type Control = { pressAction?: unknown; rotateAction?: unknown };
  type Page = { name?: unknown; controls?: Control[] };
  const layout = (profile as { layout?: { layoutModes?: Array<{ touchPages?: Page[]; encoderPages?: Page[] }>; roundPage?: Page } })
    ?.layout;
  const mode = layout?.layoutModes?.[0];
  const pages = (list: Page[] | undefined) =>
    (list ?? []).map((page) => (page.controls ?? []).map((c) => [c.pressAction ?? null, c.rotateAction ?? null]));
  return JSON.stringify([pages(mode?.touchPages), pages(mode?.encoderPages), pages(layout?.roundPage ? [layout.roundPage] : [])]);
}

/**
 * VenueDraft profiles already in Loupedeck (installed or imported, whatever
 * folder Loupedeck gave them) whose buttons differ from this version's.
 */
export function outdatedLoupedeckProfiles(
  home: string,
  platform: NodeJS.Platform,
): Array<{ file: string; device: LoupedeckDevice }> {
  const dir = logiPluginServiceDir(home, platform);
  if (!dir) return [];
  const out: Array<{ file: string; device: LoupedeckDevice }> = [];
  for (const device of loupedeckDevices(home, platform)) {
    const profiles = join(dir, 'Applications', device, appId(platform), 'Profiles');
    let names: string[] = [];
    try {
      names = readdirSync(profiles);
    } catch {
      continue;
    }
    const want = loupedeckLayoutFingerprint(loupedeckProfileInfo(device, platform));
    for (const name of names) {
      const file = join(profiles, name, 'ProfileInfo.json');
      try {
        const current = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
        if (loupedeckLayoutFingerprint(current) !== want || missingActionIcons(join(profiles, name))) {
          out.push({ file, device });
        }
      } catch {
        // Not a profile, or unreadable: leave it alone.
      }
    }
  }
  return out;
}

/**
 * Rewrites outdated profiles in place with this version's buttons, keeping
 * each one's own id and name so Loupedeck still knows it. The caller stops
 * the service first (it overwrites files it has open).
 */
export function rewriteLoupedeckProfiles(
  targets: Array<{ file: string; device: LoupedeckDevice }>,
  platform: NodeJS.Platform,
): number {
  let count = 0;
  for (const { file, device } of targets) {
    try {
      const current = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as Record<string, unknown>;
      const next = loupedeckProfileInfo(device, platform);
      const sameButtons = loupedeckLayoutFingerprint(current) === loupedeckLayoutFingerprint(next);
      // Same buttons: only add the key art that is missing, so pictures the
      // person changed in Loupedeck stay. New buttons: new art throughout.
      writeActionIcons(dirname(file), sameButtons);
      if (sameButtons) {
        count++;
        continue;
      }
      for (const keep of ['name', 'displayName', 'packageName', 'packageVersion']) {
        if (current[keep] !== undefined) next[keep] = current[keep];
      }
      const temp = `${file}.venuedraft.tmp`;
      writeFileSync(temp, JSON.stringify(next));
      renameSync(temp, file);
      count++;
    } catch {
      // Skip one we cannot rewrite; the rest still update.
    }
  }
  return count;
}

/**
 * After a VenueDraft update: bring the Loupedeck profiles the person already
 * has up to date. Restarts Logi Plugin Service only when something changed.
 */
export async function refreshLoupedeckProfiles(home: string, platform: NodeJS.Platform): Promise<number> {
  if (outdatedLoupedeckProfiles(home, platform).length === 0) return 0;
  const wasRunning = await stopService(platform);
  // Read again with the service stopped: it may have saved on the way out.
  const count = rewriteLoupedeckProfiles(outdatedLoupedeckProfiles(home, platform), platform);
  if (wasRunning) await startService(platform, wasRunning);
  return count;
}

/**
 * A Loupedeck profile package (`.lp5`): what the Loupedeck app's own
 * Export profile writes and its Import profile reads. A zip with these at its
 * root (format read from a real export, Loupedeck 6.1):
 *
 *     ApplicationIcon.png  ApplicationInfo.json  ProfileInfo.json
 *     metadata/LoupedeckPackage.yaml      (name = the profile's name)
 *
 * Nothing opens `.lp5` files on a double-click; the person imports it from
 * Main Profile → Import profile in the Loupedeck app.
 */
export function buildLoupedeckPackage(
  device: LoupedeckDevice,
  platform: NodeJS.Platform,
  icon?: Buffer,
): Buffer {
  const profile = loupedeckProfileInfo(device, platform);
  // The service adds these itself when it saves; an export has neither.
  delete profile.packageName;
  delete profile.packageVersion;
  const yaml = PACKAGE_YAML.replace(`name: ${PACKAGE_ID}`, `name: ${PROFILE_ID}`) + 'minimumLoupedeckVersion: \nfilePath: \n';
  const entries: ZipEntry[] = [];
  if (icon) entries.push({ name: 'ApplicationIcon.png', data: icon });
  entries.push(
    { name: 'ApplicationInfo.json', data: Buffer.from(JSON.stringify(loupedeckApplicationInfo(device, platform), null, 2)) },
    { name: 'ProfileInfo.json', data: Buffer.from(JSON.stringify(profile, null, 2)) },
    ...[...loupedeckActionIcons()].map(([name, json]) => ({ name: `ActionIcons/${name}`, data: Buffer.from(json) })),
    { name: 'metadata/', data: Buffer.alloc(0) },
    { name: 'metadata/LoupedeckPackage.yaml', data: Buffer.from(yaml) },
  );
  return zip(entries);
}

/** "VenueDraft for Loupedeck Live.lp5" */
export function loupedeckPackageName(appName: string, device: LoupedeckDevice): string {
  return `${appName} for ${LOUPEDECK_DEVICES[device]}.lp5`;
}

/**
 * Saves one `.lp5` per Loupedeck model this computer has seen (both when it
 * has seen none) into `outDir`, replacing older copies. Returns the files.
 */
export function saveLoupedeckPackages(
  outDir: string,
  home: string,
  platform: NodeJS.Platform,
  appName: string,
  icon?: Buffer,
  allModels = false,
): string[] {
  mkdirSync(outDir, { recursive: true });
  const devices = allModels ? [] : loupedeckDevices(home, platform);
  return (devices.length ? devices : (Object.keys(LOUPEDECK_DEVICES) as LoupedeckDevice[])).map((device) => {
    const file = join(outDir, loupedeckPackageName(appName, device));
    writeFileSync(file, buildLoupedeckPackage(device, platform, icon));
    return file;
  });
}

/** For tests: read back what was written. */
export function readLoupedeckProfile(target: string): { info: unknown; profile: unknown } {
  return {
    info: JSON.parse(readFileSync(join(target, 'ApplicationInfo.json'), 'utf8')),
    profile: JSON.parse(readFileSync(join(target, 'Profiles', PROFILE_ID, 'ProfileInfo.json'), 'utf8')),
  };
}
