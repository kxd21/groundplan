/**
 * Lists the distinct pen/brush blocks (+20 up to the points) in a plan, with
 * how many segments carry each — the dump `rv.ts`'s segment layout was read
 * from. Groups are printed as 4-byte words starting at +20.
 *
 *   npx tsx tools/segment-style.ts "<file>"
 */

import { readFileSync } from 'node:fs';
import CFB from 'cfb';
import { loadFile, walk } from '../src/format/index.js';
const file = process.argv[2];
let buf = readFileSync(file);
if (buf.readUInt32LE(0) === 0xe011cfd0) { const cf = CFB.read(buf, { type: 'buffer' }); buf = Buffer.from(CFB.find(cf, 'Contents')!.content as Uint8Array); }
const doc = loadFile(file).document;
const seen = new Map<string, number>();
for (const n of walk(doc)) {
  if (n.fields.pointsAt == null) continue;
  const s = n.fields.boundsAt - 4 + 20;
  const hex = buf.subarray(s, n.fields.pointsAt).toString('hex').replace(/(.{8})/g, '$1 ');
  const k = `${n.cls.padEnd(16)} ${(n.fields.pointsAt - s + 20).toString().padStart(3)} ${hex}`;
  seen.set(k, (seen.get(k) ?? 0) + 1);
}
for (const [k, v] of [...seen].sort()) process.stdout.write(`${String(v).padStart(4)} ${k}\n`);
