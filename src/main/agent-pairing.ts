/**
 * Pair an AI app with VenueDraft in one click.
 *
 * Each assistant keeps its list of tool servers in its own file. Connecting
 * writes one entry, named "venuedraft", that starts this copy of VenueDraft
 * with --mcp; nothing else in the file is touched, and the file as it was is
 * kept beside it the first time. A file that does not parse is left alone and
 * the user is told, rather than replaced.
 *
 * Paths and formats checked December 2026:
 *  - Claude Desktop: claude_desktop_config.json, `mcpServers`.
 *  - Cursor: ~/.cursor/mcp.json, `mcpServers`.
 *  - Windsurf: ~/.codeium/windsurf/mcp_config.json, `mcpServers`.
 *  - ChatGPT desktop and Codex share ~/.codex/config.toml, `[mcp_servers.<name>]`.
 *  - Gemini CLI: ~/.gemini/settings.json, `mcpServers`.
 *  - Grok CLI (xAI's `grok`): ~/.grok/config.toml, `[mcp_servers.<name>]` like Codex.
 *  - GitHub Copilot CLI: ~/.copilot/mcp-config.json, `mcpServers`, with type "local" and tools ["*"].
 *  - LM Studio (local models, free): ~/.lmstudio/mcp.json, `mcpServers` (Cursor's notation).
 *  - Claude Code takes a command (`claude mcp add`), which we show to copy.
 *
 * Assistants that only run in the cloud (ChatGPT, Gemini and Grok on the web
 * or phone, Meta's Muse, Copilot on the web) cannot start a program on this
 * computer, so they cannot reach VenueDraft: src/agent/assistants.ts says so
 * in Settings and points at the closest app that can.
 */

import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const SERVER_NAME = 'venuedraft';
/**
 * Names this app's entry had before the rename (1.3.x: "groundplan"). An entry
 * under one of these is ours: it counts as needing an update, and connecting
 * or disconnecting replaces or removes it so the assistant never lists two.
 */
export const LEGACY_SERVER_NAMES: readonly string[] = ['groundplan'];
const ALL_SERVER_NAMES = [SERVER_NAME, ...LEGACY_SERVER_NAMES];

