// Builds the dictionary files that the app downloads on demand:
//   public/dict/<version>/i/<n>.json  key (spelling or reading) -> headwords
//   public/dict/<version>/e/<n>.json  headword -> entry
//   public/dict/<version>/k/<n>.json  kanji -> info
//   public/dict/<version>/s/<n>.json  kanji -> strokes and components (KanjiVG)
//   public/dict/<version>/x/<n>.json  kanji -> common words that use it, kanji that contain it
//   public/dict/<version>/kanji-list.json  the jōyō, jinmeiyō and JLPT kanji, for search
// and src/generated/dictMeta.json (version, shard counts) and src/generated/radicals.json.
//
// Sources (see ATTRIBUTION.md): @langle/ja and @langle/ja-en (JMdict, Wiktionary; CC BY-SA 4.0),
// kanjidic2-json (KANJIDIC2, CC BY-SA 4.0; its JLPT field holds the N5–N1 levels),
// data/kanjivg.json.gz (KanjiVG, CC BY-SA 3.0), kyujitai (old and new forms, MIT) and
// @johnmorrisdotca/bushu (Japanese radical names from Kanji alive, CC BY 4.0).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { fnv1a } from './hash.mjs';

const FORMAT = 3; // bump when the shard format changes
const N_IDX = 256;
const N_ENT = 256;
const N_KANJI = 64;
const N_STROKES = 128;
const N_EXTRAS = 64;
const MAX_SENSES = 8;
const MAX_WORDS_PER_KANJI = 16;
const MAX_CONTAINING = 30;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NM = path.join(ROOT, 'node_modules');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

function pkg(name) {
  const dir = path.join(NM, name);
  if (!existsSync(dir)) throw new Error(`Missing ${name}: run npm install`);
  return { dir, version: readJson(path.join(dir, 'package.json')).version };
}

function loadShards(dir, index) {
  const out = {};
  const files = index.shards ? index.shards.map((s) => s.file) : index.files ?? index;
  for (const f of files) Object.assign(out, readJson(path.join(dir, typeof f === 'string' ? f : f.file)));
  return out;
}

const ja = pkg('@langle/ja');
const en = pkg('@langle/ja-en');
const kd = pkg('kanjidic2-json');
const kyu = pkg('kyujitai');
const bushu = pkg('@johnmorrisdotca/bushu');
const kvgFile = path.join(ROOT, 'data', 'kanjivg.json.gz');
const kvg = JSON.parse(gunzipSync(readFileSync(kvgFile)).toString('utf8'));
const radicalNames = (await import(pathToFileURL(path.join(bushu.dir, 'dist', 'data', 'names.data.js')).href)).RADICAL_NAMES.names;
const kyujiPairs = readJson(path.join(kyu.dir, 'data', 'kyujitai.json')).kyuji;

const entries = loadShards(path.join(ja.dir, 'entries'), readJson(path.join(ja.dir, 'entries', 'index.json')));
const spellings = loadShards(path.join(ja.dir, 'spellings'), readJson(path.join(ja.dir, 'spellings', 'index.json')));
const meanings = loadShards(en.dir, readJson(path.join(en.dir, 'index.json')));
const freqList = readJson(path.join(ja.dir, 'freq.json'));
const kanjiList = readJson(path.join(kd.dir, 'KANJIS.json'));

const rank = new Map();
freqList.forEach((w, i) => {
  if (!rank.has(w)) rank.set(w, i + 1);
});

const version =
  'v' +
  createHash('sha1')
    .update(
      `${FORMAT}|${ja.version}|${en.version}|${kd.version}|${kvg.commit}|${kyu.version}|${bushu.version}|${N_IDX}|${N_ENT}|${N_KANJI}|${N_STROKES}|${N_EXTRAS}`,
    )
    .digest('hex')
    .slice(0, 10);

