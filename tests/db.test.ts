import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { exportBackup, importBackup } from '../src/db/backup';
import { db } from '../src/db/db';
import {
  addComposeCard,
  addHighlight,
  addKanjiToReview,
  forgetKanji,
  kanjiCardsOf,
  markKanjiKnown,
  setKanjiStatus,
  addPage,
  addPhraseCard,
  addWordToReview,
  createMaterial,
  deleteCard,
  deleteMaterial,
  deletePage,
  forgetWord,
  gradeAndLog,
  highlightsOf,
  markPageRead,
  markWordKnown,
  neighbourPages,
  pagesOf,
  removeHighlightsIn,
  reviewQueue,
  setWordStatus,
  startOfDay,
  updatePageText,
} from '../src/db/repo';
import { Rating, State } from '../src/srs/scheduler';

const TEXT = '朝早く長野駅からバスに乗りました。';

async function page(materialId: number, text = TEXT, photo = false) {
  return addPage({
    materialId,
    text,
    orientation: 'v',
    rubies: [{ start: 3, end: 6, text: 'ながのえき' }],
    lowConf: [1],
    words: [],
    source: photo ? 'photo' : 'text',
    photo: photo ? { blob: new Blob([new Uint8Array([0xff, 0xd8, 1, 2, 3])], { type: 'image/jpeg' }), w: 10, h: 20 } : undefined,
  });
}

const word = { lemma: '乗る', reading: 'のる', gloss: 'to ride', sentence: TEXT, contextStart: 11, contextEnd: 16 };

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('materials and pages', () => {
  it('numbers pages per material and finds neighbours', async () => {
    const a = await createMaterial('  Libro A ');
    const b = await createMaterial('');
    expect((await db.materials.get(a))!.title).toBe('Libro A');
    expect((await db.materials.get(b))!.title).toBe('—');
    const p1 = await page(a);
    const p2 = await page(a);
    const q1 = await page(b);
    const p3 = await page(a);
    expect((await pagesOf(a)).map((p) => p.n)).toEqual([1, 2, 3]);
    expect((await db.pages.get(q1))!.n).toBe(1);
    const n = await neighbourPages((await db.pages.get(p2))!);
    expect(n.prev?.id).toBe(p1);
    expect(n.next?.id).toBe(p3);
  });

  it('stores the photo and remembers the last page read', async () => {
    const m = await createMaterial('Foto');
    const p = await page(m, TEXT, true);
    expect((await db.photos.get(p))!.w).toBe(10);
    await markPageRead(p);
    expect((await db.materials.get(m))!.lastPageId).toBe(p);
    expect((await db.pages.get(p))!.readAt).toBeTypeOf('number');
  });

  it('deleting a page removes photo and highlights but keeps cards', async () => {
    const m = await createMaterial('X');
    const p = await page(m, TEXT, true);
    await markPageRead(p);
    await addHighlight({ pageId: p, start: 0, end: 2, color: 'y' });
    const cardId = await addWordToReview({ ...word, pageId: p });
    await deletePage(p);
    expect(await db.pages.get(p)).toBeUndefined();
    expect(await db.photos.get(p)).toBeUndefined();
    expect(await highlightsOf(p)).toEqual([]);
    const card = await db.cards.get(cardId);
    expect(card).toBeDefined();
    expect(card!.pageId).toBeUndefined();
    expect((await db.materials.get(m))!.lastPageId).toBeUndefined();
  });

  it('deleting a material removes its pages', async () => {
    const m = await createMaterial('X');
    const other = await createMaterial('Y');
    const p = await page(m, TEXT, true);
    const keep = await page(other);
    const cardId = await addWordToReview({ ...word, pageId: p });
    await deleteMaterial(m);
    expect(await db.materials.get(m)).toBeUndefined();
    expect(await db.pages.count()).toBe(1);
    expect(await db.pages.get(keep)).toBeDefined();
    expect(await db.photos.count()).toBe(0);
    expect((await db.cards.get(cardId))!.pageId).toBeUndefined();
  });

  it('keeps ruby and highlights that an edit does not touch', async () => {
    const m = await createMaterial('X');
    const p = await page(m);
    const before = await addHighlight({ pageId: p, start: 0, end: 2, color: 'y' }); // 朝早
    const inside = await addHighlight({ pageId: p, start: 7, end: 10, color: 'p' }); // バスに
    const after = await addHighlight({ pageId: p, start: 11, end: 12, color: 'b' }); // 乗
    const newText = '朝早く長野駅から電車に乗りました。';
    await updatePageText(p, newText, []);
    const saved = (await db.pages.get(p))!;
    expect(saved.text).toBe(newText);
    expect(saved.rubies).toEqual([{ start: 3, end: 6, text: 'ながのえき' }]);
    expect(saved.lowConf).toEqual([]);
    const hls = await highlightsOf(p);
    expect(hls.map((h) => h.id)).toEqual([before, after]);
    expect(hls.find((h) => h.id === inside)).toBeUndefined();
    const moved = hls.find((h) => h.id === after)!;
    expect(newText.slice(moved.start, moved.end)).toBe('乗');
  });
});

