/**
 * Symbol libraries from other CAD tools, by way of DXF.
 *
 * Vectorworks keeps its libraries in `.vwx`, a closed format nothing else
 * reads, but it exports any symbol library to DXF with each symbol as a
 * BLOCK — the same structure `toDxf` in `src/format/dxf.ts` writes in the
 * other direction. So a DXF's blocks are read here and turned into inventory
 * items: one per named block, outline centred on the block's base point,
 * which is where Vectorworks puts a symbol's insertion point. Blocks used
 * only inside other blocks are treated as parts and not listed themselves.
 *
 * What is read: LINE, LWPOLYLINE (with bulges), POLYLINE/VERTEX, CIRCLE, ARC,
 * ELLIPSE, SOLID, and nested INSERTs (with scale and rotation). Text,
 * hatches, dimensions and 3D-only entities are skipped: an inventory icon is
 * plan geometry. Units come from `$INSUNITS`; inches when absent.
 *
 * ASCII DXF only. Binary DXF and DWG are refused with a reason.
 */

import { classify } from './classify.js';
import { normaliseName, type InventoryItem } from './model.js';

type Pt = { x: number; y: number };
interface Path {
  points: Pt[];
  closed: boolean;
}
interface Insert {
  name: string;
  at: Pt;
  sx: number;
  sy: number;
  rotation: number;
}
interface Block {
  name: string;
  base: Pt;
  paths: Path[];
  inserts: Insert[];
}

export interface DxfSymbol {
  name: string;
  /** Flat [x, y, …] paths in logical units (tenths of an inch), y down, centred on the base point. */
  paths: Array<{ points: number[]; closed: boolean }>;
  width: number;
  height: number;
}

export interface DxfSymbolResult {
  ok: boolean;
  reason?: string;
  symbols: DxfSymbol[];
  /** Blocks left out: anonymous, empty, or nothing drawable. */
  skipped: number;
}

/** Logical units per DXF drawing unit, by `$INSUNITS` code. */
const UNITS_TO_LOGICAL: Record<number, number> = {
  0: 10, // unitless: Vectorworks writes inches
  1: 10, // inches
  2: 120, // feet
  4: 10 / 25.4, // millimetres
  5: 100 / 25.4, // centimetres
  6: 10000 / 25.4, // metres
};

function pairs(text: string): Array<[number, string]> {
  const lines = text.split(/\r\n|\r|\n/);
  const out: Array<[number, string]> = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt(lines[i].trim(), 10);
    if (!Number.isFinite(code)) continue;
    out.push([code, lines[i + 1]]);
  }
  return out;
}

const num = (value: string | undefined, fallback = 0): number => {
  const n = Number.parseFloat(value ?? '');
  return Number.isFinite(n) ? n : fallback;
};

function arcPoints(cx: number, cy: number, r: number, startDeg: number, endDeg: number): Pt[] {
  let sweep = endDeg - startDeg;
  while (sweep <= 0) sweep += 360;
  const steps = Math.max(4, Math.ceil(sweep / 10));
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((startDeg + (sweep * i) / steps) * Math.PI) / 180;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}

/** Points along a polyline segment with a DXF bulge (tan of a quarter of the arc angle). */
function bulgeSegment(a: Pt, b: Pt, bulge: number): Pt[] {
  if (Math.abs(bulge) < 1e-9) return [b];
  const theta = 4 * Math.atan(bulge);
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  if (chord === 0) return [b];
  const r = chord / (2 * Math.sin(theta / 2));
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const h = r * Math.cos(theta / 2);
  const nx = -(b.y - a.y) / chord;
  const ny = (b.x - a.x) / chord;
  const cx = mx + nx * h;
  const cy = my + ny * h;
  const start = Math.atan2(a.y - cy, a.x - cx);
  const steps = Math.max(2, Math.ceil(Math.abs(theta) / (Math.PI / 18)));
  const out: Pt[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = start + (theta * i) / steps;
    out.push({ x: cx + Math.abs(r) * Math.cos(t), y: cy + Math.abs(r) * Math.sin(t) });
  }
  out[out.length - 1] = b;
  return out;
}

