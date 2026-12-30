import { isKanji } from '../lib/kana';
import { allElements, getKanjiExtras, getKanjiList, getStrokes, lookupKanji, type ListedKanji } from './data';

/** One kanji to pick in a composition exercise. */
export interface ComposeSlot {
  answer: string;
  options: string[];
}

export type ComposePart = { text: string } | { slot: ComposeSlot };

/** Components so common that sharing them says little (一, 口…). */
const TRIVIAL = new Set(['一', '丨', '丶', '丿', '乙', '亅', '二', '亠', '八', '冂', '冖', '十', '口', '人', '亻', '日', '木']);
/** Marks that are written with kanji but are not kanji to choose. */
const NOT_SLOTS = new Set(['々', '〆', '〇', 'ヶ']);

export const isSlotChar = (ch: string) => isKanji(ch) && !NOT_SLOTS.has(ch);

function shuffle<T>(xs: T[], rnd: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Plausible wrong choices for a kanji: kanji that share one of its components (語 → 話, 読, 悟),
 * then kanji with the same on'yomi, then kanji of the same JLPT level; closest stroke count first.
 */
export async function distractorsFor(ch: string, count = 3, avoid: string[] = [], rnd: () => number = Math.random): Promise<string[]> {
  const list = await getKanjiList();
  const listed = new Map<string, ListedKanji>(list.map((k) => [k.ch, k]));
  const info = await lookupKanji(ch);
  const strokes = listed.get(ch)?.strokes ?? info?.strokes ?? 0;
  const skip = new Set([ch, ...avoid]);
  const candidates = new Set<string>();

  const tree = (await getStrokes(ch))?.tree ?? [];
  for (const e of allElements(tree)) {
    if (TRIVIAL.has(e) || e === ch) continue;
    for (const c of (await getKanjiExtras(e)).containing) if (!skip.has(c) && listed.has(c)) candidates.add(c);
    if (candidates.size >= 24) break;
  }
  // kanji built on this one look alike (日 → 明, 早, 白)
  if (candidates.size < count + 2) {
    for (const c of (await getKanjiExtras(ch)).containing) if (!skip.has(c) && listed.has(c)) candidates.add(c);
  }
  if (candidates.size < count + 2 && info?.on.length) {
    for (const k of list) {
      if (!skip.has(k.ch) && info.on.some((o) => k.on.split('、').includes(o))) candidates.add(k.ch);
      if (candidates.size >= 24) break;
    }
  }
  if (candidates.size < count + 2) {
    const level = listed.get(ch)?.jlpt ?? 0;
    for (const k of list) {
      if (!skip.has(k.ch) && k.jlpt === level) candidates.add(k.ch);
      if (candidates.size >= 30) break;
    }
  }
  const byShape = [...candidates].sort(
    (a, b) => Math.abs((listed.get(a)?.strokes ?? 0) - strokes) - Math.abs((listed.get(b)?.strokes ?? 0) - strokes),
  );
  return shuffle(byShape.slice(0, Math.max(count * 3, 8)), rnd).slice(0, count);
}

/** The word split into kana to show and kanji to pick, each with four choices. */
export async function buildCompose(word: string, rnd: () => number = Math.random): Promise<ComposePart[]> {
  const chars = [...word];
  const inWord = chars.filter(isSlotChar);
  const parts: ComposePart[] = [];
  let text = '';
  for (const ch of chars) {
    if (!isSlotChar(ch)) {
      text += ch;
      continue;
    }
    if (text) parts.push({ text });
    text = '';
    const wrong = await distractorsFor(ch, 3, inWord, rnd);
    parts.push({ slot: { answer: ch, options: shuffle([ch, ...wrong], rnd) } });
  }
  if (text) parts.push({ text });
  return parts;
}
