import { readFileSync } from 'node:fs';
import { isKanji } from '../../src/lib/kana';

/**
 * Synthetic pages made by the OCR prototype: every glyph with its position on a
 * 3000×4000 photo (slightly rotated and in perspective), furigana included.
 * The tests turn them into Cloud Vision responses with the furigana in different
 * places of Vision's reading order, as real responses vary.
 */
export interface Glyph {
  ch: string;
  kind: 'base' | 'ruby';
  box: [number, number, number, number];
  quad: [number, number][];
}
export interface Fixture {
  vertical: boolean;
  size: [number, number];
  glyphs: Glyph[];
}

export function load(name: 'vertical' | 'horizontal') {
  const fx = JSON.parse(readFileSync(new URL(`./synth-${name}.glyphs.json`, import.meta.url), 'utf8')) as Fixture;
  const gt = readFileSync(new URL(`./synth-${name}.gt.txt`, import.meta.url), 'utf8').trim();
  return { fx, gt };
}

/** Groups glyphs into lines: a base glyph that jumps back to the start of the line opens a new one. */
export function lines(fx: Fixture): Glyph[][] {
  const out: Glyph[][] = [];
  let last = Infinity;
  for (const g of fx.glyphs) {
    const along = fx.vertical ? g.box[1] : g.box[0];
    if (g.kind === 'base') {
      if (!out.length || along < last - 1) out.push([]);
      last = along;
    }
    out[out.length - 1].push(g);
  }
  return out;
}

/** Furigana as the generator placed them: each run of ruby glyphs annotates the kanji just before it. */
export function expectedRubies(fx: Fixture) {
  const out: { start: number; end: number; text: string }[] = [];
  let base = '';
  let run = '';
  const flush = () => {
    if (!run) return;
    let start = base.length;
    while (start > 0 && isKanji(base[start - 1])) start--;
    out.push({ start, end: base.length, text: run });
    run = '';
  };
  for (const g of fx.glyphs) {
    if (g.kind === 'ruby') run += g.ch;
    else {
      flush();
      base += g.ch;
    }
  }
  flush();
  return out;
}

export type VSymbol = Record<string, unknown>;

export function symbol(g: Glyph, confidence: number, brk?: string): VSymbol {
  return {
    text: g.ch,
    confidence,
    boundingBox: { vertices: g.quad.map(([x, y]) => ({ x: Math.round(x), y: Math.round(y) })) },
    ...(brk ? { property: { detectedBreak: { type: brk } } } : {}),
  };
}

export function paragraph(glyphLines: Glyph[][], conf: (g: Glyph) => number): VSymbol {
  const symbols: VSymbol[] = [];
  for (const l of glyphLines) l.forEach((g, i) => symbols.push(symbol(g, conf(g), i === l.length - 1 ? 'LINE_BREAK' : undefined)));
  // Vision groups symbols into words; one symbol per word is enough here.
  return { words: symbols.map((s) => ({ symbols: [s] })) };
}

export type Ordering = 'interleaved' | 'ruby-after-line' | 'ruby-in-own-block';

/** A Vision DOCUMENT_TEXT_DETECTION response for the fixture. */
export function visionResponse(fx: Fixture, ordering: Ordering, conf: (g: Glyph) => number = () => 0.98) {
  const ls = lines(fx);
  let blocks: VSymbol[];
  if (ordering === 'interleaved') {
    blocks = [{ paragraphs: [paragraph(ls, conf)] }];
  } else if (ordering === 'ruby-after-line') {
    const split = ls.flatMap((l) => [l.filter((g) => g.kind === 'base'), l.filter((g) => g.kind === 'ruby')]).filter((l) => l.length);
    blocks = [{ paragraphs: [paragraph(split, conf)] }];
  } else {
    const base = ls.map((l) => l.filter((g) => g.kind === 'base'));
    const ruby = ls.map((l) => l.filter((g) => g.kind === 'ruby')).filter((l) => l.length);
    blocks = [{ paragraphs: [paragraph(base, conf)] }, { paragraphs: ruby.map((l) => paragraph([l], conf)) }];
  }
  return {
    fullTextAnnotation: {
      text: '(unused)',
      pages: [{ width: fx.size[0], height: fx.size[1], blocks }],
    },
  };
}

