import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { samplePath } from '../src/kanji/path';
import { mockServer, shot, tab, tapWord, watchErrors } from './helpers';

const kvg = JSON.parse(gunzipSync(readFileSync('data/kanjivg.json.gz')).toString('utf8')).data as Record<string, { s: string[] }>;

/** Draws a KanjiVG stroke on the writing pad with the mouse (pointer events). */
async function drawStroke(page: Page, pad: Locator, d: string, offset = { x: 0, y: 0 }) {
  const box = (await pad.boundingBox())!;
  const pts = samplePath(d, 14).map((p) => ({
    x: box.x + ((p.x + offset.x) / 109) * box.width,
    y: box.y + ((p.y + offset.y) / 109) * box.height,
  }));
  await page.mouse.move(pts[0].x, pts[0].y);
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(p.x, p.y);
  await page.mouse.up();
}

async function writeKanji(page: Page, pad: Locator, ch: string) {
  for (const d of kvg[ch].s) await drawStroke(page, pad, d);
}

/** Makes every card of a kind due now (stands in for waiting a day). */
async function makeDue(page: Page, kind: string) {
  await page.evaluate(async (kind) => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const r = indexedDB.open('shiori');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('cards', 'readwrite');
      const req = tx.objectStore('cards').openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return;
        const v = c.value;
        if (v.kind === kind) {
          v.due = new Date(Date.now() - 60_000);
          v.fsrs = { ...v.fsrs, due: v.due };
          c.update(v);
        }
        c.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, kind);
}

/** Waits until the review shows how many cards are left (the next card is on screen). */
async function waitLeft(page: Page, left: number) {
  await expect(page.getByText(left === 1 ? 'queda 1' : `quedan ${left}`, { exact: true })).toBeVisible();
}

async function pastePage(page: Page, title: string, text: string) {
  await page.goto('/#/capture?paste=1');
  await page.getByPlaceholder('Ej.: Genki II, 戸隠の忍者…').fill(title);
  await page.locator('textarea').fill(text);
  await page.getByRole('button', { name: 'Guardar y leer' }).click();
  await expect(page.locator('.reader .w').first()).toBeVisible({ timeout: 60_000 });
}

test.describe.configure({ mode: 'serial' });

