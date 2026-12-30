import { hasKanji } from '../lib/kana';
import { remapRanges } from '../lib/text';
import type { DisplayWord } from '../nlp/tokenize';
import type { Ruby } from '../ocr/analyze';
import { gradeCard, newCard, State, type Grade } from '../srs/scheduler';
import {
  db,
  type CardKind,
  type Highlight,
  type HighlightColor,
  type KanjiStatus,
  type Material,
  type Page,
  type SrsCard,
  type Word,
  type WordStatus,
} from './db';

export const MATERIAL_COLORS = ['#C2412D', '#2D4A6B', '#B7832A', '#5E7D4F', '#7A4E7E', '#1F1B16'];

export const wordKey = (lemma: string, reading: string) => `${lemma}|${reading}`;

// Materials

export async function createMaterial(title: string, color = MATERIAL_COLORS[0]): Promise<number> {
  const now = Date.now();
  return db.materials.add({ title: title.trim() || '—', color, createdAt: now, updatedAt: now });
}

export async function updateMaterial(id: number, patch: Partial<Pick<Material, 'title' | 'color'>>): Promise<void> {
  await db.materials.update(id, { ...patch, updatedAt: Date.now() });
}

export async function deleteMaterial(id: number): Promise<void> {
  await db.transaction('rw', [db.materials, db.pages, db.photos, db.highlights, db.cards], async () => {
    const pages = await db.pages.where('materialId').equals(id).toArray();
    const ids = pages.map((p) => p.id!);
    await db.photos.bulkDelete(ids);
    await db.highlights.where('pageId').anyOf(ids).delete();
    await db.cards.where('pageId').anyOf(ids).modify({ pageId: undefined });
    await db.pages.bulkDelete(ids);
    await db.materials.delete(id);
  });
}

// Pages

export interface NewPage {
  materialId: number;
  text: string;
  orientation: 'v' | 'h';
  rubies: Ruby[];
  lowConf: number[];
  words: DisplayWord[];
  source: 'photo' | 'text';
  photo?: { blob: Blob; w: number; h: number };
}

export async function addPage(p: NewPage): Promise<number> {
  const now = Date.now();
  return db.transaction('rw', [db.pages, db.photos, db.materials], async () => {
    const last = await db.pages.where('[materialId+n]').between([p.materialId, -Infinity], [p.materialId, Infinity]).last();
    const id = await db.pages.add({
      materialId: p.materialId,
      n: (last?.n ?? 0) + 1,
      text: p.text,
      orientation: p.orientation,
      rubies: p.rubies,
      lowConf: p.lowConf,
      words: p.words,
      source: p.source,
      hasPhoto: !!p.photo,
      createdAt: now,
      updatedAt: now,
    });
    if (p.photo) await db.photos.put({ pageId: id, ...p.photo });
    await db.materials.update(p.materialId, { updatedAt: now });
    return id;
  });
}

/** Saves edited text, keeping ruby and highlights that the edit did not touch. */
export async function updatePageText(pageId: number, text: string, words: DisplayWord[]): Promise<void> {
  await db.transaction('rw', [db.pages, db.highlights], async () => {
    const page = await db.pages.get(pageId);
    if (!page) return;
    const rubies = remapRanges(page.text, text, page.rubies);
    const hls = await db.highlights.where('pageId').equals(pageId).toArray();
    const kept = remapRanges(page.text, text, hls);
    const keptIds = new Set(kept.map((h) => h.id));
    await db.highlights.bulkDelete(hls.filter((h) => !keptIds.has(h.id)).map((h) => h.id!));
    await db.highlights.bulkPut(kept);
    await db.pages.update(pageId, { text, words, rubies, lowConf: [], updatedAt: Date.now() });
  });
}

export async function updatePageOrientation(pageId: number, orientation: 'v' | 'h'): Promise<void> {
  await db.pages.update(pageId, { orientation, updatedAt: Date.now() });
}

