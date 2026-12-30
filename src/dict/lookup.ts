import meta from '../generated/dictMeta.json';
import { hasKanji, isJapanese, toHiragana, toKatakana } from '../lib/kana';
import type { DisplayWord } from '../nlp/tokenize';
import { fnv1a } from './hash';

export interface Sense {
  pos: string;
  text: string;
}

export interface DictEntry {
  hw: string;
  /** headword without the disambiguation in parentheses */
  display: string;
  /** spelling given in parentheses in the headword, e.g. そば（蕎麦） */
  alt?: string;
  variants: string[];
  readings: string[];
  pos: string[];
  senses: Sense[];
  /** frequency rank, 0 when unranked */
  rank: number;
  id: number;
}

export interface KanjiInfo {
  ch: string;
  strokes: number;
  /** KANJIDIC2 grade: 1–6 school grades, 8 rest of jōyō, 9–10 jinmeiyō, 0 neither */
  grade: number;
  /** JLPT level N5–N1 as 5–1, 0 when not listed */
  jlpt: number;
  /** rank among the 2,500 most used kanji in newspapers, 0 when not ranked */
  freq: number;
  on: string[];
  kun: string[];
  meanings: { en: string[]; es: string[]; pt: string[] };
  /** classical (Kangxi) radical number */
  radical: number;
  /** readings used in names */
  nanori: string[];
  /** old forms (kyūjitai) of this kanji */
  oldForms: string[];
  /** new forms (shinjitai) when this kanji is an old form */
  newForms: string[];
  variants: string[];
}

export interface LookupCandidate {
  key: string;
  /** number of display words covered, starting at the tapped one */
  span: number;
  entries: DictEntry[];
}

type RawEntry = [string[], string[], string[], [string, string][], number, number];
type RawKanji = [
  number,
  number,
  number,
  number,
  string[],
  string[],
  string[],
  string[],
  string[],
  number?,
  string[]?,
  string[]?,
  string[]?,
  string[]?,
];
type Shard = Record<string, unknown>;
type Fetcher = (url: string) => Promise<Shard>;

const BASE = `/dict/${meta.version}`;

const defaultFetcher: Fetcher = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`dict ${url}: HTTP ${res.status}`);
  return (await res.json()) as Shard;
};

let fetcher: Fetcher = defaultFetcher;
const cache = new Map<string, Promise<Shard>>();

/** Replaces how shards are fetched (tests read them from disk). */
export function setDictFetcher(f: Fetcher | null): void {
  fetcher = f ?? defaultFetcher;
  cache.clear();
}

/** A dictionary file by its path under the dictionary version, cached. */
export function dictFile(file: string): Promise<Shard> {
  const url = `${BASE}/${file}`;
  let p = cache.get(url);
  if (!p) {
    p = fetcher(url);
    cache.set(url, p);
    p.catch(() => cache.delete(url));
  }
  return p;
}

export function shard(kind: 'i' | 'e' | 'k' | 's' | 'x', n: number): Promise<Shard> {
  return dictFile(`${kind}/${n}.json`);
}

const unique = <T,>(xs: T[]) => [...new Set(xs)];

export async function headwordsFor(key: string): Promise<string[]> {
  if (!key) return [];
  const idx = await shard('i', fnv1a(key) % meta.nIdx);
  return (idx[key] as string[] | undefined) ?? [];
}

function toEntry(hw: string, raw: RawEntry): DictEntry {
  const [variants, readings, pos, senses, rank, id] = raw;
  const m = /^(.+?)（(.+)）$/.exec(hw);
  return {
    hw,
    display: m ? m[1] : hw,
    alt: m ? m[2] : undefined,
    variants,
    readings,
    pos,
    senses: senses.map(([p, text]) => ({ pos: p, text })),
    rank,
    id,
  };
}

export async function getEntry(hw: string): Promise<DictEntry | null> {
  const raw = (await shard('e', fnv1a(hw) % meta.nEnt))[hw] as RawEntry | undefined;
  return raw ? toEntry(hw, raw) : null;
}

function matchScore(e: DictEntry, key: string): number {
  if (e.display === key || e.hw === key || e.alt === key) return 3;
  if (e.variants.includes(key)) return 2;
  const hira = toHiragana(key);
  if (e.readings.some((r) => toHiragana(r) === hira)) return hasKanji(key) ? 0 : 1;
  return 0;
}

/** Exact lookup by spelling or reading, best matches first. */
export async function lookup(key: string): Promise<DictEntry[]> {
  const keys = unique([key, toHiragana(key), toKatakana(key)].filter(Boolean));
  const hws = unique((await Promise.all(keys.map(headwordsFor))).flat());
  const entries = (await Promise.all(hws.map(getEntry))).filter((e): e is DictEntry => !!e);
  const rankOf = (e: DictEntry) => e.rank || 1e9;
  return entries.sort((a, b) => matchScore(b, key) - matchScore(a, key) || rankOf(a) - rankOf(b));
}

/**
 * Candidates for the word the user tapped: the longest dictionary word that starts there
 * (it can join several display words, like 杉 + 並木), then the word's dictionary form,
 * then what is written. Longest first.
 */
export async function lookupAt(words: DisplayWord[], index: number): Promise<LookupCandidate[]> {
  const w = words[index];
  if (!w) return [];
  const tries: { key: string; span: number }[] = [];
  let joined = '';
  const compounds: { key: string; span: number }[] = [];
  for (let k = 0; k < 4 && index + k < words.length; k++) {
    const next = words[index + k];
    if (!next.word || (k > 0 && next.start !== words[index + k - 1].end)) break;
    if (![...next.surface].every((c) => isJapanese(c))) break;
    joined += next.surface;
    if (joined.length > 12) break;
    if (k > 0) compounds.push({ key: joined, span: k + 1 });
  }
  tries.push(...compounds.reverse());
  tries.push({ key: w.lemma, span: 1 }, { key: w.surface, span: 1 });
  if (w.parts.length > 1) tries.push({ key: w.parts[0].b, span: 1 });
  const seen = new Set<string>();
  const out: LookupCandidate[] = [];
  for (const t of tries) {
    if (!t.key || seen.has(t.key)) continue;
    seen.add(t.key);
    const entries = await lookup(t.key);
    if (entries.length) out.push({ key: t.key, span: t.span, entries });
  }
  if (!out.length && w.reading) {
    const entries = await lookup(w.reading);
    if (entries.length) out.push({ key: w.reading, span: 1, entries: entries.slice(0, 5) });
  }
  return out;
}

export async function lookupKanji(ch: string): Promise<KanjiInfo | null> {
  const cp = ch.codePointAt(0);
  if (cp === undefined) return null;
  const raw = (await shard('k', cp % meta.nKanji))[ch] as RawKanji | undefined;
  if (!raw) return null;
  const [strokes, grade, jlpt, freq, on, kun, en, es, pt, radical = 0, nanori = [], oldForms = [], newForms = [], variants = []] = raw;
  return { ch, strokes, grade, jlpt, freq, on, kun, meanings: { en, es, pt }, radical, nanori, oldForms, newForms, variants };
}

export const DICT_META = meta;
