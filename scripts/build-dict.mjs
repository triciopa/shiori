// Builds the dictionary files that the app downloads on demand:
//   public/dict/<version>/i/<n>.json  key (spelling or reading) -> headwords
//   public/dict/<version>/e/<n>.json  headword -> entry
//   public/dict/<version>/k/<n>.json  kanji -> info
// and src/generated/dictMeta.json with the version and shard counts.
//
// Sources (CC BY-SA 4.0, see ATTRIBUTION.md): @langle/ja and @langle/ja-en (JMdict, Wiktionary)
// and kanjidic2-json (KANJIDIC2).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fnv1a } from './hash.mjs';

const FORMAT = 2; // bump when the shard format changes
const N_IDX = 256;
const N_ENT = 256;
const N_KANJI = 64;
const MAX_SENSES = 8;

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
    .update(`${FORMAT}|${ja.version}|${en.version}|${kd.version}|${N_IDX}|${N_ENT}|${N_KANJI}`)
    .digest('hex')
    .slice(0, 10);

const outDir = path.join(ROOT, 'public', 'dict');
rmSync(outDir, { recursive: true, force: true });
const verDir = path.join(outDir, version);
for (const d of ['i', 'e', 'k']) mkdirSync(path.join(verDir, d), { recursive: true });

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

// Kanji
const kan = Array.from({ length: N_KANJI }, () => ({}));
let kanjiCount = 0;
for (const k of kanjiList) {
  const ch = k.literal;
  if (!ch) continue;
  const r = k.readings ?? {};
  const m = k.meanings ?? {};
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
  ];
  kanjiCount++;
}
kan.forEach((obj, n) => {
  const s = JSON.stringify(obj);
  bytes += s.length;
  writeFileSync(path.join(verDir, 'k', `${n}.json`), s);
});

const meta = {
  version,
  format: FORMAT,
  nIdx: N_IDX,
  nEnt: N_ENT,
  nKanji: N_KANJI,
  counts: { entries: entryCount, keys: keyCount, kanji: kanjiCount },
  sources: { '@langle/ja': ja.version, '@langle/ja-en': en.version, 'kanjidic2-json': kd.version },
};
mkdirSync(path.join(ROOT, 'src', 'generated'), { recursive: true });
writeFileSync(path.join(ROOT, 'src', 'generated', 'dictMeta.json'), JSON.stringify(meta, null, 2) + '\n');
console.log(
  `dict ${version}: ${entryCount} entries, ${keyCount} keys, ${kanjiCount} kanji, ${(bytes / 1e6).toFixed(1)} MB in ${N_IDX + N_ENT + N_KANJI} files`,
);
