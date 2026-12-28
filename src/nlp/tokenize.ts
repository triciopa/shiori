import { TokenizerBuilder, type IpadicFeatures, type LoaderConfig } from '@patdx/kuromoji';
import { isJapanese, isLatin, toHiragana } from '../lib/kana';

export type Tokenizer = Awaited<ReturnType<TokenizerBuilder['build']>>;

/** One morpheme from kuromoji, trimmed to what the app uses. */
export interface WordPart {
  /** surface */
  s: string;
  /** dictionary form */
  b: string;
  /** reading in hiragana ('' when unknown) */
  r: string;
  /** part of speech (品詞) */
  p: string;
  /** detail (品詞細分類1) */
  p1: string;
}

/** A unit the reader shows and the user taps: a word with its endings attached. */
export interface DisplayWord {
  start: number;
  end: number;
  surface: string;
  lemma: string;
  reading: string;
  pos: string;
  /** false for punctuation, spaces and symbols */
  word: boolean;
  parts: WordPart[];
}

export function buildTokenizer(loader: LoaderConfig): Promise<Tokenizer> {
  return new TokenizerBuilder({ loader }).build();
}

function toPart(f: IpadicFeatures): WordPart {
  const reading = f.reading && f.reading !== '*' ? toHiragana(f.reading) : '';
  return {
    s: f.surface_form,
    b: f.basic_form && f.basic_form !== '*' ? f.basic_form : f.surface_form,
    r: reading,
    p: f.pos,
    p1: f.pos_detail_1,
  };
}

const ATTACH_AFTER_PREDICATE = (p: WordPart) =>
  p.p === '助動詞' ||
  (p.p === '動詞' && (p.p1 === '非自立' || p.p1 === '接尾')) ||
  (p.p === '形容詞' && p.p1 === '非自立') ||
  (p.p === '助詞' && p.p1 === '接続助詞' && (p.s === 'て' || p.s === 'で'));

const isPredicate = (p: WordPart) => p.p === '動詞' || p.p === '形容詞' || (p.p === '名詞' && p.p1 === '形容動詞語幹');

function isWordPart(p: WordPart): boolean {
  if (p.p === '記号') return false;
  return [...p.s].some((c) => isJapanese(c) || isLatin(c));
}

/**
 * Tokenizes text and groups morphemes into display words: a verb or adjective keeps
 * its auxiliaries (乗りました = 乗る + ます + た), everything else stays as kuromoji split it.
 * Offsets are UTF-16 positions in the original text.
 */
export function tokenizeToWords(tokenizer: Tokenizer, text: string): DisplayWord[] {
  const words: DisplayWord[] = [];
  let pos = 0;
  for (const chunk of text.split('\n')) {
    const feats = chunk ? tokenizer.tokenize(chunk) : [];
    let cursor = 0;
    for (const f of feats) {
      const part = toPart(f);
      const at = chunk.indexOf(part.s, cursor);
      const start = pos + (at >= 0 ? at : cursor);
      const end = start + part.s.length;
      cursor = (at >= 0 ? at : cursor) + part.s.length;
      const prev = words[words.length - 1];
      const prevHead = prev?.parts[0];
      if (
        prev &&
        prev.word &&
        prev.end === start &&
        prevHead &&
        isPredicate(prevHead) &&
        ATTACH_AFTER_PREDICATE(part)
      ) {
        prev.parts.push(part);
        prev.end = end;
        prev.surface += part.s;
        if (prev.reading) prev.reading += part.r || toHiragana(part.s);
        continue;
      }
      words.push({
        start,
        end,
        surface: part.s,
        lemma: part.b,
        reading: part.r,
        pos: part.p,
        word: isWordPart(part),
        parts: [part],
      });
    }
    pos += chunk.length + 1;
  }
  return words;
}