export async function deletePage(pageId: number): Promise<void> {
  await db.transaction('rw', [db.pages, db.photos, db.highlights, db.cards, db.materials], async () => {
    await db.photos.delete(pageId);
    await db.highlights.where('pageId').equals(pageId).delete();
    await db.cards.where('pageId').equals(pageId).modify({ pageId: undefined });
    await db.pages.delete(pageId);
    await db.materials.toCollection().modify((m) => {
      if (m.lastPageId === pageId) delete m.lastPageId;
    });
  });
}

export async function markPageRead(pageId: number): Promise<void> {
  const now = Date.now();
  const page = await db.pages.get(pageId);
  if (!page) return;
  await db.pages.update(pageId, { readAt: now });
  await db.materials.update(page.materialId, { lastPageId: pageId, updatedAt: now });
}

export async function pagesOf(materialId: number): Promise<Page[]> {
  return db.pages.where('[materialId+n]').between([materialId, -Infinity], [materialId, Infinity]).toArray();
}

export async function neighbourPages(page: Page): Promise<{ prev?: Page; next?: Page }> {
  const all = await pagesOf(page.materialId);
  const i = all.findIndex((p) => p.id === page.id);
  return { prev: all[i - 1], next: all[i + 1] };
}

// Words and cards

export interface WordInput {
  lemma: string;
  reading: string;
  gloss: string;
  pageId?: number;
  sentence?: string;
  contextStart?: number;
  contextEnd?: number;
  contextTranslation?: string;
}

async function upsertWord(w: WordInput, status: WordStatus): Promise<number> {
  const key = wordKey(w.lemma, w.reading);
  const now = Date.now();
  const existing = await db.words.where('key').equals(key).first();
  if (existing) {
    await db.words.update(existing.id!, {
      status,
      gloss: w.gloss || existing.gloss,
      sentence: existing.sentence ?? w.sentence,
      pageId: existing.pageId ?? w.pageId,
      updatedAt: now,
    });
    return existing.id!;
  }
  return db.words.add({
    key,
    lemma: w.lemma,
    reading: w.reading,
    status,
    gloss: w.gloss,
    pageId: w.pageId,
    sentence: w.sentence,
    createdAt: now,
    updatedAt: now,
  });
}

/** Adds a word to the review queue (or brings its card back if it was suspended). */
export async function addWordToReview(w: WordInput): Promise<number> {
  return db.transaction('rw', [db.words, db.cards], async () => {
    const wordId = await upsertWord(w, 'learning');
    const card = await db.cards
      .where('wordId')
      .equals(wordId)
      .filter((c) => c.kind === 'word')
      .first();
    if (card) {
      await db.cards.update(card.id!, { suspended: false, back: w.gloss || card.back });
      return card.id!;
    }
    const fsrs = newCard();
    return db.cards.add({
      kind: 'word',
      wordId,
      front: w.lemma,
      reading: w.reading,
      back: w.gloss,
      context: w.sentence,
      contextStart: w.contextStart,
      contextEnd: w.contextEnd,
      contextTranslation: w.contextTranslation,
      pageId: w.pageId,
      due: fsrs.due,
      fsrs,
      createdAt: Date.now(),
    });
  });
}

/** Marks a word as known: it stops showing in reviews and loses its furigana in "new only" mode. */
export async function markWordKnown(w: WordInput): Promise<void> {
  await db.transaction('rw', [db.words, db.cards], async () => {
    const wordId = await upsertWord(w, 'known');
    await db.cards.where('wordId').equals(wordId).modify({ suspended: true });
  });
}

export async function forgetWord(wordId: number): Promise<void> {
  await db.transaction('rw', [db.words, db.cards, db.reviews], async () => {
    const cards = await db.cards.where('wordId').equals(wordId).toArray();
    const ids = cards.map((c) => c.id!);
    await db.reviews.where('cardId').anyOf(ids).delete();
    await db.cards.bulkDelete(ids);
    await db.words.delete(wordId);
  });
}

export async function setWordStatus(wordId: number, status: WordStatus): Promise<void> {
  await db.transaction('rw', [db.words, db.cards], async () => {
    await db.words.update(wordId, { status, updatedAt: Date.now() });
    await db.cards.where('wordId').equals(wordId).modify({ suspended: status === 'known' });
  });
}

