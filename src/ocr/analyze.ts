import type { CompactPage } from '../shared/vision';
import { isJapanese, isKana, isKanji, isLatin } from '../lib/kana';

/** Furigana printed on the page, attached to the base text range it annotates. */
export interface Ruby {
  start: number;
  end: number;
  text: string;
}

export interface OcrAnalysis {
  orientation: 'v' | 'h';
  /** Base text, without furigana, in reading order. */
  text: string;
  rubies: Ruby[];
  /** Offsets in text of characters read with low confidence. */
  lowConf: number[];
  stats: { symbols: number; ruby: number; baseSize: number };
}

export interface AnalyzeOptions {
  orientation?: 'v' | 'h';
  /** Confidence (0-100) under which a character is flagged for review. */
  lowConfidence?: number;
  /** A kana smaller than this fraction of the base size can be furigana. */
  rubyRatio?: number;
}

interface Sym {
  t: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  s: number;
  conf: number;
  brk: number;
  para: number;
  line: number;
  big: boolean;
  ruby: boolean;
  out: number;
}

const SENTENCE_END = /[。！？!?」』）)．]$/;

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const a = [...xs].sort((p, q) => p - q);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function detectOrientation(syms: Sym[]): 'v' | 'h' {
  const lines = new Map<number, Sym[]>();
  for (const s of syms) {
    if (!isJapanese(s.t) && !isLatin(s.t)) continue;
    let l = lines.get(s.line);
    if (!l) lines.set(s.line, (l = []));
    l.push(s);
  }
  let v = 0;
  let h = 0;
  for (const l of lines.values()) {
    if (l.length < 3) continue;
    const dx = Math.abs(l[l.length - 1].cx - l[0].cx);
    const dy = Math.abs(l[l.length - 1].cy - l[0].cy);
    if (dy > dx) v += l.length;
    else h += l.length;
  }
  return v > h ? 'v' : 'h';
}

/**
 * Turns Cloud Vision's symbols into the page's base text: detects the orientation,
 * separates furigana by size and position (small kana beside the base line, with no
 * full-size character in their own lane), joins the rest in Vision's order and
 * attaches each furigana run to the kanji it sits next to.
 */
