/**
 * The Groundplan buttons for Elgato Stream Deck.
 *
 * The plugin folder ships inside the app (resources/stream-deck). Settings →
 * Stream Deck & Loupedeck zips it into a `.streamDeckPlugin` file and opens it;
 * the Stream Deck app owns that file type and installs the buttons itself, so
 * there is nothing to sign and nothing for Groundplan to copy into another
 * app's folders.
 *
 * No Electron imports: `npm run pack:stream-deck` and the tests use this too.
 */

import * as zlib from 'node:zlib';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

export const STREAM_DECK_PLUGIN_FILE = 'Groundplan.streamDeckPlugin';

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

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir).sort()) {
    if (entry === '.DS_Store' || entry === 'Thumbs.db') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

/**
 * Zips the `.sdPlugin` folder into `outDir/Groundplan.streamDeckPlugin`, with
 * the plugin version set to the app's so a newer Groundplan updates the buttons.
 */
export async function buildStreamDeckPlugin(pluginDir: string, outDir: string, appVersion: string): Promise<string> {
  if (!existsSync(join(pluginDir, 'manifest.json'))) {
    throw new Error(`The Stream Deck plugin is missing from this copy of Groundplan (${pluginDir}).`);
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
    return { name, data };
  });
  mkdirSync(outDir, { recursive: true });
  const target = join(outDir, STREAM_DECK_PLUGIN_FILE);
  writeFileSync(target, zip(entries));
  return target;
}

export interface ZipEntry {
  name: string;
  data: Buffer;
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
    const stored = compressed.length >= entry.data.length;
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
    central.writeUInt16LE(20, 4);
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
    central.writeUInt32LE(0, 38);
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
