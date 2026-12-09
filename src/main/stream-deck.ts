/**
 * The VenueDraft buttons for Elgato Stream Deck.
 *
 * The plugin folder ships inside the app (resources/stream-deck). Settings →
 * Stream Deck & Loupedeck zips it into a `.streamDeckPlugin` file and opens it;
 * the Stream Deck app owns that file type and installs the buttons itself, so
 * there is nothing to sign and nothing for VenueDraft to copy into another
 * app's folders.
 *
 * No Electron imports: `npm run pack:stream-deck` and the tests use this too.
 */

import * as zlib from 'node:zlib';
import { execFile, spawn } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

export const STREAM_DECK_PLUGIN_FILE = 'VenueDraft.streamDeckPlugin';

/** Whether the Stream Deck app looks installed for this user. */
export function streamDeckInstalled(home: string, platform: NodeJS.Platform): boolean {
  const candidates =
    platform === 'darwin'
      ? [
          join(home, 'Library', 'Application Support', 'com.elgato.StreamDeck'),
          '/Applications/Elgato Stream Deck.app',
        ]
      : platform === 'win32'
        ? [
            join(process.env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'Elgato', 'StreamDeck'),
            join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Elgato', 'StreamDeck'),
          ]
        : [];
  return candidates.some((path) => existsSync(path));
}

/**
 * Stream Deck names a page's folder after the page UUID: its 128 bits shifted
 * left by 2, written as 26 base-32 digits (0-9, A-W without U), then "Z".
 * Any other name loads as "no pages" and the whole import fails.
 */
export function profilePageFolder(pageId: string): string {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTVW';
  let n = BigInt(`0x${pageId.replace(/-/g, '')}`) << 2n;
  let out = '';
  for (let i = 0; i < 26; i++) {
    out = alphabet[Number(n & 31n)] + out;
    n >>= 5n;
  }
  return `${out}Z`;
}

/** Stream Deck versions have four parts. */
export function streamDeckVersion(appVersion: string): string {
  const parts = appVersion
    .split(/[-+]/)[0]
    .split('.')
    .map((part) => Number.parseInt(part, 10))
    .filter(Number.isFinite);
  while (parts.length < 4) parts.push(0);
  return parts.slice(0, 4).join('.');
}

/** Stream Deck's own plugins folder for this user. */
export function streamDeckPluginsDir(home: string, platform: NodeJS.Platform): string | null {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'com.elgato.StreamDeck', 'Plugins');
  if (platform === 'win32') {
    return join(process.env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'Elgato', 'StreamDeck', 'Plugins');
  }
  return null;
}

/** The VenueDraft plugin version Stream Deck has, or null when it has none. */
/**
 * What the person is doing in the app, for the plugin to follow. The app
 * writes it into the installed plugin's folder (the one place both sides know
 * without settings); the plugin watches the file and switches profile page.
 */
export const CONTEXT_FILE = 'context.json';

/** Writes `context` for the installed plugin; does nothing when it isn't installed. */
export function writeStreamDeckContext(
  home: string,
  platform: NodeJS.Platform,
  context: string,
  folder = 'com.groundplan.controls.sdPlugin',
): boolean {
  const dir = streamDeckPluginsDir(home, platform);
  if (!dir || !existsSync(join(dir, folder, 'manifest.json'))) return false;
  const file = join(dir, folder, CONTEXT_FILE);
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify({ context, at: Date.now() }) + '\n');
  renameSync(temp, file);
  return true;
}

export function installedStreamDeckPluginVersion(
  home: string,
  platform: NodeJS.Platform,
  folder = 'com.groundplan.controls.sdPlugin',
): string | null {
  const dir = streamDeckPluginsDir(home, platform);
  if (!dir) return null;
  try {
    const manifest = JSON.parse(readFileSync(join(dir, folder, 'manifest.json'), 'utf8')) as { Version?: unknown };
    return typeof manifest.Version === 'string' ? manifest.Version : '0.0.0.0';
  } catch {
    return null;
  }
}

