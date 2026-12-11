/**
 * Patch list: reading H2R-style CSVs, matching cables to placed gear, and
 * turning them into stock cables on the pull sheet.
 *
 *   npx tsx tools/patch-test.ts
 *
 * The fixture is a real show's patch list (94 cables), pasted by Prince.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  cablePullLines,
  canonicalType,
  estimateFt,
  parseLengthFt,
  parsePatchCsv,
  parsePatchList,
  patchCsv,
  patchDevices,
  resolvePatches,
  splitCsvLine,
  stockCables,
  type PlanGear,
} from '../src/format/patch.js';
import { suggestPorts } from '../src/format/patch-ports.js';

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) {
    passed++;
    console.log(`  pass  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const csv = readFileSync(join(import.meta.dirname, 'fixtures', 'patch-list-sample.csv'), 'utf8');

console.log('CSV');
const parsed = parsePatchCsv(csv);
check('reads all 94 cables', parsed.cables.length === 94, `${parsed.cables.length}`);
check('no warnings', parsed.warnings.length === 0, parsed.warnings.join('; '));
const types = new Map<string, number>();
for (const c of parsed.cables) types.set(c.type, (types.get(c.type) ?? 0) + 1);
check('types counted', types.get('SDI') === 58 && types.get('HDMI') === 32 && types.get('Ethernet') === 2 && types.get('Fiber') === 2, JSON.stringify([...types]));
const monitor = parsed.cables.find((c) => c.to.item.startsWith('27'));
check('inch marks survive unquoted', monitor?.to.item === '27" Monitor', monitor?.to.item);
const shogun = parsed.cables.find((c) => c.to.item === 'Shogun 7');
check('> in port names survives', shogun?.to.port === '3G SDI >in4', shogun?.to.port);
check('trailing spaces trimmed', parsed.cables.every((c) => c.from.item === c.from.item.trim() && c.to.port === c.to.port.trim()));

const tabbed = parsePatchCsv(csv.replace(/,/g, '\t'));
check('tab separated reads the same', tabbed.cables.length === 94);
const noHeader = parsePatchCsv(csv.split('\n').slice(1).join('\n'));
check('no header row uses H2R order', noHeader.cables.length === 94 && noHeader.cables[0]!.to.port === 'LAN 2');
const sheet = parsePatchCsv('From,Output,To,Input,Type,Length\nPC,HDMI,"Monitor, left",HDMI 1,hdmi,25\'\n');
check('other column orders by header', sheet.cables[0]?.to.item === 'Monitor, left' && sheet.cables[0]?.lengthFt === 25 && sheet.cables[0]?.type === 'HDMI');

const out = patchCsv(parsed.cables);
const back = parsePatchCsv(out);
check('export round-trips', back.cables.length === 94 && back.cables.every((c, i) => c.to.item === parsed.cables[i]!.to.item && c.to.port === parsed.cables[i]!.to.port));
check('export header is H2R', out.startsWith('Cable type,Cable label,Cable length,From item,Output,→,To item,Input'));
check('quotes in names are escaped', out.includes('"27"" Monitor"'));
check('splitCsvLine keeps quoted commas', splitCsvLine('a,"b, c",d', ',').join('|') === 'a|b, c|d');

console.log('Lengths');
check("50'", parseLengthFt("50'") === 50);
check('50 ft', parseLengthFt('50 ft') === 50);
check('15m', parseLengthFt('15m') === 49.2);
check("6' 6\"", parseLengthFt('6\' 6"') === 6.5);
check('jumper', parseLengthFt('Jumper') === 3);
check('junk', parseLengthFt('long') === null);
check('types canonical', canonicalType('sdi ') === 'SDI' && canonicalType('Cat6') === 'Ethernet' && canonicalType('SMPTE') === 'Fiber');

console.log('Stock from the shop inventory');
const shop = [
  { name: "SDI HD- Jumper" },
  { name: "SDI HD- 25'" },
  { name: "SDI HD- 50'" },
  { name: "SDI HD- 75'" },
  { name: "SDI HD- 100'" },
  { name: "SDI HD- 150'+" },
  { name: "5 Channel SDI Snake - 100'" },
  { name: 'SDI Package - Large' },
  { name: "HDMI HD - 5' - 15'" },
  { name: "Cat 6 Shielded - 25'" },
  { name: "Cat 6 Unshielded - 50'" },
  { name: "Cat 6 Shielded - 50'" },
  { name: "Slim Tactical SMPTE Fiber Optic Camera Cable - FCFA to FCMA (328')" },
  { name: "Slim Tactical SMPTE Fiber Optic Camera Cable - FCFA to FCMA - 328' (x2) Case" },
];
const sdi = stockCables('SDI', shop).map((s) => `${s.name}=${s.maxFt}`);
check('SDI stock skips snakes and packages', sdi.join('|') === "SDI HD- Jumper=3|SDI HD- 25'=25|SDI HD- 50'=50|SDI HD- 75'=75|SDI HD- 100'=100|SDI HD- 150'+=150", sdi.join('|'));
check('HDMI range reads its top', stockCables('HDMI', shop)[0]?.maxFt === 15);
check('Ethernet prefers shielded at a tie', stockCables('Ethernet', shop)[1]?.name === "Cat 6 Shielded - 50'");
const fiber = stockCables('Fiber', shop);
check('SMPTE camera fiber counts, its case does not', fiber.length === 1 && fiber[0]!.maxFt === 328, JSON.stringify(fiber));

console.log('Matching to the plan');
check('estimate: same table is a jumper', estimateFt({ xFt: 0, yFt: 0 }, { xFt: 2, yFt: 0 }) === 4);
check('estimate: across the room squares up', estimateFt({ xFt: 0, yFt: 0 }, { xFt: 30, yFt: 40 }) === 83);
const gear: PlanGear[] = [
  { key: 'pc@1', nodeId: 1, name: 'PC', xFt: 10, yFt: 10 },
  { key: 'pc@2', nodeId: 2, name: 'PC', xFt: 60, yFt: 10 },
  { key: 'dec@1', nodeId: 3, name: 'Decimator CROSS V2', xFt: 12, yFt: 10 },
  { key: 'dec@2', nodeId: 4, name: 'Decimator CROSS V2', xFt: 62, yFt: 10 },
  { key: 'proj@1', nodeId: 5, name: 'Projector', xFt: 40, yFt: 80 },
  { key: 'atem@1', nodeId: 6, name: 'ATEM Switcher', xFt: 40, yFt: 10 },
];
const list = {
  cables: [
    { id: 'a', type: 'HDMI', from: { item: 'PC', port: 'HDMI' }, to: { item: 'Decimator CROSS V2', port: 'In HDMI' } },
    { id: 'b', type: 'HDMI', from: { item: 'PC', port: 'HDMI' }, to: { item: 'Decimator CROSS V2', port: 'In HDMI' } },
    { id: 'c', type: 'SDI', from: { item: 'Decimator CROSS V2', port: 'Out SDI 1', key: 'dec@1' }, to: { item: 'Projector', port: 'SDI' } },
    { id: 'd', type: 'SDI', lengthFt: 40, from: { item: 'ATEM 2 M/E', port: 'AUX 1' }, to: { item: 'Projector', port: 'SDI' } },
    { id: 'e', type: 'SDI', from: { item: 'ATEM 2 M/E', port: 'AUX 2' }, to: { item: 'Shogun 7', port: 'In' } },
  ],
  devices: [{ name: 'ATEM 2 M/E', planName: 'ATEM Switcher' }],
};
const resolved = resolvePatches(list, gear, [], shop);
check('two PC rows land on two different pairs', resolved[0]!.fromGear?.key !== resolved[1]!.fromGear?.key && resolved[0]!.toGear?.key !== resolved[1]!.toGear?.key);
check('each pair is the near one', resolved[0]!.needFt === 4 && resolved[1]!.needFt === 4, `${resolved[0]!.needFt} ${resolved[1]!.needFt}`);
check('pinned end is used', resolved[2]!.fromGear?.key === 'dec@1' && resolved[2]!.source === 'plan');
check('plan length rounds to shop stock', resolved[2]!.needFt === 113.8 && resolved[2]!.pullName === "SDI HD- 150'+", `${resolved[2]!.needFt} → ${resolved[2]!.pullName}`);
check('typed length wins', resolved[3]!.source === 'typed' && resolved[3]!.pullName === "SDI HD- 50'");
check('alias maps device to plan item', resolved[3]!.fromGear?.key === 'atem@1');
check('end not on the plan → length to confirm', resolved[4]!.source === 'unknown' && resolved[4]!.pullName === 'SDI cable (length to confirm)');
const longHdmi = resolvePatches(
  { cables: [{ id: 'x', type: 'HDMI', from: { item: 'PC', port: '' }, to: { item: 'Projector', port: '' } }] },
  gear,
  [],
  shop,
);
check('longer than any shop cable → standard length', longHdmi[0]!.pullName === "HDMI cable 50'" || longHdmi[0]!.pullName.startsWith('HDMI cable'), longHdmi[0]!.pullName);
const run = resolvePatches(
  { cables: [{ id: 'r', type: 'SDI', runKey: 'run@1', from: { item: 'PC', port: '' }, to: { item: 'Projector', port: '' } }] },
  gear,
  [{ key: 'run@1', nodeId: 9, name: 'Signal run (SDI)', lengthFt: 60 }],
  shop,
);
check('linked run sets the length', run[0]!.source === 'run' && run[0]!.needFt === 66 && run[0]!.pullName === "SDI HD- 75'");

const lines = cablePullLines(resolved);
check('pull lines group by stock name', lines.find((l) => l.name === "HDMI HD - 5' - 15'")?.count === 2);
check('pull lines order HDMI before SDI', lines[0]!.type === 'HDMI');

console.log('Fixture on an empty plan');
const all = resolvePatches({ cables: parsed.cables }, [], [], shop);
const allLines = cablePullLines(all);
check('every cable is on a line', allLines.reduce((n, l) => n + l.count, 0) === 94);
check('unknown lengths say so', allLines.every((l) => l.name.endsWith('(length to confirm)')));

console.log('Devices and ports');
const devices = patchDevices({ cables: parsed.cables });
const shogunDevice = devices.find((d) => d.name === 'Shogun 7');
check('device inputs learned from the list', !!shogunDevice && shogunDevice.inputs.join('|') === '3G SDI >in3|3G SDI >in4|12G SDI >in2', shogunDevice?.inputs.join('|'));
check('27" Monitor and "27" Monitor " are one device', devices.filter((d) => d.name.startsWith('27')).length === 1);
check('ATEM 2 M/E suggestions', suggestPorts('ATEM 2 M/E Constellation HD').outputs.includes('AUX 12'));
check('V-160HD suggestions', suggestPorts('V-160HD').outputs.includes('HDMI 3 MENU'));
check('Decimator 12G suggestions', suggestPorts('Decimator 12G-CROSS').outputs.includes('Out SDI 3'));
check('DGS-108 suggestions', suggestPorts('DGS-108/B 8 Port Gigabit Switch').inputs.includes('LAN 8'));
check('unknown device: no suggestion', suggestPorts('Fog machine').inputs.length === 0);

console.log('Stored form');
const stored = parsePatchList(JSON.parse(JSON.stringify({ cables: parsed.cables, devices: list.devices })));
check('round-trips through JSON', stored?.cables.length === 94 && stored.devices?.[0]?.planName === 'ATEM Switcher');
check('device zone kept', parsePatchList({ cables: [], devices: [{ name: 'ATEM', zone: 'Video World' }] })?.devices?.[0]?.zone === 'Video World');
check('junk is dropped', parsePatchList({ cables: [null, 3, { from: {}, to: {} }] }) === null);
check('bad length dropped', parsePatchList({ cables: [{ type: 'SDI', lengthFt: -3, from: { item: 'A', port: '' }, to: { item: 'B', port: '' } }] })?.cables[0]?.lengthFt === undefined);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
