/**
 * Build plan from PDF: the pieces that do not need a window.
 *
 *  1. A small vector PDF written here (room, airwall, dimension labels,
 *     round tables with chairs) goes through pdf.js and the analysis. The
 *     scale must come from the labels, and the room, airwall and tables must
 *     come back at true size.
 *  2. A picture-only plan (two rooms side by side with a door gap) is traced
 *     from clicks, the way a scanned or JPEG-only PDF is.
 *  3. Round seating honours the ring turn the importer passes.
 *
 *   npx tsx tools/pdf-import-test.ts
 */

import { readPdfPageVectors } from '../src/format/pdf-vectors.js';
import { analyzePdfFoundation, foundationSeatCount, readDimensionLabel } from '../src/format/pdf-foundation.js';
import { pickRasterRoom } from '../src/format/raster-room.js';
import { UNITS_PER_FOOT, loadBuffer } from '../src/format/index.js';
import { createBlankPlan } from '../src/format/blank.js';
import { indexDocument, nodeCentre } from '../src/format/edit.js';
import { addSeating } from '../src/format/seating.js';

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

// ---------------------------------------------------------------- 1. vector

/** A one-page PDF with the given content stream and Helvetica as /F1. */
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

/** A circle as four cubic Béziers. */
function circle(cx: number, cy: number, r: number): string {
  const k = 0.5523 * r;
  return [
    `${cx + r} ${cy} m`,
    `${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r} c`,
    `${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy} c`,
    `${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r} c`,
    `${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy} c`,
    'h S',
  ].join('\n');
}

function text(x: number, y: number, str: string, size = 9): string {
  return `BT /F1 ${size} Tf ${x} ${y} Td (${str}) Tj ET`;
}

// Scale: 5 points per foot. Room 80' x 60' at (100, 200).
const PPF = 5;
const RX = 100;
const RY = 200;
const RW = 80 * PPF;
const RH = 60 * PPF;
const parts: string[] = [];
parts.push(`3 w ${RX} ${RY} ${RW} ${RH} re S`); // walls
parts.push(`1 w [6 3] 0 d ${RX + 40 * PPF} ${RY - 6} m ${RX + 40 * PPF} ${RY + RH + 6} l S [] 0 d`); // airwall, overshoots
// Dimension lines with labels, the way CAD and Room Viewer print them.
parts.push(`0.5 w ${RX} ${RY + RH + 20} m ${RX + RW} ${RY + RH + 20} l S`);
parts.push(text(RX + RW / 2 - 18, RY + RH + 23, '80 ft 0 in'));
parts.push(`0.5 w ${RX - 20} ${RY} m ${RX - 20} ${RY + RH} l S`);
parts.push(text(RX - 60, RY + RH / 2, '60 ft 0 in'));
parts.push(`0.5 w ${RX} ${RY - 20} m ${RX + 40 * PPF} ${RY - 20} l S`);
parts.push(text(RX + 20 * PPF - 18, RY - 17, '40 ft 0 in'));
// Two 60" rounds of 8, in the left half.
const tables = [
  { x: RX + 15 * PPF, y: RY + 20 * PPF },
  { x: RX + 15 * PPF, y: RY + 40 * PPF },
];
for (const t of tables) {
  parts.push(`0.75 w ${circle(t.x, t.y, 2.5 * PPF)}`);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const cx = t.x + Math.cos(a) * 3.6 * PPF;
    const cy = t.y + Math.sin(a) * 3.6 * PPF;
    const s = 0.9 * PPF;
    parts.push(`0.5 w ${cx - s} ${cy - s} ${2 * s} ${2 * s} re S`);
  }
}

