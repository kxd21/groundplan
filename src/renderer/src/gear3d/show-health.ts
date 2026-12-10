/**
 * Show health: what an old plan still gets wrong, read the way the 3D view
 * reads it (Prince, Dec 10). Each check counts what is fine out of what it
 * looked at; the score is their average. The issues are the "Needs a look"
 * list: one row per problem, with the ids to select and a point to jump to.
 *
 * The same checks run in the old-shows survey and in `npm test`, so a change
 * that brings back loose drape or backward chairs shows up in both.
 */
import type { Room3D, Item3D } from './placement.js';
import { isPlanOnlySymbol } from './recipes.js';

export type HealthCheckId = 'drape' | 'chairs' | 'stacked' | 'models';

export interface HealthIssue {
  check: HealthCheckId;
  /** Objects to select (plan node ids). */
  ids: number[];
  name: string;
  /** Where to look, plan units. */
  x: number;
  y: number;
  /** One short line for the list. */
  note: string;
}

export interface HealthCheck {
  id: HealthCheckId;
  label: string;
  ok: number;
  total: number;
}

export interface ShowHealth {
  /** 0–100; 100 when nothing needs a look. */
  score: number;
  checks: HealthCheck[];
  issues: HealthIssue[];
}

/** An item drawn twice on the same spot (from fix-show's findDuplicateItems). */
export interface StackedPair {
  id: number;
  keeps: number;
  name: string;
}

const FT = 120;
const dist = (a: Item3D, b: Item3D) => Math.hypot(a.x - b.x, a.y - b.y);

/** Dining and classroom tables chairs pull up to: not carts or cocktail rounds. */
function isSeatingTable(it: Item3D): boolean {
  return (it.kind.startsWith('table') || it.kind === 'desk') && !/\bcart\b|\bhigh\s*boy|\bcocktail\b/i.test(it.name) && Math.max(it.w, it.d) >= 400;
}

export function showHealth(room: Room3D, stacked: StackedPair[] = []): ShowHealth {
  const issues: HealthIssue[] = [];
  const byId = new Map(room.items.map((it) => [it.id, it]));

  // Drape: a section that joins no other stands alone, floating in the room.
  let sections = 0;
  let lone = 0;
  for (const run of room.drapes) {
    sections += run.sectionIds.length;
    if (run.sectionIds.length !== 1) continue;
    lone++;
    const [a, b] = [run.joints[0]!, run.joints[run.joints.length - 1]!];
    issues.push({
      check: 'drape',
      ids: [...run.sectionIds],
      name: run.sectionNames[0] ?? 'Drape',
      x: (a[0] + b[0]) / 2,
      y: (a[1] + b[1]) / 2,
      note: 'Drape section stands alone',
    });
  }

  // Chairs: the nearest table within 6 ft should be in front of the chair.
  const tables = room.items.filter(isSeatingTable);
  let chairs = 0;
  let away = 0;
  for (const c of room.items) {
    if (c.kind !== 'chair') continue;
    let best: Item3D | null = null;
    for (const t of tables) if (!best || dist(c, t) < dist(c, best)) best = t;
    if (!best || dist(c, best) > 6 * FT) continue;
    chairs++;
    const dot = Math.cos(c.facing) * (best.x - c.x) + Math.sin(c.facing) * (best.y - c.y);
    if (dot >= 0) continue;
    away++;
    issues.push({ check: 'chairs', ids: [c.id], name: c.name, x: c.x, y: c.y, note: `Chair faces away from ${best.name}` });
  }

  // Stacked: the same item drawn twice on one spot.
  for (const s of stacked) {
    const it = byId.get(s.id) ?? byId.get(s.keeps);
    issues.push({
      check: 'stacked',
      ids: [s.id],
      name: s.name,
      x: it?.x ?? 0,
      y: it?.y ?? 0,
      note: 'Drawn twice on the same spot',
    });
  }

  // Models: gear the 3D view can only draw as a plain box.
  let modelled = 0;
  let looked = 0;
  for (const it of room.items) {
    // Plan-only symbols, and tabletop things under a foot (bowls, phones), are
    // fine as they are.
    if (isPlanOnlySymbol(it.name) || Math.max(it.w, it.d) < 12 * 10) continue;
    looked++;
    if (it.kind !== 'generic') {
      modelled++;
      continue;
    }
    issues.push({ check: 'models', ids: [it.id], name: it.name, x: it.x, y: it.y, note: 'Shows as a plain box in 3D' });
  }

  const checks: HealthCheck[] = [
    { id: 'drape', label: 'Drape joined', ok: sections - lone, total: sections },
    { id: 'chairs', label: 'Chairs facing tables', ok: chairs - away, total: chairs },
    { id: 'stacked', label: 'Nothing drawn twice', ok: room.items.length - stacked.length, total: room.items.length },
    { id: 'models', label: 'Gear with a 3D model', ok: modelled, total: looked },
  ];
  const counted = checks.filter((c) => c.total > 0);
  const score = counted.length ? Math.floor((100 * counted.reduce((n, c) => n + c.ok / c.total, 0)) / counted.length) : 100;
  return { score: issues.length ? Math.min(score, 99) : 100, checks, issues };
}
