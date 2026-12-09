/**
 * Rotating the plan VIEW, never the plan.
 *
 * A rotated view is how a drafter turns the sheet on the table: the room is
 * drawn the way it was built, and only what the screen shows is turned, so the
 * stage can sit at the foot of the screen whichever wall it is on. Nothing in
 * the document changes, so printing, export and every stored coordinate stay
 * north-up.
 *
 * The canvas keeps its existing mapping (`View`: scale and offset, with plan y
 * up). That mapping produces an upright "frame"; the frame is then turned
 * about the middle of the canvas to make what the screen shows. Everything
 * that reads the pointer converts screen to frame first, and every drawing
 * call already works in frame coordinates, so the rest of the canvas code is
 * untouched.
 *
 * Angles are in degrees, positive turning the picture clockwise on screen — the
 * same sense as canvas `rotate()` and CSS `rotate()`.
 */

export interface Point {
  x: number;
  y: number;
}

/** Wraps an angle into (-180, 180]. */
export function normalizeDegrees(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let a = deg % 360;
  if (a <= -180) a += 360;
  if (a > 180) a -= 360;
  // Keep -0 out of labels and comparisons.
  return Object.is(a, -0) ? 0 : a;
}

/** Rotates a screen-space vector (y down) clockwise on screen by `deg`. */
export function rotateVector(v: Point, deg: number): Point {
  if (!deg) return { x: v.x, y: v.y };
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

/** The point of the upright frame that shows at screen point `s`. */
export function screenToFrame(s: Point, pivot: Point, deg: number): Point {
  if (!deg) return { x: s.x, y: s.y };
  const d = rotateVector({ x: s.x - pivot.x, y: s.y - pivot.y }, -deg);
  return { x: pivot.x + d.x, y: pivot.y + d.y };
}

/** Where a point of the upright frame shows on screen. */
export function frameToScreen(f: Point, pivot: Point, deg: number): Point {
  if (!deg) return { x: f.x, y: f.y };
  const d = rotateVector({ x: f.x - pivot.x, y: f.y - pivot.y }, deg);
  return { x: pivot.x + d.x, y: pivot.y + d.y };
}

/**
 * The part of the upright frame the screen can see, as an axis-aligned box.
 *
 * A turned view shows more of the frame than the canvas rectangle: its
 * corners reach outside it. Grid, culling and guides must cover this box or
 * the corners of the screen come out blank.
 */
export function visibleFrameBox(
  width: number,
  height: number,
  pivot: Point,
  deg: number,
): { x: number; y: number; width: number; height: number } {
  if (!deg) return { x: 0, y: 0, width, height };
  const corners = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: 0, y: height },
    { x: width, y: height },
  ].map((corner) => screenToFrame(corner, pivot, deg));
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

/**
 * Whether text at this on-screen angle reads upside down.
 *
 * Labels follow the plan as it turns, the way a drafter's lettering turns with
 * the sheet, until they would read upside down; then they flip half a turn so
 * they can always be read from the foot of the screen. Exactly 90° keeps its
 * direction, so vertical text reads bottom-to-top, as on a drawing.
 */
export function readsUpsideDown(screenDeg: number): boolean {
  const a = normalizeDegrees(screenDeg);
  return a > 90.01 || a < -89.99;
}

/** The on-screen angle a label should draw at so it never reads upside down. */
export function readableDegrees(screenDeg: number): number {
  const a = normalizeDegrees(screenDeg);
  return readsUpsideDown(a) ? normalizeDegrees(a + 180) : a;
}

/**
 * Rounds to the nearest whole quarter turn. Arrow-key nudges use it so the
 * key moves the selection along the plan axis closest to the screen direction:
 * a free 30° view still nudges along walls, not across them.
 */
export function nearestQuarterTurn(deg: number): number {
  return normalizeDegrees(Math.round(normalizeDegrees(deg) / 90) * 90);
}

/** Snaps a free angle to `step` degrees when the step is positive. */
export function snapDegrees(deg: number, step: number): number {
  if (!(step > 0)) return normalizeDegrees(deg);
  return normalizeDegrees(Math.round(deg / step) * step);
}

/**
 * An arrow key's screen direction as a plan-space nudge.
 *
 * `screen` is the move the key makes in an upright view, in the same terms the
 * caller already uses. In a turned view the key should still move the selection
 * the same way ON SCREEN, so the vector is turned back by the view angle,
 * rounded to a quarter turn so a nudge always runs along a plan axis.
 */
export function nudgeForView(screen: Point, deg: number): Point {
  const quarter = nearestQuarterTurn(deg);
  if (!quarter) return { x: screen.x, y: screen.y };
  const v = rotateVector(screen, -quarter);
  return { x: Math.round(v.x * 1e6) / 1e6, y: Math.round(v.y * 1e6) / 1e6 };
}

/** Compass label for the status chip, e.g. "90°" or "-37.5°". */
export function formatViewAngle(deg: number): string {
  const a = Math.round(normalizeDegrees(deg) * 10) / 10;
  return `${Object.is(a, -0) ? 0 : a}°`;
}

/**
 * Where a two-finger twist settles when the fingers lift: on the nearest
 * quarter turn if it ended within `within` degrees of one, so getting the
 * plan square again needs no precision; otherwise exactly where it was left.
 */
export function settleTwist(deg: number, within = 6): number {
  const quarter = nearestQuarterTurn(deg);
  return Math.abs(normalizeDegrees(deg - quarter)) <= within ? quarter : normalizeDegrees(deg);
}

/**
 * The view for a two-finger touch gesture: the plan point that was under the
 * fingers' midpoint when they landed stays under their midpoint now, while
 * the spread scales and (once `turned`) the twist turns the view.
 *
 * Screen points are canvas-local. `start` is the view and angle when the
 * second finger landed; the result is the new scale/offset and angle.
 */
export function twoFingerView(
  start: { scale: number; offsetX: number; offsetY: number; rotation: number },
  from: { a: Point; b: Point },
  to: { a: Point; b: Point },
  pivot: Point,
  turnBy: number,
  limits = { min: 0.0015, max: 4 },
): { scale: number; offsetX: number; offsetY: number; rotation: number } {
  const span = (p: { a: Point; b: Point }) => Math.max(1, Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y));
  const mid = (p: { a: Point; b: Point }) => ({ x: (p.a.x + p.b.x) / 2, y: (p.a.y + p.b.y) / 2 });
  const scale = Math.min(limits.max, Math.max(limits.min, (start.scale * span(to)) / span(from)));
  const rotation = normalizeDegrees(start.rotation + turnBy);
  // The plan point under the first midpoint (plan y up, as in PlanCanvas).
  const f0 = screenToFrame(mid(from), pivot, start.rotation);
  const planX = (f0.x - start.offsetX) / start.scale;
  const planY = -(f0.y - start.offsetY) / start.scale;
  const f = screenToFrame(mid(to), pivot, rotation);
  return { scale, offsetX: f.x - planX * scale, offsetY: f.y + planY * scale, rotation };
}

/** The bearing from a to b in screen degrees (clockwise positive, y down). */
export function bearingDegrees(a: Point, b: Point): number {
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
}
