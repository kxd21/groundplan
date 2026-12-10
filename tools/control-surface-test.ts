/**
 * Stream Deck / Loupedeck buttons: links, commands, plugin file, plugin process.
 *
 *   npx tsx tools/control-surface-test.ts
 *
 * The plugin test plays the Stream Deck app: a small WebSocket server on
 * loopback that starts bin/plugin.js the way Stream Deck does, presses keys,
 * and checks which `groundplan://` link the plugin asked the OS to open (a
 * stand-in `open` / `xdg-open` on PATH records it).
 */

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

import { isCommandId } from '../src/shell/command-ids.js';
import { COMMAND_CATALOG } from '../src/renderer/src/commands.js';
import {
  CONTROL_CONTEXTS,
  CONTROL_SURFACE_ACTIONS,
  controlContextPage,
  controlUrl,
  controlUrlFromArgv,
  parseControlUrl,
  pickControlContext,
} from '../src/shell/control-surface.js';
import {
  buildStreamDeckPlugin,
  installedStreamDeckPluginVersion,
  installStreamDeckPluginFolder,
  profilePageFolder,
  saveStreamDeckProfiles,
  streamDeckVersion,
  writeStreamDeckContext,
} from '../src/main/stream-deck.js';
import {
  loupedeckDevices,
  loupedeckInstalled,
  loupedeckProfileInstalled,
  outdatedLoupedeckProfiles,
  readLoupedeckProfile,
  rewriteLoupedeckProfiles,
  writeLoupedeckProfile,
  saveLoupedeckPackages,
  loadLoupedeckTiles,
  loupedeckProfileInfo,
  loupedeckTileKeys,
  setLoupedeckTiles,
} from '../src/main/loupedeck.js';
import { loupedeckLayout } from '../src/shell/loupedeck-layout.js';

const root = join(__dirname, '..');
const pluginDir = join(root, 'resources', 'stream-deck', 'com.groundplan.controls.sdPlugin');
let failures = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`FAIL ${name}\n${err instanceof Error ? err.stack : err}`);
  }
}

