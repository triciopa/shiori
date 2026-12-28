/** Helpers for the Vercel functions in /api. Runs on the server only. */

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Status of the access code sent in x-shiori-code against SHIORI_ACCESS_CODE. */
export function accessStatus(request: Request): { configured: boolean; ok: boolean } {
  const expected = process.env.SHIORI_ACCESS_CODE?.trim() ?? '';
  if (!expected) return { configured: false, ok: false };
  const got = request.headers.get('x-shiori-code')?.trim() ?? '';
  return { configured: true, ok: safeEqual(got, expected) };
}

/** Rejects the request unless the access code matches. Without a configured code nothing is allowed. */
export function checkAccess(request: Request): Response | null {
  const { configured, ok } = accessStatus(request);
  if (!configured) return json({ error: 'config', message: 'SHIORI_ACCESS_CODE is not set on the server' }, 503);
  if (!ok) return json({ error: 'auth', message: 'wrong access code' }, 401);
  return null;
}

export function googleKey(): string | null {
  return process.env.GOOGLE_API_KEY?.trim() || null;
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = (await request.json()) as unknown;
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Maps a Google API error to our error codes, without leaking the key. */
export async function upstreamError(res: Response, service: string): Promise<Response> {
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string; status?: string } };
  const message = (data.error?.message ?? `${service} HTTP ${res.status}`).replace(/key=[\w-]+/g, 'key=…');
  if (res.status === 429) return json({ error: 'quota', message }, 429);
  if (res.status === 400 && /api key/i.test(message)) return json({ error: 'config', message }, 503);
  if (res.status === 403) return json({ error: 'config', message }, 503);
  return json({ error: 'upstream', message }, 502);
}