export function analyzeVision(page: CompactPage, opts: AnalyzeOptions = {}): OcrAnalysis {
  const lowThreshold = opts.lowConfidence ?? 70;
  const rubyRatio = opts.rubyRatio ?? 0.62;
  const syms: Sym[] = [];
  let line = 0;
  page.paragraphs.forEach((p, pi) => {
    for (const [t, x0, y0, x1, y1, conf, brk] of p) {
      syms.push({
        t,
        x0,
        y0,
        x1,
        y1,
        cx: (x0 + x1) / 2,
        cy: (y0 + y1) / 2,
        s: Math.max(x1 - x0, y1 - y0),
        conf,
        brk,
        para: pi,
        line,
        big: false,
        ruby: false,
        out: -1,
      });
      if (brk === 3 || brk === 5) line++;
    }
    line++;
  });
  const orientationGuess = opts.orientation ?? 'h';
  if (!syms.length) {
    return { orientation: orientationGuess, text: '', rubies: [], lowConf: [], stats: { symbols: 0, ruby: 0, baseSize: 0 } };
  }

  const kanjiSizes = syms.filter((s) => isKanji(s.t)).map((s) => s.s);
  const pool = kanjiSizes.length >= 5 ? kanjiSizes : syms.filter((s) => isJapanese(s.t) || isLatin(s.t)).map((s) => s.s);
  const S = median(pool.length ? pool : syms.map((s) => s.s)) || 1;
  const orientation = opts.orientation ?? detectOrientation(syms);
  const vertical = orientation === 'v';

  // Position along the line and across it; across grows towards the furigana side
  // (right of a vertical line, above a horizontal one).
  const along = (s: Sym) => (vertical ? s.cy : s.cx);
  const across = (s: Sym) => (vertical ? s.cx : -s.cy);

  for (const s of syms) s.big = (isKanji(s.t) || isKana(s.t)) && s.s >= 0.78 * S;
  const bigs = syms.filter((s) => s.big);

  let rubyCount = 0;
  for (const s of syms) {
    if (!isKana(s.t) || s.s >= rubyRatio * S) continue;
    const a = along(s);
    const c = across(s);
    let besideBase = false;
    let inBaseLane = false;
    for (const b of bigs) {
      const da = Math.abs(along(b) - a);
      const dc = c - across(b);
      if (Math.abs(dc) <= 0.3 * S && da <= 1.3 * S) {
        inBaseLane = true;
        break;
      }
      if (da <= 0.9 * S && dc >= 0.4 * S && dc <= 1.5 * S) besideBase = true;
    }
    if (besideBase && !inBaseLane) {
      s.ruby = true;
      rubyCount++;
    }
  }

  // Base text
  let text = '';
  const lowConf: number[] = [];
  const base = syms.filter((s) => !s.ruby);
  for (let i = 0; i < base.length; i++) {
    const s = base[i];
    const next = base[i + 1];
    s.out = text.length;
    text += s.t;
    if (s.conf < lowThreshold) for (let k = 0; k < s.t.length; k++) lowConf.push(s.out + k);
    if (!next) break;
    const latinJoin = isLatin(s.t[s.t.length - 1]) && isLatin(next.t[0]);
    if (next.para !== s.para) {
      if (SENTENCE_END.test(text)) text += '\n';
      else if (latinJoin) text += ' ';
    } else if (s.brk !== 0 && s.brk !== 4 && latinJoin) {
      text += ' ';
    }
  }

  // Attach furigana runs to the kanji next to them
  const rubies: Ruby[] = [];
  const runs: Sym[][] = [];
  for (const r of syms) {
    if (!r.ruby) continue;
    const run = runs[runs.length - 1];
    const prev = run?.[run.length - 1];
    if (
      prev &&
      Math.abs(along(r) - along(prev)) <= Math.max(prev.s, r.s) * 1.9 &&
      Math.abs(across(r) - across(prev)) <= 0.5 * S
    ) {
      run.push(r);
    } else {
      runs.push([r]);
    }
  }
  const used = new Set<number>();
  for (const run of runs) {
    const ordered = [...run].sort((p, q) => along(p) - along(q));
    const a0 = Math.min(...run.map((r) => (vertical ? r.y0 : r.x0)));
    const a1 = Math.max(...run.map((r) => (vertical ? r.y1 : r.x1)));
    const c = run.reduce((acc, r) => acc + across(r), 0) / run.length;
    const outs = base
      .filter((b) => {
        if (!isKanji(b.t) || b.out < 0) return false;
        const dc = c - across(b);
        const ab = along(b);
        return dc >= 0.3 * S && dc <= 1.6 * S && ab >= a0 - 0.4 * S && ab <= a1 + 0.4 * S;
      })
      .map((b) => b.out)
      .sort((p, q) => p - q);
    if (!outs.length) continue;
    // keep the longest run of consecutive characters
    let best: number[] = [];
    let cur: number[] = [];
    for (const o of outs) {
      if (cur.length && o !== cur[cur.length - 1] + 1) cur = [];
      cur.push(o);
      if (cur.length > best.length) best = [...cur];
    }
    const start = best[0];
    const end = best[best.length - 1] + 1;
    if (best.some((o) => used.has(o))) continue;
    best.forEach((o) => used.add(o));
    rubies.push({ start, end, text: ordered.map((r) => r.t).join('') });
  }
  rubies.sort((p, q) => p.start - q.start);

  return { orientation, text, rubies, lowConf, stats: { symbols: syms.length, ruby: rubyCount, baseSize: Math.round(S) } };
}