test('kanji page: strokes, readings, components, words and writing practice', async ({ page }) => {
  const errors = watchErrors(page);
  await mockServer(page);
  await pastePage(page, 'Kanji', '日本語を勉強しています。');

  // from the word sheet to the kanji page
  await tapWord(page, '日本語');
  const sheet = page.getByRole('dialog');
  await expect(sheet.locator('.word-head .word')).toHaveText('日本語');
  await sheet.locator('.kanji-chip', { hasText: '語' }).click();
  await expect(sheet.getByText('JLPT N5')).toBeVisible();
  await sheet.getByRole('link', { name: /Ver kanji 語/ }).click();
  await expect(page).toHaveURL(/#\/k\/%E8%AA%9E|#\/k\/語/);

  await expect(page.locator('.topbar')).toContainText('Kanji 語');
  const hero = page.locator('.kanji-hero');
  await expect(hero.getByText('palabra, discurso, lenguaje')).toBeVisible();
  await expect(hero.getByText('JLPT N5')).toBeVisible();
  await expect(hero.getByText('Jōyō, 2.º grado escolar')).toBeVisible();
  await expect(hero.getByText('n.º 301 en frecuencia')).toBeVisible();
  await expect(hero.getByText('14 trazos')).toBeVisible();
  await expect(page.locator('.stroke-order .so-stroke')).toHaveCount(14);
  await expect(page.locator('.readings')).toContainText('ゴ');
  await expect(page.locator('.readings .okuri').first()).toHaveText('る');
  await expect(page.getByText('n.º 149 de 214')).toBeVisible();
  await shot(page, '20-kanji-page');

  // step by step
  await hero.getByRole('button', { name: 'Paso a paso' }).click();
  await expect(page.locator('.stroke-order .so-stroke')).toHaveCount(1);
  await hero.getByRole('button', { name: /Trazo 1 de 14/ }).click();
  await expect(page.locator('.stroke-order .so-stroke')).toHaveCount(2);
  await expect(page.locator('.stroke-order .so-stroke.current')).toHaveCount(1);
  await hero.getByRole('button', { name: 'Números' }).click();
  await expect(page.locator('.stroke-order .so-num')).toHaveCount(2);
  await hero.getByRole('button', { name: 'Repetir' }).click();
  await expect(page.locator('.stroke-order .so-stroke')).toHaveCount(14);

  // components: tapping 言 marks its 7 strokes
  const tree = page.locator('.component-tree');
  await expect(tree.locator('.component-char')).toHaveText(['言', '口', '吾', '五', '二', '口']);
  await expect(tree.getByText('radical')).toBeVisible();
  await expect(tree.getByText('da el sonido')).toBeVisible();
  await tree.locator('.component-main').first().click();
  await expect(page.locator('.stroke-order .so-stroke.hl')).toHaveCount(7);
  await shot(page, '21-kanji-components');

  // common words with the kanji, and one opened in a sheet
  const words = page.locator('section', { hasText: 'Palabras comunes con este kanji' });
  await expect(words.getByText('言語', { exact: true })).toBeVisible();
  await words.getByText('物語', { exact: true }).click();
  await expect(page.getByRole('dialog').getByText(/story|tale/).first()).toBeVisible();
  await expect(page.getByRole('dialog').locator('.breakdown-item')).toHaveCount(2);
  await page.locator('.sheet-backdrop').click({ position: { x: 10, y: 10 } });

  // writing practice: a wrong stroke is refused, the right ones are accepted
  await page.getByRole('button', { name: 'Practicar escritura' }).click();
  const pad = page.locator('.writing-pad');
  await pad.scrollIntoViewIfNeeded();
  await drawStroke(page, pad, kvg['語'].s[1]);
  await expect(page.locator('.writing-msg.bad')).toBeVisible();
  await expect(pad).toHaveAttribute('data-stroke', '0');
  await shot(page, '22-practice-trace');
  await writeKanji(page, pad, '語');
  // the refused stroke counts against the first one
  await expect(page.locator('.writing-msg')).toHaveText('Listo: 13 de 14 trazos al primer intento');
  await expect(pad.locator('.so-stroke.done')).toHaveCount(14);

  // from memory: no faint kanji underneath
  await page.getByRole('radio', { name: 'De memoria' }).click();
  await expect(pad.locator('.so-ghost')).toHaveCount(0);
  await writeKanji(page, pad, '語');
  await expect(page.locator('.writing-msg')).toHaveText('Listo: 14 de 14 trazos al primer intento');
  await shot(page, '23-practice-memory');

  expect(errors).toEqual([]);
});

test('review: kanji card, writing from memory and word composition', async ({ page }) => {
  const errors = watchErrors(page);
  await mockServer(page);
  await pastePage(page, 'Repaso', '日本語を勉強しています。');

  // add the word, then study its kanji 語
  await tapWord(page, '日本語');
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Agregar al repaso' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Agregada al repaso' })).toBeVisible();
  await sheet.locator('.kanji-chip', { hasText: '語' }).click();
  await sheet.getByRole('link', { name: /Ver kanji 語/ }).click();
  await page.getByRole('button', { name: 'Agregar al repaso' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Kanji agregado al repaso' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'En repaso' })).toBeVisible();
  await expect(page.getByText('Mañana también te va a tocar escribirlo de memoria.')).toBeVisible();

  // today: the word card and the kanji card
  await tab(page, /Repaso/).click();
  const card = page.locator('.review-card');
  for (let i = 0; i < 2; i++) {
    await waitLeft(page, 2 - i);
    const kind = await card.getAttribute('class');
    await page.getByRole('button', { name: 'Mostrar respuesta' }).click();
    if (kind?.includes('kind-kanji')) {
      await expect(card.getByText(/palabra/)).toBeVisible();
      await expect(card.locator('.readings')).toContainText('ゴ');
      await shot(page, '24-review-kanji');
      await page.locator('.grades button.good').click();
    } else {
      // the word card shows its kanji with their meanings; Easy graduates it at once
      await expect(card.locator('.breakdown-item')).toHaveCount(3);
      await expect(card.locator('.breakdown-item').nth(2)).toContainText('palabra');
      await shot(page, '25-review-word-breakdown');
      await page.locator('.grades button.easy').click();
    }
  }
  await expect(page.getByText(/Listo: repasaste 2 tarjetas/)).toBeVisible();

  // a day later: writing 語 from memory and composing 日本語
  await makeDue(page, 'kanji-write');
  await makeDue(page, 'compose');
  await tab(page, /Biblioteca/).click();
  await tab(page, /Repaso/).click();
  for (let i = 0; i < 2; i++) {
    await waitLeft(page, 2 - i);
    const kind = (await card.getAttribute('class')) ?? '';
    if (kind.includes('kind-kanji-write')) {
      await expect(card.getByText('Escribe el kanji', { exact: true })).toBeVisible();
      await expect(card.getByText(/palabra/)).toBeVisible();
      const pad = card.locator('.writing-pad');
      await pad.scrollIntoViewIfNeeded();
      await writeKanji(page, pad, '語');
      await expect(page.locator('.grades button.good.suggested')).toBeVisible();
      await expect(card.locator('.stroke-order')).toBeVisible();
      await shot(page, '26-review-write');
      await page.locator('.grades button.good').click();
    } else {
      expect(kind).toContain('kind-compose');
      await expect(card.getByText('Elige el kanji de cada lugar')).toBeVisible();
      await expect(card.getByText('にほんご')).toBeVisible();
      await expect(card.locator('.compose-slot')).toHaveCount(3);
      await shot(page, '27-review-compose');
      for (const answer of ['日', '本', '語']) {
        const options = card.locator('.kanji-option');
        await expect(options).toHaveCount(4);
        await options.filter({ hasText: answer }).click();
      }
      await expect(card.locator('.compose-slot.right')).toHaveCount(3);
      await expect(page.locator('.grades button.good.suggested')).toBeVisible();
      await page.locator('.grades button.good').click();
    }
  }
  await expect(page.getByText(/Listo: repasaste 2 tarjetas/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('kanji dictionary: your kanji, JLPT levels, search, old forms', async ({ page }) => {
  const errors = watchErrors(page);
  await mockServer(page);
  await page.goto('/#/vocab');
  await page.getByRole('radio', { name: /Kanji/ }).click();
  await expect(page.getByText('Todavía no hay kanji tuyos')).toBeVisible();

  await page.getByRole('button', { name: 'N5' }).click();
  await expect(page.getByText('79 kanji de nivel N5')).toBeVisible();
  await expect(page.locator('.kanji-cell')).toHaveCount(79);
  await shot(page, '28-kanji-browser');

  const search = page.getByPlaceholder('Buscar kanji: 語, かたる, palabra');
  await search.fill('agua');
  await expect(page.locator('.kanji-cell').first()).toContainText('水');
  await search.fill('かたる');
  await expect(page.locator('.kanji-cell', { hasText: '語' })).toBeVisible();
  await search.fill('国');
  await page.locator('.kanji-cell', { hasText: '国' }).click();
  await expect(page.locator('.topbar')).toContainText('Kanji 国');
  const forms = page.locator('section', { hasText: 'Formas' });
  await expect(forms.getByText('Forma antigua')).toBeVisible();
  await forms.getByRole('link', { name: '國' }).click();
  await expect(page.locator('.topbar')).toContainText('Kanji 國');
  await expect(page.getByText('Jinmeiyō (para nombres)')).toBeVisible();
  await expect(page.getByText('(este kanji es la forma antigua)')).toBeVisible();

  // radical names for reduced forms: 海 → さんずい
  await page.goto('/#/k/%E6%B5%B7');
  await expect(page.locator('.component-tree').getByText('さんずい')).toBeVisible();
  const radical = page.locator('section').filter({ has: page.locator('.section-title', { hasText: /^Radical$/ }) });
  await expect(radical.getByText('さんずい')).toBeVisible();
  await expect(radical.getByText('n.º 85 de 214')).toBeVisible();

  // marking a kanji as known shows it in "your kanji"
  await page.getByRole('button', { name: 'Ya lo sé' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Kanji marcado como sabido' })).toBeVisible();
  await tab(page, /Vocabulario/).click();
  await page.getByRole('radio', { name: /Kanji/ }).click();
  await expect(page.locator('.kanji-cell.known', { hasText: '海' })).toBeVisible();
  expect(errors).toEqual([]);
});
