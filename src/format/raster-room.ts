/**
 * Picks a room out of a picture of a floor plan: click inside it, get its walls.
 *
 * Most venue floor plans that sales teams send are pictures, even inside a PDF
 * (a JPEG on each page, no lines or text to read). This works on the pixels:
 *
 *   1. Ink is anything darker than the paper.
 *   2. Door openings are gaps in the wall ink, so the ink is thickened by a few
 *      pixels first; otherwise a click inside the room floods out through the
 *      door into the corridor.
 *   3. Flood-fill from the click, grow the result back by the same few pixels
 *      so it reaches the wall face, and trace its edge.
 *   4. Simplify the edge and square it up: walls within a few degrees of
 *      level or plumb become exactly level or plumb.
 *
 * Closed shapes inside the room that are not the floor (the inside of a drawn
 * chair, table or round) are returned too, so they can become real items.
 *
 * Plain pixel arithmetic; no model, no network, same answer every time.
 */

export interface RasterImage {
  width: number;
  height: number;
  /** RGBA, row-major, like ImageData.data. */
  data: Uint8ClampedArray | Uint8Array;
}

export interface PixelPoint {
  x: number;
  y: number;
}

export interface RasterShape {
  /** Centre, pixels. */
  x: number;
  y: number;
  /** Oriented size, pixels (w ≥ h). */
  w: number;
  h: number;
  /** Long-side direction, degrees, image y down. */
  angle: number;
  /** Filled pixels / bounding-box pixels: ≈1 rectangle, ≈0.785 circle. */
  fill: number;
  area: number;
}

export interface RasterRoomResult {
  ok: boolean;
  reason?: string;
  /** Outline, pixels, image y down, clockwise on screen. */
  outline: PixelPoint[];
  /** Pixel count of the room's floor. */
  area: number;
  /** Closed drawn shapes inside the room (furniture). */
  shapes: RasterShape[];
  /** Where joined clicks met: the airwall between two areas, pixels. */
  dividers: Array<{ a: PixelPoint; b: PixelPoint }>;
}

export interface RasterRoomOptions {
  /** Gap (pixels) a door opening may leave in the wall and still count as closed. */
  gapPx?: number;
  /** Darkest paper value; anything darker is ink. */
  threshold?: number;
}

/** 1 = ink. */
export function inkMask(image: RasterImage, threshold = 170): Uint8Array {
  const { width, height, data } = image;
  const mask = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    const a = data[p + 3]!;
    if (a < 128) continue;
    const luma = 0.299 * data[p]! + 0.587 * data[p + 1]! + 0.114 * data[p + 2]!;
    if (luma < threshold) mask[i] = 1;
  }
  return mask;
}

/** Square dilation by r, separable (fast enough for 4k pages). */
export function dilate(mask: Uint8Array, width: number, height: number, r: number): Uint8Array {
  if (r <= 0) return mask.slice();
  const tmp = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let last = -Infinity;
    // Forward pass: distance to the last ink pixel on the left.
    for (let x = 0; x < width; x++) {
      if (mask[row + x]) last = x;
      if (x - last <= r) tmp[row + x] = 1;
    }
    last = Infinity;
    for (let x = width - 1; x >= 0; x--) {
      if (mask[row + x]) last = x;
      if (last - x <= r) tmp[row + x] = 1;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let x = 0; x < width; x++) {
    let last = -Infinity;
    for (let y = 0; y < height; y++) {
      if (tmp[y * width + x]) last = y;
      if (y - last <= r) out[y * width + x] = 1;
    }
    last = Infinity;
    for (let y = height - 1; y >= 0; y--) {
      if (tmp[y * width + x]) last = y;
      if (last - y <= r) out[y * width + x] = 1;
    }
  }
  return out;
}

