/**
 * Every feature reaches the user's AI assistant, and the assistant is told.
 *
 *   npx tsx tools/agent-coverage-test.ts
 *
 * Fails when someone adds a menu command, an IPC handler or a bridge tool and
 * does not decide how an assistant reaches it (src/agent/coverage.ts), or adds
 * a tool without mentioning it in the AI guide (src/agent/guide.ts).
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { AGENT_TOOLS } from '../src/agent/protocol.js';
import { AGENT_GUIDE } from '../src/agent/guide.js';
import { AI_FEATURES, COMMAND_BRIDGE, IPC_NOT_BRIDGED } from '../src/agent/coverage.js';

const root = join(import.meta.dirname, '..');
let failed = 0;
let passed = 0;
const check = (name: string, ok: boolean, detail?: string) => {
  if (ok) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failed++;
    console.log(` FAIL ${name}${detail ? `\n       ${detail}` : ''}`);
  }
};

const read = (path: string) => readFileSync(join(root, path), 'utf8');
const toolNames = new Set(AGENT_TOOLS.map((tool) => tool.name));

// --- 1. menu commands ------------------------------------------------------
// The command list is renderer code (React types); read its ids as text.
const commandsSource = read('src/renderer/src/commands.ts');
const commandIds = [...commandsSource.matchAll(/^\s{4}id: '([a-z0-9.-]+)'/gm)].map((m) => m[1]!);
check('found the command list', commandIds.length > 50, `only ${commandIds.length} ids matched`);

const unmapped = commandIds.filter((id) => !(id in COMMAND_BRIDGE));
check(
  'every menu command says which AI tool reaches it',
  unmapped.length === 0,
  `add to COMMAND_BRIDGE in src/agent/coverage.ts (a tool name, or "run_command"): ${unmapped.join(', ')}`,
);
const badTargets = Object.entries(COMMAND_BRIDGE).filter(([, tool]) => !toolNames.has(tool));
check(
  'every command points at a real tool',
  badTargets.length === 0,
  badTargets.map(([id, tool]) => `${id} → ${tool}`).join(', '),
);
const goneCommands = Object.keys(COMMAND_BRIDGE).filter((id) => !commandIds.includes(id));
check('COMMAND_BRIDGE lists no removed commands', goneCommands.length === 0, goneCommands.join(', '));

// --- 2. IPC handlers -------------------------------------------------------
const mainDir = join(root, 'src', 'main');
const mainSource = readdirSync(mainDir)
  .filter((file) => file.endsWith('.ts'))
  .map((file) => readFileSync(join(mainDir, file), 'utf8'))
  .join('\n');
const channels = [...new Set([...mainSource.matchAll(/\bhandle\(\s*'([a-z0-9-]+:[a-z0-9-]+)'/g)].map((m) => m[1]!))];
check('found the IPC handlers', channels.length > 100, `only ${channels.length} matched`);

const bridgeSource = read('src/main/agent-tools.ts');
const used = new Set([...bridgeSource.matchAll(/'([a-z0-9-]+:[a-z0-9-]+)'/g)].map((m) => m[1]!));
const listed = new Map<string, string>();
const doubled: string[] = [];
for (const [why, list] of Object.entries(IPC_NOT_BRIDGED)) {
  for (const channel of list) {
    if (listed.has(channel)) doubled.push(channel);
    listed.set(channel, why);
  }
}
check('IPC_NOT_BRIDGED lists each channel once', doubled.length === 0, doubled.join(', '));

const undecided = channels.filter((channel) => !used.has(channel) && !listed.has(channel));
check(
  'every IPC handler is reachable by AI or says why not',
  undecided.length === 0,
  `call it from a tool in src/main/agent-tools.ts, or list it in IPC_NOT_BRIDGED (src/agent/coverage.ts): ${undecided.join(', ')}`,
);
const goneChannels = [...listed.keys()].filter((channel) => !channels.includes(channel));
check('IPC_NOT_BRIDGED lists no removed handlers', goneChannels.length === 0, goneChannels.join(', '));

// A channel that is listed but now used is fine (it was bridged since); say so.
const nowUsed = [...listed.keys()].filter((channel) => used.has(channel) && listed.get(channel)!.startsWith('not yet'));
if (nowUsed.length) console.log(`  note: bridged now, take off the "not yet" list: ${nowUsed.join(', ')}`);
const gaps = IPC_NOT_BRIDGED[Object.keys(IPC_NOT_BRIDGED).find((why) => why.startsWith('not yet')) ?? ''] ?? [];
console.log(`  note: ${gaps.length} handlers are not yet reachable by AI (see src/agent/coverage.ts)`);

// --- 3. the assistant is told -----------------------------------------------
const unmentioned = AGENT_TOOLS.map((tool) => tool.name).filter(
  (name) => !new RegExp(`\\b${name}\\b`).test(AGENT_GUIDE),
);
check(
  'the AI guide mentions every tool',
  unmentioned.length === 0,
  `say when to use these in src/agent/guide.ts: ${unmentioned.join(', ')}`,
);
check('get_app_info has a feature list', AI_FEATURES.length >= 10 && AI_FEATURES.every((line) => line.length > 20));
const featureTools = AI_FEATURES.join(' ').match(/\b[a-z]+_[a-z_]+\b/g) ?? [];
const unknownInFeatures = featureTools.filter((name) => !toolNames.has(name));
check('the feature list names only real tools', unknownInFeatures.length === 0, unknownInFeatures.join(', '));

// US spelling in everything an assistant reads (Prince, Dec 2026).
const text = [AGENT_GUIDE, AI_FEATURES.join('\n'), ...AGENT_TOOLS.map((tool) => `${tool.description} ${JSON.stringify(tool.inputSchema)}`)].join('\n');
const british = [...new Set(text.match(/\b(colour\w*|centre[ds]?|centring|metres?|organis\w+|grey)\b/gi) ?? [])];
check('AI-facing text uses US spelling', british.length === 0, british.join(', '));

console.log(`\nagent coverage: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
