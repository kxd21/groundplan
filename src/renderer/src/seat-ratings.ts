/**
 * Seat ratings: how good the view of the screens is from each chair.
 *
 * Plain rules of thumb from AV practice, no three.js here (seat-view.ts does
 * the ray casting and colours the chairs):
 *  - Distance: the farthest guest should sit within about 6 picture heights;
 *    up to 8 is fair (fine for video, hard for small text); beyond is poor.
 *    Closer than 1.5 picture heights is fair (too close to take it in).
 *  - Angle off the screen's axis: up to 45° is good, up to 60° fair, beyond poor.
 *  - Looking up more than 30° to the middle of the picture is fair (neck strain).
 *  - Blocked: something in the way of the middle of the picture is poor; of a
 *    corner only, fair.
 * A seat takes the rating of its best screen. With no screens, the stage is
 * rated instead, on blocking alone.
 */

export type SeatGrade = 0 | 1 | 2;
export const GRADE_NAMES = ['Good', 'Fair', 'Poor'] as const;

export interface Sight {
  /** What is being looked at ("Screen", "Stage"). */
  target: string;
  /** Eye to the middle of the picture, metres. */
  distance: number;
  /** Picture height, metres; 0 for the stage (no distance rule). */
  picture: number;
  /** Degrees off the screen's axis, 0 straight on. */
  offAxis: number;
  /** Degrees the eye looks up to the middle of the picture. */
  up: number;
  blocked: 'clear' | 'partly' | 'blocked';
  /** What is in the way, when anything is. */
  blocker?: string;
}

export interface SeatRating {
  grade: SeatGrade;
  /** Short reasons, worst first; empty for a good seat. */
  reasons: string[];
  /** Higher is worse; ranks seats inside a grade. */
  score: number;
}

const round = (n: number) => Math.round(n);

/** Rates one line of sight. */
export function rateSight(s: Sight): SeatRating {
  const found: Array<{ grade: SeatGrade; text: string }> = [];
  let score = 0;
  if (s.picture > 0) {
    const heights = s.distance / s.picture;
    if (heights > 8) found.push({ grade: 2, text: `${heights.toFixed(1)} picture heights from the screen` });
    else if (heights > 6) found.push({ grade: 1, text: `${heights.toFixed(1)} picture heights from the screen` });
    else if (heights < 1.5) found.push({ grade: 1, text: 'Very close to the screen' });
    score = Math.max(score, heights / 8);
    if (s.offAxis > 60) found.push({ grade: 2, text: `${round(s.offAxis)}° off to the side of the screen` });
    else if (s.offAxis > 45) found.push({ grade: 1, text: `${round(s.offAxis)}° off to the side of the screen` });
    score = Math.max(score, s.offAxis / 60);
    if (s.up > 30) found.push({ grade: 1, text: `looks up ${round(s.up)}° to the screen` });
  }
  const what = s.target.toLowerCase();
  if (s.blocked === 'blocked') found.push({ grade: 2, text: `${s.blocker ?? 'Something'} blocks the ${what}` });
  else if (s.blocked === 'partly') found.push({ grade: 1, text: `${s.blocker ?? 'Something'} blocks part of the ${what}` });
  found.sort((a, b) => b.grade - a.grade);
  const grade = (found[0]?.grade ?? 0) as SeatGrade;
  return { grade, reasons: found.map((f) => f.text), score: grade * 10 + score + (s.blocked === 'blocked' ? 2 : 0) };
}

/** A seat's rating: its best line of sight. Null when there is nothing to look at. */
export function rateSeat(sights: Sight[]): SeatRating | null {
  let best: SeatRating | null = null;
  for (const s of sights) {
    const r = rateSight(s);
    if (!best || r.score < best.score) best = r;
  }
  return best;
}

/** One line for the bar: "Good view", "Fair view: 52° off to the side of the screen". */
export function ratingLine(r: SeatRating | null): string {
  if (!r) return '';
  return r.grade === 0 ? 'Good view' : `${GRADE_NAMES[r.grade]} view: ${r.reasons[0] ?? ''}`;
}
