/**
 * The patch list: which cable goes from which output to which input.
 *
 * A drawn cable run says "there is a run from FOH to the stage". A patch list
 * says "SDI from the ATEM's Aux 1 to the left projector's SDI in". Shows are
 * planned in the second form (H2R Gear's Patches export is exactly that), and
 * what the warehouse needs is a third thing: how many of each cable, at which
 * stock length. Only the plan knows that, because only the plan knows how far
 * apart the two pieces of gear sit.
 *
 * So the patch list is kept with the plan (in the sidecar, beside the .rv4),
 * each end is matched to the gear placed on the plan, and every cable gets a
 * length: typed by a person, measured along a drawn cable run, or estimated
 * from where the two ends sit. That length rounds up to a stock cable, and the
 * stock cables are counted onto the pull sheet.
 *
 * This file has no Electron or DOM imports: main, the renderer, the AI bridge
 * and the tests all use it.
 */

/* ── Types ───────────────────────────────────────────────────────────────── */

export interface PatchEnd {
  /** Device name as the patch list says it ("ATEM 2 M/E Constellation HD"). */
  item: string;
  /** Port name ("Aux 1", "SDI In 2"). May be empty. */
  port: string;
  /**
   * The placed item this end is pinned to (its instance key). Absent means
   * "match by name": the app picks the nearest placed item of that name.
   */
  key?: string;
}

export interface PatchCable {
  id: string;
  /** HDMI, SDI, Ethernet, Fiber, XLR, ... Free text; known names get a color. */
  type: string;
  label?: string;
  /** Typed length in feet. Wins over anything the plan measures. */
  lengthFt?: number;
  from: PatchEnd;
  to: PatchEnd;
  /** A drawn cable run on the plan (instance key) whose length this cable takes. */
  runKey?: string;
  note?: string;
}

/** A device's own settings: what plan item it is, and ports beyond the suggestions. */
export interface PatchDevice {
  name: string;
  /** Name of the plan item that stands for this device, when the names differ. */
  planName?: string;
  /** Area the device works in (Video World, FOH, Stage), for grouping signal flow. */
  zone?: string;
  inputs?: string[];
  outputs?: string[];
}

export interface PatchList {
  cables: PatchCable[];
  devices?: PatchDevice[];
}

/* ── Cable types ─────────────────────────────────────────────────────────── */

export interface PatchTypeSpec {
  id: string;
  label: string;
  /** Plan color. Meaningful color: it tells cable types apart at a glance. */
  color: string;
  match: RegExp;
  /** Stock lengths in feet, used when the inventory has no cables of this type. */
  stock: number[];
  /** Words that find this type's cables in an inventory list. */
  stockMatch: RegExp;
}

export const PATCH_TYPES: PatchTypeSpec[] = [
  {
    id: 'HDMI',
    label: 'HDMI',
    color: '#e08a00',
    match: /hdmi/i,
    stock: [3, 6, 10, 15, 25, 35, 50],
    stockMatch: /\bhdmi\b/i,
  },
  {
    id: 'SDI',
    label: 'SDI',
    color: '#2f6fd0',
    match: /sdi|bnc|coax/i,
    stock: [3, 6, 10, 25, 50, 75, 100, 150, 200, 250, 300],
    stockMatch: /\bsdi\b/i,
  },
  {
    id: 'Ethernet',
    label: 'Ethernet',
    color: '#13968a',
    match: /ethernet|cat ?5|cat ?6|rj ?45|network|lan|dante|ethercon/i,
    stock: [3, 7, 15, 25, 50, 75, 100, 150, 200, 300],
    stockMatch: /\b(cat ?5e?|cat ?6a?|ethernet)\b/i,
  },
  {
    id: 'Fiber',
    label: 'Fiber',
    color: '#d6352f',
    match: /fib(er|re)|smpte|opticalcon|\blc\b|\bst\b/i,
    stock: [25, 50, 100, 150, 250, 328, 500, 1000],
    stockMatch: /\b(fib(er|re)|smpte)\b/i,
  },
  {
    id: 'XLR',
    label: 'XLR',
    color: '#7a5ea8',
    match: /xlr|audio|mic/i,
    stock: [5, 10, 15, 25, 50, 75, 100],
    stockMatch: /\bxlr\b/i,
  },
  {
    id: 'DMX',
    label: 'DMX',
    color: '#6b8a3a',
    match: /dmx/i,
    stock: [5, 10, 25, 50, 100],
    stockMatch: /\bdmx\b/i,
  },
  {
    id: 'USB',
    label: 'USB',
    color: '#6e7781',
    match: /usb/i,
    stock: [3, 6, 10, 16, 32],
    stockMatch: /\busb\b/i,
  },
  {
    id: 'Power',
    label: 'Power',
    color: '#b3453a',
    match: /power|edison|iec|powercon|true1|ac\b/i,
    stock: [6, 10, 25, 50, 100],
    stockMatch: /\b(edison|stinger|iec|powercon|true ?1)\b/i,
  },
];

