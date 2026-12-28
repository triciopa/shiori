import { describe, expect, it } from 'vitest';
import { alignFurigana, hasKanji, isKana, isKanji, isSmallKana, toHiragana, toKatakana } from '../src/lib/kana';
import { normalizeText, remapRanges, splitParagraphs, splitSentences } from '../src/lib/text';

describe('kana', () => {
  it('classifies characters', () => {
    expect(isKanji('漢')).toBe(true);
    expect(isKanji('々')).toBe(true);
    expect(isKanji('𠮟')).toBe(true); // outside the BMP
    expect(isKanji('か')).toBe(false);
    expect(isKana('か')).toBe(true);
    expect(isKana('カ')).toBe(true);
    expect(isKana('ｶ')).toBe(true);
    expect(isKana('a')).toBe(false);
    expect(isSmallKana('ゃ')).toBe(true);
    expect(isSmallKana('や')).toBe(false);
    expect(hasKanji('たべる')).toBe(false);
    expect(hasKanji('食べる')).toBe(true);
  });

  it('converts between hiragana and katakana', () => {
    expect(toHiragana('カタカナとひらがな')).toBe('かたかなとひらがな');
    expect(toKatakana('ひらがなとカタカナ')).toBe('ヒラガナトカタカナ');
    expect(toHiragana('ヴァ')).toBe('ゔぁ');
  });
});

describe('alignFurigana', () => {
  const show = (segs: ReturnType<typeof alignFurigana>) => segs.map((s) => (s.ruby ? `${s.text}(${s.ruby})` : s.text)).join('');

  it('puts the reading over the kanji only', () => {
    expect(show(alignFurigana('食べる', 'たべる'))).toBe('食(た)べる');
    expect(show(alignFurigana('取り扱い', 'とりあつかい'))).toBe('取(と)り扱(あつか)い');
    expect(show(alignFurigana('お茶', 'おちゃ'))).toBe('お茶(ちゃ)');
    expect(show(alignFurigana('杉並木', 'すぎなみき'))).toBe('杉並木(すぎなみき)');
  });

  it('accepts katakana readings and katakana in the word', () => {
    expect(show(alignFurigana('食べる', 'タベル'))).toBe('食(た)べる');
    expect(show(alignFurigana('ドイツ語', 'ドイツゴ'))).toBe('ドイツ語(ご)');
  });

  it('leaves kana-only words and missing readings alone', () => {
    expect(alignFurigana('たべる', 'たべる')).toEqual([{ text: 'たべる' }]);
    expect(alignFurigana('食べる', '')).toEqual([{ text: '食べる' }]);
    expect(alignFurigana('食べる', undefined)).toEqual([{ text: '食べる' }]);
  });

  it('falls back to the whole word when the kana do not line up', () => {
    expect(alignFurigana('食べる', 'くう')).toEqual([{ text: '食べる', ruby: 'くう' }]);
  });
});

describe('text', () => {
  it('splits sentences with closing brackets and newlines', () => {
    const t = '「行こう！」と言った。雨だ\n帰ろう？うん';
    const s = splitSentences(t).map((r) => t.slice(r.start, r.end));
    expect(s).toEqual(['「行こう！」', 'と言った。', '雨だ', '帰ろう？', 'うん']);
  });

  it('splits paragraphs and keeps offsets', () => {
    const t = 'あ\n\nい\nう';
    expect(splitParagraphs(t)).toEqual([
      { start: 0, end: 1 },
      { start: 3, end: 4 },
      { start: 5, end: 6 },
    ]);
  });

  it('normalizes pasted text', () => {
    expect(normalizeText('  一行目　 \r\n二行目\t\r\n\r\n\r\n\r\n三行目  ')).toBe('一行目\n二行目\n\n三行目');
  });

  it('remaps ranges around an edit', () => {
    const oldText = '長野駅からバスに乗りました。';
    const newText = '長野駅から電車に乗りました。';
    const ranges = [
      { start: 0, end: 3, id: 'before' },
      { start: 5, end: 7, id: 'inside' },
      { start: 8, end: 9, id: 'after' },
    ];
    const out = remapRanges(oldText, newText, ranges);
    expect(out.map((r) => r.id)).toEqual(['before', 'after']);
    expect(newText.slice(out[1].start, out[1].end)).toBe('乗');
  });

  it('shifts ranges after an insertion', () => {
    const out = remapRanges('今日は雨。明日は晴れ。', '今日はひどい雨。明日は晴れ。', [{ start: 5, end: 7 }]);
    expect(out).toEqual([{ start: 8, end: 10 }]);
    expect('今日はひどい雨。明日は晴れ。'.slice(8, 10)).toBe('明日');
  });

  it('returns the same ranges when nothing changed', () => {
    const r = [{ start: 1, end: 2 }];
    expect(remapRanges('abc', 'abc', r)).toBe(r);
  });
});
