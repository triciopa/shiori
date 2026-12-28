import type { Ruby } from '../ocr/analyze';
import type { DisplayWord } from './tokenize';

/**
 * Joins the words that one printed furigana covers exactly, like 杉 + 並木 under
 * すぎなみき: the book marks them as one word, so the reader shows the printed
 * reading over all of it and the user taps it as one. The original parts are kept,
 * so the dictionary can still fall back to the first of them.
 */
export function applyPrintedRuby(words: DisplayWord[], rubies: Ruby[]): DisplayWord[] {
  if (!rubies.length) return words;
  const byStart = new Map(rubies.map((r) => [r.start, r]));
  const out: DisplayWord[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const r = byStart.get(w.start);
    if (r && w.word && r.end > w.end) {
      let j = i;
      while (j + 1 < words.length && words[j].end < r.end && words[j + 1].start === words[j].end && words[j + 1].word) j++;
      if (j > i && words[j].end === r.end) {
        const group = words.slice(i, j + 1);
        const surface = group.map((g) => g.surface).join('');
        out.push({
          start: w.start,
          end: r.end,
          surface,
          lemma: surface,
          reading: r.text,
          pos: w.pos,
          word: true,
          parts: group.flatMap((g) => g.parts),
        });
        i = j;
        continue;
      }
    }
    out.push(w);
  }
  return out;
}
