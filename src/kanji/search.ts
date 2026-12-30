import { isKana, isKanji, toHiragana } from '../lib/kana';
import type { UiLang } from '../lib/settings';
import { splitKun, type ListedKanji } from './data';

/** 2: the reading is the query (with or without its okurigana), 1: it starts with it. */
const readingMatches = (reading: string, q: string) => {
  const { stem, okurigana } = splitKun(reading);
  const full = toHiragana(stem + okurigana);
  const s = toHiragana(stem);
  if (full === q || s === q) return 2;
  return full.startsWith(q) ? 1 : 0;
};

/**
 * Finds kanji by character (語), reading in kana (ご, かたる) or meaning in the interface
 * language or English (word, palabra). Exact matches first, then the most frequent.
 */
export function searchKanji(list: ListedKanji[], query: string, lang: UiLang): ListedKanji[] {
  const q = query.trim();
  if (!q) return [];
  const chars = [...q].filter(isKanji);
  if (chars.length) {
    const byChar = new Map(list.map((k) => [k.ch, k]));
    return [...new Set(chars)].map(
      (ch) => byChar.get(ch) ?? { ch, jlpt: 0, grade: 0, freq: 0, strokes: 0, meanings: { en: '', es: '', pt: '' }, on: '', kun: '' },
    );
  }
  const scored: [ListedKanji, number][] = [];
  if ([...q].every(isKana)) {
    const h = toHiragana(q);
    for (const k of list) {
      const s = Math.max(0, ...k.on.split('、').map((r) => readingMatches(r, h)), ...k.kun.split('、').map((r) => readingMatches(r, h)));
      if (s) scored.push([k, s]);
    }
  } else {
    const w = q.toLowerCase();
    for (const k of list) {
      let best = 0;
      for (const text of new Set([k.meanings[lang], k.meanings.en])) {
        for (const m of text.toLowerCase().split(/;\s*|,\s*/)) {
          if (!m) continue;
          if (m === w) best = Math.max(best, 3);
          else if (new RegExp(`(^|[\\s(-])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(m)) best = Math.max(best, 2);
          else if (m.includes(w)) best = Math.max(best, 1);
        }
      }
      if (best) scored.push([k, best]);
    }
  }
  return scored.sort((a, b) => b[1] - a[1] || (a[0].freq || 9999) - (b[0].freq || 9999)).map(([k]) => k);
}
