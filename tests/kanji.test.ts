import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { DICT_META, lookupKanji, setDictFetcher } from '../src/dict/lookup';
import {
  allElements,
  formName,
  getKanjiExtras,
  getKanjiList,
  getStrokes,
  kanjiClass,
  kanjiOf,
  meaningsIn,
  radicalByNumber,
  radicalNode,
  splitKun,
  type KanjiNode,
} from '../src/kanji/data';
import { checkStroke, suggestedGrade } from '../src/kanji/match';
import { pathPoints, polylineLength, resample, samplePath, type Pt } from '../src/kanji/path';

const kvg = JSON.parse(gunzipSync(readFileSync(new URL('../data/kanjivg.json.gz', import.meta.url))).toString('utf8')).data as Record<
  string,
  { s: string[]; n: [number, number][]; t?: KanjiNode[] }
>;

const root = new URL('../public', import.meta.url);
beforeAll(() => {
  if (!existsSync(new URL(`../public/dict/${DICT_META.version}`, import.meta.url))) throw new Error('run `npm run data` first');
  setDictFetcher(async (url) => JSON.parse(readFileSync(new URL(`.${url}`, root + '/'), 'utf8')));
});

/** A finger-drawn copy of a stroke: points along it, shifted and jittered. */
function drawn(d: string, { dx = 0, dy = 0, jitter = 0, seed = 1, reverse = false, n = 30 } = {}): Pt[] {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const pts = samplePath(d, n).map((p) => ({ x: p.x + dx + rnd() * jitter, y: p.y + dy + rnd() * jitter }));
  return reverse ? pts.reverse() : pts;
}

describe('SVG paths', () => {
  it('reads every KanjiVG stroke into points inside the grid', () => {
    let count = 0;
    for (const [ch, v] of Object.entries(kvg)) {
      for (const d of v.s) {
        const pts = pathPoints(d);
        expect(pts.length, ch).toBeGreaterThan(1);
        for (const p of pts) {
          expect(Number.isFinite(p.x) && Number.isFinite(p.y), ch).toBe(true);
          expect(p.x).toBeGreaterThan(-15);
          expect(p.x).toBeLessThan(124);
        }
        count++;
      }
    }
    expect(count).toBeGreaterThan(60_000);
  });

  it('handles relative, smooth and absolute curves', () => {
    const pts = pathPoints('M10,10c0,10,10,10,10,0s10,-10,10,0L40,10');
    expect(pts[0]).toEqual({ x: 10, y: 10 });
    expect(pts.at(-1)).toEqual({ x: 40, y: 10 });
    const mid = pts[12]; // end of the first curve
    expect(mid.x).toBeCloseTo(20);
    expect(mid.y).toBeCloseTo(10);
  });

  it('resamples evenly', () => {
    const r = resample(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      11,
    );
    expect(r).toHaveLength(11);
    r.forEach((p, i) => expect(p.x).toBeCloseTo(i));
    expect(polylineLength(samplePath('M0,0L30,40', 5))).toBeCloseTo(50);
  });
});

