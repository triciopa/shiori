import { accessStatus, googleKey, json } from '../src/server/http.js';

/** Tells the app whether the server is set up and whether its access code is right. */
export function handleHealth(request: Request): Response {
  const { configured, ok } = accessStatus(request);
  return json({ ok: true, google: !!googleKey(), codeRequired: configured, codeOk: ok });
}

export default {
  fetch: (request: Request) => handleHealth(request),
};
