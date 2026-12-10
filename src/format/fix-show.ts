/**
 * "Fix this show": repairs found in old Room Viewer plans that are worth
 * writing back into a copy of the file (Prince, Dec 10). Everything the 3D
 * view can read correctly as drawn (loose drape, lights over truss, lifts,
 * stage decks, speaker names) is handled when the plan is shown, not here.
 *
 * Today that leaves one repair: the same item drawn twice on the same spot,
 * which double-counts gear and seats. The later copy is removed.
 */
import type { Scene } from './scene.js';

export interface ShowFix {
  /** Node to delete. */
  id: number;
  /** What it duplicates. */
  keeps: number;
  name: string;
}

/** Items drawn twice: the same name, the same outline to within half an inch. */
export function findDuplicateItems(scene: Scene): ShowFix[] {
  const boxes = new Map<number, { name: string; x0: number; y0: number; x1: number; y1: number }>();
  for (const prim of scene.primitives) {
    if (!prim.owner || prim.layer === 'annotation' || prim.layer === 'region') continue;
    if (prim.type === 'text' || prim.type === 'dimension') continue;
    const id = prim.selectId || prim.nodeId;
    if (!id) continue;
    const b = boxes.get(id) ?? { name: prim.owner, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const pts = prim.pts ?? [];
    for (let i = 0; i + 1 < pts.length; i += 2) {
      b.x0 = Math.min(b.x0, pts[i]!);
      b.x1 = Math.max(b.x1, pts[i]!);
      b.y0 = Math.min(b.y0, pts[i + 1]!);
      b.y1 = Math.max(b.y1, pts[i + 1]!);
    }
    boxes.set(id, b);
  }
  const TOL = 5; // tenths of an inch
  const seen = new Map<string, Array<{ id: number; x0: number; y0: number; x1: number; y1: number }>>();
  const fixes: ShowFix[] = [];
  for (const [id, b] of [...boxes.entries()].sort((p, q) => p[0] - q[0])) {
    if (!Number.isFinite(b.x0) || b.x1 - b.x0 + (b.y1 - b.y0) < 1) continue;
    const key = `${b.name.trim().toLowerCase()}|${Math.round(b.x0 / 60)}|${Math.round(b.y0 / 60)}`;
    const list = seen.get(key) ?? [];
    const twin = list.find((o) => Math.abs(o.x0 - b.x0) <= TOL && Math.abs(o.y0 - b.y0) <= TOL && Math.abs(o.x1 - b.x1) <= TOL && Math.abs(o.y1 - b.y1) <= TOL);
    if (twin) fixes.push({ id, keeps: twin.id, name: b.name.trim() });
    else list.push({ id, ...b });
    seen.set(key, list);
  }
  return fixes;
}

/** "Plan.rv4" → "Plan (fixed).rv4"; keeps the folder and extension. */
export function fixedCopyName(path: string): string {
  const m = /^(.*?)(\.(?:rv4|rs4|se4|vd))?$/i.exec(path)!;
  return `${m[1]} (fixed)${m[2] ?? ''}`;
}
