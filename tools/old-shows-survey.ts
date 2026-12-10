/**
 * Survey a folder of Room Viewer plans (.rv4) the way the 3D view reads them,
 * and print what looks wrong: names that fall to a generic model, how each
 * speaker and lighting name is classified, and the Show health checks (lone
 * drape, chairs facing away from their table, items drawn twice) per plan.
 *
 *   npx tsx tools/old-shows-survey.ts <folder> [--limit N] [--json out.json]
 *
 * Read-only: plans are opened from disk and never written.
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { Session } from '../src/main/session.js';
import { readRoom } from '../src/renderer/src/gear3d/placement.js';
import { gearKind } from '../src/renderer/src/gear3d/recipes.js';
import { elevationCategory } from '../src/renderer/src/elevation-profiles.js';
import { showHealth } from '../src/renderer/src/gear3d/show-health.js';
import { findDuplicateItems } from '../src/format/fix-show.js';

const args = process.argv.slice(2);
const dir = args[0];
if (!dir) {
  console.error('usage: old-shows-survey.ts <folder> [--limit N] [--json out.json]');
  process.exit(1);
}
const limit = Number(args[args.indexOf('--limit') + 1]) || Infinity;
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;

function walk(d: string, out: string[]): void {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.rv4$/i.test(f)) out.push(p);
  }
}
const files: string[] = [];
walk(dir, files);
files.sort();
// Spread the sample over the whole folder rather than the first N names.
const step = Math.max(1, Math.floor(files.length / Math.min(limit, files.length)));
const sample = files.filter((_, i) => i % step === 0).slice(0, limit);

interface NameStat {
  count: number;
  files: Set<string>;
  kind: string;
  category: string;
  w: number;
  d: number;
}
const names = new Map<string, NameStat>();
const problems: Record<string, string[]> = {
  failedToOpen: [],
  loneDrape: [],
  tallDrape: [],
  chairsFacingAway: [],
  stacked: [],
};
let opened = 0;
let chairs = 0;
let awayChairs = 0;
const perFile: unknown[] = [];
const scores: number[] = [];
const lowScores: Array<[number, string]> = [];


for (const path of sample) {
  const file = basename(path);
  let room;
  let session: Session;
  try {
    session = new Session(path, readFileSync(path));
    room = readRoom(session.scene);
  } catch (e) {
    problems.failedToOpen.push(`${file}: ${(e as Error).message}`);
    continue;
  }
  opened++;
  for (const it of room.items) {
    const key = it.name.trim();
    const s = names.get(key) ?? { count: 0, files: new Set(), kind: it.kind, category: elevationCategory(key), w: 0, d: 0 };
    s.count++;
    s.files.add(file);
    s.w += it.w;
    s.d += it.d;
    names.set(key, s);
  }
  for (const run of room.drapes) {
    for (const n of run.sectionNames) {
      const key = n.trim();
      const s = names.get(key) ?? { count: 0, files: new Set(), kind: gearKind(key), category: elevationCategory(key), w: 0, d: 0 };
      s.count++;
      s.files.add(file);
      names.set(key, s);
    }
  }
  // The same checks as the Show health score in the app.
  const health = showHealth(room, findDuplicateItems(session.scene));
  scores.push(health.score);
  if (health.score < 100) lowScores.push([health.score, file]);
  for (const issue of health.issues) {
    if (issue.check === 'drape') problems.loneDrape.push(`${file}: ${issue.name}`);
    else if (issue.check === 'chairs') problems.chairsFacingAway.push(`${file}: "${issue.name}" #${issue.ids[0]} ${issue.note.toLowerCase()}`);
    else if (issue.check === 'stacked') problems.stacked.push(`${file}: "${issue.name}" #${issue.ids[0]} drawn twice`);
  }
  const chairCheck = health.checks.find((c) => c.id === 'chairs')!;
  chairs += chairCheck.total;
  awayChairs += chairCheck.total - chairCheck.ok;
  if (jsonOut) {
    perFile.push({
      file,
      items: room.items.map((it) => ({ id: it.id, name: it.name, kind: it.kind, x: Math.round(it.x), y: Math.round(it.y), w: Math.round(it.w), d: Math.round(it.d), facing: +it.facing.toFixed(2) })),
      drapes: room.drapes.map((r) => ({ ids: r.sectionIds, names: r.sectionNames, joints: r.joints.map(([x, y]) => [Math.round(x), Math.round(y)]), tech: r.tech })),
    });
  }
}

const out: string[] = [];
out.push(`# Old shows survey`, '', `${opened} of ${sample.length} sampled plans opened (${files.length} in the folder).`, '');
out.push(`Chairs facing away from their nearest table: ${awayChairs} of ${chairs}.`, '');
const avg = scores.length ? Math.round(scores.reduce((n, v) => n + v, 0) / scores.length) : 100;
out.push(`Show health: average ${avg}; ${scores.filter((v) => v === 100).length} of ${scores.length} plans score 100.`, '');
out.push('Lowest scores:', '', ...lowScores.sort((p, q) => p[0] - q[0]).slice(0, 20).map(([v, f]) => `- ${v} ${f}`), '');
const group = (pred: (n: string, s: NameStat) => boolean, title: string, max = 120) => {
  const rows = [...names.entries()].filter(([n, s]) => pred(n, s)).sort((a, b) => b[1].count - a[1].count).slice(0, max);
  out.push(`## ${title} (${rows.length})`, '', '| name | kind | elevation | count | plans | avg w×d in |', '|---|---|---|---|---|---|');
  for (const [n, s] of rows) out.push(`| ${n.replace(/\|/g, '/')} | ${s.kind} | ${s.category} | ${s.count} | ${s.files.size} | ${Math.round(s.w / s.count / 10)}×${Math.round(s.d / s.count / 10)} |`);
  out.push('');
};
const SPEAKERISH = /speak|spkr|sub\b|subwoofer|\bjbl\b|\bevox\b|kiva|\bk[123]\b|line ?array|\bqsc\b|\bel?aw\b|\bd&b\b|\bl-?acoustics\b|monitor|wedge|\bmeyer\b|\bupa\b|\bupj\b|\bmm-?4\b|\bpa\b|\bfront ?fill|\bdelay\b|column|\bsrx\b|\bprx\b|\bvrx\b|\bkw\d|\bk1[02]\b|\bcbt\b/i;
const LIGHTISH = /light|lamp|leko|ellips|source four|\bs4\b|\bpar\b|wash|spot|beam|mover|moving|mac\b|\bvl\d|\bcolorado|uplight|gobo|fresnel|strip|batten|follow|\bled\b|\bdmx\b|fixture|haze|fog/i;
group((n, s) => SPEAKERISH.test(n) || ['speaker', 'subwoofer', 'monitor', 'confidence-monitor', 'column'].includes(s.kind), 'Speaker names');
group((n, s) => LIGHTISH.test(n) || /light|ellipsoidal|par/.test(s.kind), 'Lighting names');
group((n) => /lift|genie|scissor|truss|tower|totem|ground support/i.test(n), 'Lifts and truss');
group((n, s) => /drape|pipe|masking|valance|skirt|scrim|curtain|backdrop/i.test(n) || s.kind === 'drape', 'Drape names');
group((_, s) => s.kind === 'generic', 'Names with no model (generic box)', 200);
group(() => true, 'Every name, most used first', 250);
for (const [k, list] of Object.entries(problems)) {
  out.push(`## ${k} (${list.length})`, '', ...list.slice(0, 60).map((l) => `- ${l}`), '');
}
console.log(out.join('\n'));
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(perFile));
