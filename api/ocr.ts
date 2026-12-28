import { checkAccess, googleKey, json, readJson, upstreamError } from '../src/server/http.js';
import { compactVision } from '../src/shared/vision.js';

const VISION_URL = 'https://vision.googleapis.com/v1/images:annotate';
const MAX_BASE64 = 4_300_000; // Vercel accepts request bodies up to 4.5 MB

export const config = { maxDuration: 30 };

export async function handleOcr(request: Request, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'bad_request', message: 'use POST' }, 405);
  const denied = checkAccess(request);
  if (denied) return denied;
  const key = googleKey();
  if (!key) return json({ error: 'config', message: 'GOOGLE_API_KEY is not set on the server' }, 503);
  const body = await readJson(request);
  const image = typeof body?.image === 'string' ? body.image : '';
  if (!image) return json({ error: 'bad_request', message: 'missing image' }, 400);
  if (image.length > MAX_BASE64) return json({ error: 'bad_request', message: 'image too large' }, 413);
  if (!/^[A-Za-z0-9+/=\s]+$/.test(image.slice(0, 2000))) return json({ error: 'bad_request', message: 'image must be base64' }, 400);

  const res = await fetchImpl(VISION_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8', 'x-goog-api-key': key },
    body: JSON.stringify({
      requests: [
        {
          image: { content: image },
          features: [{ type: 'DOCUMENT_TEXT_DETECTION' }],
          imageContext: { languageHints: ['ja'] },
        },
      ],
    }),
  });
  if (!res.ok) return upstreamError(res, 'Vision');
  const data = (await res.json()) as { responses?: { error?: { message?: string } }[] };
  const r = data.responses?.[0] ?? {};
  if (r.error) return json({ error: 'upstream', message: r.error.message ?? 'Vision error' }, 502);
  return json({ page: compactVision(r) });
}

export default {
  fetch: (request: Request) => handleOcr(request),
};
