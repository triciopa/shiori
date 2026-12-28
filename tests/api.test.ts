import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleHealth } from '../api/health';
import { handleOcr } from '../api/ocr';
import { handleTranslate } from '../api/translate';

const CODE = 'tsuru-1234';

function req(path: string, body?: unknown, code: string | null = CODE, method = 'POST') {
  return new Request(`https://shiori.test${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(code !== null ? { 'x-shiori-code': code } : {}) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const visionOk = {
  responses: [
    {
      fullTextAnnotation: {
        pages: [
          {
            width: 100,
            height: 100,
            blocks: [
              {
                paragraphs: [
                  {
                    words: [
                      {
                        symbols: [
                          { text: '本', confidence: 0.99, boundingBox: { vertices: [{ x: 1, y: 1 }, { x: 20, y: 1 }, { x: 20, y: 20 }, { x: 1, y: 20 }] } },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  ],
};

beforeEach(() => {
  vi.stubEnv('SHIORI_ACCESS_CODE', CODE);
  vi.stubEnv('GOOGLE_API_KEY', 'AIza-test-key');
});
afterEach(() => vi.unstubAllEnvs());

describe('/api/health', () => {
  it('reports the setup without needing the code', async () => {
    expect(await handleHealth(req('/api/health', undefined, null, 'GET')).json()).toEqual({ ok: true, google: true, codeRequired: true, codeOk: false });
    expect(await handleHealth(req('/api/health', undefined, CODE, 'GET')).json()).toMatchObject({ codeOk: true });
    expect(await handleHealth(req('/api/health', undefined, ` ${CODE} `, 'GET')).json()).toMatchObject({ codeOk: true });
  });

  it('says when the server is not configured', async () => {
    vi.stubEnv('SHIORI_ACCESS_CODE', '');
    vi.stubEnv('GOOGLE_API_KEY', '');
    expect(await handleHealth(req('/api/health', undefined, CODE, 'GET')).json()).toEqual({ ok: true, google: false, codeRequired: false, codeOk: false });
  });
});

describe('/api/ocr', () => {
  it('needs the access code, and refuses everything when none is configured', async () => {
    const f = vi.fn();
    let res = await handleOcr(req('/api/ocr', { image: 'aGVsbG8=' }, 'wrong'), f);
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('auth');
    res = await handleOcr(req('/api/ocr', { image: 'aGVsbG8=' }, null), f);
    expect(res.status).toBe(401);
    vi.stubEnv('SHIORI_ACCESS_CODE', '');
    res = await handleOcr(req('/api/ocr', { image: 'aGVsbG8=' }, ''), f);
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('config');
    expect(f).not.toHaveBeenCalled();
  });

  it('needs the Google key', async () => {
    vi.stubEnv('GOOGLE_API_KEY', '');
    const res = await handleOcr(req('/api/ocr', { image: 'aGVsbG8=' }), vi.fn());
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('config');
  });

  it('validates the request', async () => {
    const f = vi.fn();
    expect((await handleOcr(req('/api/ocr', undefined, CODE, 'GET'), f)).status).toBe(405);
    expect((await handleOcr(req('/api/ocr', 'not json'), f)).status).toBe(400);
    expect((await handleOcr(req('/api/ocr', { image: '' }), f)).status).toBe(400);
    expect((await handleOcr(req('/api/ocr', { image: '<html>' }), f)).status).toBe(400);
    expect((await handleOcr(req('/api/ocr', { image: 'A'.repeat(4_400_000) }), f)).status).toBe(413);
    expect(f).not.toHaveBeenCalled();
  });

  it('calls Vision with the key in a header and returns compact symbols', async () => {
    const f = vi.fn(async () => jsonResponse(visionOk));
    const res = await handleOcr(req('/api/ocr', { image: 'aGVsbG8=' }), f as unknown as typeof fetch);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ page: { w: 100, h: 100, paragraphs: [[['本', 1, 1, 20, 20, 99, 0]]] } });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://vision.googleapis.com/v1/images:annotate');
    expect(url).not.toContain('key=');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('AIza-test-key');
    const sent = JSON.parse(String(init.body));
    expect(sent.requests[0].features).toEqual([{ type: 'DOCUMENT_TEXT_DETECTION' }]);
    expect(sent.requests[0].image.content).toBe('aGVsbG8=');
    expect(sent.requests[0].imageContext.languageHints).toEqual(['ja']);
  });

  it('maps Google errors without leaking the key', async () => {
    const cases: [number, unknown, number, string][] = [
      [429, { error: { message: 'Quota exceeded' } }, 429, 'quota'],
      [403, { error: { message: 'Cloud Vision API has not been used in project 123' } }, 503, 'config'],
      [400, { error: { message: 'API key not valid. Please pass a valid API key. key=AIza-test-key' } }, 503, 'config'],
      [500, { error: { message: 'backend error' } }, 502, 'upstream'],
    ];
    for (const [status, body, want, code] of cases) {
      const res = await handleOcr(req('/api/ocr', { image: 'aGVsbG8=' }), (async () => jsonResponse(body, status)) as unknown as typeof fetch);
      expect(res.status, String(status)).toBe(want);
      const data = await res.json();
      expect(data.error).toBe(code);
      expect(JSON.stringify(data)).not.toContain('AIza-test-key');
    }
  });

  it('reports per-image errors from Vision', async () => {
    const f = async () => jsonResponse({ responses: [{ error: { code: 3, message: 'Bad image data.' } }] });
    const res = await handleOcr(req('/api/ocr', { image: 'aGVsbG8=' }), f as unknown as typeof fetch);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream', message: 'Bad image data.' });
  });

  it('returns an empty page when Vision finds no text', async () => {
    const f = async () => jsonResponse({ responses: [{}] });
    const res = await handleOcr(req('/api/ocr', { image: 'aGVsbG8=' }), f as unknown as typeof fetch);
    expect(await res.json()).toEqual({ page: { w: 0, h: 0, paragraphs: [] } });
  });
});

describe('/api/translate', () => {
  it('translates with Google Translation v2', async () => {
    const f = vi.fn(async () => jsonResponse({ data: { translations: [{ translatedText: 'comer' }, { translatedText: 'tren' }] } }));
    const res = await handleTranslate(req('/api/translate', { q: ['食べる', '電車'], source: 'ja', target: 'es' }), f as unknown as typeof fetch);
    expect(await res.json()).toEqual({ translations: ['comer', 'tren'] });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://translation.googleapis.com/language/translate/v2');
    expect(JSON.parse(String(init.body))).toEqual({ q: ['食べる', '電車'], source: 'ja', target: 'es', format: 'text' });
  });

  it('does not call Google when source and target are the same', async () => {
    const f = vi.fn();
    const res = await handleTranslate(req('/api/translate', { q: ['to eat'], source: 'en', target: 'en' }), f);
    expect(await res.json()).toEqual({ translations: ['to eat'] });
    expect(f).not.toHaveBeenCalled();
  });

  it('validates languages and size', async () => {
    const f = vi.fn();
    expect((await handleTranslate(req('/api/translate', { q: ['x'], source: 'ja', target: 'fr' }), f)).status).toBe(400);
    expect((await handleTranslate(req('/api/translate', { q: [], source: 'ja', target: 'es' }), f)).status).toBe(400);
    expect((await handleTranslate(req('/api/translate', { q: Array(101).fill('x'), source: 'ja', target: 'es' }), f)).status).toBe(413);
    expect((await handleTranslate(req('/api/translate', { q: ['x'.repeat(20_001)], source: 'ja', target: 'es' }), f)).status).toBe(413);
    expect((await handleTranslate(req('/api/translate', { q: ['x'], source: 'ja', target: 'es' }, 'nope'), f)).status).toBe(401);
    expect(f).not.toHaveBeenCalled();
  });

  it('maps a daily quota error', async () => {
    const f = async () => jsonResponse({ error: { message: 'User Rate Limit Exceeded' } }, 429);
    const res = await handleTranslate(req('/api/translate', { q: ['x'], source: 'ja', target: 'es' }), f as unknown as typeof fetch);
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe('quota');
  });
});
