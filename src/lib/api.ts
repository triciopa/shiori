import { getSettings } from './settings';

export type ApiErrorCode = 'auth' | 'config' | 'quota' | 'network' | 'upstream' | 'bad_request' | 'server';

export class ApiError extends Error {
  constructor(
    public code: ApiErrorCode,
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

function headers(): Record<string, string> {
  return { 'content-type': 'application/json', 'x-shiori-code': getSettings().accessCode.trim() };
}

async function handle<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as { error?: ApiErrorCode; message?: string };
  if (!res.ok) {
    const code: ApiErrorCode =
      data.error ?? (res.status === 401 ? 'auth' : res.status === 503 ? 'config' : res.status === 429 ? 'quota' : 'server');
    throw new ApiError(code, data.message ?? res.statusText, res.status);
  }
  return data as T;
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
  } catch {
    throw new ApiError('network', 'network error');
  }
  return handle<T>(res);
}

export interface Health {
  ok: boolean;
  google: boolean;
  codeRequired: boolean;
  codeOk: boolean;
}

export async function apiHealth(): Promise<Health> {
  let res: Response;
  try {
    res = await fetch('/api/health', { headers: headers() });
  } catch {
    throw new ApiError('network', 'network error');
  }
  return handle<Health>(res);
}
