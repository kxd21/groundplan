/**
 * Pair an AI app with Groundplan in one click.
 *
 * Each assistant keeps its list of tool servers in its own file. Connecting
 * writes one entry, named "groundplan", that starts this copy of Groundplan
 * with --mcp; nothing else in the file is touched, and the file as it was is
 * kept beside it the first time. A file that does not parse is left alone and
 * the user is told, rather than replaced.
 *
 * Paths and formats checked December 2026:
 *  - Claude Desktop: claude_desktop_config.json, `mcpServers`.
 *  - Cursor: ~/.cursor/mcp.json, `mcpServers`.
 *  - Windsurf: ~/.codeium/windsurf/mcp_config.json, `mcpServers`.
 *  - ChatGPT desktop and Codex share ~/.codex/config.toml, `[mcp_servers.<name>]`.
 *  - Claude Code takes a command (`claude mcp add`), which we show to copy.
 */

import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const SERVER_NAME = 'groundplan';

export type PairingTargetId = 'claude-desktop' | 'chatgpt' | 'cursor' | 'windsurf';

export interface PairingPlaces {
  platform: NodeJS.Platform;
  home: string;
  /** %APPDATA% on Windows. */
  appData?: string;
}

interface Target {
  id: PairingTargetId;
  label: string;
  format: 'json' | 'toml';
  /** The settings file, and the folder whose presence says the app is installed. */
  file: (places: PairingPlaces) => string;
  finish: string;
}