export async function addPhraseCard(input: { text: string; translation: string; pageId?: number }): Promise<number> {
  const existing = await db.cards.where('kind').equals('phrase').filter((c) => c.front === input.text).first();
  if (existing) return existing.id!;
  const fsrs = newCard();
  return db.cards.add({
    kind: 'phrase',
    front: input.text,
    back: input.translation,
    pageId: input.pageId,
    due: fsrs.due,
    fsrs,
    createdAt: Date.now(),
  });
}

/** Deletes a card with its history. Deleting a word card forgets the word (and its composition card). */
export async function deleteCard(cardId: number): Promise<void> {
  const card = await db.cards.get(cardId);
  if (card?.kind === 'word' && card.wordId) return forgetWord(card.wordId);
  await db.transaction('rw', [db.cards, db.reviews], async () => {
    await db.reviews.where('cardId').equals(cardId).delete();
    await db.cards.delete(cardId);
  });
}

/** Adds a composition card: from the reading and meaning, pick the kanji of the word. */
export async function addComposeCard(wordId: number, due = new Date()): Promise<number | null> {
  return db.transaction('rw', [db.words, db.cards], async () => {
    const word = await db.words.get(wordId);
    if (!word || !hasKanji(word.lemma)) return null;
    const existing = await db.cards
      .where('wordId')
      .equals(wordId)
      .filter((c) => c.kind === 'compose')
      .first();
    if (existing) return existing.id!;
    const fsrs = newCard(due);
    return db.cards.add({
      kind: 'compose',
      wordId,
      front: word.lemma,
      reading: word.reading,
      back: word.gloss,
      due: fsrs.due,
      fsrs,
      suspended: word.status === 'known',
      createdAt: Date.now(),
    });
  });
}

// Kanji

const KANJI_KINDS: CardKind[] = ['kanji', 'kanji-write'];

export async function kanjiCardsOf(ch: string): Promise<SrsCard[]> {
  return db.cards
    .where('kind')
    .anyOf(KANJI_KINDS)
    .filter((c) => c.front === ch)
    .toArray();
}

async function upsertKanji(ch: string, status: KanjiStatus): Promise<void> {
  const now = Date.now();
  const existing = await db.kanji.get(ch);
  if (existing) await db.kanji.update(ch, { status, updatedAt: now });
  else await db.kanji.add({ char: ch, status, createdAt: now, updatedAt: now });
}

/**
 * Starts studying a kanji: a card for its meaning and readings and, with `writing`, a card
 * to write it from memory, due a day later so the two do not meet in one session.
 */
export async function addKanjiToReview(ch: string, opts: { meaning: string; writing: boolean }, now = new Date()): Promise<void> {
  await db.transaction('rw', [db.kanji, db.cards], async () => {
    await upsertKanji(ch, 'learning');
    const cards = await kanjiCardsOf(ch);
    const kinds: CardKind[] = opts.writing ? ['kanji', 'kanji-write'] : ['kanji'];
    for (const kind of kinds) {
      const card = cards.find((c) => c.kind === kind);
      if (card) {
        await db.cards.update(card.id!, { suspended: false });
        continue;
      }
      const fsrs = newCard(kind === 'kanji-write' ? new Date(+now + 86_400_000) : now);
      await db.cards.add({ kind, front: ch, back: opts.meaning, due: fsrs.due, fsrs, createdAt: Date.now() });
    }
  });
}

/** The kanji is known: its cards stop coming up. */
export async function markKanjiKnown(ch: string): Promise<void> {
  await db.transaction('rw', [db.kanji, db.cards], async () => {
    await upsertKanji(ch, 'known');
    for (const c of await kanjiCardsOf(ch)) await db.cards.update(c.id!, { suspended: true });
  });
}

export async function setKanjiStatus(ch: string, status: KanjiStatus): Promise<void> {
  await db.transaction('rw', [db.kanji, db.cards], async () => {
    await upsertKanji(ch, status);
    for (const c of await kanjiCardsOf(ch)) await db.cards.update(c.id!, { suspended: status === 'known' });
  });
}