/** 4-connected flood fill of zeros from (sx, sy). Returns the filled mask and its size. */
export function floodFill(
  blocked: Uint8Array,
  width: number,
  height: number,
  sx: number,
  sy: number,
): { mask: Uint8Array; count: number; touchesEdge: boolean } {
  const mask = new Uint8Array(blocked.length);
  const start = sy * width + sx;
  if (sx < 0 || sy < 0 || sx >= width || sy >= height || blocked[start]) return { mask, count: 0, touchesEdge: false };
  const stack = new Int32Array(blocked.length);
  let top = 0;
  stack[top++] = start;
  mask[start] = 1;
  let count = 0;
  let touchesEdge = false;
  while (top) {
    const i = stack[--top]!;
    count++;
    const x = i % width;
    const y = (i - x) / width;
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touchesEdge = true;
    if (x > 0 && !mask[i - 1] && !blocked[i - 1]) (mask[i - 1] = 1), (stack[top++] = i - 1);
    if (x < width - 1 && !mask[i + 1] && !blocked[i + 1]) (mask[i + 1] = 1), (stack[top++] = i + 1);
    if (y > 0 && !mask[i - width] && !blocked[i - width]) (mask[i - width] = 1), (stack[top++] = i - width);
    if (y < height - 1 && !mask[i + width] && !blocked[i + width]) (mask[i + width] = 1), (stack[top++] = i + width);
  }
  return { mask, count, touchesEdge };
}

/** Fills holes in a region: everything not reachable from the image border. */
function fillHoles(region: Uint8Array, width: number, height: number): Uint8Array {
  const outside = new Uint8Array(region.length);
  const stack: number[] = [];
  const push = (i: number) => {
    if (!outside[i] && !region[i]) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < width; x++) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push(y * width + width - 1);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width;
    if (x > 0) push(i - 1);
    if (x < width - 1) push(i + 1);
    if (i >= width) push(i - width);
    if (i < region.length - width) push(i + width);
  }
  const out = new Uint8Array(region.length);
  for (let i = 0; i < out.length; i++) out[i] = outside[i] ? 0 : 1;
  return out;
}

/**
 * Traces the outer boundary of a filled region along pixel corners, so a
 * one-pixel-wide region still has an area and corners land on pixel edges.
 */
export function traceOutline(region: Uint8Array, width: number, height: number): PixelPoint[] {
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < width && y < height ? region[y * width + x]! : 0);
  // Top-most, then left-most filled pixel: its top-left corner is on the outline.
  let sx = -1;
  let sy = -1;
  outer: for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (region[y * width + x]) {
        sx = x;
        sy = y;
        break outer;
      }
    }
  }
  if (sx < 0) return [];
  // Walk corner to corner keeping filled on the right (clockwise on screen).
  // Directions: 0 right, 1 down, 2 left, 3 up.
  const dx = [1, 0, -1, 0];
  const dy = [0, 1, 0, -1];
  let x = sx;
  let y = sy;
  let dir = 0;
  const points: PixelPoint[] = [{ x, y }];
  const limit = 4 * (width + 1) * (height + 1);
  for (let step = 0; step < limit; step++) {
    // Pixels ahead-left and ahead-right of the corner, given direction.
    const pixel = (d: number, side: 'left' | 'right') => {
      // Corner (x, y); moving in d. The pixel on the right of the edge from
      // (x,y) to (x+dx,y+dy):
      if (d === 0) return side === 'right' ? at(x, y) : at(x, y - 1);
      if (d === 1) return side === 'right' ? at(x - 1, y) : at(x, y);
      if (d === 2) return side === 'right' ? at(x - 1, y - 1) : at(x - 1, y);
      return side === 'right' ? at(x, y - 1) : at(x - 1, y - 1);
    };
    // Prefer turning left, then straight, then right.
    let moved = false;
    for (const turn of [3, 0, 1, 2]) {
      const d = (dir + turn) % 4;
      if (pixel(d, 'right') && !pixel(d, 'left')) {
        dir = d;
        x += dx[d]!;
        y += dy[d]!;
        moved = true;
        break;
      }
    }
    if (!moved) break;
    if (x === sx && y === sy) break;
    const last = points[points.length - 1]!;
    const prev = points[points.length - 2];
    // Merge straight runs.
    if (prev && (prev.x === last.x && last.x === x || prev.y === last.y && last.y === y)) {
      points[points.length - 1] = { x, y };
    } else {
      points.push({ x, y });
    }
  }
  return points;
}