const OTHER_COLOR = '#8a8f98';

/** The known type a typed cable type means, or null for anything else. */
export function patchType(type: string): PatchTypeSpec | null {
  const t = type.trim();
  if (!t) return null;
  const exact = PATCH_TYPES.find((p) => p.id.toLowerCase() === t.toLowerCase());
  if (exact) return exact;
  return PATCH_TYPES.find((p) => p.match.test(t)) ?? null;
}

/** "sdi " → "SDI"; unknown types keep their own spelling, trimmed. */
export function canonicalType(type: string): string {
  return patchType(type)?.id ?? type.trim();
}

export function patchColor(type: string): string {
  return patchType(type)?.color ?? OTHER_COLOR;
}

/* ── Names ───────────────────────────────────────────────────────────────── */

/** For matching names: case, spaces and inch marks don't matter. */
export function deviceKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[“”″]/g, '"')
    .replace(/[‘’′]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

let idCounter = 0;
export function newPatchId(): string {
  idCounter = (idCounter + 1) % 1_000_000;
  return `p${Date.now().toString(36)}${idCounter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

/* ── Parsing what is stored ──────────────────────────────────────────────── */

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' ? String(v) : '');

function parseEnd(value: unknown): PatchEnd | null {
  if (!isRecord(value)) return null;
  const item = text(value.item).trim();
  const port = text(value.port).trim();
  const key = text(value.key, 400).trim();
  return { item, port, ...(key ? { key } : {}) };
}

export function parsePatchCable(value: unknown): PatchCable | null {
  if (!isRecord(value)) return null;
  const from = parseEnd(value.from);
  const to = parseEnd(value.to);
  if (!from || !to) return null;
  if (!from.item && !to.item) return null;
  const type = canonicalType(text(value.type, 60)) || 'Other';
  const label = text(value.label).trim();
  const note = text(value.note, 500).trim();
  const runKey = text(value.runKey, 400).trim();
  const lengthFt =
    typeof value.lengthFt === 'number' && Number.isFinite(value.lengthFt) && value.lengthFt > 0
      ? Math.min(value.lengthFt, 10_000)
      : typeof value.lengthFt === 'string'
        ? parseLengthFt(value.lengthFt) ?? undefined
        : undefined;
  return {
    id: text(value.id, 60).trim() || newPatchId(),
    type,
    ...(label ? { label } : {}),
    ...(lengthFt ? { lengthFt } : {}),
    from,
    to,
    ...(runKey ? { runKey } : {}),
    ...(note ? { note } : {}),
  };
}

function parseDevice(value: unknown): PatchDevice | null {
  if (!isRecord(value)) return null;
  const name = text(value.name).trim();
  if (!name) return null;
  const list = (v: unknown) =>
    Array.isArray(v) ? [...new Set(v.map((p) => text(p, 80).trim()).filter(Boolean))].slice(0, 200) : [];
  const planName = text(value.planName).trim();
  const zone = text(value.zone, 80).trim();
  const inputs = list(value.inputs);
  const outputs = list(value.outputs);
  return {
    name,
    ...(planName ? { planName } : {}),
    ...(zone ? { zone } : {}),
    ...(inputs.length ? { inputs } : {}),
    ...(outputs.length ? { outputs } : {}),
  };
}

/** Reads a stored patch list, dropping anything malformed. Never throws. */
export function parsePatchList(value: unknown): PatchList | null {
  if (!isRecord(value)) return null;
  const seen = new Set<string>();
  const cables: PatchCable[] = [];
  for (const raw of Array.isArray(value.cables) ? value.cables.slice(0, 5000) : []) {
    const cable = parsePatchCable(raw);
    if (!cable) continue;
    if (seen.has(cable.id)) cable.id = newPatchId();
    seen.add(cable.id);
    cables.push(cable);
  }
  const byName = new Map<string, PatchDevice>();
  for (const raw of Array.isArray(value.devices) ? value.devices.slice(0, 2000) : []) {
    const device = parseDevice(raw);
    if (device) byName.set(deviceKey(device.name), device);
  }
  if (!cables.length && !byName.size) return null;
  return { cables, ...(byName.size ? { devices: [...byName.values()] } : {}) };
}

/* ── Lengths ─────────────────────────────────────────────────────────────── */

/**
 * "50'", "50 ft", "50", "15m", "6' 6\"" → feet. Empty or unreadable → null.
 * "Jumper" counts as a 3 ft cable.
 */
export function parseLengthFt(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (/jumper/.test(s)) return 3;
  const metres = /^([\d.]+)\s*(m|meters?|metres?)$/.exec(s);
  if (metres) return round1(Number(metres[1]) * 3.28084) || null;
  const feetInches = /^([\d.]+)\s*(?:'|ft|feet|foot)?\s*(?:([\d.]+)\s*(?:"|in|inch(?:es)?))?$/.exec(s);
  if (feetInches) {
    const ft = Number(feetInches[1]);
    const inch = feetInches[2] ? Number(feetInches[2]) : 0;
    const total = ft + inch / 12;
    return Number.isFinite(total) && total > 0 ? round1(total) : null;
  }
  return null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Feet as a crew writes them: 50'. */
export function formatFeet(ft: number): string {
  return `${Number.isInteger(ft) ? ft : round1(ft)}'`;
}

/* ── CSV ─────────────────────────────────────────────────────────────────── */

/** The column heads of H2R Gear's Patches export, which is what Prince's crews use. */
export const PATCH_CSV_HEADER = ['Cable type', 'Cable label', 'Cable length', 'From item', 'Output', '→', 'To item', 'Input'];

/**
 * Splits one CSV line. Lenient on purpose: a field that does not START with a
 * quote keeps its quotes as text, because gear is named in inches
 * (27" Monitor) and spreadsheets that wrote the file did not always quote it.
 */
export function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') {
      let value = '';
      i++;
      while (i < line.length) {
        if (line[i] === '"' && line[i + 1] === '"') {
          value += '"';
          i += 2;
        } else if (line[i] === '"') {
          i++;
          break;
        } else value += line[i++];
      }
      // Anything after the closing quote up to the delimiter is kept.
      const end = line.indexOf(delimiter, i);
      value += end < 0 ? line.slice(i) : line.slice(i, end);
      out.push(value);
      if (end < 0) break;
      i = end + delimiter.length;
    } else {
      const end = line.indexOf(delimiter, i);
      if (end < 0) {
        out.push(line.slice(i));
        break;
      }
      out.push(line.slice(i, end));
      i = end + delimiter.length;
    }
  }
  return out;
}

