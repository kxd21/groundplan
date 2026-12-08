/**
 * Reads the drawing out of a PDF page: every stroked or filled path, flattened
 * to page points, plus every run of text with its position and direction.
 *
 * A venue floor plan exported from CAD or printed from Room Viewer is almost
 * always vector. The walls, tables and chairs are real paths, and the
 * dimension strings ("66 ft 8 in") are real text, so a plan can be rebuilt from
 * them exactly instead of guessed from pixels. Nothing here uses a model or
 * the network: it is plain geometry, and the same page always gives the same
 * result.
 *
 * pdf.js is passed in rather than imported, because the main process and the
 * renderer each load their own copy (see gear/import-pdf.ts for why).
 */

export interface PdfPoint {
  x: number;
  y: number;
}

/** One sub-path of a drawn path, in page points with y pointing UP the page. */
export interface PdfPath {
  points: PdfPoint[];
  closed: boolean;
  /** At least one piece was a Bézier curve (circles, arcs, door swings). */
  curved: boolean;
  stroked: boolean;
  filled: boolean;
  /** Stroke colour as #rrggbb. */
  stroke: string;
  fill: string;
  /** Stroke width in page points, after the page transform. */
  lineWidth: number;
  /** Which constructPath op this came from; sub-paths of one op share it. */
  group: number;
}

export interface PdfTextRun {
  str: string;
  /** Centre of the run in page points, y up. */
  x: number;
  y: number;
  /** Baseline direction in degrees, counter-clockwise from +x. */
  angle: number;
  /** Font size in points. */
  size: number;
  /** Length along the baseline, points. */
  width: number;
}

export interface PdfPageVectors {
  width: number;
  height: number;
  paths: PdfPath[];
  texts: PdfTextRun[];
}

type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function multiply(m: Matrix, n: Matrix): Matrix {
  // PDF order: the new transform n applies first, then the current m.
  return [
    n[0] * m[0] + n[1] * m[2],
    n[0] * m[1] + n[1] * m[3],
    n[2] * m[0] + n[3] * m[2],
    n[2] * m[1] + n[3] * m[3],
    n[4] * m[0] + n[5] * m[2] + m[4],
    n[4] * m[1] + n[5] * m[3] + m[5],
  ];
}

function apply(m: Matrix, x: number, y: number): PdfPoint {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

function matrixScale(m: Matrix): number {
  return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
}

/** A cubic Bézier, flattened to a few points: enough to see a circle as round. */
function cubic(p0: PdfPoint, p1: PdfPoint, p2: PdfPoint, p3: PdfPoint, steps = 6): PdfPoint[] {
  const out: PdfPoint[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return out;
}

/** The op codes we read, by name, from pdf.js's own `OPS` table. */
export type PdfOpTable = Record<string, number>;

interface GraphicsState {
  ctm: Matrix;
  lineWidth: number;
  stroke: string;
  fill: string;
}

function colourArg(value: unknown): string {
  if (typeof value === 'string') return value.toLowerCase();
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const v = Array.from(value as ArrayLike<number>);
    if (v.length >= 3) {
      const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n <= 1 ? n * 255 : n))).toString(16).padStart(2, '0');
      return `#${hex(v[0])}${hex(v[1])}${hex(v[2])}`;
    }
    if (v.length === 1) {
      const g = Math.round((v[0] <= 1 ? v[0] : v[0] / 255) * 255).toString(16).padStart(2, '0');
      return `#${g}${g}${g}`;
    }
  }
  return '#000000';
}

/**
 * Walks a pdf.js operator list and returns every path in page space.
 *
 * Handles the two path encodings pdf.js has used: the compact one (v5+, a
 * Float32Array of draw ops inside `constructPath`) and the older one (a list
 * of ops and a flat list of coordinates).
 */