export type PairingTargetId =
  | 'claude-desktop'
  | 'chatgpt'
  | 'cursor'
  | 'windsurf'
  | 'gemini-cli'
  | 'grok-cli'
  | 'copilot-cli'
  | 'lm-studio';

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
  /** Fields this app wants on a JSON entry besides command and args. */
  extra?: Record<string, unknown>;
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
    finish: 'Restart Cursor, or turn VenueDraft on under Settings → MCP.',
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    format: 'json',
    file: ({ home }) => join(home, '.codeium', 'windsurf', 'mcp_config.json'),
    finish: 'Press Refresh in Windsurf’s MCP panel, or restart it.',
  },
  {
    id: 'gemini-cli',
    label: 'Gemini CLI',
    format: 'json',
    file: ({ home }) => join(home, '.gemini', 'settings.json'),
    finish: 'Start a new gemini session in your terminal; /mcp lists VenueDraft’s tools.',
  },
  {
    id: 'grok-cli',
    label: 'Grok CLI',
    format: 'toml',
    file: ({ home }) => join(home, '.grok', 'config.toml'),
    finish: 'Start a new grok session in your terminal; grok mcp list shows VenueDraft.',
  },
  {
    id: 'copilot-cli',
    label: 'GitHub Copilot CLI',
    format: 'json',
    file: ({ home }) => join(home, '.copilot', 'mcp-config.json'),
    finish: 'Start a new copilot session in your terminal; /mcp shows VenueDraft.',
    extra: { type: 'local', tools: ['*'] },
  },
  {
    id: 'lm-studio',
    label: 'LM Studio',
    format: 'json',
    file: ({ home }) => join(home, '.lmstudio', 'mcp.json'),
    finish: 'In LM Studio, open the Program tab and turn on mcp/venuedraft, then pick a model that supports tools.',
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
  /** Its file already starts this copy of VenueDraft. */
  connected: boolean;
  /** It names VenueDraft, but another copy of it (an old install, a moved app). */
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

/** Takes our table (and any of its sub-tables, old name included) out of a config.toml. */
function withoutTomlServer(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let skipping = false;
  const ours = new RegExp(`^\\s*\\[\\s*mcp_servers\\.(?:${ALL_SERVER_NAMES.join('|')})(\\s*\\]|\\.)`);
  for (const line of lines) {
    if (/^\s*\[/.test(line)) skipping = ours.test(line);
    if (!skipping) out.push(line);
  }
  return out.join('\n').replace(/\n{3,}$/g, '\n\n');
}

function tomlServer(text: string, name = SERVER_NAME): LaunchCommand | null {
  const start = text.search(new RegExp(`^[ \\t]*\\[\\s*mcp_servers\\.${name}\\s*\\]`, 'm'));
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

function jsonServer(text: string, name = SERVER_NAME): LaunchCommand | null | 'unreadable' {
  if (!text.trim()) return null;
  try {
    const parsed = JSON.parse(text) as { mcpServers?: Record<string, { command?: unknown; args?: unknown }> };
    const entry = parsed?.mcpServers?.[name];
    if (!entry) return null;
    return {
      command: typeof entry.command === 'string' ? entry.command : '',
      args: Array.isArray(entry.args) ? entry.args.map(String) : [],
    };
  } catch {
    return 'unreadable';
  }
}

/** Every app VenueDraft can pair with, and whether it already is. */
export async function pairingStates(places: PairingPlaces, launch: LaunchCommand): Promise<PairingState[]> {
  const states: PairingState[] = [];
  for (const target of TARGETS) {
    const file = target.file(places);
    const text = await readText(file);
    const read = (name: string) => {
      const found = text == null ? null : target.format === 'json' ? jsonServer(text, name) : tomlServer(text, name);
      return found === 'unreadable' ? null : found;
    };
    const entry = read(SERVER_NAME);
    // An entry under the old "groundplan" name needs replacing even when it
    // starts this very copy: the assistant would list the tools twice.
    const legacy = LEGACY_SERVER_NAMES.some((name) => read(name) != null);
    states.push({
      id: target.id,
      label: target.label,
      file,
      installed: existsSync(dirname(file)),
      connected: sameLaunch(entry, launch) && !legacy,
      stale: (!!entry && !sameLaunch(entry, launch)) || legacy,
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

/** Adds (or updates) VenueDraft in one app's MCP settings. */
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
    const kept = Object.fromEntries(Object.entries(servers).filter(([name]) => !LEGACY_SERVER_NAMES.includes(name)));
    parsed.mcpServers = { ...kept, [SERVER_NAME]: { ...target.extra, command: launch.command, args: launch.args } };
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

/** Takes VenueDraft out of one app's MCP settings, leaving everything else. */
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
      const servers = parsed.mcpServers;
      if (!servers || !ALL_SERVER_NAMES.some((name) => name in servers)) return { ok: true, file, finish: target.finish };
      for (const name of ALL_SERVER_NAMES) delete servers[name];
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

/**
 * After an update the app can live at a new path (Groundplan.app became
 * VenueDraft.app, and its program inside was renamed too), which leaves an
 * assistant paired with 1.3.x starting a program that is gone. For every app
 * that already has our entry (old name or new) pointing somewhere else, write
 * it again for this copy. Apps the person never paired are not touched.
 * Returns the labels of the apps that were updated.
 */
export async function repairStalePairings(places: PairingPlaces, launch: LaunchCommand): Promise<string[]> {
  const repaired: string[] = [];
  for (const state of await pairingStates(places, launch)) {
    if (!state.stale) continue;
    const result = await connectApp(state.id, places, launch);
    if (result.ok) repaired.push(state.label);
  }
  return repaired;
}

/** The one-line command that adds VenueDraft to Claude Code. */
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
    'Please connect yourself to VenueDraft, the floor-plan app open on my computer, so you can draw in it for me.',
    '',
    'VenueDraft is an MCP server that runs on this computer (stdio, no API key, no account). It starts with this command:',
    '',
    `    ${[launch.command, ...launch.args].map((v) => (/\s/.test(v) ? `"${v}"` : v)).join(' ')}`,
    '',
    `Add it to your MCP settings under the name "${SERVER_NAME}". Keep any servers that are already there. If there is an older entry named "groundplan", remove it: that was this app's name before.`,
    '',
    'For apps with a JSON file (Claude Desktop, Cursor, Windsurf, Gemini CLI, LM Studio), merge this into "mcpServers" (GitHub Copilot CLI also wants "type": "local" and "tools": ["*"] on the entry):',
    '',
    json,
    '',
    'Where the file is:',
    ...TARGETS.map((t) => `- ${t.label}: ${t.file(places)}`),
    '',
    'For ChatGPT desktop, Codex or the Grok CLI, add this to their config.toml above:',
    '',
    tomlBlock(launch),
    `For Claude Code, run: ${claudeCodeCommand(launch)}`,
    '',
    'ChatGPT, Gemini, Grok, Copilot or Meta Muse in a web browser or phone app cannot reach programs on this computer. Use a desktop or terminal app instead (ChatGPT desktop, Gemini CLI, Grok CLI, Copilot CLI, Claude Desktop, Cursor, LM Studio).',
    '',
    'If you cannot edit files or run commands yourself, tell me exactly where to paste the setting, step by step.',
    'Once it is added, the app has to be restarted. VenueDraft must be open, with Settings → App → AI assistants turned on.',
    '',
    `When the "${SERVER_NAME}" tools appear, call \`help\` first, then \`get_plan\`, and tell me what plan is open.`,
  ];
  return lines.join('\n');
}

/** A first message to send once connected. */
export const FIRST_PROMPT =
  'Use the VenueDraft tools. Call help first, then get_plan, and tell me what is in the plan I have open. ' +
  'After every change, check it with get_plan_image before telling me it is done.';