const TARGETS: Target[] = [
  {
    id: 'claude-desktop',
    label: 'Claude Desktop',
    format: 'json',
    file: ({ platform, home, appData }) =>
      platform === 'darwin'
        ? join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
        : platform === 'win32'
          ? join(appData ?? join(home, 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json')
          : join(home, '.config', 'Claude', 'claude_desktop_config.json'),
    finish: 'Quit Claude Desktop completely and open it again.',
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT desktop / Codex',
    format: 'toml',
    file: ({ home }) => join(home, '.codex', 'config.toml'),
    finish: 'In ChatGPT, open Settings → MCP servers and press Restart (or quit and reopen it).',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    format: 'json',
    file: ({ home }) => join(home, '.cursor', 'mcp.json'),
    finish: 'Restart Cursor, or turn Groundplan on under Settings → MCP.',
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    format: 'json',
    file: ({ home }) => join(home, '.codeium', 'windsurf', 'mcp_config.json'),
    finish: 'Press Refresh in Windsurf’s MCP panel, or restart it.',
  },
];

export interface LaunchCommand {
  command: string;
  args: string[];
}

export interface PairingState {
  id: PairingTargetId;
  label: string;
  file: string;
  /** The app's settings folder exists, so it is probably installed. */
  installed: boolean;
  /** Its file already starts this copy of Groundplan. */
  connected: boolean;
  /** It names Groundplan, but another copy of it (an old install, a moved app). */
  stale: boolean;
  finish: string;
}

function tomlString(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** The [mcp_servers.groundplan] table for ChatGPT / Codex. */
export function tomlBlock(launch: LaunchCommand): string {
  return [
    `[mcp_servers.${SERVER_NAME}]`,
    `command = ${tomlString(launch.command)}`,
    `args = [${launch.args.map(tomlString).join(', ')}]`,
    '',
  ].join('\n');
}

/** Takes the groundplan table (and any of its sub-tables) out of a config.toml. */
function withoutTomlServer(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let skipping = false;
  const ours = new RegExp(`^\\s*\\[\\s*mcp_servers\\.${SERVER_NAME}(\\s*\\]|\\.)`);
  for (const line of lines) {
    if (/^\s*\[/.test(line)) skipping = ours.test(line);
    if (!skipping) out.push(line);
  }
  return out.join('\n').replace(/\n{3,}$/g, '\n\n');
}

function tomlServer(text: string): LaunchCommand | null {
  const start = text.search(new RegExp(`^[ \\t]*\\[\\s*mcp_servers\\.${SERVER_NAME}\\s*\\]`, 'm'));
  if (start < 0) return null;
  const rest = text.slice(start).split(/\r?\n/).slice(1);
  const body: string[] = [];
  for (const line of rest) {
    if (/^\s*\[/.test(line)) break;
    body.push(line);
  }
  const command = body.join('\n').match(/^\s*command\s*=\s*"((?:[^"\\]|\\.)*)"/m)?.[1];
  if (command == null) return { command: '', args: [] };
  const argsText = body.join('\n').match(/^\s*args\s*=\s*\[(.*)\]/m)?.[1] ?? '';
  const args = [...argsText.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]!.replace(/\\(["\\])/g, '$1'));
  return { command: command.replace(/\\(["\\])/g, '$1'), args };
}

function sameLaunch(a: LaunchCommand | null, b: LaunchCommand): boolean {
  return !!a && a.command === b.command && a.args.length === b.args.length && a.args.every((v, i) => v === b.args[i]);
}

async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

function jsonServer(text: string): LaunchCommand | null | 'unreadable' {
  if (!text.trim()) return null;
  try {
    const parsed = JSON.parse(text) as { mcpServers?: Record<string, { command?: unknown; args?: unknown }> };
    const entry = parsed?.mcpServers?.[SERVER_NAME];
    if (!entry) return null;
    return {
      command: typeof entry.command === 'string' ? entry.command : '',
      args: Array.isArray(entry.args) ? entry.args.map(String) : [],
    };
  } catch {
    return 'unreadable';
  }
}

/** Every app Groundplan can pair with, and whether it already is. */
export async function pairingStates(places: PairingPlaces, launch: LaunchCommand): Promise<PairingState[]> {
  const states: PairingState[] = [];
  for (const target of TARGETS) {
    const file = target.file(places);
    const text = await readText(file);
    const found = text == null ? null : target.format === 'json' ? jsonServer(text) : tomlServer(text);
    const entry = found === 'unreadable' ? null : found;
    states.push({
      id: target.id,
      label: target.label,
      file,
      installed: existsSync(dirname(file)),
      connected: sameLaunch(entry, launch),
      stale: !!entry && !sameLaunch(entry, launch),
      finish: target.finish,
    });
  }
  return states;
}

export type PairingResult = { ok: true; file: string; finish: string; backup?: string } | { ok: false; reason: string };

async function keepOriginal(file: string, text: string | null): Promise<string | undefined> {
  if (text == null) return undefined;
  const backup = `${file}.before-groundplan`;
  if (existsSync(backup)) return undefined;
  await copyFile(file, backup);
  return backup;
}

/** Adds (or updates) Groundplan in one app's MCP settings. */
export async function connectApp(
  id: PairingTargetId,
  places: PairingPlaces,
  launch: LaunchCommand,
): Promise<PairingResult> {
  const target = TARGETS.find((t) => t.id === id);
  if (!target) return { ok: false, reason: `unknown app: ${String(id)}` };
  const file = target.file(places);
  const text = await readText(file);
  let next: string;
  if (target.format === 'json') {
    let parsed: Record<string, unknown> = {};
    if (text != null && text.trim()) {
      try {
        const value = JSON.parse(text) as unknown;
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
        parsed = value as Record<string, unknown>;
      } catch {
        return {
          ok: false,
          reason: `${target.label}'s settings file could not be read, so it was left as it is: ${file}. Fix or remove it, or use Copy configuration.`,
        };
      }
    }
    const servers =
      parsed.mcpServers && typeof parsed.mcpServers === 'object' && !Array.isArray(parsed.mcpServers)
        ? (parsed.mcpServers as Record<string, unknown>)
        : {};
    parsed.mcpServers = { ...servers, [SERVER_NAME]: { command: launch.command, args: launch.args } };
    next = `${JSON.stringify(parsed, null, 2)}\n`;
  } else {
    const kept = text == null ? '' : withoutTomlServer(text).replace(/\s*$/, '');
    next = `${kept ? `${kept}\n\n` : ''}${tomlBlock(launch)}`;
  }
  try {
    await mkdir(dirname(file), { recursive: true });
    const backup = await keepOriginal(file, text);
    await writeFile(file, next, 'utf8');
    return { ok: true, file, finish: target.finish, backup };
  } catch (error) {
    return { ok: false, reason: `could not write ${file}: ${(error as Error).message}` };
  }
}

/** Takes Groundplan out of one app's MCP settings, leaving everything else. */
export async function disconnectApp(id: PairingTargetId, places: PairingPlaces): Promise<PairingResult> {
  const target = TARGETS.find((t) => t.id === id);
  if (!target) return { ok: false, reason: `unknown app: ${String(id)}` };
  const file = target.file(places);
  const text = await readText(file);
  if (text == null) return { ok: true, file, finish: target.finish };
  let next: string;
  if (target.format === 'json') {
    try {
      const parsed = JSON.parse(text) as { mcpServers?: Record<string, unknown> };
      if (!parsed.mcpServers || !(SERVER_NAME in parsed.mcpServers)) return { ok: true, file, finish: target.finish };
      delete parsed.mcpServers[SERVER_NAME];
      next = `${JSON.stringify(parsed, null, 2)}\n`;
    } catch {
      return { ok: false, reason: `${target.label}'s settings file could not be read, so it was left as it is: ${file}` };
    }
  } else {
    next = `${withoutTomlServer(text).replace(/\s*$/, '')}\n`;
  }
  await writeFile(file, next, 'utf8');
  return { ok: true, file, finish: target.finish };
}

/** The one-line command that adds Groundplan to Claude Code. */
export function claudeCodeCommand(launch: LaunchCommand): string {
  const quote = (v: string) => (/^[\w@%+=:,./-]+$/.test(v) ? v : `"${v.replace(/(["\\$`])/g, '\\$1')}"`);
  return `claude mcp add --scope user ${SERVER_NAME} -- ${[launch.command, ...launch.args].map(quote).join(' ')}`;
}

/**
 * Instructions to paste into any AI assistant so it can connect itself (when
 * it can edit files or run commands) or walk the user through it.
 */
export function setupInstructions(launch: LaunchCommand, places: PairingPlaces): string {
  const json = JSON.stringify({ mcpServers: { [SERVER_NAME]: { command: launch.command, args: launch.args } } }, null, 2);
  const lines = [
    'Please connect yourself to Groundplan, the floor-plan app open on my computer, so you can draw in it for me.',
    '',
    'Groundplan is an MCP server that runs on this computer (stdio, no API key, no account). It starts with this command:',
    '',
    `    ${[launch.command, ...launch.args].map((v) => (/\s/.test(v) ? `"${v}"` : v)).join(' ')}`,
    '',
    'Add it to your MCP settings under the name "groundplan". Keep any servers that are already there.',
    '',
    'For apps with a JSON file (Claude Desktop, Cursor, Windsurf), merge this into "mcpServers":',
    '',
    json,
    '',
    'Where the file is:',
    ...TARGETS.map((t) => `- ${t.label}: ${t.file(places)}`),
    '',
    'For ChatGPT desktop or Codex, add this to the config.toml above:',
    '',
    tomlBlock(launch),
    `For Claude Code, run: ${claudeCodeCommand(launch)}`,
    '',
    'If you cannot edit files or run commands yourself, tell me exactly where to paste the setting, step by step.',
    'Once it is added, the app has to be restarted. Groundplan must be open, with Settings → App → AI assistants turned on.',
    '',
    'When the "groundplan" tools appear, call `help` first, then `get_plan`, and tell me what plan is open.',
  ];
  return lines.join('\n');
}

/** A first message to send once connected. */
export const FIRST_PROMPT =
  'Use the Groundplan tools. Call help first, then get_plan, and tell me what is in the plan I have open. ' +
  'After every change, check it with get_plan_image before telling me it is done.';