/**
 * Puts the plugin straight into Stream Deck's Plugins folder, the way
 * Elgato's own developer tools do. No marketplace, no file to double-click.
 * Stream Deck loads it the next time it starts (see restartStreamDeck).
 *
 * Writes beside the old copy and swaps, so a half-copied plugin never sits
 * where Stream Deck looks.
 */
export function installStreamDeckPluginFolder(
  pluginDir: string,
  home: string,
  platform: NodeJS.Platform,
  appVersion: string,
): string {
  const pluginsDir = streamDeckPluginsDir(home, platform);
  if (!pluginsDir) throw new Error('Stream Deck runs on macOS and Windows only.');
  if (!existsSync(join(pluginDir, 'manifest.json'))) {
    throw new Error(`The Stream Deck plugin is missing from this copy of VenueDraft (${pluginDir}).`);
  }
  mkdirSync(pluginsDir, { recursive: true });
  const folder = basename(pluginDir);
  const target = join(pluginsDir, folder);
  const staging = join(pluginsDir, `.${folder}.installing`);
  rmSync(staging, { recursive: true, force: true });
  // dereference: inside an app bundle, never copy a link that points back into it.
  cpSync(pluginDir, staging, {
    recursive: true,
    dereference: true,
    filter: (source) => !['logs', '.DS_Store', CONTEXT_FILE].includes(basename(source)),
  });
  for (const file of listFiles(staging)) {
    try {
      chmodSync(file, file.endsWith('.js') ? 0o755 : 0o644);
    } catch {
      // Windows ignores modes.
    }
  }
  const manifestPath = join(staging, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
  manifest.Version = streamDeckVersion(appVersion);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  rmSync(target, { recursive: true, force: true });
  renameSync(staging, target);
  return target;
}

function run(command: string, args: string[]): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 15_000, windowsHide: true }, (error, stdout) => {
      const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
      resolve({ code, stdout: String(stdout ?? '') });
    });
  });
}

const STREAM_DECK_BUNDLE_ID = 'com.elgato.StreamDeck';

export async function streamDeckRunning(platform: NodeJS.Platform): Promise<boolean> {
  if (platform === 'darwin') return (await run('/usr/bin/pgrep', ['-x', 'Stream Deck'])).code === 0;
  if (platform === 'win32') {
    const { stdout } = await run('tasklist', ['/FI', 'IMAGENAME eq StreamDeck.exe', '/NH']);
    return /StreamDeck\.exe/i.test(stdout);
  }
  return false;
}

/**
 * Quits Stream Deck if it is running and opens it again, so it loads the
 * plugin just copied in. Returns whether Stream Deck is running afterwards.
 */
