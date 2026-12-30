import radicalsData from '../generated/radicals.json';
import { DICT_META, dictFile, lookupKanji, shard, type KanjiInfo } from '../dict/lookup';
import { isKanji } from '../lib/kana';
import type { UiLang } from '../lib/settings';

/** A component of a kanji (KanjiVG): its element, the strokes it covers, and how it is used. */
export interface KanjiNode {
  e: string;
  s: number[];
  /** original form of a reduced radical: 氵 → 水 */
  o?: string;
  /** left, right, top, bottom, kamae, tare, nyo… */
  p?: string;
  /** the kanji's radical */
  r?: 1;
  /** gives the kanji its sound (phonetic component) */
  ph?: 1;
  c?: KanjiNode[];
}

export interface KanjiStrokes {
  /** SVG paths on a 109×109 grid, in writing order */
  strokes: string[];
  /** where each stroke number goes */
  numbers: [number, number][];
  tree: KanjiNode[];
}

export interface KanjiWord {
  word: string;
  reading: string;
  gloss: string;
}

export interface KanjiExtras {
  /** common words that use the kanji, most frequent first */
  words: KanjiWord[];
  /** kanji that contain it as a component, most frequent first */
  containing: string[];
}

export interface ListedKanji {
  ch: string;
  jlpt: number;
  grade: number;
  freq: number;
  strokes: number;
  meanings: { en: string; es: string; pt: string };
  on: string;
  kun: string;
}

type RawStrokes = { s: string[]; n?: [number, number][]; t?: KanjiNode[] };
type RawExtras = { w?: [string, string, string][]; c?: string[] };
type RawListed = [string, number, number, number, number, string, string, string, string, string];

export async function getStrokes(ch: string): Promise<KanjiStrokes | null> {
  const cp = ch.codePointAt(0);
  if (cp === undefined) return null;
  const raw = (await shard('s', cp % DICT_META.nStrokes))[ch] as RawStrokes | undefined;
  if (!raw) return null;
  return { strokes: raw.s, numbers: raw.n ?? [], tree: raw.t ?? [] };
}

export async function getKanjiExtras(ch: string): Promise<KanjiExtras> {
  const cp = ch.codePointAt(0);
  if (cp === undefined) return { words: [], containing: [] };
  const raw = ((await shard('x', cp % DICT_META.nExtras))[ch] ?? {}) as RawExtras;
  return {
    words: (raw.w ?? []).map(([word, reading, gloss]) => ({ word, reading, gloss })),
    containing: raw.c ?? [],
  };
}

let listPromise: Promise<ListedKanji[]> | null = null;

/** The jōyō, jinmeiyō and JLPT kanji (about 3,000), most frequent first. */
export function getKanjiList(): Promise<ListedKanji[]> {
  if (!listPromise) {
    listPromise = dictFile('kanji-list.json').then((raw) =>
      (raw as unknown as RawListed[]).map(([ch, jlpt, grade, freq, strokes, en, es, pt, on, kun]) => ({
        ch,
        jlpt,
        grade,
        freq,
        strokes,
        meanings: { en, es, pt },
        on,
        kun,
      })),
    );
    listPromise.catch(() => (listPromise = null));
  }
  return listPromise;
}

export { lookupKanji };
export type { KanjiInfo };

/** Meanings in the interface language, or in English when KANJIDIC has none. */
export function meaningsIn(info: Pick<KanjiInfo, 'meanings'>, lang: UiLang): string[] {
  const own = lang === 'en' ? [] : info.meanings[lang];
  return own.length ? own : info.meanings.en;
}

const radicals = radicalsData.radicals as unknown as Record<string, [string, string, string]>;
const forms = radicalsData.forms as unknown as Record<string, [string, string, number]>;

/** The classical radical by number: its character, Japanese name and English meaning. */
export function radicalByNumber(n: number): { ch: string; name: string; meaning: string } | null {
  const r = radicals[String(n)];
  return r ? { ch: r[0], name: r[1], meaning: r[2] } : null;
}

/** Japanese name of a radical form (さんずい for 氵), if it has one. */
export function formName(e: string, o?: string): { name: string; meaning: string; kangxi: number } | null {
  const f = (o && forms[`${e}:${o}`]) || forms[e] || (o ? forms[o] : undefined);
  return f ? { name: f[0], meaning: f[1], kangxi: f[2] } : null;
}

/** The component KanjiVG marks as the radical, searching depth first. */
export function radicalNode(tree: KanjiNode[]): KanjiNode | undefined {
  for (const n of tree) {
    if (n.r) return n;
    const inner = n.c && radicalNode(n.c);
    if (inner) return inner;
  }
  return undefined;
}

/** Every distinct element of the tree, outermost first. */
export function allElements(tree: KanjiNode[]): string[] {
  const out: string[] = [];
  const walk = (nodes: KanjiNode[]) => {
    for (const n of nodes) {
      if (!out.includes(n.e)) out.push(n.e);
      if (n.o && !out.includes(n.o)) out.push(n.o);
    }
    for (const n of nodes) if (n.c) walk(n.c);
  };
  walk(tree);
  return out;
}

export type KanjiClass = 'kyoiku' | 'joyo' | 'jinmeiyo' | 'hyogai';

/** Where the kanji stands in the official lists. */
export function kanjiClass(grade: number): KanjiClass {
  if (grade >= 1 && grade <= 6) return 'kyoiku';
  if (grade === 8) return 'joyo';
  if (grade >= 9) return 'jinmeiyo';
  return 'hyogai';
}

/** The kanji in a word, each once, in order. */
export function kanjiOf(text: string): string[] {
  return [...new Set([...text].filter(isKanji))];
}

/** Splits a kun reading like た.べる into its stem and okurigana. */
export function splitKun(kun: string): { stem: string; okurigana: string; prefix: boolean; suffix: boolean } {
  const prefix = kun.endsWith('-');
  const suffix = kun.startsWith('-');
  const clean = kun.replace(/^-|-$/g, '');
  const [stem, okurigana = ''] = clean.split('.');
  return { stem, okurigana, prefix, suffix };
}
