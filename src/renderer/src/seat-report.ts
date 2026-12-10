/**
 * The seat ratings page for clients: a top-down seat map in green, amber and
 * red, the counts, and each fair or poor seat with its reason. Built as one
 * HTML page (with the map as inline SVG); the main process prints it to PDF.
 */
import type { Room3D } from './gear3d/placement.js';
import { GRADE_NAMES, type SeatRating } from './seat-ratings.js';

export interface ReportSeat {
  id: number;
  /** Seat number in seat order, from 1. */
  n: number;
  /** "Table 12, seat 4", else the chair's name. */
  name: string;
  /** Plan units. */
  x: number;
  y: number;
  rating: SeatRating | undefined;
}

export interface SeatReportInput {
  planName: string;
  room: Room3D;
  seats: ReportSeat[];
  colors: readonly string[];
  /** Printed date, e.g. "December 10, 2026". */
  date: string;
}

/** The room with y negated (and turns reversed), for drawing in SVG's y-down frame. */
function flipY(room: Room3D): Room3D {
  const p = (q: [number, number]): [number, number] => [q[0], -q[1]];
  const wall = (w: Room3D['walls'][number]) => ({ ...w, y0: -w.y0, y1: -w.y1, ...(w.out ? { out: p(w.out) } : {}) });
  return {
    ...room,
    walls: room.walls.map(wall),
    partitions: room.partitions.map(wall),
    floorLines: room.floorLines.map(([a, b]) => [p(a), p(b)]),
    items: room.items.map((it) => ({ ...it, y: -it.y, facing: -it.facing, outline: it.outline.map(p) })),
    drapes: room.drapes.map((d) => ({ ...d, joints: d.joints.map(p) })),
    minY: -room.maxY,
    maxY: -room.minY,
    stage: room.stage && p(room.stage),
    audience: room.audience && p(room.audience),
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v: number) => Math.round(v * 10) / 10;

/** The room from above: walls, risers, tables, screens and every chair as a coloured dot. */
export function seatMapSvg(plan: Room3D, planSeats: ReportSeat[], colors: readonly string[]): string {
  // SVG y runs down the page and the plan's y runs up: draw the plan flipped
  // in y so the map reads the same way round as the plan (not a mirror image).
  const room = flipY(plan);
  const seats = planSeats.map((s) => ({ ...s, y: -s.y }));
  const pad = 60;
  const minX = room.minX - pad;
  const minY = room.minY - pad;
  const w = room.maxX - room.minX + pad * 2;
  const h = room.maxY - room.minY + pad * 2;
  const stroke = Math.max(w, h) / 500;
  const parts: string[] = [];
  for (const wall of [...room.walls, ...room.partitions]) {
    parts.push(
      `<line x1="${n(wall.x0)}" y1="${n(wall.y0)}" x2="${n(wall.x1)}" y2="${n(wall.y1)}" stroke="#222" stroke-width="${n(Math.max(wall.thickness, stroke * 2))}" stroke-linecap="square"/>`,
    );
  }
  const rect = (it: Room3D['items'][number], fill: string, line: string) => {
    const deg = (it.facing * 180) / Math.PI;
    return `<rect x="${n(it.x - it.d / 2)}" y="${n(it.y - it.w / 2)}" width="${n(it.d)}" height="${n(it.w)}" transform="rotate(${n(deg)} ${n(it.x)} ${n(it.y)})" fill="${fill}" stroke="${line}" stroke-width="${n(stroke)}"/>`;
  };
  for (const it of room.items) {
    if (it.kind === 'riser') parts.push(rect(it, '#d9d9d9', '#888'));
  }
  for (const it of room.items) {
    if (it.kind === 'table-round')
      parts.push(
        `<circle cx="${n(it.x)}" cy="${n(it.y)}" r="${n(Math.max(it.w, it.d) / 2)}" fill="#fff" stroke="#999" stroke-width="${n(stroke)}"/>`,
      );
    else if (it.kind === 'table-rect') parts.push(rect(it, '#fff', '#999'));
    else if (it.kind === 'screen' || it.kind === 'flat-panel') parts.push(rect(it, '#222', '#222'));
  }
  for (const run of room.drapes) {
    const pts = run.joints.map((p) => `${n(p[0])},${n(p[1])}`).join(' ');
    parts.push(`<polyline points="${pts}" fill="none" stroke="#555" stroke-width="${n(stroke * 1.5)}"/>`);
    const a = run.joints[0];
    const b = run.joints[run.joints.length - 1];
    if (!a || !b) continue;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1) continue;
    for (const o of run.openings) {
      const t0 = (o.at - o.width / 2) / len;
      const t1 = (o.at + o.width / 2) / len;
      parts.push(
        `<line x1="${n(a[0] + (b[0] - a[0]) * t0)}" y1="${n(a[1] + (b[1] - a[1]) * t0)}" x2="${n(a[0] + (b[0] - a[0]) * t1)}" y2="${n(a[1] + (b[1] - a[1]) * t1)}" stroke="#222" stroke-width="${n(stroke * 5)}"/>`,
      );
    }
  }
  const dot = Math.max(...room.items.filter((it) => it.kind === 'chair').map((it) => Math.max(it.w, it.d)), 120) * 0.42;
  for (const s of seats) {
    const fill = s.rating ? colors[s.rating.grade] : '#bbb';
    parts.push(
      `<circle cx="${n(s.x)}" cy="${n(s.y)}" r="${n(dot)}" fill="${fill}" stroke="#fff" stroke-width="${n(stroke * 0.6)}"><title>${esc(s.name)}</title></circle>`,
    );
  }
  // The stage goes at the top of the page, as a client reads a seating chart.
  const flip = !!room.stage && !!room.audience && room.stage[1] > room.audience[1];
  const cx = minX + w / 2;
  const cy = minY + h / 2;
  // Fair and poor seats carry their number, to find them in the list.
  for (const s of seats) {
    if (!s.rating || s.rating.grade === 0) continue;
    parts.push(
      `<text x="${n(s.x)}" y="${n(s.y + dot * 0.38)}" font-size="${n(dot * 1.05)}" text-anchor="middle" fill="#000" font-family="Helvetica, Arial, sans-serif" font-weight="700"${flip ? ` transform="rotate(180 ${n(s.x)} ${n(s.y)})"` : ''}>${s.n}</text>`,
    );
  }
  const body = flip ? `<g transform="rotate(180 ${n(cx)} ${n(cy)})">${parts.join('')}</g>` : parts.join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(minX)} ${n(minY)} ${n(w)} ${n(h)}" preserveAspectRatio="xMidYMid meet">${body}</svg>`;
}

