import { db } from '../db/db';
import { apiPost } from '../lib/api';

export type TargetLang = 'es' | 'en' | 'pt';

const cacheKey = (source: string, target: string, text: string) => `${source}>${target}:${text}`;

/** Translates texts through /api/translate, reusing translations saved on the device. */
export async function translate(texts: string[], target: TargetLang, source: 'ja' | 'en' = 'ja'): Promise<string[]> {
  const keys = texts.map((t) => cacheKey(source, target, t));
  const cached = await db.translations.bulkGet(keys);
  const missing = [...new Set(texts.filter((_, i) => !cached[i]))];
  const fresh = new Map<string, string>();
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50);
    const { translations } = await apiPost<{ translations: string[] }>('/api/translate', { q: batch, source, target });
    const now = Date.now();
    await db.translations.bulkPut(batch.map((t, j) => ({ key: cacheKey(source, target, t), text: translations[j] ?? '', createdAt: now })));
    batch.forEach((t, j) => fresh.set(t, translations[j] ?? ''));
  }
  return texts.map((t, i) => cached[i]?.text ?? fresh.get(t) ?? '');
}

export async function cachedTranslation(text: string, target: TargetLang, source: 'ja' | 'en' = 'ja'): Promise<string | undefined> {
  return (await db.translations.get(cacheKey(source, target, text)))?.text;
}