/** Reads every named block in an ASCII DXF as plan geometry. */
export function readDxfSymbols(source: string | Uint8Array): DxfSymbolResult {
  const bytes = typeof source === 'string' ? null : source;
  if (bytes && Buffer.from(bytes.subarray(0, 22)).toString('latin1').startsWith('AutoCAD Binary DXF')) {
    return { ok: false, reason: 'binary DXF is not supported; export ASCII DXF instead', symbols: [], skipped: 0 };
  }
  if (bytes && Buffer.from(bytes.subarray(0, 4)).toString('latin1').startsWith('AC10')) {
    return { ok: false, reason: 'that is a DWG file; export the library as DXF instead', symbols: [], skipped: 0 };
  }
  const text = typeof source === 'string' ? source : Buffer.from(source).toString('latin1');
  const codes = pairs(text);

  // Header units.
  let units = 1;
  for (let i = 0; i < codes.length - 1; i++) {
    if (codes[i][0] === 9 && codes[i][1].trim() === '$INSUNITS') {
      units = Math.round(num(codes[i + 1][1], 1));
      break;
    }
  }
  const scale = UNITS_TO_LOGICAL[units] ?? 10;

  // Split the BLOCKS section into blocks, each a list of entities.
  const blocks = new Map<string, Block>();
  let i = 0;
  const sectionName = (at: number): string | null =>
    codes[at]?.[0] === 0 && codes[at][1].trim() === 'SECTION' && codes[at + 1]?.[0] === 2 ? codes[at + 1][1].trim() : null;
  while (i < codes.length && sectionName(i) !== 'BLOCKS') i++;
  if (i >= codes.length) return { ok: false, reason: 'the file has no BLOCKS section, so it holds no symbols', symbols: [], skipped: 0 };
  i += 2;

  let block: Block | null = null;
  while (i < codes.length) {
    const [code, raw] = codes[i];
    const value = raw.trim();
    if (code === 0 && value === 'ENDSEC') break;
    if (code !== 0) {
      i++;
      continue;
    }

    // Collect this entity's group codes.
    const fields: Array<[number, string]> = [];
    let j = i + 1;
    while (j < codes.length && codes[j][0] !== 0) fields.push(codes[j++]);
    const get = (c: number): string | undefined => fields.find(([k]) => k === c)?.[1];

    switch (value) {
      case 'BLOCK': {
        block = { name: (get(2) ?? '').trim(), base: { x: num(get(10)), y: num(get(20)) }, paths: [], inserts: [] };
        break;
      }
      case 'ENDBLK': {
        if (block?.name) blocks.set(block.name, block);
        block = null;
        break;
      }
      case 'LINE': {
        block?.paths.push({
          points: [
            { x: num(get(10)), y: num(get(20)) },
            { x: num(get(11)), y: num(get(21)) },
          ],
          closed: false,
        });
        break;
      }
      case 'CIRCLE': {
        const pts = arcPoints(num(get(10)), num(get(20)), num(get(40)), 0, 360);
        pts.pop();
        block?.paths.push({ points: pts, closed: true });
        break;
      }
      case 'ARC': {
        block?.paths.push({
          points: arcPoints(num(get(10)), num(get(20)), num(get(40)), num(get(50)), num(get(51))),
          closed: false,
        });
        break;
      }
      case 'ELLIPSE': {
        const cx = num(get(10));
        const cy = num(get(20));
        const mx = num(get(11));
        const my = num(get(21));
        const ratio = num(get(40), 1);
        const t0 = num(get(41), 0);
        let t1 = num(get(42), Math.PI * 2);
        if (t1 <= t0) t1 += Math.PI * 2;
        const major = Math.hypot(mx, my);
        const rot = Math.atan2(my, mx);
        const steps = Math.max(8, Math.ceil((t1 - t0) / (Math.PI / 18)));
        const pts: Pt[] = [];
        for (let k = 0; k <= steps; k++) {
          const t = t0 + ((t1 - t0) * k) / steps;
          const ex = major * Math.cos(t);
          const ey = major * ratio * Math.sin(t);
          pts.push({ x: cx + ex * Math.cos(rot) - ey * Math.sin(rot), y: cy + ex * Math.sin(rot) + ey * Math.cos(rot) });
        }
        const full = Math.abs(t1 - t0 - Math.PI * 2) < 1e-6;
        if (full) pts.pop();
        block?.paths.push({ points: pts, closed: full });
        break;
      }
      case 'SOLID': {
        const p = [10, 11, 13, 12].map((c) => ({ x: num(get(c)), y: num(get(c + 10)) }));
        block?.paths.push({ points: p, closed: true });
        break;
      }
      case 'LWPOLYLINE': {
        const closed = (Math.round(num(get(70))) & 1) === 1;
        const pts: Array<Pt & { bulge: number }> = [];
        for (const [k, v] of fields) {
          if (k === 10) pts.push({ x: num(v), y: 0, bulge: 0 });
          else if (k === 20 && pts.length) pts[pts.length - 1].y = num(v);
          else if (k === 42 && pts.length) pts[pts.length - 1].bulge = num(v);
        }
        if (pts.length >= 2) {
          const out: Pt[] = [pts[0]];
          const n = closed ? pts.length : pts.length - 1;
          for (let k = 0; k < n; k++) out.push(...bulgeSegment(pts[k], pts[(k + 1) % pts.length], pts[k].bulge));
          if (closed) out.pop();
          block?.paths.push({ points: out, closed });
        }
        break;
      }
      case 'POLYLINE': {
        const closed = (Math.round(num(get(70))) & 1) === 1;
        const verts: Array<Pt & { bulge: number }> = [];
        let k = j;
        while (k < codes.length) {
          if (codes[k][0] !== 0) {
            k++;
            continue;
          }
          const kind = codes[k][1].trim();
          if (kind !== 'VERTEX') break;
          const vf: Array<[number, string]> = [];
          let m = k + 1;
          while (m < codes.length && codes[m][0] !== 0) vf.push(codes[m++]);
          const g = (c: number): string | undefined => vf.find(([q]) => q === c)?.[1];
          verts.push({ x: num(g(10)), y: num(g(20)), bulge: num(g(42)) });
          k = m;
        }
        if (verts.length >= 2) {
          const out: Pt[] = [verts[0]];
          const n = closed ? verts.length : verts.length - 1;
          for (let q = 0; q < n; q++) out.push(...bulgeSegment(verts[q], verts[(q + 1) % verts.length], verts[q].bulge));
          if (closed) out.pop();
          block?.paths.push({ points: out, closed });
        }
        j = k; // continue at SEQEND
        break;
      }
      case 'INSERT': {
        block?.inserts.push({
          name: (get(2) ?? '').trim(),
          at: { x: num(get(10)), y: num(get(20)) },
          sx: num(get(41), 1) || 1,
          sy: num(get(42), 1) || 1,
          rotation: (num(get(50)) * Math.PI) / 180,
        });
        break;
      }
      default:
        // TEXT, MTEXT, ATTDEF, HATCH, DIMENSION, 3DFACE, … are not plan outline.
        break;
    }
    i = j;
  }

  // Flatten nested inserts into each block's own coordinates.
  const flatten = (name: string, depth: number, seen: Set<string>): Path[] => {
    const b = blocks.get(name);
    if (!b || depth > 16 || seen.has(name)) return [];
    const next = new Set(seen).add(name);
    const out = b.paths.map((p) => ({ points: p.points.map((q) => ({ ...q })), closed: p.closed }));
    for (const ins of b.inserts) {
      const child = blocks.get(ins.name);
      if (!child) continue;
      const cos = Math.cos(ins.rotation);
      const sin = Math.sin(ins.rotation);
      for (const p of flatten(ins.name, depth + 1, next)) {
        out.push({
          closed: p.closed,
          points: p.points.map((q) => {
            const lx = (q.x - child.base.x) * ins.sx;
            const ly = (q.y - child.base.y) * ins.sy;
            return { x: ins.at.x + lx * cos - ly * sin, y: ins.at.y + lx * sin + ly * cos };
          }),
        });
      }
    }
    return out;
  };

  // A block that only ever appears nested inside another block is a part
  // (a lens, a yoke, a leg), not a symbol of its own.
  const components = new Set<string>();
  for (const b of blocks.values()) for (const ins of b.inserts) if (ins.name !== b.name) components.add(ins.name);

  const round = (n: number): number => Math.round(n * 10) / 10;
  const symbols: DxfSymbol[] = [];
  let skipped = 0;
  for (const b of blocks.values()) {
    // Anonymous blocks (*Model_Space, *D12, …) are drawing internals, not symbols.
    if (b.name.startsWith('*') || b.name.startsWith('_') || /^A\$C[0-9A-F]+$/i.test(b.name) || components.has(b.name)) {
      skipped++;
      continue;
    }
    const paths = flatten(b.name, 0, new Set())
      .map((p) => ({
        closed: p.closed,
        // DXF is y-up; plans are y-down.
        points: p.points.flatMap((q) => [round((q.x - b.base.x) * scale), round(-(q.y - b.base.y) * scale)]),
      }))
      .filter((p) => p.points.length >= 4 && p.points.every(Number.isFinite));
    if (!paths.length) {
      skipped++;
      continue;
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of paths) {
      for (let k = 0; k < p.points.length; k += 2) {
        x0 = Math.min(x0, p.points[k]);
        x1 = Math.max(x1, p.points[k]);
        y0 = Math.min(y0, p.points[k + 1]);
        y1 = Math.max(y1, p.points[k + 1]);
      }
    }
    if (!(x1 - x0 > 0) && !(y1 - y0 > 0)) {
      skipped++;
      continue;
    }
    symbols.push({ name: b.name, paths, width: round(x1 - x0), height: round(y1 - y0) });
  }

  return symbols.length
    ? { ok: true, symbols, skipped }
    : { ok: false, reason: 'no drawable symbols were found in that file', symbols, skipped };
}