describe('checkStroke', () => {
  const go = kvg['語'];

  it('accepts careful and sloppy copies of every stroke', () => {
    go.s.forEach((d, i) => {
      expect(checkStroke(drawn(d), d).ok, `stroke ${i + 1}`).toBe(true);
      expect(checkStroke(drawn(d, { dx: 6, dy: -5, jitter: 2.5, seed: i + 3 }), d).ok, `sloppy ${i + 1}`).toBe(true);
    });
  });

  it('rejects strokes in the wrong place or direction', () => {
    const horizontal = go.s[1]; // long horizontal line
    expect(checkStroke(drawn(horizontal, { dy: 40 }), horizontal)).toMatchObject({ ok: false, reason: 'far' });
    expect(checkStroke(drawn(horizontal, { reverse: true }), horizontal)).toMatchObject({ ok: false, reason: 'backwards' });
    // the right-hand vertical of 口 instead of the long horizontal
    expect(checkStroke(drawn(go.s[11]), horizontal).ok).toBe(false);
    // the long horizontal instead of the short first stroke just above it
    expect(checkStroke(drawn(horizontal), go.s[0]).ok).toBe(false);
    // every stroke of 語 drawn in place of the stroke before it is refused
    for (let i = 1; i < go.s.length; i++) {
      const res = checkStroke(drawn(go.s[i]), go.s[i - 1], { later: go.s.slice(i) });
      expect(res.ok, `stroke ${i + 1} for ${i}`).toBe(false);
    }
    // and the right stroke is still accepted when later strokes are given
    go.s.forEach((d, i) => expect(checkStroke(drawn(d, { jitter: 1.5, seed: i + 11 }), d, { later: go.s.slice(i + 1) }).ok, `in order ${i + 1}`).toBe(true));
  });

  it('rejects a tap for a long stroke but accepts it for a dot', () => {
    const dot = go.s[0]; // the first, short stroke of 言
    const p = samplePath(dot, 2)[0];
    expect(checkStroke([p, { x: p.x + 1, y: p.y + 1 }], go.s[1]).ok).toBe(false);
    expect(checkStroke([p, { x: p.x + 4, y: p.y + 3 }], dot).ok).toBe(true);
  });

  it('accepts a whole kanji written stroke by stroke in order', () => {
    for (const ch of ['水', '書', '国', '鬱', 'あ', '言', '三', '川', '量']) {
      const s = kvg[ch].s;
      s.forEach((d, i) => expect(checkStroke(drawn(d, { jitter: 2, seed: i + 7 }), d, { later: s.slice(i + 1) }).ok, `${ch} ${i + 1}`).toBe(true));
    }
  });

  it('accepts careful copies of every stroke of the 2,136 jōyō kanji', async () => {
    const list = (await getKanjiList()).filter((k) => k.grade && k.grade <= 8);
    let checked = 0;
    for (const k of list) {
      const s = kvg[k.ch]?.s;
      if (!s) continue;
      s.forEach((d, i) => {
        const res = checkStroke(drawn(d, { jitter: 1, seed: i + 1 }), d, { later: s.slice(i + 1) });
        expect(res.ok, `${k.ch} stroke ${i + 1}: ${res.reason}`).toBe(true);
      });
      checked++;
    }
    expect(checked).toBeGreaterThan(2100);
  });

  it('suggests a grade from mistakes and hints', () => {
    expect(suggestedGrade(0, 0, 14)).toBe(3);
    expect(suggestedGrade(2, 0, 14)).toBe(2);
    expect(suggestedGrade(6, 0, 14)).toBe(1);
    expect(suggestedGrade(0, 5, 14)).toBe(1);
  });
});

