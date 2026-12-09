/**
 * The rename from Groundplan to VenueDraft: .vd plan files, VD. names, data
 * folders, AI pairing, button links. And that Room Viewer .rv4 files still
 * load and save byte-for-byte the same.
 *
 *   npx tsx tools/venuedraft-rename-test.ts [more .rv4 / .rs4 files…]
 *
 * Extra paths (for example /mnt/project-files/*.rv4 or the Room Viewer data
 * folder) are round-tripped too; missing ones are skipped.
 */

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadBuffer, loadFile } from '../src/format/index.js';
import { packContainer, serializeArchive } from '../src/format/write.js';
import {
  legacyBundleRenameTarget,
  planBaseName,
  resolveUserDataDir,
  vdFileName,
} from '../src/main/brand.js';
import {
  connectApp,
  disconnectApp,
  pairingStates,
  repairStalePairings,
  SERVER_NAME,
} from '../src/main/agent-pairing.js';
import { controlUrlFromArgv, parseControlUrl } from '../src/shell/control-surface.js';

let failures = 0;
async function check(name: string, run: () => void | Promise<void>): Promise<void> {
  try {
    await run();
    console.log(`  ok    ${name}`);
  } catch (err) {
    failures += 1;
    console.log(`  FAIL  ${name}\n        ${(err as Error).message}`);
  }
}

const tmp = mkdtempSync(join(tmpdir(), 'venuedraft-rename-'));