/** Inventory items for imported symbols, skipping names the inventory already has. */
export function dxfSymbolItems(
  symbols: DxfSymbol[],
  fileName: string,
  existingNames: Iterable<string>,
  addedAt = new Date().toISOString(),
): { items: InventoryItem[]; duplicates: number } {
  const taken = new Set([...existingNames].map(normaliseName));
  const items: InventoryItem[] = [];
  let duplicates = 0;
  for (const symbol of symbols) {
    const key = normaliseName(symbol.name);
    if (taken.has(key)) {
      duplicates++;
      continue;
    }
    taken.add(key);
    items.push({
      id: `li_dxf_${Math.abs(hashString(`${fileName}|${symbol.name}`)).toString(36)}`,
      name: symbol.name,
      department: 'Imported symbols',
      category: classify(symbol.name).category,
      width: symbol.width,
      height: symbol.height,
      sizeSource: 'symbol',
      timesSeen: 0,
      legacyTimesSeen: 0,
      provenanceIds: [],
      peakQuantity: 0,
      notes: `Imported from ${fileName}.`,
      tracedIcon: { paths: symbol.paths, width: symbol.width, height: symbol.height },
      mappedBy: 'user',
      mapReason: `imported symbol from ${fileName}`,
      addedAt,
    });
  }
  return { items, duplicates };
}

function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash | 0;
}
