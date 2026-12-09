/**
 * VenueDraft buttons for Elgato Stream Deck.
 *
 * Each key opens a `groundplan://run/<key>` link. VenueDraft registers that
 * link type, so the press brings VenueDraft forward (starting it if it is not
 * running) and runs the same command as its menu. No network, no account, no
 * settings: the plugin never talks to anything but the Stream Deck app and
 * the operating system's "open this link" call.
 *
 * Plain Node with no dependencies, so it runs on the Node 20 the Stream Deck
 * app ships, without a build step. Source: kxd21/venuedraft,
 * resources/stream-deck/.
 */

'use strict';

const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const net = require('node:net');

const ACTION_PREFIX = 'com.groundplan.controls.';

/** A short log beside the plugin (logs/plugin.log), for when a key seems to do nothing. */
function log(line) {
  try {
    const fs = require('node:fs');
    const path = require('node:path');
    const dir = path.join(__dirname, '..', 'logs');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'plugin.log');
    if (fs.existsSync(file) && fs.statSync(file).size > 256 * 1024) fs.renameSync(file, `${file}.1`);
    fs.appendFileSync(file, `${new Date().toISOString()} ${line}\n`);
  } catch {
    // Logging must never stop a key from working.
  }
}
const KEY_PATTERN = /^[a-z0-9-]+$/;

/** `-port 28196 -pluginUUID X -registerEvent registerPlugin -info {...}` */
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length - 1; i++) {
    if (argv[i].startsWith('-')) out[argv[i].replace(/^-+/, '')] = argv[i + 1];
  }
  return out;
}

/** The VenueDraft link for a Stream Deck action UUID, or null. */
function linkForAction(action) {
  if (typeof action !== 'string' || !action.startsWith(ACTION_PREFIX)) return null;
  const key = action.slice(ACTION_PREFIX.length);
  return KEY_PATTERN.test(key) ? `groundplan://run/${key}` : null;
}

/** Asks the OS to open a link; calls back with false if nothing handled it. */
function openLink(url, done) {
  let child;
  try {
    child =
      process.platform === 'win32'
        ? // Hands the link to its registered app without a shell, so no quoting games.
          spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true, stdio: 'ignore' })
        : process.platform === 'darwin'
          ? spawn('open', [url], { stdio: 'ignore' })
          : spawn('xdg-open', [url], { stdio: 'ignore' });
  } catch {
    done(false);
    return;
  }
  child.once('error', () => done(false));
  child.once('exit', (code) => done(code === 0));
}

/* ------------------------------------------------------------------------ */
/* A small WebSocket client. Node 20 has no WebSocket unless a flag is set,  */
/* and the Stream Deck app only speaks short JSON text messages on loopback. */
/* ------------------------------------------------------------------------ */

function connectSocket(port, handlers) {
  if (typeof globalThis.WebSocket === 'function') {
    const ws = new globalThis.WebSocket(`ws://127.0.0.1:${port}`);
    ws.addEventListener('open', () => handlers.open());
    ws.addEventListener('message', (event) => handlers.message(String(event.data)));
    ws.addEventListener('close', () => handlers.close());
    ws.addEventListener('error', () => handlers.close());
    return { send: (text) => ws.send(text) };
  }
  return rawSocket(port, handlers);
}

