import type { Scene, ScenePrimitive } from '../../format/scene.js';
import type { PlanBackground } from '../../format/companion.js';
import {
  fitInchesPerFoot,
  pointsToUnits,
  resolveStyle,
  SCALE_INCHES_PER_FOOT,
  sheetFrame,
  TEXT_POINTS,
} from '../../format/style.js';

/**
 * Renders a scene to standalone SVG so plans can leave the app — the legacy
 * viewer could only print from Windows.
 *
 * Appearance comes from `format/style.ts`, the same module the canvas reads, so
 * what is exported is what was on screen. Weights are stated in printed points
 * and converted here for the chosen scale; they are not sizes in the room.
 */
export function toSvg(
  scene: Scene,
  visible: Set<string>,
  scaleId = '1/8',
  background: PlanBackground | null = null,
  sheet: { paper: string; landscape: boolean } = { paper: 'Letter', landscape: true },
): string {
  const exportBackground = background?.visible && background.includeInExport ? background : null;

  // Plan y grows upward, SVG y grows down — see `screenY` in PlanCanvas for why
  // the drawing was coming out mirrored. Flipping the coordinates once, here,
  // means the extent, the viewBox and every element below are all computed in
  // the flipped space and need no further thought. Doing it with an SVG
  // transform instead would mirror the type as well, and every label on the
  // sheet would read backwards.
  scene = {
    ...scene,
    primitives: scene.primitives.map((p) => ({
      ...p,
      pts: p.pts.map((v, i) => (i % 2 === 1 ? -v : v)),
      textStyle: p.textStyle
        ? { ...p.textStyle, angleDegrees: -p.textStyle.angleDegrees }
        : p.textStyle,
    })),
  };

  // Frame on drawn geometry only. A single mispositioned annotation would
  // otherwise stretch the page and shrink the plan to a corner of it.
  let extent: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  for (const p of scene.primitives) {
    if (!visible.has(p.discipline) || p.layer === 'annotation') continue;
    for (let i = 0; i < p.pts.length; i += 2) {
      const x = p.pts[i];
      const y = p.pts[i + 1];
      if (!extent) extent = { minX: x, minY: y, maxX: x, maxY: y };
      else {
        if (x < extent.minX) extent.minX = x;
        if (y < extent.minY) extent.minY = y;
        if (x > extent.maxX) extent.maxX = x;
        if (y > extent.maxY) extent.maxY = y;
      }
    }
  }
  if (exportBackground) {
    const cx = exportBackground.x + exportBackground.width / 2;
    const cy = exportBackground.y + exportBackground.height / 2;
    const radians = (exportBackground.rotation * Math.PI) / 180;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    for (const [x, y] of [
      [exportBackground.x, exportBackground.y],
      [exportBackground.x + exportBackground.width, exportBackground.y],
      [exportBackground.x + exportBackground.width, exportBackground.y + exportBackground.height],
      [exportBackground.x, exportBackground.y + exportBackground.height],
    ]) {
      const rx = cx + (x - cx) * cosine - (y - cy) * sine;
      const ry = cy + (x - cx) * sine + (y - cy) * cosine;
      if (!extent) extent = { minX: rx, minY: ry, maxX: rx, maxY: ry };
      else {
        extent.minX = Math.min(extent.minX, rx);
        extent.minY = Math.min(extent.minY, ry);
        extent.maxX = Math.max(extent.maxX, rx);
        extent.maxY = Math.max(extent.maxY, ry);
      }
    }
  }
  // Annotations frame too, as long as they sit near the drawing. Room Viewer
  // prints the dimension strings and notes around the room; leaving them out
  // of the frame cut the overall width and the ceiling notes off the sheet.
  // Anything further out than half the drawing again is still treated as a
  // stray and ignored, for the reason above.
  if (extent) {
    const reachX = (extent.maxX - extent.minX) / 2;
    const reachY = (extent.maxY - extent.minY) / 2;
    const near = {
      minX: extent.minX - reachX,
      minY: extent.minY - reachY,
      maxX: extent.maxX + reachX,
      maxY: extent.maxY + reachY,
    };
    const grown = { ...extent };
    for (const p of scene.primitives) {
      if (!visible.has(p.discipline) || p.layer !== 'annotation') continue;
      // Text is placed at its centre; allow for its run so a label is framed
      // whole rather than at its midpoint.
      const half = p.type === 'text' && p.text
        ? (Math.max(...p.text.replace(/\r/g, '').split('\n').map((l) => l.length)) * pointsToUnits(TEXT_POINTS, SCALE_INCHES_PER_FOOT['1/8']!) *
            ((p.textStyle?.size ?? 9) / 9)) / 3.6
        : 0;
      for (let i = 0; i < p.pts.length; i += 2) {
        const x = p.pts[i];
        const y = p.pts[i + 1];
        if (x < near.minX || x > near.maxX || y < near.minY || y > near.maxY) continue;
        grown.minX = Math.min(grown.minX, x - half);
        grown.maxX = Math.max(grown.maxX, x + half);
        grown.minY = Math.min(grown.minY, y - half);
        grown.maxY = Math.max(grown.maxY, y + half);
      }
    }
    extent = grown;
  }
  extent ??= scene.extent;
  if (!extent) return '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>';

  const pad = 240; // two feet of margin, in tenths of an inch
  const minX = extent.minX - pad;
  const minY = extent.minY - pad;
  const width = extent.maxX - extent.minX + pad * 2;
  const height = extent.maxY - extent.minY + pad * 2;

  /*
   * Stroke weights are stated in printed points, so they can only be converted
   * once the scale the drawing will be READ at is known. For a named
   * architectural scale that is the scale itself. For "Fit to page" it is not
   * knowable until the extent is: the drawing is shrunk to the frame, and the
   * scale is whatever that shrinking produced. Resolving it here, after the
   * extent, is the whole fix for large plans exporting as hairlines.
   */
  const inchesPerFoot =
    scaleId === 'fit'
      ? fitInchesPerFoot({ width, height }, sheetFrame(sheet.paper, sheet.landscape))
      : (SCALE_INCHES_PER_FOOT[scaleId] ?? SCALE_INCHES_PER_FOOT['1/8']!);
  const units = (points: number) => pointsToUnits(points, inchesPerFoot);

  // The sheet size this drawing is built for, in real inches. Declaring it on
  // the root means anything that opens the file standalone — Illustrator, a
  // browser, a placed asset in a deck — renders it at the size its line weights
  // were computed for. `width / 10` alone is a unitless pixel count that only
  // happened to be right at 1/8in per foot.
  const paperWidthIn = (width / 120) * inchesPerFoot;
  const paperHeightIn = (height / 120) * inchesPerFoot;

  const n = (v: number) => (Math.round(v * 100) / 100).toString();
  const esc = (s: string) =>
    s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c] ?? c);

  const textSize = units(TEXT_POINTS);

  /**
   * A dimension, drawn the way a drawing does it: a solid run with a gap for
   * its own text and a tick at each end. It used to be a dashed line straight
   * through the numbers, which is both the wrong convention and unreadable.
   */
  const dimension = (p: ScenePrimitive, stroke: string, w: number): string[] => {
    const out: string[] = [];
    const [x0, y0, x1, y1] = p.pts;
    if (p.pts.length < 4) return out;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const length = Math.hypot(dx, dy) || 1;
    const ux = dx / length;
    const uy = dy / length;

    const gap = p.text ? Math.min(length / 2 - units(2), (p.text.length * textSize) / 2.6 + units(3)) : 0;
    const mid = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    const line = (ax: number, ay: number, bx: number, by: number) =>
      `<line x1="${n(ax)}" y1="${n(ay)}" x2="${n(bx)}" y2="${n(by)}" stroke="${stroke}" stroke-width="${n(w)}"/>`;

    if (gap > 0) {
      out.push(line(x0, y0, mid.x - ux * gap, mid.y - uy * gap));
      out.push(line(mid.x + ux * gap, mid.y + uy * gap, x1, y1));
    } else {
      out.push(line(x0, y0, x1, y1));
    }

    // A filled arrowhead at each end, 1/8in on paper, pointing out to what is
    // measured. Never more than a third of the line, so a short dimension
    // keeps some line between its heads.
    const head = Math.min(units(9), length / 3);
    const half = head * 0.36;
    const arrow = (tipX: number, tipY: number, dirX: number, dirY: number) => {
      const bx = tipX - dirX * head;
      const by = tipY - dirY * head;
      return (
        `<polygon points="${n(tipX)},${n(tipY)} ${n(bx - dirY * half)},${n(by + dirX * half)} ` +
        `${n(bx + dirY * half)},${n(by - dirX * half)}" fill="${stroke}" stroke="none"/>`
      );
    };
    out.push(arrow(x0, y0, -ux, -uy));
    out.push(arrow(x1, y1, ux, uy));

    if (p.text) {
      const ox = -uy * units(2.5);
      const oy = ux * units(2.5);
      out.push(
        `<text x="${n(mid.x + ox)}" y="${n(mid.y + oy)}" font-size="${n(textSize)}" ` +
          `font-family="Helvetica, Arial, sans-serif" fill="${stroke}" text-anchor="middle" ` +
          `dominant-baseline="middle">${esc(p.text)}</text>`,
      );
    }
    return out;
  };

  // Fills are laid down before strokes so an outline is never buried by the
  // surface of the thing next to it.
  const fills: string[] = [];
  const strokes: string[] = [];

  for (const p of scene.primitives) {
    if (!visible.has(p.discipline)) continue;
    const style = resolveStyle(p);
    const stroke = style.stroke;
    // The file's own pen, when it is wider than the printed grade: a wall is
    // as thick on the sheet as it is in the room.
    const w = Math.max(units(style.strokePoints), style.strokeUnits ?? 0);

    if (p.type === 'text') {
      if (!p.text) continue;
      const typography = p.textStyle;
      // A label is as tall on the sheet as it is in the room (its LOGFONT
      // height, `size` tenths), never smaller than the printed annotation size.
      const size = Math.max(textSize, (typography?.size ?? 9) * 10);
      const family = esc(typography?.family || 'Arial');
      const decorations = [typography?.underline ? 'underline' : '', typography?.strikeOut ? 'line-through' : '']
        .filter(Boolean)
        .join(' ');
      const lines = p.text.replace(/\r/g, '').split('\n');
      const lineHeight = size * 1.2;
      const content = lines
        .map((line, index) => `<tspan x="${n(p.pts[0])}" dy="${index === 0 ? n(-((lines.length - 1) * lineHeight) / 2) : n(lineHeight)}">${esc(line)}</tspan>`)
        .join('');
      strokes.push(
        `<text x="${n(p.pts[0])}" y="${n(p.pts[1])}" font-size="${n(size)}" ` +
          `font-family="${family}, Arial, sans-serif" font-weight="${typography?.bold ? 700 : 400}" ` +
          `font-style="${typography?.italic ? 'italic' : 'normal'}"${decorations ? ` text-decoration="${decorations}"` : ''} ` +
          `fill="${stroke}" text-anchor="middle" dominant-baseline="middle" ` +
          // A dimension's value breaks its own line, as Room Viewer prints it.
          (p.discipline === 'measurements'
            ? `stroke="#ffffff" stroke-width="${n(size * 0.45)}" stroke-linejoin="round" paint-order="stroke" `
            : '') +
          `transform="rotate(${n(typography?.angleDegrees ?? 0)} ${n(p.pts[0])} ${n(p.pts[1])})">${content}</text>`,
      );
      continue;
    }

    if (p.type === 'dimension') {
      strokes.push(...dimension(p, stroke, w));
      continue;
    }

    if (p.type === 'bezier' && p.pts.length >= 8) {
      strokes.push(
        `<path d="M ${n(p.pts[0])} ${n(p.pts[1])} C ${n(p.pts[2])} ${n(p.pts[3])}, ${n(p.pts[4])} ${n(p.pts[5])}, ${n(p.pts[6])} ${n(p.pts[7])}" fill="none" stroke="${stroke}" stroke-width="${n(w)}"/>`,
      );
      continue;
    }

    const coords: string[] = [];
    for (let i = 0; i < p.pts.length; i += 2) coords.push(`${n(p.pts[i])},${n(p.pts[i + 1])}`);
    if (coords.length < 2) continue;

    const dash = style.dash ? ` stroke-dasharray="${style.dash.map((d) => n(units(d))).join(',')}"` : '';
    const tag = p.type === 'polygon' ? 'polygon' : 'polyline';

    if (style.fill) {
      fills.push(`<${tag} points="${coords.join(' ')}" fill="${style.fill}" stroke="none"/>`);
    }
    if (p.paperInk && p.type === 'polygon') {
      // A door opening: Room Viewer's white rectangle over the wall. It has to
      // be painted in order with the strokes, after the wall it opens.
      strokes.push(`<${tag} points="${coords.join(' ')}" fill="${stroke}" stroke="${stroke}" stroke-width="${n(w)}"/>`);
      continue;
    }
    strokes.push(
      `<${tag} points="${coords.join(' ')}" fill="none" stroke="${stroke}" stroke-width="${n(w)}"${dash}/>`,
    );
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(minX)} ${n(minY)} ${n(width)} ${n(height)}" width="${n(paperWidthIn)}in" height="${n(paperHeightIn)}in">`,
    `<rect x="${n(minX)}" y="${n(minY)}" width="${n(width)}" height="${n(height)}" fill="#ffffff"/>`,
    ...(exportBackground
      ? [
          `<image href="${exportBackground.dataUrl}" x="${n(exportBackground.x)}" y="${n(exportBackground.y)}" width="${n(exportBackground.width)}" height="${n(exportBackground.height)}" opacity="${n(exportBackground.opacity)}" transform="translate(${n(exportBackground.x + exportBackground.width / 2)} ${n(exportBackground.y + exportBackground.height / 2)}) rotate(${n(exportBackground.rotation)}) scale(${exportBackground.flipX ? -1 : 1} ${exportBackground.flipY ? -1 : 1}) translate(${n(-(exportBackground.x + exportBackground.width / 2))} ${n(-(exportBackground.y + exportBackground.height / 2))})" preserveAspectRatio="none" style="mix-blend-mode:${exportBackground.blendMode};filter:brightness(${exportBackground.brightness}) contrast(${exportBackground.contrast}) saturate(${exportBackground.saturation}) grayscale(${exportBackground.grayscale})"/>`,
        ]
      : []),
    `<g stroke-linejoin="round" stroke-linecap="round" shape-rendering="geometricPrecision">`,
    ...fills,
    ...strokes,
    `</g>`,
    `</svg>`,
  ].join('\n');
}
