import { dist, polylineLength, resample, samplePath, type Pt } from './path';

/**
 * Checks one handwritten stroke against the expected KanjiVG stroke. Everything is on
 * KanjiVG's 109×109 grid. A stroke passes when it is drawn in the right place, in the
 * right direction and with about the right length; finger drawing is imprecise, so the
 * limits are generous.
 */
export interface StrokeCheck {
  ok: boolean;
  /** mean distance between the two strokes, in grid units */
  distance: number;
  reason?: 'short' | 'far' | 'backwards' | 'length' | 'order';
}

export interface MatchOptions {
  /** mean distance allowed, in grid units (the grid is 109 wide) */
  maxDistance?: number;
  /** strokes still to write after this one: a stroke that fits one of them better is out of order */
  later?: string[];
}

const N = 24;

function meanDistance(u: Pt[], refPath: string): number {
  const ref = samplePath(refPath, N);
  let sum = 0;
  for (let i = 0; i < N; i++) sum += dist(u[i], ref[i]);
  return sum / N;
}

/** Evens out finger jitter before measuring length. */
function smooth(pts: Pt[]): Pt[] {
  let cur = pts;
  for (let pass = 0; pass < 2; pass++) {
    cur = cur.map((p, i) => {
      if (i === 0 || i === cur.length - 1) return p;
      return { x: (cur[i - 1].x + p.x + cur[i + 1].x) / 3, y: (cur[i - 1].y + p.y + cur[i + 1].y) / 3 };
    });
  }
  return cur;
}

export function checkStroke(user: Pt[], refPath: string, opts: MatchOptions = {}): StrokeCheck {
  const ref = samplePath(refPath, N);
  const refLen = polylineLength(ref);
  const short = refLen < 14; // dots and ticks
  // short strokes get a tighter limit, so a long stroke cannot pass for a dot nearby
  const maxDistance = Math.min(opts.maxDistance ?? 18, 8 + refLen * 0.5);
  const userLen = polylineLength(user);
  // a dot can be a tap; anything else must be drawn
  if (user.length < 2 || userLen < Math.min(4, refLen * 0.5)) {
    if (!short || !user.length) return { ok: false, distance: Infinity, reason: 'short' };
  }
  const u = resample(user, N);
  let sum = 0;
  let sumReversed = 0;
  for (let i = 0; i < N; i++) {
    sum += dist(u[i], ref[i]);
    sumReversed += dist(u[N - 1 - i], ref[i]);
  }
  const distance = sum / N;
  const reversed = sumReversed / N;
  if (distance > maxDistance) {
    if (reversed <= maxDistance && reversed < distance && !short) return { ok: false, distance, reason: 'backwards' };
    return { ok: false, distance, reason: 'far' };
  }
  const drawn = polylineLength(smooth(u));
  const ratio = drawn / Math.max(refLen, 1);
  if (short ? drawn > Math.max(refLen * 3, 16) : ratio < 0.4 || ratio > 2.6) return { ok: false, distance, reason: 'length' };
  // parallel strokes sit close together (the three bars of 言): skipping ahead is caught here
  for (const other of opts.later ?? []) {
    if (meanDistance(u, other) < distance * 0.7) return { ok: false, distance, reason: 'order' };
  }
  return { ok: true, distance };
}

/** Grade suggested by how a kanji was written from memory: mistakes per stroke. */
export function suggestedGrade(mistakes: number, hints: number, strokes: number): 1 | 2 | 3 | 4 {
  if (hints > 0 && hints >= Math.ceil(strokes / 3)) return 1;
  const bad = mistakes + 2 * hints;
  if (bad === 0) return 3;
  if (bad <= Math.max(1, Math.round(strokes / 6))) return 2;
  return 1;
}