const outDir = path.join(ROOT, 'public', 'dict');
rmSync(outDir, { recursive: true, force: true });
const verDir = path.join(outDir, version);
for (const d of ['i', 'e', 'k', 's', 'x']) mkdirSync(path.join(verDir, d), { recursive: true });

// Entries and index
const idx = Array.from({ length: N_IDX }, () => new Map());
const ent = Array.from({ length: N_ENT }, () => ({}));
const addKey = (key, hw) => {
  if (!key) return;
  const shard = idx[fnv1a(key) % N_IDX];
  let set = shard.get(key);
  if (!set) shard.set(key, (set = new Set()));
  set.add(hw);
};

let entryCount = 0;
for (const [hw, e] of Object.entries(entries)) {
  const [variants = [], , readings = [], pos = [], id = 0] = e;
  const senses = (meanings[hw] ?? []).slice(0, MAX_SENSES);
  if (!senses.length) continue;
  ent[fnv1a(hw) % N_ENT][hw] = [variants, readings, pos, senses, rank.get(hw) ?? rank.get(variants[0]) ?? 0, id];
  entryCount++;
  addKey(hw, hw);
  const paren = /^(.+?)（(.+)）$/.exec(hw);
  if (paren) {
    addKey(paren[1], hw);
    addKey(paren[2], hw);
  }
  for (const v of variants) addKey(v, hw);
  for (const r of readings) addKey(r, hw);
}
for (const [alias, hws] of Object.entries(spellings)) {
  for (const hw of hws) if (entries[hw] && meanings[hw]) addKey(alias, hw);
}

let keyCount = 0;
let bytes = 0;
idx.forEach((m, n) => {
  const obj = {};
  for (const [k, set] of m) {
    obj[k] = [...set];
    keyCount++;
  }
  const s = JSON.stringify(obj);
  bytes += s.length;
  writeFileSync(path.join(verDir, 'i', `${n}.json`), s);
});
ent.forEach((obj, n) => {
  const s = JSON.stringify(obj);
  bytes += s.length;
  writeFileSync(path.join(verDir, 'e', `${n}.json`), s);
});

mkdirSync(path.join(ROOT, 'src', 'generated'), { recursive: true });

// Kanji: forms (old ⇄ new), variants, then the info shards
const isKanjiChar = (ch) => /\p{Script=Han}/u.test(ch);
const oldForms = new Map(); // new form -> old forms
const newForms = new Map(); // old form -> new forms
const push = (map, k, v) => {
  const list = map.get(k) ?? [];
  if (!list.includes(v)) list.push(v);
  map.set(k, list);
};
for (const [nu, old] of kyujiPairs) {
  if (!old || !nu || old === nu || old.length > 2 || nu.length > 2) continue;
  push(oldForms, nu, old);
  push(newForms, old, nu);
}
const euc = new TextDecoder('euc-jp');
function variantChar(v) {
  try {
    if (v.type === 'ucs') return String.fromCodePoint(parseInt(v.value, 16));
    const [, row, cell] = v.value.split('-').map(Number);
    if (v.type === 'jis208') return euc.decode(new Uint8Array([0xa0 + row, 0xa0 + cell]));
    if (v.type === 'jis212') return euc.decode(new Uint8Array([0x8f, 0xa0 + row, 0xa0 + cell]));
  } catch {
    /* unknown code */
  }
  return null;
}

const kanjiInfo = new Map();
for (const k of kanjiList) if (k.literal) kanjiInfo.set(k.literal, k);

