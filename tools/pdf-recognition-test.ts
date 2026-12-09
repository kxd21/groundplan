/**
 * Wall and room recognition on the floor plans venues actually send.
 *
 * pdf-import-test.ts covers the tidy case: one heavy closed rectangle. Real
 * CAD and Room Viewer printouts are messier, and each case below is one way a
 * plan was seen to go wrong:
 *
 *   Vector pages
 *   1. Door openings leave gaps in the wall lines.
 *   2. Corners that do not quite meet.
 *   3. Walls drawn as two thin lines (inner and outer face); the room is the
 *      inside face, which is what the dimension labels measure.
 *   4. Walls drawn as filled bands (solid poché) with no stroke at all.
 *   5. An L-shaped room keeps its six corners.
 *   6. Door swings (arcs) across an opening do not break the walls.
 *
 *   Picture pages
 *   7. Light grey walls on white still count as walls.
 *   8. Anti-aliased walls (grey edges) trace to the same room.
 *
 *   npx tsx tools/pdf-recognition-test.ts
 */

import { readPdfPageVectors } from '../src/format/pdf-vectors.js';
import { analyzePdfFoundation, type PdfFoundation } from '../src/format/pdf-foundation.js';
import { pickRasterRoom } from '../src/format/raster-room.js';
import { UNITS_PER_FOOT } from '../src/format/index.js';

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: string): void {
  if (ok) {
    passed++;
    console.log(`ok   ${name}`);
  } else {
    failed++;
    console.log(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
}

const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol;

function makePdf(content: string, width = 612, height = 792): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

function text(x: number, y: number, str: string, size = 9): string {
  return `BT /F1 ${size} Tf ${x} ${y} Td (${str}) Tj ET`;
}

/** 5 points per foot; an 80' x 60' room with its lower-left inside corner here. */
const PPF = 5;
const RX = 100;
const RY = 200;
const RW = 80 * PPF;
const RH = 60 * PPF;

/** Dimension strings along the inside faces, the way CAD prints them. */
function labels(): string[] {
  return [
    `0.5 w ${RX} ${RY + RH + 24} m ${RX + RW} ${RY + RH + 24} l S`,
    text(RX + RW / 2 - 18, RY + RH + 27, '80 ft 0 in'),
    `0.5 w ${RX - 24} ${RY} m ${RX - 24} ${RY + RH} l S`,
    text(RX - 64, RY + RH / 2, '60 ft 0 in'),
  ];
}

const line = (w: number, x0: number, y0: number, x1: number, y1: number) => `${w} w ${x0} ${y0} m ${x1} ${y1} l S`;

/** A quarter-circle door swing from the hinge, radius r, as one Bézier. */
function swing(hx: number, hy: number, r: number, up: boolean): string {
  const k = 0.5523 * r;
  const s = up ? 1 : -1;
  return `0.25 w ${hx + r} ${hy} m ${hx + r} ${hy + s * k} ${hx + k} ${hy + s * r} ${hx} ${hy + s * r} c S ${hx} ${hy} m ${hx} ${hy + s * r} l S`;
}

async function analyse(parts: string[]): Promise<PdfFoundation> {
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as never;
  const page = await readPdfPageVectors(pdfjs, makePdf(parts.join('\n')), 1);
  return analyzePdfFoundation(page);
}

function size(f: PdfFoundation): string {
  return `${(f.roomWidth / UNITS_PER_FOOT).toFixed(2)} x ${(f.roomDepth / UNITS_PER_FOOT).toFixed(2)} ft${f.reason ? ` (${f.reason})` : ''}`;
}

function is80x60(f: PdfFoundation, tol = 0.6): boolean {
  return f.ok && near(f.roomWidth / UNITS_PER_FOOT, 80, tol) && near(f.roomDepth / UNITS_PER_FOOT, 60, tol);
}

async function main(): Promise<void> {
  // 1. Door gaps: a 6' double door in the top wall and a 3' door in the bottom.
  {
    const w = 2;
    const f = await analyse([
      line(w, RX, RY, RX + 20 * PPF, RY),
      line(w, RX + 23 * PPF, RY, RX + RW, RY),
      line(w, RX + RW, RY, RX + RW, RY + RH),
      line(w, RX + RW, RY + RH, RX + 43 * PPF, RY + RH),
      line(w, RX + 37 * PPF, RY + RH, RX, RY + RH),
      line(w, RX, RY + RH, RX, RY),
      ...labels(),
    ]);
    check('walls with door openings still make the room', is80x60(f), size(f));
    check('door openings do not add corners', f.roomIsRectangle, String(f.room?.length));
  }

  // 2. Corners that miss by about 2 feet.
  {
    const w = 2;
    const g = 2 * PPF;
    const f = await analyse([
      line(w, RX + g, RY, RX + RW, RY),
      line(w, RX + RW, RY + g, RX + RW, RY + RH),
      line(w, RX + RW - g, RY + RH, RX, RY + RH),
      line(w, RX, RY + RH - g, RX, RY),
      ...labels(),
    ]);
    check('corners that do not quite meet still close', is80x60(f), size(f));
  }

  // 3. Double-line walls, 1' thick: the room is the inside face.
  {
    const t = 1 * PPF;
    const f = await analyse([
      `0.6 w ${RX} ${RY} ${RW} ${RH} re S`,
      `0.6 w ${RX - t} ${RY - t} ${RW + 2 * t} ${RH + 2 * t} re S`,
      ...labels(),
    ]);
    check('double-line walls give the inside of the room', is80x60(f, 0.3), size(f));
  }

  // 4. Solid filled walls (poché), no stroke, 1' thick.
  {
    const t = 1 * PPF;
    const f = await analyse([
      `0 g ${RX - t} ${RY - t} ${RW + 2 * t} ${t} re f`,
      `${RX - t} ${RY + RH} ${RW + 2 * t} ${t} re f`,
      `${RX - t} ${RY} ${t} ${RH} re f`,
      `${RX + RW} ${RY} ${t} ${RH} re f`,
      ...labels(),
    ]);
    check('solid filled walls are walls', is80x60(f, 0.3), size(f));
  }

  // 5. L-shaped room: 80 x 60 with a 30 x 20 corner cut out of the top right.
  {
    const f = await analyse([
      `3 w ${RX} ${RY} m ${RX + RW} ${RY} l ${RX + RW} ${RY + 40 * PPF} l ${RX + 50 * PPF} ${RY + 40 * PPF} l ${RX + 50 * PPF} ${RY + RH} l ${RX} ${RY + RH} l h S`,
      ...labels(),
    ]);
    check('an L-shaped room keeps six corners', f.ok && f.room?.length === 6, `${f.room?.length} corners, ${size(f)}`);
  }

  // 6. Door openings with door swings drawn across them.
  {
    const w = 2;
    const f = await analyse([
      line(w, RX, RY, RX + 20 * PPF, RY),
      line(w, RX + 23 * PPF, RY, RX + RW, RY),
      line(w, RX + RW, RY, RX + RW, RY + RH),
      line(w, RX + RW, RY + RH, RX, RY + RH),
      line(w, RX, RY + RH, RX, RY),
      swing(RX + 20 * PPF, RY, 3 * PPF, true),
      ...labels(),
    ]);
    check('a door swing in an opening does not break the room', is80x60(f), size(f));
  }

  // ---------------------------------------------------------- picture pages

  const W = 600;
  const H = 400;
  function picture(wall: number, antialias: boolean) {
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    const paint = (x0: number, y0: number, x1: number, y1: number, v: number) => {
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = (y * W + x) * 4;
          const now = data[i]!;
          data[i] = data[i + 1] = data[i + 2] = Math.min(now, v);
        }
    };
    const box = (v: number, grow: number) => {
      paint(100 - grow, 80 - grow, 500 + grow, 84 + grow, v);
      paint(100 - grow, 316 - grow, 500 + grow, 320 + grow, v);
      paint(100 - grow, 80 - grow, 104 + grow, 320 + grow, v);
      paint(496 - grow, 80 - grow, 500 + grow, 320 + grow, v);
    };
    if (antialias) box(Math.round(255 - (255 - wall) * 0.45), 1);
    box(wall, 0);
    // A door in the bottom wall.
    for (let y = 314; y < 322; y++)
      for (let x = 200; x < 214; x++) {
        const i = (y * W + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = 255;
      }
    return { width: W, height: H, data };
  }

  {
    const r = pickRasterRoom(picture(195, false), [{ x: 300, y: 200 }], { gapPx: 10 });
    const xs = r.outline.map((p) => p.x);
    const span = xs.length ? Math.max(...xs) - Math.min(...xs) : 0;
    check('light grey walls in a picture are walls', r.ok && near(span, 394, 10), r.reason ?? `${span}px wide`);
  }
  {
    const r = pickRasterRoom(picture(60, true), [{ x: 300, y: 200 }], { gapPx: 10 });
    const xs = r.outline.map((p) => p.x);
    const span = xs.length ? Math.max(...xs) - Math.min(...xs) : 0;
    check('soft-edged walls trace to the same room', r.ok && near(span, 394, 10) && r.outline.length === 4, r.reason ?? `${span}px, ${r.outline.length} corners`);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