function rawSocket(port, handlers) {
  const key = crypto.randomBytes(16).toString('base64');
  const expectedAccept = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');
  const socket = net.connect(port, '127.0.0.1');
  let upgraded = false;
  let buffer = Buffer.alloc(0);
  let fragments = [];
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    socket.destroy();
    handlers.close();
  };

  const writeFrame = (opcode, payload) => {
    const mask = crypto.randomBytes(4);
    const length = payload.length;
    let header;
    if (length < 126) {
      header = Buffer.from([0x80 | opcode, 0x80 | length]);
    } else if (length < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(length, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(length), 2);
    }
    const masked = Buffer.alloc(length);
    for (let i = 0; i < length; i++) masked[i] = payload[i] ^ mask[i % 4];
    socket.write(Buffer.concat([header, mask, masked]));
  };

  const readFrames = () => {
    for (;;) {
      if (buffer.length < 2) return;
      const fin = (buffer[0] & 0x80) !== 0;
      const opcode = buffer[0] & 0x0f;
      const isMasked = (buffer[1] & 0x80) !== 0;
      let length = buffer[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        length = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskOffset = offset;
      if (isMasked) offset += 4;
      if (buffer.length < offset + length) return;
      let payload = buffer.subarray(offset, offset + length);
      if (isMasked) {
        const mask = buffer.subarray(maskOffset, maskOffset + 4);
        payload = Buffer.from(payload.map((byte, i) => byte ^ mask[i % 4]));
      }
      buffer = buffer.subarray(offset + length);

      if (opcode === 0x8) {
        close();
        return;
      }
      if (opcode === 0x9) {
        writeFrame(0xa, payload);
        continue;
      }
      if (opcode === 0xa) continue;
      if (opcode === 0x1 || opcode === 0x0) {
        fragments.push(Buffer.from(payload));
        if (fin) {
          const text = Buffer.concat(fragments).toString('utf8');
          fragments = [];
          handlers.message(text);
        }
      }
    }
  };

  socket.on('connect', () => {
    socket.write(
      [
        'GET / HTTP/1.1',
        `Host: 127.0.0.1:${port}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
        '',
        '',
      ].join('\r\n'),
    );
  });
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    if (!upgraded) {
      const end = buffer.indexOf('\r\n\r\n');
      if (end < 0) return;
      const head = buffer.subarray(0, end).toString('latin1');
      buffer = buffer.subarray(end + 4);
      const accept = /\r\nsec-websocket-accept:\s*(\S+)/i.exec(head);
      if (!/^HTTP\/1\.1 101/.test(head) || !accept || accept[1] !== expectedAccept) {
        close();
        return;
      }
      upgraded = true;
      handlers.open();
    }
    readFrames();
  });
  socket.on('error', close);
  socket.on('close', close);

  return { send: (text) => writeFrame(0x1, Buffer.from(text, 'utf8')) };
}

/* ------------------------------------------------------------------------ */

/**
 * Bundled VenueDraft profiles by Stream Deck device type (manifest "Profiles").
 * Read from our own manifest so the two never disagree.
 */
/** Profile pages, in the order the app's contexts map to (src/shell/control-surface.ts). */
const CONTEXTS = ['main', 'item', 'wall', 'view', 'numbers'];

/**
 * Follows the context.json VenueDraft writes beside this plugin and calls
 * back with its context whenever it changes.
 */
function watchContext(onContext, file = require('node:path').join(__dirname, '..', 'context.json'), interval = 150) {
  const fs = require('node:fs');
  let last = null;
  const read = () => {
    let context = 'main';
    try {
      const value = JSON.parse(fs.readFileSync(file, 'utf8')).context;
      if (CONTEXTS.includes(value)) context = value;
    } catch {
      return; // Not written yet, or caught mid-swap: keep the last one.
    }
    if (context === last) return;
    last = context;
    onContext(context);
  };
  fs.watchFile(file, { interval, persistent: false }, read);
  read();
  return () => fs.unwatchFile(file, read);
}

function profilesByDeviceType() {
  const out = new Map();
  try {
    const manifest = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'manifest.json'), 'utf8'));
    for (const profile of manifest.Profiles || []) out.set(profile.DeviceType, profile.Name);
  } catch {
    // No manifest next to us (tests): no profile switching.
  }
  return out;
}

/**
 * Brings up the VenueDraft profile on every deck that has one while
 * VenueDraft runs, and puts each deck back on its previous profile when
 * VenueDraft quits. Stream Deck reports the launch and quit because the
 * manifest lists VenueDraft under ApplicationsToMonitor.
 */
function createProfileSwitcher(send, pluginUUID, info, profiles, timing = {}) {
  /** device id → device type */
  const devices = new Map();
  for (const device of (info && info.devices) || []) devices.set(device.id, device.type);
  let groundplanRunning = false;
  const switched = new Set();

  // The first switch imports the bundled profile into Stream Deck. Right after
  // Stream Deck starts, its profile manager is busy and drops the import
  // ("Another operation is already in progress"), and two decks importing at
  // once collide the same way. So: wait for start-up to settle, then one
  // switch at a time, spaced out.
  const startDelay = timing.startDelay ?? 6000;
  const spacing = timing.spacing ?? 2500;
  const queue = [];
  let readyAt = Date.now() + startDelay;
  let timer = null;
  const pump = () => {
    timer = null;
    if (!queue.length) return;
    const wait = readyAt - Date.now();
    if (wait > 0) {
      timer = setTimeout(pump, wait);
      return;
    }
    const next = queue.shift();
    log(`switchToProfile ${next.device} ${next.payload.profile ?? '(previous)'}`);
    send(next);
    readyAt = Date.now() + spacing;
    if (queue.length) timer = setTimeout(pump, spacing);
  };
  const enqueue = (message) => {
    // A newer request for the same deck replaces one still waiting.
    const waiting = queue.findIndex((queued) => queued.device === message.device);
    if (waiting >= 0) queue.splice(waiting, 1);
    queue.push(message);
    if (!timer) pump();
  };

  // The first switch also makes Stream Deck ask "Install Profile(s)?" once,
  // and every switch waits on that click; a second deck's switch made
  // meanwhile is dropped. So keep switching each deck until it shows one of
  // our buttons (willAppear from that deck), a few times, further apart.
  const retryDelays = timing.retryDelays ?? [10000, 20000, 40000, 80000];
  const confirmed = new Set();
  const retries = new Map();
  const cancelRetry = (device) => {
    clearTimeout(retries.get(device));
    retries.delete(device);
  };
  // The page that fits what the person is doing in VenueDraft (see CONTEXTS).
  let page = 0;
  const switchTo = (device, attempt) => {
    const profile = profiles.get(devices.get(device));
    if (!profile || !groundplanRunning || confirmed.has(device)) return;
    enqueue({ event: 'switchToProfile', context: pluginUUID, device, payload: { profile, page } });
    if (attempt < retryDelays.length) {
      retries.set(device, setTimeout(() => switchTo(device, attempt + 1), retryDelays[attempt]));
    }
  };
  const show = (device) => {
    if (!profiles.get(devices.get(device)) || switched.has(device)) return;
    switched.add(device);
    switchTo(device, 0);
  };

  return {
    /**
     * VenueDraft says what the person is doing: show that page. Decks already
     * showing the profile switch at once (no import can collide); the others
     * pick the page up on their next (re)try.
     */
    setContext(context) {
      const next = Math.max(0, CONTEXTS.indexOf(context));
      if (next === page) return;
      page = next;
      if (!groundplanRunning) return;
      for (const device of confirmed) {
        const profile = profiles.get(devices.get(device));
        if (!profile) continue;
        log(`page ${context} on ${device}`);
        send({ event: 'switchToProfile', context: pluginUUID, device, payload: { profile, page } });
      }
    },
    handle(message) {
      switch (message.event) {
        case 'deviceDidConnect':
          devices.set(message.device, message.deviceInfo && message.deviceInfo.type);
          if (groundplanRunning) show(message.device);
          return true;
        case 'deviceDidDisconnect':
          devices.delete(message.device);
          switched.delete(message.device);
          confirmed.delete(message.device);
          cancelRetry(message.device);
          return true;
        case 'willAppear':
          // One of our buttons is on that deck: the profile is showing.
          if (message.device && switched.has(message.device) && !confirmed.has(message.device)) {
            confirmed.add(message.device);
            cancelRetry(message.device);
            log(`profile showing on ${message.device}`);
          }
          return false;
        case 'applicationDidLaunch':
          log('VenueDraft started');
          groundplanRunning = true;
          for (const device of devices.keys()) show(device);
          return true;
        case 'applicationDidTerminate':
          log('VenueDraft quit');
          groundplanRunning = false;
          for (const device of retries.keys()) cancelRetry(device);
          confirmed.clear();
          for (const device of switched) {
            // No profile: Stream Deck goes back to the one shown before.
            enqueue({ event: 'switchToProfile', context: pluginUUID, device, payload: {} });
          }
          switched.clear();
          return true;
        default:
          return false;
      }
    },
  };
}

function main(argv) {
  const args = parseArgs(argv);
  const port = Number(args.port);
  if (!port || !args.pluginUUID || !args.registerEvent) {
    console.error('VenueDraft buttons: started without Stream Deck arguments.');
    process.exit(1);
  }

  let info = {};
  try {
    info = JSON.parse(args.info || '{}');
  } catch {
    // Older Stream Deck builds always send it; carry on without device info.
  }
  const switcher = createProfileSwitcher(
    (message) => socket.send(JSON.stringify(message)),
    args.pluginUUID,
    info,
    profilesByDeviceType(),
    // Tests run the plugin with short delays.
    process.env.GROUNDPLAN_SD_FAST ? { startDelay: 50, spacing: 50, retryDelays: [400] } : {},
  );
  // VenueDraft writes what the person is doing; show the matching page.
  watchContext(
    (context) => switcher.setContext(context),
    process.env.GROUNDPLAN_SD_CONTEXT_FILE || undefined,
    process.env.GROUNDPLAN_SD_FAST ? 30 : 150,
  );

  const socket = connectSocket(port, {
    open() {
      log(`connected to Stream Deck; devices ${JSON.stringify(((info && info.devices) || []).map((d) => [d.id, d.type]))}`);
      socket.send(JSON.stringify({ event: args.registerEvent, uuid: args.pluginUUID }));
    },
    message(text) {
      let message;
      try {
        message = JSON.parse(text);
      } catch {
        return;
      }
      if (switcher.handle(message)) return;
      if (message.event !== 'keyDown' && message.event !== 'dialDown' && message.event !== 'touchTap') return;
      const url = linkForAction(message.action);
      if (!url) return;
      openLink(url, (ok) => {
        log(`${message.event} ${url} ${ok ? 'opened' : 'FAILED'}`);
        if (ok) return;
        // VenueDraft missing, or this copy never registered its links: say so
        // on the key, and let the Stream Deck app try the link itself.
        socket.send(JSON.stringify({ event: 'showAlert', context: message.context }));
        socket.send(JSON.stringify({ event: 'openUrl', payload: { url } }));
      });
    },
    close() {
      // The Stream Deck app restarts its plugins; nothing to clean up.
      process.exit(0);
    },
  });
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { parseArgs, linkForAction, connectSocket, createProfileSwitcher, watchContext, CONTEXTS };
