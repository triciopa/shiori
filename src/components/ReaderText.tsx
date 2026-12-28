import { memo, type ReactNode } from 'react';
import type { Highlight, WordStatus } from '../db/db';
import { alignFurigana, hasKanji, type RubySegment } from '../lib/kana';
import type { FuriganaMode } from '../lib/settings';
import { splitParagraphs } from '../lib/text';
import type { DisplayWord } from '../nlp/tokenize';
import type { Ruby } from '../ocr/analyze';

interface Props {
  text: string;
  words: DisplayWord[];
  rubies: Ruby[];
  highlights: Highlight[];
  statusOf: (lemma: string) => WordStatus | undefined;
  furigana: FuriganaMode;
  vertical: boolean;
  scale: number;
  selected: { start: number; end: number } | null;
  onTap: (index: number) => void;
}

interface Seg extends RubySegment {
  start: number;
  end: number;
}

/** Splits a word into ruby segments, preferring furigana printed on the page over kuromoji's reading. */
export function wordSegments(w: DisplayWord, rubies: Ruby[]): Seg[] {
  const whole = rubies.find((r) => r.start === w.start && r.end === w.end);
  if (whole) return [{ text: w.surface, ruby: whole.text, start: w.start, end: w.end }];
  const out: Seg[] = [];
  let pos = w.start;
  for (const part of w.parts) {
    const partStart = pos;
    const partEnd = pos + part.s.length;
    const printedWhole = rubies.find((r) => r.start === partStart && r.end === partEnd);
    if (printedWhole) {
      out.push({ text: part.s, ruby: printedWhole.text, start: partStart, end: partEnd });
    } else {
      let off = partStart;
      for (const seg of alignFurigana(part.s, part.r)) {
        const segStart = off;
        const segEnd = off + seg.text.length;
        const printed = rubies.find((r) => r.start === segStart && r.end === segEnd);
        out.push({ ...seg, ruby: printed ? printed.text : seg.ruby, start: segStart, end: segEnd });
        off = segEnd;
      }
    }
    pos = partEnd;
  }
  return out;
}

function hlClass(h: Highlight[], start: number, end: number): string {
  const found = h.find((x) => x.start < end && start < x.end);
  return found ? ` hl-${found.color}` : '';
}

function ReaderTextImpl({ text, words, rubies, highlights, statusOf, furigana, vertical, scale, selected, onTap }: Props) {
  const paragraphs = splitParagraphs(text);
  let wi = 0;
  return (
    <div className={`reader${vertical ? ' vertical' : ''}`} style={{ ['--scale' as string]: scale }} lang="ja">
      {paragraphs.map((p) => {
        const nodes: ReactNode[] = [];
        let cursor = p.start;
        while (wi < words.length && words[wi].end <= p.start) wi++;
        while (wi < words.length && words[wi].start < p.end) {
          const w = words[wi];
          const index = wi;
          if (w.start > cursor) nodes.push(text.slice(cursor, w.start));
          const hl = hlClass(highlights, w.start, w.end);
          if (!w.word) {
            nodes.push(
              <span key={w.start} className={hl.trim() || undefined}>
                {w.surface}
              </span>,
            );
          } else {
            const status = statusOf(w.lemma);
            const showRuby = furigana === 'all' || (furigana === 'new' && status !== 'known');
            const sel = selected && w.start < selected.end && selected.start < w.end ? ' sel' : '';
            const cls = `w${status === 'learning' ? ' learning' : ''}${sel}${hl}`;
            const segs = hasKanji(w.surface) ? wordSegments(w, rubies) : [{ text: w.surface, start: w.start, end: w.end } as Seg];
            nodes.push(
              <span key={w.start} className={cls} data-i={index} onClick={() => onTap(index)}>
                {segs.map((s) =>
                  s.ruby && showRuby ? (
                    <ruby key={s.start}>
                      {s.text}
                      <rt>{s.ruby}</rt>
                    </ruby>
                  ) : (
                    <span key={s.start}>{s.text}</span>
                  ),
                )}
              </span>,
            );
          }
          cursor = w.end;
          wi++;
        }
        if (cursor < p.end) nodes.push(text.slice(cursor, p.end));
        return <p key={p.start}>{nodes}</p>;
      })}
    </div>
  );
}

export const ReaderText = memo(ReaderTextImpl);
