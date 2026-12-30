import { db, type Photo } from './db';

const FORMAT = 'shiori-backup';
const VERSION = 2; // 2 adds the kanji table; version 1 files still import

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return new Blob([buf], { type });
}

export interface BackupSummary {
  materials: number;
  pages: number;
  words: number;
  cards: number;
  photos: number;
  kanji: number;
}

/** Everything the app stores, as JSON. Photos are optional because they make the file large. */
export async function exportBackup(includePhotos: boolean): Promise<Blob> {
  const [materials, pages, words, cards, reviews, highlights, kanji] = await Promise.all([
    db.materials.toArray(),
    db.pages.toArray(),
    db.words.toArray(),
    db.cards.toArray(),
    db.reviews.toArray(),
    db.highlights.toArray(),
    db.kanji.toArray(),
  ]);
  let photos: { pageId: number; w: number; h: number; type: string; data: string }[] = [];
  if (includePhotos) {
    const all = await db.photos.toArray();
    photos = await Promise.all(
      all.map(async (p) => ({ pageId: p.pageId, w: p.w, h: p.h, type: p.blob.type || 'image/jpeg', data: await blobToBase64(p.blob) })),
    );
  }
  const data = {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    materials,
    pages: pages.map((p) => ({ ...p, words: undefined, hasPhoto: includePhotos && p.hasPhoto })),
    words,
    cards,
    reviews,
    highlights,
    kanji,
    photos,
  };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

const DATE_KEYS = new Set(['due', 'last_review', 'reviewedAt']);

const reviveDates = (key: string, value: unknown) => (DATE_KEYS.has(key) && typeof value === 'string' ? new Date(value) : value);

/** Replaces all data with the backup's contents. */
export async function importBackup(text: string): Promise<BackupSummary> {
  const data = JSON.parse(text, reviveDates);
  if (data?.format !== FORMAT) throw new Error('not a Shiori backup');
  const photos: Photo[] = (data.photos ?? []).map((p: { pageId: number; w: number; h: number; type: string; data: string }) => ({
    pageId: p.pageId,
    w: p.w,
    h: p.h,
    blob: base64ToBlob(p.data, p.type),
  }));
  const tables = [db.materials, db.pages, db.photos, db.words, db.cards, db.reviews, db.highlights, db.kanji];
  await db.transaction('rw', tables, async () => {
    await Promise.all(tables.map((t) => t.clear()));
    await db.materials.bulkAdd(data.materials ?? []);
    await db.pages.bulkAdd(data.pages ?? []);
    await db.photos.bulkAdd(photos);
    await db.words.bulkAdd(data.words ?? []);
    await db.cards.bulkAdd(data.cards ?? []);
    await db.reviews.bulkAdd(data.reviews ?? []);
    await db.highlights.bulkAdd(data.highlights ?? []);
    await db.kanji.bulkAdd(data.kanji ?? []);
  });
  return {
    materials: data.materials?.length ?? 0,
    pages: data.pages?.length ?? 0,
    words: data.words?.length ?? 0,
    cards: data.cards?.length ?? 0,
    photos: photos.length,
    kanji: data.kanji?.length ?? 0,
  };
}
