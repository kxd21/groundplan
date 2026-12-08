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
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

import { isCommandId } from '../src/shell/command-ids.js';
import { COMMAND_CATALOG } from '../src/renderer/src/commands.js';
import {
  CONTROL_SURFACE_ACTIONS,
  controlUrl,
  controlUrlFromArgv,
  parseControlUrl,
} from '../src/shell/control-surface.js';
import { buildStreamDeckPlugin, streamDeckVersion } from '../src/main/stream-deck.js';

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
    assert.ok(!/delete|ai\.|settings|window\./.test(action.command), action.command);
  }
});

await test('argv: Windows and Linux hand the link over on the command line', () => {
  assert.equal(
    controlUrlFromArgv(['C:\\Groundplan\\Groundplan.exe', '--allow-file-access', 'groundplan://run/save']),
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
    assert.ok(isCommandId(action.command), action.command);
    assert.ok(COMMAND_CATALOG.some((def) => def.id === action.command), `${action.command} missing from ⌘K`);
    assert.ok(app.includes(`case '${action.command}'`), `App.tsx has no case for ${action.command}`);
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
  await test(`plugin process (${label}): keys open Groundplan links, a failed open alerts the key`, async () => {
    const bin = mkdtempSync(join(tmpdir(), 'gp-sd-bin-'));
    const log = join(bin, 'opened.txt');
    writeFileSync(log, '');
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
        '{}',
      ],
      { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, stdio: ['ignore', 'pipe', 'pipe'] },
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