/** Douglas–Peucker on a closed ring. */
export function simplifyRing(points: PixelPoint[], epsilon: number): PixelPoint[] {
  if (points.length <= 4) return points.slice();
  // Split at the two farthest-apart points so the ring has two open halves.
  let a = 0;
  let b = 0;
  let far = -1;
  for (let i = 0; i < points.length; i++) {
    const d = (points[i]!.x - points[0]!.x) ** 2 + (points[i]!.y - points[0]!.y) ** 2;
    if (d > far) {
      far = d;
      b = i;
    }
  }
  const half = (from: number, to: number) => {
    const out: PixelPoint[] = [];
    for (let i = from; i !== to; i = (i + 1) % points.length) out.push(points[i]!);
    out.push(points[to]!);
    return out;
  };
  const dp = (line: PixelPoint[]): PixelPoint[] => {
    if (line.length < 3) return line;
    const s = line[0]!;
    const e = line[line.length - 1]!;
    let index = 0;
    let max = -1;
    const len = Math.hypot(e.x - s.x, e.y - s.y) || 1;
    for (let i = 1; i < line.length - 1; i++) {
      const p = line[i]!;
      const d = Math.abs((e.x - s.x) * (s.y - p.y) - (s.x - p.x) * (e.y - s.y)) / len;
      if (d > max) {
        max = d;
        index = i;
      }
    }
    if (max <= epsilon) return [s, e];
    const left = dp(line.slice(0, index + 1));
    const right = dp(line.slice(index));
    return [...left.slice(0, -1), ...right];
  };
  const first = dp(half(a, b));
  const second = dp(half(b, a));
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

/**
 * Makes nearly level / plumb walls exactly level / plumb, and drops the tiny
 * steps that pixel stair-casing leaves behind.
 */
export function squareUp(points: PixelPoint[], toleranceDeg = 4, minStep = 0): PixelPoint[] {
  let ring = points.map((p) => ({ ...p }));
  const n = ring.length;
  if (n < 3) return ring;
  const tol = Math.tan((toleranceDeg * Math.PI) / 180);
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % n]!;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    if (Math.abs(dy) <= Math.abs(dx) * tol) {
      const y = (p.y + q.y) / 2;
      p.y = y;
      q.y = y;
    } else if (Math.abs(dx) <= Math.abs(dy) * tol) {
      const x = (p.x + q.x) / 2;
      p.x = x;
      q.x = x;
    }
  }
  // Drop zero-length and collinear corners left over.
  let changed = true;
  while (changed && ring.length > 3) {
    changed = false;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[(i + ring.length - 1) % ring.length]!;
      const b = ring[i]!;
      const c = ring[(i + 1) % ring.length]!;
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      const short = Math.hypot(b.x - a.x, b.y - a.y) <= Math.max(0.5, minStep);
      if (short || Math.abs(cross) < 1e-6 * (1 + Math.hypot(c.x - a.x, c.y - a.y))) {
        if (short) {
          // Merge b into a by averaging the shared coordinate.
          a.x = (a.x + b.x) / 2;
          a.y = (a.y + b.y) / 2;
        }
        ring.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  ring = ring.filter((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return Math.hypot(p.x - q.x, p.y - q.y) > 1e-6;
  });
  return ring;
}

function shapeOf(pixels: number[], width: number): RasterShape {
  let sx = 0;
  let sy = 0;
  for (const i of pixels) {
    sx += i % width;
    sy += Math.floor(i / width);
  }
  const n = pixels.length;
  const cx = sx / n;
  const cy = sy / n;
  // Principal axis from second moments.
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (const i of pixels) {
    const dx = (i % width) - cx;
    const dy = Math.floor(i / width) - cy;
    xx += dx * dx;
    yy += dy * dy;
    xy += dx * dy;
  }
  let theta = 0.5 * Math.atan2(2 * xy, xx - yy);
  // Near-square shapes have no stable axis; keep them level.
  if (Math.abs(xx - yy) < 0.08 * (xx + yy) && Math.abs(xy) < 0.08 * (xx + yy)) theta = 0;
  const ux = Math.cos(theta);
  const uy = Math.sin(theta);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const i of pixels) {
    const dx = (i % width) + 0.5 - cx;
    const dy = Math.floor(i / width) + 0.5 - cy;
    const u = dx * ux + dy * uy;
    const v = -dx * uy + dy * ux;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const a = maxU - minU + 1;
  const b = maxV - minV + 1;
  const angle = (theta * 180) / Math.PI;
  return {
    x: cx + 0.5,
    y: cy + 0.5,
    w: Math.max(a, b),
    h: Math.min(a, b),
    angle: a >= b ? angle : angle + 90,
    fill: n / (a * b),
    area: n,
  };
}

/**
 * A darkness cut that suits this picture: between its paper and its ink
 * (Otsu's method on the brightness histogram), never darker than the usual
 * 170 and never within 24 levels of the paper, so paper grain stays paper.
 * Light grey walls on white (a faint scan, a CAD print with grey walls) come
 * out as walls.
 */
export function inkThreshold(image: RasterImage): number {
  const histogram = new Float64Array(256);
  const { data } = image;
  let total = 0;
  for (let p = 0; p < data.length; p += 4) {
    if (data[p + 3]! < 128) continue;
    histogram[Math.round(0.299 * data[p]! + 0.587 * data[p + 1]! + 0.114 * data[p + 2]!)]!++;
    total++;
  }
  if (!total) return 170;
  // Paper: the commonest bright value.
  let paper = 255;
  for (let v = 128, best = -1; v < 256; v++) {
    if (histogram[v]! > best) {
      best = histogram[v]!;
      paper = v;
    }
  }
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * histogram[v]!;
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let cut = 170;
  for (let v = 0; v < 256; v++) {
    wB += histogram[v]!;
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += v * histogram[v]!;
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      cut = v + 1;
    }
  }
  return Math.max(170, Math.min(cut, paper - 24));
}

