/**
 * One-click pairing of AI apps with VenueDraft (src/main/agent-pairing.ts),
 * against a throwaway home folder.
 *
 *   npx tsx tools/agent-pairing-test.ts
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  claudeCodeCommand,
  connectApp,
  disconnectApp,
  pairingStates,
  setupInstructions,
} from '../src/main/agent-pairing.js';

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? '  ok ' : '  FAIL'}  ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`);
}

async function main(): Promise<void> {
const home = mkdtempSync(join(tmpdir(), 'gp-pair-'));
const places = { platform: 'darwin' as NodeJS.Platform, home };
const launch = { command: '/Applications/VenueDraft.app/Contents/MacOS/VenueDraft', args: ['--mcp'] };

try {
  const claudeFile = join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  mkdirSync(join(home, 'Library', 'Application Support', 'Claude'), { recursive: true });
  writeFileSync(claudeFile, JSON.stringify({ mcpServers: { other: { command: 'x' } }, theme: 'dark' }));

  let states = await pairingStates(places, launch);
  const claude = () => states.find((s) => s.id === 'claude-desktop')!;
  check('Claude Desktop is found and not yet connected', claude().installed && !claude().connected);
  check('an app with no settings folder is not found', !states.find((s) => s.id === 'windsurf')!.installed);

  const reply = await connectApp('claude-desktop', places, launch);
  check('connecting Claude Desktop works', reply.ok, reply);
  const written = JSON.parse(readFileSync(claudeFile, 'utf8'));
  check('it adds venuedraft with this copy’s command', written.mcpServers.venuedraft.command === launch.command && written.mcpServers.venuedraft.args[0] === '--mcp');
  check('and keeps the other servers and settings', written.mcpServers.other.command === 'x' && written.theme === 'dark');
  check('the file as it was is kept beside it', existsSync(`${claudeFile}.before-groundplan`));
  states = await pairingStates(places, launch);
  check('it now reads as connected', claude().connected && !claude().stale);

  const moved = { command: '/Users/me/Downloads/VenueDraft.app/Contents/MacOS/VenueDraft', args: ['--mcp'] };
  states = await pairingStates(places, moved);
  check('another copy of VenueDraft reads as stale, not connected', claude().stale && !claude().connected);

  await disconnectApp('claude-desktop', places);
  const after = JSON.parse(readFileSync(claudeFile, 'utf8'));
  check('disconnecting removes only venuedraft', !('venuedraft' in after.mcpServers) && after.mcpServers.other.command === 'x');

  // ChatGPT desktop and Codex share ~/.codex/config.toml.
  const codexFile = join(home, '.codex', 'config.toml');
  mkdirSync(join(home, '.codex'), { recursive: true });
  writeFileSync(codexFile, 'model = "gpt-5"\n\n[mcp_servers.other]\ncommand = "x"\n');
  check('ChatGPT connects', (await connectApp('chatgpt', places, launch)).ok);
  check('twice is the same as once', (await connectApp('chatgpt', places, launch)).ok);
  const toml = readFileSync(codexFile, 'utf8');
  check('one venuedraft table, other settings kept', toml.split('[mcp_servers.venuedraft]').length === 2 && toml.includes('model = "gpt-5"') && toml.includes('[mcp_servers.other]'), toml);
  states = await pairingStates(places, launch);
  check('ChatGPT reads as connected', states.find((s) => s.id === 'chatgpt')!.connected);
  await disconnectApp('chatgpt', places);
  check('disconnecting ChatGPT leaves the rest', !readFileSync(codexFile, 'utf8').includes('venuedraft') && readFileSync(codexFile, 'utf8').includes('[mcp_servers.other]'));

  // Gemini CLI keeps other settings in the same file; Copilot CLI wants type and tools.
  const geminiFile = join(home, '.gemini', 'settings.json');
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(geminiFile, JSON.stringify({ theme: 'Default', mcpServers: {} }));
  check('Gemini CLI connects', (await connectApp('gemini-cli', places, launch)).ok);
  const gemini = JSON.parse(readFileSync(geminiFile, 'utf8'));
  check('Gemini keeps its settings and gets venuedraft', gemini.theme === 'Default' && gemini.mcpServers.venuedraft.command === launch.command);
  check('Copilot CLI connects', (await connectApp('copilot-cli', places, launch)).ok);
  const copilot = JSON.parse(readFileSync(join(home, '.copilot', 'mcp-config.json'), 'utf8'));
  check('Copilot entry is a local server with every tool', copilot.mcpServers.venuedraft.type === 'local' && copilot.mcpServers.venuedraft.tools[0] === '*');
  states = await pairingStates(places, launch);
  check('Copilot reads as connected', states.find((s) => s.id === 'copilot-cli')!.connected);
  check('Grok CLI writes a config.toml table', (await connectApp('grok-cli', places, launch)).ok && readFileSync(join(home, '.grok', 'config.toml'), 'utf8').includes('[mcp_servers.venuedraft]'));
  check('LM Studio connects', (await connectApp('lm-studio', places, launch)).ok && existsSync(join(home, '.lmstudio', 'mcp.json')));
  check('every app is offered', ['claude-desktop', 'chatgpt', 'cursor', 'windsurf', 'gemini-cli', 'grok-cli', 'copilot-cli', 'lm-studio'].every((id) => states.some((s) => s.id === id)));

  // A settings file that is not JSON is never overwritten.
  const cursorFile = join(home, '.cursor', 'mcp.json');
  mkdirSync(join(home, '.cursor'), { recursive: true });
  writeFileSync(cursorFile, '{ broken');
  const refused = await connectApp('cursor', places, launch);
  check('a broken settings file is left alone with a reason', !refused.ok && readFileSync(cursorFile, 'utf8') === '{ broken', refused);

  // A Windows path with spaces and backslashes survives TOML and the shell.
  const win = { command: 'C:\\Program Files\\VenueDraft\\VenueDraft.exe', args: ['--mcp'] };
  rmSync(codexFile);
  await connectApp('chatgpt', places, win);
  check('Windows paths are escaped in TOML', readFileSync(codexFile, 'utf8').includes('command = "C:\\\\Program Files\\\\VenueDraft\\\\VenueDraft.exe"'));
  states = await pairingStates(places, win);
  check('and read back as connected', states.find((s) => s.id === 'chatgpt')!.connected);
  check('the Claude Code command quotes a path with spaces', claudeCodeCommand(win).includes('"C:\\\\Program Files\\\\VenueDraft\\\\VenueDraft.exe" --mcp'), claudeCodeCommand(win));

  const text = setupInstructions(launch, places);
  check('the instructions carry the exact command, every app and a first step', text.includes(launch.command) && text.includes('claude_desktop_config.json') && text.includes('config.toml') && text.includes('call `help` first'));
} finally {
  rmSync(home, { recursive: true, force: true });
}
}

void main().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
});