/** Joins records that a quoted field split across lines. */
function csvRecords(textIn: string): string[] {
  const lines = textIn.replace(/^﻿/, '').split(/\r\n|\n|\r/);
  const records: string[] = [];
  let pending = '';
  for (const line of lines) {
    const joined = pending ? `${pending}\n${line}` : line;
    // Count quotes that open a field; an odd number of quotes inside a
    // quoted field means it is still open.
    if (openQuote(joined)) {
      pending = joined;
      continue;
    }
    pending = '';
    records.push(joined);
  }
  if (pending) records.push(pending);
  return records;
}

function openQuote(line: string): boolean {
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuote) {
      if (c === '"' && line[i + 1] === '"') i++;
      else if (c === '"') inQuote = false;
    } else if (c === '"' && (i === 0 || /[,\t;]/.test(line[i - 1]!))) inQuote = true;
  }
  return inQuote;
}

type Column = 'type' | 'label' | 'length' | 'fromItem' | 'fromPort' | 'toItem' | 'toPort' | 'note';

const HEAD_WORDS: Array<[Column, RegExp]> = [
  ['type', /^(cable )?type$|^cable$/],
  ['label', /^(cable )?label$|^name$|^id$/],
  ['length', /^(cable )?length|^len(gth)?$|^ft$|^feet$/],
  ['fromItem', /^from( item| device)?$|^source( device)?$|^src$/],
  ['fromPort', /^output$|^from port$|^out( port)?$|^source port$/],
  ['toItem', /^to( item| device)?$|^destination( device)?$|^dest$/],
  ['toPort', /^input$|^to port$|^in( port)?$|^destination port$/],
  ['note', /^notes?$|^comment/],
];