const kan = Array.from({ length: N_KANJI }, () => ({}));
let kanjiCount = 0;
for (const k of kanjiList) {
  const ch = k.literal;
  if (!ch) continue;
  const r = k.readings ?? {};
  const m = k.meanings ?? {};
  const olds = oldForms.get(ch) ?? [];
  const news = newForms.get(ch) ?? [];
  const variants = [];
  for (const v of k.variants ?? []) {
    const c = variantChar(v);
    if (c && c !== ch && c !== '\ufffd' && isKanjiChar(c) && !olds.includes(c) && !news.includes(c) && !variants.includes(c)) variants.push(c);
  }
  kan[ch.codePointAt(0) % N_KANJI][ch] = [
    k.strokeCounts?.[0] ?? 0,
    k.grade ?? 0,
    k.jlpt ?? 0,
    k.freq ?? 0,
    r.ja_on ?? [],
    r.ja_kun ?? [],
    m.en ?? [],
    m.es ?? [],
    m.pt ?? [],
    k.radicals?.classical ?? 0,
    (k.nanoris ?? []).slice(0, 6),
    olds,
    news,
    variants.slice(0, 6),
  ];
  kanjiCount++;
}
kan.forEach((obj, n) => {
  const s = JSON.stringify(obj);
  bytes += s.length;
  writeFileSync(path.join(verDir, 'k', `${n}.json`), s);
});

// Strokes and components (KanjiVG)
const strokeShards = Array.from({ length: N_STROKES }, () => ({}));
const containing = new Map(); // element -> kanji that contain it
const walkElements = (nodes, out) => {
  for (const n of nodes ?? []) {
    out.add(n.e);
    if (n.o) out.add(n.o);
    walkElements(n.c, out);
  }
  return out;
};
let strokeCount = 0;
for (const [ch, v] of Object.entries(kvg.data)) {
  strokeShards[ch.codePointAt(0) % N_STROKES][ch] = v;
  strokeCount++;
  if (!isKanjiChar(ch)) continue;
  for (const e of walkElements(v.t, new Set())) if (e !== ch) push(containing, e, ch);
}
strokeShards.forEach((obj, n) => {
  const s = JSON.stringify(obj);
  bytes += s.length;
  writeFileSync(path.join(verDir, 's', `${n}.json`), s);
});

// Words that use each kanji, most frequent first
const freqOf = (ch) => kanjiInfo.get(ch)?.freq || 9999;
const wordsByKanji = new Map();
for (const shard of ent) {
  for (const [hw, e] of Object.entries(shard)) {
    const paren = /^(.+?)（(.+)）$/.exec(hw);
    const spelling = paren ? paren[2] : hw;
    const kanjiInWord = [...new Set([...spelling].filter(isKanjiChar))];
    if (!kanjiInWord.length) continue;
    const [, readings, , senses, r] = e;
    const gloss = (senses[0]?.[1] ?? '').split('; ').slice(0, 2).join('; ');
    const row = [spelling, readings[0] ?? '', gloss.length > 48 ? gloss.slice(0, 47) + '…' : gloss, r || 999999];
    for (const ch of kanjiInWord) push(wordsByKanji, ch, row);
  }
}
const extras = Array.from({ length: N_EXTRAS }, () => ({}));
const extraChars = new Set([...wordsByKanji.keys(), ...containing.keys()]);
for (const ch of extraChars) {
  const words = (wordsByKanji.get(ch) ?? [])
    .sort((a, b) => a[3] - b[3] || a[0].length - b[0].length)
    .slice(0, MAX_WORDS_PER_KANJI)
    .map(([w, rd, g]) => [w, rd, g]);
  const cont = (containing.get(ch) ?? []).sort((a, b) => freqOf(a) - freqOf(b)).slice(0, MAX_CONTAINING);
  const rec = {};
  if (words.length) rec.w = words;
  if (cont.length) rec.c = cont;
  extras[ch.codePointAt(0) % N_EXTRAS][ch] = rec;
}
extras.forEach((obj, n) => {
  const s = JSON.stringify(obj);
  bytes += s.length;
  writeFileSync(path.join(verDir, 'x', `${n}.json`), s);
});