describe('highlights', () => {
  it('replaces overlapping highlights and clears a range', async () => {
    const m = await createMaterial('X');
    const p = await page(m);
    await addHighlight({ pageId: p, start: 0, end: 4, color: 'y' });
    await addHighlight({ pageId: p, start: 5, end: 8, color: 'g' });
    await addHighlight({ pageId: p, start: 2, end: 6, color: 'p' });
    let hls = await highlightsOf(p);
    expect(hls.map((h) => [h.start, h.end, h.color])).toEqual([[2, 6, 'p']]);
    await addHighlight({ pageId: p, start: 10, end: 12, color: 'b' });
    await removeHighlightsIn(p, 3, 4);
    hls = await highlightsOf(p);
    expect(hls.map((h) => h.color)).toEqual(['b']);
  });
});

describe('words and reviews', () => {
  it('adds a word once and brings back its card', async () => {
    const c1 = await addWordToReview(word);
    const c2 = await addWordToReview({ ...word, gloss: 'to get on' });
    expect(c2).toBe(c1);
    expect(await db.words.count()).toBe(1);
    const card = (await db.cards.get(c1))!;
    expect(card.back).toBe('to get on');
    expect(card.context).toBe(TEXT);
    expect(card.fsrs.state).toBe(State.New);
  });

  it('known words leave the queue and can come back', async () => {
    const cardId = await addWordToReview(word);
    const now = new Date();
    expect((await reviewQueue(now, { newPerDay: 10, maxReviews: 100 })).cards.map((c) => c.id)).toEqual([cardId]);
    await markWordKnown(word);
    expect((await db.words.toArray())[0].status).toBe('known');
    expect((await reviewQueue(now, { newPerDay: 10, maxReviews: 100 })).cards).toEqual([]);
    const w = (await db.words.toArray())[0];
    await setWordStatus(w.id!, 'learning');
    expect((await reviewQueue(now, { newPerDay: 10, maxReviews: 100 })).cards.length).toBe(1);
  });

  it('a word marked known before review gets no card', async () => {
    await markWordKnown(word);
    expect(await db.cards.count()).toBe(0);
    expect((await db.words.toArray())[0].status).toBe('known');
  });

  it('limits new cards per day and puts due reviews first', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) ids.push(await addWordToReview({ ...word, lemma: `語${i}`, reading: `ご${i}` }));
    const now = new Date();
    let q = await reviewQueue(now, { newPerDay: 3, maxReviews: 100 });
    expect(q.cards.map((c) => c.id)).toEqual(ids.slice(0, 3));
    expect(q.newCount).toBe(3);

    // review two new cards today; one is graded Again and comes back as a due card
    await gradeAndLog(ids[0], Rating.Again, now, 0.9);
    await gradeAndLog(ids[1], Rating.Easy, now, 0.9);
    const later = new Date(+now + 15 * 60_000);
    q = await reviewQueue(later, { newPerDay: 3, maxReviews: 100 });
    expect(q.cards[0].id).toBe(ids[0]);
    expect(q.dueCount).toBe(1);
    expect(q.newCount).toBe(1); // 3 per day − 2 already started
    expect(await db.reviews.count()).toBe(2);
    expect((await db.reviews.toArray()).every((r) => r.wasNew)).toBe(true);
  });

  it('the review day starts at 4 am', () => {
    const late = new Date(2026, 11, 28, 2, 30);
    expect(startOfDay(late)).toEqual(new Date(2026, 11, 27, 4, 0));
    const day = new Date(2026, 11, 28, 9, 0);
    expect(startOfDay(day)).toEqual(new Date(2026, 11, 28, 4, 0));
  });

  it('forgetting or deleting removes the card, its reviews and the word', async () => {
    const now = new Date();
    const c = await addWordToReview(word);
    await gradeAndLog(c, Rating.Good, now, 0.9);
    const w = (await db.words.toArray())[0];
    await forgetWord(w.id!);
    expect(await db.words.count()).toBe(0);
    expect(await db.cards.count()).toBe(0);
    expect(await db.reviews.count()).toBe(0);

    const c2 = await addWordToReview(word);
    await deleteCard(c2);
    expect(await db.words.count()).toBe(0);
    expect(await db.cards.count()).toBe(0);
  });

  it('phrase cards are not duplicated', async () => {
    const a = await addPhraseCard({ text: TEXT, translation: 'Temprano tomé el autobús.' });
    const b = await addPhraseCard({ text: TEXT, translation: 'otra' });
    expect(b).toBe(a);
    expect((await db.cards.get(a))!.kind).toBe('phrase');
  });
});

