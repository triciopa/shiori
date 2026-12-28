import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS build script
import { fnv1a as buildHash } from '../scripts/hash.mjs';
import { fnv1a } from '../src/dict/hash';
import { DICT_META, getEntry, lookup, lookupAt, lookupKanji, setDictFetcher } from '../src/dict/lookup';
import type { DisplayWord } from '../src/nlp/tokenize';

const root = new URL('../public', import.meta.url);

beforeAll(() => {
  if (!existsSync(new URL(`../public/dict/${DICT_META.version}`, import.meta.url))) {
    throw new Error('run `npm run data` first: the dictionary shards are generated at build time');
  }
  setDictFetcher(async (url) => JSON.parse(readFileSync(new URL(`.${url}`, root + '/'), 'utf8')));
});

const word = (surface: string, start: number, lemma = surface, reading = ''): DisplayWord => ({
  start,
  end: start + surface.length,
  surface,
  lemma,
  reading,
  pos: '名詞',
  word: true,
  parts: [{ s: surface, b: lemma, r: reading, p: '名詞', p1: '一般' }],
});

describe('dictionary build', () => {
  it('uses the same hash in the build script and in the app', () => {
    for (const s of ['食べる', 'たべる', 'そば（蕎麦）', 'a', '', '𠮟る']) expect(fnv1a(s)).toBe(buildHash(s));
  });

  it('has the expected size', () => {
    expect(DICT_META.counts.entries).toBeGreaterThan(90_000);
    expect(DICT_META.counts.kanji).toBeGreaterThan(13_000);
  });
});

describe('lookup', () => {
  it('finds a word by spelling and by reading', async () => {
    const [byKanji] = await lookup('食べる');
    expect(byKanji.display).toBe('食べる');
    expect(byKanji.readings).toContain('たべる');
    expect(byKanji.senses[0].text).toMatch(/eat/);
    const byKana = await lookup('たべる');
    expect(byKana.map((e) => e.hw)).toContain('食べる');
  });

  it('finds katakana words written in hiragana', async () => {
    const r = await lookup('ばす');
    expect(r.some((e) => e.display === 'バス')).toBe(true);
  });

  it('resolves spellings kept in parentheses', async () => {
    const [soba] = await lookup('蕎麦');
    expect(soba.display).toBe('そば');
    expect(soba.alt).toBe('蕎麦');
    expect(soba.senses[0].text).toMatch(/buckwheat|soba/);
  });

  it('ranks exact spellings first', async () => {
    const r = await lookup('そば');
    expect(r[0].display).toBe('そば');
    expect(r[0].alt).toBeUndefined();
  });

  it('returns nothing for unknown keys', async () => {
    expect(await lookup('ゑゑゑゑ')).toEqual([]);
    expect(await getEntry('no-such-headword')).toBeNull();
  });
});

describe('lookupAt', () => {
  it('prefers the longest compound that starts at the tapped word', async () => {
    const words = [word('杉', 0, '杉', 'すぎ'), word('並木', 1, '並木', 'なみき'), word('の', 3)];
    const c = await lookupAt(words, 0);
    expect(c[0].key).toBe('杉並木');
    expect(c[0].span).toBe(2);
    expect(c.map((x) => x.key)).toContain('杉');
  });

  it('looks up the dictionary form of an inflected word', async () => {
    const w: DisplayWord = {
      start: 0,
      end: 5,
      surface: '乗りました',
      lemma: '乗る',
      reading: 'のりました',
      pos: '動詞',
      word: true,
      parts: [
        { s: '乗り', b: '乗る', r: 'のり', p: '動詞', p1: '自立' },
        { s: 'まし', b: 'ます', r: 'まし', p: '助動詞', p1: '*' },
        { s: 'た', b: 'た', r: 'た', p: '助動詞', p1: '*' },
      ],
    };
    const c = await lookupAt([w], 0);
    expect(c[0].key).toBe('乗る');
    expect(c[0].entries[0].senses[0].text).toMatch(/get on|ride/);
  });

  it('does not join across punctuation', async () => {
    const words = [word('駅', 0, '駅', 'えき'), { ...word('。', 1), word: false }, word('前', 2)];
    const c = await lookupAt(words, 0);
    expect(c.every((x) => x.span === 1)).toBe(true);
  });
});

describe('lookupKanji', () => {
  it('returns readings and meanings in three languages', async () => {
    const k = await lookupKanji('栞');
    expect(k).not.toBeNull();
    expect(k!.strokes).toBe(10);
    expect(k!.kun).toContain('しおり');
    expect(k!.meanings.en).toContain('bookmark');
    expect(k!.meanings.es.length).toBeGreaterThan(0);
  });

  it('knows common kanji', async () => {
    const k = await lookupKanji('食');
    expect(k!.grade).toBe(2);
    expect(k!.on).toContain('ショク');
  });
});