export interface PatchCsvResult {
  cables: PatchCable[];
  /** Lines that had no device at either end, or no data. */
  skipped: number;
  warnings: string[];
}

/**
 * Reads a patch list: H2R Gear's Patches export, or any sheet with the same
 * columns. Comma, tab or semicolon separated; the header row is optional (no
 * header means H2R's column order).
 */
export function parsePatchCsv(input: string): PatchCsvResult {
  const records = csvRecords(input).filter((r) => r.trim());
  const warnings: string[] = [];
  if (!records.length) return { cables: [], skipped: 0, warnings: ['The file is empty.'] };

  const first = records[0]!;
  const delimiter = [...['\t', ',', ';']].sort((a, b) => count(first, b) - count(first, a))[0]!;
  const head = splitCsvLine(first, delimiter).map((h) => deviceKey(h));
  const columns = new Map<Column, number>();
  head.forEach((h, i) => {
    for (const [col, re] of HEAD_WORDS) if (!columns.has(col) && re.test(h)) columns.set(col, i);
  });
  const hasHeader = columns.has('fromItem') || columns.has('toItem') || columns.has('type');
  if (!hasHeader) {
    // H2R order, with the arrow column between the two ends.
    ['type', 'label', 'length', 'fromItem', 'fromPort'].forEach((c, i) => columns.set(c as Column, i));
    columns.set('toItem', 6);
    columns.set('toPort', 7);
  }

  const cables: PatchCable[] = [];
  let skipped = 0;
  for (const record of hasHeader ? records.slice(1) : records) {
    const cells = splitCsvLine(record, delimiter);
    const cell = (c: Column) => {
      const at = columns.get(c);
      return at == null ? '' : (cells[at] ?? '').trim();
    };
    const fromItem = cell('fromItem');
    const toItem = cell('toItem');
    if (!fromItem && !toItem) {
      skipped++;
      continue;
    }
    const rawLength = cell('length');
    const lengthFt = rawLength ? parseLengthFt(rawLength) : null;
    if (rawLength && lengthFt == null) warnings.push(`Could not read the length "${rawLength}" for ${fromItem} → ${toItem}.`);
    const label = cell('label');
    const note = cell('note');
    cables.push({
      id: newPatchId(),
      type: canonicalType(cell('type')) || 'Other',
      ...(label ? { label } : {}),
      ...(lengthFt ? { lengthFt } : {}),
      from: { item: fromItem, port: cell('fromPort') },
      to: { item: toItem, port: cell('toPort') },
      ...(note ? { note } : {}),
    });
  }
  return { cables, skipped, warnings: warnings.slice(0, 20) };
}

