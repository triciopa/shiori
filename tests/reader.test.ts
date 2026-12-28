import { describe, expect, it } from 'vitest';
import { wordSegments } from '../src/components/ReaderText';
import { applyPrintedRuby } from '../src/nlp/printed';
import type { DisplayWord } from '../src/nlp/tokenize';

const w = (surface: string, start: number, reading: string, opts: Partial<DisplayWord> = {}): DisplayWord => ({
  start,
  end: start + surface.length,
  surface,
  lemma: surface,
  reading,
  pos: '名詞',
  word: true,
  parts: [{ s: surface, b: surface, r: reading, p: '名詞', p1: '一般' }],
  ...opts,
});

// 杉並木の参道 tokenized as 杉 / 並木 / の / 参道
const words = [w('杉', 0, 'すぎ'), w('並木', 1, 'なみき'), w('の', 3, 'の'), w('参道', 4, 'さんどう')];

describe('applyPrintedRuby', () => {
  it('joins the words under one printed furigana', () => {
    const out = applyPrintedRuby(words, [{ start: 0, end: 3, text: 'すぎなみき' }]);
    expect(out.map((x) => x.surface)).toEqual(['杉並木', 'の', '参道']);
    expect(out[0]).toMatchObject({ start: 0, end: 3, lemma: '杉並木', reading: 'すぎなみき', word: true });
    expect(out[0].parts.map((p) => p.s)).toEqual(['杉', '並木']);
  });

  it('leaves words alone when the furigana does not end on a word boundary', () => {
    expect(applyPrintedRuby(words, [{ start: 0, end: 2, text: 'すぎな' }]).map((x) => x.surface)).toEqual(['杉', '並木', 'の', '参道']);
    expect(applyPrintedRuby(words, [{ start: 4, end: 6, text: 'さんどう' }]).map((x) => x.surface)).toEqual(['杉', '並木', 'の', '参道']);
    expect(applyPrintedRuby(words, [])).toBe(words);
  });

  it('does not join across punctuation', () => {
    const ws = [w('駅', 0, 'えき'), w('。', 1, '', { word: false }), w('前', 2, 'まえ')];
    expect(applyPrintedRuby(ws, [{ start: 0, end: 3, text: 'えきまえ' }]).map((x) => x.surface)).toEqual(['駅', '。', '前']);
  });
});

describe('wordSegments', () => {
  it('uses kuromoji readings over the kanji', () => {
    const verb: DisplayWord = {
      ...w('食べました', 0, 'たべました'),
      parts: [
        { s: '食べ', b: '食べる', r: 'たべ', p: '動詞', p1: '自立' },
        { s: 'まし', b: 'ます', r: 'まし', p: '助動詞', p1: '*' },
        { s: 'た', b: 'た', r: 'た', p: '助動詞', p1: '*' },
      ],
    };
    const segs = wordSegments(verb, []);
    expect(segs.filter((s) => s.ruby).map((s) => [s.text, s.ruby])).toEqual([['食', 'た']]);
    expect(segs.map((s) => s.text).join('')).toBe('食べました');
  });

  it('prefers furigana printed on the page', () => {
    const name = w('才蔵', 10, 'さいくら');
    expect(wordSegments(name, [{ start: 10, end: 12, text: 'さいぞう' }])).toEqual([{ text: '才蔵', ruby: 'さいぞう', start: 10, end: 12 }]);
    const cold: DisplayWord = { ...w('冷たく', 20, 'つめたく'), parts: [{ s: '冷たく', b: '冷たい', r: 'つめたく', p: '形容詞', p1: '自立' }] };
    const segs = wordSegments(cold, [{ start: 20, end: 21, text: 'ひや' }]);
    expect(segs[0]).toEqual({ text: '冷', ruby: 'ひや', start: 20, end: 21 });
  });

  it('shows a joined word with its printed reading', () => {
    const [joined] = applyPrintedRuby(words, [{ start: 0, end: 3, text: 'すぎなみき' }]);
    expect(wordSegments(joined, [{ start: 0, end: 3, text: 'すぎなみき' }])).toEqual([{ text: '杉並木', ruby: 'すぎなみき', start: 0, end: 3 }]);
  });
});