describe('kanji study', () => {
  it('adds a meaning card now and a writing card for tomorrow', async () => {
    const now = new Date();
    await addKanjiToReview('語', { meaning: 'word; language', writing: true }, now);
    const cards = await kanjiCardsOf('語');
    expect(cards.map((c) => c.kind).sort()).toEqual(['kanji', 'kanji-write']);
    const write = cards.find((c) => c.kind === 'kanji-write')!;
    expect(+write.due - +now).toBeGreaterThanOrEqual(86_400_000 - 1000);
    expect((await db.kanji.get('語'))!.status).toBe('learning');
    let q = await reviewQueue(new Date(), { newPerDay: 10, maxReviews: 100 });
    expect(q.cards.map((c) => c.kind)).toEqual(['kanji']);
    q = await reviewQueue(new Date(Date.now() + 2 * 86_400_000), { newPerDay: 10, maxReviews: 100 });
    expect(q.cards.map((c) => c.kind).sort()).toEqual(['kanji', 'kanji-write']);
    // adding again does not duplicate
    await addKanjiToReview('語', { meaning: 'word', writing: true });
    expect(await kanjiCardsOf('語')).toHaveLength(2);
  });

  it('can skip the writing card, mark the kanji known and forget it', async () => {
    await addKanjiToReview('水', { meaning: 'water', writing: false });
    expect((await kanjiCardsOf('水')).map((c) => c.kind)).toEqual(['kanji']);
    await markKanjiKnown('水');
    expect((await db.kanji.get('水'))!.status).toBe('known');
    expect((await kanjiCardsOf('水')).every((c) => c.suspended)).toBe(true);
    await setKanjiStatus('水', 'learning');
    expect((await kanjiCardsOf('水')).every((c) => !c.suspended)).toBe(true);
    const id = (await kanjiCardsOf('水'))[0].id!;
    await gradeAndLog(id, Rating.Good, new Date(), 0.9);
    await forgetKanji('水');
    expect(await db.kanji.get('水')).toBeUndefined();
    expect(await kanjiCardsOf('水')).toEqual([]);
    expect(await db.reviews.count()).toBe(0);
    // a known kanji that was never studied has no cards
    await markKanjiKnown('木');
    expect(await kanjiCardsOf('木')).toEqual([]);
  });

  it('adds a composition card when a word reaches the review stage', async () => {
    const cardId = await addWordToReview({ ...word, lemma: '乗車', reading: 'じょうしゃ' });
    let now = new Date();
    for (let i = 0; i < 6; i++) {
      const card = await gradeAndLog(cardId, Rating.Good, now, 0.9, { composeOnGraduate: true });
      now = new Date(+card!.due + 1000);
      if (card!.fsrs.state === State.Review) break;
    }
    const compose = await db.cards.where('kind').equals('compose').toArray();
    expect(compose).toHaveLength(1);
    expect(compose[0]).toMatchObject({ front: '乗車', reading: 'じょうしゃ', wordId: (await db.cards.get(cardId))!.wordId });
    // only once
    await gradeAndLog(cardId, Rating.Good, now, 0.9, { composeOnGraduate: true });
    expect(await db.cards.where('kind').equals('compose').count()).toBe(1);
    // deleting the composition card keeps the word; forgetting the word removes both
    await deleteCard(compose[0].id!);
    expect(await db.words.count()).toBe(1);
    expect(await db.cards.get(cardId)).toBeDefined();
    const again = await addComposeCard((await db.cards.get(cardId))!.wordId!);
    expect(again).not.toBeNull();
    await forgetWord((await db.cards.get(cardId))!.wordId!);
    expect(await db.cards.count()).toBe(0);
  });

  it('gives kana-only words no composition card', async () => {
    const cardId = await addWordToReview({ ...word, lemma: 'すごい', reading: 'すごい' });
    expect(await addComposeCard((await db.cards.get(cardId))!.wordId!)).toBeNull();
  });

  it('suspends the composition card with its word', async () => {
    const cardId = await addWordToReview({ ...word, lemma: '乗車', reading: 'じょうしゃ' });
    const wordId = (await db.cards.get(cardId))!.wordId!;
    await addComposeCard(wordId);
    await markWordKnown({ ...word, lemma: '乗車', reading: 'じょうしゃ' });
    expect((await db.cards.toArray()).every((c) => c.suspended)).toBe(true);
    // re-adding the word brings back its word card
    await addWordToReview({ ...word, lemma: '乗車', reading: 'じょうしゃ' });
    expect((await db.cards.get(cardId))!.suspended).toBe(false);
  });
});

