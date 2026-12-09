/**
 * One-click pairing of AI apps with Groundplan (src/main/agent-pairing.ts),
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
const launch = { command: '/Applications/Groundplan.app/Contents/MacOS/Groundplan', args: ['--mcp'] };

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
  check('it adds groundplan with this copy’s command', written.mcpServers.groundplan.command === launch.command && written.mcpServers.groundplan.args[0] === '--mcp');
  check('and keeps the other servers and settings', written.mcpServers.other.command === 'x' && written.theme === 'dark');
  check('the file as it was is kept beside it', existsSync(`${claudeFile}.before-groundplan`));
  states = await pairingStates(places, launch);
  check('it now reads as connected', claude().connected && !claude().stale);

  const moved = { command: '/Users/me/Downloads/Groundplan.app/Contents/MacOS/Groundplan', args: ['--mcp'] };
  states = await pairingStates(places, moved);
  check('another copy of Groundplan reads as stale, not connected', claude().stale && !claude().connected);

  await disconnectApp('claude-desktop', places);
  const after = JSON.parse(readFileSync(claudeFile, 'utf8'));
  check('disconnecting removes only groundplan', !('groundplan' in after.mcpServers) && after.mcpServers.other.command === 'x');

  // ChatGPT desktop and Codex share ~/.codex/config.toml.
  const codexFile = join(home, '.codex', 'config.toml');
  mkdirSync(join(home, '.codex'), { recursive: true });
  writeFileSync(codexFile, 'model = "gpt-5"\n\n[mcp_servers.other]\ncommand = "x"\n');
  check('ChatGPT connects', (await connectApp('chatgpt', places, launch)).ok);
  check('twice is the same as once', (await connectApp('chatgpt', places, launch)).ok);
  const toml = readFileSync(codexFile, 'utf8');
  check('one groundplan table, other settings kept', toml.split('[mcp_servers.groundplan]').length === 2 && toml.includes('model = "gpt-5"') && toml.includes('[mcp_servers.other]'), toml);
  states = await pairingStates(places, launch);
  check('ChatGPT reads as connected', states.find((s) => s.id === 'chatgpt')!.connected);
  await disconnectApp('chatgpt', places);
  check('disconnecting ChatGPT leaves the rest', !readFileSync(codexFile, 'utf8').includes('groundplan') && readFileSync(codexFile, 'utf8').includes('[mcp_servers.other]'));

  // A settings file that is not JSON is never overwritten.
  const cursorFile = join(home, '.cursor', 'mcp.json');
  mkdirSync(join(home, '.cursor'), { recursive: true });
  writeFileSync(cursorFile, '{ broken');
  const refused = await connectApp('cursor', places, launch);
  check('a broken settings file is left alone with a reason', !refused.ok && readFileSync(cursorFile, 'utf8') === '{ broken', refused);

  // A Windows path with spaces and backslashes survives TOML and the shell.
  const win = { command: 'C:\\Program Files\\Groundplan\\Groundplan.exe', args: ['--mcp'] };
  rmSync(codexFile);
  await connectApp('chatgpt', places, win);
  check('Windows paths are escaped in TOML', readFileSync(codexFile, 'utf8').includes('command = "C:\\\\Program Files\\\\Groundplan\\\\Groundplan.exe"'));
  states = await pairingStates(places, win);
  check('and read back as connected', states.find((s) => s.id === 'chatgpt')!.connected);
  check('the Claude Code command quotes a path with spaces', claudeCodeCommand(win).includes('"C:\\\\Program Files\\\\Groundplan\\\\Groundplan.exe" --mcp'), claudeCodeCommand(win));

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