// Kanji list for search and browsing: jōyō, jinmeiyō and JLPT kanji
const short = (list = []) => list.slice(0, 3).join('; ');
const list = [];
for (const k of kanjiList) {
  if (!k.literal || !(k.grade || k.jlpt)) continue;
  const r = k.readings ?? {};
  const m = k.meanings ?? {};
  list.push([
    k.literal,
    k.jlpt ?? 0,
    k.grade ?? 0,
    k.freq ?? 0,
    k.strokeCounts?.[0] ?? 0,
    short(m.en),
    short(m.es),
    short(m.pt),
    (r.ja_on ?? []).slice(0, 3).join('、'),
    (r.ja_kun ?? []).slice(0, 3).join('、'),
  ]);
}
list.sort((a, b) => (a[3] || 9999) - (b[3] || 9999) || a[4] - b[4]);
const listJson = JSON.stringify(list);
bytes += listJson.length;
writeFileSync(path.join(verDir, 'kanji-list.json'), listJson);

// Radicals: the 214 classical radicals and the names of radical forms
const STAND_IN = {
  亻: '化', '𠆢': '个', 丷: '并', 刂: '刈', 辶: '込', '⻌': '込', '⻍': '込', '⺌': '尚', '⺍': '尚', 忄: '忙', 扌: '扎',
  氵: '汁', 犭: '犯', 艹: '艾', '⺾': '艾', 耂: '老', 灬: '杰', 礻: '礼', 疒: '疔', 禸: '禹', 衤: '初', 罒: '買',
  '⺲': '買', '⺕': 'ヨ', 彐: 'ヨ', 丨: '｜', 丿: 'ノ', 八: 'ハ', '⻖': '阡', '⻏': '邦', 齒: '歯', 覀: '西', 己: '已',
  巳: '已', 麥: '麦', 龍: '竜', 攴: '攵', 艸: '艾', 戶: '戸', '⻞': '食',
};
const formNames = {};
for (const [key, v] of Object.entries(radicalNames)) formNames[key] = [v.name, v.meaning, v.kangxi];
for (const [form, key] of Object.entries(STAND_IN)) if (radicalNames[key]) formNames[form] = formNames[key];
// 阝 is こざとへん on the left (from 阜) and おおざと on the right (from 邑)
if (radicalNames['阡']) formNames['阝:阜'] = formNames['阡'];
if (radicalNames['邦']) formNames['阝:邑'] = formNames['邦'];
const radicals = {};
for (let n = 1; n <= 214; n++) {
  const ch = String.fromCodePoint(0x2f00 + n - 1).normalize('NFKC');
  const named = Object.entries(radicalNames).find(([key, v]) => v.kangxi === n && key === ch) ??
    Object.entries(radicalNames).find(([, v]) => v.kangxi === n && !v.position) ??
    Object.entries(radicalNames).find(([, v]) => v.kangxi === n);
  radicals[n] = [ch, named?.[1].name ?? '', named?.[1].meaning ?? ''];
}
writeFileSync(
  path.join(ROOT, 'src', 'generated', 'radicals.json'),
  JSON.stringify({ radicals, forms: formNames }) + '\n',
);

const meta = {
  version,
  format: FORMAT,
  nIdx: N_IDX,
  nEnt: N_ENT,
  nKanji: N_KANJI,
  nStrokes: N_STROKES,
  nExtras: N_EXTRAS,
  counts: { entries: entryCount, keys: keyCount, kanji: kanjiCount, strokes: strokeCount, kanjiList: list.length },
  sources: {
    '@langle/ja': ja.version,
    '@langle/ja-en': en.version,
    'kanjidic2-json': kd.version,
    kanjivg: kvg.commit.slice(0, 7),
    kyujitai: kyu.version,
    '@johnmorrisdotca/bushu': bushu.version,
  },
};
writeFileSync(path.join(ROOT, 'src', 'generated', 'dictMeta.json'), JSON.stringify(meta, null, 2) + '\n');
console.log(
  `dict ${version}: ${entryCount} entries, ${keyCount} keys, ${kanjiCount} kanji, ${strokeCount} stroke sets, ` +
    `${list.length} listed kanji, ${(bytes / 1e6).toFixed(1)} MB in ${N_IDX + N_ENT + N_KANJI + N_STROKES + N_EXTRAS + 1} files`,
);
