import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { alignFurigana } from '../src/lib/kana';
import { buildTokenizer, tokenizeToWords, type DisplayWord, type Tokenizer } from '../src/nlp/tokenize';

let tokenizer: Tokenizer;

beforeAll(async () => {
  const dir = new URL('../node_modules/@patdx/kuromoji/dict/', import.meta.url);
  tokenizer = await buildTokenizer({
    async loadArrayBuffer(url: string) {
      const name = url.split('/').pop()!;
      const buf = gunzipSync(readFileSync(new URL(name, dir)));
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    },
  });
});

const surfaces = (ws: DisplayWord[]) => ws.map((w) => w.surface);

describe('tokenizeToWords', () => {
  it('keeps auxiliaries with their verb and gives dictionary forms', () => {
    const ws = tokenizeToWords(tokenizer, '長野駅からバスに乗りました。');
    expect(surfaces(ws)).toContain('乗りました');
    const verb = ws.find((w) => w.surface === '乗りました')!;
    expect(verb.lemma).toBe('乗る');
    expect(verb.reading).toBe('のりました');
    expect(verb.parts.map((p) => p.b)).toEqual(['乗る', 'ます', 'た']);
    expect(ws.find((w) => w.surface === '。')!.word).toBe(false);
  });

  it('joins て-forms and adjectives with their endings', () => {
    const ws = tokenizeToWords(tokenizer, '蕎麦を食べて、宿に戻りました。空気が冷たくなりました。');
    expect(surfaces(ws)).toEqual(expect.arrayContaining(['食べて', '戻りました', '冷たく']));
    expect(ws.find((w) => w.surface === '食べて')!.lemma).toBe('食べる');
  });

  it('keeps offsets aligned with the text, across lines', () => {
    const text = '朝早く起きた。\n\n静かな町で、本を読む。';
    const ws = tokenizeToWords(tokenizer, text);
    for (const w of ws) expect(text.slice(w.start, w.end)).toBe(w.surface);
    for (let i = 1; i < ws.length; i++) expect(ws[i].start).toBeGreaterThanOrEqual(ws[i - 1].end);
    expect(surfaces(ws)).toContain('静かな');
  });

  it('gives readings that align with the kanji', () => {
    const ws = tokenizeToWords(tokenizer, '日曜日の朝、友達と一緒に神社へ行きました。');
    const byS = new Map(ws.map((w) => [w.surface, w]));
    expect(byS.get('友達')!.reading).toBe('ともだち');
    const go = ws.find((w) => w.lemma === '行く')!;
    expect(alignFurigana(go.surface, go.reading)).toEqual([{ text: '行', ruby: 'い' }, { text: 'きました' }]);
  });

  it('handles empty text, Latin and symbols', () => {
    expect(tokenizeToWords(tokenizer, '')).toEqual([]);
    const text = 'JRで東京へ。100円！';
    const ws = tokenizeToWords(tokenizer, text);
    for (const w of ws) expect(text.slice(w.start, w.end)).toBe(w.surface);
    expect(ws.filter((w) => w.word).length).toBeGreaterThan(3);
  });

  it('tokenizes a full page quickly', () => {
    const page = readFileSync(new URL('./fixtures/synth-vertical.gt.txt', import.meta.url), 'utf8').trim();
    const t0 = performance.now();
    const ws = tokenizeToWords(tokenizer, page);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(ws.map((w) => w.surface).join('')).toBe(page);
  });
});
