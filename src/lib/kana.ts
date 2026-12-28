/** Character classes and furigana alignment for Japanese text. */

const KANJI_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3005\u3006\u3007\u30f6]|[\ud840-\ud87f][\udc00-\udfff]/;

export const isHiragana = (c: string) => c >= '\u3041' && c <= '\u309f';
export const isKatakana = (c: string) => (c >= '\u30a0' && c <= '\u30ff') || (c >= '\u31f0' && c <= '\u31ff') || (c >= '\uff66' && c <= '\uff9f');
export const isKana = (c: string) => isHiragana(c) || isKatakana(c);
export const isKanji = (c: string) => KANJI_RE.test(c);
export const isJapanese = (c: string) => isKana(c) || isKanji(c) || c === 'ー';
export const hasKanji = (s: string) => [...s].some(isKanji);
export const isLatin = (c: string) => /[A-Za-z0-9\uff10-\uff19\uff21-\uff3a\uff41-\uff5a]/.test(c);

const SMALL = new Set('ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ');
export const isSmallKana = (c: string) => SMALL.has(c);

export function toHiragana(s: string): string {
  return s.replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

export function toKatakana(s: string): string {
  return s.replace(/[\u3041-\u3096]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
}

export interface RubySegment {
  text: string;
  ruby?: string;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Splits a word into segments and puts its reading over the kanji runs only,
 * e.g. 食べる/たべる -> [食(た)][べる]. Falls back to the whole word when the
 * reading does not line up with the kana in the word.
 */
export function alignFurigana(surface: string, reading: string | undefined): RubySegment[] {
  if (!reading || !hasKanji(surface)) return [{ text: surface }];
  const read = toHiragana(reading);
  const runs: { text: string; kanji: boolean }[] = [];
  for (const ch of surface) {
    const k = isKanji(ch);
    const last = runs[runs.length - 1];
    if (last && last.kanji === k) last.text += ch;
    else runs.push({ text: ch, kanji: k });
  }
  if (read === toHiragana(surface)) return [{ text: surface }];
  const pattern = '^' + runs.map((r) => (r.kanji ? '(.+?)' : `(${escapeRe(toHiragana(r.text))})`)).join('') + '$';
  const m = new RegExp(pattern, 'u').exec(read);
  if (!m) return [{ text: surface, ruby: read }];
  return runs.map((r, i) => (r.kanji ? { text: r.text, ruby: m[i + 1] } : { text: r.text }));
}