describe('kanji data', () => {
  it('has JLPT levels, school grades, radicals and forms', async () => {
    const go = (await lookupKanji('語'))!;
    expect(go.jlpt).toBe(5);
    expect(go.grade).toBe(2);
    expect(go.radical).toBe(149);
    expect(meaningsIn(go, 'es')).toContain('palabra');
    expect(kanjiClass(go.grade)).toBe('kyoiku');
    const kuni = (await lookupKanji('国'))!;
    expect(kuni.oldForms).toEqual(['國']);
    const old = (await lookupKanji('國'))!;
    expect(old.newForms).toEqual(['国']);
    expect(kanjiClass(old.grade)).toBe('jinmeiyo');
    expect(radicalByNumber(85)).toEqual({ ch: '水', name: 'みず', meaning: 'water' });
  });

  it('has strokes and components', async () => {
    const s = (await getStrokes('語'))!;
    expect(s.strokes).toHaveLength(14);
    expect(s.numbers).toHaveLength(14);
    expect(s.tree.map((n) => n.e)).toEqual(['言', '吾']);
    expect(radicalNode(s.tree)?.e).toBe('言');
    expect(allElements(s.tree)).toEqual(['言', '吾', '口', '五', '二']);
    const umi = (await getStrokes('海'))!;
    const water = radicalNode(umi.tree)!;
    expect(water).toMatchObject({ e: '氵', o: '水', p: 'left' });
    expect(formName(water.e, water.o)).toMatchObject({ name: 'さんずい', kangxi: 85 });
    expect(umi.tree.find((n) => n.ph)?.e).toBe('毎');
    expect(await getStrokes('ゑゑ')).toBeNull();
  });

  it('names the two sides of 阝', () => {
    expect(formName('⻖', '阜')?.name).toBe('こざとへん');
    expect(formName('⻏', '邑')?.name).toBe('おおざと');
    expect(formName('阝', '阜')?.name).toBe('こざとへん');
  });

  it('lists common words with the kanji and kanji that contain it', async () => {
    const x = await getKanjiExtras('語');
    expect(x.words.map((w) => w.word)).toEqual(expect.arrayContaining(['日本語', '言語', '物語']));
    expect(x.words[0]).toMatchObject({ reading: expect.any(String), gloss: expect.any(String) });
    const say = await getKanjiExtras('言');
    expect(say.containing.slice(0, 5)).toContain('話');
    expect(say.containing).toEqual(expect.arrayContaining(['語', '読']));
  });

  it('loads the searchable list of about 3,000 kanji', async () => {
    const list = await getKanjiList();
    expect(list.length).toBeGreaterThan(2900);
    expect(list[0].ch).toBe('日');
    const n5 = list.filter((k) => k.jlpt === 5);
    expect(n5.length).toBe(79);
  });

  it('splits kun readings and finds the kanji of a word', () => {
    expect(splitKun('た.べる')).toEqual({ stem: 'た', okurigana: 'べる', prefix: false, suffix: false });
    expect(splitKun('-が.ち')).toMatchObject({ stem: 'が', okurigana: 'ち', suffix: true });
    expect(kanjiOf('食べ物を食べる')).toEqual(['食', '物']);
  });
});

describe('search', () => {
  it('finds kanji by character, reading and meaning', async () => {
    const { searchKanji } = await import('../src/kanji/search');
    const list = await getKanjiList();
    expect(searchKanji(list, '語学', 'es').map((k) => k.ch)).toEqual(['語', '学']);
    expect(searchKanji(list, 'ご', 'es').slice(0, 40).map((k) => k.ch)).toContain('語');
    expect(searchKanji(list, 'かたる', 'es').map((k) => k.ch)).toContain('語');
    expect(searchKanji(list, 'palabra', 'es').slice(0, 5).map((k) => k.ch)).toContain('語');
    expect(searchKanji(list, 'water', 'en')[0].ch).toBe('水');
    expect(searchKanji(list, 'agua', 'es').slice(0, 3).map((k) => k.ch)).toContain('水');
    expect(searchKanji(list, '𠮟', 'es')[0].ch).toBe('𠮟');
    expect(searchKanji(list, '   ', 'es')).toEqual([]);
  });
});

describe('composition exercise', () => {
  it('gives each kanji three plausible wrong choices', async () => {
    const { buildCompose, distractorsFor } = await import('../src/kanji/compose');
    let seed = 42;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const wrong = await distractorsFor('語', 3, [], rnd);
    expect(wrong).toHaveLength(3);
    expect(wrong).not.toContain('語');
    const list = new Map((await getKanjiList()).map((k) => [k.ch, k]));
    for (const w of wrong) expect(list.has(w)).toBe(true);

    const parts = await buildCompose('食べ物', rnd);
    expect(parts.map((p) => ('slot' in p ? `[${p.slot.answer}]` : p.text)).join('')).toBe('[食]べ[物]');
    for (const p of parts) {
      if (!('slot' in p)) continue;
      expect(p.slot.options).toHaveLength(4);
      expect(new Set(p.slot.options).size).toBe(4);
      expect(p.slot.options).toContain(p.slot.answer);
      // the other kanji of the word is never offered as a wrong choice
      expect(p.slot.options.filter((o) => o !== p.slot.answer)).not.toContain(p.slot.answer === '食' ? '物' : '食');
    }
    const repeated = await buildCompose('人々', rnd);
    expect(repeated.map((p) => ('slot' in p ? '[]' : p.text))).toEqual(['[]', '々']);
  });
});