async function main(): Promise<void> {
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as never;
  const page = await readPdfPageVectors(pdfjs, makePdf(parts.join('\n')), 1);
  check('pdf.js reads the drawn paths', page.paths.length > 20, `${page.paths.length} paths`);
  check(
    'pdf.js reads the labels',
    page.texts.some((t) => t.str.includes('80 ft')),
  );

  check('label "80 ft 0 in" reads as 80 feet', readDimensionLabel('80 ft 0 in') === 80 * UNITS_PER_FOOT);
  check('label 34\' 2" reads', readDimensionLabel(`34' 2"`) === 34 * UNITS_PER_FOOT + 20);
  check('a bare number is not a dimension', readDimensionLabel('12') === null);

  const f = analyzePdfFoundation(page);
  check('vector page is understood', f.ok, f.reason);
  check('scale comes from the labels', f.scale.source === 'dimensions', f.scale.source);
  check('room width 80 ft', near(f.roomWidth / UNITS_PER_FOOT, 80, 0.1), String(f.roomWidth / UNITS_PER_FOOT));
  check('room depth 60 ft', near(f.roomDepth / UNITS_PER_FOOT, 60, 0.1), String(f.roomDepth / UNITS_PER_FOOT));
  check('room is a rectangle', f.roomIsRectangle);
  check('one airwall', f.dividers.length === 1, String(f.dividers.length));
  if (f.dividers[0]) {
    const d = f.dividers[0];
    const len = Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) / UNITS_PER_FOOT;
    check('airwall is clipped to the walls', near(len, 60, 0.5), len.toFixed(2));
  }
  check('two round tables', f.tables.length === 2, String(f.tables.length));
  check(
    'tables snap to 60" stock',
    f.tables.every((t) => t.stockDiameterIn === 60),
    f.tables.map((t) => t.stockDiameterIn).join(),
  );
  check(
    '8 seats each',
    f.tables.every((t) => t.seats === 8),
    f.tables.map((t) => t.seats).join(),
  );
  check('16 seats in total', foundationSeatCount(f) === 16, String(foundationSeatCount(f)));

  const known = analyzePdfFoundation({ ...page, texts: [] }, { knownRoomWidth: 80 * UNITS_PER_FOOT });
  check(
    'without labels, a typed room width sets the scale',
    known.ok && known.scale.source === 'known-length',
    known.reason,
  );
  check(
    'typed width gives the right depth',
    near(known.roomDepth / UNITS_PER_FOOT, 60, 0.2),
    String(known.roomDepth / UNITS_PER_FOOT),
  );

  // ---------------------------------------------------------------- 2. raster

  // 600 x 400 white image. Two rooms (200 x 240 each) share a wall at x = 300
  // with a door gap. Walls are 6 px black.
  const W = 600;
  const H = 400;
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  function ink(x0: number, y0: number, x1: number, y1: number): void {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = 0;
      }
  }
  function blank(x0: number, y0: number, x1: number, y1: number): void {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = 255;
      }
  }
  ink(100, 80, 500, 86); // top
  ink(100, 314, 500, 320); // bottom
  ink(100, 80, 106, 320); // left
  ink(494, 80, 500, 320); // right
  ink(297, 80, 303, 320); // party wall
  blank(297, 180, 303, 196); // door in it
  blank(180, 314, 196, 320); // door in the outside wall
  const image = { width: W, height: H, data };

  const one = pickRasterRoom(image, [{ x: 200, y: 200 }], { gapPx: 10 });
  check('one click traces one room', one.ok, one.reason);
  const xs = one.outline.map((p) => p.x);
  const ys = one.outline.map((p) => p.y);
  const spanX = Math.max(...xs) - Math.min(...xs);
  const spanY = Math.max(...ys) - Math.min(...ys);
  check('the door gaps do not leak', spanX < 260 && spanY < 260, `${spanX} x ${spanY}`);
  check('left room is about 200 x 240 px', near(spanX, 197, 10) && near(spanY, 237, 10), `${spanX} x ${spanY}`);
  check('a plain room is four corners', one.outline.length === 4, String(one.outline.length));

  const both = pickRasterRoom(
    image,
    [
      { x: 200, y: 200 },
      { x: 400, y: 200 },
    ],
    { gapPx: 10 },
  );
  check('two clicks join both rooms', both.ok, both.reason);
  const bx = both.outline.map((p) => p.x);
  check(
    'joined room spans both',
    near(Math.max(...bx) - Math.min(...bx), 394, 12),
    String(Math.max(...bx) - Math.min(...bx)),
  );
  check('the party wall becomes an airwall', both.dividers.length === 1, String(both.dividers.length));

  const outside = pickRasterRoom(image, [{ x: 20, y: 20 }]);
  check('a click outside every room is refused', !outside.ok);

  // ---------------------------------------------------------------- 3. seating

  function ring(angle: number): { x: number; y: number } | null {
    const blank = createBlankPlan({
      room: { width: 40 * UNITS_PER_FOOT, depth: 40 * UNITS_PER_FOOT },
    });
    if (!blank.ok || !blank.file) throw new Error(blank.reason || 'blank failed');
    const doc = loadBuffer(blank.file, 'new.rv4').document;
    const result = addSeating(doc, indexDocument(doc), {
      kind: 'round',
      table: 'Round 60"',
      chair: 'Chair',
      seats: 4,
      x: 0,
      y: 0,
      angle,
    });
    if (!result.ok || !result.created?.length) return null;
    // The table is placed first; the next placement is the first chair.
    const chair = indexDocument(doc).byId.get(result.created[1]);
    return chair ? nodeCentre(chair) : null;
  }
  const straight = ring(0);
  const turned = ring(45);
  check('round seating places its first chair', !!straight && !!turned);
  if (straight && turned) {
    const a0 = Math.atan2(straight.y, straight.x);
    const a1 = Math.atan2(turned.y, turned.x);
    let diff = ((a1 - a0) * 180) / Math.PI;
    diff = ((diff % 360) + 360) % 360;
    check('the ring turns by the requested angle', near(diff, 45, 3), diff.toFixed(1));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
