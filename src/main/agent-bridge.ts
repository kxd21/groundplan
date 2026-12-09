/**
 * The local doorway an AI assistant uses to draw in the open window.
 *
 * Off unless the user switches it on in Settings. When on, it listens on
 * 127.0.0.1 only, on a port the OS picks, and writes the port plus a random
 * token to `agent-bridge.json` in the user-data folder (readable by this user
 * only). The MCP server an assistant launches reads that file to find us.
 *
 * Requests from a browser are refused outright (any `Origin` header, or a
 * `Host` that is not loopback), so a web page cannot reach this even if it
 * guesses the port: only a local program that can read the user's own files
 * gets the token.
 */

import { createServer, type IncomingMessage, type Server } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, unlinkSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';

import {
  BRIDGE_FILE_NAME,
  isAgentTool,
  type BridgeCallReply,
  type BridgeCallRequest,
  type BridgeInfo,
} from '../agent/protocol.js';

export type AgentDispatch = (tool: string, args: Record<string, unknown>) => Promise<BridgeCallReply>;

const MAX_BODY = 1024 * 1024;

let server: Server | null = null;
let info: BridgeInfo | null = null;
let filePath = '';
/** One call at a time: the app has one document and one undo stack. */
let queue: Promise<unknown> = Promise.resolve();

export interface AgentBridgeStatus {
  listening: boolean;
  port?: number;
  file?: string;
  /** Tool calls an assistant has made since the app started. */
  calls: number;
  /** When the last one came in (ms since epoch), so Settings can show it working. */
  lastCallAt?: number;
}

let calls = 0;
let lastCallAt: number | undefined;

export function agentBridgeStatus(): AgentBridgeStatus {
  return info
    ? { listening: true, port: info.port, file: filePath, calls, lastCallAt }
    : { listening: false, calls, lastCallAt };
}

function tokenMatches(header: string | undefined, token: string): boolean {
  const presented = Buffer.from(header?.replace(/^Bearer\s+/i, '') ?? '');
  const expected = Buffer.from(token);
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('request too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export async function startAgentBridge(
  userDataDir: string,
  appVersion: string,
  dispatch: AgentDispatch,
): Promise<AgentBridgeStatus> {
  if (server) return agentBridgeStatus();
  const token = randomBytes(32).toString('hex');

  const created = createServer((req, res) => {
    const send = (status: number, reply: BridgeCallReply) => {
      const body = JSON.stringify(reply);
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(body);
    };
    const host = String(req.headers.host ?? '');
    if (req.headers.origin || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) {
      send(403, { ok: false, reason: 'browser requests are not accepted' });
      return;
    }
    if (!tokenMatches(req.headers.authorization, token)) {
      send(401, { ok: false, reason: 'missing or wrong token' });
      return;
    }
    if (req.method !== 'POST' || req.url !== '/call') {
      send(404, { ok: false, reason: 'POST /call only' });
      return;
    }
    void readBody(req)
      .then(async (raw) => {
        const call = JSON.parse(raw) as BridgeCallRequest;
        const tool = String(call?.tool ?? '');
        if (!isAgentTool(tool)) {
          send(400, { ok: false, reason: `unknown tool: ${tool}` });
          return;
        }
        const args = call.args && typeof call.args === 'object' && !Array.isArray(call.args) ? call.args : {};
        calls++;
        lastCallAt = Date.now();
        const run = queue.then(() => dispatch(tool, args));
        queue = run.catch(() => undefined);
        const reply = await run;
        send(200, reply);
      })
      .catch((err: unknown) => send(400, { ok: false, reason: err instanceof Error ? err.message : String(err) }));
  });

  await new Promise<void>((resolve, reject) => {
    created.once('error', reject);
    created.listen(0, '127.0.0.1', () => resolve());
  });
  server = created;
  const port = (created.address() as AddressInfo).port;
  info = {
    format: 'groundplan-agent-bridge',
    version: 1,
    port,
    token,
    pid: process.pid,
    appVersion,
    startedAt: new Date().toISOString(),
  };
  filePath = join(userDataDir, BRIDGE_FILE_NAME);
  writeFileSync(filePath, JSON.stringify(info, null, 2), { mode: 0o600 });
  try {
    chmodSync(filePath, 0o600);
  } catch {
    // Windows ignores POSIX modes; the file sits in the per-user profile.
  }
  return agentBridgeStatus();
}

export async function stopAgentBridge(): Promise<void> {
  const closing = server;
  server = null;
  info = null;
  if (filePath && existsSync(filePath)) {
    try {
      unlinkSync(filePath);
    } catch {
      // Already gone.
    }
  }
  if (closing) {
    closing.closeAllConnections?.();
    await new Promise<void>((resolve) => closing.close(() => resolve()));
  }
}
