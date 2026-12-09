/**
 * A stdio MCP server that forwards to a running Groundplan.
 *
 * An assistant launches this (`Groundplan --mcp`, or `npm run mcp:live` from a
 * checkout); it answers `tools/list` itself and relays each `tools/call` to the
 * open app over the local bridge. The app does the drawing, so what the
 * assistant changes appears in the window and lands on the app's own Undo.
 *
 * No Electron imports: this file must run under plain Node too.
 */

import { request } from 'node:http';
import { createInterface } from 'node:readline';

import {
  AGENT_TOOLS,
  NOT_LISTENING,
  isAgentTool,
  readBridgeInfo,
  type BridgeCallReply,
  type BridgeInfo,
} from './protocol.js';

interface JsonRpc {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

type ToolContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

export interface McpServerOptions {
  /** Where to look for the bridge file; defaults to the app's user-data folders. */
  bridgeFiles?: string[];
  version?: string;
  write?: (line: string) => void;
}

/** POSTs one call to the app. Resolves with the app's reply or a refusal. */
export function callBridge(
  info: BridgeInfo,
  tool: string,
  args: Record<string, unknown>,
  timeoutMs = 120_000,
): Promise<BridgeCallReply> {
  const body = JSON.stringify({ tool, args });
  return new Promise((resolve) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: info.port,
        path: '/call',
        method: 'POST',
        headers: {
          authorization: `Bearer ${info.token}`,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as BridgeCallReply);
          } catch {
            resolve({ ok: false, reason: `Groundplan answered with HTTP ${res.statusCode}` });
          }
        });
      },
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, reason: 'Groundplan did not answer in time. It may be waiting on a dialog the user has to close.' });
    });
    req.on('error', () => resolve({ ok: false, reason: NOT_LISTENING }));
    req.end(body);
  });
}

/** Handles one JSON-RPC message; returns the reply, or null for notifications. */
export async function handleMcpMessage(msg: JsonRpc, options: McpServerOptions = {}): Promise<unknown | null> {
  const id = msg.id ?? null;
  if (msg.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'groundplan', version: options.version ?? '1' },
        instructions:
          'Groundplan is a floor-plan editor for live events. These tools draw live in the window the user has open, ' +
          "through the same code as a click, and every change is on the app's Undo. " +
          'Lengths are in feet from the top-left corner of the room as seen on screen, x right and y down. ' +
          'The bottom wall is the default front: stages go there and seating faces it. ' +
          'Start with get_plan, find exact names with search_library, batch calls with run_steps, and check your ' +
          'work with get_plan_image (labelIds: true prints object ids). Call help once for the full guide.',
      },
    };
  }
  if (msg.method === 'notifications/initialized' || msg.method === 'initialized') return null;
  if (msg.method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (msg.method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: AGENT_TOOLS } };
  }
  if (msg.method === 'tools/call') {
    const name = String(msg.params?.name ?? '');
    const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
    let reply: BridgeCallReply;
    if (!isAgentTool(name)) {
      reply = { ok: false, reason: `unknown tool: ${name}` };
    } else {
      const info = readBridgeInfo(options.bridgeFiles);
      reply = info ? await callBridge(info, name, args) : { ok: false, reason: NOT_LISTENING };
    }
    const content: ToolContent[] = [];
    if (reply.imagePng) content.push({ type: 'image', data: reply.imagePng, mimeType: 'image/png' });
    const text = reply.ok ? JSON.stringify(reply.result ?? { ok: true }, null, 2) : reply.reason ?? 'failed';
    content.push({ type: 'text', text });
    return { jsonrpc: '2.0', id, result: { content, isError: !reply.ok } };
  }
  if (id === null) return null;
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${msg.method}` } };
}

/** Reads JSON-RPC lines from stdin until it closes. */
export function runMcpStdio(options: McpServerOptions = {}): Promise<void> {
  const write = options.write ?? ((line: string) => process.stdout.write(line + '\n'));
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg: JsonRpc;
    try {
      msg = JSON.parse(trimmed) as JsonRpc;
    } catch {
      write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
      return;
    }
    void handleMcpMessage(msg, options).then(
      (reply) => {
        if (reply) write(JSON.stringify(reply));
      },
      (err: unknown) =>
        write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id ?? null,
            error: { code: -32000, message: err instanceof Error ? err.message : String(err) },
          }),
        ),
    );
  });
  return new Promise((resolve) => rl.on('close', () => resolve()));
}