export async function restartStreamDeck(platform: NodeJS.Platform): Promise<boolean> {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  if (platform === 'darwin') {
    if (await streamDeckRunning(platform)) {
      await run('/usr/bin/osascript', ['-e', `tell application id "${STREAM_DECK_BUNDLE_ID}" to quit`]);
      for (let i = 0; i < 40 && (await streamDeckRunning(platform)); i++) await wait(250);
      if (await streamDeckRunning(platform)) await run('/usr/bin/pkill', ['-x', 'Stream Deck']);
      await wait(500);
    }
    // -g: start it in the background; VenueDraft stays in front.
    await run('/usr/bin/open', ['-g', '-b', STREAM_DECK_BUNDLE_ID]);
  } else if (platform === 'win32') {
    if (await streamDeckRunning(platform)) {
      await run('taskkill', ['/IM', 'StreamDeck.exe']);
      for (let i = 0; i < 20 && (await streamDeckRunning(platform)); i++) await wait(250);
      if (await streamDeckRunning(platform)) await run('taskkill', ['/F', '/IM', 'StreamDeck.exe']);
      await wait(500);
    }
    const exe = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Elgato', 'StreamDeck', 'StreamDeck.exe');
    if (existsSync(exe)) spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
  } else {
    return false;
  }
  for (let i = 0; i < 40; i++) {
    if (await streamDeckRunning(platform)) return true;
    await wait(250);
  }
  return false;
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir).sort()) {
    // logs/: what a plugin run (or its test) wrote beside itself; never shipped.
    if (entry === '.DS_Store' || entry === 'Thumbs.db' || entry === 'logs' || entry === CONTEXT_FILE) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

/**
 * Zips the `.sdPlugin` folder into `outDir/VenueDraft.streamDeckPlugin`, with
 * the plugin version set to the app's so a newer VenueDraft updates the buttons.
 */
export async function buildStreamDeckPlugin(pluginDir: string, outDir: string, appVersion: string): Promise<string> {
  if (!existsSync(join(pluginDir, 'manifest.json'))) {
    throw new Error(`The Stream Deck plugin is missing from this copy of VenueDraft (${pluginDir}).`);
  }
  const folder = basename(pluginDir);
  const entries: ZipEntry[] = listFiles(pluginDir).map((file) => {
    const name = `${folder}/${relative(pluginDir, file).split(sep).join('/')}`;
    let data = readFileSync(file);
    if (name === `${folder}/manifest.json`) {
      const manifest = JSON.parse(data.toString('utf8')) as Record<string, unknown>;
      manifest.Version = streamDeckVersion(appVersion);
      data = Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    }
    return { name, data, executable: name.endsWith('.js') };
  });
  // Folder entries first, so every unzipper (Stream Deck's included) makes
  // the folders before it writes files into them.
  const folders = new Set<string>();
  for (const entry of entries) {
    const parts = entry.name.split('/');
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/') + '/');
  }
  entries.unshift(...[...folders].sort().map((name) => ({ name, data: Buffer.alloc(0) })));
  mkdirSync(outDir, { recursive: true });
  const target = join(outDir, STREAM_DECK_PLUGIN_FILE);
  writeFileSync(target, zip(entries));
  return target;
}

export interface ZipEntry {
  /** Forward slashes; a folder ends with `/` and has no data. */
  name: string;
  data: Buffer;
  /** Mode 755 rather than 644 (a folder is always 755). */
  executable?: boolean;
}

/**
 * Unix permissions for an entry, in the high 16 bits of "external attributes".
 *
 * Without them macOS unzips files with no permissions at all: the Stream Deck
 * app then installs a plugin it cannot read, and the buttons do nothing. This
 * was the 1.3.8 bug.
 */
function externalAttributes(entry: ZipEntry): number {
  if (entry.name.endsWith('/')) return ((0o040755 << 16) | 0x10) >>> 0;
  return ((entry.executable ? 0o100755 : 0o100644) << 16) >>> 0;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  const native = (zlib as unknown as { crc32?: (data: Buffer) => number }).crc32;
  if (typeof native === 'function') return native(data) >>> 0;
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** A plain deflate zip (what the Stream Deck app, Finder and Explorer all read). */
export function zip(entries: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  // 1 Jan 2026 00:00 in DOS time; fixed so the same input gives the same file.
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const compressed = zlib.deflateRawSync(entry.data, { level: 9 });
    const stored = entry.data.length === 0 || compressed.length >= entry.data.length;
    const body = stored ? entry.data : compressed;
    const crc = crc32(entry.data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // made by: Unix, so the permissions below count
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(stored ? 0 : 8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(externalAttributes(entry), 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.length + name.length + body.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

/** The bundled .streamDeckProfile files (VenueDraft XL, VenueDraft, VenueDraft Mini). */
export function bundledStreamDeckProfiles(pluginDir: string): string[] {
  const manifest = JSON.parse(readFileSync(join(pluginDir, 'manifest.json'), 'utf8')) as {
    Profiles?: Array<{ Name?: unknown }>;
  };
  return (manifest.Profiles ?? [])
    .map((profile) => (typeof profile.Name === 'string' ? join(pluginDir, `${profile.Name}.streamDeckProfile`) : ''))
    .filter((file) => file && existsSync(file));
}

/**
 * Copies the Stream Deck profiles into `outDir` so the person can import one
 * again by double-clicking it (Stream Deck opens .streamDeckProfile files).
 */
export function saveStreamDeckProfiles(pluginDir: string, outDir: string): string[] {
  mkdirSync(outDir, { recursive: true });
  return bundledStreamDeckProfiles(pluginDir).map((source) => {
    const file = join(outDir, basename(source));
    copyFileSync(source, file);
    return file;
  });
}
