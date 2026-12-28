import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { compactVision } from '../src/shared/vision';
import { load, visionResponse } from '../tests/fixtures/vision';

const CODE = 'prueba-123';
const SHOTS = 'test-results/screens';
mkdirSync(SHOTS, { recursive: true });

const vertical = load('vertical');
const horizontal = load('horizontal');

interface Calls {
  ocr: number;
  translate: string[][];
}

/** Stands in for the Vercel functions (Google APIs) and blocks external fonts. */
async function mockServer(page: Page, ocrFixture = vertical, doubtfulIndex = 12): Promise<Calls> {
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

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/fonts\.g|ERR_FAILED|net::/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/** Taps the word whose text (without its furigana) starts with `start`. */
async function tapWord(page: Page, start: string) {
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
async function expectNoHorizontalOverflow(page: Page) {
  const { doc, vw } = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: window.visualViewport?.width ?? innerWidth }));
  expect(doc, 'page wider than the screen').toBeLessThanOrEqual(Math.ceil(vw));
}

/** A link in the bottom tab bar. */
const tab = (page: Page, name: RegExp | string) => page.getByRole('navigation', { name: 'main' }).getByRole('link', { name });

const shot = async (page: Page, name: string) => {
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

test.describe.configure({ mode: 'serial' });

test('first run: set the code, paste a page, read, look up, review', async ({ page }) => {
  const errors = watchErrors(page);
  const calls = await mockServer(page);

  await page.goto('/');
  await expect(page.getByText('Tu biblioteca está vacía')).toBeVisible();
  await expect(page.getByText('Para leer fotos, primero carga el código de acceso.')).toBeVisible();
  await shot(page, '01-library-empty');

  // Settings: access code
  await page.getByRole('link', { name: 'Ir a Ajustes' }).click();
  await page.locator('input[type=password]').fill('mal');
  await page.getByRole('button', { name: 'Guardar y probar' }).click();
  await expect(page.getByText('El código no coincide con el del servidor.')).toBeVisible();
  await page.locator('input[type=password]').fill(CODE);
  await page.getByRole('button', { name: 'Guardar y probar' }).click();
  await expect(page.getByText('Todo listo: el servidor responde y el código es correcto.')).toBeVisible();
  await shot(page, '02-settings');

  // Paste a page into a new material
  await tab(page, 'Nueva página').click();
  await page.getByRole('button', { name: 'Pegar texto' }).click();
  await page.getByPlaceholder('Ej.: Genki II, 戸隠の忍者…').fill('Togakushi');
  await page.locator('textarea').fill(vertical.gt);
  await page.getByRole('radio', { name: 'Vertical' }).click();
  await shot(page, '03-paste');
  await page.getByRole('button', { name: 'Guardar y leer' }).click();

  await expect(page).toHaveURL(/#\/p\/\d+/, { timeout: 60_000 });
  const reader = page.locator('.reader.vertical');
  await expect(reader).toBeVisible();
  await expect(reader.locator('.w').first()).toBeVisible({ timeout: 60_000 });
  expect(await reader.locator('.w').count()).toBeGreaterThan(40);
  await expect(reader.locator('rt', { hasText: 'ながの' }).first()).toBeAttached();
  await shot(page, '04-reader-vertical');

  // Tap 杉 (start of 杉並木): the compound is found
  await tapWord(page, '杉');
  const sheet = page.getByRole('dialog');
  await expect(sheet.locator('.word-head .word')).toHaveText('杉並木');
  await expect(sheet.getByText(/avenue of cedars/)).toBeVisible();
  await shot(page, '05-word-sheet');

  // Kanji info in Spanish when available
  await sheet.locator('.kanji-chip', { hasText: '杉' }).click();
  await expect(sheet.getByText(/trazos/)).toBeVisible();

  // Translate the sentence (mocked), highlight, add to review
  await sheet.getByRole('button', { name: 'Traducir oración' }).click();
  await expect(sheet.getByText(/^\[es\] 杉並木の参道は静/)).toBeVisible();
  await sheet.getByRole('button', { name: 'Amarillo: vocabulario' }).click();
  await sheet.getByRole('button', { name: 'Agregar al repaso' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Agregada al repaso' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'En repaso' })).toBeVisible();
  expect(calls.translate).toEqual([['杉並木の参道は静かで、鳥の声しか聞こえません。']]);

  // Close the sheet; the highlight and the learning mark stay on the page
  await page.locator('.sheet-backdrop').click({ position: { x: 10, y: 10 } });
  await expect(sheet).toBeHidden();
  await expect(reader.locator('.hl-y').first()).toBeVisible();

  // A second word: inflected verb, marked as known
  await tapWord(page, '乗りました');
  await expect(sheet.locator('.word-head .word')).toHaveText('乗りました');
  await expect(sheet.getByText(/get on|ride/).first()).toBeVisible();
  await sheet.getByRole('button', { name: 'Ya la sé' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Marcada como sabida' })).toBeVisible();
  await page.locator('.sheet-backdrop').click({ position: { x: 10, y: 10 } });

  // Review tab shows one due card
  const reviewTab = tab(page, /Repaso/);
  await expect(reviewTab.locator('.count')).toHaveText('1');
  await reviewTab.click();
  await expect(page.locator('.review-card .front')).toHaveText('杉並木');
  await shot(page, '06-review-front');
  await page.getByRole('button', { name: 'Mostrar respuesta' }).click();
  await expect(page.getByText(/avenue of cedars/)).toBeVisible();
  await shot(page, '07-review-back');
  await page.locator('.grades button.good').click();
  await expect(page.getByText('Listo: repasaste 1 tarjeta')).toBeVisible();
  await expect(reviewTab.locator('.count')).toHaveCount(0);

  // Vocabulary
  await tab(page, /Vocabulario/).click();
  await expect(page.getByText('杉並木').first()).toBeVisible();
  await page.getByRole('button', { name: 'Sabidas' }).click();
  await expect(page.getByText('乗る').first()).toBeVisible();
  await shot(page, '08-vocab');

  // Library: continue reading and material page
  await tab(page, /Biblioteca/).click();
  await expect(page.getByText('Seguir leyendo')).toBeVisible();
  await expect(page.getByText('Togakushi').first()).toBeVisible();
  await shot(page, '09-library');

  // Language switch
  await tab(page, /Ajustes/).click();
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(tab(page, /Library/)).toBeVisible();
  await expect(page.getByText('Access code')).toBeVisible();
  await page.getByRole('radio', { name: 'Português' }).click();
  await expect(tab(page, /Biblioteca/)).toBeVisible();
  await expect(page.getByText('Código de acesso')).toBeVisible();
  await page.getByRole('radio', { name: 'Español' }).click();

  expect(errors).toEqual([]);
});

test('photo: OCR with furigana, low-confidence marks, horizontal and vertical reading', async ({ page, context }) => {
  await context.addInitScript((code) => localStorage.setItem('shiori.settings', JSON.stringify({ accessCode: code })), CODE);
  const errors = watchErrors(page);
  const calls = await mockServer(page);

  await page.goto('/#/capture');
  await expect(page.getByRole('button', { name: 'Sacar foto' })).toBeVisible();
  await expect(page.getByText('Te quedan 30 fotos hoy')).toBeVisible();
  await page.getByPlaceholder('Ej.: Genki II, 戸隠の忍者…').fill('Foto vertical');
  await shot(page, '10-capture');

  // The gallery input (no capture attribute) receives the photo
  await page.locator('input[type=file]:not([capture])').setInputFiles('tests/fixtures/page-vertical.jpg');
  await expect(page.getByText('Texto leído')).toBeVisible();
  expect(calls.ocr).toBe(1);
  await expect(page.getByText('Texto vertical')).toBeVisible();
  await expect(page.getByText('Se quitaron 50 caracteres de furigana')).toBeVisible();
  await expect(page.getByText('1 carácter dudoso')).toBeVisible();
  await expect(page.locator('.preview-text mark')).toHaveText(vertical.gt[12]);
  await expect(page.locator('.preview-text')).toHaveText(vertical.gt);
  await shot(page, '11-ocr-review');

  // Correct one character before saving: marks before the edit survive
  await page.getByRole('button', { name: 'Corregir' }).click();
  await page.locator('textarea').fill(vertical.gt.replace('帰りに', '帰りには'));
  await page.getByRole('button', { name: 'Vista previa' }).click();
  await expect(page.locator('.preview-text mark')).toHaveCount(1);
  await page.getByRole('button', { name: 'Guardar y leer' }).click();

  await expect(page).toHaveURL(/#\/p\/\d+/, { timeout: 60_000 });
  const reader = page.locator('.reader.vertical');
  await expect(reader.locator('.w').first()).toBeVisible({ timeout: 60_000 });
  // printed furigana is used, also where it joins tokens
  for (const r of ['すぎなみき', 'おくしゃ', 'にんじゃ', 'そば']) await expect(reader.locator('rt', { hasText: r }).first()).toBeAttached();
  await tapWord(page, '奥社');
  await expect(page.getByRole('dialog').getByText(/rear shrine/)).toBeVisible();
  await shot(page, '12-reader-photo');
  await page.locator('.sheet-backdrop').click({ position: { x: 10, y: 10 } });

  // View options: horizontal, furigana off, bigger text
  await page.getByRole('button', { name: 'Vista' }).click();
  await page.getByRole('radio', { name: 'Horizontal' }).click();
  await page.getByRole('radio', { name: 'Ninguna' }).click();
  await page.locator('.sheet-backdrop').click({ position: { x: 10, y: 10 } });
  await expect(page.locator('.reader.vertical')).toHaveCount(0);
  await expect(page.locator('.reader rt')).toHaveCount(0);
  await shot(page, '13-reader-horizontal');

  // The photo is kept and can be shown
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.getByRole('button', { name: 'Ver la foto original' }).click();
  await expect(page.locator('.sheet img.photo-full')).toBeVisible();
  await page.locator('.sheet-backdrop').click({ position: { x: 10, y: 10 } });

  // Next page button goes to capture for the same material
  await page.getByRole('link', { name: 'Siguiente página' }).click();
  await expect(page.getByText('Te quedan 29 fotos hoy')).toBeVisible();

  expect(errors).toEqual([]);
});

test('horizontal photo and errors from the server', async ({ page, context }) => {
  await context.addInitScript((code) => localStorage.setItem('shiori.settings', JSON.stringify({ accessCode: code })), CODE);
  const errors = watchErrors(page);
  await mockServer(page, horizontal, 3);
  await page.goto('/#/capture');
  await page.locator('input[type=file]:not([capture])').setInputFiles('tests/fixtures/page-vertical.jpg');
  await expect(page.getByText('Texto horizontal')).toBeVisible();
  await expect(page.getByText('Se quitaron 30 caracteres de furigana')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar y leer' }).click();
  await expect(page.locator('.reader:not(.vertical) .w').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.reader rt', { hasText: 'にちようび' }).first()).toBeAttached();

  // Quota error from Google is explained
  await page.route('**/api/ocr', (r) => r.fulfill({ status: 429, json: { error: 'quota', message: 'Quota exceeded' } }));
  await page.goto('/#/capture');
  await page.locator('input[type=file]:not([capture])').setInputFiles('tests/fixtures/page-vertical.jpg');
  await expect(page.getByRole('alert')).toContainText('Se alcanzó el límite de uso de Google');

  // Wrong code: link to settings
  await page.route('**/api/ocr', (r) => r.fulfill({ status: 401, json: { error: 'auth', message: 'wrong' } }));
  await page.locator('input[type=file]:not([capture])').setInputFiles('tests/fixtures/page-vertical.jpg');
  await expect(page.getByRole('alert')).toContainText('El código de acceso no es correcto');
  await expect(page.getByRole('alert').getByRole('link', { name: 'Abrir Ajustes' })).toBeVisible();

  // Offline
  await page.route('**/api/ocr', (r) => r.abort('internetdisconnected'));
  await page.locator('input[type=file]:not([capture])').setInputFiles('tests/fixtures/page-vertical.jpg');
  await expect(page.getByRole('alert')).toContainText('No hay conexión');
  await shot(page, '14-capture-error');

  expect(errors.filter((e) => !/status of (401|429)|Failed to load resource/.test(e))).toEqual([]);
});

test('daily photo limit', async ({ page, context }) => {
  await context.addInitScript((code) => {
    localStorage.setItem('shiori.settings', JSON.stringify({ accessCode: code }));
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    localStorage.setItem('shiori.ocrUsage', JSON.stringify({ day, count: 30 }));
  }, CODE);
  await mockServer(page);
  await page.goto('/#/capture');
  await expect(page.getByText('Te quedan 0 fotos hoy')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sacar foto' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Pegar texto' })).toBeEnabled();
});

test('backup: export and import', async ({ page, context }) => {
  await context.addInitScript((code) => localStorage.setItem('shiori.settings', JSON.stringify({ accessCode: code })), CODE);
  await mockServer(page);
  await page.goto('/#/capture?paste=1');
  await page.getByPlaceholder('Ej.: Genki II, 戸隠の忍者…').fill('Copia');
  await page.locator('textarea').fill('今日はいい天気ですね。');
  await page.getByRole('button', { name: 'Guardar y leer' }).click();
  await expect(page.locator('.reader .w').first()).toBeVisible({ timeout: 60_000 });

  await tab(page, /Ajustes/).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar copia' }).click()]);
  const file = `test-results/${download.suggestedFilename()}`;
  await download.saveAs(file);
  expect(download.suggestedFilename()).toMatch(/^shiori-.*\.json$/);

  // wipe the database and import the copy
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('shiori');
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  });
  await page.reload();
  await tab(page, /Biblioteca/).click();
  await expect(page.getByText('Tu biblioteca está vacía')).toBeVisible();
  await tab(page, /Ajustes/).click();
  await page.locator('input[type=file][accept*=json]').setInputFiles(file);
  await page.getByRole('button', { name: 'Importar copia' }).last().click();
  await expect(page.getByText('Copia importada (páginas: 1, palabras: 0)')).toBeVisible();
  await tab(page, /Biblioteca/).click();
  await expect(page.getByText('Copia').first()).toBeVisible();
});

test('installable PWA: manifest, icons and service worker', async ({ page, request }) => {
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: '' }));
  await page.goto('/');
  const manifestHref = await page.locator('link[rel=manifest]').getAttribute('href');
  expect(manifestHref).toBeTruthy();
  const manifest = await (await request.get(manifestHref!)).json();
  expect(manifest).toMatchObject({ name: 'Shiori — leer japonés', short_name: 'Shiori', display: 'standalone', start_url: '/' });
  for (const icon of manifest.icons) expect((await request.get(icon.src)).status()).toBe(200);
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  const touch = await page.locator('link[rel=apple-touch-icon]').getAttribute('href');
  const touchRes = await request.get(touch!);
  expect(touchRes.status()).toBe(200);
  expect(touchRes.headers()['content-type']).toContain('image/png');
  await expect(page.locator('meta[name=apple-mobile-web-app-capable]')).toHaveAttribute('content', 'yes');
  const swState = await page.evaluate(async () => {
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 15000))]);
    const sw = reg?.active;
    if (!sw) return 'timeout';
    if (sw.state !== 'activated') await new Promise((r) => sw.addEventListener('statechange', () => sw.state === 'activated' && r(null)));
    return sw.state;
  });
  expect(swState).toBe('activated');
  // the app shell works offline once the service worker is active
  await page.reload();
  await page.context().setOffline(true);
  await page.reload();
  await expect(tab(page, /Biblioteca/)).toBeVisible();
  await page.context().setOffline(false);
});