async function main(): Promise<void> {

// --- names -----------------------------------------------------------------

await check('VD. names', () => {
  assert.equal(vdFileName('Marriott Ballroom'), 'VD.Marriott Ballroom.vd');
  assert.equal(vdFileName('Marriott Ballroom.rv4'), 'VD.Marriott Ballroom.vd');
  assert.equal(vdFileName('VD.Marriott Ballroom.vd'), 'VD.Marriott Ballroom.vd');
  assert.equal(vdFileName('vd.Marriott Ballroom'), 'VD.Marriott Ballroom.vd');
  assert.equal(vdFileName('/plans/Salon 1, 2 & 3.rv4'), 'VD.Salon 1, 2 & 3.vd');
  assert.equal(vdFileName(''), 'VD.Untitled plan.vd');
  assert.equal(planBaseName('VD.Ritz.vd'), 'Ritz');
});

await check('data folder: old Groundplan folder is kept, new installs get VenueDraft', () => {
  // join() so the expectations use this platform's separator (Windows CI).
  const AD = join('/', 'AD');
  const has = (paths: string[]) => (p: string) => paths.includes(p);
  assert.equal(resolveUserDataDir(AD, has([join(AD, 'Groundplan')])), join(AD, 'Groundplan'));
  assert.equal(resolveUserDataDir(AD, has([])), join(AD, 'VenueDraft'));
  assert.equal(resolveUserDataDir(AD, has([join(AD, 'Groundplan'), join(AD, 'VenueDraft')])), join(AD, 'VenueDraft'));
});

await check('Mac bundle rename after a 1.3.x update', () => {
  assert.equal(legacyBundleRenameTarget('/Applications/Groundplan.app', () => false), join('/Applications', 'VenueDraft.app'));
  assert.equal(legacyBundleRenameTarget('/Applications/Groundplan.app', () => true), null);
  assert.equal(legacyBundleRenameTarget('/Applications/VenueDraft.app', () => false), null);
});

await check('groundplan:// and venuedraft:// buttons both work', () => {
  assert.equal(parseControlUrl('groundplan://run/new-plan')?.command, 'plan.new');
  assert.equal(parseControlUrl('venuedraft://run/new-plan')?.command, 'plan.new');
  assert.equal(parseControlUrl('VenueDraft:run/hand')?.command, 'tool.hand');
  assert.equal(parseControlUrl('venuedraft://run/rm-rf'), null);
  assert.equal(controlUrlFromArgv(['VenueDraft.exe', 'venuedraft://run/save']), 'venuedraft://run/save');
  assert.equal(controlUrlFromArgv(['VenueDraft.exe', 'groundplan://run/save']), 'groundplan://run/save');
});

// --- AI pairing ------------------------------------------------------------

await check('a 1.3.x "groundplan" pairing is replaced, not duplicated', async () => {
  const home = join(tmp, 'home');
  const places = { platform: 'darwin' as NodeJS.Platform, home };
  const file = join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  await mkdir(join(file, '..'), { recursive: true });
  const old = { command: '/Applications/Groundplan.app/Contents/MacOS/Groundplan', args: ['--mcp'] };
  await writeFile(file, JSON.stringify({ mcpServers: { groundplan: old, other: { command: 'x' } } }));
  const launch = { command: '/Applications/VenueDraft.app/Contents/MacOS/VenueDraft', args: ['--mcp'] };

  const before = (await pairingStates(places, launch)).find((s) => s.id === 'claude-desktop')!;
  assert.ok(before.stale && !before.connected, 'old entry should read as needing an update');

  const repaired = await repairStalePairings(places, launch);
  assert.deepEqual(repaired, ['Claude Desktop']);
  const after = JSON.parse(await readFile(file, 'utf8'));
  assert.ok(!('groundplan' in after.mcpServers), 'old entry removed');
  assert.deepEqual(after.mcpServers[SERVER_NAME], launch);
  assert.equal(after.mcpServers.other.command, 'x');
  const state = (await pairingStates(places, launch)).find((s) => s.id === 'claude-desktop')!;
  assert.ok(state.connected && !state.stale);

  // Apps never paired are left alone.
  assert.ok(!existsSync(join(home, '.cursor', 'mcp.json')));

  await disconnectApp('claude-desktop', places);
  assert.ok(!(SERVER_NAME in JSON.parse(await readFile(file, 'utf8')).mcpServers));
});

await check('ChatGPT/Codex config.toml: old table replaced', async () => {
  const home = join(tmp, 'home2');
  const places = { platform: 'darwin' as NodeJS.Platform, home };
  const file = join(home, '.codex', 'config.toml');
  await mkdir(join(file, '..'), { recursive: true });
  await writeFile(file, '[mcp_servers.other]\ncommand = "x"\n\n[mcp_servers.groundplan]\ncommand = "/old"\nargs = ["--mcp"]\n');
  const launch = { command: '/new/VenueDraft', args: ['--mcp'] };
  const result = await connectApp('chatgpt', places, launch);
  assert.ok(result.ok);
  const text = readFileSync(file, 'utf8');
  assert.ok(!text.includes('mcp_servers.groundplan'), text);
  assert.ok(text.includes('[mcp_servers.venuedraft]') && text.includes('[mcp_servers.other]'), text);
});

// --- files -----------------------------------------------------------------

const legacyBlank = Buffer.from(
  readFileSync(join(process.cwd(), 'tools', 'fixtures', 'legacy-blank.rv4.base64'), 'utf8').trim(),
  'base64',
);
const samples: Array<{ name: string; bytes: Buffer }> = [{ name: 'legacy-blank.rv4 (fixture)', bytes: legacyBlank }];
for (const path of process.argv.slice(2)) {
  if (existsSync(path)) samples.push({ name: path, bytes: readFileSync(path) });
  else console.log(`  skip  ${path} (not found)`);
}

for (const sample of samples) {
  await check(`${sample.name}: saves as .rv4 and as .vd with identical bytes, both reopen`, () => {
    const loaded = loadBuffer(sample.bytes, sample.name);
    const body = serializeArchive(loaded.document);
    const packed = packContainer(sample.bytes, body);

    const rv4 = join(tmp, 'Plan.rv4');
    const vd = join(tmp, vdFileName('Plan'));
    writeFileSync(rv4, packed);
    writeFileSync(vd, packed);

    const fromRv4 = loadFile(rv4);
    const fromVd = loadFile(vd);
    assert.equal(fromVd.extension, '.vd');
    assert.ok(serializeArchive(fromRv4.document).equals(body), '.rv4 round trip changed the document');
    assert.ok(serializeArchive(fromVd.document).equals(body), '.vd round trip changed the document');
    // An unedited RV4 writes back the archive it was read from.
    const original = loadBuffer(sample.bytes, sample.name);
    assert.ok(serializeArchive(original.document).equals(body));
  });
}

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nVenueDraft rename: all checks passed');
}

void main();