export function pathsFromOperatorList(
  fnArray: ArrayLike<number>,
  argsArray: ArrayLike<unknown>,
  OPS: PdfOpTable,
): PdfPath[] {
  const paths: PdfPath[] = [];
  const stack: GraphicsState[] = [];
  let gs: GraphicsState = { ctm: [...IDENTITY] as Matrix, lineWidth: 1, stroke: '#000000', fill: '#000000' };
  let group = 0;

  const paintOp = (op: number) => {
    const stroked = [OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(op);
    const filled = [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(op);
    const closes = [OPS.closeStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(op);
    return { stroked, filled, closes };
  };

  const emit = (
    subpaths: Array<{ points: PdfPoint[]; closed: boolean; curved: boolean }>,
    paint: { stroked: boolean; filled: boolean; closes: boolean },
  ) => {
    if (!paint.stroked && !paint.filled) return;
    const lineWidth = gs.lineWidth * matrixScale(gs.ctm);
    for (const sub of subpaths) {
      if (sub.points.length < 2) continue;
      paths.push({
        points: sub.points,
        closed: sub.closed || paint.closes || paint.filled,
        curved: sub.curved,
        stroked: paint.stroked,
        filled: paint.filled,
        stroke: gs.stroke,
        fill: gs.fill,
        lineWidth,
        group,
      });
    }
    group++;
  };

  const n = fnArray.length;
  for (let i = 0; i < n; i++) {
    const fn = fnArray[i];
    const args = (argsArray[i] ?? []) as unknown[];
    switch (fn) {
      case OPS.save:
        stack.push({ ...gs, ctm: [...gs.ctm] as Matrix });
        break;
      case OPS.restore:
        gs = stack.pop() ?? gs;
        break;
      case OPS.transform:
        gs.ctm = multiply(gs.ctm, args.map(Number) as Matrix);
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push({ ...gs, ctm: [...gs.ctm] as Matrix });
        const m = args[0];
        if (Array.isArray(m) || ArrayBuffer.isView(m)) {
          const mm = Array.from(m as ArrayLike<number>);
          if (mm.length === 6) gs.ctm = multiply(gs.ctm, mm as Matrix);
        }
        break;
      }
      case OPS.paintFormXObjectEnd:
        gs = stack.pop() ?? gs;
        break;
      case OPS.setLineWidth:
        gs.lineWidth = Number(args[0]) || 0;
        break;
      case OPS.setStrokeRGBColor:
      case OPS.setStrokeColor:
      case OPS.setStrokeGray:
        gs.stroke = colourArg(args.length === 1 ? args[0] : args);
        break;
      case OPS.setFillRGBColor:
      case OPS.setFillColor:
      case OPS.setFillGray:
        gs.fill = colourArg(args.length === 1 ? args[0] : args);
        break;
      case OPS.constructPath: {
        const subpaths = readPath(args, OPS, gs.ctm);
        if (!subpaths) break;
        // v5+: the paint op is the first argument.
        const paint = typeof args[0] === 'number' && args[0] !== OPS.endPath && !Array.isArray(args[0])
          ? paintOp(args[0] as number)
          : null;
        if (paint) {
          emit(subpaths, paint);
        } else {
          // Older pdf.js: the paint op follows as its own entry.
          const next = fnArray[i + 1];
          if (next !== undefined) emit(subpaths, paintOp(next));
        }
        break;
      }
      default:
        break;
    }
  }
  return paths;
}

function readPath(
  args: unknown[],
  OPS: PdfOpTable,
  ctm: Matrix,
): Array<{ points: PdfPoint[]; closed: boolean; curved: boolean }> | null {
  const subpaths: Array<{ points: PdfPoint[]; closed: boolean; curved: boolean }> = [];
  type Sub = { points: PdfPoint[]; closed: boolean; curved: boolean };
  let current = null as Sub | null;
  let start: PdfPoint | null = null;
  const at = (x: number, y: number) => apply(ctm, x, y);
  const begin = (p: PdfPoint) => {
    current = { points: [p], closed: false, curved: false };
    subpaths.push(current);
    start = p;
  };
  const last = (): PdfPoint => current!.points[current!.points.length - 1]!;

  // v5+ compact form: [paintOp, [Float32Array of DrawOPS], minMax]
  const compact = Array.isArray(args[1]) ? (args[1] as unknown[])[0] : undefined;
  if (compact && (ArrayBuffer.isView(compact) || Array.isArray(compact))) {
    const d = Array.from(compact as ArrayLike<number>);
    for (let k = 0; k < d.length; ) {
      const op = d[k++];
      if (op === 0) {
        begin(at(d[k], d[k + 1]));
        k += 2;
      } else if (op === 1) {
        const p = at(d[k], d[k + 1]);
        k += 2;
        if (!current) begin(p);
        else current!.points.push(p);
      } else if (op === 2) {
        const p1 = at(d[k], d[k + 1]);
        const p2 = at(d[k + 2], d[k + 3]);
        const p3 = at(d[k + 4], d[k + 5]);
        k += 6;
        if (!current) begin(p1);
        current!.points.push(...cubic(last(), p1, p2, p3));
        current!.curved = true;
      } else if (op === 3) {
        const p1 = at(d[k], d[k + 1]);
        const p2 = at(d[k + 2], d[k + 3]);
        k += 4;
        if (!current) begin(p1);
        const p0 = last();
        // Quadratic → cubic.
        const c1 = { x: p0.x + (2 / 3) * (p1.x - p0.x), y: p0.y + (2 / 3) * (p1.y - p0.y) };
        const c2 = { x: p2.x + (2 / 3) * (p1.x - p2.x), y: p2.y + (2 / 3) * (p1.y - p2.y) };
        current!.points.push(...cubic(p0, c1, c2, p2));
        current!.curved = true;
      } else if (op === 4) {
        if (current) {
          current.closed = true;
          if (start) current = null;
        }
      } else {
        return subpaths;
      }
    }
    return subpaths;
  }

  // Older form: [ops[], coords[], minMax]
  const ops = args[0];
  const coords = args[1];
  if (!Array.isArray(ops) || !(Array.isArray(coords) || ArrayBuffer.isView(coords))) return null;
  const c = Array.from(coords as ArrayLike<number>);
  let j = 0;
  for (const op of ops as number[]) {
    if (op === OPS.moveTo) {
      begin(at(c[j], c[j + 1]));
      j += 2;
    } else if (op === OPS.lineTo) {
      const p = at(c[j], c[j + 1]);
      j += 2;
      if (!current) begin(p);
      else current!.points.push(p);
    } else if (op === OPS.curveTo) {
      const p1 = at(c[j], c[j + 1]);
      const p2 = at(c[j + 2], c[j + 3]);
      const p3 = at(c[j + 4], c[j + 5]);
      j += 6;
      if (!current) begin(p1);
      current!.points.push(...cubic(last(), p1, p2, p3));
      current!.curved = true;
    } else if (op === OPS.curveTo2 || op === OPS.curveTo3) {
      const p1 = at(c[j], c[j + 1]);
      const p3 = at(c[j + 2], c[j + 3]);
      j += 4;
      if (!current) begin(p1);
      const p0 = last();
      current!.points.push(...(op === OPS.curveTo2 ? cubic(p0, p0, p1, p3) : cubic(p0, p1, p3, p3)));
      current!.curved = true;
    } else if (op === OPS.closePath) {
      if (current) {
        current.closed = true;
        current = null;
      }
    } else if (op === OPS.rectangle) {
      const x = c[j];
      const y = c[j + 1];
      const w = c[j + 2];
      const h = c[j + 3];
      j += 4;
      subpaths.push({ points: [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)], closed: true, curved: false });
      current = null;
    }
  }
  return subpaths;
}

/** Text runs from pdf.js `getTextContent()` items, centred and with direction. */
export function textRunsFromContent(
  items: ReadonlyArray<{ str?: string; transform?: number[]; width?: number; height?: number }>,
): PdfTextRun[] {
  const runs: PdfTextRun[] = [];
  for (const item of items) {
    const str = (item.str ?? '').trim();
    const t = item.transform;
    if (!str || !t || t.length < 6) continue;
    const size = Math.hypot(t[0], t[1]) || Math.hypot(t[2], t[3]) || 1;
    const angleRad = Math.atan2(t[1], t[0]);
    const width = Number(item.width) || str.length * size * 0.5;
    const ux = Math.cos(angleRad);
    const uy = Math.sin(angleRad);
    // Up vector of the glyphs, for half the cap height.
    const vx = -uy;
    const vy = ux;
    runs.push({
      str,
      x: t[4] + ux * (width / 2) + vx * size * 0.35,
      y: t[5] + uy * (width / 2) + vy * size * 0.35,
      angle: (angleRad * 180) / Math.PI,
      size,
      width,
    });
  }
  return runs;
}

/**
 * Loads one page of a PDF as vectors.
 *
 * `pdfjs` is the module from `pdfjs-dist/legacy/build/pdf.mjs`.
 */
export async function readPdfPageVectors(
  pdfjs: {
    getDocument: (src: { data: Uint8Array; useSystemFonts?: boolean }) => {
      destroy(): Promise<void>;
      promise: Promise<{
        numPages: number;
        getPage(n: number): Promise<{
          view: number[];
          getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
          getTextContent(): Promise<{ items: unknown[] }>;
        }>;
      }>;
    };
    OPS: PdfOpTable;
  },
  data: Uint8Array,
  pageNumber = 1,
): Promise<PdfPageVectors & { pageCount: number }> {
  const task = pdfjs.getDocument({ data, useSystemFonts: true });
  try {
    const doc = await task.promise;
    const pageCount = doc.numPages;
    if (pageCount < 1) throw new Error('That PDF has no pages.');
    const index = Math.max(1, Math.min(pageCount, Math.round(pageNumber) || 1));
    const page = await doc.getPage(index);
    const [x0, y0, x1, y1] = page.view;
    const ops = await page.getOperatorList();
    const text = await page.getTextContent();
    const shift = (p: PdfPoint): PdfPoint => ({ x: p.x - x0, y: p.y - y0 });
    const paths = pathsFromOperatorList(ops.fnArray, ops.argsArray, pdfjs.OPS).map((path) => ({
      ...path,
      points: path.points.map(shift),
    }));
    const texts = textRunsFromContent(text.items as never).map((run) => ({ ...run, ...shift(run) }));
    return { width: x1 - x0, height: y1 - y0, paths, texts, pageCount };
  } finally {
    await task.destroy();
  }
}
