# Shiori 栞

Leer y estudiar japonés desde fotos. Sacás una foto de una página, Shiori lee el texto (Cloud Vision), separa la furigana impresa, y te deja leer la página con furigana, tocar cada palabra para ver su significado, resaltar, traducir oraciones y mandar palabras y frases a un repaso espaciado (FSRS).

Cada kanji tiene su página: orden de trazos animado, lecturas on y kun, radical con su nombre japonés, componentes (cuál da el sonido), nivel JLPT N5–N1, lista oficial (jōyō por grado, jinmeiyō o fuera de las listas), frecuencia, forma antigua y palabras comunes que lo usan. Se practica la escritura con el dedo, calcando o de memoria, y cada trazo se corrige en su lugar, dirección y orden. En el repaso hay tarjetas de kanji (significado y lecturas), de escritura de memoria y de composición (elegir los kanji de una palabra que ya conocés).

La interfaz está en español, inglés y portugués. Es una PWA: se instala en el iPhone desde Safari (Compartir → «Agregar a inicio») y funciona sin conexión salvo para leer fotos nuevas y traducir.

**App:** https://shiori-pi-one.vercel.app

### Instalar en el iPhone

1. Abrí la dirección en **Safari** (no en Chrome).
2. Tocá **Compartir** → **Agregar a inicio** → **Agregar**.
3. Abrí Shiori desde el ícono y cargá el código de acceso en **Ajustes → Conexión**. La app instalada guarda sus datos aparte de Safari, así que el código se carga dentro de la app.

## Cómo funciona

| Parte | Dónde corre | Qué usa |
| --- | --- | --- |
| Interfaz | navegador (PWA) | Vite + React 19 + TypeScript, HashRouter, vite-plugin-pwa |
| Datos del usuario | navegador | IndexedDB (Dexie): materiales, páginas, fotos, palabras, tarjetas, resaltados |
| OCR | `/api/ocr` (Vercel Function) | Cloud Vision `DOCUMENT_TEXT_DETECTION` |
| Furigana impresa y orden | navegador | `src/ocr/analyze.ts`: tamaño y posición de cada símbolo |
| Palabras y lecturas | navegador (Web Worker) | kuromoji.js + IPADIC |
| Diccionario | archivos estáticos | subconjunto de JMdict (Langle) y KANJIDIC2, partidos en archivos JSON |
| Trazos y componentes | archivos estáticos | KanjiVG (`data/kanjivg.json.gz`, generado con `scripts/extract-kanjivg.mjs`) |
| Corrección de trazos | navegador | `src/kanji/match.ts`: posición, dirección, largo y orden de cada trazo |
| Traducción | `/api/translate` (Vercel Function) | Cloud Translation v2 (Basic) |
| Repaso | navegador | ts-fsrs |

La clave de Google nunca llega al navegador: las funciones de `/api` la leen de las variables de entorno y piden un código de acceso (`x-shiori-code`) para que nadie más la use.

## Variables de entorno (Vercel)

| Variable | Para qué |
| --- | --- |
| `GOOGLE_API_KEY` | Clave de Google Cloud restringida a Cloud Vision API y Cloud Translation API |
| `SHIORI_ACCESS_CODE` | Código que la app manda en cada pedido; se carga en Ajustes de la app |

Sin `SHIORI_ACCESS_CODE` el servidor rechaza todos los pedidos.

## Costos y límites

- Cloud Vision: las primeras 1.000 fotos por mes son gratis. La app permite 30 fotos por día en cada dispositivo (`src/lib/usage.ts`).
- Cloud Translation: los primeros 500.000 caracteres por mes son gratis. En el proyecto de Google Cloud conviene poner una cuota diaria de caracteres (este proyecto usa 15.000 por día).
- Un presupuesto con alertas por mail en Facturación avisa si algo se pasa.

## Desarrollo

Requiere Node 22.

```bash
npm install
npm run dev        # genera el diccionario y abre Vite en http://localhost:5173
npm test           # pruebas unitarias e integración (Vitest)
npm run build      # diccionario + chequeo de tipos + build de producción
npm run test:e2e   # pruebas en navegador (Playwright, iPhone emulado; usa el Chrome del sistema si existe)
```

`npm run data` genera `public/dict/` y `public/kuromoji/` a partir de los paquetes de npm; no se suben al repo.

Las funciones de `/api` no corren con `vite dev`; las pruebas de navegador las simulan. Para probarlas de verdad hace falta desplegar (o `vercel dev`).

## Estructura

```
api/              Vercel Functions: ocr, translate, health
scripts/          generación del diccionario y de los íconos
src/ocr/          preparación de la foto y análisis de la respuesta de Vision
src/nlp/          kuromoji en un worker, palabras para mostrar, furigana impresa
src/dict/         búsqueda en el diccionario partido
src/kanji/        datos de kanji, trazos, corrección de escritura, búsqueda y ejercicio de composición
data/             KanjiVG reducido (trazos y componentes), se sube al repo
src/db/           IndexedDB, operaciones y copia de seguridad
src/srs/          planificador FSRS
src/screens/      pantallas
tests/            Vitest (con páginas sintéticas con furigana)
e2e/              Playwright
```

## Licencias

Los datos del diccionario se distribuyen bajo CC BY-SA 4.0; ver [ATTRIBUTION.md](ATTRIBUTION.md).