/** The whole page: title, counts and legend, the map, then fair and poor seats. */
export function seatReportHtml(input: SeatReportInput): string {
  const { seats, colors } = input;
  const counts = [0, 0, 0];
  for (const s of seats) if (s.rating) counts[s.rating.grade]!++;
  const rated = counts[0]! + counts[1]! + counts[2]!;
  const flagged = seats.filter((s) => s.rating && s.rating.grade > 0).sort((a, b) => b.rating!.grade - a.rating!.grade || a.n - b.n);
  const legend = GRADE_NAMES.map(
    (label, i) => `<span class="lg"><i style="background:${colors[i]}"></i><b>${counts[i]}</b> ${label.toLowerCase()}</span>`,
  ).join('');
  const rows = flagged
    .map(
      (s) =>
        `<tr><td class="num">${s.n}</td><td>${esc(s.name)}</td><td><i class="dot" style="background:${colors[s.rating!.grade]}"></i>${GRADE_NAMES[s.rating!.grade]}</td><td>${esc(s.rating!.reasons.join('; '))}</td></tr>`,
    )
    .join('');
  const list = flagged.length
    ? `<h2>Seats to check</h2><table><thead><tr><th>#</th><th>Seat</th><th>View</th><th>Why</th></tr></thead><tbody>${rows}</tbody></table>`
    : `<p class="ok">Every seat has a good view.</p>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(input.planName)} seat ratings</title><style>
  @page { size: letter landscape; margin: 0.45in; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 9.5pt/1.4 -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #111; }
  header { display: flex; align-items: baseline; justify-content: space-between; border-bottom: 1pt solid #111; padding-bottom: 6pt; margin-bottom: 8pt; }
  h1 { font-size: 16pt; margin: 0; }
  header .sub { color: #666; }
  .legend { display: flex; gap: 14pt; align-items: center; margin-bottom: 6pt; }
  .lg { display: inline-flex; align-items: center; gap: 5pt; }
  .lg i, .dot { display: inline-block; width: 9pt; height: 9pt; border-radius: 50%; }
  .dot { width: 7pt; height: 7pt; margin-right: 4pt; vertical-align: baseline; }
  .map { height: 5.6in; border: 0.5pt solid #ccc; border-radius: 4pt; padding: 6pt; }
  .map svg { width: 100%; height: 100%; }
  .note { color: #666; font-size: 8pt; margin-top: 4pt; }
  h2 { font-size: 12pt; margin: 14pt 0 6pt; break-after: avoid; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-size: 8pt; color: #666; font-weight: 600; border-bottom: 0.75pt solid #999; padding: 3pt 6pt 3pt 0; }
  td { border-bottom: 0.5pt solid #ddd; padding: 3pt 6pt 3pt 0; vertical-align: top; }
  tr { break-inside: avoid; }
  td.num { font-variant-numeric: tabular-nums; font-weight: 700; width: 3em; }
  .ok { margin-top: 12pt; }
</style></head><body>
<header><h1>${esc(input.planName)}: seat views</h1><span class="sub">${esc(input.date)} · ${rated} seats rated</span></header>
<div class="legend">${legend}</div>
<div class="map">${seatMapSvg(input.room, seats, colors)}</div>
<p class="note">Rated on each seat's best screen: distance in picture heights, angle off the screen, how far up guests look, and anything in the way, guests in front included.</p>
${list}
</body></html>`;
}
