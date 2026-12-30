import Dexie, { type Table } from 'dexie';
import type { Card } from 'ts-fsrs';
import type { DisplayWord } from '../nlp/tokenize';
import type { Ruby } from '../ocr/analyze';

export type HighlightColor = 'y' | 'p' | 'b' | 'g';
export type WordStatus = 'learning' | 'known';

export interface Material {
  id?: number;
  title: string;
  color: string;
  createdAt: number;
  updatedAt: number;
  lastPageId?: number;
}

export interface Page {
  id?: number;
  materialId: number;
  n: number;
  text: string;
  orientation: 'v' | 'h';
  rubies: Ruby[];
  lowConf: number[];
  /** tokenized text, cached so pages open instantly */
  words?: DisplayWord[];
  source: 'photo' | 'text';
  hasPhoto: boolean;
  createdAt: number;
  updatedAt: number;
  readAt?: number;
}

export interface Photo {
  pageId: number;
  blob: Blob;
  w: number;
  h: number;
}

export interface Word {
  id?: number;
  /** lemma|reading */
  key: string;
  lemma: string;
  reading: string;
  status: WordStatus;
  gloss: string;
  pageId?: number;
  sentence?: string;
  createdAt: number;
  updatedAt: number;
}

export type CardKind = 'word' | 'phrase' | 'kanji' | 'kanji-write' | 'compose';

export type KanjiStatus = 'learning' | 'known';

/** A kanji the user studies (cards) or already knows. */
export interface KanjiRow {
  char: string;
  status: KanjiStatus;
  createdAt: number;
  updatedAt: number;
}

export interface SrsCard {
  id?: number;
  /**
   * word: word → meaning · phrase: sentence → translation · kanji: kanji → meaning and readings ·
   * kanji-write: meaning and readings → write the kanji · compose: reading and meaning → pick the word's kanji
   */
  kind: CardKind;
  wordId?: number;
  /** word, sentence or kanji */
  front: string;
  reading?: string;
  /** meanings or translation */
  back: string;
  /** sentence where the word appeared, with the word's position */
  context?: string;
  contextStart?: number;
  contextEnd?: number;
  contextTranslation?: string;
  pageId?: number;
  due: Date;
  fsrs: Card;
  suspended?: boolean;
  createdAt: number;
}

export interface ReviewLogRow {
  id?: number;
  cardId: number;
  rating: number;
  state: number;
  wasNew: boolean;
  reviewedAt: Date;
  scheduledDays: number;
}

export interface Highlight {
  id?: number;
  pageId: number;
  start: number;
  end: number;
  color: HighlightColor;
  note?: string;
  createdAt: number;
}

export interface TranslationRow {
  key: string;
  text: string;
  createdAt: number;
}

export class ShioriDB extends Dexie {
  materials!: Table<Material, number>;
  pages!: Table<Page, number>;
  photos!: Table<Photo, number>;
  words!: Table<Word, number>;
  cards!: Table<SrsCard, number>;
  reviews!: Table<ReviewLogRow, number>;
  highlights!: Table<Highlight, number>;
  translations!: Table<TranslationRow, string>;
  kanji!: Table<KanjiRow, string>;

  constructor(name = 'shiori') {
    super(name);
    this.version(1).stores({
      materials: '++id, updatedAt',
      pages: '++id, materialId, [materialId+n], updatedAt, readAt',
      photos: 'pageId',
      words: '++id, &key, status, updatedAt',
      cards: '++id, kind, wordId, due, pageId',
      reviews: '++id, cardId, reviewedAt',
      highlights: '++id, pageId',
      translations: 'key',
    });
    this.version(2).stores({ kanji: '&char, status, updatedAt' });
  }
}

export const db = new ShioriDB();
