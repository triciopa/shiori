/** Minimal SVG path reader for KanjiVG strokes: turns a path into points along it. */

export interface Pt {
  x: number;
  y: number;
}

const TOKEN = /([MmLlHhVvCcSsQqTtZz])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;

function tokens(d: string): (string | number)[] {
  const out: (string | number)[] = [];
  for (const m of d.matchAll(TOKEN)) out.push(m[1] ?? Number(m[2]));
  return out;
}

const cubic = (p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt => {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
};

/** The path as a polyline (curves split into short segments). */
export function pathPoints(d: string, segments = 12): Pt[] {
  const tk = tokens(d);
  const pts: Pt[] = [];
  let i = 0;
  let cmd = '';
  let cur: Pt = { x: 0, y: 0 };
  let start: Pt = { x: 0, y: 0 };
  let lastCtrl: Pt | null = null;
  let lastQuad: Pt | null = null;
  const num = () => tk[i++] as number;
  const curve = (c1: Pt, c2: Pt, end: Pt) => {
    for (let k = 1; k <= segments; k++) pts.push(cubic(cur, c1, c2, end, k / segments));
    lastCtrl = c2;
    cur = end;
  };
  while (i < tk.length) {
    if (typeof tk[i] === 'string') cmd = tk[i++] as string;
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? cur.x : 0;
    const oy = rel ? cur.y : 0;
    switch (cmd.toLowerCase()) {
      case 'm': {
        cur = { x: ox + num(), y: oy + num() };
        start = cur;
        pts.push(cur);
        cmd = rel ? 'l' : 'L'; // further pairs are lines
        lastCtrl = lastQuad = null;
        break;
      }
      case 'l':
        cur = { x: ox + num(), y: oy + num() };
        pts.push(cur);
        lastCtrl = lastQuad = null;
        break;
      case 'h':
        cur = { x: ox + num(), y: cur.y };
        pts.push(cur);
        lastCtrl = lastQuad = null;
        break;
      case 'v':
        cur = { x: cur.x, y: oy + num() };
        pts.push(cur);
        lastCtrl = lastQuad = null;
        break;
      case 'c': {
        const c1 = { x: ox + num(), y: oy + num() };
        const c2 = { x: ox + num(), y: oy + num() };
        const end = { x: ox + num(), y: oy + num() };
        curve(c1, c2, end);
        lastQuad = null;
        break;
      }
      case 's': {
        const prev = lastCtrl as Pt | null;
        const c1 = prev ? { x: 2 * cur.x - prev.x, y: 2 * cur.y - prev.y } : cur;
        const c2 = { x: ox + num(), y: oy + num() };
        const end = { x: ox + num(), y: oy + num() };
        curve(c1, c2, end);
        lastQuad = null;
        break;
      }
      case 'q':
      case 't': {
        const prevQ = lastQuad as Pt | null;
        const q =
          cmd.toLowerCase() === 'q'
            ? { x: ox + num(), y: oy + num() }
            : prevQ
              ? { x: 2 * cur.x - prevQ.x, y: 2 * cur.y - prevQ.y }
              : cur;
        const end = { x: ox + num(), y: oy + num() };
        const c1 = { x: cur.x + (2 / 3) * (q.x - cur.x), y: cur.y + (2 / 3) * (q.y - cur.y) };
        const c2 = { x: end.x + (2 / 3) * (q.x - end.x), y: end.y + (2 / 3) * (q.y - end.y) };
        curve(c1, c2, end);
        lastQuad = q;
        lastCtrl = null;
        break;
      }
      case 'z':
        cur = start;
        pts.push(cur);
        lastCtrl = lastQuad = null;
        break;
      default:
        i++; // unknown token: skip it
    }
  }
  return pts;
}

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function polylineLength(pts: Pt[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
  return len;
}

/** `n` points spread evenly along the polyline. */
export function resample(pts: Pt[], n: number): Pt[] {
  if (!pts.length) return [];
  if (pts.length === 1 || n < 2) return Array.from({ length: Math.max(n, 1) }, () => ({ ...pts[0] }));
  const total = polylineLength(pts);
  if (total === 0) return Array.from({ length: n }, () => ({ ...pts[0] }));
  const step = total / (n - 1);
  const out: Pt[] = [{ ...pts[0] }];
  let acc = 0;
  let j = 1;
  let prev = pts[0];
  while (out.length < n - 1 && j < pts.length) {
    const seg = dist(prev, pts[j]);
    if (acc + seg >= step) {
      const t = (step - acc) / seg;
      const p = { x: prev.x + t * (pts[j].x - prev.x), y: prev.y + t * (pts[j].y - prev.y) };
      out.push(p);
      prev = p;
      acc = 0;
    } else {
      acc += seg;
      prev = pts[j];
      j++;
    }
  }
  while (out.length < n) out.push({ ...pts[pts.length - 1] });
  return out;
}

/** Points along a KanjiVG stroke, evenly spaced. */
export function samplePath(d: string, n = 24): Pt[] {
  return resample(pathPoints(d), n);
}