function count(s: string, ch: string): number {
  return s.split(ch).length - 1;
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) || /^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Writes the patch list in H2R's columns, so it opens in a spreadsheet and goes
 * back into H2R or VenueDraft. `lengths` fills Cable length where nobody typed
 * one (the planned stock length, e.g. 50').
 */
export function patchCsv(cables: PatchCable[], lengths?: Map<string, number | null>): string {
  const rows = [PATCH_CSV_HEADER.join(',')];
  for (const c of cables) {
    const planned = c.lengthFt ?? lengths?.get(c.id) ?? null;
    rows.push(
      [c.type, c.label ?? '', planned ? formatFeet(planned) : '', c.from.item, c.from.port, '→', c.to.item, c.to.port]
        .map((v) => csvCell(v))
        .join(','),
    );
  }
  return rows.join('\n') + '\n';
}

/* ── Matching cables to the plan ─────────────────────────────────────────── */

/** A piece of gear on the plan, as the resolver needs it. Positions in feet. */
export interface PlanGear {
  key: string;
  nodeId: number;
  name: string;
  xFt: number;
  yFt: number;
}

/** A drawn cable run on the plan. */
export interface PlanRun {
  key: string;
  nodeId: number;
  name: string;
  lengthFt: number;
}

export type LengthSource = 'typed' | 'run' | 'plan' | 'unknown';

export interface ResolvedPatch {
  cable: PatchCable;
  fromGear: PlanGear | null;
  toGear: PlanGear | null;
  /** Length the cable must cover, in feet, before rounding to stock. */
  needFt: number | null;
  source: LengthSource;
  /** Stock length to pull, in feet; null when the length is unknown. */
  stockFt: number | null;
  /** The pull sheet line this cable counts on. */
  pullName: string;
  /** True when the ends were picked by name rather than pinned. */
  guessed: boolean;
}

/** Feet of cable dressed at each end: down off a table, around a rack. */
export const DRESS_FT = 3;
/** Extra on a run between two spots, for the route not being straight. */
export const SLACK = 1.1;

/**
 * How much cable a straight-line gap needs. Cables run along walls and aisles,
 * not diagonally across the room, so the gap is measured square (across, then
 * down), with slack, plus a dress at each end. Two things on one table get a
 * short jumper.
 */
export function estimateFt(a: { xFt: number; yFt: number }, b: { xFt: number; yFt: number }): number {
  const square = Math.abs(a.xFt - b.xFt) + Math.abs(a.yFt - b.yFt);
  if (square < 4) return round1(square + 2);
  return round1(square * SLACK + 2 * DRESS_FT);
}

export interface StockItem {
  name: string;
  owned?: number | null;
}

interface StockLength {
  name: string;
  maxFt: number;
  owned: number | null;
}

/** Words that say an inventory row is not a single cable. */
const NOT_A_CABLE = /snake|package|case\b|loom|reel|converter|barrel|coupler|adapter|amplifier|\bda\b|breakout|cleaner|cloth|ramp|switch|router|splitter|recorder|monitor|camera(?! cable)|extender|transmitter|receiver|channel|\(x\d+\)/i;

/** "SDI HD- 50'" → 50; "HDMI HD - 5' - 15'" → 15; "SDI HD- 150'+" → 150; "Jumper" → 3. */
function stockLengthOf(name: string): number | null {
  if (/jumper/i.test(name)) return 3;
  const feet = [...name.matchAll(/(\d+(?:\.\d+)?)\s*(?:'|ft\b|feet\b)/gi)].map((m) => Number(m[1]));
  if (feet.length) return Math.max(...feet);
  const metres = /(\d+(?:\.\d+)?)\s*m\b/i.exec(name);
  return metres ? round1(Number(metres[1]) * 3.28084) : null;
}

/**
 * The shop's own cables of one type, shortest first, read from inventory
 * names. Empty when the inventory has none, and then the type's usual stock
 * lengths are used instead.
 */
export function stockCables(type: string, inventory: StockItem[]): StockLength[] {
  const spec = patchType(type);
  if (!spec) return [];
  const out: StockLength[] = [];
  for (const item of inventory) {
    if (!spec.stockMatch.test(item.name) || NOT_A_CABLE.test(item.name)) continue;
    // SMPTE camera fiber is a cable even though it says "Camera".
    const len = stockLengthOf(item.name);
    if (len == null) continue;
    out.push({ name: item.name, maxFt: len, owned: item.owned ?? null });
  }
  const camera = spec.id === 'Fiber'
    ? inventory.filter((i) => /smpte.*cable|fiber optic camera cable/i.test(i.name) && !/case\b|\(x\d+\)|package|reel/i.test(i.name))
    : [];
  for (const item of camera) {
    const len = stockLengthOf(item.name);
    if (len != null && !out.some((o) => o.name === item.name)) out.push({ name: item.name, maxFt: len, owned: item.owned ?? null });
  }
  // Shortest first; at one length, the one the shop counts, then by name.
  return out.sort((a, b) => a.maxFt - b.maxFt || (b.owned ?? -1) - (a.owned ?? -1) || a.name.localeCompare(b.name));
}

/** The stock cable to pull for a length: the shop's own if it has one long enough. */
export function stockFor(
  type: string,
  needFt: number | null,
  shop: StockLength[],
): { name: string; stockFt: number | null } {
  const label = canonicalType(type) || 'Cable';
  if (needFt == null) return { name: `${label} cable (length to confirm)`, stockFt: null };
  const own = shop.find((s) => s.maxFt >= needFt);
  if (own) return { name: own.name, stockFt: own.maxFt };
  const lengths = patchType(type)?.stock ?? [10, 25, 50, 100, 150, 200, 250, 300];
  const std = lengths.find((l) => l >= needFt) ?? Math.ceil(needFt / 50) * 50;
  return { name: `${label} cable ${formatFeet(std)}`, stockFt: std };
}

/**
 * Matches every cable's ends to placed gear and gives it a length.
 *
 * An end pinned to an item (key) uses that item. Otherwise the end is matched
 * by name (or the device's planName), and when the plan has several of that
 * device (five PCs, five Decimators) each cable takes the closest pair whose
 * ports are still free, so five PC → Decimator rows land on five different
 * Decimators instead of all on the nearest one.
 */
export function resolvePatches(
  list: PatchList,
  gear: PlanGear[],
  runs: PlanRun[],
  inventory: StockItem[] = [],
): ResolvedPatch[] {
  const alias = new Map<string, string>();
  for (const d of list.devices ?? []) if (d.planName) alias.set(deviceKey(d.name), deviceKey(d.planName));
  const byName = new Map<string, PlanGear[]>();
  for (const g of gear) {
    const k = deviceKey(g.name);
    const bucket = byName.get(k);
    if (bucket) bucket.push(g);
    else byName.set(k, [g]);
  }
  const byKey = new Map(gear.map((g) => [g.key, g] as const));
  const runByKey = new Map(runs.map((r) => [r.key, r] as const));
  const candidates = (end: PatchEnd): PlanGear[] => {
    if (end.key) {
      const pinned = byKey.get(end.key);
      if (pinned) return [pinned];
    }
    const k = deviceKey(end.item);
    if (!k) return [];
    return byName.get(alias.get(k) ?? k) ?? byName.get(k) ?? [];
  };
  const shops = new Map<string, StockLength[]>();
  const shopFor = (type: string) => {
    const t = canonicalType(type);
    let s = shops.get(t);
    if (!s) shops.set(t, (s = stockCables(t, inventory)));
    return s;
  };

  // A port carries one cable: count what each placed item's ports already have.
  const used = new Map<string, number>();
  const portKey = (g: PlanGear, side: 'in' | 'out', port: string) => `${g.key}|${side}|${deviceKey(port)}`;

  return list.cables.map((cable) => {
    const froms = candidates(cable.from);
    const tos = candidates(cable.to);
    let best: { a: PlanGear | null; b: PlanGear | null; score: number } = {
      a: froms.length === 1 ? froms[0]! : null,
      b: tos.length === 1 ? tos[0]! : null,
      score: Infinity,
    };
    if (froms.length && tos.length) {
      for (const a of froms) {
        for (const b of tos) {
          if (a === b) continue;
          const busy =
            (cable.from.port ? used.get(portKey(a, 'out', cable.from.port)) ?? 0 : 0) +
            (cable.to.port ? used.get(portKey(b, 'in', cable.to.port)) ?? 0 : 0);
          // A busy port costs more than any distance in a room.
          const score = busy * 100_000 + Math.abs(a.xFt - b.xFt) + Math.abs(a.yFt - b.yFt);
          if (score < best.score) best = { a, b, score };
        }
      }
    } else if (froms.length > 1 || tos.length > 1) {
      // One end is not on the plan: pick the first free one, for the overlay.
      const pickFree = (list: PlanGear[], side: 'in' | 'out', port: string) =>
        list.find((g) => !port || !used.get(portKey(g, side, port))) ?? list[0] ?? null;
      best = { a: pickFree(froms, 'out', cable.from.port), b: pickFree(tos, 'in', cable.to.port), score: 0 };
    }
    const a = best.a;
    const b = best.b;
    if (a && cable.from.port) used.set(portKey(a, 'out', cable.from.port), (used.get(portKey(a, 'out', cable.from.port)) ?? 0) + 1);
    if (b && cable.to.port) used.set(portKey(b, 'in', cable.to.port), (used.get(portKey(b, 'in', cable.to.port)) ?? 0) + 1);

    let needFt: number | null = null;
    let source: LengthSource = 'unknown';
    const run = cable.runKey ? runByKey.get(cable.runKey) : undefined;
    if (cable.lengthFt) {
      needFt = cable.lengthFt;
      source = 'typed';
    } else if (run) {
      needFt = round1(run.lengthFt + 2 * DRESS_FT);
      source = 'run';
    } else if (a && b) {
      needFt = estimateFt(a, b);
      source = 'plan';
    }
    // A typed length is the cable somebody chose: pull exactly that when the
    // shop has it, otherwise the next stock length up.
    const stock = stockFor(cable.type, needFt, shopFor(cable.type));
    return {
      cable,
      fromGear: a,
      toGear: b,
      needFt,
      source,
      stockFt: stock.stockFt,
      pullName: stock.name,
      guessed: !!((a && !cable.from.key) || (b && !cable.to.key)),
    };
  });
}

/* ── Pull sheet ──────────────────────────────────────────────────────────── */

export interface CablePullLine {
  /** Inventory name, or "SDI cable 50'" when the shop has none of that type. */
  name: string;
  type: string;
  stockFt: number | null;
  count: number;
  /** Cables on this line whose length came from the plan rather than a person. */
  estimated: number;
}

/** Cable pull lines: how many of each stock cable, by type then length. */
export function cablePullLines(resolved: ResolvedPatch[]): CablePullLine[] {
  const lines = new Map<string, CablePullLine>();
  for (const r of resolved) {
    const type = canonicalType(r.cable.type) || 'Other';
    const k = r.pullName;
    const line = lines.get(k) ?? { name: k, type, stockFt: r.stockFt, count: 0, estimated: 0 };
    line.count++;
    if (r.source === 'plan' || r.source === 'run') line.estimated++;
    lines.set(k, line);
  }
  const order = (t: string) => {
    const i = PATCH_TYPES.findIndex((p) => p.id === t);
    return i < 0 ? PATCH_TYPES.length : i;
  };
  return [...lines.values()].sort(
    (a, b) => order(a.type) - order(b.type) || a.type.localeCompare(b.type) || (a.stockFt ?? Infinity) - (b.stockFt ?? Infinity),
  );
}

/** Totals by type, for the panel's summary line. */
export function patchTotals(resolved: ResolvedPatch[]): Array<{ type: string; count: number; feet: number; unknown: number }> {
  const byType = new Map<string, { type: string; count: number; feet: number; unknown: number }>();
  for (const r of resolved) {
    const type = canonicalType(r.cable.type) || 'Other';
    const t = byType.get(type) ?? { type, count: 0, feet: 0, unknown: 0 };
    t.count++;
    if (r.stockFt != null) t.feet += r.stockFt;
    else t.unknown++;
    byType.set(type, t);
  }
  const order = (t: string) => {
    const i = PATCH_TYPES.findIndex((p) => p.id === t);
    return i < 0 ? PATCH_TYPES.length : i;
  };
  return [...byType.values()].sort((a, b) => order(a.type) - order(b.type) || a.type.localeCompare(b.type));
}

/* ── Ports ───────────────────────────────────────────────────────────────── */

/** Every device the patch list names, with the ports its cables use. */
export function patchDevices(list: PatchList): Array<{ name: string; inputs: string[]; outputs: string[] }> {
  const map = new Map<string, { name: string; inputs: Set<string>; outputs: Set<string> }>();
  const touch = (name: string) => {
    const k = deviceKey(name);
    if (!k) return null;
    let d = map.get(k);
    if (!d) map.set(k, (d = { name: name.trim(), inputs: new Set(), outputs: new Set() }));
    return d;
  };
  for (const c of list.cables) {
    const a = touch(c.from.item);
    if (a && c.from.port) a.outputs.add(c.from.port.trim());
    const b = touch(c.to.item);
    if (b && c.to.port) b.inputs.add(c.to.port.trim());
  }
  for (const d of list.devices ?? []) {
    const e = touch(d.name);
    if (!e) continue;
    for (const p of d.inputs ?? []) e.inputs.add(p);
    for (const p of d.outputs ?? []) e.outputs.add(p);
  }
  const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  return [...map.values()]
    .map((d) => ({ name: d.name, inputs: [...d.inputs].sort(natural), outputs: [...d.outputs].sort(natural) }))
    .sort((a, b) => natural(a.name, b.name));
}
