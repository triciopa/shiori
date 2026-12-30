import { mkdirSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { compactVision } from '../src/shared/vision';
import { load, visionResponse } from '../tests/fixtures/vision';

export const CODE = 'prueba-123';
export const SHOTS = 'test-results/screens';
mkdirSync(SHOTS, { recursive: true });

export const vertical = load('vertical');
export const horizontal = load('horizontal');

export interface Calls {
  ocr: number;
  translate: string[][];
}

/** Stands in for the Vercel functions (Google APIs) and blocks external fonts. */
export async function mockServer(page: Page, ocrFixture = vertical, doubtfulIndex = 12): Promise<Calls> {
  const calls: Calls = { ocr: 0, translate: [] };
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('https://fonts.gstatic.com/**', (r) => r.abort());
  await page.route('**/api/health', (r) => {
    const ok = r.request().headers()['x-shiori-code'] === CODE;
    return r.fulfill({ json: { ok: true, google: true, codeRequired: true, codeOk: ok } });
  });
  await page.route('**/api/ocr', async (r) => {
    if (r.request().headers()['x-shiori-code'] !== CODE) return r.fulfill({ status: 401, json: { error: 'auth', message: 'wrong access code' } });
    const body = r.request().postDataJSON() as { image: string };
    expect(body.image.length).toBeGreaterThan(1000);
    calls.ocr++;
    const doubtful = ocrFixture.fx.glyphs.filter((g) => g.kind === 'base')[doubtfulIndex];
    const response = visionResponse(ocrFixture.fx, 'ruby-in-own-block', (g) => (g === doubtful ? 0.42 : 0.97));
    return r.fulfill({ json: { page: compactVision(response) } });
  });
  await page.route('**/api/translate', (r) => {
    const { q, target } = r.request().postDataJSON() as { q: string[]; target: string };
    calls.translate.push(q);
    return r.fulfill({ json: { translations: q.map((s) => `[${target}] ${s.slice(0, 12)}`) } });
  });
  return calls;
}

export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/fonts\.g|ERR_FAILED|net::/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/** Taps the word whose text (without its furigana) starts with `start`. */
export async function tapWord(page: Page, start: string) {
  const i = await page.locator('.reader').evaluate((root, s) => {
    for (const el of root.querySelectorAll<HTMLElement>('.w')) {
      const copy = el.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('rt').forEach((r) => r.remove());
      if ((copy.textContent ?? '').startsWith(s)) return el.dataset.i ?? null;
    }
    return null;
  }, start);
  expect(i, `word starting with ${start}`).not.toBeNull();
  await page.locator(`.reader .w[data-i="${i}"]`).click();
}

/** The page must never be wider than the phone screen (it would shift fixed bars on iPhone). */
export async function expectNoHorizontalOverflow(page: Page) {
  const { doc, vw } = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: window.visualViewport?.width ?? innerWidth }));
  expect(doc, 'page wider than the screen').toBeLessThanOrEqual(Math.ceil(vw));
}

/** A link in the bottom tab bar. */
export const tab = (page: Page, name: RegExp | string) => page.getByRole('navigation', { name: 'main' }).getByRole('link', { name });

export const shot = async (page: Page, name: string) => {
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