describe('backup', () => {
  it('round-trips everything, dates included', async () => {
    const m = await createMaterial('Libro');
    const p = await page(m, TEXT, true);
    await addHighlight({ pageId: p, start: 0, end: 2, color: 'g' });
    const c = await addWordToReview({ ...word, pageId: p });
    await gradeAndLog(c, Rating.Good, new Date(), 0.9);
    await addPhraseCard({ text: TEXT, translation: 'x', pageId: p });

    const withPhotos = await (await exportBackup(true)).text();
    const without = await (await exportBackup(false)).text();
    expect(without.length).toBeLessThan(withPhotos.length);
    expect(JSON.parse(without).pages[0].hasPhoto).toBe(false);

    await Promise.all(db.tables.map((t) => t.clear()));
    const summary = await importBackup(withPhotos);
    expect(summary).toEqual({ materials: 1, pages: 1, words: 1, cards: 2, photos: 1, kanji: 0 });
    const card = (await db.cards.get(c))!;
    expect(card.due).toBeInstanceOf(Date);
    expect(card.fsrs.due).toBeInstanceOf(Date);
    expect(card.fsrs.last_review).toBeInstanceOf(Date);
    expect((await db.reviews.toArray())[0].reviewedAt).toBeInstanceOf(Date);
    const photo = (await db.photos.get(p))!;
    expect(new Uint8Array(await photo.blob.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 1, 2, 3]));
    expect((await db.pages.get(p))!.words).toBeUndefined();
    expect(await highlightsOf(p)).toHaveLength(1);
    // the imported cards are usable by the scheduler
    const q = await reviewQueue(new Date(Date.now() + 365 * 86400_000), { newPerDay: 10, maxReviews: 100 });
    expect(q.cards.map((x) => x.id)).toContain(c);
  });

  it('keeps kanji study and reads version 1 files', async () => {
    await addKanjiToReview('語', { meaning: 'word', writing: true });
    const text = await (await exportBackup(false)).text();
    expect(JSON.parse(text).version).toBe(2);
    await Promise.all(db.tables.map((t) => t.clear()));
    expect((await importBackup(text)).kanji).toBe(1);
    expect((await db.kanji.get('語'))!.status).toBe('learning');
    expect(await kanjiCardsOf('語')).toHaveLength(2);
    const v1 = JSON.parse(text);
    v1.version = 1;
    delete v1.kanji;
    expect((await importBackup(JSON.stringify(v1))).kanji).toBe(0);
    expect(await db.kanji.count()).toBe(0);
  });

  it('rejects files that are not backups', async () => {
    await expect(importBackup('{"hello":1}')).rejects.toThrow();
    await expect(importBackup('not json')).rejects.toThrow();
  });
});
