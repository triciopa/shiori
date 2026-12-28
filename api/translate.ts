import { checkAccess, googleKey, json, readJson, upstreamError } from '../src/server/http.js';

const TRANSLATE_URL = 'https://translation.googleapis.com/language/translate/v2';
const TARGETS = new Set(['es', 'en', 'pt']);
const SOURCES = new Set(['ja', 'en']);
const MAX_ITEMS = 100;
const MAX_CHARS = 20_000;

export const config = { maxDuration: 30 };

export async function handleTranslate(request: Request, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'bad_request', message: 'use POST' }, 405);
  const denied = checkAccess(request);
  if (denied) return denied;
  const key = googleKey();
  if (!key) return json({ error: 'config', message: 'GOOGLE_API_KEY is not set on the server' }, 503);
  const body = await readJson(request);
  const q = Array.isArray(body?.q) ? body.q.filter((s): s is string => typeof s === 'string') : [];
  const target = String(body?.target ?? '');
  const source = String(body?.source ?? 'ja');
  if (!q.length || !TARGETS.has(target) || !SOURCES.has(source)) {
    return json({ error: 'bad_request', message: 'need q[], source (ja|en) and target (es|en|pt)' }, 400);
  }
  if (q.length > MAX_ITEMS || q.reduce((n, s) => n + s.length, 0) > MAX_CHARS) {
    return json({ error: 'bad_request', message: 'too much text in one request' }, 413);
  }
  if (source === target) return json({ translations: q });

  const res = await fetchImpl(TRANSLATE_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8', 'x-goog-api-key': key },
    body: JSON.stringify({ q, source, target, format: 'text' }),
  });
  if (!res.ok) return upstreamError(res, 'Translation');
  const data = (await res.json()) as { data?: { translations?: { translatedText?: string }[] } };
  const translations = (data.data?.translations ?? []).map((t) => t.translatedText ?? '');
  return json({ translations });
}

export default {
  fetch: (request: Request) => handleTranslate(request),
};