async function main(): Promise<void> {
await test('links parse to the right commands', () => {
  assert.equal(parseControlUrl('groundplan://run/new-plan')?.command, 'plan.new');
  assert.equal(parseControlUrl('groundplan://run/hand')?.command, 'tool.hand');
  assert.equal(parseControlUrl('groundplan://run/rotate')?.command, 'edit.rotate-cw');
  assert.equal(parseControlUrl('groundplan://run/export')?.command, 'plan.print');
  assert.equal(parseControlUrl('groundplan://run/new-asset')?.command, 'inventory.new-item');
  assert.equal(parseControlUrl('groundplan://run/calculator')?.command, 'calc.quick');
  // Launchers that mangle the slashes, case, or add a trailing slash / query.
  assert.equal(parseControlUrl('GROUNDPLAN://run/Hand/')?.key, 'hand');
  assert.equal(parseControlUrl('groundplan:run/hand')?.key, 'hand');
  assert.equal(parseControlUrl('groundplan:///run/hand?from=deck')?.key, 'hand');
});

await test('anything else is refused', () => {
  for (const bad of [
    'groundplan://run/delete-everything',
    'groundplan://run/../../etc',
    'groundplan://open/hand',
    'https://run/hand',
    'groundplan://run/',
    `groundplan://run/${'a'.repeat(300)}`,
    42,
    null,
  ]) {
    assert.equal(parseControlUrl(bad), null, String(bad));
  }
  // Nothing on the button list deletes or reaches the AI bridge.
  for (const action of CONTROL_SURFACE_ACTIONS) {
    if (action.command) assert.ok(!/delete|ai\.|settings|window\./.test(action.command), action.command);
    // Keystroke buttons only type, move or close: never Delete, Backspace aside (it only edits typed text).
    if (action.keystroke) {
      assert.ok(!/^(Delete|Command|Control|Meta)/i.test(action.keystroke.keyCode), action.keystroke.keyCode);
    }
  }
});

await test('argv: Windows and Linux hand the link over on the command line', () => {
  assert.equal(
    controlUrlFromArgv(['C:\\VenueDraft\\VenueDraft.exe', '--allow-file-access', 'groundplan://run/save']),
    'groundplan://run/save',
  );
  assert.equal(controlUrlFromArgv(['/usr/bin/groundplan', '/plans/a.rv4']), null);
});

await test('every button runs a real command the app handles', () => {
  const app = readFileSync(join(root, 'src', 'renderer', 'src', 'App.tsx'), 'utf8');
  const keys = new Set<string>();
  for (const action of CONTROL_SURFACE_ACTIONS) {
    assert.ok(!keys.has(action.key), `duplicate key ${action.key}`);
    keys.add(action.key);
    assert.match(action.key, /^[a-z0-9-]+$/);
    // Each button runs a command or types a key, never both.
    assert.ok(Boolean(action.command) !== Boolean(action.keystroke), action.key);
    if (action.command) {
      assert.ok(isCommandId(action.command), action.command);
      assert.ok(COMMAND_CATALOG.some((def) => def.id === action.command), `${action.command} missing from ⌘K`);
      assert.ok(app.includes(`case '${action.command}'`), `App.tsx has no case for ${action.command}`);
    }
    assert.equal(parseControlUrl(controlUrl(action.key)), action);
  }
  const starter = CONTROL_SURFACE_ACTIONS.filter((action) => action.starter).map((action) => action.key);
  assert.deepEqual(starter, ['new-plan', 'hand', 'rotate', 'export', 'new-asset', 'calculator']);
});

await test('the committed Stream Deck plugin matches the button list', () => {
  const run = spawnSync(process.execPath, ['--import', 'tsx', join(root, 'tools', 'make-stream-deck-plugin.ts'), '--check'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const manifest = JSON.parse(readFileSync(join(pluginDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.CodePath, 'bin/plugin.js');
  assert.deepEqual(
    manifest.Actions.map((action: { UUID: string }) => action.UUID),
    CONTROL_SURFACE_ACTIONS.map((action) => `com.groundplan.controls.${action.key}`),
  );
  for (const action of manifest.Actions) {
    assert.ok(existsSync(join(pluginDir, `${action.Icon}.svg`)), action.Icon);
    assert.ok(existsSync(join(pluginDir, `${action.States[0].Image}.svg`)), action.States[0].Image);
  }
  assert.ok(existsSync(join(pluginDir, `${manifest.Icon}.png`)));
  assert.ok(existsSync(join(pluginDir, `${manifest.Icon}@2x.png`)));
  assert.ok(existsSync(join(pluginDir, `${manifest.CategoryIcon}.svg`)));
});

/** Reads back a zip written by stream-deck.ts (central directory → entries). */
function unzip(buffer: Buffer): Map<string, Buffer> {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'no end of central directory');
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    assert.equal(buffer.readUInt32LE(at), 0x02014b50);
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const localNameLength = buffer.readUInt16LE(local + 26);
    const data = buffer.subarray(local + 30 + localNameLength, local + 30 + localNameLength + size);
    out.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data));
    at += 46 + nameLength;
  }
  return out;
}

await test('bundled profiles: one per deck size, every key a VenueDraft button', () => {
  // Page folder names checked against profiles made by Elgato's own app.
  assert.equal(profilePageFolder('61d1eb3b-6084-425d-8886-8cf121c1b061'), 'C78VMER0GH15R246HJOI3GDGC4Z');
  assert.equal(profilePageFolder('44bbdee2-49c7-4fa1-9946-d47f3bd6e582'), '8ITTTOI9OT7Q36A6QHWJNLN5G8Z');
  const manifest = JSON.parse(readFileSync(join(pluginDir, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest.ApplicationsToMonitor, { mac: ['com.groundplan.app'], windows: ['VenueDraft.exe', 'Groundplan.exe'] });
  assert.deepEqual(
    manifest.Profiles.map((profile: { DeviceType: number }) => profile.DeviceType).sort(),
    [0, 1, 2],
  );
  const uuids = new Set(CONTROL_SURFACE_ACTIONS.map((action) => `com.groundplan.controls.${action.key}`));
  for (const profile of manifest.Profiles) {
    const entries = unzip(readFileSync(join(pluginDir, `${profile.Name}.streamDeckProfile`)));
    const top = [...entries.keys()].find((name) => /^[^/]+\.sdProfile\/manifest\.json$/.test(name))!;
    const topManifest = JSON.parse(entries.get(top)!.toString('utf8'));
    assert.equal(topManifest.InstalledByPluginUUID, 'com.groundplan.controls');
    // One page per app context, in CONTROL_CONTEXTS order (the plugin switches by index).
    assert.equal(topManifest.Pages.Pages.length, CONTROL_CONTEXTS.length, profile.Name);
    const pageActions = (pageId: string): Array<{ UUID: string }> => {
      const folder = profilePageFolder(pageId);
      const name = [...entries.keys()].find((entry) => entry.endsWith(`/Profiles/${folder}/manifest.json`));
      // Stream Deck finds a page only under its encoded folder name.
      assert.ok(name, `${profile.Name}: page ${pageId} missing`);
      const pageManifest = JSON.parse(entries.get(name)!.toString('utf8'));
      return Object.values(pageManifest.Controllers[0].Actions) as Array<{ UUID: string }>;
    };
    const pages = Object.fromEntries(
      CONTROL_CONTEXTS.map((context, index) => [context, pageActions(topManifest.Pages.Pages[index])]),
    ) as Record<string, Array<{ UUID: string }>>;
    const has = (context: string, key: string) => pages[context].some((entry) => entry.UUID.endsWith(`.${key}`));
    for (const keys of Object.values(pages)) {
      assert.ok(keys.length >= 6, profile.Name);
      for (const key of keys) assert.ok(uuids.has(key.UUID), key.UUID);
    }
    // The six starter buttons are on every size's main page.
    for (const starter of ['new-plan', 'hand', 'rotate', 'export', 'new-asset', 'calculator']) {
      assert.ok(has('main', starter), `${profile.Name} lacks ${starter}`);
    }
    // Every page but Numbers has a way home; each context gets its own tools.
    for (const context of ['item', 'wall', 'view']) assert.ok(has(context, 'deselect') || has(context, 'hand'), `${profile.Name} ${context}`);
    for (const key of ['rotate', 'duplicate']) assert.ok(has('item', key), `${profile.Name} item lacks ${key}`);
    // The 6-key Mini has no room for nudge arrows; the bigger decks do.
    if (profile.DeviceType !== 1) assert.ok(has('item', 'nudge-up'), `${profile.Name} item lacks nudge-up`);
    for (const key of ['wall-out', 'wall-in']) assert.ok(has('wall', key), `${profile.Name} wall lacks ${key}`);
    for (const key of ['zoom-in', 'zoom-out', 'view-left', 'view-right']) assert.ok(has('view', key), `${profile.Name} view lacks ${key}`);
    for (const key of ['num-1', 'num-0', 'num-enter']) assert.ok(has('numbers', key), `${profile.Name} numbers lacks ${key}`);
  }
});

await test('the app picks the deck page from what the person is doing', () => {
  const base = { calculator: false, wallEditing: false, selection: 0, panning: false };
  assert.equal(pickControlContext(base), 'main');
  assert.equal(pickControlContext({ ...base, panning: true }), 'view');
  assert.equal(pickControlContext({ ...base, selection: 2, panning: true }), 'item');
  assert.equal(pickControlContext({ ...base, selection: 1, wallEditing: true }), 'wall');
  assert.equal(pickControlContext({ ...base, wallEditing: true, calculator: true }), 'numbers');
  assert.deepEqual(CONTROL_CONTEXTS.map(controlContextPage), [0, 1, 2, 3, 4]);
});

await test('the app tells an installed Stream Deck plugin which page to show', () => {
  const home = mkdtempSync(join(tmpdir(), 'gp-sd-ctx-'));
  try {
    // No plugin installed: nothing is written.
    assert.equal(writeStreamDeckContext(home, 'darwin', 'item'), false);
    const target = installStreamDeckPluginFolder(pluginDir, home, 'darwin', '1.4.1');
    assert.equal(writeStreamDeckContext(home, 'darwin', 'wall'), true);
    assert.equal(JSON.parse(readFileSync(join(target, 'context.json'), 'utf8')).context, 'wall');
    assert.ok(!readdirSync(target).some((name) => name.endsWith('.tmp')));
    // An update keeps the plugin folder clean: the old context is not copied over.
    installStreamDeckPluginFolder(pluginDir, home, 'darwin', '1.4.2');
    assert.ok(!existsSync(join(target, 'context.json')) || JSON.parse(readFileSync(join(target, 'context.json'), 'utf8')).context);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

await test('one-click install copies the plugin into Stream Deck and stamps the version', () => {
  const home = mkdtempSync(join(tmpdir(), 'gp-sd-home-'));
  try {
    assert.equal(installedStreamDeckPluginVersion(home, 'darwin'), null);
    const target = installStreamDeckPluginFolder(pluginDir, home, 'darwin', '1.3.9');
    assert.equal(
      target,
      join(home, 'Library', 'Application Support', 'com.elgato.StreamDeck', 'Plugins', 'com.groundplan.controls.sdPlugin'),
    );
    assert.equal(installedStreamDeckPluginVersion(home, 'darwin'), '1.3.9.0');
    assert.deepEqual(readFileSync(join(target, 'bin', 'plugin.js')), readFileSync(join(pluginDir, 'bin', 'plugin.js')));
    assert.ok(existsSync(join(target, 'profiles', 'VenueDraft XL.streamDeckProfile')));
    if (process.platform !== 'win32') {
      assert.equal(statSync(join(target, 'manifest.json')).mode & 0o777, 0o644);
    }
    // Again, over the top (an update): replaced, nothing left half-copied.
    installStreamDeckPluginFolder(pluginDir, home, 'darwin', '1.4.0');
    assert.equal(installedStreamDeckPluginVersion(home, 'darwin'), '1.4.0.0');
    const plugins = join(home, 'Library', 'Application Support', 'com.elgato.StreamDeck', 'Plugins');
    assert.deepEqual(readdirSync(plugins), ['com.groundplan.controls.sdPlugin']);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

await test('Loupedeck: the VenueDraft app profile is written for each CT / Live, every button a VenueDraft link', () => {
  const home = mkdtempSync(join(tmpdir(), 'gp-ld-home-'));
  try {
    assert.equal(loupedeckInstalled(home, 'darwin'), false);
    const apps = join(home, 'Library', 'Application Support', 'Logi', 'LogiPluginService', 'Applications');
    mkdirSync(join(apps, 'Loupedeck30', '@_defaultmac'), { recursive: true });
    assert.equal(loupedeckInstalled(home, 'darwin'), true);
    // Only the device this computer has seen.
    assert.deepEqual(loupedeckDevices(home, 'darwin'), ['Loupedeck30']);
    assert.equal(loupedeckProfileInstalled(home, 'darwin'), false);
    const written = writeLoupedeckProfile(home, 'darwin', Buffer.from('png'));
    // Loupedeck reads the app's icon from beside ApplicationInfo.json.
    assert.ok(existsSync(join(written[0], 'ApplicationIcon.png')));
    assert.deepEqual(written, [join(apps, 'Loupedeck30', 'com.groundplan.app')]);
    assert.equal(loupedeckProfileInstalled(home, 'darwin'), true);
    // Again (an update): replaced in place, nothing else touched.
    writeLoupedeckProfile(home, 'darwin', Buffer.from('png'));
    assert.deepEqual(readdirSync(join(apps, 'Loupedeck30')).sort(), ['@_defaultmac', 'com.groundplan.app']);

    const { info, profile } = readLoupedeckProfile(written[0]) as {
      info: Record<string, unknown>;
      profile: Record<string, any>;
    };
    assert.equal(info.processOrBundleName, 'com.groundplan.app');
    assert.equal(info.deviceType, 'Loupedeck30');
    assert.equal(info.defaultProfileName, profile.name);
    assert.equal(profile.deviceType, 'Loupedeck30');
    assert.equal(profile.applicationName, 'com.groundplan.app');
    const macros = new Map<string, string[]>(
      profile.macroCommands.map((macro: { name: string; actions: string[] }) => [macro.name, macro.actions]),
    );
    const adjustments = new Map<string, { actionsLeft: string[]; actionsRight: string[] }>(
      profile.macroAdjustments.map((adj: { name: string }) => [adj.name, adj]),
    );
    const linkOk = (action: string) => {
      const m = /^\$@Generic___@ExecuteApplication___(groundplan:\/\/run\/[a-z0-9-]+)$/.exec(action);
      assert.ok(m, action);
      assert.ok(parseControlUrl(m![1]), action);
    };
    const pressOk = (press: string | null) => {
      if (press === null) return 0;
      const m = /^\$@Generic___@Macro___([0-9A-F]{32})$/.exec(press);
      assert.ok(m, press);
      const actions = macros.get(m![1]);
      assert.ok(actions && actions.length === 1, press);
      linkOk(actions![0]);
      return 1;
    };
    const mode = profile.layout.layoutModes[0];
    const touch = mode.touchPages[0].controls;
    // Main, Item, Wall, View, Numbers: swipe between them on the Live's screen.
    assert.deepEqual(mode.touchPages.map((p: { displayName: string }) => p.displayName), ['VenueDraft', 'Item', 'Wall', 'View', 'Numbers']);
    for (const touchPage of mode.touchPages) {
      assert.equal(touchPage.controls.length, 12);
      assert.equal(touchPage.controls.map((c: { pressAction: string }) => pressOk(c.pressAction)).reduce((a: number, b: number) => a + b), 12);
    }
    const knobs = mode.encoderPages[0].controls;
    assert.equal(knobs.length, 6);
    for (const knob of knobs) {
      pressOk(knob.pressAction);
      if (knob.rotateAction) {
        const m = /^\$@Generic___@MacroAdjustment___([0-9A-F]{32})$/.exec(knob.rotateAction);
        const adj = adjustments.get(m![1])!;
        assert.ok(adj, knob.rotateAction);
        [...adj.actionsLeft, ...adj.actionsRight].forEach(linkOk);
      }
    }
    assert.equal(profile.layout.roundPage.controls.length, 8);
    profile.layout.roundPage.controls.forEach((c: { pressAction: string }) => pressOk(c.pressAction));
    assert.equal(profile.layout.squarePage.controls.length, 12);
    // Workspace points at real pages.
    const ws = mode.workspaces[0];
    assert.equal(mode.homeWorkspaceName, ws.name);
    assert.deepEqual(ws.touchPageNames, mode.touchPages.map((p: { name: string }) => p.name));
    assert.deepEqual(ws.encoderPageNames, [mode.encoderPages[0].name]);
    // The six starter buttons are on the touch keys or round buttons.
    const linksOnKeys = [...touch, ...profile.layout.roundPage.controls].map(
      (c: { pressAction: string }) => macros.get(c.pressAction.slice(-32))![0],
    );
    for (const starter of ['new-plan', 'hand', 'rotate', 'export', 'new-asset', 'calculator']) {
      assert.ok(linksOnKeys.some((l: string) => l.endsWith(`/run/${starter}`)), starter);
    }
    // No device folder seen yet: both CT and Live get it.
    rmSync(join(apps, 'Loupedeck30'), { recursive: true, force: true });
    assert.deepEqual(loupedeckDevices(home, 'darwin').sort(), ['Loupedeck20', 'Loupedeck30']);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

await test('after an update, an imported Loupedeck profile gets the new buttons and keeps its own id', () => {
  const home = mkdtempSync(join(tmpdir(), 'gp-ld-upd-'));
  try {
    const apps = join(home, 'Library', 'Application Support', 'Logi', 'LogiPluginService', 'Applications');
    mkdirSync(join(apps, 'Loupedeck20'), { recursive: true });
    const [target] = writeLoupedeckProfile(home, 'darwin');
    assert.deepEqual(outdatedLoupedeckProfiles(home, 'darwin'), [], 'a fresh profile is current');
    // What 1.4.0 left: one touch page, under the folder name Loupedeck gave the import.
    const profiles = join(target, 'Profiles');
    const [ours] = readdirSync(profiles);
    const imported = join(profiles, 'IMPORTED1234');
    renameSync(join(profiles, ours), imported);
    const file = join(imported, 'ProfileInfo.json');
    const old = JSON.parse(readFileSync(file, 'utf8'));
    old.name = 'IMPORTED1234';
    old.layout.layoutModes[0].touchPages = old.layout.layoutModes[0].touchPages.slice(0, 1);
    writeFileSync(file, '\uFEFF' + JSON.stringify(old));
    // A folder that isn't a profile is left alone.
    mkdirSync(join(profiles, 'junk'));
    const outdated = outdatedLoupedeckProfiles(home, 'darwin');
    assert.deepEqual(outdated, [{ file, device: 'Loupedeck20' }]);
    assert.equal(rewriteLoupedeckProfiles(outdated, 'darwin'), 1);
    const now = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(now.name, 'IMPORTED1234');
    assert.equal(now.layout.layoutModes[0].touchPages.length, 5);
    assert.deepEqual(outdatedLoupedeckProfiles(home, 'darwin'), []);
    assert.ok(!readdirSync(imported).some((name) => name.endsWith('.tmp')));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

await test('Deck profiles: every Stream Deck profile can be saved for a manual import', () => {
  const out = mkdtempSync(join(tmpdir(), 'gp-deck-dl-'));
  try {
    const files = saveStreamDeckProfiles(pluginDir, out).map((file) => file.slice(out.length + 1)).sort();
    assert.deepEqual(files, ['VenueDraft Mini.streamDeckProfile', 'VenueDraft XL.streamDeckProfile', 'VenueDraft.streamDeckProfile']);
    const lp5 = saveLoupedeckPackages(out, out, 'darwin', 'VenueDraft', undefined, true).map((file) => file.slice(out.length + 1)).sort();
    assert.deepEqual(lp5, ['VenueDraft for Loupedeck CT.lp5', 'VenueDraft for Loupedeck Live.lp5']);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

await test('Loupedeck: every touch key and knob has its own picture, in the profile, the .lp5 and after an update', () => {
  const tiles = loadLoupedeckTiles(join(root, 'resources', 'loupedeck', 'tiles.json'));
  const missing = loupedeckTileKeys().filter((key) => !tiles[key]);
  assert.deepEqual(missing, [], 'run `npm run make:loupedeck` and commit resources/loupedeck/tiles.json');
  for (const key of loupedeckTileKeys()) {
    assert.ok(Buffer.from(tiles[key]!, 'base64').subarray(1, 4).toString('latin1') === 'PNG', `${key} is a PNG`);
  }
  // Every action the profile puts on a key or knob gets an icon file.
  const profile = loupedeckProfileInfo('Loupedeck20', 'darwin') as { layout: unknown };
  const used = new Set<string>();
  JSON.stringify(profile.layout, (name, value) => {
    if ((name === 'pressAction' || name === 'rotateAction') && typeof value === 'string') used.add(`${value}.ict`);
    return value;
  });
  setLoupedeckTiles(tiles);
  const home = mkdtempSync(join(tmpdir(), 'gp-ld-icons-'));
  try {
    const apps = join(home, 'Library', 'Application Support', 'Logi', 'LogiPluginService', 'Applications');
    mkdirSync(join(apps, 'Loupedeck20'), { recursive: true });
    const [target] = writeLoupedeckProfile(home, 'darwin');
    const [profileDir] = readdirSync(join(target, 'Profiles'));
    const iconDir = join(target, 'Profiles', profileDir, 'ActionIcons');
    const written = new Set(readdirSync(iconDir));
    assert.deepEqual([...used].filter((name) => !written.has(name)), [], 'every used action has an .ict');
    const ict = JSON.parse(readFileSync(join(iconDir, [...used][0]!), 'utf8'));
    assert.equal(ict.items[0].itemType, 'Image');
    assert.deepEqual(ict.items[0].area, { x: 0, y: 0, width: 100, height: 100 });

    // A profile imported before icons existed gets them on the next update,
    // and a picture the person changed is kept.
    const changed = join(iconDir, [...written][0]!);
    writeFileSync(changed, '{"mine":true}');
    rmSync(join(iconDir, [...written][1]!));
    const outdated = outdatedLoupedeckProfiles(home, 'darwin');
    assert.equal(outdated.length, 1, 'a missing picture makes the profile out of date');
    rewriteLoupedeckProfiles(outdated, 'darwin');
    assert.equal(readFileSync(changed, 'utf8'), '{"mine":true}');
    assert.equal(readdirSync(iconDir).length, written.size);
    assert.deepEqual(outdatedLoupedeckProfiles(home, 'darwin'), []);

    // The .lp5 carries the same pictures.
    const [lp5] = saveLoupedeckPackages(join(home, 'Downloads'), home, 'darwin', 'VenueDraft');
    const entries = unzip(readFileSync(lp5!));
    const inZip = [...entries.keys()].filter((name) => name.startsWith('ActionIcons/')).map((name) => name.slice(12));
    assert.deepEqual(inZip.sort(), [...written].sort());
  } finally {
    setLoupedeckTiles({});
    rmSync(home, { recursive: true, force: true });
  }
  // AI assistants read the same layout.
  const layout = loupedeckLayout();
  assert.deepEqual(layout.pages.map((page) => page.name), ['Main', 'Item', 'Wall', 'View', 'Numbers']);
  assert.ok(layout.pages.every((page) => page.keys.length === 12 && page.keys.every((k) => k.title)));
  assert.equal(layout.knobs.length, 6);
  assert.equal(layout.knobs[5]!.turn?.name, 'Zoom');
});

await test('Loupedeck: Set up saves an importable .lp5 to Downloads, laid out like a real export', () => {
  const home = mkdtempSync(join(tmpdir(), 'gp-lp5-home-'));
  try {
    const downloads = join(home, 'Downloads');
    const apps = join(home, 'Library', 'Application Support', 'Logi', 'LogiPluginService', 'Applications');
    // Nothing seen yet: one file per model.
    let files = saveLoupedeckPackages(downloads, home, 'darwin', 'VenueDraft', Buffer.from('png'));
    assert.deepEqual(
      files.map((f) => f.slice(downloads.length + 1)).sort(),
      ['VenueDraft for Loupedeck CT.lp5', 'VenueDraft for Loupedeck Live.lp5'],
    );
    // A Live seen (Loupedeck20): just that one.
    rmSync(downloads, { recursive: true, force: true });
    mkdirSync(join(apps, 'Loupedeck20', '@_defaultmac'), { recursive: true });
    files = saveLoupedeckPackages(downloads, home, 'darwin', 'VenueDraft', Buffer.from('png'));
    assert.deepEqual(files, [join(downloads, 'VenueDraft for Loupedeck Live.lp5')]);
    const entries = unzip(readFileSync(files[0]));
    // Everything at the zip root, as Loupedeck's own Export writes it.
    assert.deepEqual(
      [...entries.keys()].filter((n) => !n.endsWith('/')).sort(),
      ['ApplicationIcon.png', 'ApplicationInfo.json', 'ProfileInfo.json', 'metadata/LoupedeckPackage.yaml'],
    );
    const info = JSON.parse(entries.get('ApplicationInfo.json')!.toString('utf8'));
    const profile = JSON.parse(entries.get('ProfileInfo.json')!.toString('utf8'));
    const yaml = entries.get('metadata/LoupedeckPackage.yaml')!.toString('utf8');
    assert.equal(info.deviceType, 'Loupedeck20');
    assert.equal(profile.deviceType, 'Loupedeck20');
    assert.equal(info.processOrBundleName, 'com.groundplan.app');
    assert.equal(info.displayName, 'VenueDraft');
    assert.equal(profile.displayName, 'VenueDraft');
    assert.match(yaml, /^displayName: VenueDraft$/m);
    assert.equal(info.defaultProfileName, profile.name);
    assert.match(yaml, /^type: Profile5$/m);
    assert.ok(yaml.includes(`\nname: ${profile.name}\n`), 'yaml name is the profile name');
    assert.match(yaml, /^minimumLoupedeckVersion: $/m);
    assert.equal('packageName' in profile, false);
    assert.equal(profile.layout.layoutModes[0].touchPages[0].controls.length, 12);
    // unzip itself accepts it.
    const check = spawnSync('unzip', ['-tq', files[0]], { encoding: 'utf8' });
    if (!check.error) assert.equal(check.status, 0, check.stdout + check.stderr);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

await test('the .streamDeckPlugin file holds the plugin folder, versioned like the app', async () => {
  const out = mkdtempSync(join(tmpdir(), 'gp-sd-'));
  try {
    const file = await buildStreamDeckPlugin(pluginDir, out, '1.3.7');
    const entries = unzip(readFileSync(file));
    const manifest = JSON.parse(entries.get('com.groundplan.controls.sdPlugin/manifest.json')!.toString('utf8'));
    assert.equal(manifest.Version, '1.3.7.0');
    assert.deepEqual(
      entries.get('com.groundplan.controls.sdPlugin/bin/plugin.js'),
      readFileSync(join(pluginDir, 'bin', 'plugin.js')),
    );
    assert.ok([...entries.keys()].every((name) => name.startsWith('com.groundplan.controls.sdPlugin/')));
    // Unix permissions on every entry: without them a Mac unzips files nobody can read.
    const listing = spawnSync('unzip', ['-Z', file], { encoding: 'utf8' });
    if (!listing.error) {
      const lines = listing.stdout.split('\n').filter((line) => /com\.groundplan/.test(line));
      assert.ok(lines.length > 10);
      for (const line of lines) assert.match(line, /^(-rw-r--r--|-rwxr-xr-x|drwxr-xr-x)\s+2\.0 unx/, line);
    }
    const unzipCheck = spawnSync('unzip', ['-tq', file], { encoding: 'utf8' });
    if (!unzipCheck.error) assert.equal(unzipCheck.status, 0, unzipCheck.stdout + unzipCheck.stderr);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
  assert.equal(streamDeckVersion('1.3.7'), '1.3.7.0');
  assert.equal(streamDeckVersion('2.0.0-beta.3'), '2.0.0.0');
});

/* ---------------- the plugin process, against a stand-in Stream Deck ---------------- */

interface FakeDeck {
  port: number;
  received: Array<Record<string, unknown>>;
  send(message: Record<string, unknown>): void;
  connected: Promise<void>;
  close(): void;
}

function fakeStreamDeck(): Promise<FakeDeck> {
  return new Promise((resolve) => {
    let client: Socket | null = null;
    let ready!: () => void;
    const connected = new Promise<void>((done) => (ready = done));
    const received: Array<Record<string, unknown>> = [];
    let buffer = Buffer.alloc(0);
    const server = createServer((socket) => {
      client = socket;
      let upgraded = false;
      socket.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        if (!upgraded) {
          const end = buffer.indexOf('\r\n\r\n');
          if (end < 0) return;
          const head = buffer.subarray(0, end).toString('latin1');
          buffer = buffer.subarray(end + 4);
          const key = /sec-websocket-key:\s*(\S+)/i.exec(head)![1];
          const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
          socket.write(
            `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
          );
          upgraded = true;
        }
        for (;;) {
          if (buffer.length < 2) return;
          let length = buffer[1] & 0x7f;
          let offset = 2;
          if (length === 126) {
            length = buffer.readUInt16BE(2);
            offset = 4;
          }
          const masked = (buffer[1] & 0x80) !== 0;
          assert.ok(masked, 'client frames must be masked');
          if (buffer.length < offset + 4 + length) return;
          const mask = buffer.subarray(offset, offset + 4);
          const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length).map((b, i) => b ^ mask[i % 4]));
          const opcode = buffer[0] & 0x0f;
          buffer = buffer.subarray(offset + 4 + length);
          if (opcode === 1) {
            const message = JSON.parse(payload.toString('utf8'));
            received.push(message);
            if (message.event === 'registerPlugin') ready();
          }
        }
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port;
      resolve({
        port,
        received,
        connected,
        send(message) {
          const body = Buffer.from(JSON.stringify(message), 'utf8');
          const header =
            body.length < 126
              ? Buffer.from([0x81, body.length])
              : Buffer.from([0x81, 126, body.length >> 8, body.length & 0xff]);
          client!.write(Buffer.concat([header, body]));
        },
        close() {
          client?.destroy();
          server.close();
        },
      });
    });
  });
}

async function waitFor(check: () => boolean, what: string, ms = 5000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function pluginRound(label: string, nodeFlags: string[]): Promise<void> {
  await test(`plugin process (${label}): keys open VenueDraft links, a failed open alerts the key`, async () => {
    const bin = mkdtempSync(join(tmpdir(), 'gp-sd-bin-'));
    const log = join(bin, 'opened.txt');
    writeFileSync(log, '');
    const contextFile = join(bin, 'context.json');
    for (const name of ['open', 'xdg-open']) {
      const script = join(bin, name);
      // Records the link; "refuses" links for an unknown button so the alert path runs.
      writeFileSync(script, `#!/bin/sh\necho "$1" >> "${log}"\ncase "$1" in *no-such*) exit 1;; esac\nexit 0\n`);
      chmodSync(script, 0o755);
    }
    const deck = await fakeStreamDeck();
    const child = spawn(
      process.execPath,
      [
        ...nodeFlags,
        join(pluginDir, 'bin', 'plugin.js'),
        '-port',
        String(deck.port),
        '-pluginUUID',
        'TEST-UUID',
        '-registerEvent',
        'registerPlugin',
        '-info',
        JSON.stringify({
          application: { platform: 'mac', version: '7.4.2' },
          devices: [
            { id: 'XL-1', type: 2, size: { columns: 8, rows: 4 } },
            { id: 'PEDAL', type: 5, size: { columns: 3, rows: 1 } },
          ],
        }),
      ],
      { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GROUNDPLAN_SD_FAST: '1', GROUNDPLAN_SD_CONTEXT_FILE: contextFile }, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stderr = '';
    child.stderr!.on('data', (chunk) => (stderr += chunk));
    try {
      await deck.connected;
      assert.deepEqual(deck.received[0], { event: 'registerPlugin', uuid: 'TEST-UUID' });
      const opened = () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);

      deck.send({ event: 'keyDown', action: 'com.groundplan.controls.new-plan', context: 'k1', payload: {} });
      await waitFor(() => opened().length === 1, 'new-plan link');
      deck.send({ event: 'keyUp', action: 'com.groundplan.controls.new-plan', context: 'k1', payload: {} });
      deck.send({ event: 'keyDown', action: 'com.groundplan.controls.calculator', context: 'k2', payload: {} });
      await waitFor(() => opened().length === 2, 'calculator link');
      deck.send({ event: 'keyDown', action: 'com.someone.else.thing', context: 'k3', payload: {} });
      deck.send({ event: 'keyDown', action: 'com.groundplan.controls.no-such', context: 'k4', payload: {} });
      await waitFor(() => deck.received.some((m) => m.event === 'showAlert'), 'showAlert');
      assert.deepEqual(opened(), [
        'groundplan://run/new-plan',
        'groundplan://run/calculator',
        'groundplan://run/no-such',
      ]);
      assert.deepEqual(
        deck.received.filter((m) => m.event === 'showAlert'),
        [{ event: 'showAlert', context: 'k4' }],
      );

      // VenueDraft starts: the XL shows the VenueDraft profile; the pedal has none.
      const switches = () => deck.received.filter((m) => m.event === 'switchToProfile');
      deck.send({ event: 'applicationDidLaunch', payload: { application: 'com.groundplan.app' } });
      await waitFor(() => switches().length === 1, 'switch to the VenueDraft profile');
      assert.deepEqual(switches()[0], {
        event: 'switchToProfile',
        context: 'TEST-UUID',
        device: 'XL-1',
        payload: { profile: 'profiles/VenueDraft XL', page: 0 },
      });
      // Our button showing on the XL confirms the profile: no retry for it.
      deck.send({ event: 'willAppear', action: 'com.groundplan.controls.hand', context: 'x1', device: 'XL-1', payload: {} });
      // A Mini plugged in while VenueDraft runs gets its profile too.
      deck.send({ event: 'deviceDidConnect', device: 'MINI-1', deviceInfo: { type: 1 } });
      await waitFor(() => switches().length === 2, 'switch the new Mini');
      assert.deepEqual(switches()[1].payload, { profile: 'profiles/VenueDraft Mini', page: 0 });
      // The Mini's switch was dropped (no button appeared): it is tried again, once in test timing.
      await waitFor(() => switches().length === 3, 'retry the Mini');
      assert.deepEqual([switches()[2].device, switches()[2].payload], ['MINI-1', { profile: 'profiles/VenueDraft Mini', page: 0 }]);
      await new Promise((done) => setTimeout(done, 600));
      assert.equal(switches().length, 3, 'the confirmed XL is not switched again');
      // Selecting an item in VenueDraft: the confirmed XL flips to the Item page at once.
      writeFileSync(contextFile, JSON.stringify({ context: 'item' }));
      await waitFor(() => switches().length === 4, 'switch to the Item page');
      assert.deepEqual([switches()[3].device, switches()[3].payload], ['XL-1', { profile: 'profiles/VenueDraft XL', page: 1 }]);
      // Back to nothing selected: the Main page.
      writeFileSync(contextFile, JSON.stringify({ context: 'main' }));
      await waitFor(() => switches().length === 5, 'switch back to the Main page');
      assert.deepEqual(switches()[4].payload, { profile: 'profiles/VenueDraft XL', page: 0 });
      // VenueDraft quits: both go back to what they showed before.
      deck.send({ event: 'applicationDidTerminate', payload: { application: 'com.groundplan.app' } });
      await waitFor(() => switches().length === 7, 'switch back');
      assert.deepEqual(
        switches().slice(5).map((m) => [m.device, m.payload]).sort(),
        [
          ['MINI-1', {}],
          ['XL-1', {}],
        ],
      );

      // A long message (Stream Deck's didReceiveSettings can be big) still parses.
      deck.send({ event: 'didReceiveGlobalSettings', payload: { settings: { pad: 'x'.repeat(5000) } } });
      deck.send({ event: 'keyDown', action: 'com.groundplan.controls.hand', context: 'k5', payload: {} });
      await waitFor(() => opened().length === 4, 'hand link after a long message');

      // Stream Deck quitting ends the plugin.
      const exited = new Promise<number | null>((done) => child.once('exit', (code) => done(code)));
      deck.close();
      assert.equal(await exited, 0);
    } finally {
      child.kill();
      deck.close();
      rmSync(bin, { recursive: true, force: true });
      if (failures) console.error(stderr);
    }
  });
}

if (process.platform === 'win32') {
  console.log('skip plugin process tests on Windows (they stand in for `open` with a shell script)');
} else {
  // Stream Deck runs plugins on Node 20, which has no built-in WebSocket: the
  // plugin's own client. Newer Node has one: the plugin uses that instead.
  await pluginRound('own WebSocket client', ['--no-experimental-websocket']);
  if (typeof (globalThis as { WebSocket?: unknown }).WebSocket === 'function') {
    await pluginRound('built-in WebSocket', []);
  }
}

if (failures) {
  console.error(`${failures} control-surface test(s) failed`);
  process.exit(1);
}
console.log('control-surface: all passed');
}

void main();