/**
 * The room under each click, joined into one floor (click both halves of a
 * divided ballroom to get the whole room).
 *
 * With no threshold given, the usual cut is tried first; if that finds no
 * closed room, a cut fitted to this picture is tried, which catches walls
 * drawn or scanned in light grey.
 */
export function pickRasterRoom(
  image: RasterImage,
  clicks: PixelPoint[],
  options: RasterRoomOptions = {},
): RasterRoomResult {
  if (options.threshold !== undefined) return pickRasterRoomAt(image, clicks, options, options.threshold);
  const first = pickRasterRoomAt(image, clicks, options, 170);
  if (first.ok) return first;
  const fitted = inkThreshold(image);
  if (fitted <= 172) return first;
  const second = pickRasterRoomAt(image, clicks, options, fitted);
  return second.ok ? second : first;
}

function pickRasterRoomAt(
  image: RasterImage,
  clicks: PixelPoint[],
  options: RasterRoomOptions,
  threshold: number,
): RasterRoomResult {
  const { width, height } = image;
  const empty = { outline: [], area: 0, shapes: [], dividers: [] };
  if (!clicks.length) return { ok: false, reason: 'Click inside the room.', ...empty };
  const ink = inkMask(image, threshold);
  const gap = Math.max(1, Math.round(options.gapPx ?? Math.max(width, height) * 0.008));
  const walls = dilate(ink, width, height, gap);

  const regions: Uint8Array[] = [];
  const claimed = new Uint8Array(ink.length);
  for (const click of clicks) {
    let sx = Math.round(click.x);
    let sy = Math.round(click.y);
    // A click on a line or a label: use the nearest open pixel.
    if (walls[sy * width + sx]) {
      let found = false;
      for (let r = 1; r <= gap * 4 && !found; r++) {
        for (let dy = -r; dy <= r && !found; dy++) {
          for (let dx = -r; dx <= r && !found; dx++) {
            const x = sx + dx;
            const y = sy + dy;
            if (x >= 0 && y >= 0 && x < width && y < height && !walls[y * width + x]) {
              sx = x;
              sy = y;
              found = true;
            }
          }
        }
      }
      if (!found) continue;
    }
    if (claimed[sy * width + sx]) continue;
    const fill = floodFill(walls, width, height, sx, sy);
    if (fill.touchesEdge || fill.count > width * height * 0.6) {
      return {
        ok: false,
        reason: 'That click is outside a closed room, or a wall has a gap wider than a door. Try a larger door gap.',
        ...empty,
      };
    }
    for (let i = 0; i < claimed.length; i++) if (fill.mask[i]) claimed[i] = 1;
    // Grow back to the wall's inner face.
    regions.push(fillHoles(dilate(fill.mask, width, height, gap), width, height));
  }
  if (!regions.length) return { ok: false, reason: 'Click inside the room, not on a wall.', ...empty };
  let floor: Uint8Array = new Uint8Array(ink.length);
  for (const region of regions) for (let i = 0; i < floor.length; i++) if (region[i]) floor[i] = 1;
  // Two clicks either side of an airwall: bridge only the strip between them,
  // so columns and recesses elsewhere keep their shape.
  const dividers: Array<{ a: PixelPoint; b: PixelPoint }> = [];
  if (regions.length > 1) {
    const reach = regions.map((region) => dilate(region, width, height, gap * 3));
    const closed = closeRegion(floor, width, height, gap * 3);
    for (let a = 0; a < regions.length; a++) {
      for (let b = a + 1; b < regions.length; b++) {
        const strip: number[] = [];
        for (let i = 0; i < floor.length; i++) {
          if (!(reach[a]![i] && reach[b]![i] && closed[i])) continue;
          if (!floor[i]) strip.push(i);
          floor[i] = 1;
        }
        const line = stripLine(strip, width);
        if (line) dividers.push(line);
      }
    }
    floor = fillHoles(floor, width, height);
  }
  let area = 0;
  for (let i = 0; i < floor.length; i++) area += floor[i]!;
  if (!area) return { ok: false, reason: 'Click inside the room, not on a wall.', ...empty };

  const raw = traceOutline(floor, width, height);
  const simple = simplifyRing(raw, Math.max(1, gap * 0.6));
  const outline = squareUp(simple, 5, gap * 0.75);

  // Drawn shapes inside: blank areas of the room that the floor fill did not reach.
  const shapes: RasterShape[] = [];
  const seen = new Uint8Array(ink.length);
  const openFloor = new Uint8Array(ink.length);
  for (const click of clicks) {
    const sx = Math.round(click.x);
    const sy = Math.round(click.y);
    if (ink[sy * width + sx]) continue;
    const f = floodFill(dilate(ink, width, height, 1), width, height, sx, sy);
    for (let i = 0; i < openFloor.length; i++) if (f.mask[i]) openFloor[i] = 1;
  }
  const minArea = Math.max(6, gap * gap * 0.5);
  for (let i = 0; i < floor.length; i++) {
    if (!floor[i] || ink[i] || openFloor[i] || seen[i]) continue;
    const pixels: number[] = [];
    const stack = [i];
    seen[i] = 1;
    let leaks = false;
    while (stack.length) {
      const j = stack.pop()!;
      pixels.push(j);
      const x = j % width;
      for (const k of [j - 1, j + 1, j - width, j + width]) {
        if (k < 0 || k >= floor.length) continue;
        if ((k === j - 1 && x === 0) || (k === j + 1 && x === width - 1)) continue;
        if (ink[k] || seen[k]) continue;
        if (!floor[k] || openFloor[k]) {
          leaks = true;
          continue;
        }
        seen[k] = 1;
        stack.push(k);
      }
      if (pixels.length > area * 0.25) {
        leaks = true;
        break;
      }
    }
    if (leaks || pixels.length < minArea) continue;
    shapes.push(shapeOf(pixels, width));
  }
  return {
    ok: outline.length >= 3,
    reason: outline.length >= 3 ? undefined : 'The room edge could not be traced.',
    outline,
    area,
    shapes,
    dividers,
  };
}

/** The long axis of a thin strip of pixels, end to end: an airwall line. */
function stripLine(pixels: number[], width: number): { a: PixelPoint; b: PixelPoint } | null {
  if (pixels.length < 20) return null;
  const shape = shapeOf(pixels, width);
  if (shape.w < shape.h * 4) return null;
  const rad = (shape.angle * Math.PI) / 180;
  const half = shape.w / 2;
  return {
    a: { x: shape.x - Math.cos(rad) * half, y: shape.y - Math.sin(rad) * half },
    b: { x: shape.x + Math.cos(rad) * half, y: shape.y + Math.sin(rad) * half },
  };
}

/** Morphological close: dilate then erode, joining regions across narrow gaps. */
function closeRegion(region: Uint8Array, width: number, height: number, r: number): Uint8Array {
  const grown = dilate(region, width, height, r);
  // Erode = complement of dilated complement.
  const inverse = new Uint8Array(grown.length);
  for (let i = 0; i < grown.length; i++) inverse[i] = grown[i] ? 0 : 1;
  const shrunk = dilate(inverse, width, height, r);
  const out = new Uint8Array(grown.length);
  for (let i = 0; i < grown.length; i++) out[i] = shrunk[i] ? 0 : 1;
  return out;
}