/** Removes a kanji from study: its status, cards and their history. */
export async function forgetKanji(ch: string): Promise<void> {
  await db.transaction('rw', [db.kanji, db.cards, db.reviews], async () => {
    const ids = (await kanjiCardsOf(ch)).map((c) => c.id!);
    await db.reviews.where('cardId').anyOf(ids).delete();
    await db.cards.bulkDelete(ids);
    await db.kanji.delete(ch);
  });
}

// Reviews

export interface ReviewLimits {
  newPerDay: number;
  maxReviews: number;
}

export function startOfDay(now: Date): Date {
  const d = new Date(now);
  d.setHours(4, 0, 0, 0); // the review day starts at 4 am
  if (now.getHours() < 4) d.setDate(d.getDate() - 1);
  return d;
}

export interface ReviewQueue {
  cards: SrsCard[];
  newCount: number;
  dueCount: number;
}

/** Cards to review now: due cards first (oldest first), then new cards up to today's limit. */
export async function reviewQueue(now: Date, limits: ReviewLimits): Promise<ReviewQueue> {
  const all = await db.cards.where('due').belowOrEqual(now).toArray();
  const active = all.filter((c) => !c.suspended);
  const due = active.filter((c) => c.fsrs.state !== State.New).sort((a, b) => +a.due - +b.due);
  const newDoneToday = await db.reviews
    .where('reviewedAt')
    .aboveOrEqual(startOfDay(now))
    .filter((r) => r.wasNew)
    .count();
  const newLeft = Math.max(0, limits.newPerDay - newDoneToday);
  const fresh = active
    .filter((c) => c.fsrs.state === State.New)
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(0, newLeft);
  const cards = [...due.slice(0, limits.maxReviews), ...fresh];
  return { cards, newCount: fresh.length, dueCount: Math.min(due.length, limits.maxReviews) };
}

export interface GradeOptions {
  /** when a word card first reaches the review stage, add its composition card (due the next day) */
  composeOnGraduate?: boolean;
}

export async function gradeAndLog(
  cardId: number,
  grade: Grade,
  now: Date,
  retention: number,
  opts: GradeOptions = {},
): Promise<SrsCard | undefined> {
  const graded = await db.transaction('rw', [db.cards, db.reviews], async () => {
    const card = await db.cards.get(cardId);
    if (!card) return undefined;
    const { card: next, log } = gradeCard(card.fsrs, grade, now, retention);
    await db.cards.update(cardId, { fsrs: next, due: next.due });
    await db.reviews.add({
      cardId,
      rating: grade,
      state: log.state,
      wasNew: card.fsrs.state === State.New,
      reviewedAt: now,
      scheduledDays: next.scheduled_days,
    });
    return { before: card.fsrs.state, card: { ...card, fsrs: next, due: next.due } };
  });
  if (!graded) return undefined;
  const { before, card } = graded;
  if (opts.composeOnGraduate && card.kind === 'word' && card.wordId && before !== State.Review && card.fsrs.state === State.Review) {
    await addComposeCard(card.wordId, new Date(+now + 86_400_000));
  }
  return card;
}

// Highlights

export async function addHighlight(h: { pageId: number; start: number; end: number; color: HighlightColor; note?: string }): Promise<number> {
  const overlapping = await db.highlights
    .where('pageId')
    .equals(h.pageId)
    .filter((x) => x.start < h.end && h.start < x.end)
    .toArray();
  await db.highlights.bulkDelete(overlapping.map((x) => x.id!));
  return db.highlights.add({ ...h, createdAt: Date.now() });
}

export async function removeHighlightsIn(pageId: number, start: number, end: number): Promise<void> {
  await db.highlights
    .where('pageId')
    .equals(pageId)
    .filter((x) => x.start < end && start < x.end)
    .delete();
}

export async function highlightsOf(pageId: number): Promise<Highlight[]> {
  return db.highlights.where('pageId').equals(pageId).sortBy('start');
}

export async function wordsByKey(): Promise<Map<string, Word>> {
  const all = await db.words.toArray();
  return new Map(all.map((w) => [w.key, w]));
}
